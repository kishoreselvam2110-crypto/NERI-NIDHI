# FDR GUARDIAN AI — PRIORITY 1.5B.2.1
## Release Governance Constraint Audit & Migration Hardening Report

**Project:** FDR Guardian AI (`SIH 2026 — SIH26265`)  
**Workspace:** `C:\Users\Kishore\OneDrive\Desktop\SIH 2026`  
**Branch / Exact `HEAD`:** `feature/fdr-ocr-ml` @ `f2b347ee308dfcfa5c0a8e4d305abc527ae640ab`  
**Predecessor Gate:** Priority `1.5B.2` (`PASS — MIGRATION AUTHORED, NOT APPLIED`)  
**Prisma Toolchain:** `prisma@7.10.1`, `@prisma/client@7.10.1`, `@prisma/adapter-pg@7.10.1`, `pg@8.23.1`, Node `v24.13.0`, TypeScript `5.9.3`  
**Execution Date:** December 20, 2026  
**Final Gate Status:** **PASS — RELEASE GOVERNANCE INVARIANTS VERIFIED**

> **STRICT AUTHORING-ONLY ATTESTATION:** No migration was applied in this stage. Zero `prisma migrate dev/deploy/reset`, `prisma db push`, `prisma db seed`, or database writes were executed against `127.0.0.1:5434/fdr_phase26_test` or shared Supabase.

---

## 1. Exact HEAD and Modified Files

- **Branch:** `feature/fdr-ocr-ml`
- **Exact `HEAD` SHA:** `f2b347ee308dfcfa5c0a8e4d305abc527ae640ab`
- **Working-Tree Summary (`0` commits, `0` pushes):**

