# PHASE 01 — SUPABASE POSTGRESQL INTEGRATION AND PRISMA STABILIZATION REPORT

**Project:** FDR Guardian AI — SIH 2026 — SIH26265  
**Workspace:** `C:\Users\Kishore\OneDrive\Desktop\SIH 2026`  
**Audit / Stabilization Date:** 2026-12-07  
**Prisma Version:** `6.19.3` | **PostgreSQL Engine:** `PostgreSQL 17.11 (Supabase)` | **Next.js:** `15.5.28`  
**Phase Status:** **COMPLETE & VERIFIED ON LIVE SUPABASE** *(with documented legacy offline-test isolation findings)*

---

## 1. Executive Summary

Phase 01 established verified, TLS-encrypted PostgreSQL connectivity against the user's Supabase project (`db.djpyafebswcydvexdqzc.supabase.co:5432`), reconciled an uninitialized `_prisma_migrations` history against pre-existing database tables without data loss, deployed all 3 missing migrations cleanly, and proved end-to-end persistence and transaction rollback via a live integration suite.

- **Connectivity Root Cause Resolved:** Initial DNS checks returned `NXDOMAIN` while the Supabase project was paused. Once active, `db.djpyafebswcydvexdqzc.supabase.co` resolved via IPv6 (`2406:da18:1691:a202:0:e3a7:7a85:4219`, `ap-south-1`). Updated `.env` `DATABASE_URL` to enforce `?sslmode=require` while preserving the exact user-provided host, database, and credentials.
- **Zero-Data-Loss Migration Reconciliation:** Live inspection discovered **21 pre-existing tables** and historical rows (corresponding to migrations #1–#10) with **no `_prisma_migrations` table**. Baselining migrations #1–#10 (`prisma migrate resolve --applied`) followed by `prisma migrate deploy` applied migrations #11–#13 cleanly—bringing the database to **24 tables, 73 indexes, and 13 applied migrations** with zero lost or altered historical data.
- **Live PostgreSQL Integration Suite (`supabasePostgresIntegration.test.ts`):** **4 / 4 tests PASS** against live Supabase (and fail loudly with `PrismaClientInitializationError` when the database is unreachable).

---

## 2. Actual Connection Mode & Environment Configuration

### 2.1 Verified Runtime & Migration Connection Mode
- **Connection Mode:** Direct PostgreSQL over IPv6 + TLS (`ssl=on`, enforced via `?sslmode=require`).
- **Redacted `.env` Connection Metadata:**
  - `protocol`: `postgresql:`
  - `host`: `db.djpyafebswcydvexdqzc.supabase.co`
  - `port`: `5432`
  - `database/path`: `/postgres`
  - `query`: `?sslmode=require`
- **Supavisor Pooler Check:** Probed `aws-0-ap-south-1.pooler.supabase.com` (`:5432` and `:6543`); TCP connects, but tenant auth on `aws-0-ap-south-1` returned `FATAL: (ENOTFOUND) tenant/user postgres.djpyafebswcydvexdqzc not found` (likely hosted on a different Supavisor cluster shard such as `aws-1-ap-south-1` or `aws-0-*` when copied from Connect UI). Direct `5432` over IPv6 succeeded reliably (`PostgreSQL 17.11`).
- **Shadow Database:** None configured and none required (`prisma migrate deploy` runs cleanly without a shadow DB; never set shadow DB equal to primary DB).
- **Important Deployment Caveat:** Serverless or IPv4-only runtimes (e.g., Vercel or IPv4-only Docker runners) cannot connect to an IPv6-only `db.<ref>.supabase.co:5432` host unless either the exact Supavisor Session/Transaction Pooler URI from *Supabase Dashboard → Connect* is used or Supabase's IPv4 add-on is enabled.

---

## 3. Schema Repairs & Inspection (`prisma/schema.prisma`)

Full audit of all 607 lines (`24` models, `8` enums):

- **`FdrBankVerificationRequest` (Lines 427–460):** Verified `@id`, `fdrId` FK (`onDelete: Cascade`), `correlationId @unique`, `@db.Decimal(15, 2)` on `requestedAmount` and `verifiedAmount`, 4 explicit `@@index` clauses, and `@@map("fdr_bank_verification_requests")` at line 459. No broken syntax or invalid field declarations exist.
- **Relations, Cascades & Constraints:** Verified bidirectional relations across `User`, `Institution`, `Facility`, `Faculty`, `Application`, `FdrInstrument` (including self-relation `FdrReplacements` with `onDelete: SetNull`), `FdrDocument` and its 7 child entities (`onDelete: Cascade`), `FdrAlert`, `FdrRiskFinding`, `FdrAssignment`, `FdrAuditLog` (`onDelete: SetNull`), and `FdrStorageCleanupJob`.
- **Schema Repairs Applied:** **None needed** (`npx prisma validate` passed cleanly; Prisma Client `v6.19.3` generated in `767ms`).

---

## 4. Migration History & Reconciliation (`prisma/migrations/`)

### 4.1 Pre-Migration Discovery in Live Supabase
Before applying changes, inspecting `public` schema revealed:
- **21 tables** (`applications` through `users`), **8 enums**, and **63 indexes** already existed, populated with pre-existing records:
  - `users`: `2`, `institutions`: `2`, `fdr_instruments`: `1`, `fdr_documents`: `3`, `document_extractions`: `3` (`confidenceScore`: `0.98`, `0.59`, `0.32`), `document_metadata`: `2`, `document_ela_results`: `2`, `document_visual_regions`: `34`, `fdr_alerts`: `4`, `fdr_audit_logs`: `4`, `fdr_risk_findings`: `41`.
- **`_prisma_migrations` was absent**, and the last 3 migrations (`20261107200000`, `20261111234500`, `20261115000000`) had **not** been applied (`fdr_assignments`, `fdr_storage_cleanup_jobs`, and `document_extractions.confidenceStatus` were missing; `confidenceScore` was `NOT NULL DEFAULT 0.0`).

### 4.2 Reconciliation & Deployment Executed
1. **Verified column-for-column parity** of all 21 live tables against migrations #1–#10 via `information_schema.columns`.
2. **Baselined migrations #1–#10** using `prisma migrate resolve --applied <migration>` (`20261027000000_init` through `20261027210000_bank_verification_provider`).
3. **Verified pending delta** via `prisma migrate status` (confirmed strictly #11–#13 pending).
4. **Deployed pending migrations #11–#13** via `prisma migrate deploy`:
   - `20261107200000_durable_assignments_and_storage_reconciliation`
   - `20261111234500_nullable_ocr_confidence_and_status`
   - `20261115000000_drop_confidence_status_default`
5. **Post-Deploy Verification:** `prisma migrate status` reports **`Database schema is up to date!`** (`13` rows in `_prisma_migrations`, all with non-null `finished_at`).

---

## 5. Tables & Indexes Verified in Live Supabase

- **Public Tables Verified (`24` domain tables + `_prisma_migrations`):**
  `users`, `institutions`, `facilities`, `faculties`, `applications`, `fdr_instruments`, `fdr_documents`, `document_extractions`, `document_field_corrections`, `document_metadata`, `document_barcodes`, `document_ela_results`, `document_layout_findings`, `document_visual_regions`, `fdr_verification_events`, `fdr_bank_verification_requests`, `fdr_renewal_requests`, `fdr_release_requests`, `fdr_alerts`, `fdr_risk_findings`, `fdr_audit_logs`, `fdr_assignments`, `fdr_storage_cleanup_jobs`, plus `_prisma_migrations`.
- **Indexes Verified (`73` indexes total in `public`):**
  All PKs, unique keys, foreign-key/query indexes, and the raw PostgreSQL partial unique index:
  `fdr_assignments_fdrId_active_unique_idx ON fdr_assignments("fdrId") WHERE "status" = 'ACTIVE'`.
- **Migrated Column Verification (`document_extractions`):**
  - `confidenceScore`: `double precision`, `is_nullable = YES`, `column_default = null`
  - `confidenceStatus`: `text`, `is_nullable = YES`, `column_default = null`

---

## 6. Real Database Tests & Persistence Verification

### 6.1 Added Live PostgreSQL Integration Suite
Created [supabasePostgresIntegration.test.ts](file:///c:/Users/Kishore/OneDrive/Desktop/SIH%202026/src/lib/fdr/__tests__/supabasePostgresIntegration.test.ts), which connects directly to `DATABASE_URL` with zero mocks or silent fallbacks:

| Test Case | Verified Behavior | Live Supabase Result | Offline / Blocked Behavior |
| :--- | :--- | :---: | :--- |
| **Test 1** | Direct connection, 24+ tables, 13+ finished migrations | **PASS (514ms)** | Fails with `PrismaClientInitializationError` |
| **Test 2** | Interactive `$transaction` rollback leaves 0 orphan rows | **PASS (715ms)** | Cancelled on DB init failure |
| **Test 3** | Atomic persistence of `User`, `Institution`, `FdrInstrument` (`Decimal`), `FdrDocument`, `DocumentMetadata`, `DocumentExtraction` (`null` confidence + `UNMEASURED`), `FdrRiskFinding`, `FdrAuditLog`, `FdrAssignment`, plus partial unique index rejection (`P2002`) | **PASS (3076ms)** | Cancelled on DB init failure |
| **Test 4** | Fresh `PrismaClient` session retrieves all nested institutional & document relations (`amount = 1500000.75`) | **PASS (3481ms)** | Cancelled on DB init failure |

All ephemeral `p01_*` test rows are deleted in `after()`, leaving pre-existing database records intact.

### 6.2 Full Check & Test Matrix (Current Workspace)

| Command | Context | Result | Notes |
| :--- | :--- | :---: | :--- |
| `prisma validate` | Schema validation | **PASS (Exit 0)** | Valid |
| `prisma generate` | Client codegen (`v6.19.3`) | **PASS (Exit 0)** | Generated in `767ms` |
| `prisma migrate status` | Connected to Supabase (`BypassSandbox: true`) | **PASS (Exit 0)** | `13 migrations`, `Database schema is up to date!` |
| `supabasePostgresIntegration.test.ts` | Connected to Supabase (`BypassSandbox: true`) | **4 / 4 PASS** | `10.1s` |
| `supabasePostgresIntegration.test.ts` | Offline sandbox (`BypassSandbox: false`) | **FAIL loudly (Exit 1)** | `PrismaClientInitializationError` (no silent mock pass) |
| `npx tsc --noEmit` | TypeScript compilation | **PASS (Exit 0)** | Zero errors |
| `npm run build` | Production build (`BypassSandbox: true`) | **PASS (Exit 0)** | `28.5s`, `12/12` routes compiled & static-generated |
| `npm test` | Connected (`BypassSandbox: true`, 43 files / 785 tests) | **764 PASS / 21 FAIL** | See Section 6.3 regarding legacy offline-assumption test pollution |

### 6.3 Critical Discovery During `npm test` Against Live Supabase
Running the full `npm test` suite while `.env` points to a live Supabase database exposed an **existing test-isolation defect**:
- Several legacy Phase 2 tests (`stage4HttpIntegration.test.ts` 4.5–4.9, `stage2StorageRecovery.test.ts` 2.6, `realDataContainment.test.ts`, `reactiveSync.test.ts`, `ocrEngine.test.ts:133`, `ocrRouteConfidenceStatus.test.ts:2170`, `fdrIntelligenceViews.test.ts`) invoke the shared `prisma` singleton **assuming `.env` PostgreSQL is unreachable** so they can assert `503 DATABASE_UNAVAILABLE` or in-memory fallbacks.
- When Supabase IS reachable, those tests hit the live DB, fail their offline `503` assertions, and created 6 test rows (`2` alerts, `1` assignment, `2` audit logs, `1` storage cleanup job) plus toggled `isResolved` on 2 historical alerts.
- **Remediation Applied:** All 6 test-polluted rows created at `2026-12-07T13:19Z` were cleanly removed by UUID and the 2 historical alerts (`c668aba1-...`, `18206904-...`) were restored to `isResolved: false, resolvedAt: null`. Final verified counts match pre-Phase 01 state identically (`users: 2`, `institutions: 2`, `fdr_instruments: 1`, `fdr_documents: 3`, `document_extractions: 3`, `document_metadata: 2`, `document_ela_results: 2`, `document_visual_regions: 34`, `fdr_alerts: 4`, `fdr_audit_logs: 4`, `fdr_risk_findings: 41`, `fdr_assignments: 0`, `fdr_storage_cleanup_jobs: 0`).

---

## 7. Remaining Blockers (Post-Phase 01)

1. **Test-Database Isolation (`npm test`):** Offline-contract tests in `src/lib/fdr/__tests__/` must explicitly mock/disconnect Prisma or isolate against a dedicated `TEST_DATABASE_URL` instead of relying on `.env` being unreachable; `stage2dPostgresRuntime.test.ts` also requires Docker container `fdr-phase26-postgres-v2` (Docker Desktop currently offline).
2. **IPv4 / Serverless Pooling:** If deploying to an IPv4-only host (such as Vercel), obtain the exact project-specific **Supavisor Pooler URI** (`aws-0-<cluster>` or `aws-1-<cluster>` on `:6543` / `:5432`) from Supabase Dashboard → *Connect* and pair with `directUrl` in `prisma/schema.prisma`.
3. **Carried-Forward Phase 00 Security Blockers (Ready for Next Phase):**
   - Unauthenticated `"use server"` actions (`src/lib/fdr/service.ts`, `src/app/admin/dashboard/actions.ts`) + missing `/login` UI route.
   - Missing `AUTH_SECRET` in `.env` for `NODE_ENV=production`.
   - Silent mock/simulated success catch blocks (`resolveRiskFinding` `RESOLVED_MOCK`, `updateApplicationScrutiny`).
   - Non-transactional workflow writes in `transitionReleaseRequest()` and `submitFdrRenewalAction()`.
   - Local private file storage migration (ready to design/execute now that Phase 01 PostgreSQL persistence is verified).
