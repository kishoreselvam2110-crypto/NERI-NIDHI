# Phase 09E — External Audit & Bank Gateway Readiness Report

**Project:** FDR Guardian AI (SIH26265 — SIH 2026)  
**Branch:** `feature/fdr-ocr-ml`  
**Date:** 2026-12-09  

---

## 1. External Immutable Audit Shipping Boundary (E.1)

### Context & Integrity Boundary

The application-level SHA-256 hash chain in `src/lib/fdr/auditLog.ts` verifies sequential integrity across PostgreSQL `FdrAuditLog` rows under ordinary application operations, but **does not provide WORM immutability against a privileged database administrator**.

### Implemented Architecture (`src/lib/fdr/externalAuditShipper.ts`)

- **Provider Contract (`ExternalAuditShippingProvider`):**
  - Default runtime provider `UnconfiguredExternalAuditShipper` returns explicit `state: "NOT_CONFIGURED"` and `wormProtected: false`.
  - **Fail-Closed Honesty:** System never pretends external WORM shipping succeeded when no retention-locked vault is provisioned.
- **Deterministic Export & Integrity (`serializeAuditBatchDeterministic`):**
  - Verifies local PostgreSQL hash chain (`verifyAuditHashChain`) prior to batch export.
  - Sorts entries canonically by `(createdAt ASC, id ASC)` and produces deterministic canonical NDJSON with a `bundleSha256` checksum and deterministic `idempotencyKey` (`SHA-256(firstEventId:lastEventId:count:bundleSha256)`).
- **Redaction (`sanitizeAuditMetadataForExport`):**
  - Strips credential/secret/token keys (`password`, `secret`, `token`, `privateKey`, `apiKey`, `authorization`, `cookie`, `email`, `phone`, `aadhaar`, `panNumber`, `session`), JWT strings, and embedded credential URIs before export.
- **Bounded Retries & Checkpoints (`shipAuditBatchWithRetry`):**
  - Supports bounded retry attempts (`maxRetries <= 3`), monotonic `AuditShippingCheckpoint` tracking (`lastShippedEventId`, `lastBundleSha256`, `totalShippedCount`, `wormRetentionVerified`), and preserves all local PostgreSQL audit rows intact upon transient or permanent external failure (`DELIVERY_FAILED`).

---

## 2. External Bank Verification Gateway Adapter Boundary (E.2)

### Implemented Architecture (`src/lib/fdr/bankGatewayAdapter.ts`)

- **Explicit Fail-Closed States:**
  - Without valid configuration and live transport binding, `ConfiguredExternalBankGatewayAdapter` returns `NOT_CONFIGURED` or `PROVIDER_UNAVAILABLE`.
  - Asynchronous HTTP 202 responses strictly map to `outcome: "INCONCLUSIVE"` with `inconclusiveReason: "EXTERNAL_VERIFICATION_PENDING"`.
- **Credential & Transport Validation (`validateExternalBankGatewayConfig`):**
  - Enforces `https://` endpoints only.
  - Parses X.509 mTLS client certificates (`crypto.X509Certificate`), rejects expired certificates, partial cert/key pairs, or invalid PEM structures as `PROVIDER_UNAVAILABLE`.
  - Parses response-signing public keys (`crypto.createPublicKey`) when asymmetric response signing is configured.
  - Permanently quarantines `SANDBOX` / `SANDBOX_SIMULATED` modes (`SANDBOX_QUARANTINED`).
- **Cryptographic Response & Replay Verification (`validateExternalGatewayEnvelope`):**
  - Enforces strict correlation ID matching, instrument (`fdrNumber`) matching, clock-skew bounds (`<= 300s`), replay nonce deduplication (`REPLAY_DETECTED`), and Ed25519 signature verification when configured.
- **Zero Fabricated Endpoints or Credentials:**
  - No issuing-bank URLs, RBI/SFMS endpoints, client certificates, or fabricated confirmations exist in code or configuration. `SandboxBankVerificationProvider` remains deactivated (`UNAVAILABLE`).

---

## 3. Contract Verification Results

Executed `node --test src/lib/fdr/__tests__/externalIntegrationBoundaries.test.ts` (**EXIT 0**, `5/5` passing) and `npx eslint` (**EXIT 0**, `0` errors):
- `E.1a`: Canonical NDJSON ordering, deterministic `idempotencyKey` / SHA-256 digest, secret/URI redaction — **PASS**
- `E.1b`: Default external audit shipper returns `NOT_CONFIGURED`, `wormProtected: false` — **PASS**
- `E.1c`: Bounded retry recovery & checkpoint progress tracking — **PASS**
- `E.2a`: Unconfigured/partial-mTLS bank adapter fail-closed `NOT_CONFIGURED` / `PROVIDER_UNAVAILABLE` + sandbox quarantine — **PASS**
- `E.2b`: Signed-response Ed25519 verification, duplicate nonce replay rejection (`REPLAY_DETECTED`), and HTTP 202 `EXTERNAL_VERIFICATION_PENDING` mapping — **PASS**
