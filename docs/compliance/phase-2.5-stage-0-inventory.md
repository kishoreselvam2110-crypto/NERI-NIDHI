# FDR GUARDIAN AI — PHASE 2.5
## Stage 0: Read-Only Repository Inventory & Implementation Architecture

**Project:** SIH26265 — Streamline of Security Deposit / FDR Portal  
**System:** FDR Guardian AI  
**Workspace:** `C:\Users\Kishore\OneDrive\Desktop\SIH 2026`  
**Branch:** `feature/fdr-ocr-ml`  
**Head Commit:** `fdac6a00b35ff0326a1a33a655a8ed62c413e988`  
**Stage:** Stage 0 — Read-Only Inventory and Implementation Design  
**Status:** Strictly Read-Only (Zero Code or Data Modifications)  
**Governing Authority:** Explicit Scoped Phase 2.5 Authorization with Staged Approval Model  

---

## 1. Starting Git State

The repository was inspected via read-only Git commands.

- **Current Branch:** `feature/fdr-ocr-ml`
- **Current HEAD Commit:** `fdac6a00b35ff0326a1a33a655a8ed62c413e988` (`feat(ui): complete FDR Guardian AI institutional dashboard redesign`)
- **Staged Changes (`git diff --cached --stat`):** Empty (0 staged changes).
- **Unstaged Working Tree Changes (`git diff --stat`):** 54 modified files, 2,942 insertions(+), 2,521 deletions(-).
- **Untracked Files (`git ls-files --others --exclude-standard`):**
  - `docs/compliance/phase-2.4-independent-runtime-verification.md`
  - `docs/ml/` (11 research audit and training documents)
  - `ml-prototype/ocr/` (16 isolated prototype scripts and configurations)
  - `prisma/migrations/20261107200000_durable_assignments_and_storage_reconciliation/migration.sql`
  - `src/components/ui/ThemeProvider.tsx`
  - `src/lib/fdr/__tests__/phase23Remediation.test.ts`
  - `src/lib/fdr/__tests__/realDataContainment.test.ts`
  - `src/lib/fdr/errors.ts`

---

## 2. Existing User Modifications Preserved

All 54 tracked working tree modifications are intact and preserved without modification:
- Frontend UI components: `FdrControlRoom.tsx`, `FdrForensicWorkbench.tsx`, `RegulatoryCommandCenter.tsx`, `MaturityRadarView.tsx`, `EvidenceDiscrepancyWorkbench.tsx`, `MetadataFieldRow.tsx`, `AppShell.tsx`, `Sidebar.tsx`, `TopHeader.tsx`.
- Backend services: `lifecycleService.ts`, `service.ts`, `bankVerificationProvider.ts`, `fdrStorage.ts`, `riskEngine.ts`, `ocrEngine.ts`.
- API route handlers: 19 dynamic route files under `src/app/api/fdr/`.
- Schema & migrations: `prisma/schema.prisma` and `prisma/migrations/20261107200000_durable_assignments_and_storage_reconciliation/`.
- No files have been reset, cleaned, stashed, checked out, or deleted.
- Quarantined synthetic research artifacts in `%LOCALAPPDATA%\Temp\fdr_ocr_research_data` and `ml-prototype/ocr/` remain isolated and untouched.

---

## 3. Phase 2.4 Findings Independently Confirmed or Disproved

