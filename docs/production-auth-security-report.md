# PHASE 03 — PRODUCTION AUTHENTICATION AND AUTHORIZATION HARDENING REPORT

**Project:** FDR Guardian AI — SIH 2026 (`SIH26265`)  
**Workspace:** `C:\Users\Kishore\OneDrive\Desktop\SIH 2026`  
**Phase Status:** **COMPLETED & LIVE VERIFIED** — Multi-instance PostgreSQL session revocation, session rotation, password/privilege revocation, durable rate limiting, centralized authorization enforcement, and Server Action / API route lockdown verified against live Supabase PostgreSQL and Next.js production build.

---

## 1. Executive Summary & Preserved Accounts

All authentication and authorization hardening was implemented additively without breaking existing login credentials, roles, or institutional links. Existing PostgreSQL accounts verified intact:
- `officer@regulatory.gov.in` (`role: scrutiny_officer`)
- `trustee@vidya.edu.in` (`role: applicant`, multi-institution ownership across `inst-synth-001` and `inst-synth-002`)

No existing passwords or accounts were invalidated; `users.sessionVersion` (`DEFAULT 1`) and `users.tokenValidAfter` (`DEFAULT CURRENT_TIMESTAMP`) were added cleanly via migration `20261207000000_phase03_auth_security_persistence`.

---

## 2. Session Security & Multi-Instance Persistence

| Security Control | Implementation Details |
| :--- | :--- |
| **Password Hashing** | Memory-hard `scrypt` (`CURRENT_HASH_VERSION = "v2"`, `N = 32768`, `r = 8`, `p = 1`, `keylen = 64`, 16-byte random salt) with `crypto.timingSafeEqual` and transparent rehash-on-login (`needsRehash`) in `src/lib/auth/password.ts`. |
| **Session Cookies** | `fdr_session` cookie issued with `HttpOnly`, `Path=/`, `SameSite=Lax`, and `Secure` (enforced in `production` or over `x-forwarded-proto: https`) in `src/lib/auth/session.ts`. Logout clears cookie with `Max-Age=0` and expired `Expires`. |
| **Multi-Instance Revocation** | Replaced local-disk-only revocation reliance with PostgreSQL tables `auth_sessions` and `revoked_sessions` (retaining `.fdr-session-revocations.jsonl` only as offline/fallback defense). Every `resolveAuthContextAsync` and `/api/auth/me` call executes `verifySessionTokenDurable()`. |
| **Global Revocation on Password / Privilege Change** | `User.sessionVersion` and `User.tokenValidAfter` invalidate all pre-existing sessions globally across all server instances in `changeUserPasswordAndRevokeSessions`, `updateUserRoleAndRevokeSessions`, `revokeAllUserSessionsDurable`, and `POST /api/auth/change-password`. |
| **Session Rotation** | Added `POST /api/auth/refresh` (`rotateSessionDurable`) and automatic session rotation on password change, revoking the prior `sessionId` durably in PostgreSQL before issuing the new token. |
| **Authoritative Claim Revalidation** | `verifySessionTokenDurable()` rejects future-dated `createdAt` tampering, rejects role mismatches against live DB `users.role`, strips forged `isRegulatoryOfficer` flags via `normalizeRegulatoryFlag()`, and rehydrates authoritative `institutionIds[]` from PostgreSQL. |

---

## 3. Role-Based Authorization & Preserved Roles

All Prisma schema roles and regulatory scrutiny roles are preserved and enforced strictly on the server:
- **Central Regulatory / Oversight Roles (`isRegulatoryOfficer = true`):**
  - `admin`, `scrutiny_officer`, `evc_inspector`
  - `Regulatory Scrutiny Officer`, `AICTE Regional Director`, `Central Audit Inspector`, `Finance & Bank Liaison Desk`
- **Extended Scrutiny Write Roles (`REGULATORY_SCRUTINY_WRITE_ROLES`):**
  - Regulatory roles plus `Scrutiny Officer`, `SCRUTINY_OFFICER`, `ADMIN`, `REVIEWER`, `reviewer`, `assigned_reviewer`
- **Institutional Roles (`INSTITUTIONAL_USER_ROLES`):**
  - `applicant`, `Institution Nodal Officer`, `Institution Principal`, `Institution Admin`, `Institution Finance Officer`, `institution_admin`, `institution_officer`
- **Escalation & Forgery Controls:**
  - Unauthenticated requests (`401`) never fall back to any default administrative officer.
  - Forged `x-user-id` / `x-user-role` headers are rejected outside isolated test execution (`FORGED_CREDENTIALS_DENIED`) and never act as fallback after a rejected token.
  - Server Actions ignore client-supplied `officerId`, `officerName`, `officerRole`, and `institutionId` parameters, deriving actor identity and privileges exclusively from `resolveServerActionAuth()`.
  - Fixed `authorizedRoles` in `src/lib/fdr/riskEngine.ts` and `src/lib/fdr/bankVerificationProvider.ts` to remove `"Institutional Admin"` privilege leakage while supporting Prisma `scrutiny_officer`, `evc_inspector`, and `admin` roles.

---

## 4. Institution Isolation & Audited Bypass Remediations

Centralized helpers added in `src/lib/fdr/auth.ts` (`resolveAuthContextAsync`, `resolveServerActionAuth`, `authorizeInstitutionAccess`, `authorizeRegulatoryPrivilege`, `verifyFdrAccess`) and `src/lib/fdr/documentAuthorization.ts` (`authorizeFdrDocumentAccess`).

