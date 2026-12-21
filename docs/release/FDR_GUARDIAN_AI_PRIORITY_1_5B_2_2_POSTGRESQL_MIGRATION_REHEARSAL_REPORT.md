# FDR Guardian AI — Priority 1.5B.2.2 PostgreSQL Migration Rehearsal & Trigger Integration Validation Report

**Project:** SIH 2026 — SIH26265 (`FDR Guardian AI`)  
**Workspace:** `C:\Users\Kishore\OneDrive\Desktop\SIH 2026`  
**Branch:** `feature/fdr-ocr-ml`  
**HEAD Commit Verified:** `8b62272a82b12af4b20154577739c11628f0e8a4` (`feat(governance): author hardened RBAC, jurisdiction, and release SoD schema`)  
**Rehearsed Migration:** `20261220172500_phase06_governance_rbac_sod_schema` (`SHA-256: e391d50ba41edf7890774156313dddb570e7ed2e8d73fd2175cc332ce77be330`)  
**Prisma Toolchain:** `7.10.1` (`prisma7.config.ts`, `prisma/schema.prisma`)  
**PostgreSQL Engine:** `PostgreSQL 16.15 on x86_64-pc-linux-musl, compiled by gcc (Alpine 15.2.0) 15.2.0, 64-bit`  
**Rehearsal Date:** `2026-12-20`  
**Final Gate:** **PASS — POSTGRESQL MIGRATION REHEARSAL VERIFIED**

---

## 1. Executive Summary

A live PostgreSQL 16 rehearsal of migration `20261220172500_phase06_governance_rbac_sod_schema` was executed inside a disposable clone database (`fdr_phase26_governance_rehearsal`) created from the verified isolated source database (`127.0.0.1:5434/fdr_phase26_test`) in existing container `fdr-phase26-postgres-v2` (persistent volume `fdr-phase26-pgdata-v2`).

All safety boundaries held throughout:
- **Source database preserved untouched:** `fdr_phase26_test` remained completely unaltered (`16` applied migrations, `30` public tables, `0` release triggers, identical row counts before and after rehearsal).
- **Shared Supabase untouched:** zero connections were made to Supabase, `.env`, `.env.example`, or Docker volume configuration.
- **No runtime or client regeneration changes:** `src/`, `src/generated/prisma/`, `prisma/schema.prisma`, all `17` migration directories on disk, and runtime RBAC logic remain unmodified at verified `HEAD` `8b62272a82b12af4b20154577739c11628f0e8a4`.
- **Rehearsal results:** `prisma migrate deploy` applied cleanly (`17` applied migrations, exact SHA-256 checksum match), pre-migration synthetic legacy fixtures were deterministically backfilled according to spec, **`138 / 138` live PostgreSQL constraint and trigger integration tests passed (`0` failures)**, `npx prisma validate --config prisma7.config.ts` succeeded, and `fdr_phase26_governance_rehearsal` was cleanly dropped with `0` residual databases or connections.

---

## 2. Repository, Container & Source Database Preflight

### 2.1 Git & Environment State
- **Branch / HEAD:** `feature/fdr-ocr-ml` @ `8b62272a82b12af4b20154577739c11628f0e8a4`
- **Working Tree Before Report:** Clean (`git status --short` returned empty output).
- **On-disk Migrations:** `17` migration directories (`20261027000000_init` through `20261207180000_phase05_forensic_pipeline_jobs`, plus pending `20261220172500_phase06_governance_rbac_sod_schema`).