| Finding ID | Phase 2.4 Classification | Stage 0 Verification Status | Detailed Verification Result |
|:---|:---:|:---:|:---|
| **BLK-24-01** | `Critical` | **CONFIRMED** | Migration `20261107200000_durable_assignments_and_storage_reconciliation/migration.sql` exists and contains valid PostgreSQL DDL with a partial unique index. However, it is **NOT DEPLOYED** to the external database because `db.djpyafebswcydvexdqzc.supabase.co:5432` is unreachable in the sandbox environment (`PrismaClientInitializationError: P1001`). Production deployment is prohibited. |
| **BLK-24-02** | `Major` | **CONFIRMED** | In `src/app/fdr/FdrForensicWorkbench.tsx` line 614, the "Institution Identification Code" metadata row hardcodes `verificationState="BANK_CONFIRMED"` even though the source is `"AICTE Regulatory Authority Registry"`. Furthermore, `MetadataFieldRow.tsx` lines 5–13 currently lacks a `REGISTRY_VERIFIED` state in `FieldVerificationState`. |
| **BLK-24-03** | `Medium` | **CONFIRMED** | In `src/lib/storage/fdrStorage.ts` lines 86–95, `recordStorageCleanupJob()` catches database errors with `console.warn` and returns silently. If `deleteDocument()` fails (e.g. file lock) AND PostgreSQL is offline/unreachable, uncommitted uploaded bytes remain orphaned on disk with zero database or journal tracking. |
| **BLK-24-04** | `Minor` | **CONFIRMED** | In `src/lib/fdr/lifecycleService.ts` lines 230–246, if a concurrent active-assignment collision triggers Prisma error `P2002` (PostgreSQL `23505`), the catch block calls `markDatabaseUnreachable()` and throws `DatabaseUnavailableError`, which `src/app/api/fdr/[fdrId]/assignments/route.ts` incorrectly maps to HTTP 503 instead of HTTP 409 Conflict. |
| **BLK-24-05** | `Minor` | **CONFIRMED** | While 23/23 unit tests pass, there is **zero live end-to-end HTTP integration test coverage** across the 19 route files and 27 handlers. All tests run in-process against service functions or check AST string patterns. |

---

## 4. Exact Source References and Line Numbers

### 4.1 BLK-24-02 Source References
- **`src/app/fdr/FdrForensicWorkbench.tsx` (Lines 608–616):**
  ```tsx
  {/* 2. Institution ID */}
  <MetadataFieldRow
    label="Institution Identification Code"
    extractedValue={selectedInstrument?.institutionId}
    submittedValue={selectedInstrument?.institutionId}
    confidence={100}
    source="AICTE Regulatory Authority Registry"
    verificationState="BANK_CONFIRMED"
    hasBoundingBox={false}
  />
  ```
- **`src/components/fdr/workbench/MetadataFieldRow.tsx` (Lines 5–13, 77–130):**
  - Line 5: `FieldVerificationState` definition lacks `"REGISTRY_VERIFIED"`.
  - Lines 77–130: Badges implemented for `BANK_CONFIRMED`, `BANK_ENDORSEMENT_REVIEWED`, `MANUAL_LIEN_MARKED`, `DATA_MISMATCH`, `PENDING`, `UNAVAILABLE`, `SANDBOX`. No renderer exists for registry verification.

### 4.2 BLK-24-03 Source References
- **`src/lib/storage/fdrStorage.ts` (Lines 86–95):**
  ```ts
  if (!isDatabaseExpectedOnline()) {
    console.warn(`[StorageCleanup] Database offline: cannot persist cleanup job for storageKey ${params.storageKey}`);
    return;
  }
  ```
  If `deleteDocument` throws and `isDatabaseExpectedOnline()` is false (or `prisma.fdrStorageCleanupJob.upsert` throws), the function returns and the orphaned file is never tracked.

### 4.3 BLK-24-04 Source References
- **`src/lib/fdr/lifecycleService.ts` (Lines 230–246):**
  ```ts
  } catch (err: unknown) {
    if (err instanceof DocumentNotFoundError) {
      throw err;
    }
    ...
    markDatabaseUnreachable();
    throw new DatabaseUnavailableError(
      `Database write failed: assignment could not be durably committed: ${error.message}`,
      { cause: err }
    );
  }
  ```
- **`src/app/api/fdr/[fdrId]/assignments/route.ts` (Lines 103–116):**
  Maps `DatabaseUnavailableError` to HTTP 503 `DATABASE_UNAVAILABLE`.

### 4.4 BLK-24-05 Source References
- `package.json`: Test script runs `node --experimental-strip-types --test src/lib/__tests__/*.test.ts src/lib/fdr/__tests__/*.test.ts`.
- No HTTP test server, supertest, or live network route dispatcher exists.

