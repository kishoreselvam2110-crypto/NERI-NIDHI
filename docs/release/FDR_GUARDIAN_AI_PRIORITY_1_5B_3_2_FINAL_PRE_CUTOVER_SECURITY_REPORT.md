# FDR Guardian AI — Priority 1.5B.3.2
## Database-Level Committee Exception Closure & Final Pre-Cutover Security Audit Report

**Project:** FDR Guardian AI (SIH 2026 — SIH26265)  
**Stage:** Priority 1.5B.3.2 — Database-Level Committee Exception Closure & Final Pre-Cutover Security Audit  
**Repository Branch:** `feature/fdr-ocr-ml`  
**Git Baseline HEAD:** `d57d787359d1abbf9bc457e7c8225709e9da726a` (`security(fdr): isolate SYSTEM_ADMIN scope and disable committee override`)  
**Migration Target (Pending Cutover):** `20261220172500_phase06_governance_rbac_sod_schema`  
**Final Acceptance Verdict:** **PASS — FINAL GOVERNANCE AND MIGRATION PRE-CUTOVER VERIFIED**

---

## 1. Repository State & Modified Paths

All edits are uncommitted on branch `feature/fdr-ocr-ml` above baseline `HEAD` `d57d787359d1abbf9bc457e7c8225709e9da726a`. Neither historical migrations (`1`–`16`), `.env` files, Docker containers/volumes, nor `127.0.0.1:5434/fdr_phase26_test` or shared Supabase were altered.

| Path | Change Summary |
|---|---|
| `prisma/migrations/20261220172500_phase06_governance_rbac_sod_schema/migration.sql` | Added two-valued CHECK `fdr_release_requests_sod_scrutinizer_approver_chk`; hardened trigger `fdr_release_requests_enforce_governance_write()` (`INSERT`/`UPDATE`) to close `scrutinizedByUserId = approvedByUserId` while preserving historical `v1` rows at rest. |
| `src/lib/fdr/errors.ts` | Added structured DB violation classifier `isReleaseGovernanceDatabaseViolation(err)` recognizing PostgreSQL SQLSTATE `23514` / `P0001`, Prisma `P2004`, adapter error metadata, and governance/SoD/workflow violation strings. |
| `src/lib/fdr/capabilities.ts` | Extracted `hasDisallowedCommitteeOverride(options)` catching boolean/coerced `committeeException` and committee metadata; added `DISBURSED` SoD guard rejecting historical rows with `scrutinizedByUserId === approvedByUserId`; verified `ADMINISTER_INSTITUTION_GOVERNANCE` isolation. |
| `src/lib/fdr/lifecycleService.ts` | Enforced `hasDisallowedCommitteeOverride`, `DISBURSED` historical equal-actor guard, dynamic `nextGovernanceVersion` (`1` vs `2` for partial-provenance legacy records), and `isReleaseGovernanceDatabaseViolation(err)` inside `transitionReleaseRequest`. |
| `src/lib/fdr/lifecycleStateMachine.ts` | Hardened `executeAdministrativeTransition` (`targetState === "RELEASED"`) to block release when `scrutinizedByUserId`, `approvedByUserId`, and `actor.userId` collide (`403 SOD_VIOLATION`). |
| `src/app/api/fdr/releases/[requestId]/route.ts` | Added early `SYSTEM_ADMIN` gate on `GET` and `POST` before database record lookup (blocking existence probing with `403 SOD_VIOLATION` + `CRITICAL` `SecurityAuditEvent`), hardened DTO validation (`400`), and mapped DB governance violations cleanly (`403` / `422`). |
| `scripts/run-test-tier.mjs` | Registered `phase06GovernanceSchemaMigration.test.ts` inside `PURE_UNIT_TESTS` so migration SQL parity checks always execute in `npm run test:unit`. |
| `src/lib/fdr/__tests__/phase06GovernanceSchemaMigration.test.ts` | Expanded static SQL + CHECK-constraint behavioral verification covering `fdr_release_requests_sod_scrutinizer_approver_chk` and trigger committee-exception closure. |
| `src/lib/fdr/__tests__/privilegeAndCommitteeAssurance.test.ts` | Added Test `2.2` assertions covering `DISBURSED` legacy equal-actor block, early `SYSTEM_ADMIN` release block (`relFindQueriesBySysAdmin === 0`), coerced override rejection, malformed DTO `400`, simulated DB `23514` rollback non-persistence, and `RELEASED` administrative guard. |
| `docs/release/FDR_GUARDIAN_AI_PRIORITY_1_5B_3_2_FINAL_PRE_CUTOVER_SECURITY_REPORT.md` | This pre-cutover security audit report (new untracked file). |

