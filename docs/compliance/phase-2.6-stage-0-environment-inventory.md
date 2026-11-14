# FDR GUARDIAN AI — PHASE 2.6
## Stage 0: Read-Only Environment Inventory & PostgreSQL Infrastructure Assessment

**Project:** SIH26265 — Streamline of Security Deposit / FDR Portal  
**System:** FDR Guardian AI  
**Workspace:** `C:\Users\Kishore\OneDrive\Desktop\SIH 2026`  
**Current Branch:** `feature/fdr-ocr-ml`  
**HEAD Commit:** `fdac6a00b35ff0326a1a33a655a8ed62c413e988`  
**Date:** November 7, 2026  
**Auditor / Role:** Senior Backend Engineer & Database Reliability Specialist  
**Stage:** Stage 0 — Read-Only Environment Inventory  
**Status:** COMPLETE — NO SOFTWARE INSTALLED, ZERO REPOSITORY CODE MODIFIED  

---

## 1. Executive Summary & Objective

The objective of Phase 2.6 is to establish an isolated PostgreSQL test environment to empirically validate database behavior, DDL migration execution, foreign-key referential cascades, partial unique indexes, concurrency conflict mappings (HTTP 409), and storage recovery mechanisms developed in Phase 2.5 without ever connecting to or affecting the production Supabase database.

Stage 0 performs a strictly read-only audit of the local host environment, daemon states, network ports, database client utilities, environment configuration, Prisma settings, migration logs, and Git status.

---

## 2. Current Git & Workspace State

A read-only inspection of Git confirmed the following:

- **Active Branch:** `feature/fdr-ocr-ml`
- **HEAD Commit:** `fdac6a00b35ff0326a1a33a655a8ed62c413e988` (`feat(ui): complete FDR Guardian AI institutional dashboard redesign`)
- **Staged Changes (`git diff --cached --stat`):** 0 staged changes.
- **Tracked Modifications (`git status --short`):** 54 modified files (strictly preserved, untouched):
  - UI Components: `FdrControlRoom.tsx`, `FdrForensicWorkbench.tsx`, `RegulatoryCommandCenter.tsx`, `MetadataFieldRow.tsx`, `MaturityRadarView.tsx`, `EvidenceDiscrepancyWorkbench.tsx`, `AppShell.tsx`, `Sidebar.tsx`, `TopHeader.tsx`.
  - Backend Services: `src/lib/fdr/lifecycleService.ts`, `src/lib/fdr/service.ts`, `src/lib/fdr/bankVerificationProvider.ts`, `src/lib/storage/fdrStorage.ts`, `src/lib/db.ts`, `src/lib/fdr/riskEngine.ts`, `src/lib/fdr/ocrEngine.ts`.
  - API Routes: 19 route files under `src/app/api/fdr/`.
  - Schema: `prisma/schema.prisma`.
- **Untracked Artifacts (`git status --short`):**
  - `docs/compliance/` (`phase-2.4-independent-runtime-verification.md`, `phase-2.5-stage-0-inventory.md`, `phase-2.5-remediation-and-revalidation.md`).
  - `docs/ml/` (11 prototype and benchmark documents).
  - `ml-prototype/ocr/` (16 isolated prototype scripts).
  - `prisma/migrations/20261107200000_durable_assignments_and_storage_reconciliation/migration.sql`.
  - `src/components/ui/ThemeProvider.tsx`.
  - Test suites:
    - `src/lib/fdr/__tests__/phase23Remediation.test.ts`
    - `src/lib/fdr/__tests__/realDataContainment.test.ts`
    - `src/lib/fdr/__tests__/stage1RegistryLienIntegrity.test.ts`
    - `src/lib/fdr/__tests__/stage2StorageRecovery.test.ts`
    - `src/lib/fdr/__tests__/stage3AssignmentConflict.test.ts`
    - `src/lib/fdr/__tests__/stage4HttpIntegration.test.ts`
    - `src/lib/fdr/__tests__/stage5MigrationReadiness.test.ts`
  - Core utilities:
    - `src/lib/fdr/errors.ts`
    - `src/lib/fdr/testHarness/loader.mjs`
    - `src/lib/fdr/testHarness/httpTestDispatcher.ts`

---

## 3. Host Environment & Database Infrastructure Inventory