### 2.2 Container & Source Identity Verification
Verified via read-only `BEGIN READ ONLY` SQL inspection prior to cloning:
- **Docker Container:** `185ac05ae185` (`fdr-phase26-postgres-v2`, image `postgres:16-alpine`)
- **Persistent Volume Mount:** `fdr-phase26-pgdata-v2` -> `/var/lib/postgresql/data`
- **Port Binding:** `127.0.0.1:5434 -> 5432/tcp`
- **Source Database Identity:** `database_name = fdr_phase26_test`, `schema_name = public`, `current_user = fdr_phase26_user`, `server_addr = 172.17.0.2/32`, `server_port = 5432`
- **Pre-Clone Active User Sessions:** `0` active non-internal sessions on `fdr_phase26_test`
- **Source Schema & Data Baseline:** `16` applied migrations (latest: `20261207180000_phase05_forensic_pipeline_jobs`, finished `2026-12-16T12:55:57.788Z`), `30` public tables, baseline counts:
  - `users`: `1` (`e57c6fc7-d043-4230-8474-62d2c775f378`)
  - `institutions`: `0`, `fdr_instruments`: `0`, `fdr_documents`: `0`, `fdr_release_requests`: `0`, `fdr_renewal_requests`: `0`, `fdr_assignments`: `0`
  - `auth_sessions`: `5`, `revoked_sessions`: `2`, `fdr_audit_logs`: `7`, `security_audit_events`: `19`

---

## 3. Rehearsal Clone & Pre-Migration Synthetic Legacy Seeding

A clean template clone `fdr_phase26_governance_rehearsal` was created via `CREATE DATABASE "fdr_phase26_governance_rehearsal" TEMPLATE "fdr_phase26_test" OWNER "fdr_phase26_user"`, verified for exact DB identity (`current_database() = 'fdr_phase26_governance_rehearsal'`), and seeded **before** running `20261220172500_phase06_governance_rbac_sod_schema` using synthetic pre-migration fixtures:

- **Users (`5` total, including cloned baseline `e57c6fc7...`):**
  - `11111111-1111-4111-8111-111111111101` (`admin`)
  - `11111111-1111-4111-8111-111111111102` (`scrutiny_officer`)
  - `11111111-1111-4111-8111-111111111103` (`evc_inspector`)
  - `11111111-1111-4111-8111-111111111104` (`applicant`)
- **Institutions (`2` owned by `...1104`):**
  - `22222222-2222-4222-8222-222222222201` (`Legacy College Oldest`, `createdAt: 2024-06-01`)
  - `22222222-2222-4222-8222-222222222202` (`Legacy College Newer`, `createdAt: 2025-06-01`)
- **FDR Instruments (`4`):** `33333333-3333-4333-8333-333333333301`..`3304`
- **Renewal Request (`1`):** `44444444-4444-4444-8444-444444444401` (`3303 -> 3304`)
- **Assignments (`2`):** `55555555-5555-4555-8555-555555555501` (`reviewerId = ...1102`, valid User UUID) and `55555555-5555-4555-8555-555555555502` (`reviewerId = 'legacy-unmapped-officer-code'`, unresolvable string)
- **Legacy Release Requests (`4` across lifecycle stages):**
  - `66666666-6666-4666-8666-666666666601` (`SUBMITTED`)
  - `66666666-6666-4666-8666-666666666602` (`COMMITTEE_REVIEW`)
  - `66666666-6666-4666-8666-666666666603` (`APPROVED`)
  - `66666666-6666-4666-8666-666666666604` (`DISBURSED`)

---

## 4. Migration Execution & Post-Migration Catalog Verification

### 4.1 `prisma migrate deploy` Result
Executed `npx prisma migrate status --config prisma7.config.ts` followed by `npx prisma migrate deploy --config prisma7.config.ts` with process-local `DATABASE_URL` targeting `127.0.0.1:5434/fdr_phase26_governance_rehearsal`:
- Confirmed Prisma resolved strictly `Datasource "db": PostgreSQL database "fdr_phase26_governance_rehearsal", schema "public" at "127.0.0.1:5434"`.
- Migration `20261220172500_phase06_governance_rbac_sod_schema` applied in `1` step (`applied_steps_count: 1`, `rolled_back_at: null`, finished `2026-12-20T12:50:40.681Z`).
- Total applied migrations in rehearsal `_prisma_migrations`: `17`.
- Stored `_prisma_migrations.checksum`: `e391d50ba41edf7890774156313dddb570e7ed2e8d73fd2175cc332ce77be330` (exact match with disk `migration.sql` SHA-256).

