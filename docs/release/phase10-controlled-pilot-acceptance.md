# Phase 10F — Controlled Pilot Acceptance & Release Decision

**Project:** FDR Guardian AI  
**Problem Statement:** SIH 2026 — SIH26265  
**Workspace:** `C:\Users\Kishore\OneDrive\Desktop\SIH 2026`  
**Branch:** `feature/fdr-ocr-ml`  
**Latest Committed SHA:** `5ec7fc9730216a2e5fd0ef13eb0980037d6b9cc3` (`origin/feature/fdr-ocr-ml`)  
**Previous Phase 08 Baseline SHA:** `1b951e04888fd7c7edf9df16402ecb8737373886`  
**Date:** 2026-12-09  

---

## 1. Final Technical Classification

**Classification:** **`NOT ACCEPTED`** *(blocked from Controlled Pilot sign-off strictly pending remote CI re-run proof and authorized staging deployment validation; engineering codebase is prepared for staging push)*

### Basis for Classification
1. **Unclosed Remote CI Evidence Gap (Phase 10A):** GitHub Actions Run **`48299389947`** on `5ec7fc9730216a2e5fd0ef13eb0980037d6b9cc3` **failed at Step 5 (`npm ci` `EUSAGE`)**. While the lockfile mismatch (`Missing: @emnapi/runtime@`), missing CI Python ML packages, and E2E query parameters are now repaired locally (`npm ci --dry-run` **EXIT 0**), Phase 10B prohibits automatic commits/pushes — so no green remote CI run covering `npm run test:db:local` and DB-seeded Playwright Scenarios 3/4/5 has yet executed.
2. **Unexecuted Staging Validation (Phase 10D):** No target staging hosting platform, credentials, verified IPv4 Supabase pooler URL (if IPv4-only), or deployment authorization was provisioned, so remote staging checks #1–#14 could not be executed.
3. **Unresolved External Integrations (Phase 10E):** External bank/SFMS gateway (`NOT_CONFIGURED` / `PROVIDER_UNAVAILABLE`), external WORM archive (`NOT_CONFIGURED`), CC-BY-NC-4.0 Kriyam research models (`BLOCKED_BY_LICENSE` by default), and IPv6-only Supabase Postgres host DNS (`AAAA` only) remain restricted.

---

## 2. Actual CI & Local Verification Evidence

### 2.1 GitHub Actions CI Run Evidence
- **Run ID:** `48299389947` (`FDR Guardian AI — CI Quality Gate & Disposable E2E`, commit `5ec7fc9730216a2e5fd0ef13eb0980037d6b9cc3`)
- **Result:** `failure` — Steps 1–4 `success`; Step 5 (`Install dependencies`) `failure` (`npm ci` `EUSAGE: Missing: @emnapi/runtime@`); Steps 6–14 (`prisma migrate deploy`, `lint`, `tsc`, `prisma validate`, tests, `test:db:local`, `build`, `playwright install`, `test:e2e:browser`) `skipped`.
- **Root-Cause Repairs Completed Locally:** Synchronized `package-lock.json` (`npm install --package-lock-only` EXIT `0`; `npm ci --dry-run --ignore-scripts` EXIT `0`), added `setup-python@v5` (`3.11`) + `scikit-learn==1.5.0 joblib==1.4.2 numpy==1.26.4` + explicit `test:unit`/`test:mocked` steps in `.github/workflows/ci-quality-gate.yml`, and fixed `e2e/fdr.spec.ts` parameters (`FDR_CERTIFICATE_SCAN`, `type=portfolio_digest`).

