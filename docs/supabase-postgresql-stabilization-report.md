# PHASE 01 — SUPABASE POSTGRESQL INTEGRATION AND PRISMA STABILIZATION REPORT

**Project:** FDR Guardian AI — SIH 2026 — SIH26265  
**Workspace:** `C:\Users\Kishore\OneDrive\Desktop\SIH 2026`  
**Audit / Execution Date:** 2026-12-07  
**Prisma Version:** `6.19.3` | **Next.js:** `15.5.28`  
**Phase Status:** **BLOCKED ON LIVE SUPABASE DATABASE CONNECTIVITY** (Schema, Client Generation, and Static Migration Parity Verified; Remote DB Unreachable via `NXDOMAIN`)

---

## 1. Executive Summary

Phase 01 inspected `prisma/schema.prisma`, all 13 SQL migrations in `prisma/migrations/`, `.env` connection metadata (without exposing secrets), DNS resolution, Prisma client generation, and PostgreSQL integration tests.

- **Prisma Schema & Client:** `prisma/schema.prisma` (607 lines, 24 models, 7 enums) passes `npx prisma validate` and `prisma generate` (`v6.19.3`) with zero syntax or relational errors.
- **Line 459 / `FdrBankVerificationRequest` Audit:** Inspected lines 427–460; the previously reported schema validation error around line 459 (`@@map("fdr_bank_verification_requests")`) is already resolved in the current working tree (`HEAD 70324c9`).
- **Live Supabase Blocker:** `.env` configures `DATABASE_URL` pointing to `db.djpyafebswcydvexdqzc.supabase.co:5432`. Host-network DNS queries (`nslookup` for both `A` and `AAAA` records) return **`Non-existent domain` (`NXDOMAIN`)**, causing `npx prisma migrate status` to fail with `P1001: Can't reach database server`. In contrast, `aws-0-ap-south-1.pooler.supabase.com` and `supabase.co` resolve cleanly (`65.0.195.55`, `3.111.105.85`, `76.76.21.21`).
- **No Unverified Passes:** Live database persistence tests (`stage2dPostgresRuntime.test.ts`, `prisma migrate status`) fail clearly as expected when PostgreSQL is unavailable rather than falling back to in-memory mocks. Storage migration and Phase 02 remain **blocked** until active Supabase connection credentials are supplied.

---

## 2. Actual Connection Mode & Environment Configuration

### 2.1 Observed `.env` Metadata (Secrets Redacted)
- `.env` is present; `.env.local` is absent.
- Only `DATABASE_URL` is configured:
  - `protocol`: `postgresql:`
  - `host`: `db.djpyafebswcydvexdqzc.supabase.co`
  - `port`: `5432`
  - `database/path`: `/postgres`
  - `query`: *(empty — no `sslmode=require`, `pgbouncer=true`, or `connection_limit` parameters)*
- `DIRECT_URL` / `SHADOW_DATABASE_URL`: **Not configured**.

### 2.2 DNS & Connectivity Diagnosis
- **Command (`BypassSandbox: true`):** `nslookup db.djpyafebswcydvexdqzc.supabase.co` and `nslookup -type=AAAA db.djpyafebswcydvexdqzc.supabase.co`
- **Result:** Both IPv4 (`A`) and IPv6 (`AAAA`) lookups returned **`Non-existent domain` (`NXDOMAIN`)**.
- **Public Supabase DNS Control:** `nslookup aws-0-ap-south-1.pooler.supabase.com` returned `65.0.195.55`, `3.111.105.85`; `nslookup supabase.co` returned `76.76.21.21`.
- **Root Cause:** The configured Supabase project reference (`djpyafebswcydvexdqzc`) does not resolve in Supabase DNS (project deleted, paused/deprovisioned, or project reference typo).
- **Recommended Production Mode (Once Active Supabase Project Is Supplied):**
  - **`DATABASE_URL` (Runtime):** Supabase **Supavisor Transaction Pooler** (`aws-0-<region>.pooler.supabase.com:6543/postgres?pgbouncer=true&sslmode=require`) for IPv4 compatibility and connection-pool resilience under Next.js server routes.
  - **`DIRECT_URL` (Migrations):** Supabase **Supavisor Session Pooler** (`aws-0-<region>.pooler.supabase.com:5432/postgres?sslmode=require`) or IPv6 Direct (`db.<ref>.supabase.co:5432?sslmode=require`) paired with `directUrl = env("DIRECT_URL")` in `prisma/schema.prisma` for `npx prisma migrate deploy`.
  - **Shadow Database:** Not required for `npx prisma migrate deploy` against shared/production Supabase (do **not** set `SHADOW_DATABASE_URL` equal to the primary DB).

---

## 3. Schema Repairs & Inspection (`prisma/schema.prisma`)

Full audit of all 607 lines (24 models, 7 enums):

