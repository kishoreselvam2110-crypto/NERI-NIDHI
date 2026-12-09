# FDR Guardian AI — Final Integration, Security & Production Acceptance Report (Phase 08)

**Project:** FDR Guardian AI (`SIH26265` — SIH 2026)  
**Assessment Role:** Independent Principal QA Engineer, PostgreSQL Reliability Engineer, Cybersecurity Auditor, Document-Forensics Engineer & Production Acceptance Reviewer  
**Date:** 2026-12-08  
**Prior Phase Reports Audited:**
- `docs/supabase-postgresql-stabilization-report.md` (Phase 01)
- `docs/private-document-storage-report.md` (Phase 02)
- `docs/production-auth-security-report.md` (Phase 03)
- `docs/fdr-workflow-integrity-report.md` (Phase 04)
- `docs/forensic-processing-reliability-report.md` (Phase 05)
- `docs/ml-model-governance-and-integration-report.md` (Phase 06)
- `docs/production-command-center-report.md` (Phase 07)

---

## 1. Actual Test Database Configuration

### Environment Findings & Root Cause of Shared Supabase Pollution
- Runtime `.env` defines shared Supabase PostgreSQL connectivity (`DATABASE_URL` targeting `db.djpyafebswcydvexdqzc.supabase.co:5432/postgres` over IPv6+TLS), `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, and `FDR_STORAGE_PROVIDER`. Credential values are omitted from this report and never logged by test guards.
- Prior to Phase 08, invoking `npm test` executed all 49 test files directly against `.env`, causing suites such as `reactiveSync.test.ts`, `commandCenterQaAndReadiness.test.ts`, `pipelineValidation.test.ts`, and `e2eForensicPipeline.test.ts` to either connect to the shared Supabase project or emit false passes when sandbox network rules blocked DB access (`console.log` swallowing `Can't reach database server`).
- Host database tooling check showed Docker daemon not running (`open //./pipe/docker_engine: The system cannot find the file specified`) and no local PostgreSQL installation at `C:\Program Files\PostgreSQL`.

### 5-Tier Separation Implemented
Created:
- `src/lib/testConfig/databaseIsolation.ts` (`TestExecutionTier`, `DatabaseIsolationError`, `parseDatabaseTarget`, `inspectDefaultEnvDatabaseTarget`, `validateTestDatabaseTarget`, `rethrowNonSkippablePrismaFailure`)
- `scripts/run-test-tier.mjs`
- `.env.test.example` (with `.gitignore` exception `!.env.test.example`)
- `package.json` tiered scripts:

| NPM Script | `FDR_TEST_TIER` | Database Target | Storage Provider | Opt-In / Guard |
| :--- | :--- | :--- | :--- | :--- |
| `npm run test:unit` | `UNIT` | Offline sentinel `127.0.0.1:59999` (`fdr_unit_isolated`) | `local` | Fails if DB/Supabase network reachable or shared `.env` leaked |
| `npm run test:mocked` | `MOCKED_SERVICE` | Offline sentinel `127.0.0.1:59999` | `local` | Service/HTTP unit checks with explicit DB outage simulation |
| `npm test` (`safe`) | `UNIT` + `MOCKED_SERVICE` | Offline sentinel `127.0.0.1:59999` | `local` | Never touches `.env` Supabase PostgreSQL or buckets |
| `npm run test:db:local` | `LOCAL_POSTGRES` | `LOCAL_TEST_DATABASE_URL` or `TEST_DATABASE_URL` (`localhost`/`127.0.0.1` only) | `local` | Exits `2` and refuses remote or `.env` Supabase hosts |
| `npm run test:supabase` | `SUPABASE_INTEGRATION` | `.env` Supabase (`--test-concurrency=1`) | `supabase` | Requires explicit `RUN_SUPABASE_INTEGRATION_TESTS=true`; exits `2` otherwise |
| `npm run test:e2e:browser` | `BROWSER_E2E` | N/A | N/A | Checks for `playwright.config.ts`/`.mjs`; currently reports no browser E2E runner configured |

---

## 2. Test Isolation Verification

