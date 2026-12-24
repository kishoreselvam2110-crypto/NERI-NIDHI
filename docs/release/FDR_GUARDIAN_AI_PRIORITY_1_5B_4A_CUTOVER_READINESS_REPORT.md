# FDR Guardian AI — Priority 1.5B.4A
## Pre-Cutover Backup, Restore Verification & Local Migration Readiness Report

**Project:** SIH 2026 — SIH26265 (`FDR Guardian AI`)  
**Workspace:** `C:\Users\Kishore\OneDrive\Desktop\SIH 2026`  
**Execution Date:** `2026-12-23` (`17:10 IST` / `11:40 UTC` backup archive timestamp)  
**Previous Gate:** Priority `1.5B.3.2` — **PASS**  
**Pending Migration (Unapplied):** `20261220172500_phase06_governance_rbac_sod_schema`  
**Final Gate Status:** **PASS — BACKUP RESTORE VERIFIED, CUTOVER READY**

> **STOP GATE RESPECTED:** No migration was applied. `127.0.0.1:5434/fdr_phase26_test` remains strictly at **`16` applied migrations**. Awaiting explicit operator authorization for Priority `1.5B.4B`.

---

## 1. Repository Preflight — Branch, HEAD & Toolchain

| Item | Verified State |
| :--- | :--- |
| **Branch** | `feature/fdr-ocr-ml` (tracking `origin/feature/fdr-ocr-ml`) |
| **Exact `HEAD`** | `9775241bcfae32007c0c99a7add0b5254682af28` (`security(fdr): close committee exception override in PostgreSQL and harden release SoD`) |
| **Parent Commits** | `d57d787` (`1.5B.3.1`), `984b5f7` (`1.5B.3`), `9b582d3` (`1.5B.2.2` report), `8b62272` (`1.5B.2` schema) |
| **Working Tree (Pre-Stage)** | Clean (`git status --short` returned empty) |
| **Working Tree (Post-Stage)** | Strictly 2 new untracked files: `backups/FDR_GUARDIAN_AI_PRE_GOVERNANCE_CUTOVER_20261222.dump` and this report (`docs/release/FDR_GUARDIAN_AI_PRIORITY_1_5B_4A_CUTOVER_READINESS_REPORT.md`). Zero modifications to tracked files, `.env*`, historical migrations, or source code. |
| **Prisma CLI / Packages** | `prisma@7.10.1`, `@prisma/client@7.10.1`, `@prisma/adapter-pg@7.10.1`, `pg@8.23.1` |
| **Runtime Toolchain** | Node.js `v24.13.0`, TypeScript `5.9.3`, Query Compiler `enabled`, PSL `8.1.0-1.d1b3f377ca835d73fd50954a5e22128b9ebdd6b8` |
| **Prisma Config** | [`prisma7.config.ts`](file:///c:/Users/Kishore/OneDrive/Desktop/SIH%202026/prisma7.config.ts) (`schema: "prisma/schema.prisma"`, `migrations.path: "prisma/migrations"`, `migrations.seed: "node --experimental-strip-types prisma/seed.ts"`, `datasource.url: process.env.DATABASE_URL ?? ""`) |
| **Schema** | [`prisma/schema.prisma`](file:///c:/Users/Kishore/OneDrive/Desktop/SIH%202026/prisma/schema.prisma) — `31` models, `16` enums (`provider = "postgresql"`) |
| **Generated Client** | [`src/generated/prisma/`](file:///c:/Users/Kishore/OneDrive/Desktop/SIH%202026/src/generated/prisma/client.ts) — `31` model files, `16` enum definitions (`provider = "prisma-client"`, `moduleFormat = "esm"`) |
| **Latest Governance Reports Reviewed** | [`FDR_GUARDIAN_AI_PRIORITY_1_5B_1_3_LOCAL_DB_PREFLIGHT.md`](file:///c:/Users/Kishore/OneDrive/Desktop/SIH%202026/docs/release/FDR_GUARDIAN_AI_PRIORITY_1_5B_1_3_LOCAL_DB_PREFLIGHT.md), [`FDR_GUARDIAN_AI_PRIORITY_1_5B_2_2_POSTGRESQL_MIGRATION_REHEARSAL_REPORT.md`](file:///c:/Users/Kishore/OneDrive/Desktop/SIH%202026/docs/release/FDR_GUARDIAN_AI_PRIORITY_1_5B_2_2_POSTGRESQL_MIGRATION_REHEARSAL_REPORT.md), [`FDR_GUARDIAN_AI_PRIORITY_1_5B_3_1_PRIVILEGE_AND_COMMITTEE_ASSURANCE_REPORT.md`](file:///c:/Users/Kishore/OneDrive/Desktop/SIH%202026/docs/release/FDR_GUARDIAN_AI_PRIORITY_1_5B_3_1_PRIVILEGE_AND_COMMITTEE_ASSURANCE_REPORT.md), [`FDR_GUARDIAN_AI_PRIORITY_1_5B_3_2_FINAL_PRE_CUTOVER_SECURITY_REPORT.md`](file:///c:/Users/Kishore/OneDrive/Desktop/SIH%202026/docs/release/FDR_GUARDIAN_AI_PRIORITY_1_5B_3_2_FINAL_PRE_CUTOVER_SECURITY_REPORT.md) |

> **Operational Note:** At the start of this stage, Docker Desktop (`desktop-linux` engine) was stopped. Starting the Docker Desktop daemon brought the existing container `fdr-phase26-postgres-v2` and existing volume `fdr-phase26-pgdata-v2` online without resetting, recreating, or altering any container, volume, credential, or database state.

---

## 2. Source Database Identity

Verified via Docker inspection (metadata only — no credentials or connection strings emitted), container-local `BEGIN READ ONLY` `psql` queries, and direct host TCP `127.0.0.1:5434` `BEGIN READ ONLY` `pg` client verification:

| Identity Field | Verified Value |
| :--- | :--- |
| **Docker Container** | `fdr-phase26-postgres-v2` (`185ac05ae1859bf4bbd0857751c465eb363dac9b8ab289904fb17371687e100b`) |
| **Container Image / Health** | `postgres:16-alpine`, `Status=running`, `Health=healthy`, `RestartPolicy=unless-stopped` |
| **Persistent Volume** | `fdr-phase26-pgdata-v2` (`local`, `RW`, mounted at `/var/lib/postgresql/data`, created `2026-11-07T16:15:29Z`) |
| **Host Port Binding** | `127.0.0.1:5434 -> 5432/tcp` (host listener PID `18928`) |
| **TCP Verification Endpoint** | `127.0.0.1:5434` -> `inet_server_addr = 172.17.0.2/32`, `inet_server_port = 5432` |
| **Database Name** | `fdr_phase26_test` |
| **Schema** | `public` |
| **Database User** | `fdr_phase26_user` |
| **PostgreSQL Version** | `PostgreSQL 16.15 on x86_64-pc-linux-musl, compiled by gcc (Alpine 15.2.0) 15.2.0, 64-bit` |
| **Server Client Tools (`docker exec`)** | `pg_dump 16.15`, `pg_restore 16.15`, `psql 16.15` |
| **Databases on Instance (Pre-Check)** | `fdr_phase26_test`, `postgres` (`fdr_phase26_backup_verify` confirmed absent) |
| **Active Non-Internal Connections** | `0` on `fdr_phase26_test` (`0` across the entire server) |
| **Non-Internal Roles** | `fdr_phase26_user` (`rolsuper=t`, `rolcreaterole=t`, `rolcreatedb=t`, `rolcanlogin=t`, `rolbypassrls=t`) |
| **Schema Object Summary** | `30` public tables (`29` domain/infra tables + `_prisma_migrations`), `8` public enums, `106` indexes, `72` constraints (`30` PKs, `32` FKs, `10` CHECKs), `0` public functions, `0` non-internal triggers on `fdr_release_requests`, `0` Phase 06 governance tables (`user_institution_memberships`, `regulatory_jurisdiction_scopes`), `0` Phase 06 governance columns on `users`/`fdr_release_requests` |

### Sanitized Baseline Row Counts (Required Entities & Supporting State)

| Table | Source Row Count | Sanitized Summary |
| :--- | :---: | :--- |
| **`users`** | **`1`** | `id = e57c6fc7-d043-4230-8474-62d2c775f378`, `role = admin`, `sessionVersion = 1`, `createdAt = 2026-12-17 14:30:20.553` (no email or password hash recorded) |
| **`institutions`** | **`0`** | Empty |
| **`fdr_instruments`** | **`0`** | Empty |
| **`fdr_documents`** | **`0`** | Empty |
| **`fdr_release_requests`** | **`0`** | Empty |
| **`fdr_renewal_requests`** | **`0`** | Empty |
| **`fdr_assignments`** | **`0`** | Empty |
| **`auth_sessions`** | **`5`** | `2` revoked (`revokedAt IS NOT NULL`), `3` unrevoked |
| **`revoked_sessions`** | **`2`** | `2` with non-null `userId` |
| **`fdr_audit_logs`** | **`7`** | `PROVISION_INITIAL_ADMINISTRATOR / USER`: `1`, `REPORT_EXPORTED / REPORT_EXPORT`: `1`, `REVIEWER_ASSIGNED / FDR_INSTRUMENT`: `5` |
| **`security_audit_events`** | **`19`** | `LOGIN_FAILED / WARNING`: `8`, `LOGIN_SUCCESS / INFO`: `7`, `LOGOUT / INFO`: `2`, `SESSION_REVOKED / INFO`: `2` |
| **`auth_rate_limits`** | **`5`** | Supporting state table preserved |
| **`_prisma_migrations`** | **`16`** | All `16` applied cleanly (`finished_at IS NOT NULL`, `rolled_back_at IS NULL`, `applied_steps_count = 1`) |
| Remaining `17` public tables | **`0` each** | `applications`, `document_barcodes`, `document_ela_results`, `document_extractions`, `document_field_corrections`, `document_layout_findings`, `document_metadata`, `document_visual_regions`, `facilities`, `faculties`, `fdr_alerts`, `fdr_bank_verification_requests`, `fdr_forensic_jobs`, `fdr_forensic_stages`, `fdr_risk_findings`, `fdr_storage_cleanup_jobs`, `fdr_verification_events` |

Shared Supabase (`.env`) was **never** accessed, queried, or connected to.

---

## 3. Migration Count & Pending Migration Checksum

- **Migration directories on disk (`prisma/migrations/`):** **`17`**
- **Applied migrations in `fdr_phase26_test._prisma_migrations`:** **`16`** (16/16 SHA-256 byte-for-byte match against disk `migration.sql`)
- **Pending migration:** `20261220172500_phase06_governance_rbac_sod_schema` (**`0` rows in `_prisma_migrations` — UNAPPLIED**)
- **Expected pending migration SHA-256:** `ef40fe18c2eff2ee8ef91491819fbe7857bb5be42cf63f23b175b5dbc08d2104`
- **Computed disk pending migration SHA-256:** `ef40fe18c2eff2ee8ef91491819fbe7857bb5be42cf63f23b175b5dbc08d2104` — **EXACT MATCH**

| # | Migration Directory | DB Status | Disk & DB SHA-256 Checksum |
| :---: | :--- | :---: | :--- |
| 1 | `20261027000000_init` | Applied (`1` step) | `36a5325a0b073eba83bd02fe19d7ea99a9ef0914c72a2db80f2d29847b5c54f9` (Match) |
| 2 | `20261027130000_fdr_guardian_foundation` | Applied (`1` step) | `d351c4d9a4170c4d472058d0f68fb14e165339fd5f616085fa1a7a863dff1193` (Match) |
| 3 | `20261027140000_fdr_document_storage` | Applied (`1` step) | `dffda348638676033963a04761d7c4a9e71d8dfb7365858ea98328870b6d9d6d` (Match) |
| 4 | `20261027150000_document_metadata_forensics` | Applied (`1` step) | `98c6672d206b2f3caf0729d5e6300f1e955dc2ee29d1ffb62fb21ffb05604252` (Match) |
| 5 | `20261027160000_document_barcodes` | Applied (`1` step) | `5c69825059055dc6014e690af9867ea196fbf342d630f2dc91dd77130ca1628d` (Match) |
| 6 | `20261027170000_ocr_extractions` | Applied (`1` step) | `02736b7f2f1c0a33e0df12f3b9e107e63d14d0073858906ee4227ea217116f7a` (Match) |
| 7 | `20261027180000_ela_and_layout_forensics` | Applied (`1` step) | `cdf24215dd9c27260b69579e96627add696b78a6188ed1ef9d0e403ea1b06fac` (Match) |
| 8 | `20261027190000_seal_and_signature_analysis` | Applied (`1` step) | `e5455a442ad59d3032efadab408bbfc218424a9077cda12547e3028fcd1e60ec` (Match) |
| 9 | `20261027200000_unified_risk_findings` | Applied (`1` step) | `58d11a6ec2d8ab0234d8d7fac54207d7748552189d097912551da141b9d28ff6` (Match) |
| 10 | `20261027210000_bank_verification_provider` | Applied (`1` step) | `6675300865dc507978cc5558fcda21402ed2ad870435a011ed2b4279414058b7` (Match) |
| 11 | `20261107200000_durable_assignments_and_storage_reconciliation` | Applied (`1` step) | `b2066a3842ee66aa94b001db91ae4d075a940ba765864594709fc721fb25ba7c` (Match) |
| 12 | `20261111234500_nullable_ocr_confidence_and_status` | Applied (`1` step) | `b295cc23f074a169a387e4bdb20c4f84a4fa3174b4c3800d0310b5fee067901b` (Match) |
| 13 | `20261115000000_drop_confidence_status_default` | Applied (`1` step) | `5b804fb48fe5698922fc0ee6d24bc3fe32ebebbd5f8ecc1e9a68bce65259cca6` (Match) |
| 14 | `20261207000000_phase03_auth_security_persistence` | Applied (`1` step) | `0622faea15c657761a82700e9d6c183dc509ed1a24140d99b671410ea4815d54` (Match) |
| 15 | `20261207120000_phase04_lifecycle_transaction_integrity` | Applied (`1` step) | `0d02c8d86eb20a5e46110c18dae4d07e88801857f91b606a4598133419da35bf` (Match) |
| 16 | `20261207180000_phase05_forensic_pipeline_jobs` | Applied (`1` step) | `e82737a130396385af50932bbcf9cfeec7b3a16915057b526c2c1fba2422a415` (Match) |
| 17 | `20261220172500_phase06_governance_rbac_sod_schema` | **PENDING (Unapplied)** | `ef40fe18c2eff2ee8ef91491819fbe7857bb5be42cf63f23b175b5dbc08d2104` (Rehearsed Match) |

---

## 4. Custom-Format Backup Artifact

- **Pre-existence check:** Confirmed `backups/FDR_GUARDIAN_AI_PRE_GOVERNANCE_CUTOVER_20261222.dump` did **not** exist (`False`); prior backup `backups/pre-phase-03-04-05-fdr-phase26-test.dump` (`73,514` bytes, `2026-12-16`) remains untouched.
- **Method:** `pg_dump -U fdr_phase26_user -d fdr_phase26_test -Fc --no-owner --no-privileges -f /tmp/fdr_pre_cutover_20261222.dump` inside `fdr-phase26-postgres-v2`, transferred byte-for-byte via `docker cp` (avoiding PowerShell 5.1 binary stdout redirection corruption), then container temp file removed.
- **Backup Path:** [`backups/FDR_GUARDIAN_AI_PRE_GOVERNANCE_CUTOVER_20261222.dump`](file:///c:/Users/Kishore/OneDrive/Desktop/SIH%202026/backups/FDR_GUARDIAN_AI_PRE_GOVERNANCE_CUTOVER_20261222.dump)
  *(Filename preserves the mandated `20261222` cutover identifier; archive header creation timestamp is `2026-12-23 11:40:01 UTC` / `17:10:01 IST`.)*
- **File Size:** **`99,295` bytes**
- **Container Temp SHA-256:** `234da77f04318595a0bf0ce7e7b4377a50d2bb80e8b07c97a9d5c53364c86ac2`
- **Host File SHA-256:** `234da77f04318595a0bf0ce7e7b4377a50d2bb80e8b07c97a9d5c53364c86ac2` (**byte-for-byte match**)
- **Credentials / Connection Strings Printed:** None.

---

## 5. Archive Inspection (`pg_restore --list`)

Executed `pg_restore --list` both on the original container dump and after copying the persisted Windows host file back into the container (`221` total lines: `15` header lines + `206` listed TOC entries):

| Archive Metadata / Entry Category | Observed Value |
| :--- | :--- |
| **Archive Created** | `2026-12-23 11:40:01 UTC` |
| **Source Database** | `fdr_phase26_test` |
| **Format / Compression** | `CUSTOM` / `gzip` (`Dump Version: 1.15-0`, `Integer: 4 bytes`, `Offset: 8 bytes`) |
| **Dumped From / By Version** | PostgreSQL `16.15` / `pg_dump 16.15` |
| **Archive Header TOC Entries** | `210` (`206` listed object entries + `4` metadata entries) |
| **`TYPE` (Enums)** | `8` (`AlertSeverity`, `AlertType`, `FdrAdministrativeState`, `FdrDocumentType`, `FdrRenewalState`, `FdrVerificationState`, `ReleaseRequestStatus`, `Role`) |
| **`TABLE` Definitions** | `30` (including `_prisma_migrations` and all 29 domain/infra tables) |
| **`TABLE DATA` Streams** | `30` (one per public table) |
| **`CONSTRAINT` (Primary Keys)** | `30` |
| **`INDEX` Definitions** | `76` (including partial unique indexes `fdr_assignments_fdrId_active_unique_idx` and `fdr_instruments_predecessorId_unique_idx`) |
| **`FK CONSTRAINT` Definitions** | `32` |

*(Note: `10` table `CHECK` constraints are embedded inside the `TABLE` definitions and were verified post-restore in `pg_constraint`.)*

---

## 6. Restore Verification Results

- **Pre-Creation Safety Check:** Verified `fdr_phase26_backup_verify` did **not** exist (`count = 0`).
- **Disposable Database Created:** `CREATE DATABASE fdr_phase26_backup_verify OWNER fdr_phase26_user;`
- **Round-Trip Integrity Check:** Copied the persisted host file [`backups/FDR_GUARDIAN_AI_PRE_GOVERNANCE_CUTOVER_20261222.dump`](file:///c:/Users/Kishore/OneDrive/Desktop/SIH%202026/backups/FDR_GUARDIAN_AI_PRE_GOVERNANCE_CUTOVER_20261222.dump) back into the container and verified SHA-256 `234da77f04318595a0bf0ce7e7b4377a50d2bb80e8b07c97a9d5c53364c86ac2` before restoring.
- **Restore Command:** `pg_restore --exit-on-error --no-owner --no-privileges --single-transaction -U fdr_phase26_user -d fdr_phase26_backup_verify /tmp/fdr_restore_verify.dump`
- **Exit Code:** **`0`** (`0` errors, `0` warnings; atomic single-transaction restore)
- **Independent Verification (`BEGIN READ ONLY` on `fdr_phase26_backup_verify`):**
  - `current_database = fdr_phase26_backup_verify`, `current_schema = public`, `PostgreSQL 16.15`
  - `30` public tables, `8` enums, `106` indexes, `72` constraints (`30` PK, `32` FK, `10` CHECK), `0` public functions, `0` triggers on `fdr_release_requests`
  - `16` `_prisma_migrations` records (all `finished_at IS NOT NULL`, `rolled_back_at IS NULL`, `applied_steps_count = 1`)
  - `PHASE06_APPLIED = 0`, `GOV_TABLES = 0`, `GOV_COLUMNS = 0`

---

## 7. Original vs. Restored Database Parity

Verified via independent `BEGIN READ ONLY` queries, table-by-table row counts across all `30` tables, `pg_constraint` set diff (`72/72`), and sorted deterministic MD5 digests across all `7` populated tables (`PARITY_EXACT_MATCH=true`, zero diffs):

| Metric / Populated Table Digest | `fdr_phase26_test` (Source) | `fdr_phase26_backup_verify` (Restored) | Match |
| :--- | :--- | :--- | :---: |
| Public Tables / Enums / Indexes | `30` / `8` / `106` | `30` / `8` / `106` | **Exact** |
| Constraints (Total / PK / FK / CHECK) | `72` / `30` / `32` / `10` | `72` / `30` / `32` / `10` | **Exact** |
| Release Triggers / Gov Tables / Gov Cols | `0` / `0` / `0` | `0` / `0` / `0` | **Exact** |
| Applied Migrations / Phase 06 Applied | `16` / `0` | `16` / `0` | **Exact** |
| Required Entity Counts (`users`, `institutions`, `fdr_instruments`, `fdr_documents`, `fdr_release_requests`, `fdr_renewal_requests`, `fdr_assignments`, `auth_sessions`, `revoked_sessions`, `fdr_audit_logs`, `security_audit_events`) | `1, 0, 0, 0, 0, 0, 0, 5, 2, 7, 19` | `1, 0, 0, 0, 0, 0, 0, 5, 2, 7, 19` | **Exact** |
| Remaining 18 Table Counts (`auth_rate_limits=5`, 17 tables `=0`) | Exact | Exact | **Exact** |
| `HASH_USERS` (id, email, hash, role, sessionVersion, createdAt) | `e7c5fb698a5d42c9d6605a2c76859c67` | `e7c5fb698a5d42c9d6605a2c76859c67` | **Exact** |
| `HASH_MIGRATIONS` (id, checksum, name, finished_at, rolled_back_at, steps) | `0b894a5e4ad5f367cb0ceb9ada5c1ecc` | `0b894a5e4ad5f367cb0ceb9ada5c1ecc` | **Exact** |
| `HASH_AUDIT` (id, actorId, action, entityType, entityId, entryHash, createdAt) | `e811c4fc52de8c3e8760fb872fe2c233` | `e811c4fc52de8c3e8760fb872fe2c233` | **Exact** |
| `HASH_SECAUDIT` (id, eventType, severity, userId, createdAt) | `9a77123cabde295974a8389d09fbe1f6` | `9a77123cabde295974a8389d09fbe1f6` | **Exact** |
| `HASH_SESSIONS` (id, sessionId, userId, roleSnapshot, revokedAt) | `9a5c576f7a1ad6e9bbc43a8e88688fc9` | `9a5c576f7a1ad6e9bbc43a8e88688fc9` | **Exact** |
| `HASH_REVOKED` (id, sessionId, userId, reason) | `83bfadef2c5d63b15f064ebc264c70bc` | `83bfadef2c5d63b15f064ebc264c70bc` | **Exact** |
| `HASH_RATELIMIT` (identifier, attempts, blockedUntil) | `5bd83fd25b86a8fc7302fcac1e088253` | `5bd83fd25b86a8fc7302fcac1e088253` | **Exact** |
| `pg_constraint` full name/type diff | Baseline (`72` rows) | `0` differences | **Exact** |

*(Preserved `fdr_audit_logs` breakdown `1/1/5`, `security_audit_events` breakdown `8/7/2/2`, `auth_sessions` `5` total / `2` revoked / `3` unrevoked, and `revoked_sessions` `2` total / `2` non-null `userId` matched identically.)*

---

## 8. Cleanup Verification

| Cleanup Check | Result |
| :--- | :--- |
| Active connections on `fdr_phase26_backup_verify` before drop | `0` |
| Disposable database drop | `DROP DATABASE fdr_phase26_backup_verify;` — succeeded |
| `pg_database` post-drop list (non-template) | `["fdr_phase26_test", "postgres"]` |
| `fdr_phase26_backup_verify` remaining count | **`0`** |
| Container `/tmp/fdr_*` temp files | None remaining (`No such file or directory`) |
| Docker container `fdr-phase26-postgres-v2` | `Up` (`healthy`), `127.0.0.1:5434->5432/tcp`, volume `fdr-phase26-pgdata-v2` intact |
| Source database `fdr_phase26_test` post-cleanup | `16` migrations, `PHASE06 = 0`, `30` tables, `0` release triggers, `0` gov tables, `0` active conns, counts `1/0/0/0/0/0/0/5/2/7/19` (unchanged) |

---

## 9. Prisma Client & Application Readiness

| Check | Result |
| :--- | :--- |
| **`npx prisma validate --config prisma7.config.ts`** | **PASS** (`exit 0` — `The schema at prisma\schema.prisma is valid`) |
| **Schema vs. Generated Client Timestamps** | `prisma/schema.prisma`: `2026-12-20 17:45:15` <= `src/generated/prisma/client.ts`: `2026-12-21 18:39:13` (current) |
| **Generated Client Output Path & Parity** | [`src/generated/prisma/`](file:///c:/Users/Kishore/OneDrive/Desktop/SIH%202026/src/generated/prisma/client.ts) — `31 / 31` model modules, `16 / 16` enums matching `prisma/schema.prisma` (`provider = "prisma-client"`, `moduleFormat = "esm"`, `generatedFileExtension = "ts"`) |
| **Runtime Import Audit** | `0` runtime imports from `@prisma/client`; central DB singleton [`src/lib/db.ts`](file:///c:/Users/Kishore/OneDrive/Desktop/SIH%202026/src/lib/db.ts) imports `PrismaClient` from `../generated/prisma/client.ts` with `PrismaPg` (`@prisma/adapter-pg@7.10.1`) and `pg.Pool`. All other `src/` imports reference `generated/prisma/client.ts` or `generated/prisma/enums.ts` directly. |
| **Governance Model Queries & Enum Audit** | `425` governance field/relation references inspected across runtime `src/` (`src/lib/auth/session.ts` `SESSION_USER_AUTHORITY_SELECT` eagerly selects `accountStatus`, `regulatoryDesignation`, `memberships`, `jurisdictionScopes`, `assignedFdrReviews`; `src/app/api/auth/login/route.ts`, `me/route.ts`, `refresh/route.ts`, `provision-admin/route.ts`; `src/lib/fdr/capabilities.ts`, `auth.ts`, `lifecycleService.ts`, `lifecycleStateMachine.ts`, `documentAuthorization.ts`, `service.ts`; `src/app/api/fdr/releases/**`, `[fdrId]/assignments`, `[fdrId]/documents`, `[fdrId]/findings`, `[fdrId]/lifecycle`, `[fdrId]/verify-bank`, `sync/route.ts`). **Runtime code already expects Phase 06 columns/tables and will work seamlessly once migration #17 is applied.** |
| **Local Server & Active DB Connections** | Only port `5434` (`127.0.0.1:5434`, Docker proxy PID `18928`) is listening among `3000, 3001, 3219, 5432, 5433, 5434, 8000`. Zero Next.js dev/start servers are running. Active DB connections on `fdr_phase26_test`: **`0`**. Unrelated Node processes were left untouched. |
| **Test-Tier Safety Guards (`scripts/run-test-tier.mjs` & `databaseIsolation.ts`)** | `unit`/`mocked`/`safe` force offline `127.0.0.1:59999` synthetic URL. `local-db` requires explicit `LOCAL_TEST_DATABASE_URL` (or `TEST_DATABASE_URL`) and rejects `supabase` / non-loopback hosts. `browser` rejects `supabase` / non-loopback hosts and isolates storage/auth/ML env. `supabase` requires `RUN_SUPABASE_INTEGRATION_TESTS=true` (do **not** run against shared Supabase). |

---

## 10. Database Role Limitation & Staging/Production Role-Separation Plan

### Current Local State (Unchanged)
In container `fdr-phase26-postgres-v2`, `fdr_phase26_user` is the sole non-internal role with `rolsuper=t`, `rolcreaterole=t`, `rolcreatedb=t`, `rolbypassrls=t`, `CREATE` and `USAGE` on `public`, and `TRIGGER` + `TRUNCATE` on `public.fdr_release_requests`. Local roles were **not** modified in this stage. Because a superuser/owner can theoretically disable triggers or drop CHECK constraints, this configuration is acceptable **only** for isolated local testing.

### Recommended Staging / Production Role Separation
| Role | Attributes | Permitted Scope | Explicitly Denied |
| :--- | :--- | :--- | :--- |
| **`fdr_migrator`** *(Migration / Schema Owner)* | `NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOBYPASSRLS NOLOGIN` (assumed only by CI/CD deploy job with short-lived creds) | Owns `public` schema objects, tables, functions, triggers; runs `prisma migrate deploy`, `CREATE`/`ALTER`/`DROP` DDL | Never used by Next.js runtime, background workers, or ad-hoc operator sessions |
| **`fdr_app_runtime`** *(Next.js Application Runtime)* | `NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOBYPASSRLS LOGIN` | `USAGE` on `public`; `SELECT, INSERT, UPDATE` on operational tables; scoped `DELETE` **only** on non-audit/ephemeral tables (e.g., `auth_rate_limits`, draft child cleanup); `INSERT`/`SELECT` only on `fdr_audit_logs`, `security_audit_events`, `revoked_sessions` | No table ownership; no `CREATE` on `public`; no `ALTER`, `DROP`, `TRUNCATE`, or `TRIGGER`; no `UPDATE`/`DELETE` on append-only audit logs |
| **`fdr_forensic_worker`** *(Async Forensic Pipeline Worker)* | `NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOBYPASSRLS LOGIN` | `USAGE` on `public`; `SELECT` on `fdr_documents`, `fdr_instruments`, `institutions`; `SELECT, INSERT, UPDATE` strictly on `fdr_forensic_jobs`, `fdr_forensic_stages`, `document_extractions`, `document_metadata`, `document_barcodes`, `document_ela_results`, `document_layout_findings`, `document_visual_regions`, `fdr_risk_findings`; `INSERT` only on `fdr_audit_logs` | Zero access to `users.password_hash`, `auth_sessions`, `revoked_sessions`, `auth_rate_limits`, `fdr_release_requests`, `user_institution_memberships`, `regulatory_jurisdiction_scopes`; no DDL, `TRUNCATE`, `TRIGGER`, or `DELETE` |

---

## 11. Application Shutdown & Cutover Plan (Priority 1.5B.4B — Not Executed)

1. **Confirm Quiescence:** Re-verify no Next.js dev/prod server (`3000`, `3219`) or worker is running and `pg_stat_activity` shows `0` non-internal sessions on `fdr_phase26_test`.
2. **Re-Verify Pre-Cutover Backup & Checksum:** Confirm `backups/FDR_GUARDIAN_AI_PRE_GOVERNANCE_CUTOVER_20261222.dump` SHA-256 equals `234da77f04318595a0bf0ce7e7b4377a50d2bb80e8b07c97a9d5c53364c86ac2` and pending `migration.sql` SHA-256 equals `ef40fe18c2eff2ee8ef91491819fbe7857bb5be42cf63f23b175b5dbc08d2104`.
3. **Apply Migration #17 (Authorized Step Only):** With process-local `DATABASE_URL` pointing strictly to `127.0.0.1:5434/fdr_phase26_test` (never reading `.env` shared Supabase), run `npx prisma migrate status --config prisma7.config.ts` and then `npx prisma migrate deploy --config prisma7.config.ts`.
4. **Post-Migration Catalog & Backfill Verification:** Verify `17` applied migrations, exact `_prisma_migrations.checksum`, `32` tables, `16` enums, `15` `ON DELETE RESTRICT` FKs, `29` CHECK constraints (including `fdr_release_requests_sod_scrutinizer_approver_chk`), `8` partial unique indexes, trigger `fdr_release_requests_governance_guard_trg` (`tgenabled = 'O'`), `user e57c6fc7...` backfilled to `accountStatus='ACTIVE'` / `regulatoryDesignation='SYSTEM_ADMIN'`, `0` auto-created jurisdiction rows, and preserved audit/session records.
5. **Rebuild & Restart Application Only After DB Verification:** Keep runtime code at `HEAD` `9775241` (`src/generated/prisma/` already generated), run validation suites (Section 12), and only then start the local Next.js server against `127.0.0.1:5434/fdr_phase26_test`.
6. **Rollback Procedure (If Cutover Fails):** Stop any app process, confirm `0` active sessions on `fdr_phase26_test`, restore [`backups/FDR_GUARDIAN_AI_PRE_GOVERNANCE_CUTOVER_20261222.dump`](file:///c:/Users/Kishore/OneDrive/Desktop/SIH%202026/backups/FDR_GUARDIAN_AI_PRE_GOVERNANCE_CUTOVER_20261222.dump) into a fresh DB or cleanly recreated target database using `pg_restore --exit-on-error --no-owner --no-privileges --single-transaction`, and verify `16` migrations + baseline hashes match Section 7.

---

## 12. Exact Post-Cutover Validation Commands (Deferred Until After 1.5B.4B)

*Run with `LOCAL_TEST_DATABASE_URL` set in-process exclusively to `127.0.0.1:5434/fdr_phase26_test` (do **not** set credentials in `.env`, do **not** run `npm run test:supabase` against shared Supabase):*

```powershell
# 1. Full local PostgreSQL integration tier (6 suites: Stage 2D, Postgres/Prisma, Auth/Session, Lifecycle/Tx, Forensic Pipeline, Command Center)
#    Note: see Section 13 item 2 regarding pre-Phase-06 test fixtures that need updating first.
$env:LOCAL_TEST_DATABASE_URL = "<local-127.0.0.1:5434/fdr_phase26_test-url>"
npm run test:db:local

# 2. Authentication & session revocation tests
node --experimental-strip-types --test src/lib/auth/__tests__/authentication.test.ts
node --experimental-strip-types --test src/lib/auth/__tests__/productionAuthSecurity.test.ts

# 3. Membership, jurisdiction authorization & SYSTEM_ADMIN isolation tests
node --experimental-strip-types --test src/lib/fdr/__tests__/runtimeGovernanceAndSod.test.ts
node --experimental-strip-types --test src/lib/fdr/__tests__/privilegeAndCommitteeAssurance.test.ts

# 4. Release lifecycle, SoD & Phase 06 migration contract tests
node --experimental-strip-types --test src/lib/fdr/__tests__/phase06GovernanceSchemaMigration.test.ts
node --experimental-strip-types --test src/lib/fdr/__tests__/lifecycleIntegrityAndTransactions.test.ts

# 5. Document & forensic authorization tests
node --experimental-strip-types --test src/lib/fdr/__tests__/documentStorage.test.ts
node --experimental-strip-types --test src/lib/fdr/__tests__/forensicPipelineReliability.test.ts

# 6. Authenticated DB-backed Playwright browser E2E (Scenarios 1-6; see Section 13 item 3 for e2e/fdr.spec.ts self-grant fixture fix)
npm run build
npm run test:e2e:browser
```

*(Note: `src/lib/fdr/__tests__/stage2dPostgresRuntime.test.ts` internally reads `FDR_PHASE26_DATABASE_URL` injected by `scripts/run-test-tier.mjs`, and hardcodes an exact target assertion of `127.0.0.1:5434/fdr_phase26_test`.)*

---

## 13. Remaining Risks & Pre-Cutover Discoveries

1. **Local Superuser Database Role:** `fdr_phase26_user` holds superuser and DDL/trigger ownership locally; staging/production must implement the 3-role separation in Section 10 before deployment.
2. **Pre-Phase-06 Fixtures in `LOCAL_DB_TESTS` (Will Fail Post-Cutover Until Updated):** Audit of the 6 `local-db` test suites found direct `prisma.user.create` calls omitting `regulatoryDesignation` for non-`applicant` roles (violates `users_role_designation_consistency_chk`, SQLSTATE `23514`) and legacy `admin` actors performing operational FDR actions (now blocked by `SYSTEM_ADMIN` isolation):
   - [`stage2dPostgresRuntime.test.ts`](file:///c:/Users/Kishore/OneDrive/Desktop/SIH%202026/src/lib/fdr/__tests__/stage2dPostgresRuntime.test.ts#L117-L124): `role: 'admin'` without `regulatoryDesignation`; lines `405`, `431` use `userRole: 'admin'`; lines `39-69` hardcode `127.0.0.1:5434/fdr_phase26_test`.
   - [`supabasePostgresIntegration.test.ts`](file:///c:/Users/Kishore/OneDrive/Desktop/SIH%202026/src/lib/fdr/__tests__/supabasePostgresIntegration.test.ts#L101-L108): `role: "scrutiny_officer"` without `regulatoryDesignation`; lines `17-35` fall back to `.env` if executed directly outside `run-test-tier.mjs`.
   - [`lifecycleIntegrityAndTransactions.test.ts`](file:///c:/Users/Kishore/OneDrive/Desktop/SIH%202026/src/lib/fdr/__tests__/lifecycleIntegrityAndTransactions.test.ts#L392-L398): `role: "admin"` without `regulatoryDesignation`; lines `414, 520, 543, 552` use `admin` operationally.
   - [`forensicPipelineReliability.test.ts`](file:///c:/Users/Kishore/OneDrive/Desktop/SIH%202026/src/lib/fdr/__tests__/forensicPipelineReliability.test.ts#L324-L330): `role: "scrutiny_officer"` without `regulatoryDesignation`.
   - [`productionCommandCenter.test.ts`](file:///c:/Users/Kishore/OneDrive/Desktop/SIH%202026/src/lib/fdr/__tests__/productionCommandCenter.test.ts#L352-L360): `role: "admin"` without `regulatoryDesignation`; line `518` mints `admin` token with `isRegulatoryOfficer: true`.
   - [`productionAuthSecurity.test.ts`](file:///c:/Users/Kishore/OneDrive/Desktop/SIH%202026/src/lib/auth/__tests__/productionAuthSecurity.test.ts#L389-L395): `role: "scrutiny_officer"` without `regulatoryDesignation`.
3. **Self-Grant Fixture in Playwright E2E (`e2e/fdr.spec.ts`):** Line `133` creates a `RegulatoryJurisdictionScope` with `userId: TEST_IDS.userOfficer` and `grantedByUserId: TEST_IDS.userOfficer`, which violates `regulatory_jurisdiction_scopes_grantor_not_self_chk` (`23514`) on a migrated database. Update `e2e/fdr.spec.ts` to use a distinct `SYSTEM_ADMIN` grantor fixture when running post-cutover E2E.
4. **Backup Directory Not Ignored by `.gitignore`:** `.gitignore` has no `backups/` or `*.dump` pattern, so `backups/FDR_GUARDIAN_AI_PRE_GOVERNANCE_CUTOVER_20261222.dump` appears untracked in `git status`. **Never commit or push database dumps** (they contain session/auth records and password hashes). Consider adding `backups/*.dump` to `.gitignore` in a future authorized hygiene commit.
5. **Committee Exception Override Disabled Globally:** All committee-exception overrides remain disabled fail-closed (`403 COMMITTEE_EXCEPTION_INVALID` / DB `23514`) until formal quorum rules and schema support are approved.
6. **Shared Supabase Still Out of Scope:** Local `fdr_phase26_test` readiness (`0` institutions, `0` FDRs) does **not** certify shared Supabase; a separate read-only preflight, backup, and restore test remain mandatory prior to any remote deployment.

---

## 14. Original Database Preservation Statement

**Explicit Confirmation:** The original local PostgreSQL database `127.0.0.1:5434/fdr_phase26_test` (container `fdr-phase26-postgres-v2`, volume `fdr-phase26-pgdata-v2`) **remains strictly at `16` applied migrations** (`20261027000000_init` through `20261207180000_phase05_forensic_pipeline_jobs`). Pending migration `20261220172500_phase06_governance_rbac_sod_schema` has **not** been applied to `fdr_phase26_test` or any remote database.

---

**Final Gate Verdict:** **`PASS — BACKUP RESTORE VERIFIED, CUTOVER READY`**  
*Execution stopped as instructed. Awaiting explicit operator authorization for Priority `1.5B.4B`.*
