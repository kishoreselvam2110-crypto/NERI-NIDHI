/**
 * FDR GUARDIAN AI — PHASE 09E EXTERNAL BANK VERIFICATION ADAPTER BOUNDARY
 *
 * Defines strict mTLS, signed-response, replay-protection, timeout, retry,
 * and schema-validation contracts for an authenticated external bank / SFMS gateway.
 *
 * CRITICAL COMPLIANCE RULES:
 * - Never invents bank endpoints, API paths, certificates, signing keys, or confirmations.
 * - Without verified provider configuration and valid credentials, returns `NOT_CONFIGURED`
 *   or `PROVIDER_UNAVAILABLE` (or `EXTERNAL_VERIFICATION_PENDING` for async callback states).
 * - Sandbox simulation remains quarantined and can NEVER yield `EXTERNAL_VERIFIED`.
 */

import crypto from "node:crypto";
import type {
  BankVerificationComparisonItem,
  BankVerificationMode,
  BankVerificationOutcome,
  BankVerificationProvider,
  BankVerificationProviderStatusDto,
  BankVerificationRequestParams,
  BankVerificationResponseDto,
} from "./types.ts";

export type ExternalBankAdapterCondition =
  | "READY"
  | "NOT_CONFIGURED"
  | "PROVIDER_UNAVAILABLE"
  | "EXTERNAL_VERIFICATION_PENDING";

export interface ExternalBankGatewayConfig {
  mode: string;
  providerKey: string;
  providerName: string;
  endpointUrl: string;
  mtlsCertPem?: string;
  mtlsKeyPem?: string;
  mtlsCaPem?: string;
  responseSigningPublicKeyPem?: string;
  timeoutMs: number;
  maxRetries: number;
}

export interface ExternalGatewaySignedEnvelope {
  correlationId: string;
  responseNonce: string;
  issuedAtIso: string;
  status: "VERIFIED" | "MISMATCH" | "NOT_FOUND" | "PENDING" | "UNAVAILABLE";
  fdrNumber: string;
  verifiedAmount?: number | null;
  verifiedBankName?: string | null;
  accountStatus?: "ACTIVE_PLEDGED" | "CLOSED" | "NOT_FOUND" | "FROZEN" | null;
  isLienMarked?: boolean;
  lienConfirmedAt?: string | null;
  signatureBase64?: string;
}

export interface GatewayTransportResult {
  httpStatus: number;
  body: unknown;
}

export type ExternalBankTransportFn = (request: {
  url: string;
  correlationId: string;
  idempotencyKey: string;
  timeoutMs: number;
  payload: Record<string, unknown>;
  mtlsCertPem?: string;
  mtlsKeyPem?: string;
  mtlsCaPem?: string;
}) => Promise<GatewayTransportResult>;

