# Phase 09C — Disposable PostgreSQL & Playwright Browser E2E Report

**Project:** FDR Guardian AI (SIH26265 — SIH 2026)  
**Branch:** `feature/fdr-ocr-ml`  
**Baseline HEAD:** `1b951e04888fd7c7edf9df16402ecb8737373886`  
**Date:** 2026-12-09  

---

## 1. Executive Summary

Phase 09C established automated browser E2E testing with Playwright (`npm run test:e2e:browser`) and defined a CI ephemeral PostgreSQL 17 service pipeline without touching or exposing the shared Supabase PostgreSQL database.

- **`npm run test:e2e:browser`:** **EXIT 0** (`3 passed`, `1 skipped` due to absent local PostgreSQL daemon on workstation, `0 failed`, `20.0s`).
- **`npx eslint playwright.config.ts e2e src/app/login/page.tsx`:** **EXIT 0**.
- **`npm run build`:** **EXIT 0** (includes new `/login` route at `1.56 kB` and updated `TopHeader` sign-out control).
- **`npm run test:db:local` (workstation):** **EXIT 2** (expected strict isolation refusal because `LOCAL_TEST_DATABASE_URL` is absent and no local PostgreSQL daemon is running on the workstation).

---

## 2. Disposable PostgreSQL CI Architecture

### 2.1 GitHub Actions Workflow (`.github/workflows/ci-quality-gate.yml`)

Added a complete CI quality gate with an ephemeral `postgres:17-alpine` service container:

- **Isolated Credentials:** `POSTGRES_USER=fdr_phase26_user`, `POSTGRES_PASSWORD=fdr_phase26_ci_password`, `POSTGRES_DB=fdr_phase26_test`, bound strictly to localhost port `5434` inside the runner.
- **Health Check:** `pg_isready -U fdr_phase26_user -d fdr_phase26_test` (`interval: 5s`, `timeout: 5s`, `retries: 10`).
- **Migrations Applied:** Runs `npx prisma migrate deploy` exclusively against `LOCAL_TEST_DATABASE_URL` (`postgresql://fdr_phase26_user:fdr_phase26_ci_password@localhost:5434/fdr_phase26_test?schema=public`).
- **Ephemeral Lifecycle:** Container starts fresh per CI job and is destroyed automatically upon workflow completion. Never references shared Supabase credentials.
- **Database Guard Verification:** Preserves `validateTestDatabaseTarget` in `src/lib/fdr/__tests__/helpers/dbTestIsolation.ts`, rejecting non-local/non-test targets.

### 2.2 Local DB Test Tier (`scripts/run-test-tier.mjs`)

Expanded `LOCAL_DB_TESTS` to 6 real PostgreSQL suites executed by `npm run test:db:local`:
1. `src/lib/fdr/__tests__/stage2dPostgresRuntime.test.ts`
2. `src/lib/fdr/__tests__/phase04LifecycleIntegrity.test.ts`
3. `src/lib/fdr/__tests__/phase05ForensicPipeline.test.ts`
4. `src/lib/fdr/__tests__/authSecurityHardening.test.ts`
5. `src/lib/fdr/__tests__/phase07DashboardTelemetry.test.ts`
6. `src/lib/fdr/__tests__/e2eForensicPipeline.test.ts`

### 2.3 Workstation Constraint

This Windows workstation does not have a local PostgreSQL service or running Docker daemon installed (`psql` absent, Docker daemon stopped). Therefore:
- Local `npm run test:db:local` correctly refuses execution (`EXIT 2`) rather than falling back to shared Supabase or swallowing database errors.
- Full execution of `npm run test:db:local` and DB-seeded Playwright Scenarios 3/4/5 runs inside the GitHub Actions ephemeral Postgres 17 job or any workstation with PostgreSQL on port `5434` (`LOCAL_TEST_DATABASE_URL` set per `.env.test.example`).

---

## 3. Application Authentication UI Additions

To support genuine end-to-end authentication flows without inventing mock bypasses:
- **`src/app/login/page.tsx`:** Dedicated institution login page backed by `POST /api/auth/login` with redirect to `/fdr`, explicit error handling, and no hardcoded demo credentials.
- **`src/components/shell/TopHeader.tsx` / `src/components/shell/AppShell.tsx` / `src/app/fdr/FdrControlRoom.tsx`:** Added `Sign Out` control calling `POST /api/auth/logout` and routing back to `/login`.

---

## 4. Playwright Browser E2E Suite

### 4.1 Configuration

- **Dependencies:** Installed `@playwright/test` (`package.json` / `package-lock.json`).
- **Config:** `playwright.config.ts` targeting `e2e/` on `127.0.0.1:3219` with headless Chromium.
- **Runner Integration (`scripts/run-test-tier.mjs`):** `npm run test:e2e:browser` strips interfering Windows `HTTP_PROXY`/`HTTPS_PROXY` localhost proxy variables, starts compiled `next start -H 127.0.0.1 -p 3219`, polls `http://127.0.0.1:3219/login`, runs `playwright test`, and cleans up the server process tree (`taskkill /T /F` on Windows) in `finally`.

### 4.2 Scenario Matrix (`e2e/fdr.spec.ts`)

| # | Scenario | Executed Offline / Workstation | Executed in CI with Ephemeral Postgres |
|---|---|---|---|
| 1 | Login page availability & unauthenticated `/fdr` / `/api/fdr/instruments` fail-closed protection | **PASS** | Full DB login + session cookie + `/fdr` + logout revocation |
| 2 | Command Center 12 workspaces navigation & error-free rendering (`demo=1` or authenticated live DB) | **PASS** (rendered 12 tabs with explicit `ENABLE_SYNTHETIC_DEMO_MODE=true` test flag, zero console/page errors) | Full DB authenticated verification across all 12 workspaces |
| 3 | PDF upload, MIME validation, private storage, checksum & forensic job persistence | **SKIPPED** (explicitly gated on `LOCAL_TEST_DATABASE_URL`) | Runs against ephemeral Postgres + private storage test isolation |
| 4 | CSV & PDF export scope, row bounds & formula-injection guard | **SKIPPED** (explicitly gated on `LOCAL_TEST_DATABASE_URL`) | Runs against ephemeral Postgres |
| 5 | Multi-institution tenant isolation boundary | **SKIPPED** (explicitly gated on `LOCAL_TEST_DATABASE_URL`) | Runs against ephemeral Postgres |
| 6 | Security regression: forged `x-fdr-institution-id` / `x-user-role` headers & invalid session cookie rejected | **PASS** | Runs against ephemeral Postgres |

---

## 5. Verification Evidence

| Command | Exit Code | Result |
|---|---:|---|
| `npx eslint playwright.config.ts e2e src/app/login/page.tsx` | 0 | Clean lint |
| `npm run build` | 0 | Compiled production Next.js bundle with `/login` |
| `npm run test:e2e:browser` | 0 | `3 passed`, `1 skipped` (DB scenarios awaiting `LOCAL_TEST_DATABASE_URL`), `0 failed` (`20.0s`) |
