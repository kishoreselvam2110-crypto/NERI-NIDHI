import crypto from "node:crypto";
import type {
  FdrAdministrativeState,
  FdrRenewalState,
  FdrVerificationState,
  Prisma,
} from "../../generated/prisma/client.ts";
import prisma from "../db.ts";
import { recordFdrAuditLogTx } from "./auditLog.ts";
import type { AuthContext } from "./auth.ts";
import {
  authorizeFdrAccess,
  authorizeInstitutionAccess,
  authorizeReleaseAction,
  authorizeVerificationAction,
  resolveVerifiedIdentity,
  type AuthorizationDecision,
  type FdrTarget,
  type VerificationAction,
} from "./capabilities.ts";
import { ConcurrencyConflictError } from "./errors.ts";
import { assertInrCurrency, toInrDecimal, toPaise } from "./money.ts";

function buildLifecycleAuthError(decision: AuthorizationDecision): Error {
  const prefix =
    decision.code === "SOD_VIOLATION" || decision.code === "COMMITTEE_EXCEPTION_INVALID"
      ? "Separation of Duties violation"
      : "Permission Denied";
  const msg = decision.reason?.startsWith(prefix)
    ? decision.reason
    : `${prefix}: ${decision.reason || "Unauthorized lifecycle operation."}`;
  const err = new Error(msg) as Error & { code?: string; statusCode?: number };
  err.code = decision.code;
  err.statusCode = decision.statusCode;
  return err;
}

export { ConcurrencyConflictError };

// =========================================================================
// EXPLICIT LIFECYCLE TRANSITION MATRICES (3 INDEPENDENT DIMENSIONS)
// =========================================================================

export const VERIFICATION_STATE_TRANSITIONS: Record<
  FdrVerificationState,
  readonly FdrVerificationState[]
> = {
  PENDING: ["VERIFIED", "DEFICIENT", "REJECTED"],
  DEFICIENT: ["PENDING", "VERIFIED", "REJECTED"],
  VERIFIED: ["DEFICIENT", "REJECTED"], // Only revocable via regulatory re-scrutiny; never regresses to PENDING
  REJECTED: [], // Terminal quarantine: preserves evidence indefinitely
};

export const ADMINISTRATIVE_STATE_TRANSITIONS: Record<
  FdrAdministrativeState,
  readonly FdrAdministrativeState[]
> = {
  PLEDGED_ACTIVE: [
    "MATURED_PENDING_ACTION",
    "RENEWED",
    "RELEASE_PENDING",
    "FORFEITED_ENCASHED",
  ], // Direct jump to RELEASED is strictly prohibited
  MATURED_PENDING_ACTION: ["RENEWED", "RELEASE_PENDING", "FORFEITED_ENCASHED"],
  RENEWED: [], // Predecessor retained strictly as historical record
  RELEASE_PENDING: [
    "RELEASED",
    "PLEDGED_ACTIVE",
    "MATURED_PENDING_ACTION",
    "FORFEITED_ENCASHED",
  ],
  RELEASED: [], // Terminal financial discharge
  FORFEITED_ENCASHED: [], // Terminal encashment/forfeiture
};

export const RENEWAL_STATE_TRANSITIONS: Record<
  FdrRenewalState,
  readonly FdrRenewalState[]
> = {
  ORIGINAL: ["RENEWAL_REQUESTED", "RENEWAL_IN_PROGRESS", "REPLACED_SUPERSEDED"],
  RENEWAL_REQUESTED: [
    "RENEWAL_IN_PROGRESS",
    "RENEWED_ACTIVE",
    "REPLACED_SUPERSEDED",
    "ORIGINAL",
  ],
  RENEWAL_IN_PROGRESS: ["RENEWED_ACTIVE", "REPLACED_SUPERSEDED"],
  RENEWED_ACTIVE: ["RENEWAL_REQUESTED", "REPLACED_SUPERSEDED"],
  REPLACED_SUPERSEDED: [], // Terminal historical lineage state (immutable predecessor)
};

export const HUMAN_VERIFICATION_APPROVAL_ROLES = new Set([
  "SCRUTINY_OFFICER",
  "REGIONAL_DIRECTOR",
  "Regulatory Scrutiny Officer",
  "Scrutiny Officer",
  "AICTE Regional Director",
]);

export const PRIVILEGED_RELEASE_ROLES = new Set([
  "REGIONAL_DIRECTOR",
  "CENTRAL_AUDIT_INSPECTOR",
  "FINANCE_BANK_LIAISON",
  "AICTE Regional Director",
  "Central Audit Inspector",
  "Finance & Bank Liaison Desk",
]);

export class StateTransitionError extends Error {
  readonly code = "PROHIBITED_STATE_TRANSITION";
  readonly statusCode = 422;
  constructor(message: string) {
    super(message);
    this.name = "StateTransitionError";
  }
}

