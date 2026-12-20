# FDR Guardian AI — Priority 1.5B.1.3
## Isolated PostgreSQL Identity Confirmation & Legacy Data Preflight

**Project:** FDR Guardian AI (`SIH 2026` — Problem Statement `SIH26265`)  
**Workspace:** `C:\Users\Kishore\OneDrive\Desktop\SIH 2026`  
**Branch / HEAD:** `feature/fdr-ocr-ml` @ `a080db2227cad8e4d1444ecd6a7a8b11f829f03f` (`a080db2`, direct descendant of `fc72a55`)  
**Target Endpoint:** `127.0.0.1:5434` -> `fdr_phase26_test` (`fdr-phase26-postgres-v2` / `fdr-phase26-pgdata-v2`)  
**Preflight Executed:** December 20, 2026 (`17:11 IST` resumed live session; strictly `BEGIN READ ONLY`)  
**Mode:** Strictly Read-Only Preflight (Zero schema, migration, code, `.env`, Docker, or database mutations; zero shared Supabase access)

---

## Final Gate Status

### **PASS — LOCAL DATABASE VERIFIED**

Positive live database identity on `127.0.0.1:5434/fdr_phase26_test` (`fdr-phase26-postgres-v2`, persistent volume `fdr-phase26-pgdata-v2`), exact `16/16` Prisma migration parity with SHA-256 checksum agreement, and a clean, non-blocking legacy row inventory (`1` `admin` user, `0` institutions, `0` FDR instruments, `0` assignments, `0` renewals) have been verified via `BEGIN READ ONLY` SQL queries.

> **Stop Gate Respected:** Per Priority `1.5B.1.3` instructions, Priority `1.5B.2` authoring has **NOT** started automatically; this report awaits explicit operator authorization.

---

## Phase A — Repository, Toolchain & Container Preflight

| Verification Item | Verified Live Observation |
|---|---|
| **Branch / Exact `HEAD`** | `feature/fdr-ocr-ml` @ `a080db2227cad8e4d1444ecd6a7a8b11f829f03f` (`docs(governance): finalize 1.5B.1.1 spec and 1.5B.1.2 security gate`) |
| **Ancestry vs. `fc72a55`** | Direct child commit (`a080db2` -> `fc72a55` -> `b8fd6c1`); `git diff --stat fc72a55..HEAD` touches only `FDR_GUARDIAN_AI_PRIORITY_1_5B_1_1_FINAL_GOVERNANCE_SPEC.md` and `FDR_GUARDIAN_AI_PRIORITY_1_5B_1_2_FINAL_SECURITY_INVARIANT_REVIEW.md`. |
| **Toolchain (`npm ls --depth=0`)** | `prisma@7.10.1`, `@prisma/client@7.10.1`, `@prisma/adapter-pg@7.10.1`, `pg@8.23.1`, Node `v24.13.0`, TypeScript `5.9.3` |
| **Repo Migration Folders** | `16` directories (`20261027000000_init` through `20261207180000_phase05_forensic_pipeline_jobs`) |
| **Container Identity** | `185ac05ae185` (`fdr-phase26-postgres-v2`), `postgres:16-alpine`, `Up 2 minutes (healthy)` |
| **Volume Attachment** | Named volume `fdr-phase26-pgdata-v2` mounted at `/var/lib/postgresql/data` (`RW`) |
| **Host Port Binding** | `127.0.0.1:5434->5432/tcp` (`PORT_5434_OPEN`) |

---

## Phase B — Positive Database Identity (`BEGIN READ ONLY`)

Direct host TCP connection to `{ host: '127.0.0.1', port: 5434, database: 'fdr_phase26_test', user: 'fdr_phase26_user', ssl: false }` inside an engine-enforced `BEGIN READ ONLY` transaction confirmed:

| Field | Returned Value |
|---|---|
| `database_name` | `fdr_phase26_test` |
| `schema_name` | `public` |
| `database_user` | `fdr_phase26_user` |
| `server_address` | `172.17.0.2/32` *(container `185ac05ae185` bridge IP)* |
| `server_port` | `5432` *(mapped exclusively from host `127.0.0.1:5434`)* |
| `postgres_version` | `PostgreSQL 16.15 on x86_64-pc-linux-musl, compiled by gcc (Alpine 15.2.0) 15.2.0, 64-bit` |

Shared Supabase (`.env` host `db.djpyafebswcydvexdqzc.supabase.co`) was **never** accessed or read.

---

## Phase C — Migration History Inspection (`_prisma_migrations`)

- **Total DB Rows:** `16` (`migrationCountDisk = 16`, `extraDbMigrations = []`)
- **Applied Status:** All `16` rows report `finished_at IS NOT NULL`, `rolled_back_at IS NULL`, `applied_steps_count = 1`.
- **Checksum Verification:** **16/16 (`100%`)** database `checksum` SHA-256 values match `prisma/migrations/*/migration.sql` byte-for-byte:

| # | Migration Name | `finished_at` (UTC) | `rolled_back_at` | `applied_steps_count` | Disk SHA-256 Prefix & Match |
|---|---|---|---|---|---|
| 1 | `20261027000000_init` | `2026-11-07T16:33:51.354Z` | `null` | `1` | `36a5325a0b07` (**Exact**) |
| 2 | `20261027130000_fdr_guardian_foundation` | `2026-11-07T16:33:51.684Z` | `null` | `1` | `d351c4d9a417` (**Exact**) |
| 3 | `20261027140000_fdr_document_storage` | `2026-11-07T16:33:51.736Z` | `null` | `1` | `dffda3486386` (**Exact**) |
| 4 | `20261027150000_document_metadata_forensics` | `2026-11-07T16:33:51.803Z` | `null` | `1` | `98c6672d206b` (**Exact**) |
| 5 | `20261027160000_document_barcodes` | `2026-11-07T16:33:51.879Z` | `null` | `1` | `5c6982505905` (**Exact**) |
| 6 | `20261027170000_ocr_extractions` | `2026-11-07T16:33:51.937Z` | `null` | `1` | `02736b7f2f1c` (**Exact**) |
| 7 | `20261027180000_ela_and_layout_forensics` | `2026-11-07T16:33:52.041Z` | `null` | `1` | `cdf24215dd9c` (**Exact**) |
| 8 | `20261027190000_seal_and_signature_analysis` | `2026-11-07T16:33:52.118Z` | `null` | `1` | `e5455a442ad5` (**Exact**) |
| 9 | `20261027200000_unified_risk_findings` | `2026-11-07T16:33:52.178Z` | `null` | `1` | `58d11a6ec2d8` (**Exact**) |
| 10 | `20261027210000_bank_verification_provider` | `2026-11-07T16:33:52.258Z` | `null` | `1` | `6675300865dc` (**Exact**) |
| 11 | `20261107200000_durable_assignments_and_storage_reconciliation` | `2026-11-07T16:33:52.357Z` | `null` | `1` | `b2066a3842ee` (**Exact**) |
| 12 | `20261111234500_nullable_ocr_confidence_and_status` | `2026-11-14T08:02:12.317Z` | `null` | `1` | `b295cc23f074` (**Exact**) |
| 13 | `20261115000000_drop_confidence_status_default` | `2026-11-14T12:58:00.229Z` | `null` | `1` | `5b804fb48fe5` (**Exact**) |
| 14 | `20261207000000_phase03_auth_security_persistence` | `2026-12-16T12:55:57.694Z` | `null` | `1` | `0622faea15c6` (**Exact**) |
| 15 | `20261207120000_phase04_lifecycle_transaction_integrity` | `2026-12-16T12:55:57.744Z` | `null` | `1` | `0d02c8d86eb2` (**Exact**) |
| 16 | `20261207180000_phase05_forensic_pipeline_jobs` | `2026-12-16T12:55:57.788Z` | `null` | `1` | `e82737a13039` (**Exact**) |