### 4.2 Migrated Schema & Backfill Verification
- **Catalog objects verified:** `16` enums, `32` tables (`31` models + `_prisma_migrations`), `15` `ON DELETE RESTRICT` foreign keys (`on_delete_code = 'r'`), `28` table `CHECK` constraints, `8` partial unique indexes (`6` new governance partial indexes + existing `fdr_assignments_fdrId_active_unique_idx` and `fdr_instruments_predecessorId_unique_idx`), trigger `fdr_release_requests_governance_guard_trg` (`tgenabled = 'O'`) backed by `fdr_release_requests_enforce_governance_write()`.
- **Deterministic backfill verified:**
  - **Users:** `admin` (`...1101`, `e57c6fc7...`) -> `SYSTEM_ADMIN`; `scrutiny_officer` (`...1102`) -> `SCRUTINY_OFFICER`; `evc_inspector` (`...1103`) -> `EVC_FIELD_INSPECTOR`; `applicant` (`...1104`) -> `NULL`; all `accountStatus = ACTIVE`.
  - **Institutions:** both `...2201` and `...2202` received `verificationStatus = PENDING_VERIFICATION`, `registrationProvenance = LEGACY_MIGRATED`, `verifiedAt = NULL`, `verifiedByUserId = NULL`.
  - **Memberships:** `2` `ACTIVE` `INSTITUTIONAL_APPLICANT` rows backfilled (`statusReason = 'LEGACY_INSTITUTION_OWNER_BACKFILL'`), with `isPrimary = true` ONLY on oldest institution `...2201` and `isPrimary = false` on `...2202`.
  - **Jurisdiction Scopes:** `0` rows created automatically (zero implicit `GLOBAL` grants).
  - **Assignments:** `...5501` resolved `reviewerUserId = '11111111-1111-4111-8111-111111111102'`; `...5502` preserved `reviewerUserId = NULL`.
  - **Legacy Release Requests:** all `4` pre-migration rows (`...6601`..`...6604`) set to `governanceVersion = 1` with all five actor columns `NULL`.

---

## 5. Live PostgreSQL Integration Test Summary (`138 / 138` Passed)

All `138` tests executed cleanly against live `PostgreSQL 16.15` constraints and triggers in `fdr_phase26_governance_rehearsal` inside savepoint-isolated transactions:

| Section | Coverage | Passed / Total | Verified SQLSTATEs / Outcomes |
| :--- | :--- | :---: | :--- |
| **6A** | User Role & Designation CHECK + Enum validation | **19 / 19** | Valid 8 role/designation tuples pass; 9 invalid/NULL combinations fail `23514` (`users_role_designation_consistency_chk`); unknown enums fail `22P02` |
| **6B** | Membership defaults, open-stint/primary partial indexes, CHECKs | **13 / 13** | Omitted `membershipRole` fails `23502`; duplicate open stint fails `23505` (`open_stint_unique_idx`); multi-`REVOKED` + `1` `ACTIVE` passes; 2nd `isPrimary=true` `ACTIVE` fails `23505` (`primary_active_unique_idx`); non-`ACTIVE` primary (`PENDING`/`SUSPENDED`/`REVOKED`), invalid effective window, actor/timestamp mismatches fail `23514` |
| **6C** | Jurisdiction Scopes (5 types, mutual exclusion, global uniqueness, self-grant) | **20 / 20** | All 5 valid scopes (`GLOBAL`, `REGION`, `STATE`, `DISTRICT`, `INSTITUTION`) pass; missing/blank targets & mixed target columns across all 5 types fail `23514`; invalid window fails `23514`; duplicate active `GLOBAL` fails `23505` (`active_global_unique_idx`); `REVOKED` + `ACTIVE` `GLOBAL` passes; self-grant fails `23514` |
| **6D-RESTRICT** | All `15` `ON DELETE RESTRICT` foreign keys via live `DELETE` | **15 / 15** | Every child reference across `fdr_assignments`, `fdr_instruments`, `fdr_release_requests` (5 actor cols), `fdr_renewal_requests`, `institutions`, `regulatory_jurisdiction_scopes` (2 cols), and `user_institution_memberships` (4 cols) blocks `DELETE` with SQLSTATE `23503` |
| **6D-INST** | Institution non-empty/unique statutory IDs & status provenance | **7 / 7** | Blank `aictePermanentId`/`aisheCode` & missing `VERIFIED`/`SUSPENDED` provenance fail `23514`; duplicate non-null IDs fail `23505`; multi-`NULL` passes |
| **6D-RENEWAL** | Renewal self-replacement & unique replacement FK | **2 / 2** | `replacementFdrId = fdrId` fails `23514`; duplicate `replacementFdrId` fails `23505` |
| **6D-SESSION** | Session cascade vs audit preservation contrast | **1 / 1** | Deleting `User` cascades `auth_sessions` (`0` remaining) and `SET NULL`s `revoked_sessions.userId` (audit preserved) |
| **6E** | Release pairwise SoD CHECKs & committee override check | **7 / 7** | All 6 prohibited collisions (`submittedBy` vs `scrutinizedBy`/`approvedBy`/`rejectedBy`/`disbursedBy`; `scrutinizedBy` vs `disbursedBy`; `approvedBy` vs `disbursedBy`) fail `23514`; `scrutinizedBy = approvedBy` succeeds in SQL (see Section 6 gap note) |
| **7-TRG** | Trigger Tests 1–15 (versioning, immutability, stage actors, transitions, chronology, `v1` legacy path) | **54 / 54** | Default `governanceVersion=2`; reject `INSERT v1` & `2->1` downgrade (`23514`); immutable actors & timestamps (`23514`); strict stage actor completeness & pairing (`23514`); invalid/skipped/terminal transitions blocked (`23514`); complete `SUBMITTED -> UNDER_SCRUTINY -> COMMITTEE_REVIEW -> APPROVED -> DISBURSED` E2E passes; timestamp chronology (`approvedAt >= scrutinizedAt`, `rejectedAt >= scrutinizedAt`, `disbursedAt >= approvedAt`) enforced (`23514`); pre-migration `v1` rows preserved at rest and enforce trigger transitions & SoD forward without requiring fabricated prior actors |

---

## 6. Governance & Committee Escalation Provenance Finding

As confirmed by live test `6E` and catalog inspection on `fdr_release_requests`:
- PostgreSQL permits `scrutinizedByUserId = approvedByUserId` (as an emergency/committee-escalation allowance while still blocking `submittedByUserId` overlap and `disbursedByUserId` overlap with both scrutineer and approver).
- **`information_schema.columns` on `fdr_release_requests` confirmed zero database columns matching `exception`, `override`, or `audit`** (only `committeeRemarks` exists as optional free text).
- Therefore, **SQL acceptance of `scrutinizedByUserId = approvedByUserId` does NOT prove an authorized committee exception at the database layer**. Runtime application enforcement in Priority `1.5B.3` MUST validate committee/quorum override authority and atomically write a chained `FdrAuditLog` record inside the same `$transaction` whenever `scrutinizedByUserId === approvedByUserId`.

---

## 7. Database Role, Ownership & Trigger Protection Review (Section 8)

Live PostgreSQL catalog queries on `fdr_phase26_governance_rehearsal` (mirroring `fdr_phase26_test`) revealed:
- **Roles:** `fdr_phase26_user` is the sole non-internal database role (`rolsuper = true`, `rolcreaterole = true`, `rolcreatedb = true`, `rolbypassrls = true`, `rolcanlogin = true`).
- **Object Ownership & Effective Privileges:**
  - `fdr_phase26_user` owns all `32` public tables (`30` in `fdr_phase26_test`) and function `public.fdr_release_requests_enforce_governance_write()` (`prosecdef = false`).
  - `public` schema is owned by `pg_database_owner` with `has_schema_privilege('fdr_phase26_user', 'public', 'CREATE') = true` and `'USAGE' = true`.
  - `has_table_privilege('fdr_phase26_user', 'public.fdr_release_requests', 'TRIGGER') = true` and `'TRUNCATE' = true`.

