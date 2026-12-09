# Phase 09A — CI Regression & Test Suite Remediation Report

**Project:** FDR Guardian AI (`SIH26265` — SIH 2026)  
**Branch:** `feature/fdr-ocr-ml` (`HEAD` baseline: `1b951e04888fd7c7edf9df16402ecb8737373886`)  
**Scope:** Reconciling the 23 legacy unit and mocked-service test failures identified at Phase 08 close without weakening Phase 01–08 application security, monetary, storage, lifecycle, or pipeline guarantees.

---

## 1. Baseline & Pre-09A State

Phase 08 recorded:
- `npm run test:unit`: `345` tests (`340` pass, `5` fail, `0` skip)
- `npm run test:mocked`: `459` tests (`440` pass, `18` fail, `1` skip)
- `npm test` (`safe`): `804` tests (`780` pass, `23` fail, `1` skip)

---

## 2. Root-Cause Verification & Remediation Applied

### A.1 Unit Test Repairs
1. **`src/lib/fdr/__tests__/bankVerificationProvider.test.ts` (1 failure resolved)**
   - **Cause:** Phase 04 `toInrDecimal` (`src/lib/fdr/money.ts`) enforces strict INR decimal bounds (`MonetaryValidationError`), superseding legacy `/Deposit amount must be a positive number/`.
   - **Fix:** Updated the non-positive inquiry test to verify `MonetaryValidationError` across `-5000`, `0`, and `NaN` without relaxing `toInrDecimal`.
2. **`src/lib/fdr/__tests__/ocrResourceGovernance.test.ts` (1 failure resolved)**
   - **Cause:** Phase 05 added `MAX_IMAGE_DIMENSION_PX = 4096` check ahead of `MAX_SAFE_IMAGE_PIXELS` (`36_000_000`) in `src/lib/fdr/validation.ts` (`4096 * 4096 = 16.77 MP < 36 MP`), so a `7000x6000` PNG header deterministically triggers `DIMENSIONS_EXCEEDED` before total pixel count.
   - **Fix:** Realigned test `6.1` to assert `DIMENSIONS_EXCEEDED` while preserving decompression bomb dimension checks and `MAX_SAFE_IMAGE_PIXELS` bounds.
3. **`src/lib/fdr/__tests__/pdfRasterizer.test.ts` (1 failure resolved)**
   - **Cause:** `SandboxBankVerificationProvider.verifyInstrument` (`src/lib/fdr/bankVerificationProvider.ts`) is strictly quarantined under real-data containment and returns `outcome: "UNAVAILABLE"`, `status: "UNAVAILABLE"`, `error.code: "SANDBOX_DISABLED"`, never `"SANDBOX_MATCH"` or `"EXTERNAL_VERIFIED"`.
   - **Fix:** Updated assertions to validate the quarantine contract (`UNAVAILABLE`, `SANDBOX_DISABLED`, `verifiedFields === null`, `outcome !== "EXTERNAL_VERIFIED"`).
4. **`src/lib/fdr/__tests__/stage1RegistryLienIntegrity.test.ts` (2 failures resolved)**
   - **Cause:** `MetadataFieldRow.tsx` migrated to `<Badge variant="indigo">` (`REGISTRY_VERIFIED`) vs `<Badge variant="emerald">` (`BANK_CONFIRMED`), and multi-line formatting in `FdrForensicWorkbench.tsx` wrapped `latestBankVerification?.verificationMode === "PRODUCTION_LIVE"` across lines.
   - **Fix:** Updated assertions to check semantic `<Badge variant=...>` tiers and whitespace-normalized Joint Holder `PRODUCTION_LIVE` enforcement.

### A.2 Mocked-Service Test Repairs
1. **`src/lib/fdr/auth.ts` & `src/lib/fdr/__tests__/serviceConfidenceStatus.test.ts` (10 failures resolved)**
   - **Cause:** `getFdrDocuments()` now calls `authorizeFdrActionScope()`, requiring both authenticated `resolveServerActionAuth()` context and `prisma.fdrInstrument.findUnique` lookup. Outside Next.js HTTP requests, `resolveServerActionAuth()` correctly returned `null`.
   - **Fix:** Added a strictly test-gated `AsyncLocalStorage` helper `runWithTestServerActionAuth(actor, fn)` in `src/lib/fdr/auth.ts` (explicitly throws outside isolated test runtimes / in `NODE_ENV=production`), mocked `prisma.fdrInstrument.findUnique` + `prisma.securityAuditEvent.create` + `prisma.fdrDocument.findMany` in-memory, and added explicit negative assertions verifying unauthenticated and cross-institution calls are rejected before querying documents.
2. **`src/lib/fdr/__tests__/fdrIntelligenceViews.test.ts` (5 failures resolved)**
   - **Cause:** Section A (`assignReviewerToInstrument`), Section C (`getInstrumentLifecycleDetail`), and Section D (`transitionReleaseRequest`) hit real Prisma DB methods against offline sentinel `127.0.0.1:59999`.
   - **Fix:** Replaced live sentinel DB calls with explicit in-memory `prisma.$transaction` and `prisma.fdrInstrument.findUnique` stubs (with `finally` restoration and `markDatabaseReachable()`), plus added explicit assertions for `DocumentNotFoundError` and `DatabaseUnavailableError`.
3. **`src/lib/fdr/__tests__/phase23Remediation.test.ts` (3 failures resolved)**
   - **Cause:** Legacy regex checks targeted inline Phase 2.3 route OCR/tx structure superseded by Phase 05 `FdrForensicJob` (`createOrReplayForensicJobTx` / `recordFdrAuditLogTx`) and deprecated `MetadataFieldRow` strings.
   - **Fix:** Replaced brittle inline regex checks with behavior tests verifying `buildInitialStageRecords`, `computeDocumentCompletionStatus`, idempotent `createOrReplayForensicJobTx` replay, and `<Badge variant="amber">` / `<Badge variant="teal">` tier differentiation.
4. **Concurrency Contention Guard (`scripts/run-test-tier.mjs`)**
   - **Cause:** Running 4 heavy test files concurrently (`concurrency: 4`) starved `ml-prototype/inference_worker.py` cold-start past its `15,000 ms` limit when parallel Tesseract/PDF workers executed simultaneously.
   - **Fix:** Bounded `MOCKED_SERVICE` / `safe` tier file concurrency to `2` in `scripts/run-test-tier.mjs` (further runtime cold-start analysis deferred to Phase 09D.3).

---

## 3. Phase 09A Acceptance Results

| Command | Tier | Tests | Passed | Failed | Skipped | Exit Code |
| :--- | :--- | :---: | :---: | :---: | :---: | :---: |
| `npm run test:unit` | `UNIT` | `345` | `345` | `0` | `0` | `0` |
| `npm run test:mocked` | `MOCKED_SERVICE` | `462` | `461` | `0` | `1` *(explicit DB-tier skip in `pipelineValidation.test.ts`)* | `0` |
| `npm test` (`safe`) | Combined | `807` | `806` | `0` | `1` *(explicit DB-tier skip)* | `0` |

All non-DB unit and mocked-service regression suites run strictly offline against `127.0.0.1:59999` with `FDR_STORAGE_PROVIDER=local` and zero access to `.env` shared Supabase.