- **Schema Objects Confirmed:** `30` public base tables (`29` domain/infra tables + `_prisma_migrations`) and all `8` expected PostgreSQL enums (`Role`, `FdrVerificationState`, `FdrAdministrativeState`, `FdrRenewalState`, `FdrDocumentType`, `AlertSeverity`, `AlertType`, `ReleaseRequestStatus`). `0` pre-existing `1.5B.2` governance columns found (`governanceColsAlreadyPresent = []`).

---

## Phase D — Sanitized Legacy Data Inventory *(No Emails, Hashes, or Tokens)*

| Entity / Table | Total Rows | Sanitized Breakdown & Integrity Checks |
|---|---|---|
| **`users`** | **`1`** | Grouped by `role`: `admin`: **`1`**, `applicant`: `0`, `scrutiny_officer`: `0`, `evc_inspector`: `0`. Non-secret ID: `e57c6fc7-d043-4230-8474-62d2c775f378` (`role = 'admin'`, `sessionVersion = 1`, `createdAt = 2026-12-17T09:00:20.553Z`). |
| **`institutions`** | **`0`** | `0` total rows; `0` dangling `userId` references; `0` multi-institution owners. |
| **`fdr_assignments`** | **`0`** | `0` total rows; `0` non-null `reviewerId`; `0` unmatched reviewer IDs. |
| **`fdr_renewal_requests`** | **`0`** | `0` total rows; `0` non-null `replacementFdrId`; `0` dangling, duplicate, or self-replacement references; `0` invalid tenures (`<= 0`). |
| **`fdr_instruments`** | **`0`** | `0` total rows; `createdByUserId` column not yet added (expected before `1.5B.2`); `0` dangling `institutionId` or `predecessorId` references; `0` self-predecessors. |
| **Child & Supporting Tables** | See counts | `fdr_documents`: `0`, `fdr_verification_events`: `0`, `fdr_bank_verification_requests`: `0`, `fdr_release_requests`: `0`, `fdr_risk_findings`: `0`, `fdr_alerts`: `0`, `applications`: `0`, `auth_sessions`: `5` (`0` orphan `userId`), `revoked_sessions`: `2` (`0` orphan `userId`), `security_audit_events`: `19`. |
| **`fdr_audit_logs`** | **`7`** | `1` `PROVISION_INITIAL_ADMINISTRATOR` (`USER`, unchained bootstrap event), `1` `REPORT_EXPORTED` (`REPORT_EXPORT`, hash-chained), `5` `REVIEWER_ASSIGNED` (`FDR_INSTRUMENT`, unchained historical verification logs with `fdrId`/`institutionId` cleanly nulled via `SetNull` on prior cleanup). `0` orphans in `facilities`/`faculties`/`applications`. |

---

## Phase E — Backfill Feasibility & Constraint Preflight Evaluation