### 3.1 Docker Availability & Daemon Status
- **Docker CLI Binary:** Installed at `C:\Program Files\Docker\Docker\resources\bin\docker.exe`.
  - Version: `29.9.2` (API version: `1.56`, Git commit: `a82e528`, Built: `Tue Oct 20 19:44:07 2026`).
- **Docker Daemon Status:** **NOT RUNNING**.
  - Process inspection (`Get-Process -Name *docker*`) found zero running processes.
  - Connection probe to Windows named pipe `\\.\pipe\docker_engine` returned: `permission denied while trying to connect to the docker API`.
  - WSL subsystem probe (`wsl --list --verbose`) is blocked inside the sandboxed environment (`Access is denied. Error code: Wsl/E_ACCESSDENIED`).
- **Assessment:** Docker CLI is installed on the host machine, but the Docker Desktop engine daemon is currently stopped.

### 3.2 Local PostgreSQL Service Availability
- **Process Inspection:** `Get-Process -Name *postgres*` returned zero running processes.
- **Service Inspection:** No local Windows PostgreSQL service is currently active or running.

### 3.3 Local Port 5432 & 5433 Availability
- **Port 5432 Probe:** `netstat -ano | findstr ":5432"` returned zero listening sockets. Port 5432 is completely unallocated.
- **Port 5433 Probe:** `netstat -ano | findstr ":5433"` returned zero listening sockets. Port 5433 is completely unallocated.
- **Assessment:** Local standard database ports are available for binding an isolated test instance.

### 3.4 PostgreSQL Client Tool Availability
- **System PATH Binaries:** None of `psql`, `pg_isready`, `pg_dump`, or `createdb` are present in PATH.
- **Filesystem Paths:** Neither `C:\Program Files\PostgreSQL` nor `C:\Program Files (x86)\PostgreSQL` exists on the host filesystem.
- **Node.js Database Clients:**
  - `prisma` CLI: Installed in `node_modules/prisma` (Version `^6.19.3`).
  - `@prisma/client`: Installed in `node_modules/@prisma/client` (Version `^6.19.3`).
  - No standalone driver package (e.g. `pg`, `postgres.js`, `@electric-sql/pglite`) is present in `package.json` or `node_modules`.

---

## 4. Environment Configuration & Secret Protection

### 4.1 Existing `.env` Files
The repository contains two environment definition files:
1. **`.env` (Active Development Configuration):**
   - Contains a single key: `DATABASE_URL`.
   - **Protocol:** `postgresql:`
   - **Hostname:** `db.djpyafebswcydvexdqzc.supabase.co` (Remote Supabase cluster).
   - **Port:** `5432`
   - **Database Name:** `/postgres`
   - **Credentials:** `[REDACTED]` — Preserved without logging or exposure.
2. **`.env.example` (Template Reference):**
   - Key: `DATABASE_URL="postgresql://postgres:postgres@localhost:5432/sih2026?schema=public"`

### 4.2 Application Code Environment Variable References
A repository-wide inspection of `process.env.*` identified the following references:
- `process.env.NODE_ENV`: Referenced in `src/lib/db.ts` to control PrismaClient query logging levels (`["error", "warn"]` vs `["error"]`).
- `process.env.FDR_STORAGE_DIR`: Referenced in `src/lib/storage/fdrStorage.ts` to override default storage vault path (`storage/private/fdr-vault`).
- `process.env.FDR_STORAGE_JOURNAL_PATH`: Referenced in `src/lib/storage/fdrStorage.ts` to override default storage recovery journal path (`storage/private/.fdr-storage-recovery-journal.jsonl`).

### 4.3 Secret Protection & Production Isolation Rule
- The remote Supabase endpoint (`db.djpyafebswcydvexdqzc.supabase.co`) is strictly designated as **PRODUCTION**.
- Under non-negotiable safety requirements:
  - All Phase 2.6 database tests **MUST NEVER** connect to `db.djpyafebswcydvexdqzc.supabase.co`.
  - An isolated test database configuration must use a completely distinct environment variable (e.g. `TEST_DATABASE_URL`) or an isolated test-specific `.env.test.isolated` that points exclusively to `127.0.0.1` on a dedicated test port.
  - The production `.env` must remain pristine and protected from accidental mutation or invocation.

---

## 5. Prisma Configuration & Migration History

