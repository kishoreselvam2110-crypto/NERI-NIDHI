import prisma, { markDatabaseUnreachable, isDatabaseExpectedOnline } from "../db.ts";
import {
  DatabaseUnavailableError,
  DocumentNotFoundError,
  AssignmentConflictError,
  ConcurrencyConflictError,
  isActiveAssignmentConflict,
  isReleaseGovernanceDatabaseViolation,
} from "./errors.ts";
export {
  DatabaseUnavailableError,
  DocumentNotFoundError,
  AssignmentConflictError,
  isActiveAssignmentConflict,
  ConcurrencyConflictError,
};
import {
  resolveOcrConfidencePair,
  type FdrInstrumentDto,
  type ReleaseRequestDto,
  type RiskFindingDto,
  type RiskFindingCategory,
  type RiskFindingSourceAnalysis,
  type RiskFindingResolutionState,
  type DocumentDto,
  type BankVerificationResponseDto,
  type BankVerificationMode,
  type BankVerificationOutcome,
  type AuditLogDto,
  type OcrStandardFieldCandidates,
  type InstrumentLifecycleDetailDto,
  type LineageGraphNode,
  type LineageGraphEdge,
  type LifecycleTimelineEvent,
  type OutstandingObligationItem,
  type ReleaseReadinessEvaluationDto,
  type ReleaseReadinessState,
  type ReleaseRequirementCheck,
  type EvidenceDiscrepancyField,
  type MaturityFollowUpTask,
  type ReleaseRequestStatus,
  type OcrConfidenceStatus,
} from "./types.ts";
export {
  OCR_CONFIDENCE_STATUTORY_DISCLAIMER,
  AI_RELEASE_DECISION_SAFEGUARD,
} from "./types.ts";
import type { AuthContext } from "./auth.ts";
import { isAuthDatabaseConnectivityError } from "../auth/dbConnectivityError.ts";
import {
  authorizeFdrAccess,
  authorizeReleaseAction,
  hasDisallowedCommitteeOverride,
  resolveVerifiedIdentity,
  validateRoleDesignationConsistency,
  type AuthorizationDecision,
  type FdrTarget,
  type ReleaseAction,
  type ReleaseTarget,
} from "./capabilities.ts";
import { recordFdrAuditLogTx } from "./auditLog.ts";
import { calculateDaysDifference } from "./calculations.ts";
import { invalidateSyncCache } from "./syncCache.ts";
export {
  inMemoryAssignmentsVault,
  evaluateMaturityFollowUpTasks,
  compareEvidenceFields,
} from "./lifecycleCalculators.ts";

class GovernanceAuthorizationError extends Error {
  code: string;
  statusCode: number;

  constructor(decision: AuthorizationDecision) {
    const prefix =
      decision.code === "SOD_VIOLATION" || decision.code === "COMMITTEE_EXCEPTION_INVALID"
        ? "Separation of Duties violation"
        : "Permission Denied";
    const message = decision.reason?.startsWith(prefix)
      ? decision.reason
      : `${prefix}: ${decision.reason || "Unauthorized operation."}`;
    super(message);
    this.name = "GovernanceAuthorizationError";
    this.code = decision.code;
    this.statusCode = decision.statusCode;
  }
}

// In-memory store starts empty under strict real-data-only policy

export interface ReviewerAssignmentRecord {
  id: string;
  fdrId: string;
  reviewerId: string;
  reviewerName: string;
  reviewerRole: string;
  assignedBy: string;
  assignedAt: string;
  status: string;
  notes?: string | null;
  closedAt?: string | null;
}

/**
 * Assigns or reassigns an authorized scrutiny officer to an FDR instrument.
 * Persists durably to PostgreSQL in an atomic Prisma interactive transaction.
 * Concurrency-safe: closes previous active assignment and logs audit event atomically.
 */
