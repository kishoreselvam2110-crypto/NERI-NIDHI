# FDR Guardian AI — Priority 1.5B.1.2
## Final Security Invariant Correction & Migration Authoring Gate

**Project:** FDR Guardian AI (`SIH 2026` — Problem Statement `SIH26265`)  
**Workspace:** `C:\Users\Kishore\OneDrive\Desktop\SIH 2026`  
**Branch / HEAD:** `feature/fdr-ocr-ml` @ `fc72a55`  
**Prisma Runtime / Generator:** Prisma `7.10.1` (`prisma-client` ESM -> `../src/generated/prisma`)  
**Target Architecture Under Review:** [FDR_GUARDIAN_AI_PRIORITY_1_5B_1_1_FINAL_GOVERNANCE_SPEC.md](file:///c:/Users/Kishore/OneDrive/Desktop/SIH%202026/docs/release/FDR_GUARDIAN_AI_PRIORITY_1_5B_1_1_FINAL_GOVERNANCE_SPEC.md)  
**Review Mode:** Strictly Read-Only Security Invariant & Pre-Migration Audit  
**Date:** December 18, 2026

---

## Executive Summary & Gate Outcome

This audit resolves the open PostgreSQL constraint, cache isolation, actor provenance, separation-of-duties (SoD), jurisdiction backfill, and capability-authorization defects identified ahead of Priority `1.5B.2`.

- **Architecture & Code Audit Findings:** Completed in full across schema, migrations, authentication, sync cache, lifecycle state machines, document authorization, admin server actions, API routes, and UI surfaces. Major defects uncovered and corrected here include:
  1. **Three-Valued Logic (`UNKNOWN`) NULL Loophole in `users_role_designation_consistency_chk`:** The `1.5B.1.1` `CHECK` constraint allowed `(admin, NULL)`, `(evc_inspector, NULL)`, and `(scrutiny_officer, NULL)` to pass PostgreSQL validation because `TRUE AND UNKNOWN` evaluates to `UNKNOWN`, which PostgreSQL `CHECK` constraints accept.
  2. **`syncCache` Cross-Principal Collision & Unwired Mutation Invalidations:** Only `POST /api/fdr/sync` and `POST /api/fdr/[fdrId]/documents` invoke `invalidateSyncCache()`, while all other write routes and privilege mutations leave stale cache entries; additionally `cacheKey` uses only `effectiveScope` / `"__ALL__"`.
  3. **Unintended `SetNull` Erasure on Accountable Governance FKs & Codebase `isRegulatoryOfficer` Wildcards:** `FdrInstrument.createdByUserId`, `FdrReleaseRequest` actor columns, `UserInstitutionMembership`, `RegulatoryJurisdictionScope.grantedByUserId`, `Institution.verifiedByUserId`, and `FdrAssignment.reviewerUserId` must use `onDelete: Restrict`; `isRegulatoryOfficer` currently grants global institution wildcard access (`GET /api/fdr/sync`, `GET /api/fdr/releases`, `GET /api/fdr/reports/export`, `src/app/fdr/page.tsx`, `/admin/dashboard/actions.ts`, `verifyFdrAccess`, and `documentAuthorization.ts`).
  4. **Silent Automatic `GLOBAL` Jurisdiction Backfill Rejected:** Existing `User` and `Institution` tables contain zero geographic/region columns (`state`, `district`, `regionCode`), so zero existing `scrutiny_officer` or `evc_inspector` accounts have defensible database authority for automatic `GLOBAL` scope.
- **Final Acceptance Gate Verdict:** **`BLOCKED`** — Live read-only confirmation of the authorized isolated PostgreSQL instance (`127.0.0.1:5434/fdr_phase26_test`) and live table row audit could not execute because the Docker Desktop daemon (`npipe:////./pipe/dockerDesktopLinuxEngine`) and PostgreSQL listener on `127.0.0.1:5434` were stopped (`ECONNREFUSED`) during this strictly read-only session (where modifying Docker or connecting to shared Supabase is prohibited).

---

## 1. Verified Baseline & Environment Identity

All repository, toolchain, and connectivity evidence below was observed directly during this session without mutating any project, schema, migration, `.env`, Docker, or database state:

| Verification Item | Observed Result | Evidence Source |
|---|---|---|
| **Git Branch & HEAD** | `feature/fdr-ocr-ml` @ `fc72a55` (`docs(release): define institutional identity, membership, and RBAC governance architecture`) | `git branch --show-current; git log -5 --oneline` |
| **Working-Tree Status** | `?? docs/release/FDR_GUARDIAN_AI_PRIORITY_1_5B_1_1_FINAL_GOVERNANCE_SPEC.md` (clean tracked tree; preserved untouched) | `git status --short` *(prior to creating this audit report)* |
| **Latest Committed `1.5B.1` Spec** | [FDR_GUARDIAN_AI_PRIORITY_1_5B_1_GOVERNANCE_DESIGN.md](file:///c:/Users/Kishore/OneDrive/Desktop/SIH%202026/docs/release/FDR_GUARDIAN_AI_PRIORITY_1_5B_1_GOVERNANCE_DESIGN.md) (`463` lines, committed at `fc72a55`) | File read & `git log -5` |
| **Prisma CLI & Client Versions** | `prisma: 7.10.1`, `@prisma/client: 7.10.1`, `@prisma/adapter-pg: 7.10.1`, `pg: 8.23.1`, Node `v24.13.0`, TypeScript `5.9.3` | [package.json](file:///c:/Users/Kishore/OneDrive/Desktop/SIH%202026/package.json), `npx prisma --version` |
| **Prisma 7 Config & Generator** | [prisma7.config.ts](file:///c:/Users/Kishore/OneDrive/Desktop/SIH%202026/prisma7.config.ts) (`schema: "prisma/schema.prisma"`, `migrations.path: "prisma/migrations"`, `migrations.seed: "node --experimental-strip-types prisma/seed.ts"`). [schema.prisma](file:///c:/Users/Kishore/OneDrive/Desktop/SIH%202026/prisma/schema.prisma#L3-L13): `provider = "prisma-client"`, `output = "../src/generated/prisma"`, `moduleFormat = "esm"`, `generatedFileExtension = "ts"`, `importFileExtension = "ts"`, `8` existing enums. | Direct file reads |
| **Repository Migration Count** | **`16`** migration directories (`20261027000000_init` through `20261207180000_phase05_forensic_pipeline_jobs`) | `Get-ChildItem prisma/migrations -Directory` |
| **`.env` Destination (Sanitized)** | `DATABASE_URL -> postgresql://db.djpyafebswcydvexdqzc.supabase.co:5432/postgres?sslmode=require`, `SUPABASE_URL -> https://djpyafebswcydvexdqzc.supabase.co:443/` **(shared Supabase — strictly NOT connected)** | Sanitized URL parser |
| **Node / Next.js Processes** | Port `3000` -> `ECONNREFUSED`; `2` host `node.exe` processes (`PID 6732`, `19952`) are not listening on `3000` or `5434` | `net.createConnection` probe + `netstat -ano` |
| **Docker Engine & Isolated DB (`127.0.0.1:5434/fdr_phase26_test`)** | `docker ps` -> failed to connect to `//./pipe/dockerDesktopLinuxEngine` and `//./pipe/docker_engine` (daemon stopped); TCP probe `127.0.0.1:5434` -> **`ECONNREFUSED`** | `docker ps` (unsandboxed) + TCP `5434` probe |

**Requirement 1 Gate Outcome:** Database connection attempts were strictly **aborted**. Neither `.env` (shared Supabase) nor unverified targets were queried, and isolated local `127.0.0.1:5434/fdr_phase26_test` could not be positively identified via live SQL `SELECT current_database()` because the Docker PostgreSQL service is offline.

---

## 2. Corrected PostgreSQL `CHECK` Constraint (`users_role_designation_consistency_chk`)

### 2.1 PostgreSQL Three-Valued Logic (`NULL` Loophole Proof)

In PostgreSQL, `CHECK (expr)` fails **only when `expr` evaluates to `FALSE`**. Any expression evaluating to **`TRUE` or `UNKNOWN` (`NULL`) is accepted**.

The `1.5B.1.1` predicate:
```sql
("role" = 'admin' AND "regulatoryDesignation" = 'SYSTEM_ADMIN')
```
fails when `"role" = 'admin'` and `"regulatoryDesignation" IS NULL`:
- `'admin' = 'applicant' AND NULL IS NULL` -> `FALSE AND TRUE` = `FALSE`
- `'admin' = 'admin' AND NULL = 'SYSTEM_ADMIN'` -> `TRUE AND UNKNOWN` = **`UNKNOWN`**
- `'admin' = 'evc_inspector' AND NULL = 'EVC_FIELD_INSPECTOR'` -> `FALSE AND UNKNOWN` = `FALSE`
- `'admin' = 'scrutiny_officer' AND NULL IN (...)` -> `FALSE AND UNKNOWN` = `FALSE`
- Combined `OR`: `FALSE OR UNKNOWN OR FALSE OR FALSE` = **`UNKNOWN` -> ACCEPTED BY POSTGRESQL!**

Identical `UNKNOWN` loopholes occur for `('evc_inspector', NULL)` and `('scrutiny_officer', NULL)`.

### 2.2 Corrected Strictly Two-Valued `CHECK` Expression

```sql
CONSTRAINT "users_role_designation_consistency_chk" CHECK (
  "role" IS NOT NULL AND (
    (
      "role" = 'applicant'::"Role"
      AND "regulatoryDesignation" IS NULL
    )
    OR (
      "role" = 'admin'::"Role"
      AND "regulatoryDesignation" IS NOT NULL
      AND "regulatoryDesignation" = 'SYSTEM_ADMIN'::"RegulatoryDesignation"
    )
    OR (
      "role" = 'evc_inspector'::"Role"
      AND "regulatoryDesignation" IS NOT NULL
      AND "regulatoryDesignation" = 'EVC_FIELD_INSPECTOR'::"RegulatoryDesignation"
    )
    OR (
      "role" = 'scrutiny_officer'::"Role"
      AND "regulatoryDesignation" IS NOT NULL
      AND "regulatoryDesignation" IN (
        'SCRUTINY_OFFICER'::"RegulatoryDesignation",
        'REGIONAL_DIRECTOR'::"RegulatoryDesignation",
        'CENTRAL_AUDIT_INSPECTOR'::"RegulatoryDesignation",
        'FINANCE_BANK_LIAISON'::"RegulatoryDesignation",
        'ASSIGNED_REVIEWER'::"RegulatoryDesignation"
      )
    )
  )
)
```

*(Why `IS NOT NULL` eliminates `UNKNOWN`: In SQL 3VL, `FALSE AND UNKNOWN` is **`FALSE`**. Whenever `"regulatoryDesignation"` is `NULL`, `"regulatoryDesignation" IS NOT NULL` evaluates to `FALSE`, forcing Branches 2, 3, and 4 to `FALSE` cleanly rather than `UNKNOWN`. Whenever `"role"` is `NULL`, `"role" IS NOT NULL` is `FALSE`, forcing the entire expression to `FALSE`.)*

### 2.3 Exhaustive Three-Valued Logic Truth Table

| `role` | `regulatoryDesignation` | Outer / Branch Evaluations (3VL) | Final `CHECK` Result | PostgreSQL Outcome |
|---|---|---|---|---|
| `applicant` | `NULL` | `TRUE AND (TRUE OR FALSE OR FALSE OR FALSE)` | **`TRUE`** | **ALLOW** |
| `applicant` | `SYSTEM_ADMIN` / `SCRUTINY_OFFICER` / any non-NULL | `TRUE AND (FALSE OR FALSE OR FALSE OR FALSE)` | **`FALSE`** | **REJECT (`23514`)** |
| `admin` | `SYSTEM_ADMIN` | `TRUE AND (FALSE OR TRUE OR FALSE OR FALSE)` | **`TRUE`** | **ALLOW** |
| `admin` | `NULL` | B1:`FALSE`; B2:`TRUE AND FALSE AND UNKNOWN = FALSE`; B3:`FALSE`; B4:`FALSE` | **`FALSE`** | **REJECT (`23514`)** |
| `admin` | `SCRUTINY_OFFICER` / `EVC_FIELD_INSPECTOR` / `REGIONAL_DIRECTOR` / etc. | `TRUE AND (FALSE OR FALSE OR FALSE OR FALSE)` | **`FALSE`** | **REJECT (`23514`)** |
| `evc_inspector` | `EVC_FIELD_INSPECTOR` | `TRUE AND (FALSE OR FALSE OR TRUE OR FALSE)` | **`TRUE`** | **ALLOW** |
| `evc_inspector` | `NULL` | B3:`TRUE AND FALSE AND UNKNOWN = FALSE`; all others `FALSE` | **`FALSE`** | **REJECT (`23514`)** |
| `evc_inspector` | `SYSTEM_ADMIN` / `SCRUTINY_OFFICER` / any other | `TRUE AND (FALSE OR FALSE OR FALSE OR FALSE)` | **`FALSE`** | **REJECT (`23514`)** |
| `scrutiny_officer` | `SCRUTINY_OFFICER` \| `REGIONAL_DIRECTOR` \| `CENTRAL_AUDIT_INSPECTOR` \| `FINANCE_BANK_LIAISON` \| `ASSIGNED_REVIEWER` | `TRUE AND (FALSE OR FALSE OR FALSE OR TRUE)` | **`TRUE`** | **ALLOW** |
| `scrutiny_officer` | `NULL` | B4:`TRUE AND FALSE AND UNKNOWN = FALSE`; all others `FALSE` | **`FALSE`** | **REJECT (`23514`)** |
| `scrutiny_officer` | `SYSTEM_ADMIN` | B4:`TRUE AND TRUE AND FALSE = FALSE`; B2:`FALSE` | **`FALSE`** | **REJECT (`23514`)** |
| `scrutiny_officer` | `EVC_FIELD_INSPECTOR` | B4:`TRUE AND TRUE AND FALSE = FALSE`; B3:`FALSE` | **`FALSE`** | **REJECT (`23514`)** |
| `NULL` (even if column altered) | Any (`NULL` or enum) | `"role" IS NOT NULL` = `FALSE`; `FALSE AND ... = FALSE` | **`FALSE`** | **REJECT (`23514`)** |
| Any future/unsupported `Role` enum value | Any (`NULL` or enum) | All 4 `"role" = ...` branches evaluate `FALSE` | **`FALSE`** | **REJECT (`23514`)** |

### 2.4 Negative SQL Verification Suite Specification *(Deferred — Do Not Execute Here)*

All negative tests below must run inside a rolled-back transaction (`BEGIN; ... ROLLBACK;`) during Stage `1.5B.2` verification on `127.0.0.1:5434/fdr_phase26_test` and assert SQLSTATE **`23514`** (`check_violation` on `users_role_designation_consistency_chk`):
1. `INSERT INTO "users" (id, email, password_hash, role, "regulatoryDesignation") VALUES (gen_random_uuid(), 'neg1@test.local', 'x', 'applicant', 'SCRUTINY_OFFICER')` -> expect `23514`.
2. `... ('neg2@test.local', 'x', 'applicant', 'SYSTEM_ADMIN')` -> expect `23514`.
3. `... ('neg3@test.local', 'x', 'admin', NULL)` -> expect `23514` *(NULL loophole closed)*.
4. `... ('neg4@test.local', 'x', 'admin', 'REGIONAL_DIRECTOR')` -> expect `23514`.
5. `... ('neg5@test.local', 'x', 'evc_inspector', NULL)` -> expect `23514` *(NULL loophole closed)*.
6. `... ('neg6@test.local', 'x', 'evc_inspector', 'SCRUTINY_OFFICER')` -> expect `23514`.
7. `... ('neg7@test.local', 'x', 'scrutiny_officer', NULL)` -> expect `23514` *(NULL loophole closed)*.
8. `... ('neg8@test.local', 'x', 'scrutiny_officer', 'SYSTEM_ADMIN')` -> expect `23514`.
9. `... ('neg9@test.local', 'x', 'scrutiny_officer', 'EVC_FIELD_INSPECTOR')` -> expect `23514`.
10. `UPDATE "users" SET "regulatoryDesignation" = NULL WHERE role = 'admin'` -> expect `23514`.
11. `UPDATE "users" SET role = 'applicant' WHERE role = 'scrutiny_officer' AND "regulatoryDesignation" IS NOT NULL` -> expect `23514`.

---

## 3. Sync-Cache Authorization Isolation Design

### 3.1 Verified Defects in Current Implementation

Inspection of [syncCache.ts](file:///c:/Users/Kishore/OneDrive/Desktop/SIH%202026/src/lib/fdr/syncCache.ts#L1-L32), [sync/route.ts](file:///c:/Users/Kishore/OneDrive/Desktop/SIH%202026/src/app/api/fdr/sync/route.ts#L40-L153), and [documents/route.ts](file:///c:/Users/Kishore/OneDrive/Desktop/SIH%202026/src/app/api/fdr/%5BfdrId%5D/documents/route.ts#L347-L372) confirms:
- **Collision Key Defect (`sync/route.ts:99-102`):** `cacheKey` is computed solely as sorted `effectiveScope.join(",")` or `"__ALL__"`.
- **Bypassed `syncPersistentAlerts()` on Cache Hit (`sync/route.ts:103-116`):** Any hit immediately returns `cachedPayload` before querying DB or reconciling alerts.
- **Incomplete Invalidation Coverage:** `invalidateSyncCache()` is currently invoked in **only two files**: `POST /api/fdr/sync` (`lines 278, 325, 366`) and `POST /api/fdr/[fdrId]/documents` (`lines 347, 372`). Releases, findings, bank verifications, assignments, OCR/visual forensic writes, Server Actions (`confirmBankLienAction`, `submitFdrRenewalAction`, `resolveRiskFindingServerAction`), password changes, and role updates (`updateUserRoleAndRevokeSessions`) **never invalidate `syncCache`**, and `syncCache` is process-local memory (not shared across multi-instance deployments).

### 3.2 Scenario-by-Scenario Assessment of Jurisdiction-Only Keys

A cache key built solely from `(role, designation, jurisdictionFingerprint, requestedInstitutionId)` **FAILS** isolation across multiple real scenarios:

| Scenario | Would Jurisdiction-Only Key Leak/Reuse Data? | Root Cause |
|---|---|---|
| **1. Two different `REGIONAL_DIRECTOR` accounts** | Yes if both hold `GLOBAL` or overlapping states while per-user data/audit/session differs; safe across disjoint `REGION`/`STATE` **only** if sorted canonical tuple sets differ. | Shares keys whenever jurisdiction tuples happen to overlap (`STATE:TN` vs `STATE:TN`). |
| **2. Two `EVC_FIELD_INSPECTOR` accounts with different institution scopes** | Yes if `"__ALL__"` or non-canonical jurisdiction strings are used, or if one inspector was also assigned specific `FdrAssignment` overrides or has a revoked membership. | Fails unless key explicitly hashes sorted `INSTITUTION` IDs + assignment set + principal ID. |
| **3. Two `ASSIGNED_REVIEWER` accounts with different FDR assignments** | **CRITICAL YES.** Two `ASSIGNED_REVIEWER`s share `{ role: scrutiny_officer, designation: ASSIGNED_REVIEWER, jurisdiction: [] }` and collide directly if both request unfiltered `/api/fdr/sync` or `?institutionId=X` where each is assigned *different* FDRs inside institution `X`. | Jurisdiction scopes are irrelevant to `ASSIGNED_REVIEWER`; scope depends strictly on `assignedFdrIds[]`. |
| **4. Two institution members with different active memberships** | **YES.** Member A (`[Inst-1, Inst-2]`) vs Member B (`[Inst-1]`) calling `/api/fdr/sync?institutionId=Inst-1` collide on `"Inst-1"`; moreover, member-specific permissions (e.g., `PRINCIPAL` vs revoked member) cannot safely share payload objects. | Shared `"Inst-1"` key omits `userId` and `sessionVersion`. |
| **5. User whose `role` or `regulatoryDesignation` changes** | **YES** (for up to `3000ms` TTL) if `sessionVersion` is omitted or invalidation fails across instances. | Key without `sessionVersion` cannot distinguish pre-change vs post-change responses. |
| **6. User whose membership or jurisdiction is revoked** | **YES** (for up to `3000ms` TTL) if cache is checked before live DB revalidation OR key omits `effectiveMembershipFingerprint` / `jurisdictionFingerprint` / `sessionVersion`. | Revocation mutates DB scope while prior key remains valid until TTL expiry. |

### 3.3 Corrected Preferred Cache Policy (`1.5B.3`)

**Preferred Production Policy: Do NOT share `/api/fdr/sync` responses across principals. Either disable in-memory sync caching completely (recommended default given the `30s` polling interval) OR strictly enforce the following principal-isolated micro-cache rules:**

1. **Mandatory Auth-First & Scope-Resolution Invariant:**
   Every request to `GET /api/fdr/sync` MUST first complete:
   - `resolveAuthContextDurable(req)` (returns `401` / `503` fail-closed),
   - Live calculation of `(effectiveInstitutionIds, effectiveAssignedFdrIds, authorizationDenied)` from persisted DB state (`User.accountStatus`, `User.regulatoryDesignation`, active within-window `UserInstitutionMembership`, active within-window `RegulatoryJurisdictionScope`, active `FdrAssignment`),
   - Explicit `authorizeInstitutionAccess` / `authorizeFdrAccess` check when `requestedInstitutionId` is supplied (`403` BEFORE cache lookup!).
2. **Principal-Isolated Cache Key Formula (Zero Shared Keys):**
   ```ts
   // SHA-256 hex digest over canonical sorted principal authorization envelope:
   buildSyncCacheKey({
     userId: auth.userId,
     sessionVersion: auth.sessionVersion,
     role: auth.userRole,
     regulatoryDesignation: auth.regulatoryDesignation ?? "NONE",
     membershipFingerprint: sha256(activeMembershipsSorted.map(m => `${m.institutionId}:${m.membershipRole}:${m.status}`).join("|")),
     jurisdictionFingerprint: sha256(activeJurisdictionScopesSorted.join("|")),
     assignmentFingerprint: sha256(assignedFdrIdsSorted.join("|")),
     requestedInstitutionId: requestedInstitutionId ?? "__SCOPED_DEFAULT__",
   })
   ```
   - Notice two distinct users **can never collide** because `userId` is hashed directly into the key.
   - Changing `sessionVersion`, `role`, `regulatoryDesignation`, active memberships, jurisdiction scopes, or active `FdrAssignment`s **immediately renders prior keys unmatchable** even before TTL expires or across restarts.
3. **Complete Cache Invalidation Matrix:**
   Call `invalidateSyncCacheForUser(userId)` / `invalidateSyncCacheForScope(institutionId)` (or `invalidateSyncCache()` per-instance) on **all** mutating endpoints and services, while documenting explicitly that multi-instance setups should disable local micro-caching or back it with a shared cache:

| Trigger Event | Module / Route | Required Cache Invalidation |
|---|---|---|
| Role / `regulatoryDesignation` / `accountStatus` change | `updateUserRoleAndRevokeSessions()` (`session.ts`), future `/api/admin/users/**` | `revokeAllUserSessionsDurable()` -> `sessionVersion++` + `invalidateSyncCacheForUser(userId)` |
| `sessionVersion` increment / password change | `changeUserPasswordAndRevokeSessions()`, `revokeAllUserSessionsDurable()` (`session.ts`) | `invalidateSyncCacheForUser(userId)` *(already changes key via `sessionVersion`)* |
| Membership approve / suspend / revoke / reactivate | Future `/api/institutions/*/memberships/**` (`1.5C`) | `revokeAllUserSessionsDurable()` *(on suspend/revoke/role edit)* + `invalidateSyncCacheForUser(userId)` + `invalidateSyncCache()` |
| Jurisdiction grant / suspend / revoke / expiry | Future `/api/admin/jurisdictions/**` (`1.5C`) | `revokeAllUserSessionsDurable()` + `invalidateSyncCacheForUser(userId)` |
| FDR reviewer assignment / close | `assignReviewerToInstrument()` (`lifecycleService.ts`), `POST /api/fdr/[fdrId]/assignments` | `invalidateSyncCache()` *(and target `reviewerUserId`)* |
| Document, finding, bank, renewal, release, alert mutations | `POST /documents`, `POST /sync`, `POST /releases/[id]`, `PATCH /findings/[id]`, `POST /verify-bank`, `service.ts` actions | `invalidateSyncCache()` on commit |

---

## 4. Immutable Financial Actor Provenance & Deletion Policy

### 4.1 Foreign-Key `onDelete` Audit & Mandatory `Restrict` Policy

To uphold statutory financial traceability, **no accountable actor user may be physically deleted while referenced by historical governance, financial, or scrutiny records**, and **zero new governance/financial actor links may silently degrade to `NULL` via `onDelete: SetNull` or vanish via `Cascade`**.

| Table (`Model`) | Column (`FK -> users.id`) | `1.5B.1.1` Spec | Corrected `1.5B.2` Policy | Justification |
|---|---|---|---|---|
| `fdr_instruments` | `createdByUserId` | `SetNull` | **`Restrict`** | Financial instrument creator attribution must never be silently nulled. Legacy pre-`1.5B.2` rows stay `NULL` (`legacy_unattributed`); `Restrict` blocks deleting any referenced non-null creator. |
| `fdr_release_requests` | `submittedByUserId` | `SetNull` | **`Restrict`** | Preserves maker accountability and prevents bypassing `submittedBy <> approvedBy` / `disbursedBy` SoD guards. |
| `fdr_release_requests` | `scrutinizedByUserId` | `SetNull` | **`Restrict`** | Preserves scrutiny accountability on committee release dossiers. |
| `fdr_release_requests` | `approvedByUserId` | `SetNull` | **`Restrict`** | **CRITICAL:** `SetNull` would erase the `approvedByUserId` side of `fdr_release_requests_sod_approver_disburser_chk` (`approvedBy <> disbursedBy`)! |
| `fdr_release_requests` | `disbursedByUserId` | `SetNull` | **`Restrict`** | Preserves treasury disburser identity and dual-control auditability. |
| `user_institution_memberships` | `userId` | `Cascade` *(implied)* | **`Restrict`** | Historical `ACTIVE`/`SUSPENDED`/`REVOKED` membership stints form statutory provenance for institutional filings; users must be suspended/revoked, never deleted. |
| `user_institution_memberships` | `invitedByUserId` | `SetNull` | **`Restrict`** | Preserves who onboarded/invited an institutional officer. |
| `user_institution_memberships` | `approvedByUserId` | `SetNull` | **`Restrict`** | Preserves who activated an institutional membership stint. |
| `user_institution_memberships` | `revokedByUserId` | `SetNull` | **`Restrict`** | Preserves who suspended/revoked an institutional officer. |
| `regulatory_jurisdiction_scopes` | `userId` | `Cascade` | **`Restrict`** | Preserves which regional/EVC officer held scope during past approvals; deactivate via `status = 'REVOKED'` + `effectiveTo`. |
| `regulatory_jurisdiction_scopes` | `grantedByUserId` | `SetNull` | **`Restrict`** | Preserves which `SYSTEM_ADMIN` delegated statutory jurisdiction (`NULL` only on historical audited exceptions if ever allowed). |
| `institutions` | `verifiedByUserId` | `SetNull` | **`Restrict`** | Preserves which regulator verified an institution (`PENDING_VERIFICATION -> VERIFIED`). |
| `fdr_assignments` | `reviewerUserId` | `SetNull` | **`Restrict`** | Preserves which assigned reviewer examined an instrument (`NULL` allowed ONLY for unmapped legacy `reviewerId` rows). |

**Existing Operational Auth Tables Preserved:** `auth_sessions.userId` (`Cascade` — ephemeral tokens) and `revoked_sessions.userId` (`SetNull` — legacy blocklist; `RevokedSession` retains `sessionId` unconditionally).

**User Deactivation Rule:** Users MUST NEVER be physically deleted in production (`accountStatus = 'SUSPENDED' | 'LOCKED'`, plus revoking all `AuthSession`s and setting open memberships `REVOKED` / jurisdiction scopes `REVOKED`). Unlinked actor-ID string columns (`FdrDocument.uploadedByUserId`, `DocumentFieldCorrection.correctedByUserId`, `DocumentVisualRegion.reviewedByUserId`, `FdrVerificationEvent.officerUserId`, `FdrBankVerificationRequest.requestedByUserId`, `FdrRiskFinding.resolvedByUserId`, `FdrAuditLog.actorId`) remain permanently attributable when `users` rows are immutable.

### 4.2 Existing Physical Deletion & Cascade Audit (Observed Codebase)

1. **HTTP `DELETE` Route Handlers (`src/app/api/**`):** **Zero (`0`)** out of `29` scanned route handlers export `DELETE`. No HTTP endpoint permits deleting users, institutions, FDRs, documents, findings, renewals, releases, or audit logs.
2. **Private Storage Blob Rollback (`src/lib/storage/fdrStorage.ts` & `POST /api/fdr/[fdrId]/documents`):**
   - `deleteDocument()` (`fdrStorage.ts:145`) is called ONLY by `cleanupUncommittedDocument()` (`fdrStorage.ts:477`) during DB rollback (`documents/route.ts:239, 328`) and by `reconcilePendingStorageCleanups()` (`fdrStorage.ts:585`), which queries `prisma.fdrDocument.findUnique({ where: { storageKey } })` first and refuses deletion whenever a committed document exists.
3. **Derived Analyzer Re-Run Deletions (`deleteMany`):**
   - `src/lib/fdr/barcodeAnalyzer.ts:936` (`documentBarcode.deleteMany` on re-analysis of same document)
   - `src/lib/fdr/elaAndLayoutAnalyzer.ts:1036` (`documentLayoutFinding.deleteMany` on re-analysis)
   - `src/lib/fdr/sealAndSignatureDetector.ts:461` (`documentVisualRegion.deleteMany` on re-analysis)
   - `src/lib/fdr/riskEngine.ts:830, 847` (`fdrRiskFinding.deleteMany` strictly filtered by `resolutionState: "OPEN", isResolved: false` so human-resolved/dismissed findings are preserved)
   - **Security Note for Future Hardening:** Re-running analysis replaces unreviewed `OPEN` findings cleanly, whereas resolved findings (`RESOLVED` / `DISMISSED`) and `DocumentFieldCorrection` audit trails are retained.
4. **Rate-Limit Table Cleanup (`src/lib/auth/rateLimiter.ts:164, 284`):** Deletes ephemeral `AuthRateLimit` throttle buckets on reset/expiry.
5. **Existing `schema.prisma` `Cascade` Risk Note:** Legacy FKs `Institution.userId`, `FdrInstrument.institutionId`, and child financial tables (`FdrDocument`, `FdrVerificationEvent`, `FdrBankVerificationRequest`, `FdrRenewalRequest`, `FdrReleaseRequest`, `FdrAssignment`) still use `onDelete: Cascade` (`schema.prisma:45, 170, 221, 425, 446, 481, 499, 604`) while `FdrAuditLog.fdrId` / `institutionId` use `SetNull`. Because zero production routes delete institutions/FDRs/users, tightening **all new governance/SoD actor FKs to `Restrict` in `1.5B.2`** blocks physical `DELETE FROM users` immediately without breaking existing `local-db` test cleanup scripts (`fdrInstrument.deleteMany` -> `institution.deleteMany` -> `user.deleteMany`), while scheduling legacy `FdrInstrument`/`Institution` `Cascade -> Restrict` audit separately.

---

## 5. Complete Release Separation-of-Duties (SoD) Matrix

### 5.1 All 6 Pairwise Actor Combinations (`FdrReleaseRequest`)

| Actor Combination (`User` A vs `User` B) | Classification | Rationale | Enforcement Mechanism |
|---|---|---|---|
| **1. Submitter vs. Scrutinizer** (`submittedByUserId` vs. `scrutinizedByUserId`) | **PROHIBITED** | Institution applicant/nodal maker must never scrutinize their own petition. | Distinct global roles (`applicant` vs `scrutiny_officer`) + active membership conflict block + PostgreSQL `CHECK` (`"submittedByUserId" IS NULL OR "scrutinizedByUserId" IS NULL OR "submittedByUserId" <> "scrutinizedByUserId"`) + tx guard. |
| **2. Submitter vs. Approver** (`submittedByUserId` vs. `approvedByUserId`) | **PROHIBITED** | Self-approval of statutory security deposit release violates institutional independence. | Distinct global roles (`REGIONAL_DIRECTOR`/`CENTRAL_AUDIT_INSPECTOR`) + PostgreSQL `CHECK` (`"submittedByUserId" IS NULL OR "approvedByUserId" IS NULL OR "submittedByUserId" <> "approvedByUserId"`) + tx guard. |
| **3. Submitter vs. Disburser** (`submittedByUserId` vs. `disbursedByUserId`) | **PROHIBITED** | Institution submitter cannot disburse their own pledged deposit. | Distinct roles (`FINANCE_BANK_LIAISON`) + PostgreSQL `CHECK` (`"submittedByUserId" IS NULL OR "disbursedByUserId" IS NULL OR "submittedByUserId" <> "disbursedByUserId"`) + tx guard. |
| **4. Scrutinizer vs. Approver** (`scrutinizedByUserId` vs. `approvedByUserId`) | **ALLOWED ONLY WITH EXPLICIT POLICY EXCEPTION** | Normally distinct scrutiny vs committee sign-off (`SCRUTINY_OFFICER` -> `REGIONAL_DIRECTOR`). Permitted **only** if a jurisdictional `REGIONAL_DIRECTOR` or `CENTRAL_AUDIT_INSPECTOR` executes an audited single-tier escalation/approval exception (never silently, never if also disburser). | **Application/Transactional Policy Gate (`$transaction` + `FdrAuditLog` reason >= 20 chars + exception flag)**; **NOT** hard-blocked at DB `CHECK` level so documented statutory exceptions remain feasible while disallowing `SCRUTINY_OFFICER` from `APPROVED`. |
| **5. Scrutinizer vs. Disburser** (`scrutinizedByUserId` vs. `disbursedByUserId`) | **PROHIBITED** | Officer who advances scrutiny to committee review must not control final bank disbursement. | Distinct designations (`SCRUTINY_OFFICER` vs `FINANCE_BANK_LIAISON`, single-designation invariant) + PostgreSQL `CHECK` (`"scrutinizedByUserId" IS NULL OR "disbursedByUserId" IS NULL OR "scrutinizedByUserId" <> "disbursedByUserId"`) + tx guard. |
| **6. Approver vs. Disburser** (`approvedByUserId` vs. `disbursedByUserId`) | **PROHIBITED** | **Core Dual-Control Boundary:** Release committee approver (`APPROVED`) must strictly never execute treasury disbursement (`DISBURSED` -> `RELEASED`). | **PostgreSQL `CHECK` (`NOT ("approvedByUserId" IS NOT NULL AND "disbursedByUserId" IS NOT NULL AND "approvedByUserId" = "disbursedByUserId")`)** + conditional `updateMany` (`approvedByUserId != actor.userId`) + designation segregation (`REGIONAL_DIRECTOR` vs `FINANCE_BANK_LIAISON`) + `admin` blocked in default SoD mode. |

### 5.2 Database `CHECK` Constraints vs. Transactional Workflow Guarantees

**Important Boundary:** PostgreSQL `CHECK` constraints operate strictly on **single-row field states at rest** and **CANNOT enforce a complete multi-stage workflow**. Specifically:

1. **Enforced by PostgreSQL Engine (`CHECK` + `FK` + Index in `1.5B.2`):**
   - Non-overlap on single `fdr_release_requests` row:
     ```sql
     CONSTRAINT "fdr_release_requests_sod_submitter_distinct_chk" CHECK (
       NOT ("submittedByUserId" IS NOT NULL AND "scrutinizedByUserId" IS NOT NULL AND "submittedByUserId" = "scrutinizedByUserId")
       AND NOT ("submittedByUserId" IS NOT NULL AND "approvedByUserId" IS NOT NULL AND "submittedByUserId" = "approvedByUserId")
       AND NOT ("submittedByUserId" IS NOT NULL AND "disbursedByUserId" IS NOT NULL AND "submittedByUserId" = "disbursedByUserId")
     ),
     CONSTRAINT "fdr_release_requests_sod_scrutinizer_disburser_chk" CHECK (
       NOT ("scrutinizedByUserId" IS NOT NULL AND "disbursedByUserId" IS NOT NULL AND "scrutinizedByUserId" = "disbursedByUserId")
     ),
     CONSTRAINT "fdr_release_requests_sod_approver_disburser_chk" CHECK (
       NOT ("approvedByUserId" IS NOT NULL AND "disbursedByUserId" IS NOT NULL AND "approvedByUserId" = "disbursedByUserId")
     )
     ```
     *(All 3 expressions use `NOT (a IS NOT NULL AND b IS NOT NULL AND a = b)` so they evaluate strictly two-valued to `TRUE` or `FALSE`, zero `UNKNOWN` cases.)*
2. **Enforced Exclusively by Interactive `$transaction` + Conditional `updateMany` (`1.5B.3` / `1.5E`):**
   - **Valid Stage Sequencing:** `SUBMITTED -> UNDER_SCRUTINY -> COMMITTEE_REVIEW -> APPROVED -> DISBURSED` (plus `REJECTED` from non-approved stages).
   - **Optimistic Concurrency & Idempotency:** Conditional `tx.fdrReleaseRequest.updateMany({ where: { id, status: expectedPriorStatus, version: expectedVersion, ...sodWhereClause }, data: { status: newStatus, version: { increment: 1 }, <stageActorField>: actor.userId, <stageTimestampField>: now } })` failing cleanly with `ConcurrencyConflictError` (`409`) when `count !== 1`.
   - **Authenticated Caller Authority & Live Jurisdiction:** Revalidates `actor.accountStatus === 'ACTIVE'`, exact required `regulatoryDesignation` (`SYSTEM_ADMIN` excluded from `APPROVED`/`DISBURSED`), and matching `RegulatoryJurisdictionScope` for `fdr.institution`.
   - **Cross-Table Readiness & SoD Invariants:** Checks `statutoryTenureCompleted`, `nocIssued`, zero unresolved `FdrRiskFinding`s (`findings` NEVER swallowed to `[]` as `lifecycleService.ts:1163` currently does!), non-suspended `Institution`, non-identity with `FdrInstrument.createdByUserId` / active institution membership, synchronized `FdrInstrument.administrativeState` update (`version` lock), and chained `recordFdrAuditLogTx()` commit in the exact same PostgreSQL transaction.

---

## 6. Conservative Jurisdiction Backfill Governance

### 6.1 Audit of Automatic `GLOBAL` Backfill & Existing Database Evidence

Inspecting [schema.prisma](file:///c:/Users/Kishore/OneDrive/Desktop/SIH%202026/prisma/schema.prisma#L26-L62) proves structurally:
- `users` stores ONLY `{ id, email, password_hash, role, tokenValidAfter, sessionVersion, createdAt, updatedAt }`.
- `institutions` stores ONLY `{ id, userId, name, trustName, landAreaAcres, createdAt, updatedAt }`.
- Neither table holds `state`, `district`, `regionCode`, jurisdictional appointment order metadata, or regional assignment mappings.
- `fdr_assignments` tracks individual FDR review allocations (`reviewerId`), not state/regional jurisdiction.
- **Anti-Inference Mandate:** Authority MUST NEVER be inferred from `email` (e.g., `officer@regulatory.gov.in` in [seed.ts](file:///c:/Users/Kishore/OneDrive/Desktop/SIH%202026/prisma/seed.ts#L10)), `role` string (`"scrutiny_officer"` / `"evc_inspector"`), `actorRole` text, or UI display labels.

### 6.2 Authority Determination Matrix for Existing Regulatory Accounts

| Account Category in Target DB (`users.role`) | Live DB Evidence Available Today (`127.0.0.1:5434` Offline -> Pending Check) | Established Authority Tier | Backfill Decision (`1.5B.2`) |
|---|---|---|---|
| Existing `admin` accounts *(local `fdr_phase26_test` reported `1` local admin in `1.5A`, currently unqueriable offline)* | Structural `Role.admin` -> technical admin class | System Technical Admin (`SYSTEM_ADMIN`) | Set `regulatoryDesignation = 'SYSTEM_ADMIN'`; zero automatic financial release authority (`APPROVED`/`DISBURSED` blocked in default SoD). |
| Any existing `scrutiny_officer` row | Zero `state`/`regionCode`/jurisdiction tables in pre-`1.5B.2` schema | **No defensible authority mapping** | Set `regulatoryDesignation = 'SCRUTINY_OFFICER'`; insert **ZERO** rows into `regulatory_jurisdiction_scopes` (no silent `GLOBAL` grant!). |
| Any existing `evc_inspector` row | Zero `state`/`regionCode`/inspection-region tables in pre-`1.5B.2` schema | **No defensible authority mapping** | Set `regulatoryDesignation = 'EVC_FIELD_INSPECTOR'`; insert **ZERO** rows into `regulatory_jurisdiction_scopes` (no silent `GLOBAL` grant!). |
| Any existing `applicant` row | `Institution.userId` ownership pointer only | Institutional Member (`INSTITUTIONAL_APPLICANT` per owned `Institution`) | Keep `regulatoryDesignation = NULL`; create `UserInstitutionMembership` (`INSTITUTIONAL_APPLICANT`, `ACTIVE`) per owned `Institution`. |

### 6.3 Access Limitation & Controlled Compatibility Exception Protocol

- **Default Post-`1.5B.2` Behavior (Zero Active Scope):** Any pre-existing `scrutiny_officer` or `evc_inspector` with zero rows in `regulatory_jurisdiction_scopes` resolves **empty institution scope (`[]`)** — receiving fail-closed HTTP `403 CROSS_TENANT_DENIED` on `/api/fdr/sync`, `/api/fdr/releases`, `/api/fdr/reports/export`, `/api/fdr/[fdrId]/*`, and `/admin/dashboard` until explicitly scoped by an authorized `SYSTEM_ADMIN` (exception: direct `FdrAssignment` access only when designated `ASSIGNED_REVIEWER`).
- **Explicit Compatibility Exception Protocol (Never Auto-Seeded in SQL Migration):**
  If operational continuity for a specific named pre-existing officer requires temporary cross-institution oversight before regional taxonomy assignment is complete:
  1. **Approval Evidence:** Requires explicit administrative action by a distinct authenticated `SYSTEM_ADMIN` (`actor.userId !== targetUserId`) referencing a documented authorization order/justification (`>= 15` chars).
  2. **Audit Trail:** Must record `SecurityAuditEvent` (`PRIVILEGE_CHANGE_REVOCATION` / `JURISDICTION_COMPATIBILITY_GRANTED`) AND chained `FdrAuditLog` storing `{ targetUserId, scopeType, justification, approvedByUserId, effectiveTo }`.
  3. **Mandatory Expiry / Review Date:** Temporary `GLOBAL` compatibility grants MUST persist a non-NULL `effectiveTo` capped to a short review window (e.g., `<= 14 days`, enforced at grant creation time and checked on every `verifySessionTokenDurable` query).
  4. **Revocation Mechanism:** Automatic query cutoff (`"effectiveTo" IS NULL OR "effectiveTo" > NOW()`), instant manual `status = 'REVOKED'` update by `SYSTEM_ADMIN`, mandatory `revokeAllUserSessionsDurable()` call on grant/revoke/expiry change, and immediate sync-cache invalidation.

---

## 7. Authorization Helper Replacement Matrix (`isRegulatoryOfficer` / `isAdmin` / Role-Set Removal)

### 7.1 Complete Verified Inventory of Broad Role Booleans & Duplicated Role Sets

Every production occurrence discovered across `src/` is accounted for below:

| File & Line(s) | Current Construct / Bug | Risk |
|---|---|---|
| [auth.ts](file:///c:/Users/Kishore/OneDrive/Desktop/SIH%202026/src/lib/fdr/auth.ts#L29-L60), [L88-L91](file:///c:/Users/Kishore/OneDrive/Desktop/SIH%202026/src/lib/fdr/auth.ts#L88-L91), [L319-L398](file:///c:/Users/Kishore/OneDrive/Desktop/SIH%202026/src/lib/fdr/auth.ts#L319-L398) | `AuthContext.isRegulatoryOfficer`, `CENTRAL_REGULATORY_ROLES`, `REGULATORY_SCRUTINY_WRITE_ROLES` (mixes `CENTRAL_REGULATORY_ROLES` + `"REVIEWER"`), `INSTITUTIONAL_USER_ROLES`, `verifyFdrAccess()` (`actor.isRegulatoryOfficer && CENTRAL_REGULATORY_ROLES.includes(...)` -> global pass), `authorizeRegulatoryPrivilege()`. | Grants `evc_inspector`, `admin`, and any regulatory officer universal cross-tenant wildcard access without jurisdiction checks. |
| [session.ts](file:///c:/Users/Kishore/OneDrive/Desktop/SIH%202026/src/lib/auth/session.ts#L15), [L297-L318](file:///c:/Users/Kishore/OneDrive/Desktop/SIH%202026/src/lib/auth/session.ts#L297-L318), [L668-L684](file:///c:/Users/Kishore/OneDrive/Desktop/SIH%202026/src/lib/auth/session.ts#L668-L684) | `SessionData.isRegulatoryOfficer`, two duplicated inline `regulatorySet` / `isRegulatoryOfficer` arrays, plus offline cookie fallback (`L225-227`, `L319-322`). | Omits `regulatoryDesignation`, `accountStatus`, `activeMemberships`, `jurisdictionScopes`, and `assignedFdrIds`; trusts stale cookies if DB offline. |
| [documentAuthorization.ts](file:///c:/Users/Kishore/OneDrive/Desktop/SIH%202026/src/lib/fdr/documentAuthorization.ts#L12-L23), [L52-L64](file:///c:/Users/Kishore/OneDrive/Desktop/SIH%202026/src/lib/fdr/documentAuthorization.ts#L52-L64), [L124-L166](file:///c:/Users/Kishore/OneDrive/Desktop/SIH%202026/src/lib/fdr/documentAuthorization.ts#L124-L166) | `REGULATORY_ADMIN_ROLES`, `ASSIGNED_REVIEWER_ONLY_ROLES`, `if (auth.isRegulatoryOfficer \|\| REGULATORY_ADMIN_ROLES.has(role)) return { ok: true }` (`L52`), `authorizeInstitutionAccess` called BEFORE `FdrAssignment` check (`L124`), `reviewerId: auth.userId` (`L152`). | Permits `evc_inspector`/`admin` to `upload`/`forensic_write` documents; deadlocks dedicated `ASSIGNED_REVIEWER`s with `403` before checking assignment! |
| [lifecycleStateMachine.ts](file:///c:/Users/Kishore/OneDrive/Desktop/SIH%202026/src/lib/fdr/lifecycleStateMachine.ts#L68-L80), [L323](file:///c:/Users/Kishore/OneDrive/Desktop/SIH%202026/src/lib/fdr/lifecycleStateMachine.ts#L323), [L462](file:///c:/Users/Kishore/OneDrive/Desktop/SIH%202026/src/lib/fdr/lifecycleStateMachine.ts#L462), [L490](file:///c:/Users/Kishore/OneDrive/Desktop/SIH%202026/src/lib/fdr/lifecycleStateMachine.ts#L490) | `HUMAN_VERIFICATION_APPROVAL_ROLES` (`...CENTRAL_REGULATORY_ROLES` + `"ADMIN"`), `PRIVILEGED_RELEASE_ROLES` (`...`, `"admin"`). | Lets `evc_inspector` & `admin` approve `VERIFIED` FDRs; lets `admin` execute `RELEASED` & `FORFEITED_ENCASHED`. |
| [lifecycleService.ts](file:///c:/Users/Kishore/OneDrive/Desktop/SIH%202026/src/lib/fdr/lifecycleService.ts#L84), [L1180-L1215](file:///c:/Users/Kishore/OneDrive/Desktop/SIH%202026/src/lib/fdr/lifecycleService.ts#L1180-L1215) | `assignReviewerToInstrument` (`L84`: `!isRegulatoryOfficer && userRole !== "admin"`), `transitionReleaseRequest` (`L1180-1215`: `!isRegulatoryOfficer && role !== "admin"`, inline `canApprove`/`canDisburse` including `"admin"`). | Lets `evc_inspector` assign reviewers or advance/reject release petitions; lets `"admin"` perform both `APPROVED` and `DISBURSED`. |
| [riskEngine.ts](file:///c:/Users/Kishore/OneDrive/Desktop/SIH%202026/src/lib/fdr/riskEngine.ts#L989-L1004) | Inline `authorizedRoles` array including `"AICTE Admin"`, `"Senior Bank Reviewer"`, `"evc_inspector"`, `"admin"`. | Permits `evc_inspector` and `admin` to resolve forensic findings; drifts from `CENTRAL_REGULATORY_ROLES`. |
| [bankVerificationProvider.ts](file:///c:/Users/Kishore/OneDrive/Desktop/SIH%202026/src/lib/fdr/bankVerificationProvider.ts#L198-L213) | Inline `authorizedRoles` array including `"AICTE Admin"`, `"Senior Bank Reviewer"`, `"evc_inspector"`, `"admin"`. | Permits `evc_inspector` and `admin` to execute bank verification inquiries. |
| [login/route.ts](file:///c:/Users/Kishore/OneDrive/Desktop/SIH%202026/src/app/api/auth/login/route.ts#L140), [me/route.ts](file:///c:/Users/Kishore/OneDrive/Desktop/SIH%202026/src/app/api/auth/me/route.ts#L35), [refresh/route.ts](file:///c:/Users/Kishore/OneDrive/Desktop/SIH%202026/src/app/api/auth/refresh/route.ts#L47) | Computes/serializes `isRegulatoryOfficer: CENTRAL_REGULATORY_ROLES.includes(user.role)` (`"scrutiny_officer"` / `"evc_inspector"` / `"admin"`). | Collapses distinct operational designations into one boolean on login/me/refresh responses. |
| [sync/route.ts](file:///c:/Users/Kishore/OneDrive/Desktop/SIH%202026/src/app/api/fdr/sync/route.ts#L42), [L71](file:///c:/Users/Kishore/OneDrive/Desktop/SIH%202026/src/app/api/fdr/sync/route.ts#L71), [L208](file:///c:/Users/Kishore/OneDrive/Desktop/SIH%202026/src/app/api/fdr/sync/route.ts#L208), [L335](file:///c:/Users/Kishore/OneDrive/Desktop/SIH%202026/src/app/api/fdr/sync/route.ts#L335) | `GET` branches on `!auth.isRegulatoryOfficer` (unfiltered `undefined` scope); `POST` uses `REGULATORY_SCRUTINY_WRITE_ROLES` and `!auth.isRegulatoryOfficer` on `RESOLVE_ALL_ALERTS`. | Any `scrutiny_officer`/`evc_inspector`/`admin` gets global view & alert resolution; `ASSIGNED_REVIEWER` passes `REGULATORY_SCRUTINY_WRITE_ROLES`. |
| [releases/route.ts](file:///c:/Users/Kishore/OneDrive/Desktop/SIH%202026/src/app/api/fdr/releases/route.ts#L33), [reports/export/route.ts](file:///c:/Users/Kishore/OneDrive/Desktop/SIH%202026/src/app/api/fdr/reports/export/route.ts#L25), [fdr/page.tsx](file:///c:/Users/Kishore/OneDrive/Desktop/SIH%202026/src/app/fdr/page.tsx#L73), [admin/dashboard/actions.ts](file:///c:/Users/Kishore/OneDrive/Desktop/SIH%202026/src/app/admin/dashboard/actions.ts#L118-L129) | Branch directly on `auth.isRegulatoryOfficer` (`where: undefined` / unfiltered `scope: undefined`) and `CENTRAL_REGULATORY_ROLES` / `REGULATORY_SCRUTINY_WRITE_ROLES`. | Unscoped global access to release petitions, CSV/PDF exports, SSR dashboard metrics, and affiliation applications without jurisdiction filtering. |
| [assignments/route.ts](file:///c:/Users/Kishore/OneDrive/Desktop/SIH%202026/src/app/api/fdr/%5BfdrId%5D/assignments/route.ts#L104), [findings/[findingId]/route.ts](file:///c:/Users/Kishore/OneDrive/Desktop/SIH%202026/src/app/api/fdr/%5BfdrId%5D/findings/%5BfindingId%5D/route.ts#L76), [verify-bank/route.ts](file:///c:/Users/Kishore/OneDrive/Desktop/SIH%202026/src/app/api/fdr/%5BfdrId%5D/verify-bank/route.ts#L94), [service.ts](file:///c:/Users/Kishore/OneDrive/Desktop/SIH%202026/src/lib/fdr/service.ts#L96-L107) | Calls `authorizeRegulatoryPrivilege(auth, CENTRAL_REGULATORY_ROLES)` or `REGULATORY_SCRUTINY_WRITE_ROLES`. | Allows `evc_inspector` and `admin` to assign reviewers, resolve findings, request bank checks, confirm liens, or write OCR corrections. |
| [FdrControlRoom.tsx](file:///c:/Users/Kishore/OneDrive/Desktop/SIH%202026/src/app/fdr/FdrControlRoom.tsx#L51), [Sidebar.tsx](file:///c:/Users/Kishore/OneDrive/Desktop/SIH%202026/src/components/shell/Sidebar.tsx#L34-L40), [TopHeader.tsx](file:///c:/Users/Kishore/OneDrive/Desktop/SIH%202026/src/components/shell/TopHeader.tsx#L286-L306) | UI tracks `isRegulatoryOfficer` prop, local React `currentRole` switcher (`Sidebar`), and hardcoded `"Scrutiny Desk"` subtitle. | Cosmetic UI persona switching diverges from server authority (read-only UI alignment scheduled for `1.5B.3`). |

### 7.2 Capability-Based Replacement Matrix (`1.5B.3` Authorization Helpers)

Every authorization branch MUST migrate away from `isRegulatoryOfficer`, `isAdmin`, `CENTRAL_REGULATORY_ROLES`, and duplicated arrays to a single server capability policy module (`src/lib/fdr/capabilities.ts` consumed by `auth.ts` & `documentAuthorization.ts`) requiring `auth.accountStatus === "ACTIVE"`:

| Capability Check | Permitted Identity (`User.role` + Layer C/D/E) | Explicit Tenant / Jurisdiction / SoD Enforcement | Explicit `ASSIGNED_REVIEWER` & `admin` Guard |
|---|---|---|---|
| **1. `authorizeInstitutionAccess(actor, instId)`** | `applicant` (`ACTIVE` within-window `UserInstitutionMembership`, or legacy `userId` ONLY if 0 membership rows exist); OR `SCRUTINY_OFFICER` / `REGIONAL_DIRECTOR` / `CENTRAL_AUDIT_INSPECTOR` / `FINANCE_BANK_LIAISON` / `EVC_FIELD_INSPECTOR` matching `RegulatoryJurisdictionScope`; OR `SYSTEM_ADMIN` (admin ops only). | `Institution.verificationStatus !== 'DEREGISTERED'` for write operations; zero matching jurisdiction rows = **`403 CROSS_TENANT_DENIED`**. | **`ASSIGNED_REVIEWER` ALWAYS DENIED (`403`)** on institution-wide endpoints (`/sync` institution totals, `/reports/export`, `/releases` list). |
| **2. `authorizeFdrAccess(actor, fdrId, op)`** | Authorizes via `authorizeInstitutionAccess(actor, fdr.institutionId)` for institution members & jurisdiction-scoped regulators; OR via `FdrAssignment` (`reviewerUserId = actor.userId AND status = 'ACTIVE'`) for `ASSIGNED_REVIEWER`. | Resolves `fdr.institutionId` first; checks `FdrAssignment` BEFORE rejecting non-institution `ASSIGNED_REVIEWER` (fixes `documentAuthorization.ts:124` lockout bug!). | `ASSIGNED_REVIEWER` restricted strictly to `{ FDR_READ, DOCUMENT_VIEW, DOCUMENT_DOWNLOAD, FORENSIC_READ, FORENSIC_WRITE }` on assigned `fdrId` only (`403` on all other ops/FDRs). |
| **3. `canPerformForensicWrite(actor, fdrId)`** | `SCRUTINY_OFFICER`, `CENTRAL_AUDIT_INSPECTOR` (in jurisdiction), or active `ASSIGNED_REVIEWER` on `fdrId`. | Requires non-member of `fdr.institutionId`. | `applicant`, `EVC_FIELD_INSPECTOR`, `FINANCE_BANK_LIAISON`, and `SYSTEM_ADMIN` (`admin`) **DENIED (`403`)**. |
| **4. `canVerifyInstrument(actor, fdr)`** | `SCRUTINY_OFFICER` or `REGIONAL_DIRECTOR` (in jurisdiction); `CENTRAL_AUDIT_INSPECTOR` may revoke (`VERIFIED -> DEFICIENT/REJECTED`) only. | Enforces `fdr.createdByUserId !== actor.userId` (if non-null) and `!isMemberOf(actor, fdr.institutionId)` + `evaluateVerifiedRegisterEligibility()`. | `applicant`, `ASSIGNED_REVIEWER`, `EVC_FIELD_INSPECTOR`, `FINANCE_BANK_LIAISON`, and `SYSTEM_ADMIN` **DENIED (`403`)**. |
| **5. `canApproveRelease(actor, relReq, fdr)`** | `REGIONAL_DIRECTOR` (or `CENTRAL_AUDIT_INSPECTOR` co-signatory) within jurisdiction. | Enforces `actor.userId !== relReq.submittedByUserId`, `!isMemberOf`, and transaction lock on `APPROVED`. | `SYSTEM_ADMIN` (`admin`), `FINANCE_BANK_LIAISON`, `SCRUTINY_OFFICER`, `ASSIGNED_REVIEWER`, `EVC_FIELD_INSPECTOR`, `applicant` **DENIED (`403`)**. |
| **6. `canDisburseRelease(actor, relReq, fdr)`** | `FINANCE_BANK_LIAISON` within jurisdiction. | Enforces `actor.userId !== relReq.approvedByUserId` (DB `CHECK` + tx), `!== relReq.submittedByUserId`, `!== relReq.scrutinizedByUserId`. | `REGIONAL_DIRECTOR`, `CENTRAL_AUDIT_INSPECTOR`, `SYSTEM_ADMIN` (`admin`), `SCRUTINY_OFFICER`, `ASSIGNED_REVIEWER`, `EVC_FIELD_INSPECTOR`, `applicant` **DENIED (`403`)**. |
| **7. `canAdministerMemberships(actor, instId, targetRole)`** | `SYSTEM_ADMIN`, `REGIONAL_DIRECTOR` (within jurisdiction), or active `INSTITUTION_ADMIN` on `instId`. | `INSTITUTION_ADMIN` capped strictly to `INSTITUTIONAL_*` roles on `instId`; cannot approve own invite or edit `User.role` / `regulatoryDesignation`. | Blocked for `INSTITUTIONAL_APPLICANT`, `NODAL_OFFICER`, `PRINCIPAL`, `FINANCE_OFFICER`, `ASSIGNED_REVIEWER`, `EVC_FIELD_INSPECTOR`. |
| **8. `canAdministerJurisdictions(actor)`** | Exclusively `SYSTEM_ADMIN` (`User.role === 'admin' && regulatoryDesignation === 'SYSTEM_ADMIN'`). | Enforces `actor.userId !== targetUserId` for compatibility/global exceptions + mandatory `SecurityAuditEvent` & `FdrAuditLog` + `effectiveTo` on temp exceptions. | Denied (`403 CRITICAL`) for every non-`SYSTEM_ADMIN` account. |

---

## 8. Additional Database Invariant Findings & Classification Matrix

Every invariant below is classified into one or more of: **(1) PostgreSQL CHECK / FK / Index**, **(2) Interactive Transaction**, **(3) Runtime Authorization**, **(4) Later Application Implementation**.

| # | Invariant & Technical Correction | Classification | Concrete SQL / Runtime Rule |
|---|---|---|---|
| **8.1** | **Jurisdiction Scope Completeness (`regulatory_jurisdiction_scopes`)** | **(1) DB `CHECK` & `FK`** + **(3) Runtime** + **(4) `1.5C` UI/API** | Correct `1.5B.1.1` to block empty/whitespace strings (`btrim(...) <> ''`), mutually exclude conflicting geographic columns per `scopeType`, and prevent `UNKNOWN` via `"scopeType" IS NOT NULL`:<br>• `GLOBAL`: `regionCode IS NULL AND state IS NULL AND district IS NULL AND institutionId IS NULL`<br>• `REGION`: `regionCode IS NOT NULL AND btrim(regionCode) <> '' AND state IS NULL AND district IS NULL AND institutionId IS NULL`<br>• `STATE`: `regionCode IS NULL AND state IS NOT NULL AND btrim(state) <> '' AND district IS NULL AND institutionId IS NULL`<br>• `DISTRICT`: `regionCode IS NULL AND state IS NOT NULL AND btrim(state) <> '' AND district IS NOT NULL AND btrim(district) <> '' AND institutionId IS NULL`<br>• `INSTITUTION`: `institutionId IS NOT NULL AND regionCode IS NULL AND state IS NULL AND district IS NULL`<br>+ `CHECK ("effectiveTo" IS NULL OR "effectiveTo" > "effectiveFrom")`. |
| **8.2** | **Membership Dates & Primary Membership (`user_institution_memberships`)** | **(1) DB `CHECK` & Partial Unique Index** + **(2) Transaction** + **(3) Runtime** | **(1)** `CHECK ("effectiveTo" IS NULL OR "effectiveTo" > "effectiveFrom")`; **`CHECK ("isPrimary" = false OR "status" = 'ACTIVE')`** *(prevents suspended/revoked row staying primary)*; `open_stint_unique_idx` (`ON ("userId", "institutionId") WHERE status IN ('PENDING','ACTIVE','SUSPENDED')`); `primary_active_unique_idx` (`ON ("userId") WHERE "isPrimary" = true AND "status" = 'ACTIVE'`).<br>**(2)** Switching primary institution clears old `isPrimary = false` inside same `$transaction`.<br>**(3)** Runtime query checks `"status" = 'ACTIVE' AND "effectiveFrom" <= NOW() AND ("effectiveTo" IS NULL OR "effectiveTo" > NOW())`. |
| **8.3** | **`accountStatus` Legacy Backfill (`users.accountStatus`)** | **(1) Column/Default** + **(3) Runtime (`1.5B.3`)** + **(4) `1.5C` Admin API** | **(1)** `accountStatus UserAccountStatus NOT NULL DEFAULT 'ACTIVE'`. Existing rows receive `'ACTIVE'` strictly as migration default because no legacy disable column exists.<br>**(3)** Fail-closed session check rejects `accountStatus !== 'ACTIVE'`; pre-existing officers retain `0` active jurisdictions (`[]` access). **(4)** Admin suspend/lock endpoints (`1.5C`) revoke sessions atomically. |
| **8.4** | **Legacy `FdrAssignment.reviewerId` -> `reviewerUserId` Resolution** | **(1) Migration Backfill + FK (`Restrict`) + Index** + **(3) Runtime (`1.5B.3`)** + **(4) Write Validation** | **(1)** Conservative deterministic backfill ONLY on exact primary-key match (`UPDATE fdr_assignments a SET "reviewerUserId" = u.id FROM users u WHERE a."reviewerUserId" IS NULL AND a."reviewerId" = u.id`). Unmatched legacy strings (`"usr-officer-01"`, names) remain `reviewerUserId = NULL` — **never fabricated** — and logged for `SYSTEM_ADMIN` triage.<br>**(3)** Runtime `ASSIGNED_REVIEWER` authorization matches strictly `reviewerUserId = actor.userId` (never bare string `reviewerId`). **(4)** `assignReviewerToInstrument` validates target `User` in DB and requires `reviewerUserId` non-null on new writes. |
| **8.5** | **Institution Legacy Ownership Precedence (`Institution.userId`)** | **(1) Migration Backfill** + **(2) Tx (`1.5C`)** + **(3) Runtime (`1.5B.3`)** | **(1)** Pre-`1.5B.2` institutions backfill one `UserInstitutionMembership` (`INSTITUTIONAL_APPLICANT`, `ACTIVE`, `isPrimary = true` on oldest row per `userId`).<br>**(3)** Runtime resolver permits legacy `Institution.userId` **STRICTLY ONLY when zero rows exist** in `user_institution_memberships` for `(userId, institutionId)`; any `PENDING`/`SUSPENDED`/`REVOKED` membership row overrides legacy ownership with `403`. **(2)/(4)** Stage `1.5C` onboarding creates `Institution` + initial `UserInstitutionMembership` in one transaction. |
| **8.6** | **Replacement FDR Unique Index & `Restrict` FK (`FdrRenewalRequest.replacementFdrId`)** | **(1) Partial Unique Index + `Restrict` FK** + **(2) Transaction** | **(1)** `fdr_renewal_requests_replacementFdrId_unique_idx` (`WHERE "replacementFdrId" IS NOT NULL`) + `FOREIGN KEY ("replacementFdrId") REFERENCES "fdr_instruments"("id") ON DELETE RESTRICT`. Preflight SQL verifies 0 dangling IDs and 0 duplicates beforehand.<br>**(2)** `assertNoReplacementCycle()` N-hop loop check + `REPLACED_SUPERSEDED` update remain transactional (single-row SQL checks only catch direct self-loops). |
| **8.7** | **New FDR Creator Provenance (`FdrInstrument.createdByUserId`)** | **(1) Column + `Restrict` FK + Index** + **(2) Transaction** + **(4) `1.5B.3` / `1.5D` Write Paths** | **(1)** Nullable `createdByUserId` (`onDelete: Restrict`) + `@@index([createdByUserId])` preserves historical unattributed rows (`NULL`, never fabricated).<br>**(2)/(4)** `executeFdrRenewalReplacement()` (`1.5B.3`) and primary `POST /api/fdr` (`1.5D`) mandate non-NULL `createdByUserId = actor.userId` atomically inside `$transaction` (verified by automated integration assertions that new `FdrInstrument`s never commit with `createdByUserId IS NULL`). |

---

## 9. Exact Remaining Blockers

1. **Docker Desktop & Isolated PostgreSQL Runtime Offline (`127.0.0.1:5434/fdr_phase26_test`):**
   - Attempting read-only verification against `127.0.0.1:5434` returned `ECONNREFUSED`, and `docker ps` failed to reach Docker Desktop (`//./pipe/dockerDesktopLinuxEngine` and `//./pipe/docker_engine` unavailable). Because Requirement 0 prohibits starting or modifying Docker containers/networks and connecting to shared Supabase, the following live DB evidence is **missing**:
     - Read-only `SELECT current_database(), current_schema(), version()` proving active connection to `fdr_phase26_test`.
     - Live count and checksum status of `_prisma_migrations` (`16` expected applied on `fdr_phase26_test`).
     - Read-only preflight row counts and non-secret inspection of existing `users` (`id`, `role`), `institutions`, `fdr_assignments` (`reviewerId` resolvability), and `fdr_renewal_requests` (`replacementFdrId` integrity) in `fdr_phase26_test`.
2. **Pre-Deployment Shared Supabase Read-Only Preflight (Out-of-Bounds for `1.5B.1.2`):**
   - Prior to deploying any future `1.5B.2` migration against shared Supabase (`db.djpyafebswcydvexdqzc.supabase.co:5432`, strictly untouched in this phase), those same read-only SQL preflight assertions (role integrity, existing `scrutiny_officer`/`evc_inspector` inventory, `reviewerId` UUID resolvability, and `replacementFdrId` FK cleanliness) must be run separately on Supabase to document any legacy string `reviewerId`s or unverified legacy institutions before deployment.

---

## 10. Final Migration Readiness Verdict

### **VERDICT: `BLOCKED`**

**Gate Assessment Summary:**
- **Resolved in Specification (Code & SQL Design Complete):**
  - `users_role_designation_consistency_chk` three-valued `NULL` loophole closed (strictly two-valued `{TRUE, FALSE}`).
  - Principal-specific `/api/fdr/sync` cache isolation & mutation invalidation matrix defined (preferred policy: disable shared sync cache).
  - Immutable financial actor provenance (`onDelete: Restrict` across all `User` actor FKs + user soft-suspension + verified `0` HTTP `DELETE` endpoints) defined.
  - Complete 6-pair `FdrReleaseRequest` SoD matrix separating PostgreSQL `CHECK` from interactive `$transaction` invariants defined.
  - Conservative zero-auto-`GLOBAL` jurisdiction backfill & temporary compatibility exception governance defined.
  - Exhaustive codebase inventory of `isRegulatoryOfficer`, `isAdmin`, and 6+ duplicated role sets mapped to 8 explicit capability helpers isolating `ASSIGNED_REVIEWER` and `admin`.
  - Additive, backward-compatible migration invariants (`regulatory_jurisdiction_scopes`, `user_institution_memberships`, `accountStatus`, `reviewerUserId`, `Institution.userId` precedence, `replacementFdrId`, `createdByUserId`) classified and corrected.
- **Blocking Missing Evidence (Unblocking Requirement):**
  - Start Docker Desktop / restore container `fdr-phase26-postgres-v2` on `127.0.0.1:5434` outside this read-only audit, then run read-only SQL verification (`SELECT current_database()`, `_prisma_migrations` = `16`, and live row inspection of `users`, `institutions`, `fdr_assignments`, `fdr_renewal_requests` on `fdr_phase26_test`).
  - Once that live read-only DB confirmation succeeds with zero unapproved blocking anomalies, **Priority `1.5B.2` (`schema.prisma` + additive SQL migration authoring) may begin immediately**.