export class VerifiedRegisterPolicyError extends Error {
  readonly code = "VERIFIED_REGISTER_POLICY_BLOCKED";
  readonly statusCode = 422;
  readonly failedConditions: string[];
  constructor(message: string, failedConditions: string[]) {
    super(message);
    this.name = "VerifiedRegisterPolicyError";
    this.failedConditions = failedConditions;
  }
}

export class LineageIntegrityError extends Error {
  readonly code = "LINEAGE_INTEGRITY_VIOLATION";
  readonly statusCode = 409;
  constructor(message: string) {
    super(message);
    this.name = "LineageIntegrityError";
  }
}

export function isValidVerificationTransition(
  from: FdrVerificationState,
  to: FdrVerificationState
): boolean {
  return VERIFICATION_STATE_TRANSITIONS[from]?.includes(to) ?? false;
}

export function isValidAdministrativeTransition(
  from: FdrAdministrativeState,
  to: FdrAdministrativeState
): boolean {
  return ADMINISTRATIVE_STATE_TRANSITIONS[from]?.includes(to) ?? false;
}

export function isValidRenewalTransition(
  from: FdrRenewalState,
  to: FdrRenewalState
): boolean {
  return RENEWAL_STATE_TRANSITIONS[from]?.includes(to) ?? false;
}

// =========================================================================
// EXPLICIT VERIFIED-REGISTER ACCEPTANCE POLICY
// =========================================================================

export interface VerifiedRegisterEligibilityInput {
  instrument: {
    id: string;
    institutionId?: string;
    createdByUserId?: string | null;
    verificationState: FdrVerificationState;
    administrativeState: FdrAdministrativeState;
    renewalState: FdrRenewalState;
    isLienMarked: boolean;
  };
  documents: Array<{
    id: string;
    documentType: string;
    storageKey: string | null;
    sha256Checksum: string | null;
  }>;
  riskFindings: Array<{
    id: string;
    isResolved: boolean;
    severity: string;
  }>;
  bankVerifications: Array<{
    id: string;
    providerKey: string;
    providerMode: string;
    responseOutcome: string;
    isLienConfirmed: boolean;
  }>;
  actor: AuthContext;
  initiatedByAiAutomation?: boolean;
}

export interface VerifiedRegisterEligibilityResult {
  eligible: boolean;
  failedConditions: string[];
  hasPrivateOriginalDocument: boolean;
  openFindingsCount: number;
  hasGenuineExternalBankVerification: boolean;
  humanApprovalAuthorized: boolean;
}

/**
 * Explicit Acceptance Policy controlling entry into the VERIFIED registry:
 * 1. Original FDR certificate evidence must be persisted in private vault with SHA-256 checksum.
 * 2. All suspicious/open risk findings must be resolved by human scrutiny (0 unresolved findings).
 * 3. Independent external bank verification must be genuine (SANDBOX responses are strictly disqualified).
 * 4. Human regulatory officer authorization is mandatory (AI/OCR/ELA outputs cannot authorize approvals).
 * 5. Superseded or terminally rejected instruments cannot enter active VERIFIED registry.
 */
export function evaluateVerifiedRegisterEligibility(
  input: VerifiedRegisterEligibilityInput
): VerifiedRegisterEligibilityResult {
  const failedConditions: string[] = [];

  if (input.initiatedByAiAutomation) {
    failedConditions.push(
      "AI/OCR/ELA automation cannot authorize Verified Register approval; explicit human scrutiny approval required."
    );
  }

  const actorIdentity = resolveVerifiedIdentity(input.actor);
  const designationAllowed =
    actorIdentity.valid &&
    actorIdentity.role === "scrutiny_officer" &&
    (actorIdentity.designation === "SCRUTINY_OFFICER" ||
      actorIdentity.designation === "REGIONAL_DIRECTOR");
  const creatorConflict =
    Boolean(input.instrument.createdByUserId) &&
    input.instrument.createdByUserId === input.actor?.userId;

  const humanApprovalAuthorized = Boolean(designationAllowed && !creatorConflict);
  if (!designationAllowed) {
    failedConditions.push(
      actorIdentity.reason ||
        `Actor '${input.actor?.userRole || "UNKNOWN"}' (${actorIdentity.designation || "NO_DESIGNATION"}) lacks human regulatory scrutiny approval authority.`
    );
  }
  if (creatorConflict) {
    failedConditions.push(
      "Separation of Duties violation: The officer who created/registered an FDR record cannot verify the same instrument."
    );
  }

  if (input.instrument.renewalState === "REPLACED_SUPERSEDED") {
    failedConditions.push(
      "Superseded historical instruments cannot re-enter the active Verified Register."
    );
  }

  if (input.instrument.verificationState === "REJECTED") {
    failedConditions.push(
      "Terminally rejected/quarantined instruments cannot be promoted to VERIFIED."
    );
  }

  const hasPrivateOriginalDocument = input.documents.some(
    (d) =>
      d.documentType === "FDR_CERTIFICATE_SCAN" &&
      Boolean(d.storageKey) &&
      Boolean(d.sha256Checksum)
  );
  if (!hasPrivateOriginalDocument) {
    failedConditions.push(
      "Missing private vault FDR_CERTIFICATE_SCAN document with verified SHA-256 checksum."
    );
  }

  const openFindingsCount = input.riskFindings.filter((rf) => !rf.isResolved).length;
  if (openFindingsCount > 0) {
    failedConditions.push(
      `Instrument has ${openFindingsCount} unresolved suspicious risk finding(s) requiring scrutiny resolution.`
    );
  }

  const hasGenuineExternalBankVerification = input.bankVerifications.some(
    (bv) =>
      bv.providerKey !== "SANDBOX_GATEWAY" &&
      bv.providerMode !== "SANDBOX_SIMULATED" &&
      bv.responseOutcome === "EXTERNAL_VERIFIED"
  );
  if (!hasGenuineExternalBankVerification) {
    failedConditions.push(
      "Independent external bank verification is absent (SANDBOX_GATEWAY / simulated outcomes never satisfy bank verification)."
    );
  }

  return {
    eligible: failedConditions.length === 0,
    failedConditions,
    hasPrivateOriginalDocument,
    openFindingsCount,
    hasGenuineExternalBankVerification,
    humanApprovalAuthorized,
  };
}