---

## 2. Database vs. Application Policy Comparison

| Control Surface | Pre-1.5B.3.2 State | Post-1.5B.3.2 Parity |
|---|---|---|
| **Committee exception override** | Disabled in runtime (`1.5B.3.1`), but PostgreSQL still allowed `scrutinizedByUserId = approvedByUserId` via direct SQL or future writes. | Closed identically in runtime (`hasDisallowedCommitteeOverride`, HTTP `403 COMMITTEE_EXCEPTION_INVALID`) and PostgreSQL CHECK + trigger (`23514`). |
| **Release approval (`APPROVED`)** | Runtime blocked equal scrutinizer/approver; DB CHECK/trigger only checked other actor pairs. | Both runtime and PostgreSQL reject `scrutinizedByUserId = approvedByUserId` across `INSERT` and state transitions (`23514` -> `403 SOD_VIOLATION`). |
| **Release disbursement (`DISBURSED` / `RELEASED`)** | Runtime allowed historical `APPROVED` rows with `scrutinizedByUserId === approvedByUserId` to disburse if `disbursedByUserId` differed. | Runtime (`authorizeReleaseAction`, `transitionReleaseRequest`, `executeAdministrativeTransition`) and DB trigger reject `APPROVED -> DISBURSED` whenever `scrutinizedByUserId = approvedByUserId`. |
| **Coerced / non-boolean override DTOs** | Truthy non-boolean strings (e.g. `"true"`, `1`) or unvalidated metadata risked inconsistent handling. | Route validates strict DTO types (`400`) and passes `committeeException` cleanly so coerced/non-boolean truthy flags fail closed with `403 COMMITTEE_EXCEPTION_INVALID`. |
| **DB constraint error mapping** | `lifecycleService.ts` catch block could convert unfamiliar DB constraint errors into generic `DatabaseUnavailableError` (`503`). | `isReleaseGovernanceDatabaseViolation` translates `23514` / `P0001` / `P2004` into `403 SOD_VIOLATION` or `422 PROHIBITED_STATE_TRANSITION` without masking policy denials as outages. |

---

## 3. Revised Committee-Exception Restriction

### Database Layer (`prisma/migrations/20261220172500_phase06_governance_rbac_sod_schema/migration.sql`)
- **Two-Valued CHECK Constraint (Section 7f):**  
  `CONSTRAINT "fdr_release_requests_sod_scrutinizer_approver_chk" CHECK ("governanceVersion" IS NOT NULL AND ("governanceVersion" = 1 OR "scrutinizedByUserId" IS NULL OR "approvedByUserId" IS NULL OR "scrutinizedByUserId" <> "approvedByUserId"))`  
  Every predicate branch evaluates strictly in two-valued logic (zero SQL `UNKNOWN`), permitting historical `governanceVersion = 1` rows at rest while blocking any `governanceVersion = 2` row where `scrutinizedByUserId = approvedByUserId`.
- **Write-Guard Trigger (Section 8 — `fdr_release_requests_enforce_governance_write()`):**  
  - `INSERT`: Rejects any row claiming `governanceVersion = 1` (`ERRCODE = '23514'`) and rejects any row with `NEW."scrutinizedByUserId" = NEW."approvedByUserId"` (`ERRCODE = '23514'`).  
  - `UPDATE`: Rejects `2 -> 1` downgrades and rejects `NEW."scrutinizedByUserId" IS NOT NULL AND NEW."approvedByUserId" IS NOT NULL AND NEW."scrutinizedByUserId" = NEW."approvedByUserId"` (`ERRCODE = '23514'`) whenever `NEW."governanceVersion" IS DISTINCT FROM 1`, `NEW."status" IS DISTINCT FROM OLD."status"`, `NEW."scrutinizedByUserId" IS DISTINCT FROM OLD."scrutinizedByUserId"`, or `NEW."approvedByUserId" IS DISTINCT FROM OLD."approvedByUserId"`.