### 4.5 BLK-24-01 Source References
- `prisma/migrations/20261107200000_durable_assignments_and_storage_reconciliation/migration.sql` (Lines 1–46).
- `prisma/schema.prisma` (Lines 570–606).

---

## 5. Proposed Implementation for Each Blocker

### 5.1 Stage 1: BLK-24-02 (Registry / Lien State UI Integrity)
1. **Extend `FieldVerificationState` in `src/components/fdr/workbench/MetadataFieldRow.tsx`:**
   Add `"REGISTRY_VERIFIED"` to the union type:
   ```ts
   export type FieldVerificationState =
     | "BANK_CONFIRMED"
     | "BANK_ENDORSEMENT_REVIEWED"
     | "MANUAL_LIEN_MARKED"
     | "REGISTRY_VERIFIED"
     | "DATA_MISMATCH"
     | "PENDING"
     | "UNAVAILABLE"
     | "SANDBOX";
   ```
2. **Add Registry Verified Badge in `MetadataFieldRow.tsx`:**
   Render an indigo pill badge with an institutional registry shield icon and title:
   `"Authoritative institutional regulatory registry verified — Not bank channel confirmed"`.
3. **Correct `FdrForensicWorkbench.tsx` (Line 614):**
   Change `verificationState="BANK_CONFIRMED"` to `verificationState="REGISTRY_VERIFIED"`.
4. **Regression Testing:**
   Add dedicated assertions in `src/lib/fdr/__tests__/` verifying that AICTE registry metadata is strictly typed and rendered as `REGISTRY_VERIFIED` and never as `BANK_CONFIRMED`.

### 5.2 Stage 2: BLK-24-03 (Durable Storage Recovery Journal)
1. **Private Append-Only Recovery Journal in `src/lib/storage/fdrStorage.ts`:**
   - Define a private local journal path: `path.join(process.cwd(), "storage", "private", ".cleanup-journal.jsonl")`.
   - When `deleteDocument(storageKey)` fails AND database upsert is unavailable or throws, atomically append an entry to `.cleanup-journal.jsonl`:
     ```json
     {"id":"uuid","storageKey":"fdr_doc_...","sha256Checksum":"...","fileSizeBytes":1234,"reason":"ROLLBACK_UNCOMMITTED_UPLOAD","error":"...","timestamp":"2026-11-07T...","attempts":1}
     ```
2. **Reconciliation Integration:**
   - Update `reconcilePendingStorageCleanups()` to read entries from the local journal in addition to PostgreSQL.
   - **Critical Safety Guard:** Query `prisma.fdrDocument.findUnique({ where: { storageKey } })`. If the document was committed, mark as superseded in journal and **never delete the file**.
   - If uncommitted and safe to delete, unlink file and remove journal entry atomically.
3. **Deployment Limitation Disclosure:**
   Document in code comments and compliance logs that a local journal is durable only across process restarts on persistent storage volumes; container recreation without volume mounts requires cloud object lifecycles.

### 5.3 Stage 3: BLK-24-04 (Assignment Concurrency Conflict Handling)
1. **Domain Error in `src/lib/fdr/errors.ts`:**
   Define `AssignmentConflictError`:
   ```ts
   export class AssignmentConflictError extends Error {
     readonly code = "ASSIGNMENT_CONFLICT";
     constructor(message: string = "An active reviewer assignment already exists for this instrument or was updated concurrently.") {
       super(message);
       this.name = "AssignmentConflictError";
     }
   }
   ```
2. **Specific Constraint Interception in `lifecycleService.ts`:**
   Intercept Prisma known request errors with `code === "P2002"`:
   Check if `target` or `message` references `fdr_assignments_fdrId_active_unique_idx` or `fdrId` on model `FdrAssignment`.
   If matched: Throw `new AssignmentConflictError(...)` **WITHOUT calling `markDatabaseUnreachable()`**.