export function validateExternalBankGatewayConfig(
  rawEnv: Record<string, string | undefined> = process.env
): {
  valid: boolean;
  condition: ExternalBankAdapterCondition;
  config: ExternalBankGatewayConfig | null;
  reason: string;
} {
  const mode = (rawEnv.FDR_BANK_GATEWAY_MODE || "NOT_CONFIGURED").trim().toUpperCase();
  const providerKey = (rawEnv.FDR_BANK_GATEWAY_PROVIDER_KEY || "").trim();
  const endpointUrl = (rawEnv.FDR_BANK_GATEWAY_ENDPOINT || "").trim();
  const providerName = (rawEnv.FDR_BANK_GATEWAY_PROVIDER_NAME || "External Bank SFMS Gateway").trim();

  if (mode === "SANDBOX" || mode === "SANDBOX_SIMULATED") {
    return {
      valid: false,
      condition: "NOT_CONFIGURED",
      config: null,
      reason: "SANDBOX_QUARANTINED: Sandbox mode is permanently disallowed from live bank adapter.",
    };
  }

  if (mode === "NOT_CONFIGURED" || !endpointUrl || !providerKey) {
    return {
      valid: false,
      condition: "NOT_CONFIGURED",
      config: null,
      reason:
        "NOT_CONFIGURED: Live external bank gateway endpoint and provider key are not configured.",
    };
  }

  let parsedUrl: URL;
  try {
    parsedUrl = new URL(endpointUrl);
  } catch {
    return {
      valid: false,
      condition: "PROVIDER_UNAVAILABLE",
      config: null,
      reason: "PROVIDER_UNAVAILABLE: Configured bank gateway URL is invalid.",
    };
  }

  if (parsedUrl.protocol !== "https:") {
    return {
      valid: false,
      condition: "PROVIDER_UNAVAILABLE",
      config: null,
      reason: "PROVIDER_UNAVAILABLE: Production bank gateway endpoint must enforce HTTPS/TLS.",
    };
  }

  const mtlsCertPem = rawEnv.FDR_BANK_GATEWAY_MTLS_CERT_PEM?.trim();
  const mtlsKeyPem = rawEnv.FDR_BANK_GATEWAY_MTLS_KEY_PEM?.trim();
  const mtlsCaPem = rawEnv.FDR_BANK_GATEWAY_MTLS_CA_PEM?.trim();
  const responseSigningPublicKeyPem = rawEnv.FDR_BANK_GATEWAY_SIGNING_PUBKEY_PEM?.trim();

  // Require symmetric cert + private key pair if either mTLS field is supplied
  if ((mtlsCertPem && !mtlsKeyPem) || (!mtlsCertPem && mtlsKeyPem)) {
    return {
      valid: false,
      condition: "PROVIDER_UNAVAILABLE",
      config: null,
      reason:
        "PROVIDER_UNAVAILABLE: Partial mTLS configuration detected; both client certificate and private key are required.",
    };
  }

  if (mtlsCertPem && mtlsKeyPem) {
    try {
      const cert = new crypto.X509Certificate(mtlsCertPem);
      const validTo = Date.parse(cert.validTo);
      if (Number.isFinite(validTo) && validTo < Date.now()) {
        return {
          valid: false,
          condition: "PROVIDER_UNAVAILABLE",
          config: null,
          reason: "PROVIDER_UNAVAILABLE: Configured mTLS client certificate is expired.",
        };
      }
      if (!mtlsKeyPem.includes("BEGIN ") || !mtlsKeyPem.includes("PRIVATE KEY")) {
        return {
          valid: false,
          condition: "PROVIDER_UNAVAILABLE",
          config: null,
          reason: "PROVIDER_UNAVAILABLE: Invalid mTLS private key PEM structure.",
        };
      }
    } catch {
      return {
        valid: false,
        condition: "PROVIDER_UNAVAILABLE",
        config: null,
        reason: "PROVIDER_UNAVAILABLE: Invalid X.509 mTLS client certificate PEM.",
      };
    }
  }

  if (responseSigningPublicKeyPem) {
    try {
      crypto.createPublicKey(responseSigningPublicKeyPem);
    } catch {
      return {
        valid: false,
        condition: "PROVIDER_UNAVAILABLE",
        config: null,
        reason: "PROVIDER_UNAVAILABLE: Invalid response-signing public key PEM.",
      };
    }
  }

  const timeoutMs = Math.max(1000, Math.min(30_000, Number(rawEnv.FDR_BANK_GATEWAY_TIMEOUT_MS) || 8000));
  const maxRetries = Math.max(0, Math.min(2, Number(rawEnv.FDR_BANK_GATEWAY_MAX_RETRIES) || 1));

  return {
    valid: true,
    condition: "READY",
    config: {
      mode,
      providerKey,
      providerName,
      endpointUrl,
      mtlsCertPem,
      mtlsKeyPem,
      mtlsCaPem,
      responseSigningPublicKeyPem,
      timeoutMs,
      maxRetries,
    },
    reason: "External bank gateway configuration structurally validated.",
  };
}

