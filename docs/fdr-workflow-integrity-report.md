# PHASE 04 — FDR LIFECYCLE, TRANSACTION SAFETY AND DATA INTEGRITY REPORT

**Project:** FDR Guardian AI — SIH 2026 (`SIH26265`)  
**Workspace:** `C:\Users\Kishore\OneDrive\Desktop\SIH 2026`  
**Phase Status:** **COMPLETED & LIVE VERIFIED** — Explicit 3-dimensional state machines, Verified Register Acceptance Policy, PostgreSQL `CHECK` and partial `UNIQUE` constraints, `Prisma.Decimal` monetary arithmetic, IST calendar-day normalization, optimistic concurrency control, idempotency keys, and SHA-256 tamper-detection audit chaining verified against live Supabase PostgreSQL.

---

## 1. Independent 3-Dimensional FDR State Machines

All three orthogonal dimensions on `FdrInstrument` plus `FdrReleaseRequest` are explicitly modeled and enforced server-side in `src/lib/fdr/lifecycleStateMachine.ts` and `src/lib/fdr/lifecycleService.ts`:

| Dimension | Valid Transitions Enforced | Invariants |
| :--- | :--- | :--- |
| **`FdrVerificationState`** | `PENDING -> {VERIFIED, DEFICIENT, REJECTED}`<br>`DEFICIENT -> {PENDING, VERIFIED, REJECTED}`<br>`VERIFIED -> {DEFICIENT, REJECTED}`<br>`REJECTED -> {}` | AI/OCR/ELA outputs cannot authorize `VERIFIED`; terminal `REJECTED` evidence is quarantined and never auto-deleted. |
| **`FdrAdministrativeState`** | `PLEDGED_ACTIVE -> {MATURED_PENDING_ACTION, RENEWED, RELEASE_PENDING, FORFEITED_ENCASHED}`<br>`MATURED_PENDING_ACTION -> {RENEWED, RELEASE_PENDING, FORFEITED_ENCASHED}`<br>`RELEASE_PENDING -> {RELEASED, PLEDGED_ACTIVE, MATURED_PENDING_ACTION, FORFEITED_ENCASHED}`<br>`RENEWED -> {}`, `RELEASED -> {}`, `FORFEITED_ENCASHED -> {}` | Direct transition `PLEDGED_ACTIVE -> RELEASED` or `MATURED_PENDING_ACTION -> RELEASED` is blocked; terminal `RELEASED` requires an `APPROVED`/`DISBURSED` `FdrReleaseRequest` and privileged role (`Finance & Bank Liaison Desk`, `AICTE Regional Director`, `Central Audit Inspector`, `admin`). |
| **`FdrRenewalState`** | `ORIGINAL -> {RENEWAL_REQUESTED, RENEWAL_IN_PROGRESS, REPLACED_SUPERSEDED}`<br>`RENEWAL_REQUESTED -> {RENEWAL_IN_PROGRESS, RENEWED_ACTIVE, REPLACED_SUPERSEDED, ORIGINAL}`<br>`RENEWAL_IN_PROGRESS -> {RENEWED_ACTIVE, REPLACED_SUPERSEDED}`<br>`RENEWED_ACTIVE -> {RENEWAL_REQUESTED, REPLACED_SUPERSEDED}`<br>`REPLACED_SUPERSEDED -> {}` | Predecessors are preserved immutably; a new successor `FdrInstrument` is inserted cleanly (`predecessorId`) instead of overwriting original records. |
| **`ReleaseRequestStatus`** | `SUBMITTED -> {UNDER_SCRUTINY, REJECTED}`<br>`UNDER_SCRUTINY -> {COMMITTEE_REVIEW, REJECTED}`<br>`COMMITTEE_REVIEW -> {APPROVED (if not BLOCKED_DEPENDENCY), REJECTED}`<br>`APPROVED -> {DISBURSED}` | Unresolved risk findings, missing NOC, or incomplete statutory tenure block `APPROVED`. |

---

## 2. Verified Register Acceptance Policy