### Application Layer (`capabilities.ts`, `lifecycleService.ts`, `releases/[requestId]/route.ts`)
- `hasDisallowedCommitteeOverride(options)` blocks boolean `true`, coerced truthy `committeeException` values (such as `"true"` or `1`), non-empty `committeeReference`, non-empty/malformed `committeeQuorumIds`, and non-empty `committeeExceptionJustification` with `403 COMMITTEE_EXCEPTION_INVALID`.
- `POST /api/fdr/releases/[requestId]` rejects malformed JSON, non-object bodies, invalid `newStatus`, non-string `remarks`, and invalid `expectedVersion` with HTTP `400`, and propagates database `23514` errors cleanly as HTTP `403 SOD_VIOLATION` + `CRITICAL` `SecurityAuditEvent`.

---

## 4. Legacy Compatibility Treatment

- **Historical Preservation Without Fabricated Actors:** Existing pre-migration rows seeded as `governanceVersion = 1` (including legacy `APPROVED` rows with `scrutinizedByUserId = approvedByUserId`) pass `CHECK` constraints at rest without inventing missing actor IDs or mutating historical audit history, and remain open to non-transition metadata updates (`Req 3a`).
- **Blocked Abuse Paths on `v1` Semantics:**
  - Direct `INSERT` claiming `governanceVersion = 1` is rejected (`23514` — `Req 4a`).
  - Downgrading `governanceVersion` from `2` to `1` is rejected (`23514` — `Req 4b`).
  - Advancing a `v1` `COMMITTEE_REVIEW` row while introducing `scrutinizedByUserId = approvedByUserId` is rejected (`23514` — `Req 4c`, `Req 4f`).
  - Advancing a historical `v1` `APPROVED` row with pre-existing `scrutinizedByUserId = approvedByUserId` to `DISBURSED` (even with a distinct disburser) is blocked in both PostgreSQL (`23514` — `Req 4d`) and runtime (`403 SOD_VIOLATION`).
  - Promoting a `v1` row with pre-existing `scrutinizedByUserId = approvedByUserId` from `1 -> 2` fails `fdr_release_requests_sod_scrutinizer_approver_chk` (`23514` — `Req 4e`).
- **Legitimate Legacy Continuity:** Historical `v1` petitions with distinct actors advance validly in PostgreSQL without fabricating missing earlier actors (`Req 3b`), and runtime (`lifecycleService.ts`) preserves `nextGovernanceVersion = 1` when incomplete prior `v1` actor provenance would otherwise violate `stage_actor_consistency_chk` upon promotion.

---

## 5. Live PostgreSQL Rehearsal Results

Executed against a disposable clone (`fdr_phase26_governance_rehearsal`) created `FROM TEMPLATE fdr_phase26_test` inside verified Docker container `185ac05ae185` (`postgres:16-alpine`, PostgreSQL `16.15`, persistent volume `fdr-phase26-pgdata-v2`, endpoint `127.0.0.1:5434`). Migration applied via `prisma migrate deploy --config prisma7.config.ts`.