// =========================================================================
// TRANSACTIONAL STATE TRANSITIONS WITH OPTIMISTIC CONCURRENCY & AUDIT CHAIN
// =========================================================================

export async function executeVerificationTransition(params: {
  fdrId: string;
  targetState: FdrVerificationState;
  actor: AuthContext;
  reason: string;
  expectedVersion?: number;
  correlationId?: string;
  idempotencyKey?: string;
  initiatedByAiAutomation?: boolean;
}) {
  if (!params.reason || params.reason.trim().length < 5) {
    throw new StateTransitionError("A substantive verification reason (>= 5 chars) is required.");
  }

  const correlationId = params.correlationId || crypto.randomUUID();

  return prisma.$transaction(async (tx) => {
    if (params.idempotencyKey) {
      const existingEvent = await tx.fdrVerificationEvent.findUnique({
        where: { idempotencyKey: params.idempotencyKey },
      });
      if (existingEvent) {
        const inst = await tx.fdrInstrument.findUnique({ where: { id: existingEvent.fdrId } });
        return {
          idempotentReplay: true,
          instrument: inst,
          event: existingEvent,
        };
      }
    }

    const inst = await tx.fdrInstrument.findUnique({
      where: { id: params.fdrId },
      include: {
        institution: {
          select: {
            id: true,
            regionCode: true,
            state: true,
            district: true,
            verificationStatus: true,
          },
        },
        documents: {
          select: { id: true, documentType: true, storageKey: true, sha256Checksum: true },
        },
        riskFindings: { select: { id: true, isResolved: true, severity: true } },
        bankVerifications: {
          select: {
            id: true,
            providerKey: true,
            providerMode: true,
            responseOutcome: true,
            isLienConfirmed: true,
          },
        },
      },
    });

    if (!inst) {
      throw new Error(`FDR instrument '${params.fdrId}' not found.`);
    }

    const verificationAction: VerificationAction =
      params.targetState === "VERIFIED"
        ? "HUMAN_VERIFY"
        : params.targetState === "DEFICIENT"
        ? "MARK_DEFICIENT"
        : params.targetState === "REJECTED"
        ? "REJECT"
        : "SCRUTINY_REVIEW";

    const fdrTarget: FdrTarget = {
      id: inst.id,
      institutionId: inst.institutionId,
      createdByUserId: inst.createdByUserId,
      verificationState: inst.verificationState,
      administrativeState: inst.administrativeState,
      renewalState: inst.renewalState,
      institution: inst.institution,
    };

    const authz = authorizeVerificationAction(
      params.actor,
      fdrTarget,
      verificationAction
    );
    if (!authz.allowed) {
      throw buildLifecycleAuthError(authz);
    }

    if (
      typeof params.expectedVersion === "number" &&
      inst.version !== params.expectedVersion
    ) {
      throw new ConcurrencyConflictError(
        `Concurrent modification detected on FDR '${inst.fdrNumber}' (expected v${params.expectedVersion}, actual v${inst.version}).`
      );
    }

    if (!isValidVerificationTransition(inst.verificationState, params.targetState)) {
      throw new StateTransitionError(
        `Prohibited Verification Transition: '${inst.verificationState}' -> '${params.targetState}'.`
      );
    }

    if (params.targetState === "VERIFIED") {
      const eligibility = evaluateVerifiedRegisterEligibility({
        instrument: inst,
        documents: inst.documents,
        riskFindings: inst.riskFindings,
        bankVerifications: inst.bankVerifications,
        actor: params.actor,
        initiatedByAiAutomation: params.initiatedByAiAutomation,
      });

      if (!eligibility.eligible) {
        throw new VerifiedRegisterPolicyError(
          `Verified Register Acceptance Policy blocked approval: ${eligibility.failedConditions.join(" ")}`,
          eligibility.failedConditions
        );
      }
    }

    const updatedCount = await tx.fdrInstrument.updateMany({
      where: {
        id: inst.id,
        version: inst.version,
        verificationState: inst.verificationState,
      },
      data: {
        verificationState: params.targetState,
        version: { increment: 1 },
      },
    });

    if (updatedCount.count !== 1) {
      throw new ConcurrencyConflictError(
        `Simultaneous update conflict prevented duplicate verification transition on '${inst.fdrNumber}'.`
      );
    }

    const updatedInst = await tx.fdrInstrument.findUniqueOrThrow({
      where: { id: inst.id },
    });

    const event = await tx.fdrVerificationEvent.create({
      data: {
        fdrId: inst.id,
        officerUserId: params.actor.userId,
        officerName: params.actor.userName,
        officerRole: params.actor.userRole,
        actionTaken: `VERIFICATION_${params.targetState}`,
        previousState: inst.verificationState,
        newState: params.targetState,
        remarks: params.reason.trim(),
        correlationId,
        reasonCode: params.targetState,
        idempotencyKey: params.idempotencyKey || null,
      },
    });

    await recordFdrAuditLogTx(tx, {
      fdrId: inst.id,
      institutionId: inst.institutionId,
      actorId: params.actor.userId,
      actorName: params.actor.userName,
      actorRole: params.actor.userRole,
      action: `VERIFICATION_STATE_${params.targetState}`,
      entityType: "FDR_INSTRUMENT",
      entityId: inst.id,
      correlationId,
      reason: params.reason.trim(),
      beforeState: { verificationState: inst.verificationState, version: inst.version },
      afterState: { verificationState: params.targetState, version: updatedInst.version },
      details: { verificationEventId: event.id },
    });

    return {
      idempotentReplay: false,
      instrument: updatedInst,
      event,
    };
  });
}

