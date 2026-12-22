/**
 * SIH26265 FDR Guardian AI - Bank Verification Provider & Sandbox Gateway
 *
 * Implements a provider-based external bank verification integration layer.
 *
 * REGULATORY MANDATE:
 * - Deterministic Sandbox Gateway using clearly synthetic fixtures.
 * - This phase does NOT establish a live bank connection.
 * - Every sandbox response includes explicit marker: `verificationMode: "SANDBOX_SIMULATED"`.
 * - Sandbox outcomes must NEVER be represented as live bank confirmations or set `EXTERNAL_VERIFIED`.
 * - Production provider adapter boundary explicitly returns `NOT_CONFIGURED` without valid credentials.
 * - AI-generated or simulated responses must NEVER authorize a financial release.
 */

import prisma from "../db.ts";
import { recordFdrAuditLogTx } from "./auditLog.ts";
import { toInrDecimal } from "./money.ts";
import type { AuthContext } from "./auth.ts";
import { authorizeVerificationAction, type InstitutionTarget } from "./capabilities.ts";
import type {
  BankVerificationMode,
  BankVerificationOutcome,
  BankVerificationRequestParams,
  BankVerificationResponseDto,
  BankVerificationProviderStatusDto,
  BankVerificationProvider,
} from "./types.ts";

/**
 * Synthetic demonstration fixture dataset for the Sandbox Gateway.
 * These are completely simulated fixtures; no connection to any actual financial institution.
 */
interface SyntheticBankFixture {
  fdrNumber: string;
  expectedBankName: string;
  coreLedgerAmount: number;
  accountStatus: "ACTIVE_PLEDGED" | "CLOSED" | "NOT_FOUND" | "FROZEN";
  isLienMarked: boolean;
  lienConfirmedAt: string;
  tenureMonths: number;
  nature: "MATCH" | "AMOUNT_MISMATCH" | "NOT_FOUND" | "INCONCLUSIVE";
}

/**
 * HISTORICAL QUARANTINE: Synthetic demonstration fixtures are permanently deactivated.
 * Under strict real-data-only compliance policy, no simulated or fabricated bank records
 * can be matched or returned.
 */
const SYNTHETIC_BANK_FIXTURES: Record<string, SyntheticBankFixture> = {};

/**
 * Deterministic Sandbox Bank Verification Provider
 * Simulates external banking provider responses using synthetic fixtures without contacting any external network.
 */
export class SandboxBankVerificationProvider implements BankVerificationProvider {
  readonly providerKey = "SANDBOX_GATEWAY";
  readonly providerName = "FDR Guardian AI Deterministic Sandbox Gateway [QUARANTINED - DISABLED]";
  readonly mode: BankVerificationMode = "SANDBOX_SIMULATED";

  async getStatus(): Promise<BankVerificationProviderStatusDto> {
    return {
      providerKey: this.providerKey,
      providerName: this.providerName,
      mode: this.mode,
      isConfigured: false,
      status: "OFFLINE",
      supportedFeatures: {
        referenceValidation: false,
        amountComparison: false,
        issuingBankComparison: false,
        lienConfirmation: false,
      },
      disclaimer: "QUARANTINED: Sandbox fixtures are disabled under strict real-data-only policy. No simulated outcomes or mock matches are permitted.",
    };
  }

  async verifyInstrument(
    params: BankVerificationRequestParams
  ): Promise<BankVerificationResponseDto> {
    const startTime = Date.now();
    const correlationId = `req_corr_sbx_disabled_${Date.now()}`;
    const { fdrNumber, amount, bankName, ifscCode } = params;

    // Strict containment: Never return SANDBOX_MATCH. Always return UNAVAILABLE.
    return {
      id: `bvr_disabled_${Date.now()}`,
      correlationId,
      fdrId: params.fdrId,
      providerKey: this.providerKey,
      providerName: this.providerName,
      verificationMode: "SANDBOX_SIMULATED",
      outcome: "UNAVAILABLE",
      status: "UNAVAILABLE",
      requestedFields: { fdrNumber, amount, bankName, ifscCode },
      verifiedFields: null,
      comparisons: [],
      disclaimer: "QUARANTINED: Sandbox bank verification fixtures are permanently disabled under strict real-data-only compliance policy. Only authentic, authorized external banking provider connections may verify genuine FDR records.",
      inconclusiveReason: "Sandbox simulated fixtures are quarantined and disabled under real-data-only policy. Live bank credentials required.",
      error: {
        code: "SANDBOX_DISABLED",
        message: "Sandbox bank verification simulation is disabled under regulatory real-data-only containment policy. No simulated outcomes or fake matches permitted.",
      },
      durationMs: Date.now() - startTime,
      timestamp: new Date().toISOString(),
      requestedBy: {
        userId: params.officerUserId,
        name: params.officerName,
        role: params.officerRole,
      },
    };
  }
}

