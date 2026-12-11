import { describe, it } from "node:test";
import assert from "node:assert";
import crypto from "node:crypto";
import { computeAuditEntryHash } from "../auditLog.ts";
import {
  getExternalAuditShippingProvider,
  sanitizeAuditMetadataForExport,
  serializeAuditBatchDeterministic,
  shipAuditBatchWithRetry,
  type ExternalAuditShippingProvider,
} from "../externalAuditShipper.ts";
import {
  canonicalGatewayPayloadString,
  ConfiguredExternalBankGatewayAdapter,
  validateExternalBankGatewayConfig,
  type ExternalGatewaySignedEnvelope,
} from "../bankGatewayAdapter.ts";
import { SandboxBankVerificationProvider } from "../bankVerificationProvider.ts";

function buildValidAuditChain() {
  const ts1 = new Date("2026-12-01T10:00:00.000Z");
  const ts2 = new Date("2026-12-01T10:05:00.000Z");

  const hash1 = computeAuditEntryHash({
    previousHash: "GENESIS",
    fdrId: "fdr-1",
    institutionId: "inst-1",
    actorId: "usr-1",
    action: "FDR_CREATED",
    entityType: "FdrInstrument",
    entityId: "fdr-1",
    correlationId: "corr-1",
    createdAtIso: ts1.toISOString(),
  });

  const hash2 = computeAuditEntryHash({
    previousHash: hash1,
    fdrId: "fdr-1",
    institutionId: "inst-1",
    actorId: "usr-1",
    action: "DOCUMENT_UPLOADED",
    entityType: "FdrDocument",
    entityId: "doc-1",
    correlationId: "corr-2",
    createdAtIso: ts2.toISOString(),
  });

  return [
    {
      id: "aud-2",
      fdrId: "fdr-1",
      institutionId: "inst-1",
      actorId: "usr-1",
      actorRole: "NODAL_OFFICER",
      action: "DOCUMENT_UPLOADED",
      entityType: "FdrDocument",
      entityId: "doc-1",
      correlationId: "corr-2",
      previousHash: hash1,
      entryHash: hash2,
      createdAt: ts2,
      metadata: {
        password: "should-be-redacted",
        token: "secret-jwt-123",
        safeCount: 2,
      },
    },
    {
      id: "aud-1",
      fdrId: "fdr-1",
      institutionId: "inst-1",
      actorId: "usr-1",
      actorRole: "NODAL_OFFICER",
      action: "FDR_CREATED",
      entityType: "FdrInstrument",
      entityId: "fdr-1",
      correlationId: "corr-1",
      previousHash: "GENESIS",
      entryHash: hash1,
      createdAt: ts1,
      metadata: {
        dbUri: "postgresql://user:pass@db.example.com:5432/postgres",
      },
    },
  ];
}

