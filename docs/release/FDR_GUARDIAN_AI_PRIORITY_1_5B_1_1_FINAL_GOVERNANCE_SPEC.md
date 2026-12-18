# FDR Guardian AI — Priority 1.5B.1.1
## Final Governance Specification & Migration Readiness Review

**Project:** FDR Guardian AI (`SIH 2026` — Problem Statement `SIH26265`)  
**Workspace:** `C:\Users\Kishore\OneDrive\Desktop\SIH 2026`  
**Git Branch / HEAD:** `feature/fdr-ocr-ml` @ `fc72a55` (Priority `1.5B.1` specification committed; working tree holds only this `1.5B.1.1` deliverable)  
**Prisma Version:** `7.10.1` (`@prisma/adapter-pg` + `pg`)  
**Isolated PostgreSQL Target:** `127.0.0.1:5434/fdr_phase26_test?schema=public`  
**Phase Mode:** Strictly Read-Only Governance Correction & Pre-Migration Gate (Zero source, schema, SQL migration, `.env`, Docker, or DB edits)  
**Date:** December 18, 2026

---

## Executive Correction Summary (Delta from Priority 1.5B.1)

This specification refines and supersedes the open architectural decisions from [FDR_GUARDIAN_AI_PRIORITY_1_5B_1_GOVERNANCE_DESIGN.md](file:///c:/Users/Kishore/OneDrive/Desktop/SIH%202026/docs/release/FDR_GUARDIAN_AI_PRIORITY_1_5B_1_GOVERNANCE_DESIGN.md) prior to authoring Priority `1.5B.2` migrations. The five-layer identity model (**Authentication Identity -> Global Role -> Regulatory Designation -> Institution Membership -> FDR Reviewer Assignment**) is confirmed, and **eight targeted architectural corrections** are mandated below:

1. **Persistent SoD Provenance Fields (`Phase B`):** Added explicit creator/actor user FK columns directly on `FdrInstrument` (`createdByUserId`) and `FdrReleaseRequest` (`submittedByUserId`, `scrutinizedByUserId`, `approvedByUserId`, `disbursedByUserId` + timestamps) backed by both transactional guards and a PostgreSQL `CHECK ("approvedByUserId" IS NULL OR "disbursedByUserId" IS NULL OR "approvedByUserId" <> "disbursedByUserId")` constraint.
2. **Airtight `Role <-> RegulatoryDesignation` `CHECK` Constraint (`Phase C`):** One active regulatory designation per account (`users_role_designation_consistency_chk`): `applicant` MUST have `NULL`; `admin` MUST have `SYSTEM_ADMIN`; `evc_inspector` MUST have `EVC_FIELD_INSPECTOR`; `scrutiny_officer` MUST have one of the 5 operational scrutiny designations (`SCRUTINY_OFFICER`, `REGIONAL_DIRECTOR`, `CENTRAL_AUDIT_INSPECTOR`, `FINANCE_BANK_LIAISON`, `ASSIGNED_REVIEWER`).
3. **Eliminated Membership Privilege Default & Unboxed Historical Periods (`Phase D`):** Removed `@default(INSTITUTION_NODAL_OFFICER)` on `UserInstitutionMembership.membershipRole` (explicit role assignment required) and replaced `@@unique([userId, institutionId])` with partial unique index `"WHERE status IN ('PENDING','ACTIVE','SUSPENDED')"` so historical `REVOKED` periods remain preserved on rejoining without losing prior audit provenance.
4. **Persisted Regulatory Jurisdiction (`Phase E`):** Added `RegulatoryJurisdictionScope` (`GLOBAL | REGION | STATE | DISTRICT | INSTITUTION`) so `REGIONAL_DIRECTOR`, `EVC_FIELD_INSPECTOR`, and scoped `SCRUTINY_OFFICER` visibility comes strictly from persisted DB records (empty set = fail-closed `[]`, never implicit global access) and highlighted `syncCache.ts` scope-key isolation.
5. **Closed DB-Outage Cookie Fallback (`Phase F`):** Corrected [session.ts](file:///c:/Users/Kishore/OneDrive/Desktop/SIH%202026/src/lib/auth/session.ts#L225-L227) fallback behavior—authentication/authorization decisions MUST fail closed with HTTP `503 SERVICE_UNAVAILABLE` (`DATABASE_UNAVAILABLE`) when PostgreSQL cannot revalidate `accountStatus`, `regulatoryDesignation`, active memberships, jurisdiction, or `FdrAssignment`.
6. **Conservative Legacy Institution Backfill (`Phase G`):** Reversed `1.5B.1`'s auto-`VERIFIED` rule for legacy rows—legacy institutions with `registrationProvenance = 'LEGACY_MIGRATED'` default conservatively to `PENDING_VERIFICATION` until verified through an authorized governance action (or audited verified application).
7. **Deletion-Restricting Renewal Lineage (`Phase G`):** Changed `FdrRenewalRequest.replacementFdrId` FK from `onDelete: SetNull` (`1.5B.1`) to **`onDelete: Restrict`**, preventing silent erasure of successor financial lineage pointers.
8. **Scoped Readiness Triage (`Phase I`):** Strictly partitioned changes into **`REQUIRED FOR 1.5B.2`**, **`REQUIRED FOR LATER APPLICATION IMPLEMENTATION`**, and **`OPTIONAL FUTURE ENHANCEMENT`** so migration `1.5B.2` stays minimal, additive, and backward-compatible.

---

## 1. Baseline & Code-Level Security Findings Verified

Direct read-only code inspection confirms the exact runtime behaviors requiring correction:
- **Offline Cookie Acceptance (`src/lib/auth/session.ts`):** Lines `225-227` (`if (!isDatabaseExpectedOnline()) return parsed;`) and `319-322` (`catch { return parsed; }`) return the signed cookie snapshot without DB revalidation of user role, `sessionVersion`, `tokenValidAfter`, or institutional suspension when PostgreSQL is offline or throws.
- **Sync Cache Key Collision Risk (`src/lib/fdr/syncCache.ts`, `src/app/api/fdr/sync/route.ts:99-102`):** `GET /api/fdr/sync` computes cache keys solely from `effectiveScope` (`institutionId` or `"__ALL__"`). Introducing regional/jurisdictional scoping without keying the cache by user jurisdiction (`effectiveJurisdictionKey`) would leak one director's global/regional payload to another regulator.
- **Unprotected Reviewer Flow (`src/lib/fdr/documentAuthorization.ts:123-166`):** `authorizeFdrDocumentAccess()` calls `authorizeInstitutionAccess()` before checking `FdrAssignment`, blocking external assigned reviewers (`isRegulatoryOfficer === false` and non-owner) with HTTP `403`.
- **Dual Error Classification Exists (`src/lib/auth/authHttpErrors.ts:11-39`, `src/lib/fdr/errors.ts:5-13`):** Both `buildAuthServiceErrorResponse` and `DatabaseUnavailableError` already standardize `503` responses, making fail-closed session verification clean to integrate without inventing a new HTTP error scheme.
- **Cascade Delete Exposure on Legacy FKs (`prisma/schema.prisma`):** Financial child models (`FdrDocument`, `FdrVerificationEvent`, `FdrBankVerificationRequest`, `FdrRenewalRequest`, `FdrReleaseRequest`, `FdrAssignment`) currently carry `onDelete: Cascade` to `FdrInstrument`/`Institution`. While altering all legacy FKs in `1.5B.2` is unnecessary risk, `replacementFdrId` MUST immediately use `onDelete: Restrict`, and application services must forbid physical deletion of financial records in favor of archival terminal states (`REPLACED_SUPERSEDED`, `RELEASED`, `FORFEITED_ENCASHED`, `DEREGISTERED`).

---

## 2. Canonical Role Taxonomy, Designation Model & Database Constraints

### 2.1 Five-Layer Separation & Single-Designation Invariant

- **Invariant:** A `User` holds **at most one active `regulatoryDesignation`** stored cleanly on `users.regulatoryDesignation` alongside `users.role` and `users.accountStatus`. Multiple concurrent regulatory designations per single user account are **rejected** so statutory roles (e.g., `REGIONAL_DIRECTOR` approver vs. `FINANCE_BANK_LIAISON` disburser vs. `CENTRAL_AUDIT_INSPECTOR`) remain distinct accountable principals.
- **Database Constraint (`users`):** Enforce role-to-designation consistency directly in PostgreSQL so neither bugs nor direct SQL inserts can create an `applicant` with regulatory authority or an un-designated `scrutiny_officer`:

```sql
CONSTRAINT "users_role_designation_consistency_chk" CHECK (
  ("role" = 'applicant' AND "regulatoryDesignation" IS NULL)
  OR ("role" = 'admin' AND "regulatoryDesignation" = 'SYSTEM_ADMIN')
  OR ("role" = 'evc_inspector' AND "regulatoryDesignation" = 'EVC_FIELD_INSPECTOR')
  OR ("role" = 'scrutiny_officer' AND "regulatoryDesignation" IN (
    'SCRUTINY_OFFICER',
    'REGIONAL_DIRECTOR',
    'CENTRAL_AUDIT_INSPECTOR',
    'FINANCE_BANK_LIAISON',
    'ASSIGNED_REVIEWER'
  ))
)
```

*(Note: Preserves existing `enum Role { applicant scrutiny_officer evc_inspector admin }` unchanged. Fail-closed runtime assertion: if a user has `accountStatus !== 'ACTIVE'` OR fails the role/designation mapping predicate, `verifySessionTokenDurable` rejects authentication cleanly with zero privileges granted.)*

### 2.2 Canonical 11-Role Specification & Jurisdiction Scope Class

| Canonical Persona | `User.role` | Layer C / Layer D Binding | Jurisdiction Scope Class | Core Operational Capabilities |
|---|---|---|---|---|
| **System Administrator** | `admin` | `regulatoryDesignation = SYSTEM_ADMIN` | `SYSTEM_GLOBAL` (Ops/User Admin only) | Manage users, roles, designations, institutions, security logs; backfill w/ audit; **prohibited** from `APPROVED` / `DISBURSED` release transitions by default SoD. |
| **Applicant** | `applicant` | `UserInstitutionMembership`: `INSTITUTIONAL_APPLICANT` | `INSTITUTION_BOUND` | Submit institutional onboarding & affiliation `Application`, manage draft/own institution profile. |
| **Institutional Nodal Officer** | `applicant` | `UserInstitutionMembership`: `INSTITUTION_NODAL_OFFICER` | `INSTITUTION_BOUND` | Register FDRs for verified institution, upload scans/evidence, file renewal & release petitions, export own reports. |
| **Institution Principal** | `applicant` | `UserInstitutionMembership`: `INSTITUTION_PRINCIPAL` | `INSTITUTION_BOUND` | Oversight read of own institution compliance/FDR dossier, renewal & release confirmation/initiation. |
| **Institution Finance Officer** | `applicant` | `UserInstitutionMembership`: `INSTITUTION_FINANCE_OFFICER` | `INSTITUTION_BOUND` | Manage own institution FDR metadata, bank advice uploads, maturity/renewal financial schedules. |
| *(Delegated Institution Admin)* | `applicant` | `UserInstitutionMembership`: `INSTITUTION_ADMIN` | `INSTITUTION_BOUND` | Invite/suspend intra-institution members cleanly inside own institution (`INSTITUTIONAL_*` roles only; **zero** regulatory privilege). |
| **Regulatory Scrutiny Officer** | `scrutiny_officer` | `regulatoryDesignation = SCRUTINY_OFFICER` | `JURISDICTION_SCOPED` (`STATE` / `REGION` / `GLOBAL` via DB) | `forensic_write`, resolve findings, confirm lien flag, initiate `verify-bank`, assign reviewers, promote `VERIFIED` (policy gate), move petitions to `COMMITTEE_REVIEW`. |
| **AICTE Regional Director** | `scrutiny_officer` | `regulatoryDesignation = REGIONAL_DIRECTOR` | `JURISDICTION_SCOPED` (`REGION` / `STATE` / explicit `GLOBAL` via DB) | Verify/suspend institutions in jurisdiction, approve/reject `VERIFIED` FDRs, approve release petitions (`APPROVED`), authorize terminal `RELEASED`/`FORFEITED_ENCASHED`. |
| **Central Audit Inspector** | `scrutiny_officer` | `regulatoryDesignation = CENTRAL_AUDIT_INSPECTOR` | `JURISDICTION_SCOPED` (typically `GLOBAL` via DB) | Inspect all/scoped FDRs, audit chains & `SecurityAuditEvent`s; revoke `VERIFIED -> DEFICIENT/REJECTED`; co-sign committee approvals / audit holds (no `DISBURSED`). |
| **Finance & Bank Liaison Desk** | `scrutiny_officer` | `regulatoryDesignation = FINANCE_BANK_LIAISON` | `JURISDICTION_SCOPED` (default `GLOBAL` treasury queue via DB) | Bank/SFMS gateway inquiries, bank lien/correspondence review, execute release disbursement (`APPROVED -> DISBURSED`), complete financial rollover records (cannot execute `APPROVED`). |
| **Assigned Reviewer** | `scrutiny_officer` | `regulatoryDesignation = ASSIGNED_REVIEWER` | `FDR_ASSIGNED` ONLY (`FdrAssignment.status = 'ACTIVE'`) | View & `forensic_write` strictly on assigned `fdrId`s; zero upload/delete, zero bank inquiry, zero release decision, zero unassigned FDR visibility. |
| **EVC Inspector** | `evc_inspector` | `regulatoryDesignation = EVC_FIELD_INSPECTOR` | `JURISDICTION_SCOPED` (`STATE` / `REGION` / `INSTITUTION` via DB) | Perform `/admin/dashboard` affiliation compliance scrutiny & read-only institution/FDR inspection within jurisdiction; zero forensic financial writes or release decisions. |

---

## 3. Persistent Separation-of-Duties (SoD) Provenance & Capability Matrix

Critical statutory non-overlap invariants MUST persist as normalized relational columns (`UUID` FKs to `users.id`) inside the **same database transaction** as every state mutation—never reconstructed solely from `FdrAuditLog.detailsJson`.

### 3.1 Persistent Provenance Fields (`FdrInstrument` & `FdrReleaseRequest`)

1. **`FdrInstrument` Creator Provenance:**
   - `createdByUserId String?` + relation `createdBy User? @relation("FdrInstrumentCreator", fields: [createdByUserId], references: [id], onDelete: SetNull)` + `@@index([createdByUserId])`.
   - Mandatory enforcement on all new primary (`POST /api/fdr`) and replacement (`executeFdrRenewalReplacement`) creations (`createdByUserId = actor.userId`).
   - Existing pre-`1.5B.2` instruments retain `createdByUserId = NULL` (`legacy_unattributed`); application code only skips creator self-check when `createdByUserId === null` (`LEGACY_MIGRATED` backfill must never fabricate a fake creator).

2. **`FdrReleaseRequest` Multi-Stage Actor Provenance:**
   - `submittedByUserId String?` (`submittedAt` mapped via existing `submissionDate`)
   - `scrutinizedByUserId String?` + `scrutinizedAt DateTime?`
   - `approvedByUserId String?` + `approvedAt DateTime?`
   - `disbursedByUserId String?` + `disbursedAt DateTime?`
   - Relations `submittedBy`, `scrutinizedBy`, `approvedBy`, `disbursedBy` -> `User` (`onDelete: SetNull`).

### 3.2 Atomic Separation-of-Duties Enforcement Diagram

```mermaid
flowchart TD
    Create["FDR Registered\n(FdrInstrument.createdByUserId = U1)"] -->|"SoD Rule 1: U_reviewer != U1 AND not member of Inst"| Assign["Reviewer Assigned\n(FdrAssignment.reviewerUserId = U2)"]
    Create -->|"SoD Rule 2: U_verifier != U1 (if non-null) AND !isAi"| Verify["Human Verification -> VERIFIED\n(FdrVerificationEvent.officerUserId = U3)"]
    Verify -->|"SoD Rule 3: Petition submitted"| RelSub["Release Petition SUBMITTED\n(submittedByUserId = U4)"]
    RelSub -->|"Scrutiny Officer advances"| RelScr["UNDER_SCRUTINY / COMMITTEE_REVIEW\n(scrutinizedByUserId = U3/U5)"]
    RelScr -->|"SoD Rule 4: REGIONAL_DIRECTOR / CENTRAL_AUDIT_INSPECTOR AND U6 != U4"| RelApp["Release APPROVED\n(approvedByUserId = U6, approvedAt)"]
    RelApp -->|"SoD Rule 5 (DB CHECK + Tx Lock): FINANCE_BANK_LIAISON AND U7 != U6"| RelDisb["Release DISBURSED -> Instrument RELEASED\n(disbursedByUserId = U7, disbursedAt)"]
```

- **PostgreSQL Engine-Level Dual-Control Constraint on `fdr_release_requests`:**
  ```sql
  CONSTRAINT "fdr_release_requests_sod_approver_disburser_chk" CHECK (
    "approvedByUserId" IS NULL OR "disbursedByUserId" IS NULL OR "approvedByUserId" <> "disbursedByUserId"
  )
  ```
- **Interactive Transaction Enforcement (`1.5B.3+`):** Conditional `updateMany` checks `version`, expected prior status, AND `"approvedByUserId" <> actor.userId` when transitioning `APPROVED -> DISBURSED`.

### 3.3 Consolidated Capability & SoD Matrix

| Capability | `applicant` (Own Active Inst) | `ASSIGNED_REVIEWER` | `EVC_FIELD_INSPECTOR` | `SCRUTINY_OFFICER` | `REGIONAL_DIRECTOR` | `CENTRAL_AUDIT_INSPECTOR` | `FINANCE_BANK_LIAISON` | `SYSTEM_ADMIN` (`admin`) |
|---|---|---|---|---|---|---|---|---|
| Register Primary FDR | **Yes** (`VERIFIED` Inst) | No | No | Backfill Only | No | No | No | Backfill Only (`createdBy = admin`) |
| Upload Private Doc | **Yes** | No (`403`) | No | **Yes** | Read Only | Read Only | No | Ops Exception Only |
| Download Doc / ELA | **Yes** | **Yes** (`ACTIVE` Assignment) | Scoped Read | **Yes** | **Yes** | **Yes** | **Yes** | Audit Read Only |
| OCR / Seal Overrides (`forensic_write`) | No (`403`) | **Yes** (`ACTIVE` Assignment) | No | **Yes** | No | **Yes** | No | **No** (SoD) |
| Resolve Findings | No (`403`) | No | No | **Yes** (`!= creator`) | **Yes** (`!= creator`) | **Yes** (`!= creator`) | Bank Findings Only | **No** (SoD) |
| Assign Reviewer | No (`403`) | No | No | **Yes** (Conflict-free) | **Yes** (Conflict-free) | No | No | **Yes** |
| Bank / SFMS Inquiry | No (`403`) | No | No | **Yes** | **Yes** | No | **Yes** | **No** (SoD) |
| Verify FDR (`VERIFIED`) | No (`403`) | No | No | **Yes** (`!= creator`) | **Yes** (`!= creator`) | Revoke Only | No | **No** (SoD) |
| Submit Release Petition | **Yes** (`submittedBy`) | No | No | No | No | No | No | **No** |
| Committee `APPROVED` | No (`403`) | No | No | No (`403`) | **Yes** (`!= submitter`) | **Yes** (Co-sign) | No (`403`) | **No** (Default SoD `403`) |
| Treasury `DISBURSED` -> `RELEASED` | No (`403`) | No | No | No (`403`) | **No (`403`, `!= approver`)** | **No (`403`)** | **Yes** (`!= approver`) | **No** (Default SoD `403`) |
| Verify / Suspend Institution | No (`403`) | No | Flag/Scrutinize | Flag/Recommend | **Yes** | Audit Hold | No | **Yes** (`!= self-onboarded`) |
| Manage Users / Jurisdictions | No (`403`) | No | No | No | Inst Members Only | Read Audit | No | **Yes** |

---

## 4. Institution Membership Lifecycle & Least Privilege

### 4.1 Explicit Least-Privilege Role Mandate
- **Fix Applied:** `UserInstitutionMembership.membershipRole` carries **no Prisma `@default(...)`** and **no SQL `DEFAULT`**. Every invitation or creation path (`POST /api/institutions`, `POST /api/institutions/[id]/memberships`, migration backfill) MUST explicitly specify an authorized `InstitutionMembershipRole`.
- **Privilege Escalation Prevention:** An `INSTITUTION_ADMIN` may invite/manage **only** `INSTITUTIONAL_APPLICANT` / `INSTITUTION_NODAL_OFFICER` / `INSTITUTION_PRINCIPAL` / `INSTITUTION_FINANCE_OFFICER` / `INSTITUTION_ADMIN` within institutions where they hold an active `INSTITUTION_ADMIN` membership—they can NEVER modify `User.role` or `User.regulatoryDesignation` (`403` + `PRIVILEGE_ESCALATION_DENIED`).

### 4.2 Historical Stints Model (Replacing `@@unique([userId, institutionId])`)

**Selected Approach:** Allow **multiple historical membership rows per `(userId, institutionId)`** governed by a partial unique index for open stints (`PENDING`, `ACTIVE`, `SUSPENDED`), rather than overwriting one mutable row in place.
- *Justification:* Financial auditability requires knowing which exact role, approver, and effective window applied to a user at a past filing date. Closing a prior stint (`status = 'REVOKED'`, `effectiveTo = now`, `revokedAt = now`, `revokedByUserId = actor`) preserves historical lineage intact when the same user later rejoins under a fresh invitation.
- **Database Indexes Enforced:**
  1. `CREATE UNIQUE INDEX "user_institution_memberships_open_stint_unique_idx" ON "user_institution_memberships"("userId", "institutionId") WHERE "status" IN ('PENDING', 'ACTIVE', 'SUSPENDED');`
  2. `CREATE UNIQUE INDEX "user_institution_memberships_primary_active_unique_idx" ON "user_institution_memberships"("userId") WHERE "isPrimary" = true AND "status" = 'ACTIVE';`
  3. `CHECK ("effectiveTo" IS NULL OR "effectiveTo" > "effectiveFrom")`

### 4.3 All 8 Membership Lifecycle Operations & Security Rules

```mermaid
stateDiagram-v2
    [*] --> PENDING: "1. Invite (explicit membershipRole, isPrimary=false, invitedByUserId)"
    PENDING --> ACTIVE: "3. Approval (Admin/Director/InstAdmin -> approvedByUserId, effectiveFrom)"
    PENDING --> REVOKED: "6. Reject / Withdraw (revokedByUserId, revokedAt)"
    ACTIVE --> SUSPENDED: "5. Suspend (Revokes sessions; overrides legacy userId fallback)"
    SUSPENDED --> ACTIVE: "7. Reactivate (Governance approval + audit + window check)"
    ACTIVE --> REVOKED: "6. Revoke (effectiveTo=now, isPrimary=false, Revokes sessions)"
    SUSPENDED --> REVOKED: "6. Terminate Suspension -> Revoke"
    REVOKED --> [*]: "8. Historical Row Immutable (Rejoin creates NEW PENDING row)"
```

1. **Invitation (`PENDING` Created):** Authorized inviter submits `{ userId/email, membershipRole, effectiveFrom?, effectiveTo? }`; fails with `409` if an open stint (`PENDING | ACTIVE | SUSPENDED`) already exists for `(userId, institutionId)`.
2. **Pending Membership (`PENDING`):** Grants **zero** runtime tenant access; excluded from `auth.institutionIds`.
3. **Approval (`PENDING -> ACTIVE`):** Authorized approver (`SYSTEM_ADMIN` / `REGIONAL_DIRECTOR` / verified `INSTITUTION_ADMIN`, excluding self-approval of invites where prohibited) sets `status = 'ACTIVE'`, `approvedByUserId`, `approvedAt`, and sets `isPrimary = true` only if the user has no existing primary active membership (clearing any requested promotion atomically inside tx).
4. **Activation (Window Check):** Runtime query strictly enforces `"status" = 'ACTIVE' AND "effectiveFrom" <= NOW() AND ("effectiveTo" IS NULL OR "effectiveTo" > NOW())`.
5. **Suspension (`ACTIVE -> SUSPENDED`):** Blocks institutional access immediately, overrides legacy `Institution.userId` fallback, and calls `revokeAllUserSessionsDurable()`. Preserved in `open_stint_unique_idx` so a suspended member cannot be re-invited around a suspension.
6. **Revocation (`-> REVOKED`):** Sets `status = 'REVOKED'`, `revokedByUserId`, `revokedAt = now`, `effectiveTo = now`, `isPrimary = false`, and immediately revokes all active user sessions.
7. **Reactivation (`SUSPENDED -> ACTIVE`):** Requires explicit regulatory/admin approval (`actor.userId !== userId`) + justification + chained `FdrAuditLog`.
8. **Rejoining After Revocation:** Because `'REVOKED'` is excluded from `open_stint_unique_idx`, re-onboarding creates a **brand-new** `PENDING` row referencing the new approver and dates while leaving the terminated row untouched.
- **Legacy `Institution.userId` Precedence Rule:** Runtime resolver grants legacy `Institution.userId` access **ONLY when zero rows exist** in `user_institution_memberships` for `(userId, institutionId)`. If ANY row (`PENDING`, `SUSPENDED`, or `REVOKED`) exists, membership state is authoritative and legacy ownership confers **zero** access.

---

## 5. Regulatory Jurisdiction Model (`RegulatoryJurisdictionScope`)

Do **not** parse region names from text strings. Every cross-tenant regulatory oversight query derives scope directly from `RegulatoryJurisdictionScope` (`regulatory_jurisdiction_scopes`):

### 5.1 Scope Classification & Fail-Closed Resolution

- **Model Fields:**
  - `id String @id @default(uuid())`
  - `userId String` -> `users.id` (`onDelete: Cascade`)
  - `scopeType RegulatoryScopeType` (`GLOBAL | REGION | STATE | DISTRICT | INSTITUTION`)
  - `regionCode String?`, `state String?`, `district String?`, `institutionId String? -> institutions.id` (`onDelete: Cascade`)
  - `status MembershipStatus @default(ACTIVE)` (`ACTIVE | SUSPENDED | REVOKED`)
  - `grantedByUserId String?` -> `users.id` (`onDelete: SetNull`)
  - `effectiveFrom DateTime @default(now())`, `effectiveTo DateTime?`
  - Constraints:
    - `CHECK ("effectiveTo" IS NULL OR "effectiveTo" > "effectiveFrom")`
    - Scope completeness `CHECK`:
      - `scopeType = 'GLOBAL'` -> `regionCode IS NULL AND state IS NULL AND district IS NULL AND institutionId IS NULL`
      - `scopeType = 'REGION'` -> `regionCode IS NOT NULL AND district IS NULL AND institutionId IS NULL`
      - `scopeType = 'STATE'` -> `state IS NOT NULL AND district IS NULL AND institutionId IS NULL`
      - `scopeType = 'DISTRICT'` -> `state IS NOT NULL AND district IS NOT NULL AND institutionId IS NULL`
      - `scopeType = 'INSTITUTION'` -> `institutionId IS NOT NULL`
- **Resolution by Designation (Server-Side Only):**
  - `SYSTEM_ADMIN` (`admin`): Global system/admin governance scope (separate from statutory/disbursement approval).
  - `FINANCE_BANK_LIAISON` / `CENTRAL_AUDIT_INSPECTOR` / `SCRUTINY_OFFICER`: Scope resolved directly from active within-window `RegulatoryJurisdictionScope` rows (may be appointed `GLOBAL` or `REGION`/`STATE`). **If zero active rows exist, effective institution visibility is `[]` (fail closed!).**
  - `REGIONAL_DIRECTOR` / `EVC_FIELD_INSPECTOR`: Filtered cleanly against `Institution` (`state`, `district`, `regionCode` or `id IN scopedInstitutionIds`). Zero active jurisdiction rows = **empty institution list `[]`** (`authorizeInstitutionAccess` -> `403` + `CROSS_TENANT_DENIED`), never accidental global access!
  - `ASSIGNED_REVIEWER`: Completely ignores `RegulatoryJurisdictionScope`—access resolves strictly via active `FdrAssignment`.
- **Sync Cache Isolation Correction:** `GET /api/fdr/sync` cache key (`syncCache.ts`) MUST hash `{ userRole, designation, jurisdictionFingerprint, requestedInstitutionId }` so regionally scoped directors/inspectors never receive global cached payloads.

---

## 6. Fail-Closed Session Security & Authority Revalidation

To eliminate offline cookie trust vulnerabilities in [session.ts](file:///c:/Users/Kishore/OneDrive/Desktop/SIH%202026/src/lib/auth/session.ts#L225-L227):

### 6.1 Target `verifySessionTokenDurable()` Contract

1. **Cryptographic & Local Revocation Precheck:** Verify HMAC signature (`timingSafeEqual`), expiry (`expiresAt`), skew, and L1 revocation set. Invalid -> `{ status: "UNAUTHENTICATED" }` (`401`).
2. **Mandatory PostgreSQL Authority Check (No Cookie Fallback):**
   - If `!isDatabaseExpectedOnline()` OR Prisma query throws connectivity error -> return `{ status: "DATABASE_UNAVAILABLE" }`.
   - Callers (`resolveAuthContextAsync`, `resolveServerActionAuth`, `/api/auth/me`, `/api/auth/refresh`, `/api/auth/change-password`) MUST map `"DATABASE_UNAVAILABLE"` cleanly to **HTTP `503 SERVICE_UNAVAILABLE`** (`{ error: "DATABASE_UNAVAILABLE", code: "DATABASE_UNAVAILABLE" }`)—NEVER returning `parsed` cookie permissions when the DB is offline!
3. **Full Authority Revalidation Inside Single Query:**
   - Reject (`401` `UNAUTHENTICATED`) if:
     - `RevokedSession` contains `sessionId`, OR
     - `AuthSession.revokedAt !== null` or `expiresAt <= now`, OR
     - `dbUser` missing or `dbUser.accountStatus !== 'ACTIVE'`, OR
     - `parsed.createdAt < dbUser.tokenValidAfter.getTime()`, OR
     - `parsed.sessionVersion !== dbUser.sessionVersion`, OR
     - `parsed.role !== dbUser.role`, OR
     - `parsed.regulatoryDesignation !== (dbUser.regulatoryDesignation ?? null)` OR `(dbSession?.designationSnapshot ?? null) !== (dbUser.regulatoryDesignation ?? null)`, OR
     - DB `(dbUser.role, dbUser.regulatoryDesignation)` fails the canonical consistency invariant!
4. **Live Scope Hydration:** Hydrate `activeMemberships` (`ACTIVE`, within `effectiveFrom..effectiveTo`, excluding `DEREGISTERED` institutions), `jurisdictionScopes` (for regulatory roles), and `assignedFdrIds` (`FdrAssignment` `status = 'ACTIVE'`).
5. **Global Session Invalidation Triggers (`revokeAllUserSessionsDurable`):**
   - Password change (`PASSWORD_CHANGED`)
   - `User.role`, `User.regulatoryDesignation`, or `User.accountStatus` change (`PRIVILEGE_CHANGE`)
   - `UserInstitutionMembership` role change, suspension, or revocation (`MEMBERSHIP_CHANGE`)
   - `RegulatoryJurisdictionScope` change or revocation (`JURISDICTION_CHANGE`)
   - All transitions increment `users.sessionVersion`, advance `users.tokenValidAfter = NOW()`, mark `auth_sessions.revokedAt = NOW()`, populate `revoked_sessions`, and emit `SecurityAuditEvent`.

---

## 7. Institution Identity, Verification Lifecycle & Renewal Lineage Integrity

### 7.1 Institution Verification & Legacy Backfill Policy
- **Optional Statutory IDs:** `aictePermanentId` and `aisheCode` remain nullable (`String?`), guarded by partial unique indexes (`WHERE "aictePermanentId" IS NOT NULL`, `WHERE "aisheCode" IS NOT NULL`), normalized/trimmed, and never mandatory for new unaided applicant drafts or state categories without AISHE/AICTE IDs yet. Format regex enforced only when non-null.
- **State & Actor Transitions (`InstitutionVerificationStatus`):**
  - `DRAFT -> PENDING_VERIFICATION`: Applicant/Nodal member submits complete onboarding profile (`name`, `trustName`, `institutionType`, `state`, `district`, `registeredEmail`).
  - `PENDING_VERIFICATION -> VERIFIED | DEFICIENT`: `REGIONAL_DIRECTOR`, `CENTRAL_AUDIT_INSPECTOR`, or `SYSTEM_ADMIN` (`verifiedByUserId = actor.userId`, `verifiedAt = now`, enforcing `actor.userId !== inst.userId` when distinct regulator exists).
  - `DEFICIENT -> PENDING_VERIFICATION`: Applicant updates profile/evidence.
  - `VERIFIED | DEFICIENT -> SUSPENDED`: `REGIONAL_DIRECTOR`, `CENTRAL_AUDIT_INSPECTOR`, or `SYSTEM_ADMIN` with mandatory `suspensionReason`. Freezes new FDR creation (`403`) and disbursement readiness (`BLOCKED_DEPENDENCY`).
  - `SUSPENDED -> VERIFIED | DEREGISTERED`: Terminal `DEREGISTERED` blocks new logins/FDRs while keeping financial/audit lineage intact.
- **Legacy Backfill Correction:** All existing pre-`1.5B.2` rows in `institutions` MUST backfill with:
  - `registrationProvenance = 'LEGACY_MIGRATED'`
  - `verificationStatus = 'PENDING_VERIFICATION'` (`verifiedAt = NULL`, `verifiedByUserId = NULL`)
  - Never auto-promoted to `VERIFIED` from unverified flags or ambiguous instrument states.

### 7.2 Renewal Replacement Lineage & Archival Non-Deletion
- **`FdrRenewalRequest.replacementFdrId` Corrected FK:**
  ```sql
  ALTER TABLE "fdr_renewal_requests"
    ADD CONSTRAINT "fdr_renewal_requests_replacementFdrId_fkey"
    FOREIGN KEY ("replacementFdrId") REFERENCES "fdr_instruments"("id")
    ON DELETE RESTRICT ON UPDATE CASCADE;
  ```
  Plus `CREATE UNIQUE INDEX "fdr_renewal_requests_replacementFdrId_unique_idx" ON "fdr_renewal_requests"("replacementFdrId") WHERE "replacementFdrId" IS NOT NULL;`
- **Policy:** `onDelete: Restrict` prohibits physical deletion of any successor FDR referenced by a renewal petition (`P2003` rather than nulling `replacementFdrId`). Financial records (`FdrInstrument`, `FdrRenewalRequest`, `FdrReleaseRequest`, `FdrVerificationEvent`, `FdrBankVerificationRequest`) rely strictly on terminal statuses (`REPLACED_SUPERSEDED`, `RELEASED`, `FORFEITED_ENCASHED`, `REJECTED`) with zero physical delete endpoints.

---

## 8. Final Corrected Target Architecture (`schema.prisma` Specification)

### 8.1 Target Enums (`8` Additive Enums alongside Existing `8` = `16` Total)

```prisma
enum UserAccountStatus {
  ACTIVE
  SUSPENDED
  LOCKED
}

enum RegulatoryDesignation {
  SYSTEM_ADMIN
  SCRUTINY_OFFICER
  REGIONAL_DIRECTOR
  CENTRAL_AUDIT_INSPECTOR
  FINANCE_BANK_LIAISON
  ASSIGNED_REVIEWER
  EVC_FIELD_INSPECTOR
}

enum InstitutionMembershipRole {
  INSTITUTIONAL_APPLICANT
  INSTITUTION_ADMIN
  INSTITUTION_NODAL_OFFICER
  INSTITUTION_PRINCIPAL
  INSTITUTION_FINANCE_OFFICER
}

enum MembershipStatus {
  PENDING
  ACTIVE
  SUSPENDED
  REVOKED
}

enum RegulatoryScopeType {
  GLOBAL
  REGION
  STATE
  DISTRICT
  INSTITUTION
}

enum InstitutionType {
  ENGINEERING_TECHNOLOGY
  MANAGEMENT
  PHARMACY
  ARCHITECTURE
  APPLIED_ARTS
  POLYTECHNIC
  UNIVERSITY_DEPARTMENT
  OTHER_TECHNICAL
}

enum InstitutionVerificationStatus {
  DRAFT
  PENDING_VERIFICATION
  VERIFIED
  DEFICIENT
  SUSPENDED
  DEREGISTERED
}

enum InstitutionRegistrationProvenance {
  APPLICANT_ONBOARDING
  REGULATORY_BACKFILL
  ADMIN_PROVISIONED
  LEGACY_MIGRATED
}
```

### 8.2 Target Models (Corrected Delta vs. Current `schema.prisma`)

1. **`User` (`users`) Additions:**
   - `displayName String?`
   - `accountStatus UserAccountStatus @default(ACTIVE)`
   - `regulatoryDesignation RegulatoryDesignation?` *(guarded by SQL CHECK `users_role_designation_consistency_chk`)*
   - Relations: `memberships UserInstitutionMembership[]`, `invitedMemberships`, `approvedMemberships`, `jurisdictionScopes RegulatoryJurisdictionScope[]`, `grantedJurisdictions`, `verifiedInstitutions`, `createdFdrs`, `submittedReleaseRequests`, `scrutinizedReleaseRequests`, `approvedReleaseRequests`, `disbursedReleaseRequests`, `assignedFdrReviews`
   - Indexes: `@@index([role, regulatoryDesignation])`, `@@index([accountStatus])`

2. **`Institution` (`institutions`) Additions:**
   - Preserved: `id`, `userId`, `user`, `name`, `trustName`, `landAreaAcres`, `createdAt`, `updatedAt`
   - Identity & Jurisdiction: `institutionType InstitutionType @default(OTHER_TECHNICAL)`, `aictePermanentId String?`, `aisheCode String?`, `trustRegistrationNo String?`, `regionCode String?`, `state String?`, `district String?`, `addressLine String?`, `pincode String?`, `registeredEmail String?`, `registeredPhone String?`
   - Lifecycle: `verificationStatus InstitutionVerificationStatus @default(PENDING_VERIFICATION)`, `registrationProvenance InstitutionRegistrationProvenance @default(APPLICANT_ONBOARDING)`, `verifiedAt DateTime?`, `verifiedByUserId String?`, `verifiedBy User? @relation("InstitutionVerifier", ...)`, `suspendedAt DateTime?`, `suspensionReason String?`, `version Int @default(1)`
   - Relations: `memberships UserInstitutionMembership[]`, `jurisdictionScopes RegulatoryJurisdictionScope[]`
   - Partial Unique Indexes (SQL): `institutions_aictePermanentId_unique_idx` (`WHERE "aictePermanentId" IS NOT NULL`), `institutions_aisheCode_unique_idx` (`WHERE "aisheCode" IS NOT NULL`), plus `@@index([verificationStatus])`, `@@index([state, district])`, `@@index([regionCode])`

3. **`UserInstitutionMembership` (`user_institution_memberships`):**
   - `id`, `userId`, `institutionId`, `membershipRole InstitutionMembershipRole` (**NO `@default`!**), `status MembershipStatus @default(PENDING)`, `isPrimary Boolean @default(false)`, `effectiveFrom DateTime @default(now())`, `effectiveTo DateTime?`, `invitedByUserId String?`, `approvedByUserId String?`, `approvedAt DateTime?`, `revokedByUserId String?`, `revokedAt DateTime?`, `statusReason String?`, `createdAt`, `updatedAt`
   - Partial Unique Indexes (SQL): `user_institution_memberships_open_stint_unique_idx` (`ON ("userId", "institutionId") WHERE "status" IN ('PENDING', 'ACTIVE', 'SUSPENDED')`), `user_institution_memberships_primary_active_unique_idx` (`ON ("userId") WHERE "isPrimary" = true AND "status" = 'ACTIVE'`)
   - SQL CHECK: `"effectiveTo" IS NULL OR "effectiveTo" > "effectiveFrom"`

4. **`RegulatoryJurisdictionScope` (`regulatory_jurisdiction_scopes`):**
   - `id`, `userId`, `scopeType RegulatoryScopeType`, `regionCode String?`, `state String?`, `district String?`, `institutionId String?`, `status MembershipStatus @default(ACTIVE)`, `grantedByUserId String?`, `effectiveFrom DateTime @default(now())`, `effectiveTo DateTime?`, `createdAt`, `updatedAt`
   - Indexes: `@@index([userId, status])`, `@@index([scopeType, regionCode, state])`, `@@index([institutionId])` + SQL CHECK constraints on scope completeness and effective window.

5. **`FdrInstrument` (`fdr_instruments`) Provenance Addition:**
   - `createdByUserId String?`, `createdBy User? @relation("FdrInstrumentCreator", fields: [createdByUserId], references: [id], onDelete: SetNull)`, `@@index([createdByUserId])`, plus `renewalSourceRequest FdrRenewalRequest? @relation("FdrRenewalReplacement")` inverse relation.

6. **`FdrReleaseRequest` (`fdr_release_requests`) Provenance & SoD Additions:**
   - `submittedByUserId String?`, `scrutinizedByUserId String?`, `scrutinizedAt DateTime?`, `approvedByUserId String?`, `approvedAt DateTime?`, `disbursedByUserId String?`, `disbursedAt DateTime?`, each with optional `User` relation (`onDelete: SetNull`)
   - SQL CHECK constraint: `fdr_release_requests_sod_approver_disburser_chk` (`"approvedByUserId" IS NULL OR "disbursedByUserId" IS NULL OR "approvedByUserId" <> "disbursedByUserId"`).

7. **`FdrRenewalRequest` (`fdr_renewal_requests`) Lineage Constraint:**
   - Relation on `replacementFdrId String?`: `replacementFdr FdrInstrument? @relation("FdrRenewalReplacement", fields: [replacementFdrId], references: [id], onDelete: Restrict)` + partial unique index `fdr_renewal_requests_replacementFdrId_unique_idx`.

8. **`AuthSession` (`auth_sessions`) & `FdrAssignment` (`fdr_assignments`) Additions:**
   - `AuthSession.designationSnapshot String?`
   - `FdrAssignment.reviewerUserId String?` (`onDelete: SetNull` -> `users.id`) + `@@index([reviewerUserId])`.

### 8.3 Authorization Helper Specifications (`src/lib/fdr/auth.ts` Target Contract for `1.5B.3`)

- `AuthContext` expands to `{ userId, userName, displayName, userRole, regulatoryDesignation, accountStatus, activeMemberships, institutionIds, activeInstitutionId, jurisdictionScopes, assignedFdrIds, isGlobalRegulator }` — with `isRegulatoryOfficer` retained solely as derived boolean (`role === 'scrutiny_officer' || role === 'evc_inspector' || role === 'admin'`, NEVER granting `ASSIGNED_REVIEWER` institution wildcard!).
- Canonical policy helpers replacing the 6 duplicated sets:
  - `resolveAuthContextDurable(req): Promise<AuthResolutionResult>` -> distinguishes `AUTHENTICATED`, `UNAUTHENTICATED (401)`, and `DATABASE_UNAVAILABLE (503)`.
  - `authorizeInstitutionAccess(actor, targetInstitutionId, options?)`: checks active membership (legacy fallback ONLY if zero membership rows exist for `(userId, institutionId)`) for `applicant`; checks `RegulatoryJurisdictionScope` match (`GLOBAL`, `REGION`, `STATE`, `DISTRICT`, `INSTITUTION`) for regulators; rejects `ASSIGNED_REVIEWER` cleanly unless checking explicit FDR assignment.
  - `authorizeFdrAccess(actor, fdrId, operation)`: enforces institutional access OR active `FdrAssignment` (`reviewerUserId = actor.userId, status = 'ACTIVE'`) for `ASSIGNED_REVIEWER` + SoD rule checks (`canResolveRiskFinding`, `canVerifyInstrument`, `canApproveRelease`, `canDisburseRelease`).

---

## 9. Migration Readiness Decision, Triage & SQL Preflight Assertions

### 9.1 Scope Classification Triage Table

| Proposed Item / Change | Target Table / Component | Classification | Rationale |
|---|---|---|---|
| `8` Additive Enums (`UserAccountStatus`, `RegulatoryDesignation`, `InstitutionMembershipRole`, `MembershipStatus`, `RegulatoryScopeType`, `InstitutionType`, `InstitutionVerificationStatus`, `InstitutionRegistrationProvenance`) | Schema enums | **REQUIRED FOR 1.5B.2** | Eliminates unpersistable role/membership/status strings cleanly in PostgreSQL. |
| `User` columns (`displayName`, `accountStatus`, `regulatoryDesignation`) + `users_role_designation_consistency_chk` | `users` | **REQUIRED FOR 1.5B.2** | Establishes canonical designation persistence & blocks malformed privilege states. |
| `Institution` identity/status/jurisdiction columns + partial unique `aictePermanentId` / `aisheCode` | `institutions` | **REQUIRED FOR 1.5B.2** | Required before Stage `1.5C.1` onboarding API & jurisdiction filtering. |
| `UserInstitutionMembership` table + open-stint/primary partial unique indexes + window CHECK + legacy backfill | `user_institution_memberships` | **REQUIRED FOR 1.5B.2** | Required to unlock multi-officer institution access & membership suspension override. |
| `RegulatoryJurisdictionScope` table + completeness CHECK + safe backfill (`scrutiny_officer`/`evc_inspector` -> `GLOBAL` audit-tagged or `ADMIN` assigned) | `regulatory_jurisdiction_scopes` | **REQUIRED FOR 1.5B.2** | Required so regional/EVC queries derive scope from persisted DB rows rather than strings. |
| `FdrInstrument.createdByUserId`, `FdrReleaseRequest` (`submittedBy/scrutinizedBy/approvedBy/disbursedBy`), `fdr_release_requests_sod_approver_disburser_chk` | `fdr_instruments`, `fdr_release_requests` | **REQUIRED FOR 1.5B.2** | Guarantees schema support for persistent SoD before `1.5D`/`1.5E` write paths land. |
| `FdrRenewalRequest.replacementFdrId` FK (`onDelete: Restrict`) + partial unique index + `AuthSession.designationSnapshot` + `FdrAssignment.reviewerUserId` | `fdr_renewal_requests`, `auth_sessions`, `fdr_assignments` | **REQUIRED FOR 1.5B.2** | Closes orphan FK defect & supports fail-closed session/assignment revalidation. |
| Auth runtime rewrite (`session.ts` fail-closed `503`, `auth.ts`, `documentAuthorization.ts`, `syncCache` key fix, `prisma/seed.ts` `PrismaPg` migration, UI header/switcher removal) | Application runtime & seed (`1.5B.3`) | **REQUIRED FOR LATER IMPLEMENTATION** | Runtime & type changes cleanly separated into Stage `1.5B.3` immediately after migration. |
| Onboarding, User/Membership Management, Wizard & Application Persistence (`POST /api/institutions`, `/api/admin/users`, `/api/applications`) | APIs & UI (`1.5C.1–1.5C.3`) | **REQUIRED FOR LATER IMPLEMENTATION** | Consumes `1.5B.2` + `1.5B.3` foundation cleanly in incremental steps. |
| Primary FDR Registration, Lifecycle/Renewal/Release wiring (`1.5D`, `1.5E`) | APIs & State Machine | **REQUIRED FOR LATER IMPLEMENTATION** | Enforces new `createdByUserId` and `FdrReleaseRequest` SoD provenance in transactions. |
| Converting legacy `FdrInstrument -> Institution` / child `onDelete: Cascade` FKs to `Restrict` | Historical child FKs | **OPTIONAL FUTURE ENHANCEMENT** | Existing tests or cleanup hooks may rely on test cascades; schedule dedicated audit later. |
| Dropping legacy `Institution.userId` & `FdrAssignment.reviewerId` columns | Legacy FK columns | **OPTIONAL FUTURE ENHANCEMENT** | Never drop until shared Supabase & all legacy callers are proven migrated. |
| MFA enforcement fields, external SFMS mTLS key-rotation table, `Application.inspectionItemsJson` column *(if JSON column preferred over audit note)* | `User`, future ops tables | **OPTIONAL FUTURE ENHANCEMENT** | Keep first migration tightly scoped to governance, membership, jurisdiction, and SoD. |

### 9.2 Migration Execution Order & Mandatory SQL Preflight Assertions (`1.5B.2`)

**Required SQL Preflight Assertions (Executed Read-Only Before `DDL` Commit):**
1. Assert target database matches expected isolated/target DB (`current_database()` / migration count `16` verified).
2. Assert zero invalid `users.role` values outside `('applicant','scrutiny_officer','evc_inspector','admin')`.
3. Assert zero duplicate `(userId, id)` anomalies and zero null `institutions.userId` rows referencing nonexistent `users.id`.
4. Assert zero dangling `fdr_renewal_requests."replacementFdrId"` values where `NOT EXISTS (SELECT 1 FROM "fdr_instruments" WHERE id = "replacementFdrId")` BEFORE adding `ON DELETE RESTRICT` FK.
5. Assert zero duplicate non-null `fdr_renewal_requests."replacementFdrId"` values BEFORE creating unique index.
6. Assert zero invalid existing `fdr_release_requests` timestamps/versions prior to adding SoD provenance columns.

**Safe Deterministic Backfill Policy for `1.5B.2`:**
- Existing `admin` -> `SYSTEM_ADMIN`; `evc_inspector` -> `EVC_FIELD_INSPECTOR`; `scrutiny_officer` -> `SCRUTINY_OFFICER` + explicit `GLOBAL` row in `regulatory_jurisdiction_scopes` (`grantedByUserId = NULL`) ONLY for pre-existing `scrutiny_officer`/`evc_inspector` accounts so existing seeded/Supabase officers keep expected scope until refined by `admin` (newly created accounts receive ZERO default jurisdiction rows and fail closed!). `applicant` keeps `regulatoryDesignation = NULL`.
- Existing `institutions` -> `registrationProvenance = 'LEGACY_MIGRATED'`, `verificationStatus = 'PENDING_VERIFICATION'` (strictly non-auto-verified), plus `UserInstitutionMembership` (`INSTITUTIONAL_APPLICANT`, `ACTIVE`, `isPrimary = true` on oldest institution per user).

**Migration Dependency Order & Rollback Strategy (`1.5B.2`):**
1. Execute read-only SQL preflight assertions (items 1–6 above); abort immediately if any assertion fails.
2. Create the `8` additive PostgreSQL enums (`UserAccountStatus` through `InstitutionRegistrationProvenance`).
3. Add nullable governance/provenance columns (`users`, `institutions`, `auth_sessions`, `fdr_instruments`, `fdr_release_requests`, `fdr_assignments`) and create `user_institution_memberships` and `regulatory_jurisdiction_scopes`.
4. Run the deterministic backfill for pre-existing `users`, `institutions`, and `scrutiny_officer`/`evc_inspector` jurisdiction rows inside the migration transaction.
5. Apply `CHECK` constraints (`users_role_designation_consistency_chk`, `fdr_release_requests_sod_approver_disburser_chk`, jurisdiction completeness, membership date window), partial unique indexes (`open_stint_unique_idx`, `primary_active_unique_idx`, `fdr_renewal_requests` non-null `replacementFdrId`), and `ON DELETE RESTRICT` FK on `fdr_renewal_requests."replacementFdrId"`, followed by `npx prisma generate` (`prisma7.config.ts`).
6. **Rollback / Recovery Strategy:** Keep `1.5B.2` strictly expand-only (legacy `Institution.userId` and `FdrAssignment.reviewerId` remain intact, so current `1.5B.1` runtime continues functioning without downtime). Never execute `prisma migrate reset` or drop historical data; if a deployment issue occurs *before* releasing `1.5B.3` writes, revert application code to the prior commit (`fc72a55`) or restore a pre-migration `pg_dump` snapshot taken before `prisma migrate deploy` on isolated/target PostgreSQL, or issue an explicit forward compensating migration (`DROP CONSTRAINT` / `DROP INDEX` / `DROP TABLE user_institution_memberships, regulatory_jurisdiction_scopes`) while keeping historical `16` migrations untouched.

### 9.3 Mandatory Test Verification Matrix (For `1.5B.2` & `1.5B.3`)

- **Schema & Constraints (`1.5B.2`):** `npx prisma validate`, `npx prisma migrate deploy` on isolated `fdr_phase26_test`, SQL negative constraint tests confirming rejection of: `applicant` with non-null `regulatoryDesignation`, `scrutiny_officer` with `NULL` designation, `approvedByUserId === disbursedByUserId` on `fdr_release_requests`, `UserInstitutionMembership` with missing `membershipRole`, two open (`PENDING`/`ACTIVE`/`SUSPENDED`) memberships for same `(userId, institutionId)`, two `isPrimary = true` active memberships for same `userId`, invalid `replacementFdrId` deletion (`P2003` Restrict), and duplicate non-null `aictePermanentId` / `aisheCode`.
- **Auth & SoD Integration (`1.5B.3`):** Offline DB fail-closed `503` verification across protected APIs/Server Actions; suspended membership blocks legacy `Institution.userId` bypass; `ASSIGNED_REVIEWER` accesses assigned FDR & gets `403` on unassigned FDR; `REGIONAL_DIRECTOR` with `STATE = 'Tamil Nadu'` blocked (`403`) on `'Maharashtra'` institution; `admin` blocked (`403`) from `APPROVED` / `DISBURSED` in default SoD mode; `npx tsc --noEmit`, `npm run lint`, `npm test`, and `prisma/seed.ts` execution check on isolated DB.

### 9.4 Final Migration Readiness Verdict

**VERDICT:** **`READY FOR PRIORITY 1.5B.2 ADDITIVE MIGRATION AUTHORING`**
- Every governance conflict (`1.5B.1` defaults, unique constraints, jurisdiction gap, offline cookie bypass, legacy auto-verification risk, and `SetNull` lineage risk) has a verified, additive SQL/Prisma specification that preserves all `16` historical migrations and requires zero destructive column drops.