export class UnconfiguredProductionBankProvider implements BankVerificationProvider {
  readonly providerKey = "PRODUCTION_SFMS_GATEWAY";
  readonly providerName = "RBI / SFMS Structured Financial Messaging System [LIVE - UNCONFIGURED]";
  readonly mode: BankVerificationMode = "PRODUCTION_LIVE";

  async getStatus(): Promise<BankVerificationProviderStatusDto> {
    return {
      providerKey: this.providerKey,
      providerName: this.providerName,
      mode: this.mode,
      isConfigured: false,
      status: "NOT_CONFIGURED",
      supportedFeatures: {
        referenceValidation: false,
        amountComparison: false,
        issuingBankComparison: false,
        lienConfirmation: false,
      },
      disclaimer: "No official production SFMS or Open Banking API credentials configured. Live verification is currently unconfigured; simulated sandbox verifications are strictly disabled under real-data-only compliance policy.",
    };
  }

  async verifyInstrument(
    params: BankVerificationRequestParams
  ): Promise<BankVerificationResponseDto> {
    const correlationId = `req_corr_prod_${Date.now()}`;
    return {
      id: `bvr_unconfigured_${Date.now()}`,
      correlationId,
      fdrId: params.fdrId,
      providerKey: this.providerKey,
      providerName: this.providerName,
      verificationMode: "PRODUCTION_LIVE",
      outcome: "NOT_CONFIGURED",
      status: "FAILED",
      requestedFields: {
        fdrNumber: params.fdrNumber,
        amount: params.amount,
        bankName: params.bankName,
        ifscCode: params.ifscCode,
      },
      verifiedFields: null,
      comparisons: [],
      disclaimer: "PRODUCTION GATEWAY UNCONFIGURED: Live bank connections require official SFMS network authorization, ISO 20022 message credentials, and regulatory PKI certificates. No simulated credentials or fake endpoints are used.",
      inconclusiveReason: "Production provider credentials are not configured in this environment.",
      error: {
        code: "PROVIDER_NOT_CONFIGURED",
        message: "Production banking provider credentials not configured. AI or simulated responses cannot authorize live statutory release.",
      },
      durationMs: 0,
      timestamp: new Date().toISOString(),
      requestedBy: {
        userId: params.officerUserId,
        name: params.officerName,
        role: params.officerRole,
      },
    };
  }
}

/**
 * Factory / Registry to obtain the active Bank Verification Provider
 */
export function getBankVerificationProvider(
  preferMode: BankVerificationMode = "PRODUCTION_LIVE"
): BankVerificationProvider {
  if (preferMode === "PRODUCTION_LIVE") {
    return new UnconfiguredProductionBankProvider();
  }
  return new SandboxBankVerificationProvider();
}

/**
 * In-memory fallback registry for verification records when database is offline
 */
const inMemoryVerificationRegistry = new Map<string, BankVerificationResponseDto>();

/**
 * Core Request Processor:
 * Validates inputs, authenticates officer role, invokes provider, persists request, and writes audit trail.
 */