- **Unit Guard (`src/lib/fdr/__tests__/testIsolation.test.ts`):** `5/5` tests pass, verifying non-leaking URL parsing (`parseDatabaseTarget`), rejection of Supabase URLs inside `UNIT`, `MOCKED_SERVICE`, and `LOCAL_POSTGRES` tiers, localhost permit checks, `RUN_SUPABASE_INTEGRATION_TESTS=true` opt-in enforcement, and that `rethrowNonSkippablePrismaFailure` never converts Prisma connection/query errors into silent passes.
- **Refusal Verification (`npm run test:db:local`):** With no `LOCAL_TEST_DATABASE_URL` set, execution exited immediately with **`EXIT:2`** (`[Test Isolation] Missing LOCAL_TEST_DATABASE_URL (or TEST_DATABASE_URL). Refusing to run destructive local DB tests against .env shared Supabase.`).
- **Offline Failure-Honesty Hardening:** Updated `reactiveSync.test.ts` and `stage2StorageRecovery.test.ts` to call `markDatabaseUnreachable()` / `markDatabaseReachable()` intentionally where outage behavior is tested, and updated `pipelineValidation.test.ts` so its DB persistence test only runs in real DB tiers (`t.skip` in `UNIT`/`MOCKED_SERVICE`) rather than swallowing `Can't reach database server` into a fake pass.

---

## 3. Supabase Database Results

- **Schema & Migrations Verified Post-Edits:**
  - `npx prisma validate` exited **`0`** (`The schema at prisma\schema.prisma is valid`).
  - `npx prisma migrate status` exited **`0`** against `db.djpyafebswcydvexdqzc.supabase.co:5432`: **`16 migrations found in prisma/migrations`**, **`Database schema is up to date!`**.
  - Phase 01 baseline verified in `supabasePostgresIntegration.test.ts` (`4/4` pass): checks 24 PostgreSQL tables, `$transaction` rollback fidelity without orphan rows, relational persistence (`Institution`, `FdrInstrument`, `FdrDocument`, `FdrExtractedMetadata`, `FdrExtraction`, `FdrFinding`, `FdrAuditLog`), partial unique index enforcement, and cross-session retrieval.
  - Phase 04 constraints verified in `lifecycleIntegrityAndTransactions.test.ts` (`6/6` pass): exercises PostgreSQL check constraints (`fdr_instruments_amount_positive_chk`, `fdr_instruments_no_self_predecessor_chk`), non-overwriting replacement lineage, idempotency, concurrency, and transactional audit logging.
- **Pre-existing Shared Data Preservation:**
  - Baseline verified before Phase 08 integration tests and re-verified immediately after `npm run test:supabase` via `verify_supabase_state.mjs`:
  - `users`: **`2`** (unchanged)
  - `institutions`: **`2`** (unchanged)
  - `fdr_instruments`: **`1`** (unchanged)
  - `fdr_documents`: **`3`** (unchanged)
  - `_prisma_migrations`: **`16`** (unchanged)
  - Zero orphaned ephemeral test rows remain in Supabase.

---

## 4. Supabase Storage Results

- **Private Bucket Architecture (`durablePrivateStorage.test.ts` — `11/11` pass against live Supabase):**
  - Strictly private (`public: false`) buckets: `fdr-original-documents`, `fdr-bank-evidence`, `fdr-forensic-diagnostics`.
  - Storage keys use opaque identifiers rather than institution names or FDR numbers, with strict path-traversal rejection.
  - SHA-256 tamper detection, `>15 MB` rejection prior to write, missing-object handling, fail-closed `StorageUnavailableError` (`503`) during Supabase outage without silent local fallback, and short-lived signed URL scoping verified.
  - **Client Secret Isolation:** Source scan across all `"use client"` `.ts`/`.tsx` files outside `__tests__/` confirmed **0 matches** (`CLIENT_SCAN_DONE`) for `SUPABASE_SERVICE_ROLE_KEY`, `DATABASE_URL`, `FDR_AUTH_SECRET`, and `NEXT_PUBLIC_*`.

---

## 5. MIME-Type Regression Resolution