`evaluateVerifiedRegisterEligibility()` (`src/lib/fdr/lifecycleStateMachine.ts`) gates entry into `verificationState = "VERIFIED"`:
1. **Private Document Evidence Required:** At least one `FDR_CERTIFICATE_SCAN` with non-null `storageKey` and `sha256Checksum` in private storage.
2. **Zero Open Suspicious Findings:** All `FdrRiskFinding` entries must be resolved (`isResolved === true`); unresolved submissions stay `PENDING`, `DEFICIENT`, or `REJECTED`.
3. **Genuine External Bank Verification:** Requires `responseOutcome === "EXTERNAL_VERIFIED"` from a non-sandbox provider (`providerKey !== "SANDBOX_GATEWAY"` and `providerMode !== "SANDBOX_SIMULATED"`).
4. **Human Regulatory Approval Only:** Rejects `initiatedByAiAutomation: true` and restricts approvals to `HUMAN_VERIFICATION_APPROVAL_ROLES`.
5. **Quarantine & Preservation:** Rejected, deficient, and superseded records preserve all documents, findings, and audit logs indefinitely (zero automatic purge).

---

## 3. Database Constraints, Transaction Guarantees & Optimistic Concurrency

Applied migration `20261207120000_phase04_lifecycle_transaction_integrity` on `prisma/schema.prisma`:

| Table | Database Constraints & Concurrency Controls Added |
| :--- | :--- |
| **`fdr_instruments`** | `currency TEXT NOT NULL DEFAULT 'INR'` (`CHECK ("currency" = 'INR')`), `version INTEGER NOT NULL DEFAULT 1`, `CHECK ("amount" > 0)`, `CHECK ("tenureMonths" > 0)`, `CHECK ("interestRate" >= 0)`, `CHECK ("predecessorId" IS NULL OR "predecessorId" <> "id")`, and partial unique index `fdr_instruments_predecessorId_unique_idx` (`UNIQUE ("predecessorId") WHERE "predecessorId" IS NOT NULL`) enforcing 1-to-1 replacement lineage at the database layer. |
| **`fdr_verification_events`** | `correlationId`, `reasonCode`, `idempotencyKey @unique` |
| **`fdr_renewal_requests`** | `idempotencyKey @unique`, `replacementFdrId`, `CHECK ("requestedTenureMonths" > 0)` |
| **`fdr_release_requests`** | `version INTEGER NOT NULL DEFAULT 1`, `idempotencyKey @unique`, `CHECK ("requestedAmount" > 0)` |
| **`fdr_alerts` & `fdr_risk_findings`** | `version INTEGER NOT NULL DEFAULT 1` for optimistic concurrency gating |
| **`fdr_audit_logs`** | `correlationId`, `reason`, `beforeStateJson`, `afterStateJson`, `previousHash`, `entryHash` |

### Atomic Prisma Transactions Enforced Across Services:
- **Verification State Transitions (`executeVerificationTransition`):** Checks Verified Register policy, updates `FdrInstrument` with `where: { id, version, verificationState }`, inserts `FdrVerificationEvent` (`idempotencyKey`), and appends chained `FdrAuditLog` inside one transaction.
- **Renewal & Replacement (`executeFdrRenewalReplacement`):** Replays idempotently via `idempotencyKey`, traverses ancestor lineage (`assertNoReplacementCycle`) to block cycles, creates new successor `FdrInstrument`, marks predecessor `REPLACED_SUPERSEDED` + `RENEWED` (optimistic `version` lock), creates `FdrRenewalRequest`, and writes two chained audit entries without touching predecessor financial columns.
- **Release Petitions (`createReleaseRequestAtomic` & `transitionReleaseRequest`):** Atomic creation + `RELEASE_PENDING` transition, plus optimistic `(status, version)` check during transitions synchronized with `FdrInstrument.administrativeState` (`RELEASED` on `DISBURSED`, rollback on `REJECTED`) inside `$transaction` (returning HTTP `409 Concurrency Conflict` on race).
- **Risk Resolution (`resolveRiskFinding` in `src/lib/fdr/riskEngine.ts`):** Interactive `$transaction` verifying `finding.fdrId === fdrId`, optimistic `(isResolved: false, version)` lock, and chained `FdrAuditLog`.
- **Alert Resolution (`resolveAlert` in `src/lib/fdr/alertEngine.ts`):** Interactive `$transaction` with optimistic `(isResolved: false, version)` lock and chained `FdrAuditLog`.
- **Bank Verification (`executeBankVerificationRequest` in `src/lib/fdr/bankVerificationProvider.ts`) & OCR Corrections (`recordFieldCorrection` in `src/lib/fdr/ocrEngine.ts`):** Atomic persistence of domain record + correction/request + chained `FdrAuditLog`.

---

## 4. Monetary & Temporal Correctness