export async function executeAdministrativeTransition(params: {
  fdrId: string;
  targetState: FdrAdministrativeState;
  actor: AuthContext;
  reason: string;
  expectedVersion?: number;
  correlationId?: string;
  releaseRequestId?: string;
}) {
  if (!params.reason || params.reason.trim().length < 5) {
    throw new StateTransitionError("A substantive administrative transition reason is required.");
  }

  const correlationId = params.correlationId || crypto.randomUUID();

  return prisma.$transaction(async (tx) => {
    const inst = await tx.fdrInstrument.findUnique({
      where: { id: params.fdrId },
      include: {
        institution: {
          select: {
            id: true,
            regionCode: true,
            state: true,
            district: true,
            verificationStatus: true,
          },
        },
      },
    });

    if (!inst) {
      throw new Error(`FDR instrument '${params.fdrId}' not found.`);
    }

    const identity = resolveVerifiedIdentity(params.actor);
    const fdrAuthz = authorizeFdrAccess(
      params.actor,
      {
        id: inst.id,
        institutionId: inst.institutionId,
        createdByUserId: inst.createdByUserId,
        verificationState: inst.verificationState,
        administrativeState: inst.administrativeState,
        renewalState: inst.renewalState,
        institution: inst.institution,
      },
      "READ"
    );
    if (!fdrAuthz.allowed) {
      throw buildLifecycleAuthError(fdrAuthz);
    }
    if (
      !identity.valid ||
      identity.role !== "scrutiny_officer" ||
      identity.designation === "ASSIGNED_REVIEWER"
    ) {
      throw new Error(
        `Permission Denied: Role '${params.actor.userRole}' (${identity.designation || "NO_DESIGNATION"}) cannot perform administrative FDR state transitions.`
      );
    }

    if (
      typeof params.expectedVersion === "number" &&
      inst.version !== params.expectedVersion
    ) {
      throw new ConcurrencyConflictError(
        `Concurrent administrative update conflict on '${inst.fdrNumber}' (expected v${params.expectedVersion}, actual v${inst.version}).`
      );
    }

    if (inst.renewalState === "REPLACED_SUPERSEDED") {
      throw new StateTransitionError(
        `Prohibited Administrative Transition: Superseded instrument '${inst.fdrNumber}' cannot undergo active administrative changes.`
      );
    }

    if (!isValidAdministrativeTransition(inst.administrativeState, params.targetState)) {
      throw new StateTransitionError(
        `Prohibited Administrative Transition: Cannot jump from '${inst.administrativeState}' to '${params.targetState}'.`
      );
    }

    const canExecuteTerminalRelease =
      identity.designation === "REGIONAL_DIRECTOR" ||
      identity.designation === "CENTRAL_AUDIT_INSPECTOR" ||
      identity.designation === "FINANCE_BANK_LIAISON";

    // Privileged terminal states require strict authorization, designation SoD, and prerequisite proof
    if (params.targetState === "RELEASED") {
      if (!canExecuteTerminalRelease) {
        throw new Error(
          `Permission Denied: Designation '${identity.designation}' lacks terminal RELEASED authorization.`
        );
      }

      if (!params.releaseRequestId) {
        throw new StateTransitionError(
          "Release Prerequisite Violation: Transition to RELEASED requires an approved/disbursed FdrReleaseRequest ID."
        );
      }

      const relReq = await tx.fdrReleaseRequest.findUnique({
        where: { id: params.releaseRequestId },
      });

      if (
        !relReq ||
        relReq.fdrId !== inst.id ||
        (relReq.status !== "APPROVED" && relReq.status !== "DISBURSED")
      ) {
        throw new StateTransitionError(
          `Release Prerequisite Violation: Release request '${params.releaseRequestId}' must be APPROVED or DISBURSED for this FDR.`
        );
      }

      if (relReq.submittedByUserId && relReq.submittedByUserId === params.actor.userId) {
        throw buildLifecycleAuthError({
          allowed: false,
          statusCode: 403,
          code: "SOD_VIOLATION",
          reason:
            "Separation of Duties violation: Release petition submitter cannot transition the FDR to RELEASED.",
        });
      }
      if (relReq.scrutinizedByUserId && relReq.scrutinizedByUserId === params.actor.userId) {
        throw buildLifecycleAuthError({
          allowed: false,
          statusCode: 403,
          code: "SOD_VIOLATION",
          reason:
            "Separation of Duties violation: Release scrutinizer cannot transition the FDR to RELEASED.",
        });
      }
      if (relReq.approvedByUserId && relReq.approvedByUserId === params.actor.userId) {
        throw buildLifecycleAuthError({
          allowed: false,
          statusCode: 403,
          code: "SOD_VIOLATION",
          reason:
            "Separation of Duties violation: Release approver cannot transition the FDR to RELEASED.",
        });
      }
      if (
        relReq.scrutinizedByUserId &&
        relReq.approvedByUserId &&
        relReq.scrutinizedByUserId === relReq.approvedByUserId
      ) {
        throw buildLifecycleAuthError({
          allowed: false,
          statusCode: 403,
          code: "SOD_VIOLATION",
          reason:
            "Separation of Duties violation: Release petition relies on equal scrutinizer and approver identity while committee exception governance is disabled.",
        });
      }
    }

    if (params.targetState === "FORFEITED_ENCASHED") {
      if (!canExecuteTerminalRelease) {
        throw new Error(
          `Permission Denied: Designation '${identity.designation}' lacks statutory forfeiture/encashment authorization.`
        );
      }
    }

    const updatedCount = await tx.fdrInstrument.updateMany({
      where: {
        id: inst.id,
        version: inst.version,
        administrativeState: inst.administrativeState,
      },
      data: {
        administrativeState: params.targetState,
        version: { increment: 1 },
      },
    });

    if (updatedCount.count !== 1) {
      throw new ConcurrencyConflictError(
        `Simultaneous update conflict on administrative transition for '${inst.fdrNumber}'.`
      );
    }

    const updatedInst = await tx.fdrInstrument.findUniqueOrThrow({ where: { id: inst.id } });

    await recordFdrAuditLogTx(tx, {
      fdrId: inst.id,
      institutionId: inst.institutionId,
      actorId: params.actor.userId,
      actorName: params.actor.userName,
      actorRole: params.actor.userRole,
      action: `ADMINISTRATIVE_STATE_${params.targetState}`,
      entityType: "FDR_INSTRUMENT",
      entityId: inst.id,
      correlationId,
      reason: params.reason.trim(),
      beforeState: { administrativeState: inst.administrativeState, version: inst.version },
      afterState: { administrativeState: params.targetState, version: updatedInst.version },
      details: { releaseRequestId: params.releaseRequestId || null },
    });

    return updatedInst;
  });
}