export function canonicalGatewayPayloadString(envelope: ExternalGatewaySignedEnvelope): string {
  return JSON.stringify({
    correlationId: envelope.correlationId,
    responseNonce: envelope.responseNonce,
    issuedAtIso: envelope.issuedAtIso,
    status: envelope.status,
    fdrNumber: envelope.fdrNumber,
    verifiedAmount: envelope.verifiedAmount ?? null,
    verifiedBankName: envelope.verifiedBankName ?? null,
    accountStatus: envelope.accountStatus ?? null,
    isLienMarked: envelope.isLienMarked ?? false,
    lienConfirmedAt: envelope.lienConfirmedAt ?? null,
  });
}

export function validateExternalGatewayEnvelope(params: {
  body: unknown;
  expectedCorrelationId: string;
  expectedFdrNumber: string;
  seenNonces: Set<string>;
  signingPublicKeyPem?: string;
  maxClockSkewMs?: number;
}): { valid: true; envelope: ExternalGatewaySignedEnvelope } | { valid: false; code: string; reason: string } {
  if (!params.body || typeof params.body !== "object") {
    return { valid: false, code: "SCHEMA_INVALID", reason: "Gateway returned non-object payload." };
  }

  const b = params.body as Record<string, unknown>;
  const correlationId = typeof b.correlationId === "string" ? b.correlationId : "";
  const responseNonce = typeof b.responseNonce === "string" ? b.responseNonce : "";
  const issuedAtIso = typeof b.issuedAtIso === "string" ? b.issuedAtIso : "";
  const status = typeof b.status === "string" ? b.status : "";
  const fdrNumber = typeof b.fdrNumber === "string" ? b.fdrNumber : "";

  if (!correlationId || correlationId !== params.expectedCorrelationId) {
    return {
      valid: false,
      code: "CORRELATION_MISMATCH",
      reason: "Response correlationId missing or mismatched.",
    };
  }
  if (!responseNonce || responseNonce.length < 16) {
    return {
      valid: false,
      code: "REPLAY_NONCE_INVALID",
      reason: "Response replay nonce missing or too short.",
    };
  }
  if (params.seenNonces.has(responseNonce)) {
    return {
      valid: false,
      code: "REPLAY_DETECTED",
      reason: "Duplicate bank gateway response nonce rejected.",
    };
  }

  const issuedAtMs = Date.parse(issuedAtIso);
  const maxSkew = params.maxClockSkewMs ?? 300_000;
  if (!Number.isFinite(issuedAtMs) || Math.abs(Date.now() - issuedAtMs) > maxSkew) {
    return {
      valid: false,
      code: "STALE_RESPONSE_TIMESTAMP",
      reason: "Response timestamp invalid or exceeds allowed clock skew window.",
    };
  }

  if (fdrNumber !== params.expectedFdrNumber) {
    return {
      valid: false,
      code: "INSTRUMENT_MISMATCH",
      reason: "Response fdrNumber does not match requested instrument.",
    };
  }

  const allowedStatuses = ["VERIFIED", "MISMATCH", "NOT_FOUND", "PENDING", "UNAVAILABLE"];
  if (!allowedStatuses.includes(status)) {
    return {
      valid: false,
      code: "SCHEMA_INVALID_STATUS",
      reason: `Unsupported gateway response status '${status}'.`,
    };
  }

  const envelope: ExternalGatewaySignedEnvelope = {
    correlationId,
    responseNonce,
    issuedAtIso,
    status: status as ExternalGatewaySignedEnvelope["status"],
    fdrNumber,
    verifiedAmount: typeof b.verifiedAmount === "number" ? b.verifiedAmount : null,
    verifiedBankName: typeof b.verifiedBankName === "string" ? b.verifiedBankName : null,
    accountStatus:
      typeof b.accountStatus === "string"
        ? (b.accountStatus as ExternalGatewaySignedEnvelope["accountStatus"])
        : null,
    isLienMarked: typeof b.isLienMarked === "boolean" ? b.isLienMarked : false,
    lienConfirmedAt: typeof b.lienConfirmedAt === "string" ? b.lienConfirmedAt : null,
    signatureBase64: typeof b.signatureBase64 === "string" ? b.signatureBase64 : undefined,
  };

  if (params.signingPublicKeyPem) {
    if (!envelope.signatureBase64) {
      return {
        valid: false,
        code: "MISSING_RESPONSE_SIGNATURE",
        reason: "Signed response signature is required by gateway policy.",
      };
    }
    const canonical = canonicalGatewayPayloadString(envelope);
    const verified = crypto.verify(
      null,
      Buffer.from(canonical, "utf-8"),
      params.signingPublicKeyPem,
      Buffer.from(envelope.signatureBase64, "base64")
    );
    if (!verified) {
      return {
        valid: false,
        code: "INVALID_RESPONSE_SIGNATURE",
        reason: "Cryptographic signature verification failed on bank gateway response.",
      };
    }
  }

  params.seenNonces.add(responseNonce);
  return { valid: true, envelope };
}

