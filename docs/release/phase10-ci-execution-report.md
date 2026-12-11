# Phase 10A — Actual CI Execution & Root-Cause Remediation Report

**Project:** FDR Guardian AI (SIH26265 — SIH 2026)  
**Branch:** `feature/fdr-ocr-ml`  
**Pushed CI Target Commit SHA:** `5ec7fc9730216a2e5fd0ef13eb0980037d6b9cc3`  
**Workflow File:** `.github/workflows/ci-quality-gate.yml`  
**Date:** 2026-12-09  

---

## 1. Configured CI Platform Execution Evidence

Inspected `origin` (`https://github.com/kishoreselvam2110-crypto/NERI-NIDHI.git`) via GitHub Actions API (`GET /repos/kishoreselvam2110-crypto/NERI-NIDHI/actions/runs`):

- **Workflow Name:** `FDR Guardian AI — CI Quality Gate & Disposable E2E`
- **Execution Run ID:** `48299389947` (Run #1, `event: push`)
- **Commit SHA:** `5ec7fc9730216a2e5fd0ef13eb0980037d6b9cc3` (`feature/fdr-ocr-ml`)
- **Started / Finished:** `2026-12-09T12:13:39Z` – `2026-12-09T12:14:07Z`
- **Overall Conclusion:** **`failure`**
- **URL:** `https://github.com/kishoreselvam2110-crypto/NERI-NIDHI/actions/runs/48299389947`

### Job Step Breakdown (Run `48299389947`)

| Step # | Name | Status | Conclusion |
|---:|---|---|---|
| 1 | Set up job | completed | `success` |
| 2 | Initialize containers (`postgres:17-alpine`) | completed | `success` |
| 3 | Checkout repository | completed | `success` |
| 4 | Setup Node.js 22 | completed | `success` |
| 5 | Install dependencies (`npm ci`) | completed | **`failure`** |
| 6–14 | Migrations, Lint, Typecheck, Prisma Validate, Tests, Local DB Tests, Build, Playwright Chromium & E2E | completed | `skipped` (due to Step 5 failure) |
| 15 | Upload Playwright report on failure | completed | `success` |

---

## 2. Root Causes Diagnosed & Remediated

### 2.1 Primary Failure: Lockfile Sync Mismatch (`npm ci` `EUSAGE`)
- **Root Cause:** Running `npm ci --dry-run` reproduced the exact `Step 5` failure:
  `npm error code EUSAGE — Missing: @emnapi/runtime@ from lock file` (drifted peer dependency resolution for `@napi-rs/wasm-runtime@1.2.6` / `@tailwindcss/oxide-wasm32-wasi@4.3.3`).
- **Repair:** Regenerated `package-lock.json` via `npm install --package-lock-only --no-audit --no-fund` (`EXIT 0`) and verified clean lockfile compliance via `npm ci --dry-run --ignore-scripts` (**`EXIT 0`**).

### 2.2 Secondary Workflow Gaps Caught During Audit
1. **Python ML Dependencies Missing in CI:** `ml-prototype/fdr_review_prioritizer.joblib` is tracked in Git, so `mlScreeningIntegration.test.ts` spawns `python ml-prototype/inference_worker.py` during `npm test`. Added `actions/setup-python@v5` (`3.11`) and `pip install --no-cache-dir scikit-learn==1.5.0 joblib==1.4.2 numpy==1.26.4` to `.github/workflows/ci-quality-gate.yml` before `npm run test:unit`.
2. **Explicit Test Tier Commands:** Updated `.github/workflows/ci-quality-gate.yml` to run `npm run test:unit` and `npm run test:mocked` explicitly alongside `npm run test:db:local` and `npm run test:e2e:browser`.
3. **E2E Query Parameter Alignment (`e2e/fdr.spec.ts`):** Aligned upload `documentType` to `"FDR_CERTIFICATE_SCAN"` and report export query parameters to `type=portfolio_digest`.

---

## 3. Current Execution Gap & Workstation Constraint

- **Manual Commit Hold (Phase 10B Rule):** Automatic commits/pushes are explicitly prohibited in Phase 10B; therefore, a post-fix commit has not been pushed to re-trigger a green GitHub Actions run on commit `HEAD`.
- **Workstation Local Postgres Unavailable:** Neither a local PostgreSQL service nor a running Docker Desktop Linux engine (`dockerDesktopLinuxEngine` named pipe absent) is available on this Windows host.
- **Truthful Reporting:** Local `npm run test:db:local` strictly refuses execution (`EXIT 2`), and DB-seeded Playwright Scenarios 3, 4, and 5 (`e2e/fdr.spec.ts`) are explicitly **SKIPPED** offline until re-executed inside GitHub Actions after pushing the Phase 09/10 commit. Offline isolated browser Scenarios 1, 2, and 6b passed locally against `next start` (`EXIT 0`).
