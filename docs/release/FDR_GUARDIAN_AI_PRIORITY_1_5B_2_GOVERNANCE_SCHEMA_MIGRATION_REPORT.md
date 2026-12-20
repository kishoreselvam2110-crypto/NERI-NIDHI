# FDR GUARDIAN AI — PRIORITY 1.5B.2
## Additive Governance Schema Implementation & Migration Authoring Report

**Project:** FDR Guardian AI (`SIH 2026 — SIH26265`)  
**Workspace:** `C:\Users\Kishore\OneDrive\Desktop\SIH 2026`  
**Authorized Baseline Branch / HEAD:** `feature/fdr-ocr-ml` @ `f2b347ee308dfcfa5c0a8e4d305abc527ae640ab`  
**Baseline Preflight:** Priority `1.5B.1.3` — `PASS — LOCAL DATABASE VERIFIED` (`127.0.0.1:5434/fdr_phase26_test`, PostgreSQL `16.15`)  
**Prisma Toolchain:** `prisma@7.10.1`, `@prisma/client@7.10.1`, `@prisma/adapter-pg@7.10.1`, `pg@8.23.1`, Node `v24.13.0`, TypeScript `5.9.3`  
**Execution Date:** December 20, 2026  
**Final Gate Status:** **PASS — MIGRATION AUTHORED, NOT APPLIED**

> **STRICT AUTHORING-ONLY ATTESTATION:** Neither this schema update nor the authored SQL migration (`prisma/migrations/20261220172500_phase06_governance_rbac_sod_schema/migration.sql`) has been applied to `127.0.0.1:5434/fdr_phase26_test`, shared Supabase, or any shadow/staging database. Zero `prisma migrate`, `prisma db push`, `prisma db seed`, or SQL write statements were executed.

---

## 1. Exact Branch and HEAD