export async function executeBankVerificationRequest(
  params: BankVerificationRequestParams & {
    actor?: AuthContext;
    institutionId?: string;
    institution?: Partial<InstitutionTarget> | null;
    createdByUserId?: string | null;
  },
  providerOverride?: BankVerificationProvider
): Promise<BankVerificationResponseDto> {
  // 1. Centralized Role / SoD / Jurisdiction Authorization Check
  if (params.actor) {
    const decision = authorizeVerificationAction(
      params.actor,
      {
        id: params.fdrId,
        institutionId: params.institutionId || "",
        createdByUserId: params.createdByUserId,
        institution: params.institution,
      },
      "BANK_VERIFY"
    );
    if (!decision.allowed) {
      throw new Error(
        decision.reason ||
          `User role "${params.actor.userRole}" is not authorized to initiate external bank verification requests.`
      );
    }
  } else {
    const authorizedRoles = [
      "Regulatory Scrutiny Officer",
      "Scrutiny Officer",
      "AICTE Regional Director",
      "Finance & Bank Liaison Desk",
      "Senior Bank Reviewer",
      "SCRUTINY_OFFICER",
      "scrutiny_officer",
    ];

    if (!authorizedRoles.includes(params.officerRole)) {
      throw new Error(
        `User role "${params.officerRole}" is not authorized to initiate external bank verification requests. Scrutiny Officer credentials required.`
      );
    }
  }

  // 2. Validate input fields on the server (exact INR Decimal validation)
  if (!params.fdrNumber || params.fdrNumber.trim().length < 3) {
    throw new Error("Invalid FDR instrument number. A valid reference string is required.");
  }
  toInrDecimal(params.amount);
  if (!params.bankName || params.bankName.trim().length < 2) {
    throw new Error("Invalid bank name. Issuing bank name is required.");
  }

  // 3. Obtain provider and execute verification
  const provider = providerOverride || getBankVerificationProvider("PRODUCTION_LIVE");
  const response = await provider.verifyInstrument(params);

  // 4. Persist verification request + chained audit log in ONE atomic transaction
  try {
    await prisma.$transaction(async (tx) => {
      const fdrInst = await tx.fdrInstrument.findUnique({
        where: { id: params.fdrId },
        select: { institutionId: true },
      });

      await tx.fdrBankVerificationRequest.create({
        data: {
          fdrId: params.fdrId,
          correlationId: response.correlationId,
          providerKey: response.providerKey,
          providerMode: response.verificationMode,
          requestedFdrNumber: response.requestedFields.fdrNumber,
          requestedAmount: toInrDecimal(response.requestedFields.amount),
          requestedBankName: response.requestedFields.bankName,
          requestedIfsc: response.requestedFields.ifscCode || null,
          status: response.status,
          responseOutcome: response.outcome,
          comparedFieldsJson: JSON.stringify(response.comparisons),
          verifiedAmount: response.verifiedFields?.amount
            ? toInrDecimal(response.verifiedFields.amount)
            : null,
          verifiedBankName: response.verifiedFields?.bankName || null,
          verifiedAccountStatus: response.verifiedFields?.accountStatus || null,
          isLienConfirmed: response.verifiedFields?.isLienMarked || false,
          disclaimer: response.disclaimer,
          inconclusiveReason: response.inconclusiveReason || null,
          errorCode: response.error?.code || null,
          errorMessage: response.error?.message || null,
          requestedByUserId: params.officerUserId,
          requestedByUserName: params.officerName,
          requestedByUserRole: params.officerRole,
          durationMs: response.durationMs,
        },
      });

      await recordFdrAuditLogTx(tx, {
        fdrId: params.fdrId,
        institutionId: fdrInst?.institutionId || null,
        actorId: params.officerUserId,
        actorName: params.officerName,
        actorRole: params.officerRole,
        action: "BANK_VERIFICATION_REQUESTED",
        entityType: "FDR_BANK_VERIFICATION",
        entityId: response.correlationId,
        correlationId: response.correlationId,
        reason: `Bank verification inquiry (${response.providerKey} / ${response.outcome})`,
        afterState: {
          providerKey: response.providerKey,
          providerMode: response.verificationMode,
          responseOutcome: response.outcome,
        },
        details: {
          providerKey: response.providerKey,
          providerMode: response.verificationMode,
          responseOutcome: response.outcome,
          fdrNumber: params.fdrNumber,
          amount: params.amount,
          durationMs: response.durationMs,
        },
      });
    });
  } catch {
    // Database offline fallback: register in in-memory map
    inMemoryVerificationRegistry.set(response.correlationId, response);
  }

  return response;
}

/**
 * Retrieve bank verification records for an FDR instrument
 */
export async function getBankVerificationsForFdr(
  fdrId: string
): Promise<BankVerificationResponseDto[]> {
  try {
    const records = await prisma.fdrBankVerificationRequest.findMany({
      where: { fdrId },
      orderBy: { createdAt: "desc" },
    });

    if (records && records.length > 0) {
      return records.map((r) => ({
        id: r.id,
        correlationId: r.correlationId,
        fdrId: r.fdrId,
        providerKey: r.providerKey,
        providerName:
          r.providerKey === "SANDBOX_GATEWAY"
            ? "FDR Guardian AI Deterministic Sandbox Gateway [SIMULATION]"
            : "External Bank Verification Provider",
        verificationMode: r.providerMode as BankVerificationMode,
        outcome: r.responseOutcome as BankVerificationOutcome,
        status: r.status as "COMPLETED" | "FAILED" | "TIMEOUT" | "UNAVAILABLE",
        requestedFields: {
          fdrNumber: r.requestedFdrNumber,
          amount: Number(r.requestedAmount),
          bankName: r.requestedBankName,
          ifscCode: r.requestedIfsc || undefined,
        },
        verifiedFields: r.verifiedAmount
          ? {
              fdrNumber: r.requestedFdrNumber,
              amount: Number(r.verifiedAmount),
              bankName: r.verifiedBankName,
              accountStatus: (r.verifiedAccountStatus as "ACTIVE_PLEDGED" | "CLOSED" | "NOT_FOUND" | "FROZEN" | null) || null,
              isLienMarked: r.isLienConfirmed,
              lienConfirmedAt: r.createdAt.toISOString(),
            }
          : null,
        comparisons: r.comparedFieldsJson ? JSON.parse(r.comparedFieldsJson) : [],
        disclaimer: r.disclaimer,
        inconclusiveReason: r.inconclusiveReason,
        error: r.errorCode ? { code: r.errorCode, message: r.errorMessage || "" } : null,
        durationMs: r.durationMs,
        timestamp: r.createdAt.toISOString(),
        requestedBy: {
          userId: r.requestedByUserId,
          name: r.requestedByUserName,
          role: r.requestedByUserRole,
        },
      }));
    }
  } catch {
    // Database offline
  }

  // Fallback to in-memory records matching fdrId
  return Array.from(inMemoryVerificationRegistry.values())
    .filter((r) => r.fdrId === fdrId)
    .sort((a, b) => b.timestamp.localeCompare(a.timestamp));
}