- **Catalog State Post-Migrate:** `16` enums, `32` tables, `15` `ON DELETE RESTRICT` foreign keys, `8` CHECK constraints on `fdr_release_requests` (`1` Phase 04 + `7` Phase 06), `29` total CHECK constraints across public tables, `8` partial unique indexes, trigger `fdr_release_requests_governance_guard_trg` enabled (`tgenabled = 'O'`), `0` auto-created jurisdiction rows.
- **Live Assertions (`31 / 31` passed, `0` failures):**
  - `Req 1a`–`1b`: Direct `INSERT` `v2` `APPROVED` / `DISBURSED` with `scrutinizedByUserId = approvedByUserId` rejected (`23514`).
  - `Req 2`: `v2` `COMMITTEE_REVIEW -> APPROVED` with same scrutinizer/approver rejected (`23514`).
  - `Req 3a`–`3b`: Legacy `v1` equal-actor row accepted at rest and for non-transition metadata edit; legitimate `v1` distinct-actor rows transition without fabricated prior actors.
  - `Req 4a`–`4g`: Blocked `v1` `INSERT` (`23514`), `2 -> 1` downgrade (`23514`), `v1` `COMMITTEE_REVIEW` equality (`23514`), `v1` `APPROVED -> DISBURSED` with pre-existing equality (`23514`), `v1 -> v2` promotion with equality (`23514`), single-step equal `UPDATE` (`23514`), and `v1` `approver = disburser` (`23514`).
  - `Req 5a`–`5d`: Missing stage-required actors (`SUBMITTED`, `APPROVED`, `REJECTED`, `DISBURSED`) rejected (`23514`).
  - `Req 6a`–`6e`: Backward timestamps (`approvedAt < scrutinizedAt`, `disbursedAt < approvedAt`), actor without timestamp, invalid stage jump (`SUBMITTED -> APPROVED`), and provenance mutation rejected (`23514`).
  - `Req 7a`–`7g`: All prohibited role collisions (`submitter = scrutinizer/approver/rejector/disburser`, `scrutinizer = disburser`, `approver = disburser`) rejected (`23514`); legitimate `scrutinizer = rejector` and complete 4-actor `v2` lifecycle passed end-to-end.
  - `Core` checks: `ON DELETE RESTRICT` blocks deleting accountable actor user (`23503`), `users_role_designation_consistency_chk` rejects `admin` without `SYSTEM_ADMIN` (`23514`), trigger `tgenabled = 'O'`, and catalog partial unique index count `8` verified.

---

## 6. Migration Checksum

- **Disk `migration.sql` SHA-256:** `ef40fe18c2eff2ee8ef91491819fbe7857bb5be42cf63f23b175b5dbc08d2104`
- **Rehearsal `_prisma_migrations.checksum`:** `ef40fe18c2eff2ee8ef91491819fbe7857bb5be42cf63f23b175b5dbc08d2104` (exact match, re-verified post-final edit).

---

## 7. `SYSTEM_ADMIN` Scope Verification

- `ADMINISTER_INSTITUTION_GOVERNANCE` and `authorizeInstitutionAccess` strictly constrain administrative operations and grant zero access to FDR inspection, forensic pipelines, bank verification, or release authorization (`src/lib/fdr/capabilities.ts`).
- `GET` and `POST /api/fdr/releases/[requestId]` execute an explicit `SYSTEM_ADMIN` authorization gate before `prisma.fdrReleaseRequest.findUnique` (`relFindQueriesBySysAdmin === 0`), preventing existence enumeration and emitting `403 SOD_VIOLATION` plus a `CRITICAL` `SecurityAuditEvent`.

---

## 8. Release Lifecycle & Separation-of-Duties Verification

- `transitionReleaseRequest` checks `hasDisallowedCommitteeOverride`, enforces distinct `scrutinizedByUserId` / `approvedByUserId` across `APPROVED` and `DISBURSED`, and preserves atomic rollback guarantees (`instUpdates === 0`, `auditWrites === 0` proven on simulated PostgreSQL `23514` trigger rejection, returned as `403 SOD_VIOLATION`).
- `executeAdministrativeTransition` blocks `RELEASED` whenever the administrative actor equals `scrutinizedByUserId` or `approvedByUserId`, or when `scrutinizedByUserId === approvedByUserId`.

---

## 9. Offline Quality Gates, Build & E2E Validation