### 2.2 Local Verified Command Counts & Exit Codes
| Command | Exit Code | Counts & Details |
|---|---:|---|
| `npx tsc --noEmit` | `0` | `0` errors |
| `npm run lint` | `0` | **`0` errors, `186` warnings** (reduced from `215` in Phase 09; `no-unused-vars` + `exhaustive-deps` across non-broken UI props left safely untouched) |
| `npx prisma validate` | `0` | Valid schema (`16` migrations) |
| `npm run build` | `0` | Compiled Next.js `15.5.28` bundle (`/fdr`, `/login`, `/admin/dashboard`, 29 API route handlers, 34.6 kB middleware) |
| `npm run test:unit` | `0` | `353` run, **`353` passed**, `0` failed, `0` skipped |
| `npm run test:mocked` | `0` | `463` run, **`462` passed**, `0` failed, **`1` skipped** (`pipelineValidation.test.ts` live PostgreSQL persistence test, deferred to DB tiers) |
| `npm test` (safe gate) | `0` | `816` run, **`815` passed**, `0` failed, **`1` skipped** (`pipelineValidation.test.ts` live PostgreSQL persistence test) |
| `npm run test:db:local` | `2` | **Refused by isolation guard** (`LOCAL_TEST_DATABASE_URL` absent; Docker Desktop Linux engine not running on workstation) |
| `npm run test:e2e:browser` | `0` | `4` tests against compiled `next start` (`NODE_ENV=production`): **`3` passed** (Scenarios 1, 2, 6a, 6b), **`1` skipped** (Scenarios 3/4/5 upload, CSV/PDF export, multi-tenant isolation — gated on `LOCAL_TEST_DATABASE_URL`) |
| `npm run test:supabase` *(Phase 09 baseline run, pre-10A/10B doc/lint/lock edits)* | `0` | **`71` passed**, `0` failed across `10` suites against live Supabase PostgreSQL & private Storage buckets |

### 2.3 All Explicitly Skipped Scenarios
1. `pipelineValidation.test.ts` → `"verifies live PostgreSQL connectivity and persists document record without destructive changes"` (`test:mocked` / `npm test` — skipped intentionally under offline `MOCKED_SERVICE` sentinel; passed under `test:supabase`).
2. `e2e/fdr.spec.ts` → `"Scenario 3, 4 & 5: Upload pipeline, CSV/PDF reports & multi-tenant isolation"` (`test:e2e:browser` — skipped locally because `LOCAL_TEST_DATABASE_URL` is absent; ready for CI `postgres:17-alpine`).

---

## 3. Repository Release Hygiene Summary & Recommended Commit Grouping (Phase 10B)

Per Phase 10B instructions, **no automatic commits were created**. All generated artifacts under `playwright-report/` and `test-results/` are ignored via `.gitignore`. `.next.before-eperm-20261114-113758/` remains preserved intact on disk. `git diff --check` exited `0`.

Recommended clean commit sequence for the user:

1. **Commit 1 — CI Lockfile, Workflow & E2E Reliability**
   - Files: `package-lock.json`, `.github/workflows/ci-quality-gate.yml`, `.gitignore`, `.env.example`, `playwright.config.ts`, `e2e/fdr.spec.ts`, `scripts/run-test-tier.mjs`
   - Purpose: Fix `npm ci` `EUSAGE` lockfile sync, add CI Python ML packages & explicit test-tier commands, ignore Playwright generated outputs, configure sanitized env template & 60s server boot wait.
2. **Commit 2 — Production Security Hardening & Bounded ML Worker**
   - Files: `src/middleware.ts`, `src/app/layout.tsx`, `src/lib/env.ts`, `src/lib/auth/session.ts`, `src/lib/storage/signedAccess.ts`, `src/lib/fdr/mlScreeningService.ts`, `ml-prototype/inference_worker.py`, `src/lib/fdr/__tests__/middlewareSecurityHeaders.test.ts`, `src/lib/fdr/__tests__/mlScreeningIntegration.test.ts`
   - Purpose: Enforce cryptographic per-response nonce CSP in production, harmonize `FDR_AUTH_SECRET`, and implement bounded FIFO + `--daemon` ML worker reuse (`25s` cold daemon boot guard).
3. **Commit 3 — External Integration Boundaries, Readiness Validator & Lint Cleanup**
   - Files: `src/lib/fdr/externalAuditShipper.ts`, `src/lib/fdr/bankGatewayAdapter.ts`, `src/lib/readiness/productionReadiness.ts`, `src/lib/fdr/__tests__/externalIntegrationBoundaries.test.ts`, `src/lib/fdr/__tests__/productionReadiness.test.ts`, `src/app/api/fdr/[fdrId]/documents/[documentId]/barcodes/route.ts`, `src/app/api/fdr/[fdrId]/documents/[documentId]/ela/route.ts`, `src/app/api/fdr/[fdrId]/documents/[documentId]/layout/route.ts`, `src/app/fdr/FdrControlRoom.tsx`, `src/app/fdr/FdrForensicWorkbench.tsx`, `src/lib/fdr/bankVerificationProvider.ts`, `src/lib/fdr/ocrEngine.ts`
   - Purpose: Fail-closed WORM & bank gateway contracts, production readiness check, and safe unused-import warning cleanup (`215 -> 186`).