### Specific Security Gaps Closed:
1. **`GET /api/fdr/[fdrId]/verify-bank` (`src/app/api/fdr/[fdrId]/verify-bank/route.ts`):** Previously lacked any institutional ownership check; now resolves FDR institution ownership and enforces `authorizeInstitutionAccess` (`403` across tenants).
2. **`POST /api/fdr/sync` (`src/app/api/fdr/sync/route.ts` & `src/lib/fdr/alertEngine.ts`):** `RESOLVE_ALERT` and `RESOLVE_ALL_ALERTS` previously mutated alerts without verifying `alert.institutionId` ownership; now validates role allowlist + strict institutional ownership prior to resolution. Multi-institution ownership (`institutionIds[]`) is enforced on `GET /api/fdr/sync`.
3. **`POST /api/fdr/releases/[requestId]` & `GET /api/fdr/releases`:** Now verifies release petition institutional ownership prior to workflow transition (`403`), blocks cross-tenant `?institutionId=` queries (`403`), returns HTTP `403 Forbidden` (instead of `422`) when unauthorized roles (`applicant`, junior `scrutiny_officer`, non-finance roles) attempt restricted release decisions (`APPROVED`, `DISBURSED`, `UNDER_SCRUTINY`, `COMMITTEE_REVIEW`, `REJECTED`), and logs `UNAUTHORIZED_RELEASE_DECISION`.
4. **Forensic Endpoints (`corrections`, `visual-regions/[regionId]`, `layout`, `findings/[findingId]`, `assignments`):** Added missing `fdrId` resource association checks (`404` anti-IDOR), enforced `forensic_write` regulatory privilege on manual OCR/visual overrides (`403` for institutional applicants), and switched all document routes to `resolveAuthContextAsync`.
5. **Unauthenticated SSR & Server Actions (`src/app/fdr/page.tsx`, `src/lib/fdr/service.ts`, `src/app/admin/dashboard/actions.ts`):**
   - `FdrPage` SSR now reads server session cookies via `resolveServerActionAuth()`, preventing anonymous callers or `?institutionId=` query parameters from viewing unauthorized institutional records.
   - All `"use server"` actions (`updateApplicationScrutiny`, `fetchApplications`, `confirmBankLienAction`, `submitFdrRenewalAction`, `getFdrDocuments`, `resolveRiskFindingServerAction`, `getFdrRiskEvaluationServerAction`, `requestBankVerificationAction`, `getBankVerificationHistoryAction`, `submitFieldCorrectionAction`, `requestAdditionalEvidenceAction`, `getFdrForensicDetailsAction`) now enforce server session auth, institution isolation, and role checks.

---

## 5. Multi-Instance Rate Limiting & Security Event Auditing

- **PostgreSQL Tables (`prisma/schema.prisma`):** Added `auth_rate_limits` and `security_audit_events` in migration `20261207000000_phase03_auth_security_persistence`.
- **Dual-Dimension Throttling (`POST /api/auth/login` & `src/lib/auth/rateLimiter.ts`):** Enforces durable PostgreSQL counters per sanitized `ip_email:<ip>:<email>` (`5` attempts / `15m` lockout) and account-wide `acct:<email>` (`10` attempts / `15m` lockout), surviving process restarts and multi-instance scaling.
- **Suspicious Activity Logging (`src/lib/auth/securityAudit.ts`):** Persists `LOGIN_SUCCESS`, `LOGIN_FAILED`, `LOGIN_RATE_LIMITED`, `LOGOUT`, `SESSION_ROTATED`, `SESSION_REVOKED`, `ALL_SESSIONS_REVOKED`, `PASSWORD_CHANGED`, `PRIVILEGE_CHANGE_REVOCATION`, `CROSS_TENANT_DENIED`, `PRIVILEGE_ESCALATION_DENIED`, `FORGED_CREDENTIALS_DENIED`, and `UNAUTHORIZED_RELEASE_DECISION` to `security_audit_events`.

---

## 6. Verification Results

- **Database Migration (`npx prisma migrate deploy` & `npx prisma migrate status`):** Applied `20261207000000_phase03_auth_security_persistence` cleanly to live Supabase PostgreSQL.
- **TypeScript (`npx tsc --noEmit`):** Passed (`exit code 0`).
- **Next.js Production Build (`npm run build`):** Passed (`exit code 0`, Next.js `15.5.28`, all auth & API routes compiled including `/api/auth/refresh` and `/api/auth/change-password`).
- **Live PostgreSQL & Unit Security Test Runs:**
  - `src/lib/auth/__tests__/authentication.test.ts`: **15 / 15 passed**
  - `src/lib/auth/__tests__/productionAuthSecurity.test.ts` (live Supabase PostgreSQL run): **8 / 8 passed (`0` skipped)** — verified password hashing, cookie flags, forged header denial, expired/future tokens, privilege escalation prevention, cross-tenant & signed URL isolation, unauthorized release decisions, multi-instance DB session revocation/rotation/password-change/role-change invalidation, and durable DB rate-limit persistence across cache clears.
  - `src/lib/fdr/__tests__/riskEngine.test.ts`: **14 / 14 passed**
  - `src/lib/fdr/__tests__/durablePrivateStorage.test.ts`: **11 / 11 passed**
  - `src/lib/fdr/__tests__/documentStorage.test.ts`: **14 / 14 passed**
  - `src/lib/fdr/__tests__/stage2StorageRecovery.test.ts` (offline sandbox run): **7 / 7 passed**