- **Root Cause:** Phase 02 hardened `SupabaseStorageProvider` (`durablePrivateStorage` bucket policies) to reject default `application/octet-stream` uploads when callers omitted explicit `mimeType` metadata. Two older suites (`e2eForensicPipeline.test.ts` and `pipelineValidation.test.ts`, plus `documentStorage.test.ts` and `stage2StorageRecovery.test.ts`) called `saveDocument(...)` with raw buffers and no `{ mimeType, category }`, causing Supabase bucket upload rejections (`MIME type application/octet-stream is not allowed`).
- **Resolution (Zero Policy Weakening):** Neither bucket MIME allowlists nor validation rules were relaxed, and Supabase was not swapped for local storage. Each failing test fixture now passes explicit `{ mimeType: "application/pdf", category: "ORIGINAL_FDR" }` (or `"image/jpeg"` where testing JPEG uploads) plus `after`/`finally` `deleteDocument` cleanup. Invalid `fileName` property usage in `StorageOperationOptions` was also removed, restored `npx tsc --noEmit` to `exit 0`.
- **Dual-Provider Verification Post-Edit:**
  - **Local Storage (`FDR_STORAGE_PROVIDER=local`):** `documentStorage.test.ts` + `e2eForensicPipeline.test.ts` + `pipelineValidation.test.ts` passed **`43/43`** executable tests (`1` DB persistence test explicitly skipped under `FDR_TEST_TIER=MOCKED_SERVICE`, `0` failed, `LOCAL_STORAGE_E2E_EXIT:0`).
  - **Live Supabase Storage (`FDR_STORAGE_PROVIDER=supabase`):** Both `e2eForensicPipeline.test.ts` (`21/21` pass) and `pipelineValidation.test.ts` (`9/9` pass, including live DB persistence) passed inside `npm run test:supabase` (`SUPABASE_EXIT:0`).

---

## 6. Forensic Pipeline Acceptance

Verified cleanly via `forensicPipelineReliability.test.ts` (`6/6` pass against live Supabase) and `e2eForensicPipeline.test.ts` (`21/21` pass):
- **10-Stage Per-Document Lifecycle:** `FdrForensicJob` and `FdrForensicStageState` persist individual states per stage (`File validation`, `PDF processing`, `OCR`, `QR/barcode extraction`, `Metadata analysis`, `PDF structural/signature inspection`, `ELA`, `Layout analysis`, `Visual-region screening`, `Risk synthesis`). Incomplete/pending/failed/timed-out/unavailable stages prevent marking document analysis `COMPLETE` (`PARTIAL` preserved on timeout).
- **Job Locking, Recovery & Resource Governance:** `120s` lease handling, interrupted job recovery, duplicate upload idempotency, bounded concurrency (`2` concurrent jobs, `1024 MB` RSS guard), `15 MB` upload cap, `4096 px` axis / corrupt `0x0` image bounds, `20`-page PDF cap, single-pass rasterization, and untrusted text sanitization passed.
- **Anti-Prejudgment & Provenance Rules:** Missing metadata/QR codes or ELA anomalies are classified as screening indicators rather than proof of forgery; PDF signatures without trusted CA/CRL report `CERTIFICATE_TRUST_UNKNOWN`; risk synthesis attaches 9-field provenance and prevents correlated multi-pipeline score inflation across DB round-trips.

---

## 7. Authentication and Authorization Results

Verified via `productionAuthSecurity.test.ts` (`8/8` pass against live Supabase), `authentication.test.ts` (`15/15` pass), `middlewareSecurityHeaders.test.ts` (`4/4` pass), and `productionCommandCenter.test.ts` (`6/6` pass):
- **Password & Session Security:** Versioned `scrypt` (`v2`, `N=32768`), complexity enforcement, signed HttpOnly/`SameSite`/`Secure` `fdr_session` cookies, expired/future-clock token rejection, key rotation validation, and elimination of anonymous/header-spoof fallbacks.
- **Multi-Instance PostgreSQL Durability:** Session revocation on logout, password change, role/privilege change, `ALL_SESSIONS_REVOKED`, and failed-login throttling/lockout persist durably in PostgreSQL tables (`auth_sessions`, `revoked_sessions`, `auth_rate_limits`, `security_audit_events`).
- **RBAC & Multi-Institution Tenant Isolation:** Institution-scoped applicants/nodal officers are denied cross-institution access to instruments, documents, signed URLs, findings resolution, `/api/fdr/sync`, and `/api/fdr/reports/export`; non-officers cannot approve release workflows; `Sandbox` bank checks remain quarantined and never promote to `BANK_CONFIRMED` / `EXTERNAL_VERIFIED`.
- **HTTP Security Headers (`src/middleware.ts`):** Injects `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: strict-origin-when-cross-origin`, `Permissions-Policy`, `frame-ancestors 'none'` CSP, production `Strict-Transport-Security`, and origin-checked API CORS preflight. *(Observation: `script-src` still permits `'unsafe-eval' 'unsafe-inline'`.)*

---

## 8. ML Governance Status