| Check | Outcome | Exact Scope & Results |
|---|---|---|
| `npx prisma validate --config prisma7.config.ts` | PASS (`exit 0`) | Validated `prisma/schema.prisma` (`16` enums, `31` models). Re-verified after final edit and E2E run. |
| `npx tsc --noEmit` | PASS (`exit 0`) | Zero TypeScript errors across the application and tests. Re-verified after final edit and E2E run. |
| `npm run lint` | PASS (`exit 0`) | ESLint: `0` errors, `194` warnings. Re-verified after final edit and E2E run. |
| `npm run test:unit` | PASS (`exit 0`) | `369` tests across `79` suites: `369` passed, `0` failed, `0` skipped (includes `phase06GovernanceSchemaMigration.test.ts`). Executed cleanly after final edit. |
| `npm run test:mocked` | PASS (`exit 0`) | `479` tests across `58` suites: `478` passed, `0` failed, `1` skipped (`verifies live PostgreSQL connectivity and persists document record without destructive changes` — `# Database persistence test executes in test:supabase / test:db:local tier.`). *(Earlier run nested inside a CPU-contended command chain experienced 2 transient 15s cold-Python worker timeouts in `mlScreeningIntegration.test.ts` before passing `7.75s` and `0.74s` in standalone `npm run test:mocked`.)* |
| Offline-isolated `npm run build` | PASS (`exit 0`) | Synthetic offline `DATABASE_URL` (`127.0.0.1:59999`), local storage, disabled Supabase/ML/bank flags, system Google Fonts loader network access only: compiled in `24.5s`, generated `10/10` static pages. |
| Offline-isolated `npm run test:e2e:browser` | PASS (`exit 0`) | Executed against offline production server (`http://127.0.0.1:3219`, `127.0.0.1:59999`): `3` passed (`Scenario 1 & 6a`, `Scenario 2` all 12 workspaces, `Scenario 6b`), `1` intentionally skipped (`Scenario 3, 4 & 5` requires migrated disposable DB). |

### Deferred to Post-Cutover Acceptance
The following suites require migration #17 (`20261220172500_phase06_governance_rbac_sod_schema`) applied on an isolated/authorized database and remain deferred until operator-authorized cutover:
- `npm run test:db:local`
- `npm run test:supabase` (against designated test Supabase target only)
- Authenticated DB-backed Playwright regression (`Scenario 3, 4 & 5` plus DB-backed login assertions in `e2e/fdr.spec.ts`)

---

## 10. Original Database Parity, Cleanup & Unapplied Confirmation

Re-verified via read-only inspection on `127.0.0.1:5434/fdr_phase26_test` both immediately after rehearsal cleanup and after offline `build` and `test:e2e:browser`:
- **Cleanup Confirmed:** Disposable rehearsal database `fdr_phase26_governance_rehearsal` dropped cleanly (`rehearsalDatabaseDropped: true`); active databases remain `["fdr_phase26_test", "postgres"]`.
- **Parity Verified (`exactBaselineMatch: true`):**
  - Applied migrations: `16` (latest: `20261207180000_phase05_forensic_pipeline_jobs`)
  - Public tables: `30`
  - Non-internal triggers on `fdr_release_requests`: `0`
  - Baseline row counts preserved: `users: 1`, `institutions: 0`, `fdr_instruments: 0`, `fdr_documents: 0`, `fdr_release_requests: 0`, `fdr_renewal_requests: 0`, `fdr_assignments: 0`, `auth_sessions: 5`, `revoked_sessions: 2`, `fdr_audit_logs: 7`, `security_audit_events: 19`
- **Original Migration Remains Unapplied:** `20261220172500_phase06_governance_rbac_sod_schema` has **NOT** been applied to `fdr_phase26_test` or shared Supabase.

---

## 11. Residual Limitations

1. **Local Dev Role Privilege:** In container `fdr-phase26-postgres-v2`, `fdr_phase26_user` holds `rolsuper: true`, `can_create_public: true`, and `can_trigger_release: true` (`runtimeRoleMeta`). Production/staging environments must enforce least-privilege non-superuser application database roles without DDL ownership or superuser bypass.
2. **Committee Quorum Governance Disabled Globally:** Committee-exception overrides remain disabled (`403 COMMITTEE_EXCEPTION_INVALID` / DB `23514`) until formal quorum governance rules, dual-control verification, and a subsequent migration are approved.
3. **Cold ML Worker Timeout Sensitivity:** Under concurrent CPU contention, Python cold-start ML screening workers (`mlScreeningIntegration.test.ts`) can approach the 15s test budget (previously logged in Phases 08–09).
4. **Deferred Post-Cutover Tiers:** `test:db:local`, `test:supabase`, and DB-backed E2E Scenarios `3, 4 & 5` cannot pass against `fdr_phase26_test` until migration #17 is executed during the cutover stage.

---

**Pre-Cutover Decision:** `PASS — FINAL GOVERNANCE AND MIGRATION PRE-CUTOVER VERIFIED`  
*Awaiting explicit operator authorization before applying `20261220172500_phase06_governance_rbac_sod_schema` to any target database.*