// =========================================================================
// NON-OVERWRITING RENEWAL / REPLACEMENT LINEAGE WITH CYCLE & IDEMPOTENCY GUARD
// =========================================================================

async function assertNoReplacementCycle(
  tx: Prisma.TransactionClient,
  startPredecessorId: string
): Promise<void> {
  const visited = new Set<string>();
  let cursor: string | null = startPredecessorId;

  while (cursor) {
    if (visited.has(cursor)) {
      throw new LineageIntegrityError(
        `Cycle detected in FDR predecessor lineage involving instrument '${cursor}'.`
      );
    }
    visited.add(cursor);

    const row: { id: string; predecessorId: string | null } | null =
      await tx.fdrInstrument.findUnique({
        where: { id: cursor },
        select: { id: true, predecessorId: true },
      });
    cursor = row?.predecessorId ?? null;
  }
}

export async function executeFdrRenewalReplacement(params: {
  predecessorId: string;
  newFdrNumber: string;
  bankName: string;
  branchName: string;
  ifscCode: string;
  amount: Prisma.Decimal | string | number;
  currency?: string;
  issueDate: Date;
  maturityDate: Date;
  tenureMonths: number;
  interestRate: Prisma.Decimal | string | number;
  jointHolderName: string;
  actor: AuthContext;
  reason: string;
  idempotencyKey?: string;
  correlationId?: string;
}) {
  assertInrCurrency(params.currency);
  const normalizedAmount = toInrDecimal(params.amount);
  const normalizedRate = toInrDecimal(params.interestRate, { allowZero: true });
  if (!Number.isInteger(params.tenureMonths) || params.tenureMonths <= 0) {
    throw new Error("tenureMonths must be a positive integer.");
  }
  if (params.maturityDate <= params.issueDate) {
    throw new Error("Replacement maturityDate must be strictly later than issueDate.");
  }

  const correlationId = params.correlationId || crypto.randomUUID();

  return prisma.$transaction(async (tx) => {
    if (params.idempotencyKey) {
      const existingReq = await tx.fdrRenewalRequest.findUnique({
        where: { idempotencyKey: params.idempotencyKey },
      });
      if (existingReq && existingReq.replacementFdrId) {
        const existingReplacement = await tx.fdrInstrument.findUnique({
          where: { id: existingReq.replacementFdrId },
        });
        const existingPredecessor = await tx.fdrInstrument.findUnique({
          where: { id: params.predecessorId },
        });
        if (existingReplacement && existingPredecessor) {
          return {
            idempotentReplay: true,
            predecessor: existingPredecessor,
            replacement: existingReplacement,
            renewalRequest: existingReq,
          };
        }
      }
    }

    const predecessor = await tx.fdrInstrument.findUnique({
      where: { id: params.predecessorId },
      include: {
        replacements: { select: { id: true, fdrNumber: true } },
        institution: {
          select: {
            id: true,
            regionCode: true,
            state: true,
            district: true,
            verificationStatus: true,
          },
        },
      },
    });

    if (!predecessor) {
      throw new Error(`Predecessor FDR instrument '${params.predecessorId}' not found.`);
    }

    const renewalAuthz = authorizeFdrAccess(
      params.actor,
      {
        id: predecessor.id,
        institutionId: predecessor.institutionId,
        createdByUserId: predecessor.createdByUserId,
        verificationState: predecessor.verificationState,
        administrativeState: predecessor.administrativeState,
        renewalState: predecessor.renewalState,
        institution: predecessor.institution,
      },
      "SUBMIT_RENEWAL"
    );
    if (!renewalAuthz.allowed) {
      throw buildLifecycleAuthError(renewalAuthz);
    }

    if (predecessor.administrativeState === "RELEASED" || predecessor.administrativeState === "FORFEITED_ENCASHED") {
      throw new StateTransitionError(
        `Cannot renew/replace FDR '${predecessor.fdrNumber}' in terminal state '${predecessor.administrativeState}'.`
      );
    }

    if (
      predecessor.renewalState === "REPLACED_SUPERSEDED" ||
      predecessor.replacements.length > 0
    ) {
      throw new LineageIntegrityError(
        `Predecessor FDR '${predecessor.fdrNumber}' already has an active replacement (${predecessor.replacements[0]?.fdrNumber || "superseded"}). Only one valid replacement is allowed.`
      );
    }

    await assertNoReplacementCycle(tx, predecessor.id);

    // 1. Create NEW successor instrument (never overwrite original predecessor record)
    const replacement = await tx.fdrInstrument.create({
      data: {
        institutionId: predecessor.institutionId,
        fdrNumber: params.newFdrNumber.trim(),
        bankName: params.bankName.trim(),
        branchName: params.branchName.trim(),
        ifscCode: params.ifscCode.trim().toUpperCase(),
        currency: "INR",
        amount: normalizedAmount,
        issueDate: params.issueDate,
        maturityDate: params.maturityDate,
        tenureMonths: params.tenureMonths,
        interestRate: normalizedRate,
        jointHolderName: params.jointHolderName.trim(),
        isLienMarked: false,
        verificationState: "PENDING", // Successor must pass independent verification
        administrativeState: "PLEDGED_ACTIVE",
        renewalState: "RENEWED_ACTIVE",
        predecessorId: predecessor.id,
        createdByUserId: params.actor.userId,
      },
    });

    // 2. Mark predecessor REPLACED_SUPERSEDED with optimistic lock check
    const updatedPred = await tx.fdrInstrument.updateMany({
      where: {
        id: predecessor.id,
        version: predecessor.version,
        renewalState: { not: "REPLACED_SUPERSEDED" },
      },
      data: {
        renewalState: "REPLACED_SUPERSEDED",
        administrativeState: "RENEWED",
        version: { increment: 1 },
      },
    });

    if (updatedPred.count !== 1) {
      throw new ConcurrencyConflictError(
        `Concurrent renewal conflict detected on predecessor '${predecessor.fdrNumber}'.`
      );
    }

    const updatedPredecessor = await tx.fdrInstrument.findUniqueOrThrow({
      where: { id: predecessor.id },
    });

    const renewalRequest = await tx.fdrRenewalRequest.create({
      data: {
        fdrId: predecessor.id,
        requestedTenureMonths: params.tenureMonths,
        proposedMaturityDate: params.maturityDate,
        proposedAmount: normalizedAmount,
        status: "SUPERSEDED_COMPLETED",
        officerRemarks: params.reason.trim(),
        idempotencyKey: params.idempotencyKey || null,
        replacementFdrId: replacement.id,
      },
    });

    await recordFdrAuditLogTx(tx, {
      fdrId: predecessor.id,
      institutionId: predecessor.institutionId,
      actorId: params.actor.userId,
      actorName: params.actor.userName,
      actorRole: params.actor.userRole,
      action: "FDR_RENEWAL_SUPERSEDED",
      entityType: "FDR_INSTRUMENT",
      entityId: predecessor.id,
      correlationId,
      reason: params.reason.trim(),
      beforeState: {
        renewalState: predecessor.renewalState,
        administrativeState: predecessor.administrativeState,
      },
      afterState: {
        renewalState: updatedPredecessor.renewalState,
        administrativeState: updatedPredecessor.administrativeState,
        replacementFdrId: replacement.id,
      },
    });

    await recordFdrAuditLogTx(tx, {
      fdrId: replacement.id,
      institutionId: replacement.institutionId,
      actorId: params.actor.userId,
      actorName: params.actor.userName,
      actorRole: params.actor.userRole,
      action: "FDR_REPLACEMENT_CREATED",
      entityType: "FDR_INSTRUMENT",
      entityId: replacement.id,
      correlationId,
      reason: params.reason.trim(),
      beforeState: null,
      afterState: {
        fdrNumber: replacement.fdrNumber,
        predecessorId: predecessor.id,
        createdByUserId: params.actor.userId,
        amount: normalizedAmount.toFixed(2),
        verificationState: replacement.verificationState,
        administrativeState: replacement.administrativeState,
        renewalState: replacement.renewalState,
      },
    });

    return {
      idempotentReplay: false,
      predecessor: updatedPredecessor,
      replacement,
      renewalRequest,
    };
  });
}