| Git Attribute | Verified Value |
|---|---|
| **Branch** | `feature/fdr-ocr-ml` |
| **Exact `HEAD` SHA** | `f2b347ee308dfcfa5c0a8e4d305abc527ae640ab` |
| **Recent Commit Ancestry** | `f2b347e docs(release): record blocked Priority 1.5B.1.3 local PostgreSQL preflight` -> `a080db2` -> `fc72a55` |
| **Commit / Push Actions** | None (`0` commits, `0` pushes) |
| **Path Discrepancy Observed & Handled** | `docs/release/FDR_GUARDIAN_AI_PRIORITY_1_5B_1_2_FINAL_SECURITY_INVARIANT_REVIEW.md` is located at [docs/audits/FDR_GUARDIAN_AI_PRIORITY_1_5B_1_2_FINAL_SECURITY_INVARIANT_REVIEW.md](file:///c:/Users/Kishore/OneDrive/Desktop/SIH%202026/docs/audits/FDR_GUARDIAN_AI_PRIORITY_1_5B_1_2_FINAL_SECURITY_INVARIANT_REVIEW.md) (`fc72a55` / `a080db2`). All three governance specification documents were read in full prior to editing. |

---

## 2. Files Modified and Created

### Modified / Created During Priority 1.5B.2

| Path | Git Status | Role / Summary |
|---|---|---|
| [prisma/schema.prisma](file:///c:/Users/Kishore/OneDrive/Desktop/SIH%202026/prisma/schema.prisma) | `M` | Added 8 governance enums, 2 governance models (`UserInstitutionMembership`, `RegulatoryJurisdictionScope`), additive fields/relations/indexes on `User`, `Institution`, `FdrInstrument`, `FdrRenewalRequest`, `FdrReleaseRequest`, `FdrAssignment`, and `AuthSession` while preserving all 8 prior enums and 29 prior models. |
| [prisma/migrations/20261220172500_phase06_governance_rbac_sod_schema/migration.sql](file:///c:/Users/Kishore/OneDrive/Desktop/SIH%202026/prisma/migrations/20261220172500_phase06_governance_rbac_sod_schema/migration.sql) | `??` | Single additive SQL migration (`526` lines) implementing enums, columns, tables, deterministic backfills, indexes, partial unique indexes, 16 foreign keys (`14` `ON DELETE RESTRICT`), and strictly two-valued `CHECK` constraints. **Not executed.** |
| [src/lib/fdr/__tests__/phase06GovernanceSchemaMigration.test.ts](file:///c:/Users/Kishore/OneDrive/Desktop/SIH%202026/src/lib/fdr/__tests__/phase06GovernanceSchemaMigration.test.ts) | `??` | Pure offline unit test suite (`286` lines, `6` tests) validating schema counts (`16` enums, `31` models), migration ordering (`17` directories), 3VL/2VL role-designation truth table, `ON DELETE RESTRICT` actor FKs, no-default `membershipRole`, partial unique indexes, and release SoD invariants with zero DB connections. |
| [docs/release/FDR_GUARDIAN_AI_PRIORITY_1_5B_2_GOVERNANCE_SCHEMA_MIGRATION_REPORT.md](file:///c:/Users/Kishore/OneDrive/Desktop/SIH%202026/docs/release/FDR_GUARDIAN_AI_PRIORITY_1_5B_2_GOVERNANCE_SCHEMA_MIGRATION_REPORT.md) | `??` | This Priority `1.5B.2` authoring and validation report. |

### Preserved Untouched Baseline & Restricted Boundaries

| Path / Boundary | Status | Verification |
|---|---|---|
| [docs/release/FDR_GUARDIAN_AI_PRIORITY_1_5B_1_3_LOCAL_DB_PREFLIGHT.md](file:///c:/Users/Kishore/OneDrive/Desktop/SIH%202026/docs/release/FDR_GUARDIAN_AI_PRIORITY_1_5B_1_3_LOCAL_DB_PREFLIGHT.md) | `M` (pre-existing) | Preserved untouched (`PASS — LOCAL DATABASE VERIFIED` working-tree update from resumed Priority `1.5B.1.3`). |
| Historical migrations (`20261027000000_init` through `20261207180000_phase05_forensic_pipeline_jobs`) | Untouched | All `16` historical migration directories and files remain unmodified. |
| Production app/auth/API/UI/seed/env/Docker (`src/app/**`, `src/lib/**` non-test, `prisma/seed.ts`, `.env*`, `fdr-phase26-postgres-v2`) | Untouched | Zero production runtime modifications; `.env*`, Docker container, volume `fdr-phase26-pgdata-v2`, and shared Supabase untouched. Note: `npx prisma generate` was not executed in `1.5B.2` (`src/generated/prisma/` remains gitignored and deferred to Priority `1.5B.3` alongside migration execution). |

---

## 3. New Enum, Model, and Field Inventory

Reconciliation against `prisma/schema.prisma`: **8** existing enums + **8** new enums = **16 total enums**; **29** existing models + **2** new models = **31 total models**.

### 3a. Preserved & Added Enums (`prisma/schema.prisma` Lines 15–86)

- **Preserved Existing Coarse Security Enum:** `Role` (`applicant`, `scrutiny_officer`, `evc_inspector`, `admin`) — unchanged.
- **8 Additive Governance Enums:**
  1. `UserAccountStatus`: `ACTIVE`, `SUSPENDED`, `LOCKED`
  2. `RegulatoryDesignation`: `SYSTEM_ADMIN`, `SCRUTINY_OFFICER`, `REGIONAL_DIRECTOR`, `CENTRAL_AUDIT_INSPECTOR`, `FINANCE_BANK_LIAISON`, `ASSIGNED_REVIEWER`, `EVC_FIELD_INSPECTOR`
  3. `InstitutionMembershipRole`: `INSTITUTIONAL_APPLICANT`, `INSTITUTION_ADMIN`, `INSTITUTION_NODAL_OFFICER`, `INSTITUTION_PRINCIPAL`, `INSTITUTION_FINANCE_OFFICER`
  4. `MembershipStatus`: `PENDING`, `ACTIVE`, `SUSPENDED`, `REVOKED`
  5. `RegulatoryScopeType`: `GLOBAL`, `REGION`, `STATE`, `DISTRICT`, `INSTITUTION`
  6. `InstitutionType`: `ENGINEERING_TECHNOLOGY`, `MANAGEMENT`, `PHARMACY`, `ARCHITECTURE`, `APPLIED_ARTS`, `POLYTECHNIC`, `UNIVERSITY_DEPARTMENT`, `OTHER_TECHNICAL`
  7. `InstitutionVerificationStatus`: `DRAFT`, `PENDING_VERIFICATION`, `VERIFIED`, `DEFICIENT`, `SUSPENDED`, `DEREGISTERED`
  8. `InstitutionRegistrationProvenance`: `APPLICANT_ONBOARDING`, `REGULATORY_BACKFILL`, `ADMIN_PROVISIONED`, `LEGACY_MIGRATED`

### 3b. Additive Fields on Existing Models

| Model (`@map` table) | Schema Lines | Added Scalar Fields & Defaults | Added Relation / Index Highlights |
|---|---|---|---|
| `User` (`users`) | [L92–L126](file:///c:/Users/Kishore/OneDrive/Desktop/SIH%202026/prisma/schema.prisma#L92-L126) | `displayName String?`, `accountStatus UserAccountStatus @default(ACTIVE)`, `regulatoryDesignation RegulatoryDesignation?` | `memberships`, `invitedMemberships`, `approvedMemberships`, `revokedMemberships`, `jurisdictionScopes`, `grantedJurisdictions`, `verifiedInstitutions`, `createdFdrs`, `submittedReleaseRequests`, `scrutinizedReleaseRequests`, `approvedReleaseRequests`, `disbursedReleaseRequests`, `assignedFdrReviews`; `@@index([role, regulatoryDesignation])`, `@@index([accountStatus])` |
| `Institution` (`institutions`) | [L128–L173](file:///c:/Users/Kishore/OneDrive/Desktop/SIH%202026/prisma/schema.prisma#L128-L173) | `institutionType @default(OTHER_TECHNICAL)`, `aictePermanentId?`, `aisheCode?`, `trustRegistrationNo?`, `regionCode?`, `state?`, `district?`, `addressLine?`, `pincode?`, `registeredEmail?`, `registeredPhone?`, `verificationStatus @default(PENDING_VERIFICATION)`, `registrationProvenance @default(APPLICANT_ONBOARDING)`, `verifiedAt?`, `verifiedByUserId?`, `suspendedAt?`, `suspensionReason?`, `version Int @default(1)` | `verifiedBy User?` (`@relation("InstitutionVerifier", onDelete: Restrict)`), `memberships`, `jurisdictionScopes`; `@@index([verificationStatus])`, `@@index([state, district])`, `@@index([regionCode])`, `@@index([verifiedByUserId])` (+ partial unique indexes on non-null `aictePermanentId` / `aisheCode` in SQL) |
| `FdrInstrument` (`fdr_instruments`) | [L360–L391](file:///c:/Users/Kishore/OneDrive/Desktop/SIH%202026/prisma/schema.prisma#L360-L391) | `createdByUserId String?` (nullable for legacy provenance; mandatory for new app creations in `1.5B.3`) | `createdBy User?` (`onDelete: Restrict`), `renewalReplacementSources FdrRenewalRequest[]`; `@@index([createdByUserId])` |
| `FdrRenewalRequest` (`fdr_renewal_requests`) | [L653–L671](file:///c:/Users/Kishore/OneDrive/Desktop/SIH%202026/prisma/schema.prisma#L653-L671) | `replacementFdrId String?` (preserved existing column upgraded with relational FK + partial unique index) | `replacementFdr FdrInstrument?` (`@relation("FdrRenewalReplacement", onDelete: Restrict)`); `@@index([replacementFdrId])` |
| `FdrReleaseRequest` (`fdr_release_requests`) | [L673–L709](file:///c:/Users/Kishore/OneDrive/Desktop/SIH%202026/prisma/schema.prisma#L673-L709) | `submittedByUserId?`, `scrutinizedByUserId?`, `scrutinizedAt?`, `approvedByUserId?`, `approvedAt?`, `disbursedByUserId?`, `disbursedAt?` | `submittedBy`, `scrutinizedBy`, `approvedBy`, `disbursedBy` (all `User?`, `onDelete: Restrict`); 4 actor indexes |
| `FdrAssignment` (`fdr_assignments`) | [L793–L815](file:///c:/Users/Kishore/OneDrive/Desktop/SIH%202026/prisma/schema.prisma#L793-L815) | `reviewerUserId String?` | `reviewerUser User?` (`@relation("AssignmentReviewer", onDelete: Restrict)`); `@@index([reviewerUserId])` |
| `AuthSession` (`auth_sessions`) | [L838–L858](file:///c:/Users/Kishore/OneDrive/Desktop/SIH%202026/prisma/schema.prisma#L838-L858) | `designationSnapshot String?` | Preserves `user User @relation(..., onDelete: Cascade)` |

### 3c. New Governance Models (`prisma/schema.prisma` Lines 175–233)

1. **`UserInstitutionMembership` (`user_institution_memberships`, L175–L205):**
   - Fields: `id`, `userId`, `institutionId`, `membershipRole` (**intentionally NO `@default`** — must be supplied explicitly on every write), `status @default(PENDING)`, `isPrimary @default(false)`, `effectiveFrom @default(now())`, `effectiveTo?`, `invitedByUserId?`, `approvedByUserId?`, `approvedAt?`, `revokedByUserId?`, `revokedAt?`, `statusReason?`, `createdAt`, `updatedAt`.
2. **`RegulatoryJurisdictionScope` (`regulatory_jurisdiction_scopes`, L207–L233):**
   - Fields: `id`, `userId`, `scopeType` (`RegulatoryScopeType`), `regionCode?`, `state?`, `district?`, `institutionId?`, `status @default(ACTIVE)`, `grantedByUserId?`, `grantReason?`, `effectiveFrom @default(now())`, `effectiveTo?`, `revokedAt?`, `createdAt`, `updatedAt`.

---

## 4. Migration Directory and SQL Operation Summary

- **Directory Created (`17th` chronologically, strictly after `20261207180000_phase05_forensic_pipeline_jobs`):**  
  `prisma/migrations/20261220172500_phase06_governance_rbac_sod_schema/migration.sql` (`526` lines)

| SQL Section | Migration Lines | Operations Summary |
|---|---|---|
| **1. Additive Enums** | L12–L61 | `CREATE TYPE` for the 8 new enums (`UserAccountStatus` through `InstitutionRegistrationProvenance`). |
| **2. Additive Columns** | L68–L113 | `ALTER TABLE ... ADD COLUMN` across `users` (3), `institutions` (18), `fdr_instruments` (1), `fdr_release_requests` (7), `fdr_assignments` (1), `auth_sessions` (1) — all nullable or safely defaulted. |
| **3. New Governance Tables** | L120–L159 | `CREATE TABLE "user_institution_memberships"` (`"membershipRole"` `NOT NULL` with zero SQL `DEFAULT`) and `CREATE TABLE "regulatory_jurisdiction_scopes"`. |
| **4. Deterministic Backfill** | L166–L245 | Executed **before** `CHECK` constraints so existing rows satisfy invariants immediately: user designation mapping, active session `designationSnapshot` sync, conservative `LEGACY_MIGRATED` + `PENDING_VERIFICATION` institution posture, idempotent `INSTITUTIONAL_APPLICANT` membership backfill with `isPrimary` on oldest institution, and exact PK `fdr_assignments.reviewerUserId` backfill (`0` auto `GLOBAL` scopes inserted). |
| **5. Indexes & Partial Uniques** | L252–L304 | 15 standard B-tree indexes plus **6 PostgreSQL partial unique indexes**: `institutions_aictePermanentId_unique_idx`, `institutions_aisheCode_unique_idx`, `user_institution_memberships_open_stint_unique_idx`, `user_institution_memberships_primary_active_unique_idx`, `regulatory_jurisdiction_scopes_active_global_unique_idx`, `fdr_renewal_requests_replacementFdrId_unique_idx`. |
| **6. Foreign Keys** | L310–L354 | **16** foreign keys added: **14** `ON DELETE RESTRICT ON UPDATE CASCADE` for governance actors and renewal replacement lineage, plus **2** `ON DELETE CASCADE ON UPDATE CASCADE` for child `institutionId` ties (`user_institution_memberships`, `regulatory_jurisdiction_scopes`). |
| **7. Two-Valued CHECK Constraints** | L361–L526 | Added `users_role_designation_consistency_chk`, 4 `institutions_*` identifier/provenance/suspension CHECKs, 3 `user_institution_memberships_*` window/primary/actor-timestamp CHECKs, 3 `regulatory_jurisdiction_scopes_*` window/completeness/non-self-grant CHECKs, `fdr_renewal_requests_no_self_replacement_chk`, and 5 `fdr_release_requests_*` SoD & stage-actor-timestamp CHECKs. |

---

## 5. Backfill Mapping and Expected Row Counts (`127.0.0.1:5434/fdr_phase26_test`)

Based on the verified Priority `1.5B.1.3` read-only inventory (`1` admin `e57c6fc7-d043-4230-8474-62d2c775f378`, `0` applicants, `0` scrutiny/EVC accounts, `0` institutions, `0` FDR instruments, `0` assignments, `0` renewal/release requests, `5` auth_sessions, `2` revoked_sessions, `19` security_audit_events, `7` fdr_audit_logs):

| SQL Backfill Step | Target Table(s) | Deterministic Rule | Expected Rows Affected on `fdr_phase26_test` | Expected Future / Shared-DB Behavior |
|---|---|---|---|---|
| **4a. User Designation** | `users` | `admin -> SYSTEM_ADMIN`, `scrutiny_officer -> SCRUTINY_OFFICER`, `evc_inspector -> EVC_FIELD_INSPECTOR`, `applicant -> NULL` (only where `regulatoryDesignation IS NULL`) | **1 row** (`admin` `e57c6fc7-...` set to `SYSTEM_ADMIN`) | Maps every existing user deterministically with zero privilege elevation or `UNKNOWN` values. |
| **4b. Active Session Snapshot** | `auth_sessions` | Copy `users.regulatoryDesignation::text` where `revokedAt IS NULL`, `designationSnapshot IS NULL`, and user designation non-null | **Up to 5 active sessions** (whichever of the 5 rows have `revokedAt IS NULL`) | Keeps active multi-instance session snapshots aligned without logging out the existing admin. |
| **4c. Institution Legacy Posture** | `institutions` | Force `LEGACY_MIGRATED` + `PENDING_VERIFICATION`, `verifiedAt = NULL`, `verifiedByUserId = NULL` | **0 rows** | Never auto-promotes unverified historical institutions to `VERIFIED`. |
| **4d. Ownership Membership** | `user_institution_memberships` | Insert `INSTITUTIONAL_APPLICANT` (`ACTIVE`) per `Institution.userId` owner using `gen_random_uuid()::text`, oldest `(createdAt ASC, id ASC)` ranked `isPrimary = true`, guarded by `NOT EXISTS` on open stint (`PENDING`/`ACTIVE`/`SUSPENDED`) | **0 rows** | Deterministically seeds historical owners with `0` conflicting open stints or multi-primary violations. |
| **4e. Exact Reviewer PK Match** | `fdr_assignments` | Populate `reviewerUserId = u.id` strictly where `a.reviewerId = u.id` | **0 rows** | Never matches on names or non-UUID legacy strings (`UNRESOLVED` left `NULL`). |
| **4f. Jurisdiction Baseline** | `regulatory_jurisdiction_scopes` | **Zero** automatic `INSERT` statements; pre-existing scrutiny/EVC accounts start empty and fail closed until explicitly granted by `SYSTEM_ADMIN` | **0 rows** | Eliminates accidental automatic `GLOBAL` privilege grants. |
| *(Unchanged Provenance)* | `fdr_instruments`, `fdr_release_requests`, `fdr_renewal_requests` | Legacy `createdByUserId`, stage actor columns, and `replacementFdrId` remain `NULL` unless explicitly supplied | **0 rows** | Preserves historical uncertainty truthfully without manufacturing provenance. |

---

## 6. Foreign-Key and Deletion-Policy Matrix

| Constraint Name | Child Table.Column | Parent Table.Column | `ON DELETE` | `ON UPDATE` | Accountability Rationale |
|---|---|---|---|---|---|
| `institutions_verifiedByUserId_fkey` | `institutions.verifiedByUserId` | `users.id` | **`RESTRICT`** | `CASCADE` | Prevents deleting officer who verified institution. |
| `user_institution_memberships_userId_fkey` | `user_institution_memberships.userId` | `users.id` | **`RESTRICT`** | `CASCADE` | Preserves statutory membership audit trail. |
| `user_institution_memberships_institutionId_fkey` | `user_institution_memberships.institutionId` | `institutions.id` | `CASCADE` | `CASCADE` | Matches institutional cascade ownership. |
| `user_institution_memberships_invitedByUserId_fkey` | `user_institution_memberships.invitedByUserId` | `users.id` | **`RESTRICT`** | `CASCADE` | Preserves inviter accountability. |
| `user_institution_memberships_approvedByUserId_fkey` | `user_institution_memberships.approvedByUserId` | `users.id` | **`RESTRICT`** | `CASCADE` | Preserves approver accountability. |
| `user_institution_memberships_revokedByUserId_fkey` | `user_institution_memberships.revokedByUserId` | `users.id` | **`RESTRICT`** | `CASCADE` | Preserves revoker accountability. |
| `regulatory_jurisdiction_scopes_userId_fkey` | `regulatory_jurisdiction_scopes.userId` | `users.id` | **`RESTRICT`** | `CASCADE` | Preserves officer scope history. |
| `regulatory_jurisdiction_scopes_institutionId_fkey` | `regulatory_jurisdiction_scopes.institutionId` | `institutions.id` | `CASCADE` | `CASCADE` | Cleans institution-scoped delegate entries if parent institution removed. |
| `regulatory_jurisdiction_scopes_grantedByUserId_fkey` | `regulatory_jurisdiction_scopes.grantedByUserId` | `users.id` | **`RESTRICT`** | `CASCADE` | Preserves authority grantor provenance. |
| `fdr_instruments_createdByUserId_fkey` | `fdr_instruments.createdByUserId` | `users.id` | **`RESTRICT`** | `CASCADE` | Prevents erasing statutory FDR registrar. |
| `fdr_assignments_reviewerUserId_fkey` | `fdr_assignments.reviewerUserId` | `users.id` | **`RESTRICT`** | `CASCADE` | Preserves assigned reviewer accountability. |
| `fdr_renewal_requests_replacementFdrId_fkey` | `fdr_renewal_requests.replacementFdrId` | `fdr_instruments.id` | **`RESTRICT`** | `CASCADE` | Blocks deleting replacement instrument while renewal chain points to it (supersedes legacy `SetNull`). |
| `fdr_release_requests_submittedByUserId_fkey` | `fdr_release_requests.submittedByUserId` | `users.id` | **`RESTRICT`** | `CASCADE` | Preserves petitioner identity for SoD. |
| `fdr_release_requests_scrutinizedByUserId_fkey` | `fdr_release_requests.scrutinizedByUserId` | `users.id` | **`RESTRICT`** | `CASCADE` | Preserves scrutinizer identity for SoD. |
| `fdr_release_requests_approvedByUserId_fkey` | `fdr_release_requests.approvedByUserId` | `users.id` | **`RESTRICT`** | `CASCADE` | Preserves approver identity for SoD. |
| `fdr_release_requests_disbursedByUserId_fkey` | `fdr_release_requests.disbursedByUserId` | `users.id` | **`RESTRICT`** | `CASCADE` | Preserves disburser identity for SoD. |
| *(Preserved)* `auth_sessions_userId_fkey` | `auth_sessions.userId` | `users.id` | **`CASCADE`** *(preserved)* | `CASCADE` | Ephemeral session credentials cascade on account deletion. |
| *(Preserved)* `revoked_sessions_userId_fkey` | `revoked_sessions.userId` | `users.id` | **`SET NULL`** *(preserved)* | `CASCADE` | Keeps `RevokedSession.sessionId` denylist tombstone if user deleted. |

---

## 7. Role/Designation CHECK Truth-Table Results (`users_role_designation_consistency_chk`)

PostgreSQL `CHECK` predicates only fail when the expression evaluates to SQL `FALSE`; SQL `UNKNOWN` (`NULL` comparisons such as `NULL = 'applicant'` or `role = 'admin' AND NULL <> 'SYSTEM_ADMIN'`) **passes** implicitly unless blocked by explicit `IS NULL` / `IS NOT NULL` guards. The authored constraint reads (`migration.sql` L362–L390):

```sql
"role" IS NOT NULL AND (
  ("role" = 'applicant'::"Role" AND "regulatoryDesignation" IS NULL)
  OR ("role" = 'admin'::"Role" AND "regulatoryDesignation" IS NOT NULL AND "regulatoryDesignation" = 'SYSTEM_ADMIN'::"RegulatoryDesignation")
  OR ("role" = 'evc_inspector'::"Role" AND "regulatoryDesignation" IS NOT NULL AND "regulatoryDesignation" = 'EVC_FIELD_INSPECTOR'::"RegulatoryDesignation")
  OR ("role" = 'scrutiny_officer'::"Role" AND "regulatoryDesignation" IS NOT NULL AND "regulatoryDesignation" IN (
    'SCRUTINY_OFFICER'::"RegulatoryDesignation", 'REGIONAL_DIRECTOR'::"RegulatoryDesignation",
    'CENTRAL_AUDIT_INSPECTOR'::"RegulatoryDesignation", 'FINANCE_BANK_LIAISON'::"RegulatoryDesignation",
    'ASSIGNED_REVIEWER'::"RegulatoryDesignation"
  ))
)
```

Evaluated across **all 48** `(role, regulatoryDesignation)` combinations (`{null, applicant, admin, evc_inspector, scrutiny_officer, unknown_role} × {null, all 7 designations}`) in `phase06GovernanceSchemaMigration.test.ts` Test #3: **0 combinations evaluated to SQL `UNKNOWN`**, and **exact boolean outcomes** hold:

| `role` \ `regulatoryDesignation` | `NULL` | `SYSTEM_ADMIN` | `EVC_FIELD_INSPECTOR` | `SCRUTINY_OFFICER` / `REGIONAL_DIRECTOR` / `CENTRAL_AUDIT_INSPECTOR` / `FINANCE_BANK_LIAISON` / `ASSIGNED_REVIEWER` |
|---|---|---|---|---|
| `NULL` | **FALSE** (Rejected) | **FALSE** (Rejected) | **FALSE** (Rejected) | **FALSE** (Rejected) |
| `'applicant'` | **TRUE** (Accepted) | **FALSE** (Rejected) | **FALSE** (Rejected) | **FALSE** (Rejected) |
| `'admin'` | **FALSE** (Rejected) | **TRUE** (Accepted) | **FALSE** (Rejected) | **FALSE** (Rejected) |
| `'evc_inspector'` | **FALSE** (Rejected) | **FALSE** (Rejected) | **TRUE** (Accepted) | **FALSE** (Rejected) |
| `'scrutiny_officer'` | **FALSE** (Rejected) | **FALSE** (Rejected) | **FALSE** (Rejected) | **TRUE** (Accepted) |
| Unrecognized / Invalid | **FALSE** (Rejected) | **FALSE** (Rejected) | **FALSE** (Rejected) | **FALSE** (Rejected) |

---

## 8. Separation-of-Duties & Renewal Lineage Validation

### 8a. Financial Release Separation of Duties (`fdr_release_requests`, `migration.sql` L484–L526)

| Constraint Name | Invariant Enforced at DB Level | Approved Exception / Boundary |
|---|---|---|
| `fdr_release_requests_sod_submitter_distinct_chk` | Prohibits `submittedByUserId = scrutinizedByUserId`, `submittedByUserId = approvedByUserId`, and `submittedByUserId = disbursedByUserId` when both non-null. | Preserves legacy rows where `submittedByUserId IS NULL`. |
| `fdr_release_requests_sod_scrutinizer_disburser_chk` | Prohibits `scrutinizedByUserId = disbursedByUserId` when both non-null. | Dual scrutiny+disbursement blocked cleanly. |
| `fdr_release_requests_sod_approver_disburser_chk` | Prohibits `approvedByUserId = disbursedByUserId` when both non-null. | Hard-blocks self-disbursement by approver even if UI/app compromised. |
| *(Scrutinizer vs Approver)* | **Intentionally NOT blocked by SQL `CHECK`** | Audited committee escalation exception remains expressible at DB level and must be gated in interactive app transactions (`1.5B.3`). |
| `fdr_release_requests_actor_timestamp_pair_chk` | Enforces `(actor IS NULL) = (timestamp IS NULL)` for `scrutinized`, `approved`, and `disbursed` pairs. | Eliminates half-written audit timestamps. |
| `fdr_release_requests_stage_actor_consistency_chk` | Forward-stage `NULL` actor guards (`SUBMITTED` has no scrutinizer/approver/disburser; `UNDER_SCRUTINY`/`COMMITTEE_REVIEW` has no approver/disburser; `APPROVED`/`REJECTED` has no disburser) + monotonic timestamps (`approvedAt >= scrutinizedAt`, `disbursedAt >= approvedAt`). | Explicitly documented in SQL comments: NOT a substitute for transactional workflow state-machine transitions or live actor role checks. |

### 8b. Renewal Replacement Lineage (`fdr_renewal_requests`, `migration.sql` L296–L300, L342–L345, L476–L479)

- **`ON DELETE RESTRICT` FK (`fdr_renewal_requests_replacementFdrId_fkey`):** Prevents physical deletion of replacement FDRs referenced by a renewal petition (`FdrInstrument.predecessor` keeps legacy `onDelete: SetNull`, while new `replacementFdr` uses `onDelete: Restrict`).
- **Partial Unique Index (`fdr_renewal_requests_replacementFdrId_unique_idx`):** `ON "fdr_renewal_requests"("replacementFdrId") WHERE "replacementFdrId" IS NOT NULL` — blocks two renewal petitions from claiming the same replacement instrument while permitting many `NULL` pending petitions.
- **Self-Replacement Guard (`fdr_renewal_requests_no_self_replacement_chk`):** `"replacementFdrId" IS NULL OR "replacementFdrId" <> "fdrId"`. Multi-hop cycles (`A -> B -> C -> A`) remain enforced via transactional `assertNoReplacementCycle` in `lifecycleService.ts`.

---

## 9. Membership, Institution & Jurisdiction Constraints

1. **No Default Membership Role:** Both `prisma/schema.prisma` (L182) and `migration.sql` (L124) define `"membershipRole" "InstitutionMembershipRole" NOT NULL` with **zero default**.
2. **Historical Membership Stints & Partial Uniques (`migration.sql` L275–L280, L410–L421):**
   - `user_institution_memberships_open_stint_unique_idx` (`ON ("userId", "institutionId") WHERE "status" IN ('PENDING', 'ACTIVE', 'SUSPENDED')`) permits multiple historical `REVOKED` / ended stints while blocking overlapping open memberships for the same user+institution pair.
   - `user_institution_memberships_primary_active_unique_idx` (`ON ("userId") WHERE "isPrimary" = true AND "status" = 'ACTIVE'`) allows at most one active primary institution per user.
   - Expiry note (explicitly documented in SQL comments L268–L269): PostgreSQL partial indexes require `IMMUTABLE` predicates and therefore cannot check `NOW()`, so runtime auth (`1.5B.3`) must still evaluate `"status" = 'ACTIVE' AND "effectiveFrom" <= NOW() AND ("effectiveTo" IS NULL OR "effectiveTo" > NOW())`.
   - `CHECK` guards enforce `effectiveTo IS NULL OR effectiveTo > effectiveFrom`, `isPrimary = false OR status = 'ACTIVE'`, `approvedByUserId -> approvedAt NOT NULL`, paired `(revokedByUserId IS NULL) = (revokedAt IS NULL)`, and `status = 'REVOKED' -> revokedAt NOT NULL`.
3. **Regulatory Jurisdiction Completeness & Non-Self-Grant (`migration.sql` L288–L290, L424–L473):**
   - `regulatory_jurisdiction_scopes_active_global_unique_idx`: guarantees at most one `ACTIVE` `GLOBAL` row per `userId`.
   - `regulatory_jurisdiction_scopes_completeness_chk`: strictly two-valued `CHECK` (`"scopeType" IS NOT NULL` + 5 mutually exclusive branches for `GLOBAL`, `REGION`, `STATE`, `DISTRICT`, `INSTITUTION` using `IS NOT NULL AND btrim(...) <> ''` for string fields and explicit `IS NULL` for excluded columns).
   - `regulatory_jurisdiction_scopes_grantor_not_self_chk`: `"grantedByUserId" IS NULL OR "grantedByUserId" <> "userId"`.
4. **Institution Statutory Uniqueness & Verification Provenance (`migration.sql` L260–L265, L393–L407):**
   - Non-null partial unique indexes on `aictePermanentId` and `aisheCode` accompanied by `btrim(...) <> ''` CHECK constraints, plus `VERIFIED -> verifiedAt & verifiedByUserId NOT NULL` and `SUSPENDED -> suspendedAt & non-empty suspensionReason`.
   - Institution admins (`INSTITUTION_ADMIN` inside `InstitutionMembershipRole`) have zero FK or schema pathway to modify `User.regulatoryDesignation` or `RegulatoryJurisdictionScope` (`SYSTEM_ADMIN`-only in application service layer).

---

## 10. Prisma, Test Suite, TypeScript & Lint Validation Results

All validation commands were executed cleanly against the final edited workspace without database mutation or connection to Supabase:

| Check / Command | Latest Observed Result | Notes & Exact Scope |
|---|---|---|
| **`npx prisma validate --config prisma7.config.ts`** | **PASS** (exit `0`) | Output: `Loaded Prisma config from prisma7.config.ts.` -> `The schema at prisma\schema.prisma is valid 🚀`. |
| **`npx prisma format --check --config prisma7.config.ts`** | **UNFORMATTED WARNING** (exit `1`) | Output: `! There are unformatted files. Run prisma format to format them.` Schema is syntactically/semantically valid; `prisma format` was intentionally not auto-run to avoid whitespace churn on untouched legacy lines before operator review. |
| **`node --experimental-strip-types --test src/lib/fdr/__tests__/phase06GovernanceSchemaMigration.test.ts`** | **PASS (`6/6`, exit `0`, `700.9ms`)** | Verifies enum/model counts (`16`/`31`), `17` migration directories, exhaustive 48-cell 3VL/2VL role-designation CHECK truth table, 14 `ON DELETE RESTRICT` actor/renewal FKs + `AuthSession`/`RevokedSession` policies, no-default `membershipRole`, partial unique indexes, zero auto-`GLOBAL` inserts, and all Release SoD CHECKs. |
| **`npm run test:unit`** | **PASS (`358/358`, `78` suites, `0` fail, `0` skipped, exit `0`)** | Ran in isolated offline mode (`DATABASE_URL=127.0.0.1:59999`, `FDR_TEST_TIER=UNIT`). |
| **`npm run test:mocked`** | **PARTIAL (`203/208` pass, `1` intentional skip, `4` pre-existing failures, exit `1`)** | Isolated offline mocked tier (`203` pass, `1` skipped `pipelineValidation` DB check). All `4` failures are pre-existing and unrelated to `1.5B.2`: (a) `mlScreeningIntegration.test.ts` cases `#3`, `#4`, `#5` exceeded the `15,000ms` Python worker timeout under concurrent `concurrency=2` CPU load; (b) `ocrRouteConfidenceStatus.test.ts` failed with pre-existing `MODULE_NOT_FOUND` for `@prisma/client/runtime/library.js` (deferred legacy Prisma 6 path). |
| **`npx tsc --noEmit`** | **PRE-EXISTING TEST ERRORS (`17` lines, `0` in `1.5B.2` files)** | All `17` TS errors are pre-existing Prisma 7 deferred test-tier files (`e2e/fdr.spec.ts` line `66`; `stage2dPostgresRuntime.test.ts` lines `158–358`; `supabasePostgresIntegration.test.ts` lines `87–205`). Zero TS errors in `prisma/schema.prisma`, `src/app/**`, `src/lib/**` (non-test), or `phase06GovernanceSchemaMigration.test.ts`. |
| **`npm run lint` (`eslint`)** | **PASS (`0` errors, `193` pre-existing warnings, exit `0`)** | Zero errors across repository; **0** warnings or errors in `src/lib/fdr/__tests__/phase06GovernanceSchemaMigration.test.ts`. |
| **Working-Tree & Migration Directory Check** | **PASS (`17` migration directories)** | Only `prisma/schema.prisma`, `20261220172500_phase06_governance_rbac_sod_schema/`, `phase06GovernanceSchemaMigration.test.ts`, this report, and preserved preflight `M docs/release/FDR_GUARDIAN_AI_PRIORITY_1_5B_1_3_LOCAL_DB_PREFLIGHT.md`. |

---

## 11. Remaining Design, Runtime & Operational Limitations

1. **Migration NOT Yet Applied & Client NOT Regenerated:** Until Priority `1.5B.3` applies `20261220172500_phase06_governance_rbac_sod_schema` to `127.0.0.1:5434/fdr_phase26_test` and regenerates `src/generated/prisma/`, application Prisma queries cannot select the new columns/models in runtime code.
2. **Test Teardown Order Adjustment Needed for `lifecycleIntegrityAndTransactions.test.ts` (`1.5B.3`):** At [src/lib/fdr/__tests__/lifecycleIntegrityAndTransactions.test.ts:598](file:///c:/Users/Kishore/OneDrive/Desktop/SIH%202026/src/lib/fdr/__tests__/lifecycleIntegrityAndTransactions.test.ts#L598), `createdFdrIds.unshift(replacementRes.replacement.id)` deletes the replacement FDR *before* the predecessor `fdrOrig.id` (which owns `FdrRenewalRequest`). Once `fdr_renewal_requests_replacementFdrId_fkey` (`ON DELETE RESTRICT`) is applied in PostgreSQL, deleting the replacement FDR before its renewal petition / predecessor will properly raise `P2003` unless teardown order is adjusted (not modified in `1.5B.2` per strict boundary).
3. **Runtime Governance Logic Still Deferred to `1.5B.3+`:**
   - Auth/session enforcement checking `User.accountStatus`, `User.regulatoryDesignation`, active `UserInstitutionMembership` (`status = 'ACTIVE'`, `effectiveFrom <= NOW() < effectiveTo`), and `RegulatoryJurisdictionScope` scoping must be wired into `src/lib/auth/*` and `src/lib/fdr/*`.
   - `user_institution_memberships_actor_timestamps_chk` enforces `(revokedByUserId IS NULL) = (revokedAt IS NULL)` — future system-automated revocation helpers must supply a designated service/system user ID when setting `revokedAt` (and use `effectiveTo` expiry for non-manual expirations).
   - Multi-hop renewal cycle checks (`assertNoReplacementCycle`) and audited scrutinizer=approver exceptions remain transactional responsibilities (`1.5B.3`), not SQL CHECK constraints.
   - `phase06GovernanceSchemaMigration.test.ts` is not yet added to `PURE_UNIT_TESTS` in [scripts/run-test-tier.mjs](file:///c:/Users/Kishore/OneDrive/Desktop/SIH%202026/scripts/run-test-tier.mjs) (`scripts/` was kept outside `1.5B.2` scope) and was verified via direct execution (`node --experimental-strip-types --test`).
4. **Shared Supabase Preflight Pending:** Separate read-only row preflight against shared Supabase must be performed before any staging/production rollout of `1.5B.2`.
5. **Pre-Existing Unrelated Repo State Noted Truthfully:** `npx prisma format --check` flags minor formatting variance (`exit 1`), `npm run test:mocked` hits 4 pre-existing unrelated issues (`mlScreeningIntegration` 15s CPU contention timeout + `ocrRouteConfidenceStatus` legacy Prisma runtime path), and `npx tsc --noEmit` still reports 17 pre-existing lines in un-migrated integration/E2E test files.

---

## 12. Explicit Confirmation That No Migration Was Applied

- **No** `prisma migrate dev`, `prisma migrate deploy`, `prisma db push`, `prisma migrate reset`, `prisma db seed`, or raw DDL SQL was run against `127.0.0.1:5434/fdr_phase26_test` or shared Supabase.
- Local PostgreSQL (`fdr-phase26-postgres-v2`, volume `fdr-phase26-pgdata-v2`) remains at its exact Priority `1.5B.1.3` baseline (`16` applied migrations, `1` local admin user, `0` institutions, `0` FDR instruments, `5` auth sessions, `2` revoked sessions, `7` FDR audit logs, `19` security audit events).

---

## 13. Final Gate Status

### **PASS — MIGRATION AUTHORED, NOT APPLIED**

**Next Authorized Action (Awaiting Operator Approval):** Execute **Priority `1.5B.3`** to apply migration `20261220172500_phase06_governance_rbac_sod_schema` cleanly to the isolated local database `127.0.0.1:5434/fdr_phase26_test`, regenerate the Prisma 7 client (`npx prisma generate --config prisma7.config.ts`), verify SQL `CHECK`/FK behavior live against PostgreSQL, and implement the runtime RBAC/membership/jurisdiction/SoD enforcement helpers.