| Path | Git Status | Hardening Change Summary |
|---|---|---|
| [prisma/schema.prisma](file:///c:/Users/Kishore/OneDrive/Desktop/SIH%202026/prisma/schema.prisma) | `M` | Added `governanceVersion Int @default(2)`, `rejectedByUserId String?`, `rejectedAt DateTime?`, `User` relation `ReleaseRejector` (`onDelete: Restrict`), and indexes `[governanceVersion]`, `[rejectedByUserId]` on `FdrReleaseRequest` ([L674–L716](file:///c:/Users/Kishore/OneDrive/Desktop/SIH%202026/prisma/schema.prisma#L674-L716)) and inverse `rejectedReleaseRequests` on `User` ([L120](file:///c:/Users/Kishore/OneDrive/Desktop/SIH%202026/prisma/schema.prisma#L120)). Total reconciled counts preserved at `16` enums / `31` models. |
| [prisma/migrations/20261220172500_phase06_governance_rbac_sod_schema/migration.sql](file:///c:/Users/Kishore/OneDrive/Desktop/SIH%202026/prisma/migrations/20261220172500_phase06_governance_rbac_sod_schema/migration.sql) | `??` (`715` lines) | Added `governanceVersion` (`INTEGER NOT NULL DEFAULT 2`), `rejectedByUserId`, `rejectedAt`; added Section `4g` pre-constraint legacy backfill (`governanceVersion = 1`); added `fdr_release_requests_rejectedByUserId_fkey` (`ON DELETE RESTRICT`); hardened all 6 release `CHECK` constraints (`L504–L607`); added Section `8` `PL/pgSQL` `BEFORE INSERT OR UPDATE` anti-bypass trigger (`L613–L715`). **Not executed.** |
| [src/lib/fdr/__tests__/phase06GovernanceSchemaMigration.test.ts](file:///c:/Users/Kishore/OneDrive/Desktop/SIH%202026/src/lib/fdr/__tests__/phase06GovernanceSchemaMigration.test.ts) | `??` (`986` lines) | Replaced mirrored role checks with a real recursive-descent PostgreSQL 3VL `CHECK` parser/evaluator (`11` test cases) that extracts verbatim `CHECK (...)` expressions from `migration.sql` and verifies all `6` `ReleaseRequestStatus` values, missing current/prior actors, timestamps, SoD pairs, committee exception, `v1` compatibility, SQL `UNKNOWN` resistance, and trigger anti-bypass DDL. |
| [docs/release/FDR_GUARDIAN_AI_PRIORITY_1_5B_2_1_RELEASE_GOVERNANCE_HARDENING_REPORT.md](file:///c:/Users/Kishore/OneDrive/Desktop/SIH%202026/docs/release/FDR_GUARDIAN_AI_PRIORITY_1_5B_2_1_RELEASE_GOVERNANCE_HARDENING_REPORT.md) | `??` | This Priority `1.5B.2.1` security audit & hardening report. |
| [docs/release/FDR_GUARDIAN_AI_PRIORITY_1_5B_2_GOVERNANCE_SCHEMA_MIGRATION_REPORT.md](file:///c:/Users/Kishore/OneDrive/Desktop/SIH%202026/docs/release/FDR_GUARDIAN_AI_PRIORITY_1_5B_2_GOVERNANCE_SCHEMA_MIGRATION_REPORT.md) | `??` (prior `1.5B.2`) | Preserved from prior authoring stage; superseded for release constraints by Sections 3–6 below. |
| [docs/release/FDR_GUARDIAN_AI_PRIORITY_1_5B_1_3_LOCAL_DB_PREFLIGHT.md](file:///c:/Users/Kishore/OneDrive/Desktop/SIH%202026/docs/release/FDR_GUARDIAN_AI_PRIORITY_1_5B_1_3_LOCAL_DB_PREFLIGHT.md) | `M` (pre-existing) | Preserved untouched (`PASS — LOCAL DATABASE VERIFIED`). |

---

## 2. Actual Release State-to-Actor / Timestamp Matrix

Reconciled against `enum ReleaseRequestStatus` ([schema.prisma L329–L336](file:///c:/Users/Kishore/OneDrive/Desktop/SIH%202026/prisma/schema.prisma#L329-L336)), `createReleaseRequestAtomic` ([lifecycleStateMachine.ts L761–L859](file:///c:/Users/Kishore/OneDrive/Desktop/SIH%202026/src/lib/fdr/lifecycleStateMachine.ts#L761-L859)), `evaluateReleaseReadiness` ([lifecycleService.ts L976–L997](file:///c:/Users/Kishore/OneDrive/Desktop/SIH%202026/src/lib/fdr/lifecycleService.ts#L976-L997)), and `transitionReleaseRequest` ([lifecycleService.ts L1043–L1348](file:///c:/Users/Kishore/OneDrive/Desktop/SIH%202026/src/lib/fdr/lifecycleService.ts#L1043-L1348)). No hidden states exist beyond these exact **6** values:

| `ReleaseRequestStatus` | Valid Incoming Status(es) | Governed (`v2`) Current Actor & Timestamp | Inherited Prior Actors & Timestamps | Prohibited Actors & Timestamps (`IS NULL`) | Pairwise SoD Rules |
|---|---|---|---|---|---|
| **`SUBMITTED`** | *(Initial `createReleaseRequestAtomic`)* | `submittedByUserId` (`NOT NULL`), `submissionDate` (`NOT NULL`) | — | `scrutinizedByUserId`, `scrutinizedAt`, `approvedByUserId`, `approvedAt`, `rejectedByUserId`, `rejectedAt`, `disbursedByUserId`, `disbursedAt` | Applicant / institutional nodal officer for own institution (`!=` officers/disburser). |
| **`UNDER_SCRUTINY`** | From `SUBMITTED` | `scrutinizedByUserId` (`NOT NULL`), `scrutinizedAt` (`NOT NULL`) | `submittedByUserId`, `submissionDate` | `approvedByUserId`, `approvedAt`, `rejectedByUserId`, `rejectedAt`, `disbursedByUserId`, `disbursedAt` | `submittedByUserId <> scrutinizedByUserId`. |
| **`COMMITTEE_REVIEW`** | From `UNDER_SCRUTINY` | `scrutinizedByUserId` (`NOT NULL`), `scrutinizedAt` (`NOT NULL`) *(scrutiny referral owner)* | `submittedByUserId`, `submissionDate`, `scrutinizedByUserId`, `scrutinizedAt` | `approvedByUserId`, `approvedAt`, `rejectedByUserId`, `rejectedAt`, `disbursedByUserId`, `disbursedAt` | `submittedByUserId <> scrutinizedByUserId`. |
| **`APPROVED`** | From `COMMITTEE_REVIEW` *(never from `SUBMITTED` / `UNDER_SCRUTINY`)* | `approvedByUserId` (`NOT NULL`), `approvedAt` (`NOT NULL`) *(plus app `committeeDecisionDate`)* | `submittedByUserId`, `submissionDate`, `scrutinizedByUserId`, `scrutinizedAt` | `rejectedByUserId`, `rejectedAt`, `disbursedByUserId`, `disbursedAt` | `submittedByUserId <> scrutinizedByUserId`, `submittedByUserId <> approvedByUserId`. *(Scrutinizer = Approver allowed ONLY via audited committee escalation in app `$transaction`, never if also disburser.)* Chronology: `approvedAt >= scrutinizedAt`. |
| **`DISBURSED`** *(Terminal)* | From `APPROVED` | `disbursedByUserId` (`NOT NULL`), `disbursedAt` (`NOT NULL`) | `submittedByUserId`, `submissionDate`, `scrutinizedByUserId`, `scrutinizedAt`, `approvedByUserId`, `approvedAt` | `rejectedByUserId`, `rejectedAt` | `submittedByUserId` `<>` all 4 officers; `scrutinizedByUserId <> disbursedByUserId`; `approvedByUserId <> disbursedByUserId`. Chronology: `disbursedAt >= approvedAt >= scrutinizedAt`. |
| **`REJECTED`** *(Terminal)* | From `SUBMITTED`, `UNDER_SCRUTINY`, or `COMMITTEE_REVIEW` *(never from `APPROVED` / `DISBURSED`)* | `rejectedByUserId` (`NOT NULL`), `rejectedAt` (`NOT NULL`) *(plus app `committeeDecisionDate`)* | `submittedByUserId`, `submissionDate`; if rejected after scrutiny (`UNDER_SCRUTINY`/`COMMITTEE_REVIEW`), `scrutinizedByUserId` & `scrutinizedAt` are immutable & preserved; if triage-rejected straight from `SUBMITTED`, `scrutinizedByUserId`/`scrutinizedAt` remain `NULL`. | `approvedByUserId`, `approvedAt`, `disbursedByUserId`, `disbursedAt` | `submittedByUserId <> rejectedByUserId`; `submittedByUserId <> scrutinizedByUserId` if present. *(Scrutinizer = Rejector is permitted.)* Chronology: `rejectedAt >= scrutinizedAt` when `scrutinizedAt` is set. |

### `submittedAt` vs. `submissionDate` Resolution
- There is **no `submittedAt` column** on `FdrReleaseRequest`; the canonical submission timestamp column since migration `20261027130000_fdr_guardian_foundation` (`L122`) is **`submissionDate TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP`**.
- Because `submissionDate` has been `NOT NULL` for all historical rows while pre-`1.5B.2` rows have `submittedByUserId = NULL`, adding a symmetric `(submittedByUserId IS NULL) = (submissionDate IS NULL)` check would reject every legitimate pre-`1.5B.2` row. Adding a duplicate `submittedAt` column would duplicate `submissionDate` unnecessarily.
- Instead, the hardened constraint enforces `"submissionDate" IS NOT NULL` across all rows, requires `"submittedByUserId" IS NOT NULL` on all `governanceVersion = 2` rows, and locks `"submissionDate"` as immutable inside the `BEFORE UPDATE` trigger.

---

## 3. Existing SQL Constraint Findings (Pre-Hardening Audit)

Audit of the initial `1.5B.2` `migration.sql` (`L481–L526`) revealed **5 concrete provenance and enforcement defects**:

1. **Future-Only Actor Checks Permitted Current/Prior Stages to Omit All Actors:** `fdr_release_requests_stage_actor_consistency_chk` only asserted prohibited *future* actors (`IS NULL`), never requiring `"approvedByUserId" IS NOT NULL`, `"disbursedByUserId" IS NOT NULL`, `"scrutinizedByUserId" IS NOT NULL`, or `"submittedByUserId" IS NOT NULL`.
   - PostgreSQL accepted `APPROVED` with `approvedByUserId = NULL, approvedAt = NULL` (and `submittedByUserId = NULL`, `scrutinizedByUserId = NULL`).
   - PostgreSQL accepted `DISBURSED` with all 4 actors (`submitted`, `scrutinized`, `approved`, `disbursed`) set to `NULL` — nullifying all 3 pairwise SoD constraints simultaneously!
   - PostgreSQL accepted `UNDER_SCRUTINY` and `COMMITTEE_REVIEW` with `scrutinizedByUserId = NULL, scrutinizedAt = NULL, submittedByUserId = NULL`.
   - PostgreSQL accepted `SUBMITTED` with `submittedByUserId = NULL`.
2. **Chronology Checks Contained `OR ... IS NULL` Bypasses:** `("approvedAt" IS NULL OR "scrutinizedAt" IS NULL OR "approvedAt" >= "scrutinizedAt")` and `("disbursedAt" IS NULL OR "approvedAt" IS NULL OR ...)` allowed a governed `DISBURSED` row with `disbursedAt` set while `approvedAt` or `scrutinizedAt` was `NULL`.
3. **`REJECTED` Stage Lacked Dedicated Actor FK & Allowed Spurious `approvedByUserId`:** `lifecycleService.ts:979` permits direct `SUBMITTED -> REJECTED` (and `UNDER_SCRUTINY`/`COMMITTEE_REVIEW -> REJECTED`) and **prohibits** `APPROVED -> REJECTED` (`L990–L992`). Yet the old `CHECK` allowed `REJECTED` with non-null `approvedByUserId`, and had zero rejecting-actor FK (`submittedByUserId <> rejector` was unrecorded and unenforced in SQL).
4. **No Legacy vs. Governed Row Boundary:** Adding `NOT NULL` actor checks without an anti-forgeable governance marker would either crash shared/staging databases carrying pre-`1.5B.2` petitions, force fabricated dummy actors onto historical rows, or leave a permanent `NULL` bypass hole for new post-migration rows.
5. **Runtime Still Unwired (`createReleaseRequestAtomic` & `transitionReleaseRequest`):** Neither `lifecycleStateMachine.ts:811` nor `lifecycleService.ts:1247` yet persists stage actor IDs/timestamps — confirming the database itself **must** fail closed with `23514` (`check_violation`) against legacy or buggy runtime paths until `1.5B.3` updates them.

---

## 4. Identified Bypasses Closed in This Hardening Pass

| Bypass Scenario | Pre-Hardening Behavior | Post-Hardening Enforcement (`23514` `check_violation`) |
|---|---|---|
| **B1.** `INSERT` / `UPDATE` sets `status = 'APPROVED'` with `approvedByUserId = NULL, approvedAt = NULL` (or `DISBURSED` without `disbursedByUserId`) | **Accepted** | **Blocked** by `stage_actor_consistency_chk` (`v2`) AND by `BEFORE UPDATE` trigger (even on `v1` transitions!). |
| **B2.** Skip earlier stages on `governanceVersion = 2` (e.g., `APPROVED` with `submittedByUserId = NULL` or `scrutinizedByUserId = NULL`) | **Accepted** | **Blocked** by `stage_actor_consistency_chk` (`v2` checks all mandatory current + prior stage actors and timestamps) + trigger transition matrix. |
| **B3.** Spoof legacy exemption on new `INSERT` by setting `"governanceVersion" = 1` (`"approvedByUserId" = NULL`) | N/A *(no marker)* | **Blocked** by `BEFORE INSERT` branch of `fdr_release_requests_enforce_governance_write()`: only `NEW."governanceVersion" = 2` is accepted post-migration. |
| **B4.** Downgrade existing governed row from `governanceVersion = 2` to `1` via `UPDATE` to drop provenance | N/A | **Blocked** by `BEFORE UPDATE` trigger (`OLD."governanceVersion" = 2 AND NEW."governanceVersion" IS DISTINCT FROM 2`). |
| **B5.** Advance a pre-`1.5B.2` `v1` row post-migration (e.g. legacy `COMMITTEE_REVIEW -> APPROVED`) while leaving new stage's `approvedByUserId = NULL` | **Accepted** | **Blocked** by `BEFORE UPDATE` trigger transition checks requiring target stage's actor + timestamp (`IS NOT NULL`). |
| **B6.** Swap or erase an already-recorded approver (`User A -> User C` or `-> NULL`) prior to `DISBURSED` so `User A` can disburse | **Accepted** | **Blocked** by `BEFORE UPDATE` append-only immutability checks on all 9 actor/timestamp fields + `submissionDate`. |
| **B7.** Set `status = 'REJECTED'` with non-null `approvedByUserId` or same submitter as rejector (`submittedByUserId = rejectedByUserId`) | **Accepted** | **Blocked** by `stage_actor_consistency_chk` (`approvedByUserId IS NULL`) and `sod_submitter_distinct_chk`. |
| **B8.** Bypass via SQL `NULL` / `UNKNOWN` on `status`, `governanceVersion`, `submissionDate`, or SoD columns | Possible in partial clauses | **Blocked** — every `CHECK` proven strictly two-valued (`true | false`, **0 `UNKNOWN`**) under extracted SQL 3VL evaluation. |

---

## 5. Historical Compatibility Design (`governanceVersion` + Trigger)

- **Mechanism Chosen:** Added a single scalar column `"governanceVersion" INTEGER NOT NULL DEFAULT 2` (`CHECK ("governanceVersion" IN (1, 2))`), updated pre-existing rows via `UPDATE "fdr_release_requests" SET "governanceVersion" = 1` in Section `4g` **prior** to adding `CHECK` constraints or the `BEFORE INSERT OR UPDATE` trigger, plus `rejectedByUserId` / `rejectedAt` for complete 6-state provenance.
- **Why This Minimal Design Over Alternatives:**
  - *Vs. `submittedByUserId IS NULL` heuristic:* Instantly bypassable on new inserts/updates.
  - *Vs. `createdAt < cutoffDate` check:* Clock-skew fragile and spoofable via explicit `createdAt` writes.
  - *Vs. Fabricating dummy system user backfill:* Corrupts statutory attribution and violates governance rules requiring genuine unverifiable provenance to remain `NULL`.
  - *Vs. Separate shadow archive table:* Excessive schema complexity breaking existing Prisma relations and APIs.
- **Exact Lifecycle Semantics for `v1` vs `v2`:**
  1. Pre-`1.5B.2` rows keep `"governanceVersion" = 1` and stay untouched at rest across all 6 statuses with unavailable actors preserved as `NULL`.
  2. When a `v1` row transitions forward after migration (e.g., legacy `COMMITTEE_REVIEW -> APPROVED`), the trigger enforces the legal transition graph and mandates the *new* stage's actor + timestamp (`approvedByUserId`, `approvedAt`) **without** forcing fabrication of unavailable historical prior stages (`submittedByUserId`, `scrutinizedByUserId`). Once any actor/timestamp is set on `v1`, it becomes immutable and participates in all pairwise SoD `CHECK`s.
  3. All post-migration inserts **must** start at `"governanceVersion" = 2` (enforced by `BEFORE INSERT` trigger) where 100% of current and prior actors/timestamps are mandatory.

---

## 6. Final SQL Constraints and Offline SQL-Parity Tests

### Hardened Constraints & Trigger in `migration.sql` (`L504–L715`)

1. **`fdr_release_requests_governance_version_chk` (`L505–L507`):** `"governanceVersion" IS NOT NULL AND "governanceVersion" IN (1, 2)`
2. **`fdr_release_requests_sod_submitter_distinct_chk` (`L508–L513`):** Submitter `<>` `scrutinizedByUserId`, `approvedByUserId`, **`rejectedByUserId`**, and `disbursedByUserId` via explicit two-valued `("a" IS NULL OR "b" IS NULL OR "a" <> "b")` predicates.
3. **`fdr_release_requests_sod_scrutinizer_disburser_chk` (`L514–L516`):** `("scrutinizedByUserId" IS NULL OR "disbursedByUserId" IS NULL OR "scrutinizedByUserId" <> "disbursedByUserId")`
4. **`fdr_release_requests_sod_approver_disburser_chk` (`L517–L519`):** `("approvedByUserId" IS NULL OR "disbursedByUserId" IS NULL OR "approvedByUserId" <> "disbursedByUserId")` *(Intentionally omits `scrutinizedByUserId <> approvedByUserId` so audited committee escalation exceptions work in interactive transactions, while `scrutinized <> disbursed` and `approved <> disbursed` still hold unconditionally.)*
5. **`fdr_release_requests_actor_timestamp_pair_chk` (`L520–L525`):** Symmetric `(actor IS NULL) = (timestamp IS NULL)` for all 4 transition pairs (`scrutinized`, `approved`, `rejected`, `disbursed`).
6. **`fdr_release_requests_stage_actor_consistency_chk` (`L526–L607`):** Strictly two-valued disjunction separating `"governanceVersion" = 2` (full current + prior actor/timestamp requirements + prohibited future/incompatible actors per exact `ReleaseRequestStatus`) and `"governanceVersion" = 1` (prohibited future/incompatible actors), plus strict v2 chronology guards (`approvedAt >= scrutinizedAt`, `rejectedAt >= scrutinizedAt`, `disbursedAt >= approvedAt`).
7. **`fdr_release_requests_enforce_governance_write()` + `fdr_release_requests_governance_guard_trg` (`L613–L715`):** `BEFORE INSERT OR UPDATE` trigger blocking `v1` inserts, `2 -> 1` downgrades, mutation/erasure of recorded provenance columns, invalid workflow jumps (`CASE OLD."status"::text`), and stage transitions missing target actor/timestamp.

### Offline Test Architecture ([phase06GovernanceSchemaMigration.test.ts](file:///c:/Users/Kishore/OneDrive/Desktop/SIH%202026/src/lib/fdr/__tests__/phase06GovernanceSchemaMigration.test.ts))

- `extractSqlCheckExpression` + `compileSqlCheck3VL` extract the exact `CHECK (...)` SQL expressions from `migration.sql` and execute them under recursive-descent PostgreSQL Kleene 3VL (`true | false | null=UNKNOWN`), asserting **zero `UNKNOWN` evaluations** alongside pass/fail across **11** test suites:
  - Test `1`–`5`: `16`/`31` reconciliation, `ReleaseRequestStatus` exact 6-enum reconciliation, `governanceVersion`/`rejectedByUserId`/`rejectedAt` schema & `15` `ON DELETE RESTRICT` FKs, 48-cell role/designation 3VL evaluation, membership/jurisdiction/renewal guards.
  - Test `6`–`11`: All `6` valid governed statuses + both `REJECTED` paths (`SUBMITTED -> REJECTED` and `UNDER_SCRUTINY/COMMITTEE_REVIEW -> REJECTED`), every missing current/prior actor & timestamp, prohibited future actors, all 4 actor/timestamp pairing mismatches, backward timestamps, all 6 prohibited vs permitted SoD combinations, legacy `v1` compatibility at rest & in forward disbursement, `NULL`/`UNKNOWN`/invalid `governanceVersion` resistance, and trigger anti-bypass/immutability/transition invariants.

---

## 7. Validation Results

All checks executed directly after final edits (zero DB mutations):

| Validation Command | Outcome | Exact Output Summary |
|---|---|---|
| `node --experimental-strip-types --test src/lib/fdr/__tests__/phase06GovernanceSchemaMigration.test.ts` | **PASS (`11/11`, exit `0`)** | `11` tests, `1` suite, `11` pass, `0` fail, `0` skipped (`50.23ms` suite / `744.13ms` process). |
| `npm run test:unit` | **PASS (`358/358`, exit `0`)** | `358` tests, `78` suites, `358` pass, `0` fail, `0` skipped (`79,458.6ms`). Runs isolated against `127.0.0.1:59999`. |
| `npx prisma validate --config prisma7.config.ts` | **PASS (exit `0`)** | `Loaded Prisma config from prisma7.config.ts.` -> `The schema at prisma\schema.prisma is valid 🚀`. |
| `npx eslint src/lib/fdr/__tests__/phase06GovernanceSchemaMigration.test.ts` | **PASS (exit `0`)** | `0` errors, `0` warnings on hardened test file. *(Repo-wide `npm run lint` prior run showed `0` errors, `193` pre-existing warnings.)* |
| `npx tsc --noEmit` | **PASS FOR AUTHORED CODE (`0` new errors)** | Exit `1` solely due to `17` pre-existing deferred Prisma 7 lines in `e2e/fdr.spec.ts` (`L66`), `stage2dPostgresRuntime.test.ts` (`L158–358`), and `supabasePostgresIntegration.test.ts` (`L87–205`). **`0` TS errors** in `phase06GovernanceSchemaMigration.test.ts` or `src/app/**`/`src/lib/**` runtime. |
| `git status --short` & migration count | **PASS (`17` directories)** | Only `prisma/schema.prisma`, `20261220172500_phase06_governance_rbac_sod_schema/`, `phase06GovernanceSchemaMigration.test.ts`, reports (`1.5B.2`, `1.5B.2.1`), and preserved preflight `1.5B.1.3`. |

---

## 8. Explicit Confirmation That No Migration Was Applied

- Neither `prisma migrate dev`, `prisma migrate deploy`, `prisma db push`, `prisma migrate reset`, `prisma db seed`, nor raw SQL DDL/DML was executed against `127.0.0.1:5434/fdr_phase26_test`, shared Supabase, or any other PostgreSQL server.
- Local PostgreSQL (`127.0.0.1:5434/fdr_phase26_test`) remains untouched at its `16`-migration Priority `1.5B.1.3` baseline (`0` release requests).

---

## 9. Remaining Risks & Priority `1.5B.3` Prerequisites

1. **PostgreSQL Live Trigger & DDL Runtime Verification Pending (`1.5B.3`):** While all SQL `CHECK` constraints were parsed and evaluated under PostgreSQL 3VL offline, actual PostgreSQL 16 execution of the `PL/pgSQL` `BEFORE INSERT OR UPDATE` trigger (`fdr_release_requests_enforce_governance_write`) can only be verified once Priority `1.5B.3` applies migration `20261220172500_phase06_governance_rbac_sod_schema` to isolated `127.0.0.1:5434/fdr_phase26_test`.
2. **Existing Release Runtime & Phase 04 Test Wiring Required in `1.5B.3`:**
   - `createReleaseRequestAtomic` ([lifecycleStateMachine.ts:811](file:///c:/Users/Kishore/OneDrive/Desktop/SIH%202026/src/lib/fdr/lifecycleStateMachine.ts#L811)) and `transitionReleaseRequest` ([lifecycleService.ts:1247](file:///c:/Users/Kishore/OneDrive/Desktop/SIH%202026/src/lib/fdr/lifecycleService.ts#L1247)) do not yet persist `submittedByUserId`, `scrutinizedByUserId`/`At`, `approvedByUserId`/`At`, `rejectedByUserId`/`At`, or `disbursedByUserId`/`At`; once `1.5B.2` is applied in `1.5B.3`, PostgreSQL will rightly reject those un-wired writes with `23514` until updated in `1.5B.3`.
   - [lifecycleIntegrityAndTransactions.test.ts:392-416](file:///c:/Users/Kishore/OneDrive/Desktop/SIH%202026/src/lib/fdr/__tests__/lifecycleIntegrityAndTransactions.test.ts#L392-L416) creates one single `"admin"` user without `regulatoryDesignation: "SYSTEM_ADMIN"` and reuses that single user as submitter and scrutinizer; `1.5B.3` must supply distinct actor personas (`applicant` submitter vs `scrutiny_officer` scrutinizer) and adjust line `598` cleanup order before running `test:db:local`.
3. **Committee Escalation (`scrutinizer = approver`) & `IN`-memory Vault Fallback:** Audited `scrutinizedByUserId = approvedByUserId` exceptions and live role/jurisdiction checks (`REGIONAL_DIRECTOR`, `CENTRAL_AUDIT_INSPECTOR`, `FINANCE_BANK_LIAISON`) remain interactive `$transaction` responsibilities in `1.5B.3`. Also note `transitionReleaseRequest` (`L1079`) still silently swallows DB errors via an `inMemoryReleaseRequestsVault` fallback which must be fail-closed (`503`) in `1.5B.3`.
4. **Shared Supabase Preflight Pending:** Separate read-only row audit on shared Supabase remains required before deploying `1.5B.2` beyond isolated local PostgreSQL.

---

### **Final Status: PASS — RELEASE GOVERNANCE INVARIANTS VERIFIED**
*(Ready for explicit operator authorization to begin Priority `1.5B.3`.)*