- **Decimal & Currency Guardrails (`src/lib/fdr/money.ts`):**
  - Replaced binary floating-point capital summation (`reduce((a, b) => a + b.amount, 0)`) in `src/lib/fdr/calculations.ts` with `sumInrAmounts()` backed by `Prisma.Decimal` (eliminates `0.1 + 0.2 = 0.30000000000000004` IEEE-754 drift).
  - Replaced tolerance-based float comparisons in `src/lib/fdr/barcodeAnalyzer.ts` and `parseFloat` in `src/lib/fdr/ocrEngine.ts` with `compareInrAmounts()` and `toInrDecimal()`.
  - Enforced `assertInrCurrency()` rejecting non-INR inputs (`CurrencyBoundaryError`).
  - Active capital aggregation continues excluding `REPLACED_SUPERSEDED` and `RELEASED` instruments (while preserving `FORFEITED_ENCASHED` per documented Stage 3D.4 domain invariants).
- **Date & Timezone Determinism (`src/lib/fdr/calculations.ts`):**
  - Updated `calculateDaysDifference` to compute integer calendar-day differences normalized in `Asia/Kolkata` (`IST`, `+05:30`), ensuring identical `D=0`, `D=30`, `D=60`, `D=90` classification across morning and evening timestamps on the same Indian business day.

---

## 5. Audit Chain Guarantees & Honest Limitations

`recordFdrAuditLogTx()` and `verifyAuditHashChain()` (`src/lib/fdr/auditLog.ts`) link audit entries chronologically using SHA-256 (`previousHash` -> `entryHash`) alongside `actorId`, `actorName`, `actorRole`, `action`, `entityType`, `entityId`, `correlationId`, `reason`, `beforeStateJson`, `afterStateJson`, and UTC `createdAt`.

> **Explicit Security & Integrity Limitation:** Application-managed SHA-256 hash chaining detects post-hoc row alteration or unchained writes performed through standard application paths, **but is NOT inherently immutable against a privileged PostgreSQL administrator or superuser** who can run direct SQL `UPDATE`, `DELETE`, or `TRUNCATE` and recompute hashes. True write-once immutability requires exporting/shipping audit digests externally (e.g., append-only WORM storage) or revoking `UPDATE`/`DELETE` privileges from the application DB role alongside PostgreSQL RLS/trigger policies.

---

## 6. Verification Summary

- **Prisma Schema & Migration (`npx prisma migrate status`):** `15 migrations found in prisma/migrations`, `Database schema is up to date!`.
- **TypeScript (`npx tsc --noEmit`):** Passed (`exit code 0`).
- **Next.js Production Build (`npm run build`):** Passed (`exit code 0`, 15.1s compile; `ConcurrencyConflictError` resides in `src/lib/fdr/errors.ts` and `auditLog.ts` uses pure-TypeScript RFC 6234 SHA-256 + `globalThis.crypto.randomUUID()` so client components importing shared `riskEngine`/`lifecycleService` helpers bundle with zero `node:*` built-in errors).
- **Automated Test Suites (`node --test`, `87 / 87` passed across `19` suites, `0` failed, `0` skipped):**
  - `src/lib/fdr/__tests__/lifecycleIntegrityAndTransactions.test.ts` (live Supabase PostgreSQL run, 6/6 tests): Decimal arithmetic, INR formatting, foreign currency rejection, IST `D=0` alignment, explicit state transition blocks, Verified Register acceptance policy, cycle detection, SHA-256 audit chain tamper detection + UTF-8 Node `crypto` SHA-256 parity check, PostgreSQL `CHECK` constraint rejection (`-100.00`, self-predecessor), non-overwriting renewal + 1-replacement enforcement, idempotency replay, concurrent reviewer conflict detection (`ConcurrencyConflictError`), and simultaneous risk/release transition race protection.
  - `src/lib/fdr/__tests__/fdrCalculations.test.ts`: 6/6 passed
  - `src/lib/fdr/__tests__/phase3MaturityRadar.test.ts`: 28/28 passed
  - `src/lib/fdr/__tests__/riskEngine.test.ts`: 14/14 passed (live DB resolution included)
  - `src/lib/fdr/__tests__/lifecycleConfidenceStatus.test.ts`: 10/10 passed
  - `src/lib/auth/__tests__/productionAuthSecurity.test.ts`: 8/8 passed (live Supabase PostgreSQL session revocation & lockout)
  - `src/lib/auth/__tests__/authentication.test.ts`: 15/15 passed
