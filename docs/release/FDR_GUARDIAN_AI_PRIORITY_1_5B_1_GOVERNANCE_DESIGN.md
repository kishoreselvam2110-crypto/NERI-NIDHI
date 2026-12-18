# FDR Guardian AI — Priority 1.5B.1
## Institutional Identity, Membership & Regulatory Authorization Architecture

**Project:** FDR Guardian AI (`SIH 2026` — Problem Statement `SIH26265`)  
**Workspace:** `C:\Users\Kishore\OneDrive\Desktop\SIH 2026`  
**Git Branch / HEAD:** `feature/fdr-ocr-ml` @ `b8fd6c1` (following Priority 1.5A baseline `9c805eb`)  
**Prisma Version:** `7.10.1` (`@prisma/adapter-pg` + `pg`)  
**Isolated Local PostgreSQL:** `127.0.0.1:5434/fdr_phase26_test?schema=public`  
**Phase Mode:** Strictly Read-Only Architecture & Migration Specification (Zero code, schema, SQL migration, `.env`, Docker, or DB edits)  
**Date:** December 18, 2026

---

## 1. Existing Architecture Findings (Baseline Verified Against HEAD)

Direct inspection of `prisma/schema.prisma`, `src/lib/auth/session.ts`, `src/lib/fdr/auth.ts`, `src/lib/fdr/documentAuthorization.ts`, `src/lib/fdr/lifecycleStateMachine.ts`, `src/lib/fdr/lifecycleService.ts`, `src/lib/fdr/riskEngine.ts`, `src/lib/fdr/bankVerificationProvider.ts`, `src/components/shell/Sidebar.tsx`, `src/components/shell/AppShell.tsx`, `src/components/shell/TopHeader.tsx`, `src/components/shell/GlobalSearchModal.tsx`, `src/lib/navigation.ts`, `prisma7.config.ts`, and `prisma/seed.ts` establishes the following concrete defects in the current architecture:

1. **Single-Owner `Institution` Model Without Statutory Metadata:** In [schema.prisma](file:///c:/Users/Kishore/OneDrive/Desktop/SIH%202026/prisma/schema.prisma#L42-L62), `Institution` exposes only `{ id, userId, name, trustName, landAreaAcres, createdAt, updatedAt }` with a single `userId -> users.id` FK (`1:N`). There is no membership table (`UserInstitutionMembership`), no statutory IDs (`aictePermanentId`, `aisheCode`), no geographic/contact metadata (`state`, `district`, `registeredEmail`), no institution verification lifecycle, and no onboarding API route.
2. **Database `Role` Enum Cannot Represent Active Policy Roles:** `enum Role` ([schema.prisma](file:///c:/Users/Kishore/OneDrive/Desktop/SIH%202026/prisma/schema.prisma#L15-L20)) permits only `4` values (`applicant`, `scrutiny_officer`, `evc_inspector`, `admin`). In contrast, server policy lists define granular strings (`"AICTE Regional Director"`, `"Central Audit Inspector"`, `"Finance & Bank Liaison Desk"`, `"Regulatory Scrutiny Officer"`, `"REVIEWER"`, `"assigned_reviewer"`, `"Institution Nodal Officer"`, `"Institution Principal"`, `"Institution Admin"`, `"Institution Finance Officer"`) that cannot be stored in `users.role`.
3. **Duplicated & Contradictory Policy Sets:** Role allowlists are duplicated inconsistently across at least **6** modules:
   - [auth.ts](file:///c:/Users/Kishore/OneDrive/Desktop/SIH%202026/src/lib/fdr/auth.ts#L32-L60) (`CENTRAL_REGULATORY_ROLES`, `REGULATORY_SCRUTINY_WRITE_ROLES`, `INSTITUTIONAL_USER_ROLES`)
   - [session.ts](file:///c:/Users/Kishore/OneDrive/Desktop/SIH%202026/src/lib/auth/session.ts#L297-L308) and [session.ts](file:///c:/Users/Kishore/OneDrive/Desktop/SIH%202026/src/lib/auth/session.ts#L668-L676) (two inline `isRegulatoryOfficer` arrays) and `updateUserRoleAndRevokeSessions` ([session.ts](file:///c:/Users/Kishore/OneDrive/Desktop/SIH%202026/src/lib/auth/session.ts#L694-L697))
   - [documentAuthorization.ts](file:///c:/Users/Kishore/OneDrive/Desktop/SIH%202026/src/lib/fdr/documentAuthorization.ts#L12-L23) (`REGULATORY_ADMIN_ROLES`, `ASSIGNED_REVIEWER_ONLY_ROLES`)
   - [lifecycleStateMachine.ts](file:///c:/Users/Kishore/OneDrive/Desktop/SIH%202026/src/lib/fdr/lifecycleStateMachine.ts#L68-L80) (`HUMAN_VERIFICATION_APPROVAL_ROLES`, `PRIVILEGED_RELEASE_ROLES`)
   - [lifecycleService.ts](file:///c:/Users/Kishore/OneDrive/Desktop/SIH%202026/src/lib/fdr/lifecycleService.ts#L1182-L1215) (inline arrays for `APPROVED` / `DISBURSED`)
   - [riskEngine.ts](file:///c:/Users/Kishore/OneDrive/Desktop/SIH%202026/src/lib/fdr/riskEngine.ts#L989-L1002) and [bankVerificationProvider.ts](file:///c:/Users/Kishore/OneDrive/Desktop/SIH%202026/src/lib/fdr/bankVerificationProvider.ts#L198-L213) (two extra inline `authorizedRoles` arrays containing strings like `"AICTE Admin"` and `"Senior Bank Reviewer"` absent everywhere else).
4. **Assigned-Reviewer Lockout Bug in Document Authorization:** In [documentAuthorization.ts](file:///c:/Users/Kishore/OneDrive/Desktop/SIH%202026/src/lib/fdr/documentAuthorization.ts#L123-L166), Step 3 runs `authorizeInstitutionAccess(auth, institutionId)` **before** Step 4 verifies `FdrAssignment`. Because `verifyFdrAccess()` ([auth.ts](file:///c:/Users/Kishore/OneDrive/Desktop/SIH%202026/src/lib/fdr/auth.ts#L319-L345)) returns `true` only if `isRegulatoryOfficer === true` (and `CENTRAL_REGULATORY_ROLES` excludes `REVIEWER`/`assigned_reviewer`) OR if the user owns `institutionId`, a dedicated `REVIEWER` account without universal oversight fails with HTTP `403` at Step 3 before reaching Step 4.
5. **Unconstrained `admin` Collapses Statutory Separation of Duties:** Because `"admin"` satisfies `CENTRAL_REGULATORY_ROLES`, `REGULATORY_SCRUTINY_WRITE_ROLES`, `HUMAN_VERIFICATION_APPROVAL_ROLES`, `PRIVILEGED_RELEASE_ROLES`, and both `APPROVED` and `DISBURSED` checks in `transitionReleaseRequest()`, a single `admin` account can silently perform applicant registration actions, verify instruments, resolve findings, assign reviewers, approve release petitions, AND authorize final disbursement without dual control.
6. **Cosmetic UI Role Switcher & Misleading Header Label:**
   - [Sidebar.tsx](file:///c:/Users/Kishore/OneDrive/Desktop/SIH%202026/src/components/shell/Sidebar.tsx#L34-L40) exposes `"Switch"` -> `Select Scrutiny Officer Persona` (`REGULATORY_ROLES`), which mutates only React local `currentRole` state in [AppShell.tsx](file:///c:/Users/Kishore/OneDrive/Desktop/SIH%202026/src/components/shell/AppShell.tsx#L69) (`setCurrentRole`). Server authorization uses the HTTP-only `fdr_session` cookie (`currentUser.userRole`), so switching to `"Institution Nodal Officer"` or `"AICTE Regional Director"` changes UI text without altering permissions or institution scope.
   - [TopHeader.tsx](file:///c:/Users/Kishore/OneDrive/Desktop/SIH%202026/src/components/shell/TopHeader.tsx#L286-L306) unconditionally renders `"Scrutiny Desk"` below `currentRole.split(" ")[0]` (even for `applicant` or `admin`) and omits `onOpenRoleModal` propagation from `AppShell.tsx`.
7. **Foreign Key & Session Persistence Gaps:**
   - `FdrRenewalRequest.replacementFdrId` ([schema.prisma](file:///c:/Users/Kishore/OneDrive/Desktop/SIH%202026/prisma/schema.prisma#L488)) lacks a FK relation to `FdrInstrument.id`.
   - `verifySessionTokenDurable()` ([session.ts](file:///c:/Users/Kishore/OneDrive/Desktop/SIH%202026/src/lib/auth/session.ts#L225-L227) & [session.ts](file:///c:/Users/Kishore/OneDrive/Desktop/SIH%202026/src/lib/auth/session.ts#L319-L322)) trusts cookie `parsed` snapshots when the DB is offline or throws (and inspects only `dbUser.institutions`, not memberships or persisted designations).
   - [seed.ts](file:///c:/Users/Kishore/OneDrive/Desktop/SIH%202026/prisma/seed.ts#L1-L3) still uses `import { PrismaClient } from "@prisma/client"` without `@prisma/adapter-pg`, even though [prisma7.config.ts](file:///c:/Users/Kishore/OneDrive/Desktop/SIH%202026/prisma7.config.ts#L8) points `migrations.seed` to `prisma/seed.ts` under Prisma `7.10.1`.

---

## 2. Canonical Five-Layer Role & Identity Taxonomy

Rather than overloading `User.role` into dozens of unnormalized strings, authority MUST be derived exclusively on the server from **five distinct persisted dimensions**:

```mermaid
flowchart TD
    AuthId["Layer A: Authentication Identity\n(User: id, email, password_hash, accountStatus, sessionVersion, tokenValidAfter)"]
    GlobalRole["Layer B: Global System Role Class\n(User.role: applicant | scrutiny_officer | evc_inspector | admin)"]
    RegDesig["Layer C: Persisted Regulatory Designation\n(User.regulatoryDesignation: RegulatoryDesignation?)"]
    InstMem["Layer D: Institution Membership & Position\n(UserInstitutionMembership: userId + institutionId + membershipRole + status)"]
    FdrAssign["Layer E: FDR-Specific Reviewer Allocation\n(FdrAssignment: fdrId + reviewerId + status=ACTIVE)"]

    AuthId --> GlobalRole
    GlobalRole -->|"scrutiny_officer / evc_inspector"| RegDesig
    GlobalRole -->|"applicant (or explicit external member)"| InstMem
    RegDesig -->|"ASSIGNED_REVIEWER or workload routing"| FdrAssign
    InstMem -->|"Scopes FdrInstrument & FdrDocument access"| ScopeRes["Effective Server Authorization Context\n(Derived inside verifySessionTokenDurable + authorize*)"]
    RegDesig --> ScopeRes
    FdrAssign --> ScopeRes
```

### Design Principle: Preserve the `4` Global Identity Classes + Persist Fine-Grained Designations & Memberships

Keeping `enum Role { applicant scrutiny_officer evc_inspector admin }` intact as the **Layer B coarse security boundary** preserves 100% backward compatibility with existing rows, HMAC cookies, `provision-admin`, and Prisma seed conventions, while resolving all authorization ambiguities through:
- **Layer C (`User.regulatoryDesignation`):** Persisted enum governing which regulatory authority tier a `scrutiny_officer` or `evc_inspector` holds (or `NONE` / `NULL` for `applicant` and `admin`).
- **Layer D (`UserInstitutionMembership.membershipRole`):** Persisted enum defining a user's formal role within each specific `Institution`.
- **Layer E (`FdrAssignment`):** Explicit per-instrument assignment scoping for `ASSIGNED_REVIEWER` and scrutiny workload delegation.

### Complete 11-Role Canonical Specification

| Canonical Actor / Persona | Layer B: `User.role` | Layer C / Layer D Persistence | Scope | Permissions & Approval Authority | Restrictions (Institutions & FDRs) | Mandatory Separation of Duties (SoD) |
|---|---|---|---|---|---|---|
| **1. System Administrator** | `admin` | `regulatoryDesignation = SYSTEM_ADMIN` (or `NULL`); zero institution membership required | System-wide technical governance | User provisioning, designation assignment, institution lifecycle administration, view system/security audit logs, trigger readiness checks, read-only oversight | **Cannot** self-assign statutory release approval or financial disbursement in default governance mode; cannot act as institution member unless explicitly onboarded in non-regulatory role | **Strict SoD:** Platform admin cannot approve releases (`APPROVED`) or disburse funds (`DISBURSED`), nor approve institutions it onboarded if another verifier exists. |
| **2. Applicant (Founder / Trustee)** | `applicant` | `UserInstitutionMembership`: `membershipRole = INSTITUTIONAL_APPLICANT` (`ACTIVE`) | Own active institution(s) only | Submit Institution Onboarding / Affiliation `Application`, register primary FDR (if verified or permitted draft intake), upload FDR documents, view own ledger/findings/petitions | Strictly bound to `status = ACTIVE` memberships (plus non-revoked legacy `Institution.userId`). Zero cross-tenant read/write. Zero `forensic_write`. | **Maker Only:** Cannot confirm bank liens, resolve findings, change verification state, review EVC inspections, or approve renewals/releases. |
| **3. Institutional Nodal Officer** | `applicant` | `UserInstitutionMembership`: `membershipRole = INSTITUTION_NODAL_OFFICER` (`ACTIVE`) | Own active institution(s) only | Register FDRs for verified institution, upload scans & bank correspondence (`POST /documents`), submit renewal petitions (`RENEWAL_REQUESTED`), open release petitions (`SUBMITTED`), resolve operational alerts in own scope, export institution reports | Zero access to non-member institutions; cannot perform `forensic_write` (OCR field corrections, seal review) or finding resolution. | **Maker Only:** Cannot scrutinize, verify, approve, or mark external bank verification on own institution's FDRs. |
| **4. Institution Principal** | `applicant` | `UserInstitutionMembership`: `membershipRole = INSTITUTION_PRINCIPAL` (`ACTIVE`) | Own active institution(s) only | Full read oversight of own institution's FDR register, facility/faculty norms, discrepancy matrix, audit ledger, and release readiness; co-signatory confirmation / renewal & release initiation | Zero cross-tenant access; cannot perform regulatory scrutiny writes or mark liens. | **Institutional Checker (Local):** Distinct user from Nodal/Finance Officer when dual institutional sign-off is configured; never holds regulatory approval authority. |
| **5. Institution Finance Officer** | `applicant` | `UserInstitutionMembership`: `membershipRole = INSTITUTION_FINANCE_OFFICER` (`ACTIVE`) | Own active institution(s) only | Register FDR financial parameters, upload bank advice/lien endorsement scans, submit tenure renewal requests, view maturity radar & export CSV/PDF financial schedules | Own active institution(s) only; zero access to regulatory scrutiny overrides or other colleges. | **Institutional Financial Maker:** Cannot adjudicate compliance discrepancies or authorize regulatory release NOC. |
| **6. Regulatory Scrutiny Officer** | `scrutiny_officer` | `regulatoryDesignation = SCRUTINY_OFFICER` | Cross-institution (or assigned regional/queue scope) | Execute `forensic_write` (OCR field corrections, visual region verification), resolve risk findings (`resolveRiskFinding`), confirm manual bank lien marker (`isLienMarked`), assign reviewers, initiate `verify-bank`, execute verification transitions (`PENDING`/`DEFICIENT` -> `VERIFIED`/`REJECTED` when policy passes), move release petitions `SUBMITTED -> UNDER_SCRUTINY -> COMMITTEE_REVIEW` or `REJECTED`, complete renewals | Requires `User.role = scrutiny_officer` AND `accountStatus = ACTIVE`. Cannot authorize final `APPROVED` committee release or `DISBURSED` refund. | **SoD:** Cannot be an active member of target institution; cannot finalize `APPROVED` / `DISBURSED` release; cannot self-approve findings/verifications on an instrument they registered. |
| **7. AICTE Regional Director** | `scrutiny_officer` | `regulatoryDesignation = REGIONAL_DIRECTOR` | Regional / Central oversight across institutions | Verify/approve or suspend Institutions (`PENDING_VERIFICATION -> VERIFIED/SUSPENDED`), approve/revoke Verified Register entries (`VERIFIED`/`DEFICIENT`/`REJECTED`), move release petitions `COMMITTEE_REVIEW -> APPROVED` (or `REJECTED`), authorize `RELEASE_PENDING -> RELEASED` & `FORFEITED_ENCASHED` administrative termination | Must NOT hold `FINANCE_BANK_LIAISON` simultaneously; restricted from bypassing `evaluateVerifiedRegisterEligibility()` or `BLOCKED_DEPENDENCY` guards. | **Mandatory Dual-Control:** Approving Director (`APPROVED`) MUST be a distinct user from both the Scrutiny Officer who advanced to `COMMITTEE_REVIEW` (where available) and the Finance Liaison who executes `DISBURSED`. |
| **8. Central Audit Inspector** | `scrutiny_officer` | `regulatoryDesignation = CENTRAL_AUDIT_INSPECTOR` | Cross-institution oversight & audit verification | Read all FDRs, documents, audit logs, and `SecurityAuditEvent` streams; revoke `VERIFIED -> DEFICIENT / REJECTED` during audit re-scrutiny; co-review committee releases (`APPROVED` where committee charter permits) or place statutory audit holds; execute `verifyAuditHashChain()` | Read + audit/hold authority; should NOT act as primary bank disbursement officer (`DISBURSED`). | **Independence Rule:** Audit Inspector who placed an audit finding/hold cannot unilaterally disburse release funds; should be independent of original onboarding officer. |
| **9. Finance & Bank Liaison Desk** | `scrutiny_officer` | `regulatoryDesignation = FINANCE_BANK_LIAISON` | Cross-institution banking & treasury queue | Execute `POST /verify-bank` (live SFMS gateway when configured), verify bank correspondence (`BANK_CONFIRMATION_LETTER`, `LIEN_ENDORSEMENT`), advance `APPROVED -> DISBURSED` release disbursement and sync `administrativeState -> RELEASED` | Cannot unilaterally grant `COMMITTEE_REVIEW -> APPROVED` or perform OCR forensic field overrides. | **Treasury Separation:** Executor of `DISBURSED` (`FINANCE_BANK_LIAISON`) MUST be a distinct user from committee approver (`REGIONAL_DIRECTOR`). |
| **10. Assigned Reviewer** | `scrutiny_officer` | `regulatoryDesignation = ASSIGNED_REVIEWER` | **Zero wildcard access.** Strictly scoped to FDRs with active `FdrAssignment` (`reviewerId = user.id, status = 'ACTIVE'`) | View scoped FDR lifecycle, view/download documents (`download`, `forensic`), view forensic diagnostics, write OCR field corrections & visual region reviews (`forensic_write`) ONLY on actively assigned FDRs | **Strict Isolation:** Blocked from `upload`/`delete`, blocked from all unassigned FDRs (`403`), blocked from assigning other reviewers, blocked from bank gateway, `APPROVED`, `DISBURSED`, and `RELEASED`. | **Scoped Contractor / Specialist:** Must have zero `UserInstitutionMembership` conflicts with target institution (`assignmentConflictCheck`). |
| **11. EVC Inspector** | `evc_inspector` | `regulatoryDesignation = EVC_FIELD_INSPECTOR` | Cross-institution or assigned affiliation inspection queue | Conduct `/admin/dashboard` affiliation compliance scrutiny (Facilities, Faculty FSR, TER charges), view institution & FDR verification dossiers read-only for field inspection verification | Cannot perform `forensic_write` on financial documents unless explicitly elevated, cannot modify bank liens, cannot approve/disburse FDR releases (`APPROVED`/`DISBURSED` -> `403`). | **Field Inspection Independence:** Evaluates physical/academic affiliation norms; decoupled from financial custody release. |

*(Optional Layer D role also recommended for multi-user college administration: `INSTITUTION_ADMIN` on `User.role = applicant`, empowered solely to invite/suspend intra-institution members under domain email constraints, without creating new institutions unilaterally or holding regulatory privileges.)*

---

## 3. Canonical Capability & Separation-of-Duties (SoD) Matrix

All authorization MUST derive server-side from verified DB `(User.role, User.regulatoryDesignation, UserInstitutionMembership[], FdrAssignment[])`. Request payload fields such as `officerId`, `officerName`, `officerRole`, `institutionId`, or UI React persona state MUST NEVER grant permissions.

### 3.1 Capability Matrix Across Persisted Identities

| Operation / Resource | `applicant` (`NODAL`/`FINANCE`/`APPLICANT`) | `scrutiny_officer` (`ASSIGNED_REVIEWER`) | `evc_inspector` (`EVC_FIELD_INSPECTOR`) | `scrutiny_officer` (`SCRUTINY_OFFICER`) | `scrutiny_officer` (`REGIONAL_DIRECTOR`) | `scrutiny_officer` (`CENTRAL_AUDIT_INSPECTOR`) | `scrutiny_officer` (`FINANCE_BANK_LIAISON`) | `admin` (`SYSTEM_ADMIN`) |
|---|---|---|---|---|---|---|---|---|
| View `/fdr` Scope | Own Active Insts Only | Assigned FDRs Only | Read Assigned/All | Global Read | Global Read | Global Read | Global Read | Global Metadata Read |
| Submit Institution Onboarding / App | Own Only | Denied | Denied | Denied | Onboard w/ Audit | Denied | Denied | Provision w/ Audit |
| Approve / Suspend Institution | Denied | Denied | Denied | Recommend/Flag | **Allow** | Audit Hold | Denied | **Allow** *(admin w/ audit)* |
| Invite / Suspend Inst Members | `INSTITUTION_ADMIN` (Own) | Denied | Denied | Denied | Manage | Audit | Denied | **Allow** |
| Provision Officers / Designations | Denied | Denied | Denied | Denied | Denied | Denied | Denied | **Allow** *(Strict)* |
| Update Affiliation Scrutiny (`/admin/dashboard`) | Denied | Denied | **Allow** | **Allow** | **Allow** | Oversight Read | Denied | Oversight / Fallback |
| Register Primary FDR (`POST /api/fdr`) | **Allow** (Own Verified Inst) | Denied | Denied | Denied *(except backfill)* | Denied | Denied | Denied | Backfill Only (Audit) |
| Upload / Delete Private Vault Docs (`POST /documents`) | **Allow** (Own) | Denied (`403`) | Denied | **Allow** | Oversight Read | Oversight Read | Denied | Maintenance Audit |
| Download Doc / ELA Heatmap / Signed URL | **Allow** (Own) | **Allow** *(Assigned Only)* | Read Scoped | **Allow** | **Allow** | **Allow** | **Allow** *(Banking)* | Denied / Audit Exception |
| OCR Corrections & Visual Region Review (`forensic_write`) | Denied (`403`) | **Allow** *(Assigned Only)* | Denied | **Allow** | Denied | **Allow** *(Audit)* | Denied | Denied *(SoD)* |
| Resolve Risk Findings (`resolveRiskFinding`) | Denied (`403`) | Denied | Denied | **Allow** | **Allow** | **Allow** | Bank-Mismatch Only | Denied *(SoD)* |
| Assign Reviewer (`POST /assignments`) | Denied (`403`) | Denied | Denied | **Allow** | **Allow** | Denied | Denied | **Allow** |
| Confirm Manual Bank Lien (`isLienMarked`) | Denied (`403`) | Denied | Denied | **Allow** | **Allow** | Denied | **Allow** | Denied *(SoD)* |
| Execute Bank / SFMS Inquiry (`POST /verify-bank`) | Denied (`403`) | Denied | Denied | **Allow** | **Allow** | Denied | **Allow** | Denied *(SoD)* |
| Promote to Verified Register (`VERIFIED`) | Denied (`403`) | Denied | Denied | **Allow** *(Policy Gate)* | **Allow** *(Policy Gate)* | Revoke Only | Denied | Denied *(SoD)* |
| Submit FDR Renewal Petition (`PENDING`) | **Allow** (Own) | Denied | Denied | **Allow** *(On Behalf)* | Denied | Denied | Denied | Denied |
| Execute Renewal Replacement (`REPLACED_SUPERSEDED`) | Denied | Denied | Denied | **Allow** | **Allow** | Audit Hold | **Allow** | Denied *(SoD)* |
| Submit Release Petition (`SUBMITTED`) | **Allow** (Own) | Denied | Denied | Denied | Denied | Denied | Denied | Denied |
| Advance Petition (`UNDER_SCRUTINY` / `COMMITTEE_REVIEW` / `REJECTED`) | Denied (`403`) | Denied | Denied | **Allow** | **Allow** | **Allow** | Denied | Denied *(SoD)* |
| Authorize Release Approval (`APPROVED`) | Denied (`403`) | Denied | Denied | Denied (`403`) | **Allow** | **Allow** *(Co-sign)* | Denied (`403`) | **Denied (`403` by default SoD)** |
| Execute Release Disbursement (`DISBURSED` -> `RELEASED`) | Denied (`403`) | Denied | Denied | Denied (`403`) | **Denied (`403`)** | **Denied (`403`)** | **Allow** | **Denied (`403` by default SoD)** |
| View `SecurityAuditEvent` Telemetry | Denied | Denied | Denied | Denied | Read Summary | **Allow** | Denied | **Allow** |
| Export Scoped CSV / PDF Reports | **Allow** (Own) | Assigned Summary | **Allow** | **Allow** | **Allow** | **Allow** | **Allow** | **Allow** |

### 3.2 Mandatory Same-Actor & Cross-Stage Separation-of-Duties Rules

In addition to role checks, transactional services MUST enforce **actor-ID non-overlap rules** persisted via actor audit/event IDs:

1. **FDR Registration vs. Verification:** If an internal officer/admin registers or backfills an `FdrInstrument`, `verifierUserId !== createdByUserId`.
2. **Reviewer Conflict-of-Interest Exclusion:** `assignReviewerToInstrument()` MUST reject assigning any `reviewerId` who holds an `ACTIVE` or historical `UserInstitutionMembership` on `instrument.institutionId` (or is `institution.userId`).
3. **Human Verification vs. Scrutiny / Bank Verification:** While a `SCRUTINY_OFFICER` may prepare findings, moving `verificationState` to `VERIFIED` requires `evaluateVerifiedRegisterEligibility()` AND strictly excludes any AI actor flag (`initiatedByAiAutomation === false`).
4. **Release Approval vs. Disbursement Dual Control:** For any `FdrReleaseRequest`, `disbursedByUserId` (`DISBURSED`) MUST NOT equal `approvedByUserId` (`APPROVED`), and `approvedByUserId` SHOULD NOT equal `scrutinizedByUserId` (`COMMITTEE_REVIEW` submitter) unless single-officer emergency mode is explicitly enabled in non-production.
5. **No Silent `admin` Collapse:** In production (`NODE_ENV === "production"`), `User.role === "admin"` grants **Platform & Account Administration + Read Oversight**, NEVER bypassing `REGIONAL_DIRECTOR` approval or `FINANCE_BANK_LIAISON` disbursement. If an explicit single-admin local pilot/demo flag (`ALLOW_ADMIN_STATUTORY_FALLBACK="true"` — forbidden in production by `evaluateProductionReadiness()`) is enabled in local development, any statutory fallback MUST still fail if `approver === disburser` or record a `CRITICAL` `SecurityAuditEvent` (`SOD_ADMIN_FALLBACK_USED`).

---

## 4. Institution Membership Design (`UserInstitutionMembership`)

To replace single-owner `Institution.userId` locking without breaking backward compatibility, introduce `UserInstitutionMembership`:

### Membership Lifecycle & Invariants

```mermaid
flowchart LR
    Invite["Admin / Institution Admin Invite or Onboarding"] -->|"Created on onboarding"| Pending["PENDING"]
    Pending -->|"Admin / Director approval"| Active["ACTIVE\n(Effective window active:\nGrants access to institutionId)"]
    Active -->|"Disciplinary / Governance Hold"| Suspended["SUSPENDED\n(Access blocked even if legacy Institution.userId matches)"]
    Pending -->|"Rejected"| Revoked["REVOKED"]
    Active -->|"Removed / Role Terminated"| Revoked
    Suspended -->|"Reinstated"| Active
```

1. **Attributes:**
   - `id` (`UUID`), `userId -> users.id`, `institutionId -> institutions.id`
   - `membershipRole`: `INSTITUTIONAL_APPLICANT | INSTITUTION_ADMIN | INSTITUTION_NODAL_OFFICER | INSTITUTION_PRINCIPAL | INSTITUTION_FINANCE_OFFICER`
   - `status`: `PENDING | ACTIVE | SUSPENDED | REVOKED` (default `PENDING` on invite; `ACTIVE` when created atomically by verified onboarding/migration)
   - `isPrimary`: `Boolean @default(false)` — denotes the user's primary active institution context when an external trustee/officer manages multiple institutions under the same society/trust. At most **1** `ACTIVE` membership per `userId` may have `isPrimary = true` (enforced by SQL partial unique index).
   - `effectiveFrom`: `DateTime @default(now())`, `effectiveTo`: `DateTime?` (SQL CHECK `"effectiveTo" IS NULL OR "effectiveTo" > "effectiveFrom"`).
   - Governance Provenance: `invitedByUserId`, `approvedByUserId`, `approvedAt`, `revokedByUserId`, `revokedAt`, `statusReason`.
2. **Legacy `Institution.userId` Coexistence Rule:**
   - Retain `Institution.userId` unchanged on `institutions`.
   - Backfill every existing `Institution` row with an `ACTIVE`, `isPrimary = true`, `INSTITUTIONAL_APPLICANT` row in `user_institution_memberships`.
   - **Precedence Security Rule:** During session resolution (`login` & `verifySessionTokenDurable`), a user's `institutionIds` array is computed from `UserInstitutionMembership` where `status = 'ACTIVE'`, `effectiveFrom <= NOW()`, `(effectiveTo IS NULL OR effectiveTo > NOW())`, and `institution.verificationStatus NOT IN ('DEREGISTERED')`. Legacy `Institution.userId` fallback applies **only** if NO `UserInstitutionMembership` record exists for `(userId, institutionId)` — so a `SUSPENDED` or `REVOKED` membership row **cannot be bypassed** via legacy `Institution.userId`.
3. **Multi-Institution Tenant Isolation Rules:**
   - A trustee/society officer belonging to institutions `[Inst-A, Inst-B]` receives `institutionIds = [Inst-A, Inst-B]` in their server-verified `AuthContext`, while `activeInstitutionId` is resolved strictly from URL query `?institutionId=...` validated against `actor.institutionIds` (defaulting to the `isPrimary = true` membership).
   - Every read/write query targeting `Inst-C` (`Inst-C NOT IN actor.institutionIds`) rejects with HTTP `403` and logs `CROSS_TENANT_DENIED` to `SecurityAuditEvent`.
   - Cross-institution exports/sync for multi-college users aggregate ONLY `where: { institutionId: { in: actor.institutionIds } }` and NEVER accept unverified client institution IDs.

---

## 5. Institutional Identity Design

Extend `Institution` additively to establish regulatory provenance and unique identification without requiring optional statutory codes for nascent/unaffiliated applicants:

| Field Group | Proposed Columns | Constraints & Verification Policy |
|---|---|---|
| **Preserved Core** | `id`, `userId`, `name`, `trustName`, `landAreaAcres`, `createdAt`, `updatedAt` | Preserved intact for existing affiliation norms, seed compatibility, and FKs. |
| **Classification & Location** | `institutionType` (`InstitutionType @default(OTHER_TECHNICAL)`), `state` (`String?`), `district` (`String?`), `addressLine` (`String?`), `pincode` (`String?`), `trustRegistrationNo` (`String?`) | Mandatory in `POST /api/institutions` DTO validation (`state`, `district`, `trustName`, `name`); nullable at DB column level only for additive backfill safety on pre-existing rows. |
| **Optional Statutory IDs** | `aictePermanentId` (`String?`), `aisheCode` (`String?`) | **Conditional Validity:** Required only when onboarding declares existing AICTE/AISHE affiliation; null permitted for first-time `NEW_INSTITUTION` applicants. **Uniqueness:** Partial unique indexes (`WHERE "aictePermanentId" IS NOT NULL`, `WHERE "aisheCode" IS NOT NULL`) prevent two tenants claiming the same AICTE/AISHE ID while allowing multiple `NULL`s. Format sanity checked (`^[A-Za-z0-9-]{4,32}$`), never fabricated. |
| **Registered Contacts** | `registeredEmail` (`String?`), `registeredPhone` (`String?`) | Validated email/phone syntax at API boundary; normalized lowercase email. |
| **Status & Provenance** | `verificationStatus` (`InstitutionVerificationStatus @default(PENDING_VERIFICATION)`), `registrationProvenance` (`InstitutionRegistrationProvenance @default(APPLICANT_ONBOARDING)`), `verifiedAt`, `verifiedByUserId`, `suspendedAt`, `suspensionReason`, `version` (`Int @default(1)`) | New self-onboarded institutions start in `PENDING_VERIFICATION`. Only `REGIONAL_DIRECTOR` or `admin` can transition to `VERIFIED` or `SUSPENDED` / `DEREGISTERED` with optimistic concurrency (`version`) and chained `FdrAuditLog`. Primary FDR registration requires `verificationStatus = 'VERIFIED'` (unless `registrationProvenance = 'REGULATORY_BACKFILL'` by authorized admin/officer). |

---

## 6. Proposed Prisma Schema Changes (`prisma/schema.prisma` Target Specification)

*Note: Do not apply in Priority 1.5B.1. This specification defines exact models, enums, fields, indexes, and relations for Stage `1.5B.2`.*

### 6.1 New Enums (`7` Additive Enums — Keep Existing `8` Intact)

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

### 6.2 Target Relational Additions on Existing & New Models

```mermaid
erDiagram
    User ||--o{ Institution : "legacy owns (userId)"
    User ||--o{ UserInstitutionMembership : "holds memberships"
    Institution ||--o{ UserInstitutionMembership : "grants membership"
    User ||--o{ AuthSession : "maintains"
    User ||--o{ FdrAssignment : "reviewerUserId (optional FK)"
    Institution ||--o{ FdrInstrument : "pledges"
    FdrInstrument ||--o{ FdrRenewalRequest : "renews"
    FdrInstrument o|--o| FdrRenewalRequest : "replacementFdrId FK (1:1)"
```

1. **`User` (`users`) Additions:**
   - `displayName String?`
   - `accountStatus UserAccountStatus @default(ACTIVE)`
   - `regulatoryDesignation RegulatoryDesignation?`
   - Relations: `memberships UserInstitutionMembership[]`, `invitedMemberships UserInstitutionMembership[] @relation("MembershipInviter")`, `approvedMemberships UserInstitutionMembership[] @relation("MembershipApprover")`, `verifiedInstitutions Institution[] @relation("InstitutionVerifier")`
   - Index: `@@index([role, regulatoryDesignation])`, `@@index([accountStatus])`

2. **`Institution` (`institutions`) Additions:**
   - `institutionType InstitutionType @default(OTHER_TECHNICAL)`
   - `aictePermanentId String?`
   - `aisheCode String?`
   - `trustRegistrationNo String?`
   - `state String?`
   - `district String?`
   - `addressLine String?`
   - `pincode String?`
   - `registeredEmail String?`
   - `registeredPhone String?`
   - `verificationStatus InstitutionVerificationStatus @default(PENDING_VERIFICATION)`
   - `registrationProvenance InstitutionRegistrationProvenance @default(APPLICANT_ONBOARDING)`
   - `verifiedAt DateTime?`
   - `verifiedByUserId String?`
   - `verifiedBy User? @relation("InstitutionVerifier", fields: [verifiedByUserId], references: [id], onDelete: SetNull)`
   - `suspendedAt DateTime?`
   - `suspensionReason String?`
   - `version Int @default(1)`
   - Relation: `memberships UserInstitutionMembership[]`
   - Indexes: `@@index([verificationStatus])`, `@@index([state, district])` + SQL partial unique indexes for `aictePermanentId` and `aisheCode`.

3. **New Model `UserInstitutionMembership` (`user_institution_memberships`):**
   - `id String @id @default(uuid())`
   - `userId String` -> `@relation(fields: [userId], references: [id], onDelete: Cascade)`
   - `institutionId String` -> `@relation(fields: [institutionId], references: [id], onDelete: Cascade)`
   - `membershipRole InstitutionMembershipRole @default(INSTITUTION_NODAL_OFFICER)`
   - `status MembershipStatus @default(PENDING)`
   - `isPrimary Boolean @default(false)`
   - `effectiveFrom DateTime @default(now())`
   - `effectiveTo DateTime?`
   - `invitedByUserId String?` -> `@relation("MembershipInviter", fields: [invitedByUserId], references: [id], onDelete: SetNull)`
   - `approvedByUserId String?` -> `@relation("MembershipApprover", fields: [approvedByUserId], references: [id], onDelete: SetNull)`
   - `approvedAt DateTime?`
   - `revokedByUserId String?`
   - `revokedAt DateTime?`
   - `statusReason String?`
   - `createdAt DateTime @default(now())`
   - `updatedAt DateTime @updatedAt`
   - Constraints: `@@unique([userId, institutionId])`, `@@index([institutionId, status])`, `@@index([userId, status])` + SQL partial unique index on `("userId") WHERE "isPrimary" = true AND "status" = 'ACTIVE'`.

4. **`FdrRenewalRequest` (`fdr_renewal_requests`) FK Completion:**
   - Add relation to `replacementFdrId String?`:
     - `replacementFdr FdrInstrument? @relation("FdrRenewalReplacement", fields: [replacementFdrId], references: [id], onDelete: SetNull)`
     - And inverse `renewalSourceRequest FdrRenewalRequest? @relation("FdrRenewalReplacement")` on `FdrInstrument`.
     - Add SQL partial unique index `fdr_renewal_requests_replacementFdrId_unique_idx` (`WHERE "replacementFdrId" IS NOT NULL`).

5. **`AuthSession` (`auth_sessions`) Additions (Optional Safety Snapshot):**
   - `designationSnapshot String?`
   - Enables verifying both `roleSnapshot` and `designationSnapshot` on session revalidation alongside `sessionVersion` increments whenever a user's `regulatoryDesignation` or `accountStatus` changes.

6. **`FdrAssignment` (`fdr_assignments`) Reviewer Integrity Strategy:**
   - Keep existing `reviewerId String` column (no destructive rename/drop) and **do not** force a hard `FOREIGN KEY (reviewerId) REFERENCES users(id)` in `1.5B.2` until an orphan preflight confirms whether historical/shared DB rows contain non-`User` IDs like `"usr-officer-01"`. Instead, add nullable `reviewerUserId String?` referencing `users.id` (`onDelete: SetNull`) for verified user-linked assignments, backfilling wherever `EXISTS (SELECT 1 FROM users WHERE id = reviewerId)`.

---

## 7. Additive SQL Migration Specification (Target for Stage `1.5B.2`)

*Ordered sequence preserving all `16` historical migrations and existing production/test rows:*

1. **Pre-Migration Preflight Checks (Read-Only Assertions Inside Migration / Script):**
   - Verify no duplicate `(userId, id)` anomalies on `institutions`.
   - Verify zero dangling `fdr_renewal_requests."replacementFdrId"` values exist without matching `"fdr_instruments"."id"` (fail cleanly before adding FK rather than deleting data).
2. **Create `7` Additive `CREATE TYPE` Enums** (`UserAccountStatus`, `RegulatoryDesignation`, `InstitutionMembershipRole`, `MembershipStatus`, `InstitutionType`, `InstitutionVerificationStatus`, `InstitutionRegistrationProvenance`) wrapped idempotently cleanly for PostgreSQL.
3. **`ALTER TABLE "users" ADD COLUMN`:**
   - `"displayName" TEXT`, `"accountStatus" "UserAccountStatus" NOT NULL DEFAULT 'ACTIVE'`, `"regulatoryDesignation" "RegulatoryDesignation"`.
   - Deterministic safe backfill for existing rows:
     - `UPDATE "users" SET "regulatoryDesignation" = 'SYSTEM_ADMIN' WHERE "role" = 'admin' AND "regulatoryDesignation" IS NULL;`
     - `UPDATE "users" SET "regulatoryDesignation" = 'SCRUTINY_OFFICER' WHERE "role" = 'scrutiny_officer' AND "regulatoryDesignation" IS NULL;`
     - `UPDATE "users" SET "regulatoryDesignation" = 'EVC_FIELD_INSPECTOR' WHERE "role" = 'evc_inspector' AND "regulatoryDesignation" IS NULL;`
     - *(Note: `applicant` keeps `regulatoryDesignation = NULL`; NEVER auto-promote `applicant` to any regulatory designation!)*
   - Add CHECK constraint ensuring `applicant` users CANNOT hold a regulatory designation:
     `CHECK ("role" <> 'applicant' OR "regulatoryDesignation" IS NULL)`.
4. **`ALTER TABLE "institutions" ADD COLUMN`:**
   - Identity & metadata nullable/defaulted columns (`institutionType`, `aictePermanentId`, `aisheCode`, `trustRegistrationNo`, `state`, `district`, `addressLine`, `pincode`, `registeredEmail`, `registeredPhone`, `verificationStatus`, `registrationProvenance`, `verifiedAt`, `verifiedByUserId`, `suspendedAt`, `suspensionReason`, `version`).
   - Add FK `"institutions_verifiedByUserId_fkey"` (`ON DELETE SET NULL`).
   - Add partial unique indexes:
     - `CREATE UNIQUE INDEX "institutions_aictePermanentId_unique_idx" ON "institutions"("aictePermanentId") WHERE "aictePermanentId" IS NOT NULL;`
     - `CREATE UNIQUE INDEX "institutions_aisheCode_unique_idx" ON "institutions"("aisheCode") WHERE "aisheCode" IS NOT NULL;`
   - If existing legacy `institutions` rows exist in shared Supabase, mark them `"registrationProvenance" = 'LEGACY_MIGRATED'` and if they already own verified `FdrInstrument`s or `Application(currentStatus='verified')`, mark `verificationStatus = 'VERIFIED'`, else `'PENDING_VERIFICATION'`.
5. **`CREATE TABLE "user_institution_memberships"`:**
   - Foreign keys (`userId -> users.id CASCADE`, `institutionId -> institutions.id CASCADE`, `invitedByUserId/approvedByUserId -> users.id SET NULL`).
   - `UNIQUE ("userId", "institutionId")`.
   - Partial unique index `"user_institution_memberships_primary_active_idx"` on `("userId") WHERE "isPrimary" = true AND "status" = 'ACTIVE'`.
   - CHECK constraint `"user_institution_memberships_effective_window_chk"` (`"effectiveTo" IS NULL OR "effectiveTo" > "effectiveFrom"`).
   - **Idempotent Legacy Backfill:**
     Insert `INSTITUTIONAL_APPLICANT` (`ACTIVE`, `isPrimary = true` for first institution per user, `false` for subsequent ones) for every existing `(i."userId", i."id")` in `"institutions"` with `ON CONFLICT ("userId", "institutionId") DO NOTHING`.
6. **Add `FdrRenewalRequest` Foreign Key & Unique Index:**
   - `ALTER TABLE "fdr_renewal_requests" ADD CONSTRAINT "fdr_renewal_requests_replacementFdrId_fkey" FOREIGN KEY ("replacementFdrId") REFERENCES "fdr_instruments"("id") ON DELETE SET NULL ON UPDATE CASCADE;`
   - `CREATE UNIQUE INDEX "fdr_renewal_requests_replacementFdrId_unique_idx" ON "fdr_renewal_requests"("replacementFdrId") WHERE "replacementFdrId" IS NOT NULL;`
7. **Add `AuthSession.designationSnapshot` & Optional `FdrAssignment.reviewerUserId`:**
   - `ALTER TABLE "auth_sessions" ADD COLUMN "designationSnapshot" TEXT;`
   - `ALTER TABLE "fdr_assignments" ADD COLUMN "reviewerUserId" TEXT;` + FK to `users.id` (`SET NULL`) + backfill where `reviewerId` exists in `users.id`.
8. **Zero Destructive Drops:** Neither `"users"."role"` nor `"institutions"."userId"` nor `"fdr_assignments"."reviewerId"` is dropped or renamed.

---

## 8. Existing-Data Compatibility & Rollback Plan

1. **Local Database State (`127.0.0.1:5434/fdr_phase26_test`):** Currently contains `1` user (`local.admin@fdr-guardian.test`, `role = 'admin'`), `0` institutions, `0` FDRs, `0` documents, and `7` audit rows. Applying the additive migration upgrades `local.admin` non-destructively to `accountStatus = 'ACTIVE'`, `regulatoryDesignation = 'SYSTEM_ADMIN'`, preserving existing password hashes (`scrypt` v2), `sessionVersion`, and all audit log entries.
2. **Shared Supabase Compatibility (When Targeted Later):** Existing institutions owned by `applicant` accounts retain `Institution.userId` AND gain deterministic `ACTIVE` `INSTITUTIONAL_APPLICANT` membership rows. Existing `scrutiny_officer` / `evc_inspector` accounts receive `SCRUTINY_OFFICER` / `EVC_FIELD_INSPECTOR` designations without breaking active logins (after re-issuing cookies or updating session validation cleanly).
3. **Seed Script Alignment (`prisma/seed.ts`):** Update `prisma/seed.ts` from `@prisma/client` to Prisma 7 `src/generated/prisma/client.ts` + `PrismaPg`, explicitly populating `regulatoryDesignation` for seeded officers and matching `UserInstitutionMembership` rows alongside `Institution.userId`.
4. **Offline Auth Session Hardening Note:** Currently [session.ts](file:///c:/Users/Kishore/OneDrive/Desktop/SIH%202026/src/lib/auth/session.ts#L225-L227) returns un-revalidated `parsed` cookie data when DB is offline. During `1.5B.3` / `1.5C`, fail **closed** (HTTP `503 SERVICE_UNAVAILABLE` rather than silent role bypass) for all privileged mutation routes whenever PostgreSQL cannot confirm `accountStatus === 'ACTIVE'`, `regulatoryDesignation`, and active `UserInstitutionMembership`.
5. **Safe Rollback Strategy:** Every column/table/constraint added in Stage `1.5B.2` is purely additive (`NULL` / `DEFAULT`), so an emergency application-code rollback to prior commits leaves existing queries functional without requiring destructive table drops.

---

## 9. Authorization Compatibility Matrix (Legacy Policy -> Canonical Model)

Mapping every existing policy constant and hardcoded string across the codebase to the canonical `(User.role, regulatoryDesignation, membershipRole)` model:

| Existing Symbol / File | Legacy Role Values Accepted | Canonical Replacement Predicate | Compatibility Bridge & Defect Fixed |
|---|---|---|---|
| `CENTRAL_REGULATORY_ROLES` (`auth.ts:32-40`) | `admin`, `scrutiny_officer`, `evc_inspector`, `"Regulatory Scrutiny Officer"`, `"AICTE Regional Director"`, `"Central Audit Inspector"`, `"Finance & Bank Liaison Desk"` | `role === 'admin' \|\| (role === 'scrutiny_officer' && ['SCRUTINY_OFFICER','REGIONAL_DIRECTOR','CENTRAL_AUDIT_INSPECTOR','FINANCE_BANK_LIAISON'].includes(designation)) \|\| (role === 'evc_inspector' && designation === 'EVC_FIELD_INSPECTOR')` | Eliminates universal wildcard for `"ASSIGNED_REVIEWER"`; aligns `AuthContext.regulatoryDesignation` explicitly. |
| `REGULATORY_SCRUTINY_WRITE_ROLES` (`auth.ts:42-50`) | `...CENTRAL_REGULATORY_ROLES`, `"Scrutiny Officer"`, `"SCRUTINY_OFFICER"`, `"ADMIN"`, `"REVIEWER"`, `"reviewer"`, `"assigned_reviewer"` | `['SCRUTINY_OFFICER','CENTRAL_AUDIT_INSPECTOR'].includes(designation)` OR `(['ASSIGNED_REVIEWER'].includes(designation) && activeAssignmentExists)` | Removes duplicate casing aliases (`SCRUTINY_OFFICER`, `Scrutiny Officer`); restricts `admin` & `FINANCE_BANK_LIAISON` from tampering with forensic OCR/seal overrides. |
| `ASSIGNED_REVIEWER_ONLY_ROLES` (`documentAuthorization.ts:19-23`) | `"REVIEWER"`, `"reviewer"`, `"assigned_reviewer"` | `role === 'scrutiny_officer' && designation === 'ASSIGNED_REVIEWER'` | **Fixes Step 3 `403` deadlock:** `authorizeFdrDocumentAccess` checks active `FdrAssignment` *before* rejecting on institution ownership when `designation === 'ASSIGNED_REVIEWER'`. |
| `INSTITUTIONAL_USER_ROLES` (`auth.ts:52-60`) | `"applicant"`, `"Institution Nodal Officer"`, `"Institution Principal"`, `"Institution Admin"`, `"Institution Finance Officer"`, `"institution_admin"`, `"institution_officer"` | `role === 'applicant'` with active `UserInstitutionMembership` (`status === 'ACTIVE'`, `institutionId === targetInstitutionId`) | Persists exact institutional office via `InstitutionMembershipRole` instead of unpersistable display strings; suspends/revokes override legacy `Institution.userId`. |
| `HUMAN_VERIFICATION_APPROVAL_ROLES` (`lifecycleStateMachine.ts:68-73`) | `...CENTRAL_REGULATORY_ROLES`, `"Scrutiny Officer"`, `"SCRUTINY_OFFICER"`, `"ADMIN"` | `['SCRUTINY_OFFICER','REGIONAL_DIRECTOR','CENTRAL_AUDIT_INSPECTOR'].includes(designation)` *(plus actor != FDR registrant SoD check)* | Excludes `evc_inspector`, `ASSIGNED_REVIEWER`, `FINANCE_BANK_LIAISON`, and default `admin` unless break-glass enabled & audited. |
| `PRIVILEGED_RELEASE_ROLES` (`lifecycleStateMachine.ts:75-80`) & `transitionReleaseRequest()` (`lifecycleService.ts:1192-1204`) | `APPROVED`: `["AICTE Regional Director","Central Audit Inspector","admin"]`; `DISBURSED`: `["Finance & Bank Liaison Desk","admin"]` | - `APPROVED`: `['REGIONAL_DIRECTOR','CENTRAL_AUDIT_INSPECTOR'].includes(designation)`<br>- `DISBURSED`: `designation === 'FINANCE_BANK_LIAISON'`<br>- `RELEASED`/`FORFEITED_ENCASHED`: `['REGIONAL_DIRECTOR','FINANCE_BANK_LIAISON'].includes(designation)` + `approverUserId !== disburserUserId` | Ends silent `admin` collapse across both approval (`APPROVED`) and financial payout (`DISBURSED`); forces two real officer identities to complete end-to-end financial release. |
| `resolveRiskFinding` (`riskEngine.ts:989`) & `executeBankVerificationRequest` (`bankVerificationProvider.ts:198`) | 12 hardcoded mixed strings including `"AICTE Admin"`, `"Senior Bank Reviewer"` | Consume unified `canResolveRiskFindings(actor)` and `canInitiateBankVerification(actor)` from canonical `src/lib/fdr/auth.ts` | Eliminates drift between HTTP layer `auth.ts` checks and inner domain service checks. |

---

## 10. UI Identity, Header & Future Administration Specification

### 10.1 Replacement of Cosmetic Role Switcher (`Sidebar.tsx`, `TopHeader.tsx`, `AppShell.tsx`, `GlobalSearchModal.tsx`)

1. **Delete Cosmetic Mutator:** Remove `REGULATORY_ROLES` and the `"Switch"` Persona modal (`setRoleModalOpen`) from [Sidebar.tsx](file:///c:/Users/Kishore/OneDrive/Desktop/SIH%202026/src/components/shell/Sidebar.tsx#L34-L40), remove local `[currentRole, setCurrentRole]` mutation state from [AppShell.tsx](file:///c:/Users/Kishore/OneDrive/Desktop/SIH%202026/src/components/shell/AppShell.tsx#L69), and remove the `"Switch Scrutiny Officer Persona"` item from [GlobalSearchModal.tsx](file:///c:/Users/Kishore/OneDrive/Desktop/SIH%202026/src/components/shell/GlobalSearchModal.tsx#L131-L139).
2. **Real Server-Verified Identity Banner (`TopHeader.tsx` & `Sidebar.tsx` Footer):**
   - Extend SSR `currentUser` (`src/app/fdr/page.tsx`) and `GET /api/auth/me` to return `{ id, email, displayName, role, regulatoryDesignation, memberships: [{ institutionId, institutionName, membershipRole, isPrimary }], activeInstitutionId }`.
   - Render exact persisted identity in `TopHeader.tsx` & `Sidebar.tsx`:
     - Line 1: `displayName || email` (e.g., `local.admin@fdr-guardian.test`)
     - Line 2: Human-readable Designation or Membership Position (`System Administrator`, `AICTE Regional Director`, `Nodal Officer · <Institution Name>`) — eliminating the hardcoded `"Scrutiny Desk"` label at `TopHeader.tsx:303`.
3. **Institution Scope Switcher (Read-Scoped):**
   - Multi-institution external users (`memberships.length > 1`) get a clean header/sidebar dropdown listing **only** their active `memberships`, navigating to `/fdr?tab=...&institutionId=<selected>` (enforced server-side via `authorizeInstitutionAccess`).
   - Regulatory officers / admins get a clear `"Oversight Scope: All Institutions"` filter selector that filters dashboard telemetry without faking applicant permissions.
4. **Optional Admin Read-Only UI Inspection Mode (Non-RBAC):**
   - If kept exclusively for `userRole === "admin"`, relabel explicitly as **"UI Layout Preview (Read-Only)"**, restrict strictly to `admin`, lock all mutating buttons to read-only when active, display an unmistakable amber top banner (`VIEW PREVIEW ONLY — SERVER SESSION IS ADMIN; MUTATIONS LOCKED`), and never alter request payloads or cookies.

### 10.2 Future Institutional & Account Administration Screens (Spec for Stages `1.5C.1`–`1.5C.3`)

1. **Institution Onboarding & Affiliation Submission (`/fdr?tab=onboarding` or `/institutions/onboarding`):** Uses the refactored [ApplicationWizard.tsx](file:///c:/Users/Kishore/OneDrive/Desktop/SIH%202026/src/components/ApplicationWizard.tsx) capturing institution profile, optional `aictePermanentId`/`aisheCode`, state/district, contact email, facilities, faculty, and TER status -> atomic `POST /api/applications`.
2. **Institutional Registry & Verification Desk (`/admin/institutions`):** Regulatory table (`PENDING_VERIFICATION`, `VERIFIED`, `DEFICIENT`, `SUSPENDED`) with institution inspection, approve/suspend workflow actions, and audit log viewer.
3. **User, Designation & Membership Governance Console (`/admin/users`):**
   - `SYSTEM_ADMIN`: Create user accounts (`applicant`, `scrutiny_officer`, `evc_inspector`, `admin`), set/revoke `regulatoryDesignation`, suspend accounts (`revokeAllUserSessionsDurable`), and inspect `SecurityAuditEvent` denials.
   - `INSTITUTION_ADMIN` / `SYSTEM_ADMIN`: Invite/activate/suspend `UserInstitutionMembership` rows scoped per institution.
4. **User Self-Service Security Drawer (`/account` or TopHeader Profile Menu):** Exposes existing `POST /api/auth/change-password` (`currentPassword`, `newPassword`, strength feedback, global session revocation notice) and active session display.

---

## 11. Phased Implementation Roadmap (`1.5B.2` -> `1.5C.3`)

### Stage `1.5B.2` — Additive Schema and Authorization Migration
- **Target Models:** `User`, `Institution`, `UserInstitutionMembership`, `FdrRenewalRequest`, `FdrAssignment`, `AuthSession`, plus the `7` new enums in `prisma/schema.prisma`.
- **API / Service Boundaries:** None changed yet; prepare reviewed Prisma SQL migration under `prisma/migrations/` with preflight orphan checks, `7` enums, additive columns, partial unique indexes (`aictePermanentId`, `aisheCode`, `isPrimary`), `replacementFdrId` FK, and idempotent backfill of `regulatoryDesignation` and legacy `Institution.userId -> user_institution_memberships`.
- **Prerequisites:** Priority 1.5B.1 accepted; local PostgreSQL `fdr_phase26_test` cleanly backed up/verified at `16` prior migrations; zero synthetic test records.
- **Test Cases:** `npx prisma validate`, `npx prisma migrate deploy` on isolated local DB (`fdr_phase26_test`), verify idempotent backfill on `local.admin` (`SYSTEM_ADMIN`), constraint tests (`CHECK role <> 'applicant' OR regulatoryDesignation IS NULL`, duplicate non-null `aictePermanentId` rejection, two `isPrimary = true` active memberships rejection, `effectiveTo <= effectiveFrom` rejection, invalid `replacementFdrId` FK rejection).
- **Acceptance Criteria:** `17`th migration applied cleanly on `127.0.0.1:5434/fdr_phase26_test`; zero existing columns dropped; `npx prisma validate` exits `0`.

### Stage `1.5B.3` — Generated Client, Prisma Adapter & Canonical Auth Core Compatibility
- **Target Artifacts:** `src/generated/prisma/*` (`npx prisma generate`), `prisma/seed.ts` (migrate from `@prisma/client` to `src/generated/prisma/client.ts` + `@prisma/adapter-pg` `PrismaPg`), `src/lib/auth/session.ts`, `src/app/api/auth/login/route.ts`, `src/app/api/auth/me/route.ts`, `src/app/api/auth/refresh/route.ts`, `src/app/api/auth/change-password/route.ts`, `src/lib/fdr/auth.ts`, `src/lib/fdr/documentAuthorization.ts`, `src/lib/fdr/lifecycleStateMachine.ts`, `src/lib/fdr/lifecycleService.ts`, `src/lib/fdr/riskEngine.ts`, `src/lib/fdr/bankVerificationProvider.ts`.
- **Changes:**
  - Hydrate `AuthContext` with `regulatoryDesignation` and UNIONed `memberships` (suspended/revoked overrides legacy `Institution.userId`).
  - Fail closed on DB unavailability for auth mutations; check `designationSnapshot` & `accountStatus`.
  - Unify all 6 scattered role constants into canonical helper predicates in `src/lib/fdr/auth.ts` (`isGlobalRegulator`, `hasRegulatoryDesignation`, `canWriteForensics`, `canApproveVerifiedRegister`, `canApproveRelease`, `canDisburseRelease`).
  - Fix the Step 3 `ASSIGNED_REVIEWER` lockout in `documentAuthorization.ts` and enforce same-actor SoD invariants (`approver !== disburser`, `reviewerId` conflict check).
  - Clean `FdrControlRoom.tsx` / `FdrForensicWorkbench.tsx` / `EvidenceDiscrepancyWorkbench.tsx` hardcoded `"usr-officer-01"` / `"Dr. R. Ramanathan"` client strings and remove cosmetic role switching (`Sidebar.tsx`, `TopHeader.tsx`, `AppShell.tsx`, `GlobalSearchModal.tsx`).
- **Test Cases:** `npx tsc --noEmit`, `npm run lint` (`0` errors), `npm test` (unit + mocked), updated auth/RBAC/SoD security tests (`ASSIGNED_REVIEWER` allowed on assigned FDR & denied on unassigned FDR, `admin` denied default `APPROVED`/`DISBURSED` when SoD active, `SUSPENDED` membership overrides legacy `Institution.userId`, spoofed payload `officerRole` ignored).
- **Acceptance Criteria:** Zero legacy `@prisma/client` imports in `prisma/seed.ts` or `src/`; zero cosmetic role switchers altering headers; full `tsc` + `lint` + safe tests green.

### Stage `1.5C.1` — Institution Registration & Governance Verification API
- **Target Models:** `Institution`, `UserInstitutionMembership`, `FdrAuditLog`.
- **API Boundaries:**
  - `GET /api/institutions` (scoped by `actor.institutionIds` or oversight scope)
  - `POST /api/institutions` (authenticated institutional registration or admin-provisioned onboarding -> `PENDING_VERIFICATION`, optional partial-unique `aictePermanentId`/`aisheCode`, creates atomic `INSTITUTIONAL_APPLICANT` membership + chained `FdrAuditLog`)
  - `GET / PATCH /api/institutions/[institutionId]` (profile edits allowed only in `DRAFT`/`DEFICIENT`/`PENDING_VERIFICATION` by authorized members or `SYSTEM_ADMIN`)
  - `POST /api/institutions/[institutionId]/verification` (`REGIONAL_DIRECTOR` / `SYSTEM_ADMIN` -> transitions `PENDING_VERIFICATION -> VERIFIED | DEFICIENT | SUSPENDED | DEREGISTERED` with OCC `version` and chained `FdrAuditLog`)
- **Test Cases:** Duplicate `aictePermanentId`/`aisheCode` returns `409`; multiple `NULL` codes succeed; cross-tenant read/update returns `403`; applicant self-verifying own institution returns `403` + `PRIVILEGE_ESCALATION_DENIED`; OCC conflict returns `409`.
- **Acceptance Criteria:** Full integration tests passing against isolated `fdr_phase26_test`; ready dependency foundation for primary `POST /api/fdr` registration (`1.5D`).

### Stage `1.5C.2` — Membership Management & Officer Account Provisioning
- **Target Models:** `User`, `UserInstitutionMembership`, `AuthSession`, `RevokedSession`, `SecurityAuditEvent`, `FdrAuditLog`.
- **API Boundaries:**
  - `GET / POST /api/admin/users` (`SYSTEM_ADMIN` only -> creates accounts with `Role` + validated `RegulatoryDesignation`, `scrypt` v2 password hashing, strong password check)
  - `PATCH /api/admin/users/[userId]` (`SYSTEM_ADMIN` only -> updates `accountStatus`, `regulatoryDesignation` -> calls `revokeAllUserSessionsDurable` atomically!)
  - `GET / POST /api/institutions/[institutionId]/memberships` & `PATCH /api/institutions/[institutionId]/memberships/[membershipId]` (`SYSTEM_ADMIN` or `REGIONAL_DIRECTOR` or intra-institution `INSTITUTION_ADMIN` constrained strictly to institutional roles -> activates/suspends/sets primary membership + revokes target user sessions on suspension/revocation)
  - UI updates: Header active institution switcher + Account `Change Password` dialog calling `POST /api/auth/change-password`.
- **Test Cases:** Privilege escalation (`INSTITUTION_ADMIN` trying to grant `SCRUTINY_OFFICER` -> `403`); suspended member immediately blocked (`401`/`403`) on next API call despite pre-existing cookie and despite legacy `Institution.userId`; two officers on one institution co-access own FDRs cleanly while isolated from other institutions.
- **Acceptance Criteria:** Zero reliance on `provision-admin` after bootstrap; multi-user institutional & separated regulatory test accounts operational in isolated DB.

### Stage `1.5C.3` — Application Wizard Integration & Scrutiny Console Continuity
- **Target Models:** `Institution`, `Facility`, `Faculty`, `Application`, `UserInstitutionMembership`, `FdrAuditLog`.
- **API Boundaries & UI Integration:**
  - Refactor [ApplicationWizard.tsx](file:///c:/Users/Kishore/OneDrive/Desktop/SIH%202026/src/components/ApplicationWizard.tsx) out of hardcoded local state into a real authenticated submission flow (`POST /api/applications` — atomically creating or linking `Institution` + `Facility[]` + `Faculty[]` + `Application` + `FdrAuditLog` via `recordFdrAuditLogTx`).
  - Persist `inspectionItems` rubric JSON cleanly so `/admin/dashboard` ([DashboardClient.tsx](file:///c:/Users/Kishore/OneDrive/Desktop/SIH%202026/src/app/admin/dashboard/DashboardClient.tsx) + [actions.ts](file:///c:/Users/Kishore/OneDrive/Desktop/SIH%202026/src/app/admin/dashboard/actions.ts)) retains officer inspection notes across page reloads.
  - Add `/admin/dashboard` link cleanly to `NAV_ITEMS` ([navigation.ts](file:///c:/Users/Kishore/OneDrive/Desktop/SIH%202026/src/lib/navigation.ts)) gated to `EVC_FIELD_INSPECTOR` / `SCRUTINY_OFFICER` / `REGIONAL_DIRECTOR` / `admin` / `applicant`.
- **Test Cases:** End-to-end Playwright flow: Applicant authenticates -> submits `ApplicationWizard` -> Regulatory EVC Inspector scrutinizes on `/admin/dashboard` -> Institution becomes eligible for primary FDR onboarding in Priority 1.5D.
- **Acceptance Criteria:** `ApplicationWizard.tsx` no longer orphaned; institution affiliation lifecycle connected cleanly into `/admin/dashboard` and `/fdr` with full tenant isolation and chained audit lineage.