Verified on disk (`ml-prototype/models/GOVERNANCE_REGISTRY.json`, `ml-prototype/inference_worker.py`, `src/lib/fdr/mlScreeningService.ts`) and tested via `mlScreeningIntegration.test.ts` (`4/4` pass standalone, `ML_EXIT:0`):

| Artifact / Model ID | Kind / Dataset Basis | Status | SHA-256 Checksum Verified | Default Live State |
| :--- | :--- | :--- | :--- | :--- |
| `fdr_review_prioritizer` | Synthetic FDR triage (`advisory_only`) | Trained & Live-Wired | `b60bc7f85d82d051af4a7b0973911bbd4c9dd48d64d725afdbed21819c9901d5` | Advisory-only screening via `mlScreeningService.ts` (never authorizes approvals) |
| `kriyam_img_tamper_screener` | Track A Image Manipulation (Kriyam, `CC BY-NC 4.0`) | Trained (Research Only) | `39e8b06a392b9d4f65a5a91d5bcce13c0767e5066db0fc93e0e3336e4672961e` | **`BLOCKED_BY_LICENSE`** (`allowNonCommercialResearch=true` required) |
| `kriyam_text_tamper_screener` | Track B Text Tampering (Kriyam, `CC BY-NC 4.0`) | Trained (Research Only) | `794f9671d909700d58650c13cb18323b037748f4fbf70860b9a6733c8e77f862` | **`BLOCKED_BY_LICENSE`** (`allowNonCommercialResearch=true` required) |
| `kriyam_resnet18_image_screening` | Track A ResNet18 | `NOT_TRAINED` | Absent on disk | Disabled / unavailable |
| `doctamper_text_screener` | DocTamper | `NOT_CONFIGURED` | Absent on disk | Disabled / unavailable |

- Fail-closed behavior confirmed for missing artifacts, checksum mismatches, missing Python binary, NaN/Inf/out-of-range inputs, and subprocess timeouts (`15,000 ms` limit; passed cleanly at low concurrency, though sensitive to parallel CPU contention during high-worker mocked test runs).

---

## 9. Full Regression Test & Verification Results

Every verification check below was run **after all code edits** and is reported separately with exact observed exit codes and counts:

| Check / Command | Scope | Tests | Passed | Failed | Skipped | Exit Code | Notes |
| :--- | :--- | :---: | :---: | :---: | :---: | :---: | :--- |
| `npx tsc --noEmit` | Full TypeScript typecheck | — | — | — | — | `0` | Clean pass |
| `npm run build` | Next.js `15.5.28` production build | — | — | — | — | `0` | 32 routes + middleware (`26.0s` compile; `13/13` static pages) |
| `npx prisma validate` | `prisma/schema.prisma` | — | — | — | — | `0` | Schema valid |
| `npx prisma migrate status` | Live Supabase migrations | — | — | — | — | `0` | 16/16 applied, schema up to date |
| `npm run lint` | ESLint across workspace | — | — | — | — | `1` | **12,160 problems (`1,794` errors, `10,366` warnings)** — includes `.next.before-eperm-20261114-113758/` backup dir + pre-existing `src/` errors |
| `$env:RUN_SUPABASE_INTEGRATION_TESTS="true"; npm run test:supabase` | 8 live Supabase PostgreSQL & Storage suites (concurrency `1`) | `71` | `71` | `0` | `0` | `0` | **All 71 tests passed** (`productionAuthSecurity`, `durablePrivateStorage`, `e2eForensicPipeline`, `forensicPipelineReliability`, `lifecycleIntegrityAndTransactions`, `pipelineValidation`, `productionCommandCenter`, `supabasePostgresIntegration`) |
| `FDR_TEST_TIER=MOCKED_SERVICE FDR_STORAGE_PROVIDER=local` storage + E2E check | `documentStorage`, `e2eForensicPipeline`, `pipelineValidation` | `44` | `43` | `0` | `1` | `0` | Verifies local storage adapter parity; DB test explicitly skipped outside DB tier |
| `FDR_TEST_TIER=MOCKED_SERVICE` standalone `mlScreeningIntegration.test.ts` | ML governance & inference worker | `4` | `4` | `0` | `0` | `0` | Cold-start Python execution cleanly under 15s standalone |
| `npm run test:db:local` | Disposable localhost PostgreSQL tier | — | — | — | — | `2` | Cleanly refused execution because `LOCAL_TEST_DATABASE_URL` is absent |
| `npm run test:e2e:browser` | Browser E2E runner check | — | — | — | — | `0` | Reports no Playwright/Cypress runner configured |
| `npm run test:unit` | 27 pure unit files (`UNIT` tier) | `345` | `340` | **`5`** | `0` | `1` | 5 legacy drift failures (details in Section 10) |
| `npm run test:mocked` | 17 mocked-service files (`MOCKED_SERVICE` tier) | `459` | `440` | **`18`** | `1` | `1` | 18 legacy drift / unmocked DB failures (details in Section 10) |
| `npm test` (`safe`) | Combined `unit` + `mocked` (`44` files) | `804` | `780` | **`23`** | `1` | `1` | Strictly isolated from `.env` Supabase |