4. **Commit 4 — Phase 09 & Phase 10 Release Documentation**
   - Files: `docs/release/phase09-*.md` (remaining uncommitted docs), `docs/release/phase10-*.md`

---

## 4. Database, Storage, Build & Security Summary

- **Database & Storage:** Supabase PostgreSQL (`db.djpyafebswcydvexdqzc.supabase.co:5432`) validated with 16 applied migrations (`Database schema is up to date!`). Supabase Storage REST API (`djpyafebswcydvexdqzc.supabase.co`) enforces private buckets (`FDR_STORAGE_PROVIDER=supabase`) and strict MIME allowlists with server-only `SUPABASE_SERVICE_ROLE_KEY`.
- **Network Finding (Verified via `Resolve-DnsName`):**
  - `db.djpyafebswcydvexdqzc.supabase.co` resolves to **IPv6 `AAAA` only** (`2406:da18:1691:a202:0:e3a7:7a85:4219`, zero IPv4 `A` records).
  - `djpyafebswcydvexdqzc.supabase.co` resolves to Cloudflare IPv4 `A` records (`104.18.38.10`, `172.64.149.246`).
  - IPv4-only staging platforms cannot connect directly on port `5432` without a verified Supavisor IPv4 pooler URL.
- **Security & Readiness:** Nonce CSP removes production `script-src 'unsafe-eval'` / `'unsafe-inline'`, `evaluateProductionReadiness()` enforces secret lengths, disabled demo mode (`ENABLE_SYNTHETIC_DEMO_MODE="false"`), private storage, and restricted ML licenses (`CC-BY-NC-4.0` remains `BLOCKED_BY_LICENSE`). Complete variable manifest (no secrets) documented in [phase10-staging-readiness-report.md](file:///c:/Users/Kishore/OneDrive/Desktop/SIH%202026/docs/release/phase10-staging-readiness-report.md).

---

## 5. External Integration Boundaries & Outstanding Risks

1. **Unverified Post-Fix CI Execution:** `ci-quality-gate.yml` changes and `package-lock.json` fix await commit/push and live GitHub Actions verification of `test:db:local` + Playwright DB Scenarios 3–5.
2. **Unprovisioned Staging Target:** Phase 10D 14-point verification awaits target host provisioning and deployment authorization ([phase10-staging-verification-report.md](file:///c:/Users/Kishore/OneDrive/Desktop/SIH%202026/docs/release/phase10-staging-verification-report.md)).
3. **Bank / SFMS Gateway Unavailable:** `NOT_CONFIGURED` / `PROVIDER_UNAVAILABLE`; sandbox remains quarantined (`UNAVAILABLE`). System is **not bank-integrated**.
4. **External WORM Archive Unconfigured:** `NOT_CONFIGURED`; PostgreSQL SHA-256 chain (`auditLog.ts`) is **not DBA-immutable / WORM-protected**.
5. **IPv4 Staging Connectivity Restriction & Remaining Lint Warnings:** Staging hosts without IPv6 egress require verified Supabase Supavisor IPv4 credentials; `186` low-risk `no-unused-vars`/`exhaustive-deps` ESLint warnings remain inventoried in legacy UI/test modules (`0` errors).
6. **ML Advisory Classification:** Internal random-forest prioritizer remains strictly advisory (`ML_ALLOW_NON_COMMERCIAL_RESEARCH="false"`); Kriyam research models remain `BLOCKED_BY_LICENSE`; system is **not fraud-validated**.

---

## 6. Rollback Instructions

1. **Application Code Rollback:** Revert to prior committed checkpoint `5ec7fc9730216a2e5fd0ef13eb0980037d6b9cc3` (`git checkout 5ec7fc9730216a2e5fd0ef13eb0980037d6b9cc3` cleanly before merging) or set `ML_WORKER_REUSE="false"` to disable Python `--daemon` pooling immediately at runtime without code changes.
2. **Database Safety:** Zero schema migrations or destructive DB changes were added in Phase 09 or Phase 10 (`16` historical migrations unchanged). No database downgrade is required.
3. **Build Artifact Recovery:** Preserved `.next.before-eperm-20261114-113758/` remains intact on disk if emergency build rollback is needed locally.