### Security Implication & Staging/Production Recommendation
Because the current local development/application database role `fdr_phase26_user` is both superuser and table/function owner, any runtime execution path using this role could theoretically execute `ALTER TABLE ... DISABLE TRIGGER`, `DROP TRIGGER`, or `DROP CONSTRAINT` against `fdr_release_requests` or audit tables.

For staging and production deployments:
1. **Separate Migration Owner Role:** Restrict schema ownership, `CREATE` on `public`, `ALTER TABLE`, `DROP`, and trigger DDL strictly to a dedicated CI/deployment migration role (`fdr_migrator`).
2. **Least-Privilege Runtime Role:** Run the Next.js / worker runtime under a separate `NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOBYPASSRLS` application role granted only DML (`SELECT, INSERT, UPDATE`, and scoped `DELETE` only where non-audit tables require it), with **no** ownership, **no** `TRIGGER` privilege, **no** `TRUNCATE` privilege, and **no** `CREATE` privilege on `public`.

---

## 8. Schema Validation, Rehearsal Cleanup & Source Database Parity

### 8.1 Prisma Schema Validation
- `npx prisma validate --config prisma7.config.ts` exited cleanly with code `0` (`The schema at prisma\schema.prisma is valid`), without regenerating `src/generated/prisma/`.

### 8.2 Rehearsal Cleanup & Post-Cleanup Verification
- Terminated connections needed on `fdr_phase26_governance_rehearsal`: `0`.
- Executed explicit single-database drop: `DROP DATABASE "fdr_phase26_governance_rehearsal"`.
- Post-drop `pg_database` catalog list: `["fdr_phase26_test", "postgres"]` (`rehearsalGone: true`).
- Post-cleanup `BEGIN READ ONLY` parity check on `fdr_phase26_test`:
  - `database_name = fdr_phase26_test`, `schema_name = public`, `current_user = fdr_phase26_user`
  - Applied migrations: `16` (`20261207180000_phase05_forensic_pipeline_jobs`, `20261220172500_phase06_governance_rbac_sod_schema` **absent**)
  - Public tables: `30` (`user_institution_memberships` and `regulatory_jurisdiction_scopes` **absent**)
  - Release triggers on `fdr_release_requests`: `[]` (`0` triggers)
  - Row counts: `users = 1`, `institutions = 0`, `fdr_instruments = 0`, `fdr_documents = 0`, `fdr_release_requests = 0`, `fdr_renewal_requests = 0`, `fdr_assignments = 0`, `auth_sessions = 5`, `revoked_sessions = 2`, `fdr_audit_logs = 7`, `security_audit_events = 19` (100% pre-rehearsal match).
- Docker check (`docker ps --filter "name=fdr-phase26-postgres-v2"`): container `185ac05ae185` remains `Up` and `(healthy)` with `127.0.0.1:5434->5432/tcp` and volume `fdr-phase26-pgdata-v2` intact.

---

## 9. Next Step Authorization Boundary

- Migration `20261220172500_phase06_governance_rbac_sod_schema` is verified on PostgreSQL 16.15 and ready for synchronized rollout **after** Priority `1.5B.3` updates application runtime code, Prisma Client regeneration, session/RBAC/audit services, and transaction handlers to populate the new governance columns and enforce application-level committee exception auditing.
- **`fdr_phase26_test` has intentionally NOT been migrated yet** so running Next.js runtime code (`src/generated/prisma/` from `16` migrations) remains unbroken until Priority `1.5B.3`.