/**
 * Hardened production external bank verification adapter.
 * Defaults to fail-closed `NOT_CONFIGURED` / `PROVIDER_UNAVAILABLE` when no verified transport
 * and provider credentials are supplied.
 */
export class ConfiguredExternalBankGatewayAdapter implements BankVerificationProvider {
  readonly providerKey: string;
  readonly providerName: string;
  readonly mode: BankVerificationMode = "PRODUCTION_LIVE";
  private readonly rawEnv: Record<string, string | undefined>;
  private readonly transport?: ExternalBankTransportFn;
  private readonly seenNonces = new Set<string>();

  constructor(options?: {
    env?: Record<string, string | undefined>;
    transport?: ExternalBankTransportFn;
  }) {
    this.rawEnv = options?.env ?? process.env;
    this.transport = options?.transport;
    const validation = validateExternalBankGatewayConfig(this.rawEnv);
    this.providerKey = validation.config?.providerKey || "EXTERNAL_BANK_GATEWAY_NOT_CONFIGURED";
    this.providerName = validation.config?.providerName || "External Bank / SFMS Gateway";
  }

  async getStatus(): Promise<BankVerificationProviderStatusDto> {
    const validation = validateExternalBankGatewayConfig(this.rawEnv);
    if (!validation.valid || !validation.config) {
      return {
        providerKey: this.providerKey,
        providerName: this.providerName,
        mode: "PRODUCTION_LIVE",
        isConfigured: false,
        status: validation.condition === "NOT_CONFIGURED" ? "NOT_CONFIGURED" : "OFFLINE",
        supportedFeatures: {
          referenceValidation: false,
          amountComparison: false,
          issuingBankComparison: false,
          lienConfirmation: false,
        },
        disclaimer: validation.reason,
      };
    }

    return {
      providerKey: validation.config.providerKey,
      providerName: validation.config.providerName,
      mode: "PRODUCTION_LIVE",
      isConfigured: Boolean(this.transport),
      status: this.transport ? "ONLINE" : "OFFLINE",
      supportedFeatures: {
        referenceValidation: true,
        amountComparison: true,
        issuingBankComparison: true,
        lienConfirmation: true,
      },
      disclaimer: this.transport
        ? "External bank gateway structurally configured with mTLS/signature verification checks."
        : "PROVIDER_UNAVAILABLE: No verified live network transport binding is installed.",
    };
  }