3. **HTTP 409 Conflict Response in `src/app/api/fdr/[fdrId]/assignments/route.ts`:**
   Catch `AssignmentConflictError` and return:
   ```ts
   return NextResponse.json(
     { error: "ASSIGNMENT_CONFLICT", code: "ASSIGNMENT_CONFLICT", message: error.message },
     { status: 409 }
   );
   ```

### 5.4 Stage 4: BLK-24-05 (HTTP Integration Test Harness)
1. **Lightweight Network Test Server:**
   - Create an integration test runner (`src/lib/fdr/__tests__/apiHttpIntegration.test.ts`) that boots a local Node.js HTTP bridge or binds Next.js route handlers to a test server port on `127.0.0.1`.
   - Issues real network HTTP requests using `fetch()` over localhost.
2. **Verification Suite:**
   - Real HTTP GET requests (`/api/fdr/command-center`, `/api/fdr/[fdrId]/assignments`, `/api/fdr/export`).
   - Unauthorized request handling (401 / 403).
   - Nonexistent resource handling (404).
   - Database unavailable handling (503 truthful failure).
   - Real-data-only check: Assert zero synthetic fallback data served over HTTP.

### 5.5 Stage 5: BLK-24-01 (Migration Readiness and Isolated Validation)
1. **Readiness Checklist & SQL Validation:**
   - Validate migration SQL compatibility with PostgreSQL 14/15/16.
   - Provide non-destructive pre-flight verification script.
2. **Status Determination:**
   - Confirm that production deployment is strictly unauthorized.
   - If an isolated, disposable test PostgreSQL database is authorized by the owner, run `prisma migrate deploy` against the test target.
   - Otherwise, mark runtime deployment `BLOCKED` with full deployment documentation and rollback SQL.

---

## 6. Potential Side Effects & Mitigations

| Stage | Potential Side Effect | Mitigation Strategy |
|:---|:---|:---|
| **Stage 1 (BLK-24-02)** | UI layout shifts or styling inconsistencies with new badge. | Re-use existing badge dimensions, font sizes (`text-[10px]`), and padding from `MetadataFieldRow.tsx`. Run `npm run lint` and `npx tsc --noEmit`. |
| **Stage 2 (BLK-24-03)** | Journal file I/O contention or permission errors. | Use atomic file appending (`fs.promises.appendFile` with `flag: 'a'`), restrict directory permissions, and encapsulate with safe try/catch error handling. |
| **Stage 3 (BLK-24-04)** | Mistranslating non-assignment unique constraint violations to 409. | Strictly verify `err.meta.target` or `err.message` for `fdr_assignments_fdrId_active_unique_idx` or model `FdrAssignment`. |
| **Stage 4 (BLK-24-05)** | Port collisions or hanging server processes during tests. | Use ephemeral port `0` (`server.listen(0)`), ensure `server.close()` in `test.after()`, and enforce a strict 5-second per-test timeout. |
| **Stage 5 (BLK-24-01)** | Accidental connection to production database. | Enforce environment validation: verify `DATABASE_URL` is explicitly non-production before any test migration. |

---

## 7. Required Tests

1. **Stage 1:**
   - `test("AICTE registry metadata renders REGISTRY_VERIFIED badge and never BANK_CONFIRMED")`
   - `test("FieldVerificationState supports all 8 verification tiers")`
2. **Stage 2:**
   - `test("Storage double-fault appends to local recovery journal when DB is offline")`
   - `test("Reconciliation preserves committed document and deletes only uncommitted journal files")`
3. **Stage 3:**
   - `test("Concurrent active assignment P2002 collision throws AssignmentConflictError and returns HTTP 409")`
   - `test("Unrelated P2002 error does not return 409 Conflict")`
   - `test("P2002 error does not trigger markDatabaseUnreachable()")`
4. **Stage 4:**
   - `test("Live HTTP GET /api/fdr/command-center returns 503 when DB offline")`
   - `test("Live HTTP GET /api/fdr/[fdrId] returns 404 for missing instrument")`
   - `test("Live HTTP POST /api/fdr/[fdrId]/assignments rejects unauthorized requests with 401")`
   - `test("Live HTTP routes serve zero synthetic or mock records")`