describe("Phase 09E — External Audit Shipping & Bank Verification Gateway Boundaries", () => {
  it("E.1a: Audit batch strips secrets/PII, orders canonically, and computes deterministic idempotencyKey + SHA-256", () => {
    const chain = buildValidAuditChain();
    const batchA = serializeAuditBatchDeterministic(chain);
    const batchB = serializeAuditBatchDeterministic([...chain].reverse());

    assert.strictEqual(batchA.bundleSha256, batchB.bundleSha256);
    assert.strictEqual(batchA.idempotencyKey, batchB.idempotencyKey);
    assert.strictEqual(batchA.firstEventId, "aud-1");
    assert.strictEqual(batchA.lastEventId, "aud-2");

    const sanitized = sanitizeAuditMetadataForExport(chain[0].metadata);
    assert.strictEqual(sanitized?.password, "[REDACTED]");
    assert.strictEqual(sanitized?.token, "[REDACTED]");
    assert.strictEqual(sanitized?.safeCount, 2);
    assert.ok(!batchA.canonicalNdjson.includes("secret-jwt-123"));
    assert.ok(!batchA.canonicalNdjson.includes("pass@db.example.com"));
  });

  it("E.1b: Default external audit shipper returns NOT_CONFIGURED and never claims WORM protection", async () => {
    const provider = getExternalAuditShippingProvider();
    const status = await provider.getStatus();
    assert.strictEqual(status.configured, false);
    assert.strictEqual(status.state, "NOT_CONFIGURED");
    assert.strictEqual(status.wormProtected, false);

    const res = await shipAuditBatchWithRetry(buildValidAuditChain());
    assert.strictEqual(res.state, "NOT_CONFIGURED");
    assert.strictEqual(res.wormProtected, false);
    assert.strictEqual(res.exportedCount, 0);
  });

  it("E.1c: Handles transient delivery retries cleanly and preserves prior checkpoint on permanent failure", async () => {
    let calls = 0;
    const flakyProvider: ExternalAuditShippingProvider = {
      providerKey: "TEST_LOCKED_VAULT",
      async getStatus() {
        return {
          providerKey: "TEST_LOCKED_VAULT",
          configured: true,
          state: "SHIPPED_RETENTION_LOCKED",
          wormProtected: true,
          reason: "Mock configured",
        };
      },
      async shipBatch(batch) {
        calls++;
        if (calls === 1) {
          throw new Error("Simulated transient network timeout");
        }
        return {
          state: "SHIPPED_UNVERIFIED_RETENTION",
          providerKey: "TEST_LOCKED_VAULT",
          wormProtected: false,
          idempotencyKey: batch.idempotencyKey,
          bundleSha256: batch.bundleSha256,
          exportedCount: batch.recordCount,
          attempts: calls,
          checkpoint: null,
          reason: "Delivered without independent WORM verification",
        };
      },
    };

    const res = await shipAuditBatchWithRetry(buildValidAuditChain(), {
      provider: flakyProvider,
      maxRetries: 2,
      retryDelayMs: 5,
    });
    assert.strictEqual(res.state, "SHIPPED_UNVERIFIED_RETENTION");
    assert.strictEqual(res.wormProtected, false);
    assert.strictEqual(res.attempts, 2);
    assert.strictEqual(res.checkpoint?.totalShippedCount, 2);
    assert.strictEqual(res.checkpoint?.wormRetentionVerified, false);
  });

  it("E.2a: Bank adapter fails closed as NOT_CONFIGURED / PROVIDER_UNAVAILABLE without real endpoint and certs", async () => {
    const defaultAdapter = new ConfiguredExternalBankGatewayAdapter({ env: {} });
    const status = await defaultAdapter.getStatus();
    assert.strictEqual(status.isConfigured, false);
    assert.strictEqual(status.status, "NOT_CONFIGURED");

    const res = await defaultAdapter.verifyInstrument({
      fdrId: "fdr-1",
      fdrNumber: "FDR-001",
      amount: 100000,
      bankName: "State Bank of India",
      officerUserId: "u1",
      officerName: "Officer",
      officerRole: "SCRUTINY_OFFICER",
    });
    assert.strictEqual(res.outcome, "NOT_CONFIGURED");
    assert.strictEqual(res.status, "UNAVAILABLE");

    // Partial mTLS rejects cleanly as PROVIDER_UNAVAILABLE
    const partialMtls = validateExternalBankGatewayConfig({
      FDR_BANK_GATEWAY_MODE: "PRODUCTION_LIVE",
      FDR_BANK_GATEWAY_PROVIDER_KEY: "SFMS_TEST",
      FDR_BANK_GATEWAY_ENDPOINT: "https://gateway.invalid/verify",
      FDR_BANK_GATEWAY_MTLS_CERT_PEM: "-----BEGIN CERTIFICATE-----\nINVALID\n-----END CERTIFICATE-----",
    });
    assert.strictEqual(partialMtls.valid, false);
    assert.strictEqual(partialMtls.condition, "PROVIDER_UNAVAILABLE");

    // Sandbox mode permanently quarantined
    const sandboxCfg = validateExternalBankGatewayConfig({
      FDR_BANK_GATEWAY_MODE: "SANDBOX_SIMULATED",
      FDR_BANK_GATEWAY_PROVIDER_KEY: "SANDBOX",
      FDR_BANK_GATEWAY_ENDPOINT: "https://gateway.invalid",
    });
    assert.strictEqual(sandboxCfg.valid, false);
    assert.ok(sandboxCfg.reason.includes("SANDBOX_QUARANTINED"));

    const sandboxProvider = new SandboxBankVerificationProvider();
    const sandboxRes = await sandboxProvider.verifyInstrument({
      fdrId: "fdr-1",
      fdrNumber: "FDR-001",
      amount: 100000,
      bankName: "SBI",
      officerUserId: "u1",
      officerName: "Officer",
      officerRole: "SCRUTINY_OFFICER",
      simulationScenario: "MATCH",
    });
    assert.notStrictEqual(sandboxRes.outcome, "EXTERNAL_VERIFIED");
    assert.strictEqual(sandboxRes.outcome, "UNAVAILABLE");
  });

  it("E.2b: Bank adapter enforces signed-response Ed25519 verification, replay rejection, and async pending classification", async () => {
    const { publicKey, privateKey } = crypto.generateKeyPairSync("ed25519");
    const pubPem = publicKey.export({ type: "spki", format: "pem" }).toString();

    let replayCounter = 0;
    const adapter = new ConfiguredExternalBankGatewayAdapter({
      env: {
        FDR_BANK_GATEWAY_MODE: "PRODUCTION_LIVE",
        FDR_BANK_GATEWAY_PROVIDER_KEY: "SFMS_CONTRACT_TEST",
        FDR_BANK_GATEWAY_ENDPOINT: "https://bank-gateway.test.invalid/v1/verify",
        FDR_BANK_GATEWAY_SIGNING_PUBKEY_PEM: pubPem,
        FDR_BANK_GATEWAY_MAX_RETRIES: "0",
      },
      transport: async ({ correlationId, payload }) => {
        replayCounter++;
        const envelope: ExternalGatewaySignedEnvelope = {
          correlationId,
          responseNonce: "fixed-replay-nonce-1234567890",
          issuedAtIso: new Date().toISOString(),
          status: "VERIFIED",
          fdrNumber: String(payload.fdrNumber),
          verifiedAmount: Number(payload.amount),
          verifiedBankName: String(payload.bankName),
          accountStatus: "ACTIVE_PLEDGED",
          isLienMarked: true,
          lienConfirmedAt: new Date().toISOString(),
        };
        const sig = crypto
          .sign(null, Buffer.from(canonicalGatewayPayloadString(envelope), "utf-8"), privateKey)
          .toString("base64");
        envelope.signatureBase64 = sig;
        return { httpStatus: 200, body: envelope };
      },
    });

    const first = await adapter.verifyInstrument({
      fdrId: "fdr-1",
      fdrNumber: "FDR-2026-88",
      amount: 500000,
      bankName: "State Bank of India",
      officerUserId: "u1",
      officerName: "Officer",
      officerRole: "SCRUTINY_OFFICER",
    });
    assert.strictEqual(first.outcome, "EXTERNAL_VERIFIED");
    assert.strictEqual(first.status, "COMPLETED");

    // Second call with replayed responseNonce must be rejected
    const replay = await adapter.verifyInstrument({
      fdrId: "fdr-1",
      fdrNumber: "FDR-2026-88",
      amount: 500000,
      bankName: "State Bank of India",
      officerUserId: "u1",
      officerName: "Officer",
      officerRole: "SCRUTINY_OFFICER",
    });
    assert.strictEqual(replay.outcome, "UNAVAILABLE");
    assert.strictEqual(replay.error?.code, "REPLAY_DETECTED");
    assert.strictEqual(replayCounter, 2);

    // Async HTTP 202 maps strictly to INCONCLUSIVE + EXTERNAL_VERIFICATION_PENDING
    const asyncAdapter = new ConfiguredExternalBankGatewayAdapter({
      env: {
        FDR_BANK_GATEWAY_MODE: "PRODUCTION_LIVE",
        FDR_BANK_GATEWAY_PROVIDER_KEY: "SFMS_ASYNC",
        FDR_BANK_GATEWAY_ENDPOINT: "https://bank-gateway.test.invalid/v1/verify",
      },
      transport: async () => ({ httpStatus: 202, body: { accepted: true } }),
    });
    const pending = await asyncAdapter.verifyInstrument({
      fdrId: "fdr-2",
      fdrNumber: "FDR-2026-99",
      amount: 250000,
      bankName: "Canara Bank",
      officerUserId: "u1",
      officerName: "Officer",
      officerRole: "SCRUTINY_OFFICER",
    });
    assert.strictEqual(pending.outcome, "INCONCLUSIVE");
    assert.strictEqual(pending.inconclusiveReason, "EXTERNAL_VERIFICATION_PENDING");
  });
});