// =========================================================================
// IDEMPOTENT RELEASE REQUEST CREATION + ATOMIC ADMIN STATE LOCK
// =========================================================================

export async function createReleaseRequestAtomic(params: {
  fdrId: string;
  requestedAmount: Prisma.Decimal | string | number;
  statutoryTenureCompleted: boolean;
  nocIssued: boolean;
  actor: AuthContext;
  idempotencyKey?: string;
  correlationId?: string;
}) {
  const normalizedReqAmount = toInrDecimal(params.requestedAmount);
  const correlationId = params.correlationId || crypto.randomUUID();

  return prisma.$transaction(async (tx) => {
    if (params.idempotencyKey) {
      const existing = await tx.fdrReleaseRequest.findUnique({
        where: { idempotencyKey: params.idempotencyKey },
      });
      if (existing) {
        return { idempotentReplay: true, releaseRequest: existing };
      }
    }

    const fdr = await tx.fdrInstrument.findUnique({
      where: { id: params.fdrId },
      include: {
        institution: {
          select: {
            id: true,
            regionCode: true,
            state: true,
            district: true,
            verificationStatus: true,
          },
        },
      },
    });
    if (!fdr) {
      throw new Error(`FDR instrument '${params.fdrId}' not found.`);
    }

    const submitAuthz = authorizeReleaseAction(
      params.actor,
      null,
      {
        id: fdr.id,
        institutionId: fdr.institutionId,
        createdByUserId: fdr.createdByUserId,
        verificationState: fdr.verificationState,
        administrativeState: fdr.administrativeState,
        renewalState: fdr.renewalState,
        institution: fdr.institution,
      },
      "SUBMIT"
    );
    if (!submitAuthz.allowed) {
      throw buildLifecycleAuthError(submitAuthz);
    }

    if (fdr.renewalState === "REPLACED_SUPERSEDED") {
      throw new StateTransitionError(
        `Cannot petition release on superseded predecessor '${fdr.fdrNumber}'. Petition the active replacement instead.`
      );
    }

    if (
      fdr.administrativeState === "RELEASED" ||
      fdr.administrativeState === "FORFEITED_ENCASHED"
    ) {
      throw new StateTransitionError(
        `FDR '${fdr.fdrNumber}' is already in terminal state '${fdr.administrativeState}'.`
      );
    }

    if (toPaise(normalizedReqAmount) > toPaise(fdr.amount)) {
      throw new Error(
        `Requested release amount (${normalizedReqAmount.toFixed(2)} INR) exceeds principal (${fdr.amount.toString()} INR).`
      );
    }

    const releaseRequest = await tx.fdrReleaseRequest.create({
      data: {
        fdrId: fdr.id,
        institutionId: fdr.institutionId,
        requestedAmount: normalizedReqAmount,
        statutoryTenureCompleted: params.statutoryTenureCompleted,
        nocIssued: params.nocIssued,
        status: "SUBMITTED",
        submittedByUserId: params.actor.userId,
        governanceVersion: 2,
        idempotencyKey: params.idempotencyKey || null,
      },
    });

    if (fdr.administrativeState !== "RELEASE_PENDING") {
      const updated = await tx.fdrInstrument.updateMany({
        where: { id: fdr.id, version: fdr.version },
        data: {
          administrativeState: "RELEASE_PENDING",
          version: { increment: 1 },
        },
      });
      if (updated.count !== 1) {
        throw new ConcurrencyConflictError(
          `Concurrent update detected on '${fdr.fdrNumber}' while opening release petition.`
        );
      }
    }

    await recordFdrAuditLogTx(tx, {
      fdrId: fdr.id,
      institutionId: fdr.institutionId,
      actorId: params.actor.userId,
      actorName: params.actor.userName,
      actorRole: params.actor.userRole,
      action: "RELEASE_REQUEST_SUBMITTED",
      entityType: "RELEASE_REQUEST",
      entityId: releaseRequest.id,
      correlationId,
      reason: "Release petition submitted",
      beforeState: { administrativeState: fdr.administrativeState },
      afterState: {
        administrativeState: "RELEASE_PENDING",
        releaseRequestStatus: "SUBMITTED",
        submittedByUserId: params.actor.userId,
        governanceVersion: 2,
        requestedAmount: normalizedReqAmount.toFixed(2),
      },
    });

    return { idempotentReplay: false, releaseRequest };
  });
}