---

## 8. Database Dependencies

- **Current Database Status:** Remote database (`db.djpyafebswcydvexdqzc.supabase.co:5432`) is offline/unreachable in sandbox (`P1001`).
- **Production Migration Prohibition:** Absolutely no migrations will be deployed to production.
- **Stage 1–4 Execution:** Designed to run with mock database clients and unit/HTTP boundaries, requiring zero live production database writes.
- **Stage 5 Execution:** Requires an explicitly authorized, isolated, disposable PostgreSQL database. If unavailable, runtime migration validation will remain `BLOCKED`.

---

## 9. Security Risks & Mitigations

1. **Path Traversal on Storage Journal:** All storage keys are validated against `STORAGE_KEY_REGEX = /^[a-zA-Z0-9_-]{10,128}$/` and resolved through `resolveSafePath()` to guarantee confinement to `storage/private/fdr-documents`.
2. **Data Leakage in Error Responses:** Error responses for 409, 503, and 500 sanitize database internal connection details and query strings.
3. **Journal Access Control:** The recovery journal is located in `storage/private/`, completely outside `public/` and inaccessible via Next.js routing.

---

## 10. Rollback Strategy for Each Stage

Because changes are implemented incrementally in isolated stages:
- **Stage 1:** Can be rolled back by reverting edits to `MetadataFieldRow.tsx` and `FdrForensicWorkbench.tsx`.
- **Stage 2:** Can be rolled back by removing journal helper functions from `fdrStorage.ts`.
- **Stage 3:** Can be rolled back by removing `AssignmentConflictError` from `errors.ts` and reverting the catch blocks in `lifecycleService.ts` and `assignments/route.ts`.
- **Stage 4:** Can be rolled back by deleting the newly created test file `src/lib/fdr/__tests__/apiHttpIntegration.test.ts`.
- **Stage 5:** Read-only analysis and deployment documentation; zero schema or production database modifications to roll back.

---

## 11. Recommended Implementation Order

```
[ Stage 0: Read-Only Inventory ]  <-- COMPLETED
              │
              ▼
[ Stage 1: BLK-24-02 Registry / Lien UI Integrity ]  <-- READY FOR APPROVAL
              │
              ▼
[ Stage 2: BLK-24-03 Durable Storage Recovery Journal ]
              │
              ▼
[ Stage 3: BLK-24-04 Assignment Conflict HTTP 409 ]
              │
              ▼
[ Stage 4: BLK-24-05 Live HTTP Integration Test Harness ]
              │
              ▼
[ Stage 5: BLK-24-01 Migration Readiness & Isolated Validation ]
              │
              ▼
[ Final Regression & Revalidation Report ]
```

---

## 12. Explicit List of Operations Requiring Additional Approval

Under the governing project rules, **each of the following stages requires explicit, individual user authorization before execution**:

1. **Authorization to execute Stage 1:** Modifying `src/components/fdr/workbench/MetadataFieldRow.tsx` and `src/app/fdr/FdrForensicWorkbench.tsx` to fix BLK-24-02.
2. **Authorization to execute Stage 2:** Modifying `src/lib/storage/fdrStorage.ts` to implement the append-only recovery journal for BLK-24-03.
3. **Authorization to execute Stage 3:** Modifying `src/lib/fdr/errors.ts`, `src/lib/fdr/lifecycleService.ts`, and `src/app/api/fdr/[fdrId]/assignments/route.ts` for BLK-24-04.
4. **Authorization to execute Stage 4:** Creating the live HTTP integration test harness in `src/lib/fdr/__tests__/` for BLK-24-05.
5. **Authorization to execute Stage 5:** Running migration validation against an authorized isolated test database (or producing migration readiness documentation).

---

## Execution Halt Notice

Stage 0 is complete. **Zero source files have been modified.**  
Execution is halted in accordance with Section 13.