- **Model Boundaries & Duplicate Declarations:** No duplicate models, fields, or broken block boundaries.
- **`FdrBankVerificationRequest` (Lines 427–460):**
  - Valid `@id @default(uuid())`, foreign key `fdrId -> FdrInstrument(id)` (`onDelete: Cascade`), inverse relation `bankVerifications FdrBankVerificationRequest[]` on `FdrInstrument`.
  - Valid `@db.Decimal(15, 2)` on `requestedAmount` and `verifiedAmount`.
  - Valid `@unique` on `correlationId` and `@@map("fdr_bank_verification_requests")` at line 459.
  - *Minor observation (non-breaking, preserved):* `@unique` columns (`correlationId`, `FdrDocument.storageKey`, `DocumentMetadata.documentId`, `DocumentElaResult.documentId`, `FdrStorageCleanupJob.storageKey`) also declare redundant `@@index([...])`, matching the historical migrations. Left unchanged to preserve exact migration parity.
- **Relations, Foreign Keys & Cascades:**
  - `Institution` -> `User` (`Cascade`), `FdrInstrument` -> `Institution` (`Cascade`), self-relation `FdrReplacements` (`predecessorId` `onDelete: SetNull`), `FdrAuditLog` -> `FdrInstrument` / `Institution` (`onDelete: SetNull` so audit logs survive parent deletion).
  - All document sub-entities (`DocumentExtraction`, `DocumentFieldCorrection`, `DocumentMetadata`, `DocumentBarcode`, `DocumentElaResult`, `DocumentLayoutFinding`, `DocumentVisualRegion`) cascade on delete cleanly.
- **Decimal & Enum Definitions:**
  - Monetary amounts use `Decimal @db.Decimal(15, 2)`; interest rate uses `Decimal @db.Decimal(5, 2)`.
  - All 7 enums (`Role`, `FdrVerificationState`, `FdrAdministrativeState`, `FdrRenewalState`, `FdrDocumentType`, `AlertSeverity`, `AlertType`, `ReleaseRequestStatus` — *8 enums total*) match migration DDL verbatim.
- **Schema Repairs Applied:** **None needed** for schema validity (`npx prisma validate` exits `0`). Adding `directUrl = env("DIRECT_URL")` is deferred until the user supplies both `DATABASE_URL` and `DIRECT_URL` so `.env` remains valid at all times.

---

## 4. Migration History & Static Parity Audit (`prisma/migrations/`)

13 sequential migrations exist under `prisma/migrations/` (lock provider: `postgresql`):

| # | Migration Directory | Key DDL & Invariants | Remote Applied Status |
| :---: | :--- | :--- | :---: |
| 1 | `20261027000000_init` | `Role` enum; `users`, `institutions`, `facilities`, `faculties`, `applications` | **UNVERIFIED (P1001)** |
| 2 | `20261027130000_fdr_guardian_foundation` | 7 FDR enums; `fdr_instruments`, `fdr_documents`, `document_extractions`, `fdr_verification_events`, `fdr_renewal_requests`, `fdr_release_requests`, `fdr_alerts`, `fdr_risk_findings`, `fdr_audit_logs` | **UNVERIFIED (P1001)** |
| 3 | `20261027140000_fdr_document_storage` | `storageKey` (`UNIQUE`), `sha256Checksum`, `uploadedByUserId`, `uploadedByRole`, `processingStatus` on `fdr_documents` | **UNVERIFIED (P1001)** |
| 4 | `20261027150000_document_metadata_forensics` | `document_metadata` (`1:1` unique on `documentId`) | **UNVERIFIED (P1001)** |
| 5 | `20261027160000_document_barcodes` | `document_barcodes` (`fdrId` + `documentId` FKs) | **UNVERIFIED (P1001)** |
| 6 | `20261027170000_ocr_extractions` | Additional OCR provenance columns + `document_field_corrections` table | **UNVERIFIED (P1001)** |
| 7 | `20261027180000_ela_and_layout_forensics` | `document_ela_results` + `document_layout_findings` tables | **UNVERIFIED (P1001)** |
| 8 | `20261027190000_seal_and_signature_analysis` | `document_visual_regions` table | **UNVERIFIED (P1001)** |
| 9 | `20261027200000_unified_risk_findings` | `documentId` FK, `category`, `sourceAnalysis`, `resolutionState`, `reviewerDecision` on `fdr_risk_findings` | **UNVERIFIED (P1001)** |
| 10 | `20261027210000_bank_verification_provider` | `fdr_bank_verification_requests` table + 5 indexes | **UNVERIFIED (P1001)** |
| 11 | `20261107200000_durable_assignments_and_storage_reconciliation` | `fdr_assignments` (incl. partial unique index `fdr_assignments_fdrId_active_unique_idx WHERE "status" = 'ACTIVE'`) + `fdr_storage_cleanup_jobs` | **UNVERIFIED (P1001)** |
| 12 | `20261111234500_nullable_ocr_confidence_and_status` | Nullable `confidenceScore`, adds `confidenceStatus`, backfills `0.0 -> LEGACY_UNKNOWN` | **UNVERIFIED (P1001)** |
| 13 | `20261115000000_drop_confidence_status_default` | Drops `DEFAULT` from `document_extractions.confidenceStatus` | **UNVERIFIED (P1001)** |