// =========================================================================
// AUTHORIZED PRIMARY FDR CREATION WITH ACTOR PROVENANCE
// =========================================================================

export async function createFdrInstrumentAtomic(params: {
  institutionId: string;
  fdrNumber: string;
  bankName: string;
  branchName: string;
  ifscCode: string;
  amount: Prisma.Decimal | string | number;
  currency?: string;
  issueDate: Date;
  maturityDate: Date;
  tenureMonths: number;
  interestRate: Prisma.Decimal | string | number;
  jointHolderName: string;
  actor: AuthContext;
  reason?: string;
  correlationId?: string;
}) {
  assertInrCurrency(params.currency);
  const normalizedAmount = toInrDecimal(params.amount);
  const normalizedRate = toInrDecimal(params.interestRate, { allowZero: true });
  if (!Number.isInteger(params.tenureMonths) || params.tenureMonths <= 0) {
    throw new Error("tenureMonths must be a positive integer.");
  }
  if (params.maturityDate <= params.issueDate) {
    throw new Error("maturityDate must be strictly later than issueDate.");
  }

  const correlationId = params.correlationId || crypto.randomUUID();

  return prisma.$transaction(async (tx) => {
    const institution = await tx.institution.findUnique({
      where: { id: params.institutionId },
      select: {
        id: true,
        regionCode: true,
        state: true,
        district: true,
        verificationStatus: true,
      },
    });
    if (!institution) {
      throw new Error(`Institution '${params.institutionId}' not found.`);
    }

    const createAuthz = authorizeInstitutionAccess(
      params.actor,
      institution,
      "CREATE_FDR"
    );
    if (!createAuthz.allowed) {
      throw buildLifecycleAuthError(createAuthz);
    }

    const created = await tx.fdrInstrument.create({
      data: {
        institutionId: institution.id,
        fdrNumber: params.fdrNumber.trim(),
        bankName: params.bankName.trim(),
        branchName: params.branchName.trim(),
        ifscCode: params.ifscCode.trim().toUpperCase(),
        currency: "INR",
        amount: normalizedAmount,
        issueDate: params.issueDate,
        maturityDate: params.maturityDate,
        tenureMonths: params.tenureMonths,
        interestRate: normalizedRate,
        jointHolderName: params.jointHolderName.trim(),
        isLienMarked: false,
        verificationState: "PENDING",
        administrativeState: "PLEDGED_ACTIVE",
        renewalState: "ORIGINAL",
        createdByUserId: params.actor.userId,
      },
    });

    await recordFdrAuditLogTx(tx, {
      fdrId: created.id,
      institutionId: created.institutionId,
      actorId: params.actor.userId,
      actorName: params.actor.userName,
      actorRole: params.actor.userRole,
      action: "FDR_REGISTERED",
      entityType: "FDR_INSTRUMENT",
      entityId: created.id,
      correlationId,
      reason: (params.reason || "Primary statutory FDR registration").trim(),
      beforeState: null,
      afterState: {
        fdrNumber: created.fdrNumber,
        institutionId: created.institutionId,
        createdByUserId: params.actor.userId,
        amount: normalizedAmount.toFixed(2),
        verificationState: created.verificationState,
        administrativeState: created.administrativeState,
      },
    });

    return created;
  });
}

/**
 * Helper to detect cycle in an in-memory or candidate parent-pointer map.
 */
export function detectLineageCycleInMap(
  nodes: Array<{ id: string; predecessorId: string | null }>
): { hasCycle: boolean; cycleNodeId: string | null } {
  const parentMap = new Map<string, string | null>();
  for (const n of nodes) {
    parentMap.set(n.id, n.predecessorId);
  }

  for (const n of nodes) {
    const visited = new Set<string>();
    let curr: string | null | undefined = n.id;
    while (curr) {
      if (visited.has(curr)) {
        return { hasCycle: true, cycleNodeId: curr };
      }
      visited.add(curr);
      curr = parentMap.get(curr) ?? null;
    }
  }

  return { hasCycle: false, cycleNodeId: null };
}