Assessed against [FDR_GUARDIAN_AI_PRIORITY_1_5B_1_1_FINAL_GOVERNANCE_SPEC.md](file:///c:/Users/Kishore/OneDrive/Desktop/SIH%202026/docs/release/FDR_GUARDIAN_AI_PRIORITY_1_5B_1_1_FINAL_GOVERNANCE_SPEC.md) and [FDR_GUARDIAN_AI_PRIORITY_1_5B_1_2_FINAL_SECURITY_INVARIANT_REVIEW.md](file:///c:/Users/Kishore/OneDrive/Desktop/SIH%202026/docs/audits/FDR_GUARDIAN_AI_PRIORITY_1_5B_1_2_FINAL_SECURITY_INVARIANT_REVIEW.md):

| Preflight Rule / Check | Local DB Feasibility | Finding & Justification |
|---|---|---|
| **1. Applicant ownership -> `UserInstitutionMembership`** | **PASS** (`0` rows affected) | `0` `institutions` and `0` `applicant` users; deterministic `INSERT` (`membershipRole = 'INSTITUTIONAL_APPLICANT'`, no SQL `DEFAULT`) succeeds with `0` conflicts. |
| **2. Oldest eligible institution as primary membership** | **PASS** (`0` rows affected) | `0` multi-institution users; `open_stint_unique_idx`, `primary_active_unique_idx`, and `CHECK ("isPrimary" = false OR "status" = 'ACTIVE')` encounter `0` violations. |
| **3. Existing `admin` -> `SYSTEM_ADMIN` designation** | **PASS** (`1` row affected) | User `e57c6fc7-d043-4230-8474-62d2c775f378` (`role = 'admin'`) deterministically maps to `regulatoryDesignation = 'SYSTEM_ADMIN'`, `accountStatus = 'ACTIVE'`, satisfying the two-valued `users_role_designation_consistency_chk`. |
| **4. Existing `scrutiny_officer` without `GLOBAL` scope** | **PASS** (`0` rows affected) | `0` `scrutiny_officer` accounts exist in `fdr_phase26_test`; SQL migration inserts `0` automatic `GLOBAL` rows into `regulatory_jurisdiction_scopes`. |
| **5. Existing `evc_inspector` without `GLOBAL` scope** | **PASS** (`0` rows affected) | `0` `evc_inspector` accounts exist in `fdr_phase26_test`; SQL migration inserts `0` automatic `GLOBAL` rows into `regulatory_jurisdiction_scopes`. |
| **6. Exact PK `reviewerId` -> `reviewerUserId` resolution** | **PASS** (`0` rows affected) | `0` rows in `fdr_assignments`; additive nullable `reviewerUserId` with `ON DELETE RESTRICT` FK to `users(id)` applies cleanly with `0` unmapped strings. |
| **7. Renewal `replacementFdrId` FK (`Restrict`) & unique index** | **PASS** (`0` rows affected) | `0` rows in `fdr_renewal_requests` (`0` dangling, `0` duplicate, `0` self-replacement); partial unique index and `ON DELETE RESTRICT` FK apply cleanly. |
| **8. Enum, Constraint & Index Namespace Check** | **PASS** (`0` collisions) | None of the `8` additive enums, `2` new tables, new `CHECK` constraints (`users_role_designation_consistency_chk`, `fdr_release_requests_sod_*`, scope completeness), or partial unique indexes collide with existing `pg_type`/`pg_constraint`/`pg_indexes` names. |

### Anomalies, Caveats & Separate Scope Boundary

- **Zero Blocking Anomalies on `fdr_phase26_test` (`127.0.0.1:5434`):** All `16` migrations, schema constraints, and backfill targets are cleanly verifiable and conflict-free.
- **Informational Historical Audit Rows (`7` Rows):** `5` historical `REVIEWER_ASSIGNED` rows in `fdr_audit_logs` have `fdrId = NULL` / `institutionId = NULL` (expected artifact of `ON DELETE SET NULL` during earlier test runs) and `entryHash = NULL`; they violate no proposed constraint and are preserved intact.
- **Separate Shared-Supabase Boundary:** Because this preflight strictly inspected **only** isolated `fdr_phase26_test`, `fdr_phase26_test` having `0` institutions/officers/assignments does **not** prove shared Supabase is equally empty—a separate read-only preflight on Supabase remains mandatory before ever deploying `1.5B.2` beyond local Postgres.

---

## Integrity Declaration & Next Gate

- **No State Modified:** Zero edits were made to `src/`, `prisma/schema.prisma`, `prisma/migrations/**`, `.env*`, Docker container `fdr-phase26-postgres-v2`, volume `fdr-phase26-pgdata-v2`, or any database row; all SQL statements executed inside PostgreSQL `BEGIN READ ONLY` transactions; shared Supabase was untouched.
- **Only Modified Repository Path:** `docs/release/FDR_GUARDIAN_AI_PRIORITY_1_5B_1_3_LOCAL_DB_PREFLIGHT.md`.
- **Recommendation:** Isolated local PostgreSQL (`127.0.0.1:5434/fdr_phase26_test`) is **ready for Priority `1.5B.2`** (`schema.prisma` + additive SQL migration authoring). Execution remains paused awaiting explicit operator approval.