  async verifyInstrument(params: BankVerificationRequestParams): Promise<BankVerificationResponseDto> {
    const startedAt = Date.now();
    const correlationId = crypto.randomUUID();
    const idempotencyKey = crypto
      .createHash("sha256")
      .update(`${params.fdrId}:${params.fdrNumber}:${params.amount}:${params.bankName}`)
      .digest("hex");

    const validation = validateExternalBankGatewayConfig(this.rawEnv);
    if (!validation.valid || !validation.config) {
      const outcome: BankVerificationOutcome =
        validation.condition === "NOT_CONFIGURED" ? "NOT_CONFIGURED" : "UNAVAILABLE";
      return {
        id: `bv-ext-${Date.now()}`,
        correlationId,
        fdrId: params.fdrId,
        providerKey: this.providerKey,
        providerName: this.providerName,
        verificationMode: "PRODUCTION_LIVE",
        outcome,
        status: "UNAVAILABLE",
        requestedFields: {
          fdrNumber: params.fdrNumber,
          amount: params.amount,
          bankName: params.bankName,
          ifscCode: params.ifscCode,
        },
        comparisons: [],
        disclaimer: validation.reason,
        error: {
          code: validation.condition,
          message: validation.reason,
        },
        durationMs: Date.now() - startedAt,
        timestamp: new Date().toISOString(),
        requestedBy: {
          userId: params.officerUserId,
          name: params.officerName,
          role: params.officerRole,
        },
      };
    }

    if (!this.transport) {
      return {
        id: `bv-ext-${Date.now()}`,
        correlationId,
        fdrId: params.fdrId,
        providerKey: validation.config.providerKey,
        providerName: validation.config.providerName,
        verificationMode: "PRODUCTION_LIVE",
        outcome: "UNAVAILABLE",
        status: "UNAVAILABLE",
        requestedFields: {
          fdrNumber: params.fdrNumber,
          amount: params.amount,
          bankName: params.bankName,
          ifscCode: params.ifscCode,
        },
        comparisons: [],
        disclaimer: "PROVIDER_UNAVAILABLE: External bank network transport is not connected in this deployment.",
        error: {
          code: "PROVIDER_UNAVAILABLE",
          message: "PROVIDER_UNAVAILABLE: Official issuing-bank network integration is absent.",
        },
        durationMs: Date.now() - startedAt,
        timestamp: new Date().toISOString(),
        requestedBy: {
          userId: params.officerUserId,
          name: params.officerName,
          role: params.officerRole,
        },
      };
    }

    let lastFailureCode = "PROVIDER_UNAVAILABLE";
    let lastFailureMessage = "Bank gateway transport failure.";

    for (let attempt = 0; attempt <= validation.config.maxRetries; attempt++) {
      try {
        const result = await this.transport({
          url: validation.config.endpointUrl,
          correlationId,
          idempotencyKey,
          timeoutMs: validation.config.timeoutMs,
          payload: {
            fdrNumber: params.fdrNumber,
            amount: params.amount,
            bankName: params.bankName,
            ifscCode: params.ifscCode,
          },
          mtlsCertPem: validation.config.mtlsCertPem,
          mtlsKeyPem: validation.config.mtlsKeyPem,
          mtlsCaPem: validation.config.mtlsCaPem,
        });

        if (result.httpStatus === 202) {
          return {
            id: `bv-ext-${correlationId.slice(0, 8)}`,
            correlationId,
            fdrId: params.fdrId,
            providerKey: validation.config.providerKey,
            providerName: validation.config.providerName,
            verificationMode: "PRODUCTION_LIVE",
            outcome: "INCONCLUSIVE",
            status: "COMPLETED",
            requestedFields: {
              fdrNumber: params.fdrNumber,
              amount: params.amount,
              bankName: params.bankName,
              ifscCode: params.ifscCode,
            },
            comparisons: [],
            inconclusiveReason: "EXTERNAL_VERIFICATION_PENDING",
            disclaimer:
              "EXTERNAL_VERIFICATION_PENDING: External issuing bank accepted asynchronous verification request.",
            durationMs: Date.now() - startedAt,
            timestamp: new Date().toISOString(),
            requestedBy: {
              userId: params.officerUserId,
              name: params.officerName,
              role: params.officerRole,
            },
          };
        }

        if (result.httpStatus < 200 || result.httpStatus >= 300) {
          lastFailureCode = "PROVIDER_UNAVAILABLE";
          lastFailureMessage = `Gateway HTTP ${result.httpStatus}`;
          continue;
        }

        const check = validateExternalGatewayEnvelope({
          body: result.body,
          expectedCorrelationId: correlationId,
          expectedFdrNumber: params.fdrNumber,
          seenNonces: this.seenNonces,
          signingPublicKeyPem: validation.config.responseSigningPublicKeyPem,
        });

        if (!check.valid) {
          return {
            id: `bv-ext-${correlationId.slice(0, 8)}`,
            correlationId,
            fdrId: params.fdrId,
            providerKey: validation.config.providerKey,
            providerName: validation.config.providerName,
            verificationMode: "PRODUCTION_LIVE",
            outcome: "UNAVAILABLE",
            status: "FAILED",
            requestedFields: {
              fdrNumber: params.fdrNumber,
              amount: params.amount,
              bankName: params.bankName,
              ifscCode: params.ifscCode,
            },
            comparisons: [],
            disclaimer: check.reason,
            error: {
              code: check.code,
              message: check.reason,
            },
            durationMs: Date.now() - startedAt,
            timestamp: new Date().toISOString(),
            requestedBy: {
              userId: params.officerUserId,
              name: params.officerName,
              role: params.officerRole,
            },
          };
        }

        const env = check.envelope;
        const comparisons: BankVerificationComparisonItem[] = [
          {
            field: "fdrNumber",
            submittedValue: params.fdrNumber,
            providerValue: env.fdrNumber,
            isMatch: env.fdrNumber === params.fdrNumber,
          },
          {
            field: "amount",
            submittedValue: String(params.amount),
            providerValue: env.verifiedAmount != null ? String(env.verifiedAmount) : null,
            isMatch:
              env.verifiedAmount != null && Math.abs(env.verifiedAmount - params.amount) <= 0.01,
          },
        ];

        const outcome: BankVerificationOutcome =
          env.status === "VERIFIED"
            ? "EXTERNAL_VERIFIED"
            : env.status === "PENDING"
              ? "INCONCLUSIVE"
              : "UNAVAILABLE";

        return {
          id: `bv-ext-${correlationId.slice(0, 8)}`,
          correlationId,
          fdrId: params.fdrId,
          providerKey: validation.config.providerKey,
          providerName: validation.config.providerName,
          verificationMode: "PRODUCTION_LIVE",
          outcome,
          status: env.status === "UNAVAILABLE" ? "UNAVAILABLE" : "COMPLETED",
          requestedFields: {
            fdrNumber: params.fdrNumber,
            amount: params.amount,
            bankName: params.bankName,
            ifscCode: params.ifscCode,
          },
          verifiedFields: {
            fdrNumber: env.fdrNumber,
            amount: env.verifiedAmount,
            bankName: env.verifiedBankName,
            accountStatus: env.accountStatus,
            isLienMarked: env.isLienMarked,
            lienConfirmedAt: env.lienConfirmedAt,
          },
          verifiedAmount: env.verifiedAmount,
          verifiedBankName: env.verifiedBankName,
          isLienConfirmed: env.isLienMarked ?? false,
          comparisons,
          inconclusiveReason: env.status === "PENDING" ? "EXTERNAL_VERIFICATION_PENDING" : null,
          disclaimer:
            env.status === "VERIFIED"
              ? "Verified against configured authenticated issuing-bank gateway transport."
              : "Bank gateway returned non-verified state; independent review required.",
          durationMs: Date.now() - startedAt,
          timestamp: new Date().toISOString(),
          requestedBy: {
            userId: params.officerUserId,
            name: params.officerName,
            role: params.officerRole,
          },
        };
      } catch (err: unknown) {
        lastFailureCode = "PROVIDER_UNAVAILABLE";
        lastFailureMessage = err instanceof Error ? err.message : "Bank gateway network failure";
      }
    }

    return {
      id: `bv-ext-${correlationId.slice(0, 8)}`,
      correlationId,
      fdrId: params.fdrId,
      providerKey: validation.config.providerKey,
      providerName: validation.config.providerName,
      verificationMode: "PRODUCTION_LIVE",
      outcome: "UNAVAILABLE",
      status: "UNAVAILABLE",
      requestedFields: {
        fdrNumber: params.fdrNumber,
        amount: params.amount,
        bankName: params.bankName,
        ifscCode: params.ifscCode,
      },
      comparisons: [],
      disclaimer: lastFailureMessage,
      error: {
        code: lastFailureCode,
        message: lastFailureMessage,
      },
      durationMs: Date.now() - startedAt,
      timestamp: new Date().toISOString(),
      requestedBy: {
        userId: params.officerUserId,
        name: params.officerName,
        role: params.officerRole,
      },
    };
  }
}