### 5.1 Prisma Configuration
- **Schema Path:** `prisma/schema.prisma`
- **Datasource Provider:** `postgresql`
- **Datasource URL:** `env("DATABASE_URL")`
- **Generator Provider:** `prisma-client-js`
- **Lockfile:** `prisma/migrations/migration_lock.toml` (`provider = "postgresql"`)

### 5.2 Complete Migration History
The repository contains 11 migration directories under `prisma/migrations/`:
1. `20261027000000_init`: Base institutional tables, users, verification events.
2. `20261027130000_fdr_guardian_foundation`: Core `fdr_instruments` entity, renewal states, administrative states.
3. `20261027140000_fdr_document_storage`: Document storage records, SHA-256 integrity, mime-types.
4. `20261027150000_document_metadata_forensics`: Forensic metadata extraction schemas, EXIF/PDF headers.
5. `20261027160000_document_barcodes`: QR / 2D barcode payload structures, normalized banking fields.
6. `20261027170000_ocr_extractions`: OCR raw extraction payloads, field coordinates, bounding boxes.
7. `20261027180000_ela_and_layout_forensics`: Error Level Analysis (ELA) scores, layout anomaly tables.
8. `20261027190000_seal_and_signature_analysis`: Seal candidate bounding boxes, signature detection entries.
9. `20261027200000_unified_risk_findings`: Consolidated risk finding records and discrepancy workbench.
10. `20261027210000_bank_verification_provider`: Bank verification gateway requests, correlation IDs, disclaimer fields.
11. `20261107200000_durable_assignments_and_storage_reconciliation`: Durable reviewer assignments, partial unique index (`fdr_assignments_fdrId_active_unique_idx`), and storage reconciliation cleanup jobs (`fdr_storage_cleanup_jobs`).
    - **Current Deployment Status:** **UNDEPLOYED** to remote Supabase; staged for isolated test validation.

---

## 6. Technical Paths for Establishing Stage 1 Isolated PostgreSQL

Because neither a local PostgreSQL service nor the Docker daemon is currently running on the host, the following isolated execution pathways exist for Stage 1:

| Pathway | Mechanism | Prerequisites | Isolation Level | Feasibility |
| :--- | :--- | :--- | :---: | :---: |
| **Path A: Docker Container (Recommended)** | User starts Docker Desktop on host. Agent runs a dedicated ephemeral container: `docker run -d --name fdr-test-pg -e POSTGRES_PASSWORD=fdr_test_pass -e POSTGRES_DB=fdr_test_db -p 5433:5432 postgres:16-alpine`. | Docker Desktop launched by user outside sandbox. | **Complete** (Separate container, separate port 5433, disposable volume). | High (Standard DevOps workflow). |
| **Path B: Local Native PostgreSQL Service** | User starts local PostgreSQL service listening on port 5432 or 5433 and creates a dedicated test database `fdr_test_db`. | PostgreSQL installed on Windows host. | **High** (Dedicated test DB on separate port/catalog). | Requires host installation. |
| **Path C: Embedded / Lightweight Isolated PostgreSQL Engine** | Install a dev-only zero-native-dependency embedded PostgreSQL or PGlite adapter in a disposable test directory. | npm install with user approval. | **Complete** (In-process or sandbox-local). | Dependent on sandbox filesystem bindings. |

### Strict Safety Rules for Stage 1:
1. The isolated test connection string must explicitly target `127.0.0.1:5433` (or `5432`) with user `postgres` and database `fdr_test_db`.
2. The active `.env` file containing the production Supabase connection string must NOT be overwritten.
3. Test runners must inject `DATABASE_URL` via process-level environment variable overrides, ensuring that tests fail immediately if the isolated instance is not reachable, rather than falling back to production.

---

## 7. Stage 0 Conclusion & Approval Request

Stage 0 read-only inventory is complete. All existing working tree modifications, untracked artifacts, and production environment credentials remain completely preserved and uncompromised.

### Next Action:
Awaiting user authorization to proceed to **Phase 2.6 Stage 1: Isolated PostgreSQL Environment**.

Please confirm:
1. Approval of Stage 0 Environment Inventory report.
2. Preferred pathway for Stage 1 isolated database provisioning (Path A via Docker Desktop or Path B/C).
3. Explicit authorization to proceed to Stage 1.
