# FDR Guardian AI — Priority 1.5B.3 Durable Runtime Governance, Authorization & Separation-of-Duties Integration Report

**Project:** SIH 2026 — SIH26265 (`FDR Guardian AI`)  
**Workspace:** `C:\Users\Kishore\OneDrive\Desktop\SIH 2026`  
**Git Branch:** `feature/fdr-ocr-ml`  
**Git HEAD Baseline:** `9b582d32554b5cd843bc9ff64d79cd1a57` (`1.5B.2.2` rehearsal baseline)  
**Prisma Toolchain:** `7.10.1` (`prisma7.config.ts`, `src/generated/prisma/client.ts`)  
**Target Local Database (Unmigrated Pre-Cutover):** `127.0.0.1:5434/fdr_phase26_test` (`16` applied migrations preserved)  
**Pending Coordinated Migration:** `20261220172500_phase06_governance_rbac_sod_schema` (**NOT applied in this stage**)  
**Final Acceptance Gate:** **PASS — APPLICATION RUNTIME READY FOR COORDINATED MIGRATION & CUTOVER**

---

## 1. Executive Summary

Priority 1.5B.3 completes the application runtime layer matching the schema and PostgreSQL trigger invariants previously rehearsed in Priority 1.5B.2.2 (`fdr_release_requests_governance_guard_trg`, `users_role_designation_consistency_chk`, partial membership uniqueness, and `RegulatoryJurisdictionScope` persistence).