> **Deployment Workflow Requirement:** Because migration #11 contains a raw PostgreSQL partial unique index (`WHERE "status" = 'ACTIVE'`) that Prisma schema syntax cannot natively represent, **always deploy with `npx prisma migrate deploy`** (never `prisma migrate reset` or `prisma migrate dev` against shared/Supabase databases).

---

## 5. Tables & Indexes Verified

- **Static Schema & Migration Parity:** All **24 tables**, **8 enums**, foreign keys, and custom partial unique index (`fdr_assignments_fdrId_active_unique_idx`) are reconciled across `prisma/schema.prisma` and `prisma/migrations/`.
- **Live PostgreSQL Catalog Verification (`pg_tables`, `pg_index`, `_prisma_migrations`):** **BLOCKED** — Cannot inspect whether the target Supabase database is empty, partially migrated, or populated until valid Supabase host credentials are provided.

---

## 6. Real Database & Verification Test Results

| Command / Suite | Scope | Result | Observed Evidence |
| :--- | :--- | :---: | :--- |
| `npx prisma validate` | Static Prisma schema syntax & relations | **PASS (Exit 0)** | `The schema at prisma\schema.prisma is valid` |
| `prisma generate` (`CHECKPOINT_DISABLE=1`) | Prisma Client `v6.19.3` codegen | **PASS (Exit 0)** | `Generated Prisma Client (v6.19.3) to .\node_modules\@prisma\client in 2.14s` |
| `npx prisma migrate status` (`BypassSandbox: true`) | Live Supabase DB migration state | **FAIL (Exit 1)** | `Error: P1001: Can't reach database server at db.djpyafebswcydvexdqzc.supabase.co:5432` |
| `stage2dPostgresRuntime.test.ts` | Live PostgreSQL CRUD, partial unique index, `$transaction` rollback, FK cascade | **FAIL (Exit 1)** | Fails clearly (`docker inspect fdr-phase26-postgres-v2` cannot connect to `//./pipe/docker_engine` because Docker Desktop is not running) |
| `npx tsc --noEmit` | TypeScript compilation post-`prisma generate` | **PASS (Exit 0)** | Exit code `0`, zero type errors *(verified on current `HEAD 70324c9`)* |
| `npm test` (Phase 00 baseline on identical `HEAD 70324c9`) | 42 test files (`781` tests / `129` suites) | **770 PASS / 11 FAIL (Exit 1)** | Fails due to missing Docker Postgres (`1`), stale UI/sandbox assertions (`4`), and legacy synthetic-expectation tests (`6`) |
| `npm run build` (Phase 00 baseline on identical `HEAD 70324c9`) | Next.js production build | **PASS (Online) / FAIL (Offline)** | Fails offline on Google Fonts fetch (`DM Sans` / `JetBrains Mono`); passes `12/12` routes with internet (`BypassSandbox: true`) |

---

## 7. Persistence Verification Results

Direct PostgreSQL verification of:
- Prisma connection & `_prisma_migrations` state
- `FdrInstrument` creation and retrieval
- `FdrDocument` / `DocumentMetadata` / `DocumentExtraction` persistence
- `FdrRiskFinding` and `FdrAuditLog` persistence
- `Institution` relationship integrity
- Interactive `$transaction` rollback behavior and cross-session durability

**Status:** **NOT EXECUTED (BLOCKED)** — Neither the remote Supabase instance (`db.djpyafebswcydvexdqzc.supabase.co` = `NXDOMAIN`) nor a local PostgreSQL Docker container (`//./pipe/docker_engine` unavailable) is reachable. No synthetic or in-memory substitutions were used.

---

## 8. Remaining Blockers & Required User Action

1. **CRITICAL — Invalid / Unreachable Supabase Project Host (`djpyafebswcydvexdqzc`):**
   - `db.djpyafebswcydvexdqzc.supabase.co` returns `NXDOMAIN` for both IPv4 and IPv6.
   - **Action Needed:** Log in to the Supabase dashboard, verify whether project `djpyafebswcydvexdqzc` is active/paused or replaced, and provide the **Supavisor Pooler URL** (transaction `6543` and/or session `5432`) from *Project Settings -> Database -> Connect* (or start Docker Desktop locally if an isolated local Postgres instance should be verified first).
2. **HIGH — Missing `directUrl` Configuration for Pooled Supabase Deployments:**
   - Once the active Supabase Pooler + Direct/Session URLs are available, configure `DATABASE_URL` (pooled runtime) + `DIRECT_URL` (session/direct migrations) in `.env` and `prisma/schema.prisma`.
3. **HIGH — Pre-Existing Test Suite Drift (11 Failing Tests in `npm test`):**
   - Scheduled for stabilization after live Supabase connectivity is established.

> **Phase Gate:** Per Phase 01 governance, storage migration and Phase 02 remain **halted** until live PostgreSQL connectivity, `npx prisma migrate status`, and real DB CRUD/transaction persistence checks pass.