---

## 10. Known Issues and Remaining Blockers

1. **Legacy Test Suite Drift (`23` failures across `npm test`):**
   - **Unit tier (`5` failures):**
     - `bankVerificationProvider.test.ts:206` expects `/Deposit amount must be a positive number/` but Phase 04 `toInrDecimal` throws `MonetaryValidationError: Monetary amount must be > 0 INR`.
     - `ocrResourceGovernance.test.ts:19` expects `'PIXELS_EXCEEDED'` whereas Phase 05 4096px axis validation returns `'DIMENSIONS_EXCEEDED'`.
     - `pdfRasterizer.test.ts:308` expects `'SANDBOX_MATCH'` whereas Phase 04 quarantined `SandboxBankVerificationProvider` to `'UNAVAILABLE'`.
     - `stage1RegistryLienIntegrity.test.ts:49,152` checks deprecated light-mode badge class strings / old `MetadataFieldRow.tsx` copy (`2` assertions).
   - **Mocked tier (`18` failures):**
     - `fdrIntelligenceViews.test.ts` (`5` failures): invokes real `lifecycleService` DB methods (`assignReviewerToInstrument`, `getInstrumentLifecycleDetail`, `transitionReleaseRequest`) against offline sentinel DB `127.0.0.1:59999` without Prisma mocks.
     - `serviceConfidenceStatus.test.ts` (`10` failures): calls `getFdrDocuments()` without mocking Phase 03 server-action authentication (`Unauthorized: Authentication required`).
     - `phase23Remediation.test.ts` (`3` failures): performs source-code regex assertions for Phase 2.3 inline route OCR/tx structure replaced by Phase 05 `FdrForensicJob` orchestration and deprecated `MetadataFieldRow` tier strings.
2. **ESLint Failure (`1,794` errors / `10,366` warnings):** ESLint parses unignored backup build directory `.next.before-eperm-20261114-113758/` alongside pre-existing `@typescript-eslint/no-explicit-any` and unused variable violations across `src/`.
3. **No Live Bank Verification Adapter:** External bank SFMS / RTGS / branch confirmation integration is not connected (`SandboxBankVerificationProvider` stays quarantined as `UNAVAILABLE`).
4. **No Automated Browser E2E Suite or Host Disposable PostgreSQL:** Browser E2E tests (`Playwright`/`Cypress`) are absent, and `LOCAL_TEST_DATABASE_URL` / local PostgreSQL daemon is not provisioned on this workstation for `test:db:local`.
5. **Audit Log Immutability Boundary (`auditLog.ts`):** Application-level SHA-256 hash chaining detects ordinary row edits only; as verified in `lifecycleIntegrityAndTransactions.test.ts`, it is **not** tamper-proof against a privileged Supabase DB administrator without external append-only log shipping (WORM storage) or RLS/role separation.

---

## 11. Production Deployment Prerequisites

Before permitting general production regulatory or financial operations, complete all items below:
1. Configure a production-grade **Bank Verification Gateway** (real SFMS / RBI / issuing-bank API credentials, mTLS/signing, and audit trail) to supply `BANK_CONFIRMED` evidence.
2. Clean up `eslint.config.mjs` ignores (exclude `.next*` backup directories and artifacts), remove stale `.next.before-eperm-*` folder, and fix or triage remaining `src/` lint errors so `npm run lint` exits `0`.
3. Reconcile or retire the `23` pre-Phase-05 legacy unit/mocked test assertions (replacing stale mocks, supplying server auth context in `serviceConfidenceStatus.test.ts`, and rewriting `phase23Remediation.test.ts` / `fdrIntelligenceViews.test.ts` against current Phase 03–05 contracts) so `npm test` achieves `0` failures.
4. Provision an isolated local PostgreSQL instance (or ephemeral CI PostgreSQL container) for `npm run test:db:local`, plus Playwright browser E2E smoke tests covering `/fdr` login, 12 workspaces, upload, and export.
5. Configure **external append-only WORM audit shipping** (or restricted PostgreSQL audit table privileges blocking `UPDATE`/`DELETE`) and enforce **strict nonce-based CSP** (removing `'unsafe-eval'` / `'unsafe-inline'` in `src/middleware.ts`), while explicitly keeping `ENABLE_SYNTHETIC_DEMO_MODE` unset/false and `ML` commercial restrictions enforced.
6. Confirm production network infrastructure supports Supabase IPv6 direct PostgreSQL (`db.djpyafebswcydvexdqzc.supabase.co:5432`, `?sslmode=require`) or resolve Supabase Supavisor IPv4 pooler routing (`aws-0-ap-south-1` previously returned `tenant/user not found` in Phase 01).