All safety boundaries held:
- **No database mutations executed:** `prisma migrate`, `prisma db push`, `prisma/seed.ts`, Docker configuration, `.env*`, and shared Supabase remained untouched (`16` applied migrations preserved on `127.0.0.1:5434/fdr_phase26_test`).
- **Fail-closed authority resolution:** Offline cookie trust fallback on database outage has been eliminated; session verification returns `DATABASE_UNAVAILABLE` (`HTTP 503`) rather than trusting stale signed cookies, and revalidates `accountStatus`, `regulatoryDesignation`, `sessionVersion`, `tokenValidAfter`, active within-window `UserInstitutionMembership` rows, active `RegulatoryJurisdictionScope` rows, and active `FdrAssignment` scope against PostgreSQL.
- **Unconstrained `isRegulatoryOfficer` bypass removed:** Replaced wholesale with centralized capability, jurisdiction, assignment, conflict-of-interest, and pairwise Separation-of-Duties (SoD) policy evaluators in [`capabilities.ts`](file:///c:/Users/Kishore/OneDrive/Desktop/SIH%202026/src/lib/fdr/capabilities.ts).
- **UI aligned to server authority:** Cosmetic client-side role switching and hardcoded `"usr-officer*"` / `"x-user-*"` overrides have been removed across shell and FDR workbenches, and formal committee governance exception inputs are wired into [`ReleaseReadinessView.tsx`](file:///c:/Users/Kishore/OneDrive/Desktop/SIH%202026/src/components/fdr/ReleaseReadinessView.tsx).
- **Post-final-edit offline verification green:** `prisma validate` (0 errors), `tsc --noEmit` (0 errors), `eslint` (0 errors, 194 warnings), `npm run test:unit` (`358` passed, `0` failed), and `npm run test:mocked` (`473` passed, `0` failed, `1` explicit DB skip) all passed after the last code edit.

---

## 2. Preflight Baseline & Safety Boundaries

- **Branch & Commit:** Confirmed `feature/fdr-ocr-ml` at `HEAD` `9b582d32554b5cd843bc9ff64d79cd1a57`.
- **Prisma Client Preparation:** Executed `npx prisma generate --config prisma7.config.ts` (`Prisma Client 7.10.1` generated cleanly into `src/generated/prisma`).
- **Target Isolation:** `test:unit` and `test:mocked` executed strictly under isolated offline test environment configuration (`127.0.0.1:59999`), never touching `127.0.0.1:5434/fdr_phase26_test` or shared Supabase.
- **Migration Cutover Lock:** Pending migration [`migration.sql`](file:///c:/Users/Kishore/OneDrive/Desktop/SIH%202026/prisma/migrations/20261220172500_phase06_governance_rbac_sod_schema/migration.sql) remains un-applied to preserve staged rollout atomicity until application deployment cutover.

---

## 3. Canonical Five-Layer Governance & Capability Engine

Implemented centrally in [`src/lib/fdr/capabilities.ts`](file:///c:/Users/Kishore/OneDrive/Desktop/SIH%202026/src/lib/fdr/capabilities.ts):

### 3.1 Role-to-Designation Two-Valued Consistency (`validateRoleDesignationConsistency`)
Mirrors PostgreSQL `users_role_designation_consistency_chk` in application logic:
- `applicant` -> `regulatoryDesignation` MUST be `null` / `undefined`
- `admin` -> `regulatoryDesignation === "SYSTEM_ADMIN"`
- `evc_inspector` -> `regulatoryDesignation === "EVC_FIELD_INSPECTOR"`
- `scrutiny_officer` -> one of `SCRUTINY_OFFICER | REGIONAL_DIRECTOR | CENTRAL_AUDIT_INSPECTOR | FINANCE_BANK_LIAISON | ASSIGNED_REVIEWER`
- Ambiguous bare/legacy role strings are rejected cleanly on `authSource: "database"` and `authSource: "test_headers"` (`DISPLAY_ROLE_ALIAS_MAP` is restricted strictly to isolated `"inline_fixture"` unit test calls).

### 3.2 Fail-Closed Account Status Check (`resolveVerifiedIdentity`)
Requires valid `userId`, consistent `(role, regulatoryDesignation)`, and `accountStatus === "ACTIVE"`. Any `SUSPENDED`, `LOCKED`, or `PENDING_VERIFICATION` account is denied with `ACCOUNT_NOT_ACTIVE`.

---

## 4. Session Durability, Hydration & Security Audit Trail

### 4.1 Hardened Session Verification ([`src/lib/auth/session.ts`](file:///c:/Users/Kishore/OneDrive/Desktop/SIH%202026/src/lib/auth/session.ts))
- **`SESSION_USER_AUTHORITY_SELECT` & `hydrateSessionClaimsFromDbUser`:** Queries `accountStatus`, `regulatoryDesignation`, `displayName`, `sessionVersion`, `tokenValidAfter`, `institutions`, `memberships`, `jurisdictionScopes`, and `assignedFdrReviews` (`status = 'ACTIVE'`) directly from PostgreSQL on every verified session check.
- **`verifySessionTokenDurableResult` / `verifySessionTokenDurable`:** Eliminated signed-cookie trust when PostgreSQL is unavailable. Returns `{ status: "DATABASE_UNAVAILABLE" }` (`throw DatabaseUnavailableError`) when unreachable, and `{ status: "UNAUTHENTICATED" }` on invalid/revoked sessions, `accountStatus !== "ACTIVE"`, mismatched `(role, regulatoryDesignation)`, stale `sessionVersion` / `tokenValidAfter`, or stale `roleSnapshot` / `designationSnapshot`.
- **Governance Revocation Helpers:** Extended `createSessionDurable`, `rotateSessionDurable`, `changeUserPasswordAndRevokeSessions`, and `updateUserRoleAndRevokeSessions`, and added `updateUserAccountStatusAndRevokeSessions` and `revokeUserGovernanceSessions` (incrementing `sessionVersion`, updating `tokenValidAfter`, revoking active `AuthSession` rows, and recording `RevokedSession` + `SecurityAuditEvent`).

### 4.2 Bridge & Auth HTTP Mapping ([`src/lib/fdr/auth.ts`](file:///c:/Users/Kishore/OneDrive/Desktop/SIH%202026/src/lib/fdr/auth.ts), [`src/lib/auth/authHttpErrors.ts`](file:///c:/Users/Kishore/OneDrive/Desktop/SIH%202026/src/lib/auth/authHttpErrors.ts), [`src/lib/auth/securityAudit.ts`](file:///c:/Users/Kishore/OneDrive/Desktop/SIH%202026/src/lib/auth/securityAudit.ts))
- Added `requireApiAuth` and `resolveAuthContextResult` separating `HTTP 401` (`UNAUTHENTICATED`), `HTTP 403` (`Forbidden`), and `HTTP 503` (`DATABASE_UNAVAILABLE`).
- Fixed `resolveServerActionAuth` so `DatabaseUnavailableError` propagates instead of silently returning `null`.
- Added security audit event types: `ACCOUNT_STATUS_REVOCATION`, `MEMBERSHIP_CHANGE_REVOCATION`, `JURISDICTION_CHANGE_REVOCATION`, `JURISDICTION_DENIED`, `ASSIGNMENT_SCOPE_DENIED`, `SOD_VIOLATION`, and `COMMITTEE_EXCEPTION_APPROVED`.
- Updated ESM import specifiers (`"next/server.js"`) in `auth.ts` and `authHttpErrors.ts` for native Node `--experimental-strip-types` compatibility.

---

## 5. Auth Routes & Bootstrap Provisioning

Updated across:
- [`src/app/api/auth/login/route.ts`](file:///c:/Users/Kishore/OneDrive/Desktop/SIH%202026/src/app/api/auth/login/route.ts): Enforces `accountStatus === "ACTIVE"` and valid role/designation pair before issuing sessions; embeds live hydrated claims.
- [`src/app/api/auth/me/route.ts`](file:///c:/Users/Kishore/OneDrive/Desktop/SIH%202026/src/app/api/auth/me/route.ts): Returns live revalidated `regulatoryDesignation`, `accountStatus`, `activeMemberships`, `jurisdictionScopes`, and `assignedFdrIds` with `HTTP 503` when DB unavailable.
- [`src/app/api/auth/refresh/route.ts`](file:///c:/Users/Kishore/OneDrive/Desktop/SIH%202026/src/app/api/auth/refresh/route.ts): Uses fail-closed `verifySessionTokenDurableResult` and re-hydrates rotated claims from PostgreSQL.
- [`src/app/api/auth/provision-admin/route.ts`](file:///c:/Users/Kishore/OneDrive/Desktop/SIH%202026/src/app/api/auth/provision-admin/route.ts): Bootstraps the initial admin strictly with `role: "admin"`, `accountStatus: "ACTIVE"`, `regulatoryDesignation: "SYSTEM_ADMIN"`, an explicit `GLOBAL` `RegulatoryJurisdictionScope`, and a hash-chained `PROVISION_INITIAL_ADMINISTRATOR` `FdrAuditLog`.
- [`prisma/seed.ts`](file:///c:/Users/Kishore/OneDrive/Desktop/SIH%202026/prisma/seed.ts): Migrated to Prisma 7 `PrismaPg` (`pg.Pool`) and updated demo seed accounts with explicit `accountStatus`, `regulatoryDesignation`, `UserInstitutionMembership`, `RegulatoryJurisdictionScope`, and `createdByUserId` fixtures.

---

## 6. Institution Membership & Zero-Row Legacy Ownership Precedence

Enforced in `resolveActiveMembershipsForPrincipal` and `authorizeInstitutionAccess`:
- **Active window evaluation:** Only `status === "ACTIVE"` memberships with `effectiveFrom <= now` and (`effectiveTo === null` or `effectiveTo > now`) confer institution access.
- **Zero-row legacy ownership precedence:** If `hasAnyPersistedMemberships === true` OR any membership history row exists (including `REVOKED` or expired rows), fallback to legacy `Institution.userId` ownership is disabled (`legacyFallbackIds` is empty). Legacy ownership fallback applies exclusively when the user has zero persisted `UserInstitutionMembership` records.
- **Institution status boundaries:** `SUSPENDED` blocks `CREATE_FDR` and release `SUBMIT`; `DEREGISTERED` blocks all institutional write capabilities while preserving read access.
- **Sub-role boundaries:** `ADMINISTER_INSTITUTION` and `MANAGE_MEMBERSHIPS` require `INSTITUTION_ADMIN` or `INSTITUTION_NODAL_OFFICER`; `INSTITUTIONAL_APPLICANT` and `INSTITUTION_FINANCE_OFFICER` cannot administer memberships.

---

## 7. Regulatory Jurisdiction Scoping & Geo Matching

Enforced in `isJurisdictionScopeActive`, `matchesJurisdictionScope`, `buildJurisdictionInstitutionWhereClause`, and `resolveAuthorizedCommandCenterScope`:
- Active within-window `RegulatoryJurisdictionScope` rows (`status === "ACTIVE"`, `revokedAt === null`, `effectiveFrom <= now`, `effectiveTo === null || effectiveTo > now`) govern all regulatory views and mutations (`SCRUTINY_OFFICER`, `REGIONAL_DIRECTOR`, `CENTRAL_AUDIT_INSPECTOR`, `FINANCE_BANK_LIAISON`, `EVC_FIELD_INSPECTOR`, `SYSTEM_ADMIN`).
- **Fail-closed empty set:** Zero active scopes yield `JURISDICTION_DENIED` (`403`) on single-resource routes and `{ id: { in: [] } }` on collection queries.
- Supports exact matching across `GLOBAL`, `REGION` (`regionCode`), `STATE` (`state`), `DISTRICT` (`district` + optional `state`), and `INSTITUTION` (`institutionId`).

---

## 8. `ASSIGNED_REVIEWER` Scope, COI Blocking & Assignment Durability

- **Exact-FDR Boundary ([`src/lib/fdr/documentAuthorization.ts`](file:///c:/Users/Kishore/OneDrive/Desktop/SIH%202026/src/lib/fdr/documentAuthorization.ts), `capabilities.ts`):** `ASSIGNED_REVIEWER` is checked against active `FdrAssignment` rows **before** institution scope, denied wholesale institution enumeration (`ASSIGNMENT_SCOPE_DENIED`), restricted to assigned FDRs (`READ`, `FORENSIC_WRITE`, `RUN_PIPELINE`), blocked from sibling FDRs in the same institution, and blocked from `RESOLVE_FINDING`, `CONFIRM_LIEN`, `BANK_VERIFY`, `HUMAN_VERIFY`, and release actions.
- **Conflict-of-Interest Guard:** Any active `UserInstitutionMembership`, legacy ownership on `fdr.institutionId`, or `createdByUserId === userId` causes `SOD_VIOLATION` (`403`) even if assigned.
- **Durable Dual Persistence (`assignReviewerToInstrument` in [`src/lib/fdr/lifecycleService.ts`](file:///c:/Users/Kishore/OneDrive/Desktop/SIH%202026/src/lib/fdr/lifecycleService.ts)):** Validates actor designation (`SCRUTINY_OFFICER`, `REGIONAL_DIRECTOR`, `SYSTEM_ADMIN`) and jurisdiction up front, verifies target `User` in PostgreSQL (`ACTIVE`, non-applicant, valid role/designation pair, zero institution membership/ownership/creator COI), supersedes prior `ACTIVE` assignments, writes both `reviewerId` and `reviewerUserId`, and records a hash-chained `REVIEWER_ASSIGNED` audit event inside `prisma.$transaction`.

---

## 9. Separation-of-Duties (SoD) Matrix & Release Provenance

### 9.1 Segregation Boundaries
- **`SYSTEM_ADMIN` (`admin`) & `EVC_FIELD_INSPECTOR` (`evc_inspector`):** Explicitly segregated (`SOD_VIOLATION` / `CAPABILITY_DENIED`) from `BANK_VERIFY`, `HUMAN_VERIFY`, `MARK_DEFICIENT`, `REJECT`, `FORENSIC_WRITE`, `RUN_PIPELINE`, `RESOLVE_FINDING`, `SUBMIT_RENEWAL`, `CONFIRM_LIEN`, `DELETE_DOCUMENT`, and release lifecycle transitions (`UNDER_SCRUTINY`, `COMMITTEE_REVIEW`, `APPROVED`, `REJECTED`, `DISBURSED`).
- **Creator SoD:** `FdrInstrument.createdByUserId` is stamped atomically by `createFdrInstrumentAtomic` and `executeFdrRenewalReplacement` in [`src/lib/fdr/lifecycleStateMachine.ts`](file:///c:/Users/Kishore/OneDrive/Desktop/SIH%202026/src/lib/fdr/lifecycleStateMachine.ts). If `createdByUserId === actor.userId`, `evaluateVerifiedRegisterEligibility`, `executeVerificationTransition`, `authorizeVerificationAction`, and `resolveRiskFinding` reject self-verification and self-adjudication (`SOD_VIOLATION`).
- **`FINANCE_BANK_LIAISON`:** Authorized for `BANK_VERIFY`, `CONFIRM_LIEN`, resolving bank/lien findings (`BANK_LIEN_FINDING_CODES`), and treasury `DISBURSED` (never `APPROVED`, and denied `DISBURSED` if they scrutinized or approved the same petition).

### 9.2 Release Lifecycle Provenance & Committee Exception Path
Enforced across `authorizeReleaseAction`, `createReleaseRequestAtomic`, `transitionReleaseRequest`, and `/api/fdr/releases/[requestId]`:
- **Actor columns & immutability:** `submittedByUserId` + `governanceVersion = 2` on `SUBMIT`; `scrutinizedByUserId` + `scrutinizedAt` on `UNDER_SCRUTINY` / `COMMITTEE_REVIEW`; `approvedByUserId` + `approvedAt` on `APPROVED`; `rejectedByUserId` + `rejectedAt` on `REJECTED`; `disbursedByUserId` + `disbursedAt` on `DISBURSED`.
- **Fail-closed reads & transactional re-verification:** Removed `inMemoryReleaseRequestsVault` and silent DB catches (`findings = []` fallback removed; DB unavailability throws `DatabaseUnavailableError`); `transitionReleaseRequest` re-reads live `FdrReleaseRequest` + `FdrInstrument` provenance inside `prisma.$transaction`, verifies prior-stage `scrutinizedByUserId`/`scrutinizedAt` (for `APPROVED`) and `approvedByUserId`/`approvedAt` (for `DISBURSED`), enforces pairwise non-overlap (`submitter`, `scrutinizer`, `approver`, `disburser`), and checks optimistic `version`.
- **Committee exception (`scrutinizedByUserId === approver`):** Requires `REGIONAL_DIRECTOR` or `CENTRAL_AUDIT_INSPECTOR`, `committeeException === true`, `committeeReference` (`>= 3` chars) or `committeeQuorumIds` (`>= 1`), and `committeeExceptionJustification` (`>= 20` chars). When satisfied, atomically emits `RELEASE_COMMITTEE_EXCEPTION_APPROVED` + `RELEASE_REQUEST_APPROVED` inside `FdrAuditLog` and logs `COMMITTEE_EXCEPTION_APPROVED` in `SecurityAuditEvent`.
- **`RELEASED` Administrative Transition (`executeAdministrativeTransition`):** Restricted to `REGIONAL_DIRECTOR | CENTRAL_AUDIT_INSPECTOR | FINANCE_BANK_LIAISON`, requires valid `FdrReleaseRequest`, and rejects if `relReq.submittedByUserId === actor.userId`.

---

## 10. Server Actions, Pages & API Route Hardening Inventory

All server entrypoints were audited and updated to enforce fail-closed auth (`requireApiAuth` / `resolveServerActionAuth` propagation), institution/jurisdiction/assignment scoping, and SoD:
- **Sync & Exports:** [`src/app/api/fdr/sync/route.ts`](file:///c:/Users/Kishore/OneDrive/Desktop/SIH%202026/src/app/api/fdr/sync/route.ts) (`X-Cache: DISABLED`, `resolveAuthorizedCommandCenterScope`, designation/SoD gates on `POST`) and [`src/app/api/fdr/reports/export/route.ts`](file:///c:/Users/Kishore/OneDrive/Desktop/SIH%202026/src/app/api/fdr/reports/export/route.ts).
- **FDR Domain & Releases:** `/api/fdr/releases`, `/api/fdr/releases/[requestId]`, `/api/fdr/[fdrId]/assignments`, `/api/fdr/[fdrId]/findings`, `/api/fdr/[fdrId]/findings/[findingId]`, `/api/fdr/[fdrId]/lifecycle`, `/api/fdr/[fdrId]/verify-bank`.
- **Documents & 13 Forensic Endpoints:** `/api/fdr/[fdrId]/documents` and all `[documentId]` sub-routes (`access-url`, `barcodes`, `corrections`, `download`, `ela`, `ela/image`, `layout`, `metadata`, `ml-screening`, `ocr`, `pipeline`, `visual-regions`, `visual-regions/[regionId]`), cleanly separating `READ` (`"forensic"`) vs `FORENSIC_WRITE` (`"forensic_write"`) vs `RUN_PIPELINE` (`"run_pipeline"`) and preserving HTTP 503 on database outages.
- **Services & Server Actions:** [`src/lib/fdr/service.ts`](file:///c:/Users/Kishore/OneDrive/Desktop/SIH%202026/src/lib/fdr/service.ts) (client-supplied `officerId`/`officerName`/`officerRole` parameters ignored on server; fails closed on `getFdrRiskEvaluationServerAction`), [`src/lib/fdr/riskEngine.ts`](file:///c:/Users/Kishore/OneDrive/Desktop/SIH%202026/src/lib/fdr/riskEngine.ts), [`src/lib/fdr/bankVerificationProvider.ts`](file:///c:/Users/Kishore/OneDrive/Desktop/SIH%202026/src/lib/fdr/bankVerificationProvider.ts), [`src/app/admin/dashboard/actions.ts`](file:///c:/Users/Kishore/OneDrive/Desktop/SIH%202026/src/app/admin/dashboard/actions.ts) (enforces `REGIONAL_DIRECTOR | CENTRAL_AUDIT_INSPECTOR | EVC_FIELD_INSPECTOR` within jurisdiction; rejects `SYSTEM_ADMIN` and `applicant`), and [`src/app/fdr/page.tsx`](file:///c:/Users/Kishore/OneDrive/Desktop/SIH%202026/src/app/fdr/page.tsx) (surfaces `DATABASE_UNAVAILABLE` and `ACCESS_DENIED` states and passes verified `regulatoryDesignation` / `accountStatus`).

---

## 11. Sync Cache Security Decision

[`src/lib/fdr/syncCache.ts`](file:///c:/Users/Kishore/OneDrive/Desktop/SIH%202026/src/lib/fdr/syncCache.ts) has been **explicitly disabled**:
- `getCachedSyncResponse` always returns `null`; `setCachedSyncResponse` and `invalidateSyncCache` remain safe no-ops; `GET /api/fdr/sync` emits `X-Cache: DISABLED`.
- **Rationale:** Pre-1.5B.3 cache keys (`institutionId` / `__ALL__`) risked cross-principal and cross-jurisdiction leakage once `REGIONAL_DIRECTOR`, `EVC_FIELD_INSPECTOR`, `SCRUTINY_OFFICER`, and `ASSIGNED_REVIEWER` see differently filtered slices. Disabling the in-memory micro-cache eliminates stale/cross-tenant cache collision completely until a principal-and-jurisdiction-hashed cache key scheme is independently audited.

---

## 12. Frontend & UI Alignment

- **Removed Cosmetic Role Switching:** [`AppShell.tsx`](file:///c:/Users/Kishore/OneDrive/Desktop/SIH%202026/src/components/shell/AppShell.tsx), [`Sidebar.tsx`](file:///c:/Users/Kishore/OneDrive/Desktop/SIH%202026/src/components/shell/Sidebar.tsx), [`TopHeader.tsx`](file:///c:/Users/Kishore/OneDrive/Desktop/SIH%202026/src/components/shell/TopHeader.tsx), and [`GlobalSearchModal.tsx`](file:///c:/Users/Kishore/OneDrive/Desktop/SIH%202026/src/components/shell/GlobalSearchModal.tsx) no longer render `REGULATORY_ROLES` / `"Select Scrutiny Officer Persona"` / `"Switch"` buttons; the shell renders a read-only **Verified Session Identity** badge (`Locked`) displaying `${userRole} (${regulatoryDesignation})`.
- **Removed Forged Client Identity Overrides:** Removed hardcoded `"usr-officer*"`, `"Dr. R. Ramanathan"`, and forged `x-user-*` headers from [`ForensicDocumentViewer.tsx`](file:///c:/Users/Kishore/OneDrive/Desktop/SIH%202026/src/components/fdr/ForensicDocumentViewer.tsx) (`credentials: "same-origin"`), [`FdrControlRoom.tsx`](file:///c:/Users/Kishore/OneDrive/Desktop/SIH%202026/src/app/fdr/FdrControlRoom.tsx), [`FdrForensicWorkbench.tsx`](file:///c:/Users/Kishore/OneDrive/Desktop/SIH%202026/src/app/fdr/FdrForensicWorkbench.tsx), and [`EvidenceDiscrepancyWorkbench.tsx`](file:///c:/Users/Kishore/OneDrive/Desktop/SIH%202026/src/components/fdr/EvidenceDiscrepancyWorkbench.tsx); updated the Assign Reviewer modal in `FdrControlRoom.tsx` to accept an authentic DB reviewer User ID, display name, and statutory designation rather than hardcoded placeholder IDs.
- **Committee Exception Controls:** Added optional formal committee governance exception fields (`committeeException`, `committeeReference`, `committeeExceptionJustification >= 20` chars) to the `APPROVED` modal in [`ReleaseReadinessView.tsx`](file:///c:/Users/Kishore/OneDrive/Desktop/SIH%202026/src/components/fdr/ReleaseReadinessView.tsx) and extended [`ReleaseRequestDto`](file:///c:/Users/Kishore/OneDrive/Desktop/SIH%202026/src/lib/fdr/types.ts) with optional v2 actor/timestamp provenance fields.

---

## 13. Verification Suites, Legacy Updates & Prisma 7 Cleanup

### 13.1 New Priority 1.5B.3 Offline/Mocked Suite
Created [`src/lib/fdr/__tests__/runtimeGovernanceAndSod.test.ts`](file:///c:/Users/Kishore/OneDrive/Desktop/SIH%202026/src/lib/fdr/__tests__/runtimeGovernanceAndSod.test.ts) (11 comprehensive tests covering Section 13 invariants) and registered it in `MOCKED_SERVICE_TESTS` inside [`scripts/run-test-tier.mjs`](file:///c:/Users/Kishore/OneDrive/Desktop/SIH%202026/scripts/run-test-tier.mjs).

### 13.2 Pre-1.5B.3 Tests Updated to Enforce Strict Governance & Prisma 7 Typing
- **Prisma 7 & TypeScript migration (`@prisma/client` -> `src/generated/prisma/client` + `@prisma/adapter-pg`):** [`ocrRouteConfidenceStatus.test.ts`](file:///c:/Users/Kishore/OneDrive/Desktop/SIH%202026/src/lib/fdr/__tests__/ocrRouteConfidenceStatus.test.ts), [`stage2dPostgresRuntime.test.ts`](file:///c:/Users/Kishore/OneDrive/Desktop/SIH%202026/src/lib/fdr/__tests__/stage2dPostgresRuntime.test.ts), [`supabasePostgresIntegration.test.ts`](file:///c:/Users/Kishore/OneDrive/Desktop/SIH%202026/src/lib/fdr/__tests__/supabasePostgresIntegration.test.ts), and [`e2e/fdr.spec.ts`](file:///c:/Users/Kishore/OneDrive/Desktop/SIH%202026/e2e/fdr.spec.ts) (with `SCRUTINY_OFFICER` + `GLOBAL` jurisdiction fixture seeding).
- **Strict governance expectations (updated alongside added negative assertions):**
  - [`authentication.test.ts`](file:///c:/Users/Kishore/OneDrive/Desktop/SIH%202026/src/lib/auth/__tests__/authentication.test.ts), [`documentStorage.test.ts`](file:///c:/Users/Kishore/OneDrive/Desktop/SIH%202026/src/lib/fdr/__tests__/documentStorage.test.ts), [`pipelineValidation.test.ts`](file:///c:/Users/Kishore/OneDrive/Desktop/SIH%202026/src/lib/fdr/__tests__/pipelineValidation.test.ts), [`commandCenterQaAndReadiness.test.ts`](file:///c:/Users/Kishore/OneDrive/Desktop/SIH%202026/src/lib/fdr/__tests__/commandCenterQaAndReadiness.test.ts), and [`serviceConfidenceStatus.test.ts`](file:///c:/Users/Kishore/OneDrive/Desktop/SIH%202026/src/lib/fdr/__tests__/serviceConfidenceStatus.test.ts): Regulatory officer test fixtures updated to include canonical `scrutiny_officer` / `regulatoryDesignation` / active `GLOBAL` `jurisdictionScopes` while asserting that unscoped officers are denied (`JURISDICTION_DENIED`).
  - [`riskEngine.test.ts`](file:///c:/Users/Kishore/OneDrive/Desktop/SIH%202026/src/lib/fdr/__tests__/riskEngine.test.ts): Verified `"AICTE Admin"` is now blocked from resolving findings under SoD, while `"Central Audit Inspector"` succeeds cleanly.
  - [`fdrIntelligenceViews.test.ts`](file:///c:/Users/Kishore/OneDrive/Desktop/SIH%202026/src/lib/fdr/__tests__/fdrIntelligenceViews.test.ts): Added v2 release provenance (`submittedByUserId`, `scrutinizedByUserId`, `scrutinizedAt`), `user`/`membership`/`fdrAuditLog` tx stubs, and explicit assertion that `SYSTEM_ADMIN` (`admin`) is rejected by SoD on `APPROVED`.
  - [`stage4HttpIntegration.test.ts`](file:///c:/Users/Kishore/OneDrive/Desktop/SIH%202026/src/lib/fdr/__tests__/stage4HttpIntegration.test.ts): Supplied canonical `scrutiny_officer`, `SCRUTINY_OFFICER`, `GLOBAL` scope headers on HTTP test dispatches; simultaneously hardened `/api/fdr/[fdrId]/assignments` `POST` to enforce actor capability (`403`), validate request body (`400`), and convert raw driver connection errors to `HTTP 503`.
  - [`stage3AssignmentConflict.test.ts`](file:///c:/Users/Kishore/OneDrive/Desktop/SIH%202026/src/lib/fdr/__tests__/stage3AssignmentConflict.test.ts) & [`phase23Remediation.test.ts`](file:///c:/Users/Kishore/OneDrive/Desktop/SIH%202026/src/lib/fdr/__tests__/phase23Remediation.test.ts): Updated static source assertions to recognize `recordFdrAuditLogTx(tx, ...)` alongside `tx.fdrAuditLog.create`.

---

## 14. PostgreSQL Role Separation Design (Deployment & Production Cutover)

To prevent the live Next.js application runtime (`fdr_app`) from bypassing DDL ownership, ALTERing `fdr_release_requests_governance_guard_trg`, or truncating append-only audit chains (`fdr_audit_logs`, `security_audit_events`), production and staging databases should enforce role separation between migrations (`fdr_migrator`) and application runtime (`fdr_app`, shared by Next.js and the bounded background worker when connected directly with TLS `DATABASE_URL`):

```sql
-- Run once by PostgreSQL cluster superuser / Supabase owner prior to cutover
-- 1. Create dedicated non-superuser schema owner role for CI/CD migrations
CREATE ROLE fdr_migrator NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT;
CREATE ROLE fdr_app LOGIN PASSWORD '<STRONG_ROTATED_SECRET>' NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT;

-- 2. Lock down schema DDL creation so runtime fdr_app cannot create/alter triggers or tables
REVOKE CREATE ON SCHEMA public FROM PUBLIC;
REVOKE CREATE ON SCHEMA public FROM fdr_app;
GRANT USAGE ON SCHEMA public TO fdr_app;

-- 3. Transfer table/sequence/function ownership to fdr_migrator (run for existing objects)
-- ALTER TABLE ... OWNER TO fdr_migrator;

-- 4. Grant least-privilege runtime DML to fdr_app on domain & auth tables
GRANT SELECT, INSERT, UPDATE ON ALL TABLES IN SCHEMA public TO fdr_app;
-- Restrict DELETE strictly to ephemeral session/rate-limit/cleanup housekeeping tables:
REVOKE DELETE ON ALL TABLES IN SCHEMA public FROM fdr_app;
GRANT DELETE ON TABLE
  auth_sessions,
  auth_rate_limits,
  revoked_sessions,
  fdr_storage_cleanup_jobs
TO fdr_app;

-- 5. Preserve strictly append-only integrity for audit & security telemetry tables
REVOKE UPDATE, DELETE, TRUNCATE ON TABLE
  fdr_audit_logs,
  security_audit_events,
  fdr_verification_events
FROM fdr_app;

GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO fdr_app;
GRANT EXECUTE ON FUNCTION "fdr_release_requests_enforce_governance_write"() TO fdr_app;

-- 6. Default privileges for future migrations run under SET ROLE fdr_migrator
ALTER DEFAULT PRIVILEGES FOR ROLE fdr_migrator IN SCHEMA public
  GRANT SELECT, INSERT, UPDATE ON TABLES TO fdr_app;
ALTER DEFAULT PRIVILEGES FOR ROLE fdr_migrator IN SCHEMA public
  GRANT USAGE, SELECT ON SEQUENCES TO fdr_app;
```

*(Operational note: Background Python ML scripts invoked via Next.js workers carry zero database credentials and receive sanitized feature dictionaries only; all persistence commits go through authenticated Next.js / TypeScript worker connections running under `fdr_app`.)*

---

## 15. Coordinated Migration & Cutover Runbook (`1.5B.2` + `1.5B.3`)

Execute in **exact order** when promoting `1.5B.3` runtime and `20261220172500_phase06_governance_rbac_sod_schema` together against `127.0.0.1:5434/fdr_phase26_test` or staging/production PostgreSQL:

1. **Snapshot & Pre-flight Check:** Take a verified logical/volume snapshot (`pg_dump --format=custom`) and verify `npx prisma migrate status --config prisma7.config.ts` shows `16` applied migrations and `20261220172500_phase06_governance_rbac_sod_schema` pending.
2. **Maintenance Drain:** Stop/quiesce active application writers briefly so pre-1.5B.3 code cannot write `governanceVersion = 1` release petitions after trigger creation or query newly added columns before migration completes.
3. **Execute Migration as `fdr_migrator`:**
   `npx prisma migrate deploy --config prisma7.config.ts`
   Confirm `17` applied migrations, intact trigger `fdr_release_requests_governance_guard_trg`, valid `users_role_designation_consistency_chk`, and apply/verify `fdr_app` grants (§14 above).
4. **Verify Existing Account Backfill & Admin Jurisdictions:**
   Inspect `users`, `regulatory_jurisdiction_scopes`, `user_institution_memberships`, and `institutions` to verify:
   - Every existing `admin` has `regulatoryDesignation = 'SYSTEM_ADMIN'` and at least one `ACTIVE` `GLOBAL` row in `regulatory_jurisdiction_scopes`.
   - Every `scrutiny_officer` / `evc_inspector` has an intentional `regulatoryDesignation` and explicit active geo/institution scopes (`RegulatoryJurisdictionScope`) before sign-in (remember empty scopes = zero visibility).
   - Existing `local.admin@fdr-guardian.test` (or equivalent bootstrapped admin created prior to `1.5B.2`) receives an explicit `GLOBAL` `RegulatoryJurisdictionScope` row audited via `FdrAuditLog`.
5. **Deploy `1.5B.3` Application Build (`fdr_app`):** Start Next.js production/runtime build (`npm run build && npm run start`) using `fdr_app` runtime credentials (never `fdr_migrator`).
6. **Post-Cutover Smoke Verification (Against Migrated Disposable/Staging DB):**
   - Run `npm run test:local-db` (against disposable migrated DB) and targeted API smoke checks: `POST /api/auth/login` -> `GET /api/auth/me` -> `GET /api/fdr/sync` (`X-Cache: DISABLED`) -> negative checks (`SYSTEM_ADMIN` blocked on release `APPROVED`, `EVC_FIELD_INSPECTOR` blocked on `POST /api/fdr/sync`, unscoped officer sees empty portfolio).

---

## 16. Post-Final-Edit Verification Ledger & Scope Boundaries

All checks below ran cleanly **after the final repository code edit** (`TopHeader.tsx` & `service.ts` cleanup):

| Check Command | Outcome | Observed Result Summary |
|---|---|---|
| `npx prisma validate --config prisma7.config.ts` | **PASS** (exit `0`) | Schema at `prisma\schema.prisma` valid (`24` models, `7` enums) |
| `npx tsc --noEmit` | **PASS** (exit `0`) | `0` TypeScript errors across `src/`, `prisma/seed.ts`, and `e2e/fdr.spec.ts` |
| `npm run lint` | **PASS** (exit `0`) | `0` errors (`194` pre-existing / non-blocking warnings) |
| `npm run test:unit` | **PASS** (exit `0`) | `358` passed, `0` failed, `0` skipped (`78` suites) |
| `npm run test:mocked` | **PASS** (exit `0`) | `473` passed, `0` failed, `1` explicit DB skip in `pipelineValidation.test.ts` (`57` suites, including all `11` tests in `runtimeGovernanceAndSod.test.ts`) |
| `npm run test:local-db` / `test:supabase` / `test:e2e` | **NOT EXECUTED** | Intentionally withheld in `1.5B.3` because `127.0.0.1:5434/fdr_phase26_test` remains on `16` pre-cutover migrations and shared Supabase is off-limits |

*(Notice: Unmigrated `fdr_phase26_test` remains completely clean at `16` migrations; live PostgreSQL integration suites `durablePrivateStorage.test.ts`, `productionAuthSecurity.test.ts`, `lifecycleIntegrityAndTransactions.test.ts`, and `stage2dPostgresRuntime.test.ts` must be updated for v2 user/jurisdiction fixtures when executed post-cutover against the migrated `17`-migration database.)*