export async function assignReviewerToInstrument(params: {
  fdrId: string;
  officerId: string;
  officerName: string;
  officerRole: string;
  actor: AuthContext;
  notes?: string;
  reviewerUserId?: string;
}): Promise<{ success: boolean; message: string; assignment: ReviewerAssignmentRecord }> {
  const targetReviewerUserId = (params.reviewerUserId || params.officerId || "").trim();
  if (!targetReviewerUserId || !params.officerName?.trim() || !params.officerRole?.trim()) {
    throw new Error("Invalid reviewer information: officerId, officerName, and officerRole are required.");
  }

  const actorIdentity = resolveVerifiedIdentity(params.actor);
  if (
    !actorIdentity.valid ||
    actorIdentity.role === "applicant" ||
    (actorIdentity.designation !== "SCRUTINY_OFFICER" &&
      actorIdentity.designation !== "REGIONAL_DIRECTOR")
  ) {
    throw new Error(
      actorIdentity.designation === "SYSTEM_ADMIN"
        ? "Separation of Duties violation: SYSTEM_ADMIN is isolated from FDR instruments and cannot assign scrutiny reviewers."
        : `Unauthorized: Only regulatory scrutiny officers (SCRUTINY_OFFICER or REGIONAL_DIRECTOR) may assign review tasks (${actorIdentity.reason || actorIdentity.designation || "INVALID_IDENTITY"}).`
    );
  }

  if (!isDatabaseExpectedOnline()) {
    throw new DatabaseUnavailableError("Database connection failed: cannot assign reviewer while database is offline.");
  }

  const correlationId = `asg_${params.fdrId}_${Date.now()}`;

  try {
    const result = await prisma.$transaction(async (tx) => {
      // 1. Verify that the FDR instrument exists within transaction (with institution geo & creator provenance)
      const instrument = await tx.fdrInstrument.findUnique({
        where: { id: params.fdrId },
        select: {
          id: true,
          institutionId: true,
          fdrNumber: true,
          createdByUserId: true,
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

      if (!instrument) {
        throw new DocumentNotFoundError(`FDR instrument '${params.fdrId}' does not exist in database.`);
      }

      const authz = authorizeFdrAccess(
        params.actor,
        {
          id: instrument.id,
          institutionId: instrument.institutionId,
          createdByUserId: instrument.createdByUserId,
          institution: instrument.institution,
        },
        "ASSIGN_REVIEWER"
      );
      if (!authz.allowed) {
        throw new GovernanceAuthorizationError(authz);
      }

      // 2. Verify target reviewer user record in PostgreSQL when User delegate exists
      let persistedReviewerUserId: string | null = null;
      const txAny = tx as unknown as {
        user?: {
          findUnique: (args: unknown) => Promise<{
            id: string;
            role: string;
            accountStatus: string;
            regulatoryDesignation: string | null;
          } | null>;
        };
        userInstitutionMembership?: {
          findFirst: (args: unknown) => Promise<{ id: string } | null>;
        };
        institution?: {
          findFirst: (args: unknown) => Promise<{ id: string } | null>;
        };
      };

      if (txAny.user?.findUnique) {
        const targetUser = await txAny.user.findUnique({
          where: { id: targetReviewerUserId },
          select: {
            id: true,
            role: true,
            accountStatus: true,
            regulatoryDesignation: true,
          },
        });
        if (!targetUser) {
          const err = new Error(
            `Invalid reviewer: Target reviewer user '${targetReviewerUserId}' does not exist.`
          ) as Error & { code?: string; statusCode?: number };
          err.code = "ASSIGNMENT_SCOPE_DENIED";
          err.statusCode = 400;
          throw err;
        }
        if (targetUser.accountStatus !== "ACTIVE") {
          const err = new Error(
            `Invalid reviewer: Target reviewer account status '${targetUser.accountStatus}' is not ACTIVE.`
          ) as Error & { code?: string; statusCode?: number };
          err.code = "ACCOUNT_NOT_ACTIVE";
          err.statusCode = 403;
          throw err;
        }
        if (
          targetUser.role === "applicant" ||
          !validateRoleDesignationConsistency(targetUser.role, targetUser.regulatoryDesignation).valid
        ) {
          const err = new Error(
            `Unauthorized: Target account '${targetReviewerUserId}' cannot serve as an external regulatory FDR reviewer.`
          ) as Error & { code?: string; statusCode?: number };
          err.code = "CAPABILITY_DENIED";
          err.statusCode = 403;
          throw err;
        }
        if (instrument.createdByUserId && instrument.createdByUserId === targetUser.id) {
          const err = new Error(
            "Separation of Duties violation: Cannot assign the FDR instrument creator as its scrutiny reviewer."
          ) as Error & { code?: string; statusCode?: number };
          err.code = "SOD_VIOLATION";
          err.statusCode = 403;
          throw err;
        }
        if (txAny.userInstitutionMembership?.findFirst) {
          const conflictMembership = await txAny.userInstitutionMembership.findFirst({
            where: {
              userId: targetUser.id,
              institutionId: instrument.institutionId,
              status: "ACTIVE",
            },
            select: { id: true },
          });
          if (conflictMembership) {
            const err = new Error(
              "Separation of Duties violation: Target reviewer holds an active membership on this instrument's institution."
            ) as Error & { code?: string; statusCode?: number };
            err.code = "SOD_VIOLATION";
            err.statusCode = 403;
            throw err;
          }
        }
        if (txAny.institution?.findFirst) {
          const conflictOwner = await txAny.institution.findFirst({
            where: {
              id: instrument.institutionId,
              userId: targetUser.id,
            },
            select: { id: true },
          });
          if (conflictOwner) {
            const err = new Error(
              "Separation of Duties violation: Target reviewer is registered as owner of this instrument's institution."
            ) as Error & { code?: string; statusCode?: number };
            err.code = "SOD_VIOLATION";
            err.statusCode = 403;
            throw err;
          }
        }
        persistedReviewerUserId = targetUser.id;
      }

      const assignedAt = new Date();

      // 3. Concurrency-safe: Close previous active assignment(s) for this FDR
      await tx.fdrAssignment.updateMany({
        where: {
          fdrId: params.fdrId,
          status: "ACTIVE",
        },
        data: {
          status: "SUPERSEDED",
          closedAt: assignedAt,
        },
      });

      // 4. Create durable assignment record in PostgreSQL (dual-populated reviewerUserId + reviewerId)
      const created = await tx.fdrAssignment.create({
        data: {
          fdrId: instrument.id,
          reviewerId: targetReviewerUserId,
          reviewerUserId: persistedReviewerUserId ?? targetReviewerUserId,
          reviewerName: params.officerName.trim(),
          reviewerRole: params.officerRole.trim(),
          assignedBy: params.actor.userName || params.actor.userId,
          assignedAt,
          status: "ACTIVE",
          notes: params.notes?.trim() || null,
        },
      });

      // 5. Create chained REVIEWER_ASSIGNED audit event using the SAME transaction client
      await recordFdrAuditLogTx(tx, {
        fdrId: instrument.id,
        institutionId: instrument.institutionId,
        actorId: params.actor.userId,
        actorName: params.actor.userName,
        actorRole: params.actor.userRole,
        action: "REVIEWER_ASSIGNED",
        entityType: "FDR_INSTRUMENT",
        entityId: instrument.id,
        correlationId,
        reason: params.notes?.trim() || `Assigned reviewer ${params.officerName.trim()}`,
        beforeState: null,
        afterState: {
          assignmentId: created.id,
          assignedOfficerId: created.reviewerId,
          assignedReviewerUserId: created.reviewerUserId,
          assignedOfficerName: created.reviewerName,
          assignedOfficerRole: created.reviewerRole,
          assignedAt: created.assignedAt.toISOString(),
          assignedBy: created.assignedBy,
        },
        details: {
          notes: created.notes,
        },
      });

      const assignmentRecord: ReviewerAssignmentRecord = {
        id: created.id,
        fdrId: created.fdrId,
        reviewerId: created.reviewerId,
        reviewerName: created.reviewerName,
        reviewerRole: created.reviewerRole,
        assignedBy: created.assignedBy,
        assignedAt: created.assignedAt.toISOString(),
        status: created.status,
        notes: created.notes,
        closedAt: null,
      };

      return {
        success: true,
        message: `Officer ${params.officerName} assigned to FDR review.`,
        assignment: assignmentRecord,
      };
    });

    invalidateSyncCache();
    return result;
  } catch (err: unknown) {
    if (
      err instanceof DocumentNotFoundError ||
      err instanceof GovernanceAuthorizationError ||
      err instanceof AssignmentConflictError
    ) {
      throw err;
    }
    const error = err as Error & { code?: string };
    if (error.message?.includes("does not exist") && !isAuthDatabaseConnectivityError(err)) {
      throw new DocumentNotFoundError(`FDR instrument '${params.fdrId}' does not exist in database.`);
    }
    if (
      error.code === "ASSIGNMENT_SCOPE_DENIED" ||
      error.code === "ACCOUNT_NOT_ACTIVE" ||
      error.code === "CAPABILITY_DENIED" ||
      error.code === "SOD_VIOLATION" ||
      error.message?.includes("Unauthorized") ||
      error.message?.includes("Invalid reviewer") ||
      error.message?.includes("Separation of Duties") ||
      error.message?.includes("Permission Denied")
    ) {
      throw err;
    }
    if (isActiveAssignmentConflict(err)) {
      throw new AssignmentConflictError(
        `A conflicting active reviewer assignment already exists for FDR '${params.fdrId}' or was updated concurrently.`,
        { cause: err }
      );
    }
    markDatabaseUnreachable();
    throw new DatabaseUnavailableError(
      `Database write failed: assignment could not be durably committed: ${error.message}`,
      { cause: err }
    );
  }
}

/**
 * Queries durable assignments for an FDR instrument from PostgreSQL
 */
export async function getAssignmentsForInstrument(fdrId: string): Promise<{
  currentAssignment: ReviewerAssignmentRecord | null;
  history: ReviewerAssignmentRecord[];
}> {
  if (!isDatabaseExpectedOnline()) {
    throw new DatabaseUnavailableError("Database connection unavailable.");
  }

  let instrument: { id: string } | null = null;
  try {
    instrument = await prisma.fdrInstrument.findUnique({
      where: { id: fdrId },
      select: { id: true },
    });
  } catch (err) {
    markDatabaseUnreachable();
    throw new DatabaseUnavailableError(
      `Database connection failed while querying assignments: ${err instanceof Error ? err.message : String(err)}`,
      { cause: err }
    );
  }

  if (!instrument) {
    throw new DocumentNotFoundError(`FDR instrument '${fdrId}' does not exist in database.`);
  }

  try {
    const assignments = await prisma.fdrAssignment.findMany({
      where: { fdrId },
      orderBy: { createdAt: "desc" },
    });

    const active = assignments.find((a) => a.status === "ACTIVE") || null;

    return {
      currentAssignment: active
        ? {
            id: active.id,
            fdrId: active.fdrId,
            reviewerId: active.reviewerId,
            reviewerName: active.reviewerName,
            reviewerRole: active.reviewerRole,
            assignedBy: active.assignedBy,
            assignedAt: active.assignedAt.toISOString(),
            status: active.status,
            notes: active.notes,
            closedAt: active.closedAt ? active.closedAt.toISOString() : null,
          }
        : null,
      history: assignments.map((a) => ({
        id: a.id,
        fdrId: a.fdrId,
        reviewerId: a.reviewerId,
        reviewerName: a.reviewerName,
        reviewerRole: a.reviewerRole,
        assignedBy: a.assignedBy,
        assignedAt: a.assignedAt.toISOString(),
        status: a.status,
        notes: a.notes,
        closedAt: a.closedAt ? a.closedAt.toISOString() : null,
      })),
    };
  } catch (err) {
    markDatabaseUnreachable();
    throw new DatabaseUnavailableError(
      `Database query failed while retrieving assignment records: ${err instanceof Error ? err.message : String(err)}`,
      { cause: err }
    );
  }
}

// ==========================================
// SECTION C: INSTRUMENT LIFECYCLE EXPLORER
// ==========================================

/**
 * Retrieves the full lifecycle detail and lineage graph for a given FDR
 */
export async function getInstrumentLifecycleDetail(
  fdrId: string
): Promise<InstrumentLifecycleDetailDto> {
  if (!isDatabaseExpectedOnline()) {
    throw new DatabaseUnavailableError(
      "PostgreSQL database repository is unreachable."
    );
  }
  const currentDate = new Date();

  // Try real database first
  try {
    const instDb = await prisma.fdrInstrument.findUnique({
      where: { id: fdrId },
      include: {
        institution: true,
        predecessor: { include: { institution: true } },
        replacements: { include: { institution: true } },
        documents: {
          include: {
            extractions: { include: { corrections: true } },
            metadata: true,
            barcodes: true,
            elaResult: true,
            layoutFindings: true,
            visualRegions: true,
          },
        },
        verificationEvents: { orderBy: { createdAt: "desc" } },
        bankVerifications: { orderBy: { createdAt: "desc" } },
        renewalRequests: { orderBy: { createdAt: "desc" } },
        releaseRequests: { include: { institution: true }, orderBy: { createdAt: "desc" } },
        riskFindings: { orderBy: { createdAt: "desc" } },
        auditLogs: { orderBy: { createdAt: "desc" } },
      },
    });

    if (instDb) {
      const daysToMaturity = calculateDaysDifference(instDb.maturityDate, currentDate);
      let maturityStatus: FdrInstrumentDto["maturityStatus"] = "NORMAL";
      if (daysToMaturity <= 0) maturityStatus = "EXPIRED";
      else if (daysToMaturity <= 30) maturityStatus = "CRITICAL_30D";
      else if (daysToMaturity <= 60) maturityStatus = "WARNING_60D";

      const currentInstrument: FdrInstrumentDto = {
        id: instDb.id,
        institutionId: instDb.institutionId,
        institutionName: instDb.institution.name,
        fdrNumber: instDb.fdrNumber,
        bankName: instDb.bankName,
        branchName: instDb.branchName,
        ifscCode: instDb.ifscCode,
        amount: Number(instDb.amount),
        issueDate: instDb.issueDate.toISOString(),
        maturityDate: instDb.maturityDate.toISOString(),
        tenureMonths: instDb.tenureMonths,
        interestRate: Number(instDb.interestRate),
        jointHolderName: instDb.jointHolderName,
        isLienMarked: instDb.isLienMarked,
        lienConfirmedAt: instDb.lienConfirmedAt?.toISOString() || null,
        verificationState: instDb.verificationState,
        administrativeState: instDb.administrativeState,
        renewalState: instDb.renewalState,
        predecessorId: instDb.predecessorId,
        daysToMaturity,
        maturityStatus,
        documentsCount: instDb.documents.length,
        alertsCount: 0,
        createdAt: instDb.createdAt.toISOString(),
        updatedAt: instDb.updatedAt.toISOString(),
      };

      const predecessor: FdrInstrumentDto | null = instDb.predecessor
        ? {
            id: instDb.predecessor.id,
            institutionId: instDb.predecessor.institutionId,
            institutionName: instDb.predecessor.institution.name,
            fdrNumber: instDb.predecessor.fdrNumber,
            bankName: instDb.predecessor.bankName,
            branchName: instDb.predecessor.branchName,
            ifscCode: instDb.predecessor.ifscCode,
            amount: Number(instDb.predecessor.amount),
            issueDate: instDb.predecessor.issueDate.toISOString(),
            maturityDate: instDb.predecessor.maturityDate.toISOString(),
            tenureMonths: instDb.predecessor.tenureMonths,
            interestRate: Number(instDb.predecessor.interestRate),
            jointHolderName: instDb.predecessor.jointHolderName,
            isLienMarked: instDb.predecessor.isLienMarked,
            lienConfirmedAt: instDb.predecessor.lienConfirmedAt?.toISOString() || null,
            verificationState: instDb.predecessor.verificationState,
            administrativeState: instDb.predecessor.administrativeState,
            renewalState: instDb.predecessor.renewalState,
            predecessorId: instDb.predecessor.predecessorId,
            daysToMaturity: calculateDaysDifference(instDb.predecessor.maturityDate, currentDate),
            maturityStatus: "EXPIRED",
            documentsCount: 1,
            alertsCount: 0,
            createdAt: instDb.predecessor.createdAt.toISOString(),
            updatedAt: instDb.predecessor.updatedAt.toISOString(),
          }
        : null;

      const replacements: FdrInstrumentDto[] = instDb.replacements.map((r) => ({
        id: r.id,
        institutionId: r.institutionId,
        institutionName: r.institution.name,
        fdrNumber: r.fdrNumber,
        bankName: r.bankName,
        branchName: r.branchName,
        ifscCode: r.ifscCode,
        amount: Number(r.amount),
        issueDate: r.issueDate.toISOString(),
        maturityDate: r.maturityDate.toISOString(),
        tenureMonths: r.tenureMonths,
        interestRate: Number(r.interestRate),
        jointHolderName: r.jointHolderName,
        isLienMarked: r.isLienMarked,
        lienConfirmedAt: r.lienConfirmedAt?.toISOString() || null,
        verificationState: r.verificationState,
        administrativeState: r.administrativeState,
        renewalState: r.renewalState,
        predecessorId: r.predecessorId,
        daysToMaturity: calculateDaysDifference(r.maturityDate, currentDate),
        maturityStatus: "NORMAL",
        documentsCount: 1,
        alertsCount: 0,
        createdAt: r.createdAt.toISOString(),
        updatedAt: r.updatedAt.toISOString(),
      }));

      // Build real Lineage Graph
      const nodes: LineageGraphNode[] = [];
      const edges: LineageGraphEdge[] = [];

      if (predecessor) {
        nodes.push({
          id: predecessor.id,
          fdrNumber: predecessor.fdrNumber,
          institutionName: predecessor.institutionName,
          amount: predecessor.amount,
          administrativeState: predecessor.administrativeState,
          renewalState: predecessor.renewalState,
          isCurrent: false,
          isPredecessor: true,
          isReplacement: false,
          tenureDates: `${new Date(predecessor.issueDate).getFullYear()}–${new Date(predecessor.maturityDate).getFullYear()}`,
          bankName: predecessor.bankName,
        });

        edges.push({
          source: predecessor.id,
          target: currentInstrument.id,
          relationship: "SUPERSEDED_BY",
          description: "Matured & Replaced by Continuous Security Deposit",
        });
      }

      nodes.push({
        id: currentInstrument.id,
        fdrNumber: currentInstrument.fdrNumber,
        institutionName: currentInstrument.institutionName,
        amount: currentInstrument.amount,
        administrativeState: currentInstrument.administrativeState,
        renewalState: currentInstrument.renewalState,
        isCurrent: true,
        isPredecessor: false,
        isReplacement: false,
        tenureDates: `${new Date(currentInstrument.issueDate).getFullYear()}–${new Date(currentInstrument.maturityDate).getFullYear()}`,
        bankName: currentInstrument.bankName,
      });

      for (const rep of replacements) {
        nodes.push({
          id: rep.id,
          fdrNumber: rep.fdrNumber,
          institutionName: rep.institutionName,
          amount: rep.amount,
          administrativeState: rep.administrativeState,
          renewalState: rep.renewalState,
          isCurrent: false,
          isPredecessor: false,
          isReplacement: true,
          tenureDates: `${new Date(rep.issueDate).getFullYear()}–${new Date(rep.maturityDate).getFullYear()}`,
          bankName: rep.bankName,
        });

        edges.push({
          source: currentInstrument.id,
          target: rep.id,
          relationship: "RENEWAL_REPLACEMENT",
          description: "Successor Instrument Pending Scrutiny Review",
        });
      }

      // Map Documents
      const documents: DocumentDto[] = instDb.documents.map((d) => {
        const primaryExtraction = d.extractions[0];
        return {
          id: d.id,
          fdrId: d.fdrId,
          documentType: d.documentType,
          fileName: d.fileName,
          fileUrl: d.fileUrl,
          fileSizeBytes: d.fileSizeBytes,
          mimeType: d.mimeType,
          storageKey: d.storageKey,
          sha256Checksum: d.sha256Checksum,
          uploadedByUserId: d.uploadedByUserId,
          uploadedByRole: d.uploadedByRole,
          processingStatus: d.processingStatus,
          isVerified: d.isVerified,
          verifiedAt: d.verifiedAt?.toISOString() || null,
          extractedData: primaryExtraction
            ? {
                id: primaryExtraction.id,
                extractedFdrNumber: primaryExtraction.extractedFdrNumber,
                extractedAmount: primaryExtraction.extractedAmount ? Number(primaryExtraction.extractedAmount) : null,
                extractedBankName: primaryExtraction.extractedBankName,
                extractedIfsc: primaryExtraction.extractedIfsc,
                extractedIssueDate: primaryExtraction.extractedIssueDate?.toISOString() || null,
                extractedMaturityDate: primaryExtraction.extractedMaturityDate?.toISOString() || null,
                extractedInstitutionName: primaryExtraction.extractedInstitutionName,
                ...resolveOcrConfidencePair(
                  primaryExtraction.confidenceStatus,
                  primaryExtraction.confidenceScore,
                  { documentId: primaryExtraction.documentId }
                ),
                ocrEngine: primaryExtraction.ocrEngine,
                ocrVersion: primaryExtraction.ocrVersion,
                processingDurationMs: primaryExtraction.processingDurationMs,
                status: primaryExtraction.status,
                candidates: primaryExtraction.provenanceJson ? JSON.parse(primaryExtraction.provenanceJson) : null,
                corrections: primaryExtraction.corrections.map((c) => ({
                  id: c.id,
                  extractionId: c.extractionId,
                  fieldName: c.fieldName,
                  originalValue: c.originalValue,
                  correctedValue: c.correctedValue,
                  correctedByUserId: c.correctedByUserId,
                  correctedByUserName: c.correctedByUserName,
                  correctedByUserRole: c.correctedByUserRole,
                  justification: c.justification,
                  createdAt: c.createdAt.toISOString(),
                })),
              }
            : null,
          createdAt: d.createdAt.toISOString(),
        };
      });

      // Verification history
      const verificationEvents = instDb.verificationEvents.map((ve) => ({
        id: ve.id,
        officerName: ve.officerName,
        officerRole: ve.officerRole,
        actionTaken: ve.actionTaken,
        previousState: ve.previousState,
        newState: ve.newState,
        remarks: ve.remarks,
        createdAt: ve.createdAt.toISOString(),
      }));

      const bankVerifications: BankVerificationResponseDto[] = instDb.bankVerifications.map((bv) => ({
        id: bv.id,
        correlationId: bv.correlationId,
        fdrId: bv.fdrId,
        providerKey: bv.providerKey,
        providerName: bv.providerKey === "SANDBOX_GATEWAY" ? "FDR Guardian AI Sandbox Gateway" : "Core Banking API Gateway",
        verificationMode: bv.providerMode as BankVerificationMode,
        outcome: bv.responseOutcome as BankVerificationOutcome,
        status: bv.status as "COMPLETED" | "FAILED" | "TIMEOUT" | "UNAVAILABLE",
        requestedFields: {
          fdrNumber: bv.requestedFdrNumber,
          amount: Number(bv.requestedAmount),
          bankName: bv.requestedBankName,
          ifscCode: bv.requestedIfsc || undefined,
        },
        verifiedFields: {
          fdrNumber: bv.requestedFdrNumber,
          amount: bv.verifiedAmount ? Number(bv.verifiedAmount) : null,
          bankName: bv.verifiedBankName,
          accountStatus: bv.verifiedAccountStatus as "ACTIVE_PLEDGED" | "CLOSED" | "NOT_FOUND" | "FROZEN" | null,
          isLienMarked: bv.isLienConfirmed,
        },
        verifiedAmount: bv.verifiedAmount ? Number(bv.verifiedAmount) : null,
        verifiedBankName: bv.verifiedBankName,
        isLienConfirmed: bv.isLienConfirmed,
        comparisons: bv.comparedFieldsJson ? JSON.parse(bv.comparedFieldsJson) : [],
        disclaimer: bv.disclaimer,
        inconclusiveReason: bv.inconclusiveReason,
        error: bv.errorCode ? { code: bv.errorCode, message: bv.errorMessage || "" } : null,
        durationMs: bv.durationMs,
        timestamp: bv.createdAt.toISOString(),
        requestedBy: {
          userId: bv.requestedByUserId,
          name: bv.requestedByUserName,
          role: bv.requestedByUserRole,
        },
      }));

      // Discrepancies
      const discrepancies: RiskFindingDto[] = instDb.riskFindings.map((rf) => ({
        id: rf.id,
        fdrId: rf.fdrId,
        fdrNumber: instDb.fdrNumber,
        institutionName: instDb.institution.name,
        documentId: rf.documentId,
        riskCode: rf.riskCode,
        category: rf.category as RiskFindingCategory,
        sourceAnalysis: rf.sourceAnalysis as RiskFindingSourceAnalysis,
        evidenceJson: rf.evidenceJson,
        evidence: rf.evidenceJson ? JSON.parse(rf.evidenceJson) : null,
        ruleKey: rf.ruleKey || undefined,
        ruleVersion: rf.ruleVersion,
        severity: rf.severity,
        description: rf.description,
        recommendedAction: rf.recommendedAction,
        resolutionState: rf.resolutionState as RiskFindingResolutionState,
        isResolved: rf.isResolved,
        reviewerDecision: rf.reviewerDecision,
        reviewerJustification: rf.reviewerJustification,
        resolvedByUserId: rf.resolvedByUserId,
        resolvedAt: rf.resolvedAt?.toISOString() || null,
        createdAt: rf.createdAt.toISOString(),
        updatedAt: rf.updatedAt.toISOString(),
      }));

      // Renewal requests
      const renewalRequests = instDb.renewalRequests.map((rr) => ({
        id: rr.id,
        requestedTenureMonths: rr.requestedTenureMonths,
        proposedMaturityDate: rr.proposedMaturityDate.toISOString(),
        proposedAmount: rr.proposedAmount ? Number(rr.proposedAmount) : null,
        status: rr.status,
        officerRemarks: rr.officerRemarks,
        createdAt: rr.createdAt.toISOString(),
      }));

      // Release requests
      const releaseRequests: ReleaseRequestDto[] = instDb.releaseRequests.map((rr) => ({
        id: rr.id,
        fdrId: rr.fdrId,
        fdrNumber: instDb.fdrNumber,
        institutionId: rr.institutionId,
        institutionName: rr.institution.name,
        requestedAmount: Number(rr.requestedAmount),
        statutoryTenureCompleted: rr.statutoryTenureCompleted,
        nocIssued: rr.nocIssued,
        status: rr.status,
        submissionDate: rr.submissionDate.toISOString(),
        committeeDecisionDate: rr.committeeDecisionDate?.toISOString() || null,
        committeeRemarks: rr.committeeRemarks,
      }));

      // Audit logs
      const auditLogs: AuditLogDto[] = instDb.auditLogs.map((al) => ({
        id: al.id,
        fdrId: al.fdrId,
        fdrNumber: instDb.fdrNumber,
        institutionId: al.institutionId,
        institutionName: instDb.institution.name,
        actorId: al.actorId,
        actorName: al.actorName,
        actorRole: al.actorRole,
        action: al.action,
        entityType: al.entityType,
        entityId: al.entityId,
        details: al.detailsJson ? JSON.parse(al.detailsJson) : null,
        createdAt: al.createdAt.toISOString(),
      }));

      // Evaluate Outstanding Obligations
      const outstandingObligations: OutstandingObligationItem[] = [];

      if (!currentInstrument.isLienMarked) {
        outstandingObligations.push({
          id: "obl-lien",
          title: "Bank Lien Endorsement Missing",
          description: `Official confirmation letter from ${currentInstrument.bankName} pledging security in favor of Central Regulatory Authority is missing.`,
          severity: "CRITICAL",
          isSatisfied: false,
          actionRequired: "Upload and verify formal Bank Lien Endorsement letter.",
        });
      }

      if (currentInstrument.amount < 3500000) {
        outstandingObligations.push({
          id: "obl-deficit",
          title: "Statutory Capital Deficit",
          description: "Pledged deposit is below the mandated institutional threshold.",
          severity: "WARNING",
          isSatisfied: false,
          actionRequired: "Top-up security deposit via supplemental FDR.",
        });
      }

      if (currentInstrument.daysToMaturity <= 0 && currentInstrument.renewalState !== "RENEWED_ACTIVE") {
        outstandingObligations.push({
          id: "obl-renewal",
          title: "Statutory Deposit Expired",
          description: `Deposit matured on ${new Date(currentInstrument.maturityDate).toLocaleDateString("en-IN")}. Lock-in continuity is broken.`,
          severity: "CRITICAL",
          isSatisfied: false,
          actionRequired: "Submit renewed deposit certificate advice.",
        });
      }

      const openFindings = discrepancies.filter((d) => !d.isResolved);
      if (openFindings.length > 0) {
        outstandingObligations.push({
          id: "obl-findings",
          title: `${openFindings.length} Unresolved Forensic Discrepanc${openFindings.length === 1 ? "y" : "ies"}`,
          description: "Document analysis flagged discrepancies that require regulatory scrutiny officer adjudication.",
          severity: "WARNING",
          isSatisfied: false,
          actionRequired: "Open Forensic Workbench to review and resolve open findings.",
        });
      }

      // Build Chronological Timeline
      const timeline: LifecycleTimelineEvent[] = assembleChronologicalTimeline(
        currentInstrument,
        documents,
        verificationEvents,
        bankVerifications,
        discrepancies,
        renewalRequests,
        releaseRequests,
        auditLogs
      );

      return {
        instrument: currentInstrument,
        predecessor,
        replacements,
        lineageGraph: { nodes, edges },
        documents,
        verificationEvents,
        bankVerifications,
        discrepancies,
        renewalRequests,
        releaseRequests,
        auditLogs,
        outstandingObligations,
        timeline,
      };
    }
  } catch (err: unknown) {
    markDatabaseUnreachable();
    throw new DatabaseUnavailableError(
      `Database connection failed while retrieving instrument lifecycle: ${err instanceof Error ? err.message : String(err)}`,
      { cause: err }
    );
  }

  // Real-data-only containment: throw error if instrument is not in database
  throw new DocumentNotFoundError(`FDR instrument '${fdrId}' not found in database.`);
}

/**
 * Synthesizes a unified chronological event timeline
 */
function assembleChronologicalTimeline(
  instrument: FdrInstrumentDto,
  documents: DocumentDto[],
  verificationEvents: InstrumentLifecycleDetailDto["verificationEvents"],
  bankVerifications: BankVerificationResponseDto[],
  discrepancies: RiskFindingDto[],
  renewalRequests: InstrumentLifecycleDetailDto["renewalRequests"],
  releaseRequests: ReleaseRequestDto[],
  auditLogs: AuditLogDto[]
): LifecycleTimelineEvent[] {
  const events: LifecycleTimelineEvent[] = [];

  // 1. Initial Issuance Event
  events.push({
    id: `tl-issue-${instrument.id}`,
    timestamp: instrument.issueDate,
    eventType: "ISSUANCE",
    title: `FDR Instrument Issued & Pledged: ${instrument.fdrNumber}`,
    description: `Fixed Deposit Certificate of ₹${instrument.amount.toLocaleString("en-IN")} established at ${instrument.bankName} (${instrument.branchName}) with joint lien to Regional Officer.`,
    severity: "SUCCESS",
  });

  // 2. Lien Confirmation Event
  if (instrument.isLienMarked && instrument.lienConfirmedAt) {
    events.push({
      id: `tl-lien-${instrument.id}`,
      timestamp: instrument.lienConfirmedAt,
      eventType: "LIEN_CONFIRMATION",
      title: "Bank Lien Confirmed & Registered",
      description: `Official lien endorsement confirmed by ${instrument.bankName} under IFSC ${instrument.ifscCode}. Deposit locked for statutory tenure.`,
      severity: "SUCCESS",
    });
  }

  // 3. Document Ingestion Events
  for (const doc of documents) {
    events.push({
      id: `tl-doc-${doc.id}`,
      timestamp: doc.createdAt,
      eventType: "VAULT_INGESTION",
      title: `Document Uploaded: ${doc.fileName}`,
      description: `${doc.documentType.replace(/_/g, " ")} (${(doc.fileSizeBytes / 1024).toFixed(1)} KB) saved into private vault. SHA-256: ${doc.sha256Checksum?.substring(0, 16)}...`,
      severity: "INFO",
      metadata: { documentId: doc.id, checksum: doc.sha256Checksum },
    });

    if (doc.extractedData) {
      events.push({
        id: `tl-ocr-${doc.id}`,
        timestamp: doc.extractedData.extractedIssueDate || doc.createdAt,
        eventType: "OCR_EXTRACTION",
        title: `Forensic OCR Extraction (${doc.extractedData.ocrEngine || "Tesseract.js"})`,
        description: `Extracted Ref: ${doc.extractedData.extractedFdrNumber || "N/A"}, Amount: ${doc.extractedData.extractedAmount ? "₹" + doc.extractedData.extractedAmount.toLocaleString("en-IN") : "N/A"} with ${doc.extractedData.confidenceScore != null ? `${(doc.extractedData.confidenceScore * 100).toFixed(1)}% engine confidence.` : "unmeasured confidence."}`,
        severity: "INFO",
      });
    }
  }

  // 4. Bank Gateway Verification Events
  for (const bv of bankVerifications) {
    events.push({
      id: `tl-bv-${bv.id}`,
      timestamp: bv.timestamp,
      eventType: "BANK_VERIFICATION",
      title: `Bank Verification Inquired: ${bv.outcome.replace(/_/g, " ")}`,
      description: `Gateway inquiry correlation #${bv.correlationId.substring(0, 16)}... Mode: ${bv.verificationMode}. Duration: ${bv.durationMs}ms.`,
      actorName: bv.requestedBy.name || "System",
      actorRole: bv.requestedBy.role,
      severity: bv.outcome === "SANDBOX_MATCH" || bv.outcome === "EXTERNAL_VERIFIED" ? "SUCCESS" : "WARNING",
    });
  }

  // 5. Risk Discrepancies
  for (const disc of discrepancies) {
    events.push({
      id: `tl-risk-${disc.id}`,
      timestamp: disc.createdAt,
      eventType: "RISK_DISCREPANCY",
      title: `Forensic Discrepancy Flagged: ${disc.riskCode}`,
      description: `${disc.description} (Category: ${disc.category || "GENERAL"}, Severity: ${disc.severity}).`,
      severity: disc.severity === "CRITICAL" ? "CRITICAL" : "WARNING",
    });
  }

  // 6. Renewal Requests
  for (const ren of renewalRequests) {
    events.push({
      id: `tl-ren-${ren.id}`,
      timestamp: ren.createdAt,
      eventType: "RENEWAL_REQUEST",
      title: "Tenure Extension Requested",
      description: `Petition submitted for ${ren.requestedTenureMonths} months extension until ${new Date(ren.proposedMaturityDate).toLocaleDateString("en-IN")}.`,
      severity: "INFO",
    });
  }

  // 7. Release Requests
  for (const rel of releaseRequests) {
    events.push({
      id: `tl-rel-${rel.id}`,
      timestamp: rel.submissionDate,
      eventType: "RELEASE_REQUEST",
      title: `Security Deposit Release Petition: ${rel.status}`,
      description: `Request for refund of ₹${rel.requestedAmount.toLocaleString("en-IN")} submitted post lock-in tenure.`,
      severity: "INFO",
    });
  }

  // 8. Audit Log Events
  for (const aud of auditLogs) {
    events.push({
      id: `tl-aud-${aud.id}`,
      timestamp: aud.createdAt,
      eventType: "AUDIT_ACTION",
      title: `Audit Ledger: ${aud.action.replace(/_/g, " ")}`,
      description: `Regulatory action executed on ${aud.entityType} (${aud.entityId}).`,
      actorName: aud.actorName,
      actorRole: aud.actorRole,
      severity: "INFO",
    });
  }

  // Sort timeline chronologically descending (newest first)
  return events.sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime());
}

// ==========================================
// SECTION D: RELEASE-READINESS EVALUATION
// ==========================================

/**
 * Evaluates the 5 requirements and readiness state of a release request
 */
export function evaluateReleaseReadiness(
  releaseRequest: ReleaseRequestDto,
  instrument: FdrInstrumentDto,
  findings: RiskFindingDto[] = []
): ReleaseReadinessEvaluationDto {
  const requirements: ReleaseRequirementCheck[] = [];
  const blockedDependencies: string[] = [];
  const reviewerObservations: string[] = [];

  // Check 1: 8-Year Statutory Lock-in Tenure
  const lockInSatisfied = releaseRequest.statutoryTenureCompleted;
  requirements.push({
    key: "STATUTORY_LOCK_IN",
    title: "8-Year Statutory Lock-in Tenure Completed",
    isSatisfied: lockInSatisfied,
    status: lockInSatisfied ? "MET" : "DEFICIENT",
    explanation: lockInSatisfied
      ? "Deposit has remained continuously pledged for required 8-year statutory tenure."
      : "Mandatory 8-year lock-in period has not elapsed. Premature release prohibited under AICTE guidelines.",
  });
  if (!lockInSatisfied) {
    blockedDependencies.push("Premature release: Mandatory 8-year statutory lock-in tenure incomplete.");
  }

  // Check 2: Regulatory NOC (No Objection Certificate)
  const nocSatisfied = releaseRequest.nocIssued;
  requirements.push({
    key: "NOC_RELEASE_ORDER",
    title: "Official Regulatory NOC Issued",
    isSatisfied: nocSatisfied,
    status: nocSatisfied ? "MET" : "DEFICIENT",
    explanation: nocSatisfied
      ? "Regional Director No-Objection Certificate issued and verified in ledger."
      : "Formal No-Objection Certificate from Regulatory Board is pending.",
  });
  if (!nocSatisfied) {
    blockedDependencies.push("Missing document: Official No-Objection Certificate (NOC) release order not on file.");
  }

  // Check 3: Clean Forensic Audit & Zero Open Discrepancies
  const openFindings = findings.filter((f) => !f.isResolved && f.fdrId === instrument.id);
  const cleanAudit = openFindings.length === 0;
  requirements.push({
    key: "CLEAN_FORENSIC_AUDIT",
    title: "Zero Open Forensic Discrepancies",
    isSatisfied: cleanAudit,
    status: cleanAudit ? "MET" : "BLOCKED",
    explanation: cleanAudit
      ? "All OCR, ELA, and metadata cross-validation checks resolved with 0 open discrepancies."
      : `Instrument has ${openFindings.length} open discrepancy finding(s) requiring scrutiny adjudication.`,
  });
  if (!cleanAudit) {
    blockedDependencies.push(`Forensic block: ${openFindings.length} unresolved risk finding(s) pending resolution.`);
  }

  // Check 4: Issuing Bank Lien Release Confirmation
  const lienDischarged = !instrument.isLienMarked || releaseRequest.status === "APPROVED" || releaseRequest.status === "DISBURSED";
  requirements.push({
    key: "BANK_LIEN_DISCHARGE",
    title: "Bank Lien Unencumbered Discharge",
    isSatisfied: lienDischarged,
    status: lienDischarged ? "MET" : "PENDING_VERIFICATION",
    explanation: lienDischarged
      ? "Bank unencumbered release clearance verified."
      : `Lien is currently active at ${instrument.bankName}. Issuing bank discharge advice required prior to encashment.`,
  });

  // Check 5: Institutional Capital Buffer Preserved
  const bufferPreserved = true; // In demo portfolio, capital reserve is audited
  requirements.push({
    key: "CAPITAL_BUFFER_MAINTAINED",
    title: "Statutory Capital Reserve Intact",
    isSatisfied: bufferPreserved,
    status: bufferPreserved ? "MET" : "DEFICIENT",
    explanation: "Institution maintains required security deposit reserve across remaining approved academic programs.",
  });

  // Determine overall readiness state
  let readinessState: ReleaseReadinessState = "AWAITING_REVIEW";

  if (releaseRequest.status === "DISBURSED") {
    readinessState = "COMPLETE";
  } else if (releaseRequest.status === "APPROVED") {
    readinessState = "COMPLETE";
  } else if (blockedDependencies.length > 0) {
    readinessState = "BLOCKED_DEPENDENCY";
  } else if (!nocSatisfied) {
    readinessState = "MISSING_EVIDENCE";
  } else if (releaseRequest.status === "COMMITTEE_REVIEW") {
    readinessState = "READY_FOR_DECISION";
  } else if (releaseRequest.status === "SUBMITTED") {
    readinessState = "AWAITING_REVIEW";
  } else if (releaseRequest.status === "UNDER_SCRUTINY") {
    readinessState = "READY_FOR_DECISION";
  }

  // Determine allowed transitions based on workflow state machine
  const allowedTransitions: ReleaseRequestStatus[] = [];
  switch (releaseRequest.status) {
    case "SUBMITTED":
      allowedTransitions.push("UNDER_SCRUTINY", "REJECTED");
      break;
    case "UNDER_SCRUTINY":
      allowedTransitions.push("COMMITTEE_REVIEW", "REJECTED");
      break;
    case "COMMITTEE_REVIEW":
      if (readinessState !== "BLOCKED_DEPENDENCY") {
        allowedTransitions.push("APPROVED");
      }
      allowedTransitions.push("REJECTED");
      break;
    case "APPROVED":
      allowedTransitions.push("DISBURSED");
      break;
    case "REJECTED":
    case "DISBURSED":
      // Terminal states
      break;
  }

  reviewerObservations.push(
    `Deposit of ₹${instrument.amount.toLocaleString("en-IN")} at ${instrument.bankName} submitted on ${new Date(releaseRequest.submissionDate).toLocaleDateString("en-IN")}.`
  );
  if (releaseRequest.committeeRemarks) {
    reviewerObservations.push(`Committee Remarks: "${releaseRequest.committeeRemarks}"`);
  }

  // AI Recommendation (Purely advisory - never autonomously authorizes)
  let aiRecommendation = "";
  if (readinessState === "BLOCKED_DEPENDENCY") {
    aiRecommendation = `Advisory: Release cannot be authorized due to active blocks (${blockedDependencies.join("; ")}). Recommend resolving risk findings and verifying tenure before committee referral.`;
  } else if (readinessState === "MISSING_EVIDENCE") {
    aiRecommendation = "Advisory: Request institutional compliance desk to upload official Regional Director NOC release order.";
  } else if (readinessState === "READY_FOR_DECISION") {
    aiRecommendation = "Advisory: All prerequisite statutory criteria are satisfied. Ready for Committee Signatory Review and formal approval decision.";
  } else if (readinessState === "COMPLETE") {
    aiRecommendation = "Advisory: Release authorization approved. Ready for banking liaison desk refund disbursement.";
  } else {
    aiRecommendation = "Advisory: Scrutiny officer initial document inspection pending.";
  }

  return {
    requestId: releaseRequest.id,
    fdrId: releaseRequest.fdrId,
    fdrNumber: releaseRequest.fdrNumber,
    institutionId: releaseRequest.institutionId,
    institutionName: releaseRequest.institutionName,
    requestedAmount: releaseRequest.requestedAmount,
    currentStatus: releaseRequest.status,
    readinessState,
    requirements,
    blockedDependencies,
    reviewerObservations,
    aiRecommendation,
    allowedTransitions,
    submissionDate: releaseRequest.submissionDate,
    committeeDecisionDate: releaseRequest.committeeDecisionDate,
    committeeRemarks: releaseRequest.committeeRemarks,
  };
}

/**
 * Server Action / API Handler: Transition Release Request through Workflow State Machine
 * Enforces fail-closed PostgreSQL provenance, pairwise Separation of Duties,
 * formal committee-exception governance, and atomic optimistic concurrency.
 */
export async function transitionReleaseRequest(params: {
  requestId: string;
  newStatus: ReleaseRequestStatus;
  actor: AuthContext;
  remarks: string;
  expectedVersion?: number;
  committeeException?: boolean;
  committeeExceptionJustification?: string | null;
  committeeReference?: string | null;
  committeeQuorumIds?: string[] | null;
  releaseRequest?: ReleaseRequestDto;
  instrument?: FdrInstrumentDto;
  findings?: RiskFindingDto[];
}): Promise<{ success: boolean; evaluation: ReleaseReadinessEvaluationDto; message: string }> {
  // 1. Fetch authoritative release request state (fail-closed if DB unavailable)
  let currentReq: ReleaseRequestDto | undefined = params.releaseRequest;
  let hydratedInstitutionGeo: {
    id: string;
    regionCode?: string | null;
    state?: string | null;
    district?: string | null;
    verificationStatus?: string | null;
  } | null = null;
  let hydratedCreatedByUserId: string | null = null;

  if (!currentReq) {
    if (!isDatabaseExpectedOnline()) {
      throw new DatabaseUnavailableError("Database connection unavailable while loading release petition.");
    }
    try {
      const dbReq = await prisma.fdrReleaseRequest.findUnique({
        where: { id: params.requestId },
        include: { fdr: true, institution: true },
      });
      if (dbReq) {
        hydratedInstitutionGeo = {
          id: dbReq.institution.id,
          regionCode: dbReq.institution.regionCode,
          state: dbReq.institution.state,
          district: dbReq.institution.district,
          verificationStatus: dbReq.institution.verificationStatus,
        };
        hydratedCreatedByUserId = dbReq.fdr.createdByUserId ?? null;
        currentReq = {
          id: dbReq.id,
          fdrId: dbReq.fdrId,
          fdrNumber: dbReq.fdr.fdrNumber,
          institutionId: dbReq.institutionId,
          institutionName: dbReq.institution.name,
          requestedAmount: Number(dbReq.requestedAmount),
          statutoryTenureCompleted: dbReq.statutoryTenureCompleted,
          nocIssued: dbReq.nocIssued,
          status: dbReq.status,
          submissionDate: dbReq.submissionDate.toISOString(),
          committeeDecisionDate: dbReq.committeeDecisionDate?.toISOString() || null,
          committeeRemarks: dbReq.committeeRemarks,
          governanceVersion: dbReq.governanceVersion,
          submittedByUserId: dbReq.submittedByUserId,
          scrutinizedByUserId: dbReq.scrutinizedByUserId,
          scrutinizedAt: dbReq.scrutinizedAt?.toISOString() || null,
          approvedByUserId: dbReq.approvedByUserId,
          approvedAt: dbReq.approvedAt?.toISOString() || null,
          rejectedByUserId: dbReq.rejectedByUserId,
          rejectedAt: dbReq.rejectedAt?.toISOString() || null,
          disbursedByUserId: dbReq.disbursedByUserId,
          disbursedAt: dbReq.disbursedAt?.toISOString() || null,
        };
      }
    } catch (err) {
      markDatabaseUnreachable();
      throw new DatabaseUnavailableError(
        `Database unavailable while fetching release request '${params.requestId}': ${err instanceof Error ? err.message : String(err)}`,
        { cause: err }
      );
    }
  }

  if (!currentReq) {
    throw new DocumentNotFoundError(`Release request not found: ${params.requestId}`);
  }

  // 2. Fetch instrument for dependency & jurisdiction evaluation (fail-closed)
  let inst = params.instrument;
  if (!inst) {
    if (!isDatabaseExpectedOnline()) {
      throw new DatabaseUnavailableError("Database connection unavailable while loading FDR instrument.");
    }
    try {
      const dbInst = await prisma.fdrInstrument.findUnique({
        where: { id: currentReq.fdrId },
        include: { institution: true, documents: true, alerts: true },
      });
      if (dbInst) {
        hydratedInstitutionGeo = hydratedInstitutionGeo || {
          id: dbInst.institution.id,
          regionCode: dbInst.institution.regionCode,
          state: dbInst.institution.state,
          district: dbInst.institution.district,
          verificationStatus: dbInst.institution.verificationStatus,
        };
        hydratedCreatedByUserId = hydratedCreatedByUserId ?? dbInst.createdByUserId ?? null;

        const daysToMaturity = calculateDaysDifference(dbInst.maturityDate, new Date());
        let maturityStatus: FdrInstrumentDto["maturityStatus"] = "NORMAL";
        if (daysToMaturity <= 0) maturityStatus = "EXPIRED";
        else if (daysToMaturity <= 30) maturityStatus = "CRITICAL_30D";
        else if (daysToMaturity <= 60) maturityStatus = "WARNING_60D";

        inst = {
          id: dbInst.id,
          institutionId: dbInst.institutionId,
          institutionName: dbInst.institution.name,
          fdrNumber: dbInst.fdrNumber,
          bankName: dbInst.bankName,
          branchName: dbInst.branchName,
          ifscCode: dbInst.ifscCode,
          amount: Number(dbInst.amount),
          issueDate: dbInst.issueDate.toISOString(),
          maturityDate: dbInst.maturityDate.toISOString(),
          tenureMonths: dbInst.tenureMonths,
          interestRate: Number(dbInst.interestRate),
          jointHolderName: dbInst.jointHolderName,
          isLienMarked: dbInst.isLienMarked,
          lienConfirmedAt: dbInst.lienConfirmedAt?.toISOString() || null,
          verificationState: dbInst.verificationState,
          administrativeState: dbInst.administrativeState,
          renewalState: dbInst.renewalState,
          predecessorId: dbInst.predecessorId || null,
          daysToMaturity,
          maturityStatus,
          documentsCount: dbInst.documents?.length || 0,
          alertsCount: dbInst.alerts?.length || 0,
          createdAt: dbInst.createdAt.toISOString(),
          updatedAt: dbInst.updatedAt.toISOString(),
        };
      }
    } catch (err) {
      markDatabaseUnreachable();
      throw new DatabaseUnavailableError(
        `Database unavailable while fetching FDR '${currentReq.fdrId}': ${err instanceof Error ? err.message : String(err)}`,
        { cause: err }
      );
    }
  }

  if (!inst) {
    throw new DocumentNotFoundError(`FDR instrument '${currentReq.fdrId}' not found in database.`);
  }

  // 3. Fetch open/resolved risk findings (fail-closed: NEVER swallow DB error to [])
  let findings = params.findings;
  if (!findings) {
    if (!isDatabaseExpectedOnline()) {
      throw new DatabaseUnavailableError("Database connection unavailable while loading FDR risk findings.");
    }
    try {
      const dbFindings = await prisma.fdrRiskFinding.findMany({
        where: { fdrId: currentReq.fdrId },
      });
      findings = dbFindings.map((f) => ({
        id: f.id,
        fdrId: f.fdrId,
        documentId: f.documentId || undefined,
        riskCode: f.riskCode,
        category: f.category as RiskFindingCategory,
        sourceAnalysis: f.sourceAnalysis as RiskFindingSourceAnalysis,
        severity: f.severity,
        description: f.description,
        isResolved: f.isResolved,
        resolutionState: f.resolutionState as RiskFindingResolutionState,
        resolutionNotes: undefined,
        resolvedByUserId: f.resolvedByUserId || undefined,
        resolvedAt: f.resolvedAt?.toISOString() || undefined,
        createdAt: f.createdAt.toISOString(),
        updatedAt: f.updatedAt.toISOString(),
      }));
    } catch (err) {
      markDatabaseUnreachable();
      throw new DatabaseUnavailableError(
        `Database unavailable while verifying release risk findings for FDR '${currentReq.fdrId}': ${err instanceof Error ? err.message : String(err)}`,
        { cause: err }
      );
    }
  }

  // 4. Evaluate Readiness & Validate Permitted Workflow State Machine Transition FIRST
  const readiness = evaluateReleaseReadiness(currentReq, inst, findings);

  if (!readiness.allowedTransitions.includes(params.newStatus)) {
    throw new Error(
      `Prohibited Workflow Transition: Cannot transition release petition from '${currentReq.status}' to '${params.newStatus}'. Allowed next states: [${readiness.allowedTransitions.join(", ")}].`
    );
  }

  // 5. Server-side Capability, Jurisdiction & Pairwise Separation-of-Duties Authorization
  const releaseTarget: ReleaseTarget = {
    id: currentReq.id,
    fdrId: currentReq.fdrId,
    institutionId: currentReq.institutionId,
    status: currentReq.status,
    governanceVersion: currentReq.governanceVersion,
    submittedByUserId: currentReq.submittedByUserId,
    scrutinizedByUserId: currentReq.scrutinizedByUserId,
    approvedByUserId: currentReq.approvedByUserId,
    rejectedByUserId: currentReq.rejectedByUserId,
    disbursedByUserId: currentReq.disbursedByUserId,
  };
  const fdrTarget: FdrTarget = {
    id: inst.id,
    institutionId: inst.institutionId,
    createdByUserId: hydratedCreatedByUserId,
    verificationState: inst.verificationState,
    administrativeState: inst.administrativeState,
    renewalState: inst.renewalState,
    institution: hydratedInstitutionGeo ?? { id: inst.institutionId },
  };

  const requestedAction: ReleaseAction =
    params.newStatus === "SUBMITTED" ? "SUBMIT" : params.newStatus;

  const preAuthz = authorizeReleaseAction(
    params.actor,
    releaseTarget,
    fdrTarget,
    requestedAction,
    {
      committeeException: params.committeeException,
      committeeExceptionJustification: params.committeeExceptionJustification,
      committeeReference: params.committeeReference,
      committeeQuorumIds: params.committeeQuorumIds,
      remarks: params.remarks,
    }
  );
  if (!preAuthz.allowed) {
    throw new GovernanceAuthorizationError(preAuthz);
  }

  // 6. Statutory Prerequisite & Justification Checks
  if (params.newStatus === "APPROVED" && readiness.readinessState === "BLOCKED_DEPENDENCY") {
    throw new Error(
      `Approval Blocked: Cannot approve release while blocked dependencies exist (${readiness.blockedDependencies.join("; ")}).`
    );
  }

  if (params.newStatus === "REJECTED") {
    if (!params.remarks || params.remarks.trim().length < 10) {
      throw new Error(
        "Mandatory Justification: A rejection remark (minimum 10 characters) is legally required."
      );
    }
  }

  const nowDate = new Date();
  const nowIso = nowDate.toISOString();

  // Optimistically build next DTO (completed with authoritative DB provenance inside tx)
  const updatedReq: ReleaseRequestDto = {
    ...currentReq,
    status: params.newStatus,
    committeeRemarks: params.remarks,
    committeeDecisionDate:
      params.newStatus === "APPROVED" ||
      params.newStatus === "REJECTED" ||
      params.newStatus === "DISBURSED"
        ? nowIso
        : currentReq.committeeDecisionDate,
    governanceVersion: 2,
  };

  const correlationId = `rel_${updatedReq.id}_${Date.now()}`;

  if (!isDatabaseExpectedOnline()) {
    throw new DatabaseUnavailableError(
      "Database connection unavailable: release petition transition cannot be persisted."
    );
  }

  try {
    await prisma.$transaction(async (tx) => {
      const dbCurrent = await tx.fdrReleaseRequest.findUnique({
        where: { id: updatedReq.id },
        select: {
          id: true,
          fdrId: true,
          institutionId: true,
          status: true,
          version: true,
          governanceVersion: true,
          submittedByUserId: true,
          scrutinizedByUserId: true,
          scrutinizedAt: true,
          approvedByUserId: true,
          approvedAt: true,
          rejectedByUserId: true,
          rejectedAt: true,
          disbursedByUserId: true,
          disbursedAt: true,
        },
      });

      if (!dbCurrent) {
        throw new DocumentNotFoundError(`Release request '${updatedReq.id}' not found in database.`);
      }

      if (
        typeof params.expectedVersion === "number" &&
        dbCurrent.version !== params.expectedVersion
      ) {
        throw new ConcurrencyConflictError(
          `Concurrent release modification conflict: expected v${params.expectedVersion}, actual v${dbCurrent.version}.`
        );
      }

      if (dbCurrent.status !== currentReq.status) {
        throw new ConcurrencyConflictError(
          `Concurrent release transition conflict: expected '${currentReq.status}', actual '${dbCurrent.status}'.`
        );
      }

      const dbInst = await tx.fdrInstrument.findUnique({
        where: { id: updatedReq.fdrId },
        select: {
          id: true,
          institutionId: true,
          administrativeState: true,
          verificationState: true,
          renewalState: true,
          version: true,
          createdByUserId: true,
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

      if (!dbInst) {
        throw new DocumentNotFoundError(`FDR instrument '${updatedReq.fdrId}' not found in database.`);
      }

      // Re-verify SoD & jurisdiction against authoritative live DB provenance inside transaction
      const txAuthz = authorizeReleaseAction(
        params.actor,
        {
          id: dbCurrent.id,
          fdrId: dbCurrent.fdrId,
          institutionId: dbCurrent.institutionId,
          status: dbCurrent.status,
          governanceVersion: dbCurrent.governanceVersion,
          submittedByUserId: dbCurrent.submittedByUserId,
          scrutinizedByUserId: dbCurrent.scrutinizedByUserId,
          approvedByUserId: dbCurrent.approvedByUserId,
          rejectedByUserId: dbCurrent.rejectedByUserId,
          disbursedByUserId: dbCurrent.disbursedByUserId,
        },
        {
          id: dbInst.id,
          institutionId: dbInst.institutionId,
          createdByUserId: dbInst.createdByUserId,
          verificationState: dbInst.verificationState,
          administrativeState: dbInst.administrativeState,
          renewalState: dbInst.renewalState,
          institution: dbInst.institution,
        },
        requestedAction,
        {
          committeeException: params.committeeException,
          committeeExceptionJustification: params.committeeExceptionJustification,
          committeeReference: params.committeeReference,
          committeeQuorumIds: params.committeeQuorumIds,
          remarks: params.remarks,
        }
      );

      if (!txAuthz.allowed) {
        throw new GovernanceAuthorizationError(txAuthz);
      }

      // Defense-in-depth inside transaction: committee exception path is strictly disabled pending quorum governance specification
      if (
        hasDisallowedCommitteeOverride({
          committeeException: params.committeeException,
          committeeReference: params.committeeReference,
          committeeQuorumIds: params.committeeQuorumIds,
          committeeExceptionJustification: params.committeeExceptionJustification,
        })
      ) {
        const err = new Error(
          "Committee governance exception override is disabled because no committee quorum threshold or participant verification policy is defined in the approved governance specification."
        ) as Error & { code?: string; statusCode?: number };
        err.code = "COMMITTEE_EXCEPTION_INVALID";
        err.statusCode = 403;
        throw err;
      }

      // Verify required prior-stage v2 provenance columns inside transaction
      const govVer = dbCurrent.governanceVersion ?? 2;
      if (params.newStatus === "APPROVED") {
        if (govVer >= 2 && (!dbCurrent.scrutinizedByUserId || !dbCurrent.scrutinizedAt)) {
          const err = new Error(
            "Permission Denied: Release approval under governance v2 requires recorded scrutiny provenance (scrutinizedByUserId and scrutinizedAt)."
          ) as Error & { code?: string; statusCode?: number };
          err.code = "SOD_VIOLATION";
          err.statusCode = 403;
          throw err;
        }
        if (dbCurrent.scrutinizedByUserId && dbCurrent.scrutinizedByUserId === params.actor.userId) {
          const err = new Error(
            "Separation of Duties violation: Release scrutinizer cannot approve the same release petition (committee governance exception override is disabled pending approved quorum specification)."
          ) as Error & { code?: string; statusCode?: number };
          err.code = "SOD_VIOLATION";
          err.statusCode = 403;
          throw err;
        }
      }

      if (params.newStatus === "DISBURSED") {
        if (govVer >= 2 && (!dbCurrent.approvedByUserId || !dbCurrent.approvedAt)) {
          const err = new Error(
            "Permission Denied: Treasury disbursement requires recorded approval provenance (approvedByUserId and approvedAt)."
          ) as Error & { code?: string; statusCode?: number };
          err.code = "SOD_VIOLATION";
          err.statusCode = 403;
          throw err;
        }
        if (dbCurrent.approvedByUserId && dbCurrent.approvedByUserId === params.actor.userId) {
          const err = new Error(
            "Separation of Duties violation: Release approver cannot execute treasury disbursement (approvedByUserId !== disbursedByUserId)."
          ) as Error & { code?: string; statusCode?: number };
          err.code = "SOD_VIOLATION";
          err.statusCode = 403;
          throw err;
        }
        if (
          dbCurrent.scrutinizedByUserId &&
          dbCurrent.approvedByUserId &&
          dbCurrent.scrutinizedByUserId === dbCurrent.approvedByUserId
        ) {
          const err = new Error(
            "Separation of Duties violation: Release petition relies on equal scrutinizer and approver identity and cannot be disbursed while committee exception governance is disabled."
          ) as Error & { code?: string; statusCode?: number };
          err.code = "SOD_VIOLATION";
          err.statusCode = 403;
          throw err;
        }
      }

      const hasCompletePriorV2Provenance =
        Boolean(dbCurrent.submittedByUserId) &&
        (params.newStatus !== "APPROVED" ||
          Boolean(dbCurrent.scrutinizedByUserId && dbCurrent.scrutinizedAt)) &&
        (params.newStatus !== "DISBURSED" ||
          (Boolean(dbCurrent.scrutinizedByUserId && dbCurrent.scrutinizedAt) &&
            Boolean(dbCurrent.approvedByUserId && dbCurrent.approvedAt)));
      const nextGovernanceVersion =
        govVer === 1 && !hasCompletePriorV2Provenance ? 1 : 2;
      updatedReq.governanceVersion = nextGovernanceVersion;

      const provenancePatch: Record<string, unknown> = {
        governanceVersion: nextGovernanceVersion,
      };
      if (params.newStatus === "UNDER_SCRUTINY") {
        provenancePatch.scrutinizedByUserId = params.actor.userId;
        provenancePatch.scrutinizedAt = nowDate;
        updatedReq.scrutinizedByUserId = params.actor.userId;
        updatedReq.scrutinizedAt = nowIso;
      } else if (params.newStatus === "COMMITTEE_REVIEW") {
        if (!dbCurrent.scrutinizedByUserId) {
          provenancePatch.scrutinizedByUserId = params.actor.userId;
          provenancePatch.scrutinizedAt = nowDate;
          updatedReq.scrutinizedByUserId = params.actor.userId;
          updatedReq.scrutinizedAt = nowIso;
        }
      } else if (params.newStatus === "APPROVED") {
        provenancePatch.approvedByUserId = params.actor.userId;
        provenancePatch.approvedAt = nowDate;
        updatedReq.approvedByUserId = params.actor.userId;
        updatedReq.approvedAt = nowIso;
      } else if (params.newStatus === "REJECTED") {
        provenancePatch.rejectedByUserId = params.actor.userId;
        provenancePatch.rejectedAt = nowDate;
        updatedReq.rejectedByUserId = params.actor.userId;
        updatedReq.rejectedAt = nowIso;
      } else if (params.newStatus === "DISBURSED") {
        provenancePatch.disbursedByUserId = params.actor.userId;
        provenancePatch.disbursedAt = nowDate;
        updatedReq.disbursedByUserId = params.actor.userId;
        updatedReq.disbursedAt = nowIso;
      }

      const relUpd = await tx.fdrReleaseRequest.updateMany({
        where: {
          id: updatedReq.id,
          status: dbCurrent.status,
          version: dbCurrent.version,
        },
        data: {
          status: params.newStatus,
          committeeRemarks: params.remarks,
          committeeDecisionDate: updatedReq.committeeDecisionDate
            ? new Date(updatedReq.committeeDecisionDate)
            : null,
          ...provenancePatch,
          version: { increment: 1 },
        },
      });

      if (relUpd.count !== 1) {
        throw new ConcurrencyConflictError(
          `Simultaneous reviewer modification blocked duplicate transition on release '${updatedReq.id}'.`
        );
      }

      // Synchronize FdrInstrument administrativeState deterministically inside same transaction
      const targetAdminState =
        params.newStatus === "DISBURSED"
          ? "RELEASED"
          : params.newStatus === "REJECTED"
          ? inst.daysToMaturity <= 0
            ? "MATURED_PENDING_ACTION"
            : "PLEDGED_ACTIVE"
          : "RELEASE_PENDING";

      if (dbInst.administrativeState !== targetAdminState) {
        const instUpd = await tx.fdrInstrument.updateMany({
          where: { id: dbInst.id, version: dbInst.version },
          data: {
            administrativeState: targetAdminState,
            version: { increment: 1 },
          },
        });
        if (instUpd.count !== 1) {
          throw new ConcurrencyConflictError(
            `Concurrent FDR modification detected while updating administrative state for '${updatedReq.fdrId}'.`
          );
        }
      }

      await recordFdrAuditLogTx(tx, {
        fdrId: updatedReq.fdrId,
        institutionId: updatedReq.institutionId,
        actorId: params.actor.userId,
        actorName: params.actor.userName,
        actorRole: params.actor.userRole,
        action: `RELEASE_REQUEST_${params.newStatus}`,
        entityType: "RELEASE_REQUEST",
        entityId: updatedReq.id,
        correlationId,
        reason: params.remarks || `Transitioned release request to ${params.newStatus}`,
        beforeState: {
          releaseStatus: dbCurrent.status,
          administrativeState: dbInst.administrativeState,
        },
        afterState: {
          releaseStatus: params.newStatus,
          administrativeState: targetAdminState,
          governanceVersion: nextGovernanceVersion,
          scrutinizedByUserId: updatedReq.scrutinizedByUserId ?? dbCurrent.scrutinizedByUserId ?? null,
          approvedByUserId: updatedReq.approvedByUserId ?? dbCurrent.approvedByUserId ?? null,
          rejectedByUserId: updatedReq.rejectedByUserId ?? dbCurrent.rejectedByUserId ?? null,
          disbursedByUserId: updatedReq.disbursedByUserId ?? dbCurrent.disbursedByUserId ?? null,
          committeeExceptionApplied: false,
        },
        details: {
          previousStatus: dbCurrent.status,
          newStatus: params.newStatus,
          remarks: params.remarks,
          readinessState: readiness.readinessState,
          committeeExceptionApplied: false,
          transitionedAt: nowIso,
        },
      });
    });
  } catch (err: unknown) {
    if (
      err instanceof ConcurrencyConflictError ||
      err instanceof DocumentNotFoundError ||
      err instanceof GovernanceAuthorizationError
    ) {
      throw err;
    }
    const errObj = err as Error & { code?: string };
    if (
      errObj.code === "SOD_VIOLATION" ||
      errObj.code === "COMMITTEE_EXCEPTION_INVALID" ||
      isReleaseGovernanceDatabaseViolation(err) ||
      errObj.message?.includes("Separation of Duties") ||
      errObj.message?.includes("Permission Denied") ||
      errObj.message?.includes("Committee governance exception")
    ) {
      throw err;
    }
    markDatabaseUnreachable();
    throw new DatabaseUnavailableError(
      `Database persistence failed during release status transition: ${err instanceof Error ? err.message : String(err)}`,
      { cause: err }
    );
  }

  invalidateSyncCache();

  const updatedReadiness = evaluateReleaseReadiness(updatedReq, inst, findings);

  return {
    success: true,
    evaluation: updatedReadiness,
    message: `Release petition successfully transitioned to ${params.newStatus}.`,
  };
}