---

## 12. Final Acceptance Classification

### Classification: **`ACCEPTED WITH RESTRICTIONS`**
*(Controlled Staging / Pilot Technical Evaluation: **APPROVED WITH EXPLICIT RESTRICTIONS**; Unattended Live Production & Legally Binding Financial Release Authorization: **BLOCKED** pending Section 11 prerequisites.)*

**Justification:**
- **Passed Gate Criteria:** All live integration, security, lifecycle, storage, forensic pipeline, command center, ML governance, schema migration (`16/16`), TypeScript (`tsc --noEmit`), and Next.js build checks (`npm run build`) passed **`71/71`** against live Supabase and **`43/43`** non-DB under local storage with **zero** destructive impact on pre-existing Supabase records (`users: 2`, `institutions: 2`, `fdr_instruments: 1`, `fdr_documents: 3`).
- **Restrictions Requiring Remediation Before Unrestricted Production:** Pre-existing `npm run lint` failures (`1,794` errors), `23` legacy pre-Phase-05 unit/mocked test drift failures, lack of external live Bank verification APIs, lack of automated Playwright E2E / local CI Postgres daemon, and non-WORM DBA audit-chain exposure.

---

### Five Remaining Production Risks
1. **DBA / Superuser Audit-Log Alteration Risk:** Because `FdrAuditLog` SHA-256 hash chaining lives solely inside the application PostgreSQL schema without external immutable WORM shipping or restricted DB role policies, a compromised DB superuser credential could rewrite and re-hash history.
2. **Legacy Regression Noise Masking Future Regressions:** Leaving `23` failing legacy tests in `npm test` and `1,794` ESLint errors in `npm run lint` desensitizes CI gates and risks hiding newly introduced regressions behind "known red" builds.
3. **Script-Src CSP Permissiveness (`'unsafe-eval' 'unsafe-inline'`):** `src/middleware.ts` preserves relaxed script directives, weakening defense-in-depth against stored/reflected XSS if an unsanitized rendering path is ever introduced.
4. **External Connectivity Single-Path & Pooler Failure:** Live database connectivity currently relies on direct IPv6 PostgreSQL (`db.<ref>.supabase.co:5432`) because Supavisor pooler failed with `tenant/user not found` in Phase 01; IPv4-only PaaS workers or high connection concurrency could fail under load without working PgBouncer/Supavisor pooling.
5. **Cold-Start Python Subprocess Contention:** Under heavy concurrent load, Python `ml-prototype/inference_worker.py` startup can approach its `15,000 ms` per-call timeout (requiring fail-closed fallback, degrading advisory prioritization throughput unless warmed or queued separately).

---

### Precise Recommendation for Phase 09
Execute **Phase 09 — CI Gate Hygiene, Production Hardening & External Bank Gateway Integration**:
1. Add `.next*` ignore & remove `.next.before-eperm-*`, resolve all TypeScript ESLint violations so `npm run lint` returns `exit 0`, and update/migrate the `23` drifted pre-Phase-05 tests so `npm test` (`UNIT` + `MOCKED_SERVICE`) exits `0` in CI alongside PostgreSQL service container execution of `npm run test:db:local`.
2. Add Playwright E2E regression tests covering authenticated SSR `/fdr` load, all 12 workspaces, upload-to-pipeline transition, and CSV/PDF export.
3. Harden production deployment controls: configure IPv4-compatible Supabase connection pooling, move CSP to strict nonces, ship `FdrAuditLog` / `SecurityAuditEvent` digests to external append-only WORM storage, and wire a real mTLS/signed Bank Verification Gateway adapter behind the existing quarantine interface.
