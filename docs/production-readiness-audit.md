# PHASE 00 — FDR GUARDIAN AI PRODUCTION READINESS AUDIT

**Project:** FDR Guardian AI — SIH 2026 — SIH26265  
**Workspace:** `C:\Users\Kishore\OneDrive\Desktop\SIH 2026`  
**Audit Date:** 2026-12-07  
**Mode:** Strictly Read-Only Repository & Runtime Assessment  
**Auditor Perspectives:** Principal Software Architect, PostgreSQL Engineer, Cybersecurity Auditor, Document-Forensics Engineer, DevOps Specialist

---

## 1. Verified Current Architecture

### 1.1 Runtime & Framework Stack (`package.json`, `tsconfig.json`, `next.config.ts`)
- **Framework:** Next.js `15.5.28` (App Router; `dev` uses `--turbopack`), React `19.1.0`, TypeScript `5` (`strict: true`, `allowImportingTsExtensions: true`, `noEmit: true`), Tailwind CSS `4`.
- **Database / ORM:** PostgreSQL via `@prisma/client` / `prisma` `6.19.3` (`src/lib/db.ts`, `prisma/schema.prisma`).
- **Build & Lint Posture (`next.config.ts`):**
  - `typescript.ignoreBuildErrors: false` (TypeScript errors fail builds).
  - `eslint.ignoreDuringBuilds: true` (skipped during `next build` to avoid Windows `FlatCompat` socket hang).
  - Global security headers configured in both `next.config.ts` and `src/middleware.ts`.
  - Root `src/app/layout.tsx` imports `DM_Sans` and `JetBrains_Mono` via `next/font/google`, creating an **outbound build-time dependency on `fonts.googleapis.com`**.

### 1.2 Complete `src/app` Route Surface
- **Pages:**
  - `GET /` (`src/app/page.tsx`) — Server redirect to `/fdr`.
  - `GET /fdr` (`src/app/fdr/page.tsx`, `src/app/fdr/FdrControlRoom.tsx`, `src/app/fdr/FdrForensicWorkbench.tsx`) — Multi-tab surveillance console (`overview`, `workbench`, `register`, `discrepancies`, `audit`, `reports`, `maturity`, `lifecycle`, `releases`, `renewals`, `trust-guard`, `alerts`, plus `documents` support).
  - `GET /admin/dashboard` (`src/app/admin/dashboard/page.tsx`, `DashboardClient.tsx`) — Institutional application scrutiny station. Note: `page.tsx` renders `<DashboardClient />` without calling `fetchApplications()`, so `initialApplications` defaults to `[]`.
  - **Missing UI Route:** No `/login`, `/register`, or password-reset page exists anywhere in `src/app/`.
- **API Route Handlers (`src/app/api/`):**
  - Auth: `/api/auth/login` (`POST`), `/api/auth/logout` (`POST`), `/api/auth/me` (`GET`), `/api/auth/provision-admin` (`POST`).
  - Telemetry & Releases: `/api/fdr/sync` (`GET`), `/api/fdr/releases` (`GET`), `/api/fdr/releases/[requestId]` (`GET`, `PATCH`).
  - Instrument Operations: `/api/fdr/[fdrId]/assignments` (`GET`, `POST`), `/api/fdr/[fdrId]/lifecycle` (`GET`), `/api/fdr/[fdrId]/verify-bank` (`POST`, `GET`), `/api/fdr/[fdrId]/findings` (`GET`), `/api/fdr/[fdrId]/findings/[findingId]` (`PATCH`).
  - Document Vault & Forensics: `/api/fdr/[fdrId]/documents` (`GET`, `POST`), `download`, `ocr`, `corrections`, `metadata`, `barcodes`, `ela`, `ela/image`, `layout`, `visual-regions`, `visual-regions/[regionId]`.
- **Server Actions (`"use server"`):**
  - `src/lib/fdr/service.ts`: `getCommandCenterData`, `confirmBankLienAction`, `submitFdrRenewalAction`, `getFdrDocuments`, `resolveRiskFindingServerAction`, `getFdrRiskEvaluationServerAction`, `requestBankVerificationAction`, `getBankVerificationHistoryAction`, `submitFieldCorrectionAction`, `requestAdditionalEvidenceAction`, `getFdrForensicDetailsAction`.
  - `src/app/admin/dashboard/actions.ts`: `updateApplicationScrutiny`, `fetchApplications`.

### 1.3 Components & Design System
- **Shell:** `src/components/shell/` (`AppShell.tsx`, `Sidebar.tsx`, `TopHeader.tsx`, `GlobalSearchModal.tsx`, `NotificationDrawer.tsx`, `KeyboardShortcutsModal.tsx`), driven by 12 canonical routes in `src/lib/navigation.ts`.
- **UI Primitives:** `src/components/ui/` (25+ custom Tailwind primitives: `Badge`, `Button`, `Card`, `ConfirmDialog`, `DataTable`, `Dialog`, `Drawer`, `Dropdown`, `EmptyState`, `ErrorState`, `IconButton`, `Input`, `LoadingSkeleton`, `LoadingState`, `MetricCard`, `SearchInput`, `Select`, `StatusBadge`, `StatusIndicator`, `Table`, `Tabs`, `ThemeProvider`, `Toast`, `Tooltip`, `icons`).
- **FDR Domain Views:** `RegulatoryCommandCenter.tsx`, `MaturityRadarView.tsx`, `ForensicDocumentViewer.tsx`, `EvidenceDiscrepancyWorkbench.tsx`, `InstrumentLifecycleExplorer.tsx`, `InstrumentQuickDetailDrawer.tsx`, `ReleaseReadinessView.tsx`, `NotificationCenter.tsx`, `SyncStatusIndicator.tsx`, `bento/*`, `workbench/MetadataFieldRow.tsx`, `workbench/ForensicEvidenceCard.tsx`.

### 1.4 Verified Execution Paths Across All 16 Prisma Models

| Model | Schema Status | Actual Runtime Execution Paths Observed | Key Execution Gaps |
| :--- | :--- | :--- | :--- |
| `FdrInstrument` | Defined (`fdr_instruments`) | Queried/updated in `service.ts`, `lifecycleService.ts`, `documents/route.ts`, `assignments/route.ts`, `findings/route.ts`, `verify-bank/route.ts`. | `submitFdrRenewalAction` updates `renewalState` outside a transaction. |
| `FdrDocument` | Defined (`fdr_documents`) | Created inside `prisma.$transaction` in `POST /api/fdr/[fdrId]/documents`; read in `download`, `ocr`, `ela`, `metadata`, `barcodes`, `layout`, `visual-regions`, `corrections`, `service.ts`, `fdrStorage.ts`. | Sub-resource `GET` routes check `dbDoc.fdr.institutionId` but most (unlike `download/route.ts`) do not reject `dbDoc.fdrId !== fdrId`. |
| `DocumentExtraction` | Defined (`document_extractions`) | Created via `OcrTransactionCoordinator.stage()` in upload `$transaction` and `ocr/route.ts`; updated in `ocrEngine.ts:recordFieldCorrection`. | `parseFloat` / `new Date` in `recordFieldCorrection` lack pre-validation before Prisma update. |
| `DocumentFieldCorrection` | Defined (`document_field_corrections`) | Created inside `prisma.$transaction` in `ocrEngine.ts:recordFieldCorrection` (called by `corrections/route.ts` and `service.ts:submitFieldCorrectionAction`). | Server action path trusts client-passed `officerId`/`officerRole` without session auth. |
| `DocumentMetadata` | Defined (`document_metadata`) | Persisted inside upload `$transaction` via `persistDocumentMetadata` and read/backfilled in `metadata/route.ts`. | `metadata/route.ts` has residual `findInMemoryDocument` fallback branch. |
| `DocumentBarcode` | Defined (`document_barcodes`) | Decoded (`jsqr` + `@zxing/library`) and persisted inside upload `$transaction` via `persistDocumentBarcodes` and `barcodes/route.ts`. | None on core decode path; external verification URLs are never fetched (good). |
| `DocumentElaResult` | Defined (`document_ela_results`) | Persisted inside upload `$transaction` via `persistDocumentElaResult` and read in `ela/route.ts` / `ela/image/route.ts`. | Diagnostic heatmap `.dat` written via `saveDocument` outside DB tx without compensating cleanup tracking if upload fails. |
| `DocumentLayoutFinding` | Defined (`document_layout_findings`) | Persisted inside upload `$transaction` via `persistDocumentLayoutFindings` and read in `layout/route.ts`. | Derived from OCR word bounding boxes; zero findings when native/raster word extraction yields empty tokens. |
| `DocumentVisualRegion` | Defined (`document_visual_regions`) | Persisted inside upload `$transaction` via `persistDocumentVisualRegions`; reviewed via `PATCH .../visual-regions/[regionId]`. | Strictly `EXPERIMENTAL_HEURISTIC`; `visual-regions/[regionId]/route.ts` swallows audit log DB failure. |
| `FdrBankVerificationRequest` | Defined (`fdr_bank_verification_requests`) | Created and queried in `bankVerificationProvider.ts` (invoked by `POST/GET /api/fdr/[fdrId]/verify-bank` and `service.ts:requestBankVerificationAction`). | Production adapter is `UnconfiguredProductionBankProvider` (`NOT_CONFIGURED`); sandbox fixtures quarantined (`UNAVAILABLE`). |
| `FdrRiskFinding` | Defined (`fdr_risk_findings`) | Synthesized & persisted inside upload `$transaction` (`persistUnifiedRiskFindings`); resolved via `riskEngine.ts:resolveRiskFinding` and `PATCH .../findings/[findingId]`. | **`resolveRiskFinding()` catches DB errors and returns `{ success: true, riskCode: "RESOLVED_MOCK" }`.** |
| `FdrAlert` | Defined (`fdr_alerts`) | Synced, reconciled (`reconcileAlertWithInstrument`), and resolved in `alertEngine.ts` (invoked by `/api/fdr/sync`). | Falls back to process-local `inMemoryAlertsVault` when DB is unreachable. |
| `FdrRenewalRequest` | Defined (`fdr_renewal_requests`) | Created in `service.ts:submitFdrRenewalAction` (`prisma.fdrRenewalRequest.create`). | **Non-transactional** with `fdrInstrument.update`; no audit log; approximate `30 * tenureMonths` date math; no officer auth. |
| `FdrReleaseRequest` | Defined (`fdr_release_requests`) | Read in `service.ts`, `/api/fdr/releases`, `/api/fdr/releases/[requestId]`; transitioned in `lifecycleService.ts:transitionReleaseRequest`. | **`transitionReleaseRequest` updates status and creates `FdrAuditLog` sequentially without `$transaction`**, and does not update `FdrInstrument.administrativeState`. |
| `FdrAuditLog` | Defined (`fdr_audit_logs`) | Written atomically in `documents/route.ts`, `assignReviewerToInstrument`, `recordFieldCorrection`, and non-atomically in several other endpoints. | Multiple routes (`provision-admin`, `visual-regions/[regionId]`, `requestAdditionalEvidenceAction`, `transitionReleaseRequest`) swallow audit write failures or omit `$transaction`. |
| `FdrStorageCleanupJob` | Defined (`fdr_storage_cleanup_jobs`) | Upserted/updated in `fdrStorage.ts` (`recordStorageCleanupJob`, `cleanupUncommittedDocument`, `reconcilePendingStorageCleanups`). | **`reconcilePendingStorageCleanups()` is ONLY called in unit tests—never scheduled, triggered by cron, or called by any runtime route/worker.** |

---

## 2. Existing Implemented Capabilities

- **Institutional & FDR Control Room UI:** Rich 12-destination Next.js App Router dashboard (`AppShell`, theme switching, keyboard shortcuts, `GlobalSearchModal`, `NotificationDrawer`, `TopHeader` telemetry modal, `MaturityRadarView`, `FdrForensicWorkbench`, `ReleaseReadinessView`, `InstrumentLifecycleExplorer`).
- **6-Horizon Maturity Radar & Dynamic Alert Reconciliation:** Deterministic 6-bucket partitioning (`EXPIRED`, `CRITICAL_30D`, `WARNING_60D`, `HORIZON_90D`, `HORIZON_180D`, `BEYOND_180D`), proportional capital distribution bar, and runtime `reconcileAlertWithInstrument()` synchronization.
- **Multi-Pipeline Local Forensic Engine (`src/lib/fdr/`):**
  - Bounded PDF rasterization (`pdfRasterizer.ts`, max 5 pages / 4096px / 16 MP / 25s timeout).
  - Offline Tesseract.js WASM OCR + native PDF text extraction + canonical `confidenceStatus` semantics (`MEASURED`, `UNMEASURED`, `FAILED`, `LEGACY_UNKNOWN`).
  - Stage F.2 dual-stream consistency checking (`dualStreamConsistency.ts`) comparing PDF native vector text vs rendered raster OCR.
  - Stages F.3 & F.4 PDF structural integrity & `/ByteRange` X.509 signature inspection (`pdfIntegrityAnalyzer.ts`).
  - JPEG/PNG ELA + ITU-T T.81 quantization profiling + text-layout anomaly checks (`elaAndLayoutAnalyzer.ts`).
  - EXIF/XMP metadata forensics (`metadataAnalyzer.ts`, GPS stripped).
  - SSRF-safe QR/1D barcode decoding (`barcodeAnalyzer.ts`).
  - Heuristic seal/signature region detection (`sealAndSignatureDetector.ts`).
  - De-duplicated composite risk scoring (`riskEngine.ts`) with explicit non-accusatory statutory disclaimers.
- **Hardened IAM Building Blocks (Partially Wired):** `scrypt$v2` (`N=32768`) password hashing (`password.ts`), HMAC-SHA256 signed `HttpOnly` sessions with key rotation (`session.ts`), IP+email rate limiting (`rateLimiter.ts`), and global HTTP security headers + CSP + CORS preflight (`src/middleware.ts`).
- **Private Storage Vault Guardrails:** File validation (magic bytes, extension, declared MIME parity, 15 MB limit, 36 MP image cap), SHA-256 verification on download, UUID storage keys outside `public/`, and path-traversal rejection (`fdrStorage.ts`, `validation.ts`).

---

## 3. Severity-Ranked Production Blockers

### CRITICAL Blockers

1. **C1 — Unauthenticated & Spoofable `"use server"` Actions + Missing Login UI (`src/lib/fdr/service.ts`, `src/app/admin/dashboard/actions.ts`, `src/app/fdr/page.tsx`)**
   - **Evidence:** Every Server Action in `src/lib/fdr/service.ts` (`confirmBankLienAction`, `submitFdrRenewalAction`, `resolveRiskFindingServerAction`, `requestBankVerificationAction`, `submitFieldCorrectionAction`, `requestAdditionalEvidenceAction`) and `src/app/admin/dashboard/actions.ts` (`updateApplicationScrutiny`, `fetchApplications`) executes **without reading or verifying the `fdr_session` cookie**. Mutating actions accept client-supplied `officerId`/`officerName`/`officerRole` or hardcode `actorId: "usr-officer"`. Next.js exposes all `"use server"` actions as directly callable POST endpoints.
   - **Compounding Gap:** `src/app/fdr/page.tsx` invokes `getCommandCenterData(institutionId)` without auth, and **no `/login` UI route exists**, leaving browser users unauthenticated while `/api/fdr/sync` rejects unauthenticated polling with HTTP 401.

2. **C2 — Live Supabase PostgreSQL Database Unreachable (`Error: P1001`) & Unverified Remote Migrations**
   - **Evidence:** `.env` sets `DATABASE_URL` pointing to `db.djpyafebswcydvexdqzc.supabase.co:5432` (direct PostgreSQL host/port, no Supavisor pooler `pooler.supabase.com:6543`). Running `npx prisma migrate status` (both sandboxed and with host network access via `BypassSandbox: true`) fails with:
     `Error: P1001: Can't reach database server at db.djpyafebswcydvexdqzc.supabase.co:5432`.
   - **Impact:** Live persistence, foreign-key integrity, and the 12 Prisma migrations in `prisma/migrations/` cannot be verified or executed against Supabase. Note: Supabase direct `db.*:5432` endpoints are IPv6-only by default (failing on IPv4-only networks/runtimes) or the project is paused.

3. **C3 — Silent Failure / Mock Success Fallbacks in Critical Adjudication Paths (`riskEngine.ts`, `actions.ts`, `service.ts`)**
   - **Evidence:**
     - `src/lib/fdr/riskEngine.ts:1048–1066` (`resolveRiskFinding`): catches any Prisma error and returns `{ success: true, finding: { riskCode: "RESOLVED_MOCK", isResolved: true, ... } }`!
     - `src/app/admin/dashboard/actions.ts:42–56` (`updateApplicationScrutiny`): catches DB errors and returns `{ success: true, source: "simulated" }`.
     - `src/lib/fdr/service.ts:642–644` (`requestAdditionalEvidenceAction`): swallows `prisma.fdrAuditLog.create` failure and returns `{ success: true }`.
     - `src/app/fdr/page.tsx:26–27`: catches `DatabaseUnavailableError` during SSR and silently renders `compileMetricsPayload([], ..., "synthetic_seed")` instead of surfacing a service-unavailable state.
   - **Impact:** Officers can be told a risk finding, scrutiny verdict, or evidence request succeeded when nothing was persisted.

4. **C4 — Missing Production Environment Configuration & `AUTH_SECRET` / Variable Drift (`src/lib/env.ts`, `.env`, `fdrStorage.ts`)**
   - **Evidence:** `.env` currently contains **only** `DATABASE_URL`. `AUTH_SECRET` (mandatory >= 32 chars in `NODE_ENV=production` per `src/lib/env.ts` and `src/lib/auth/session.ts`) is **absent**, causing production startup/session signing to throw `FATAL: AUTH_SECRET must be configured in production environment`.
   - Furthermore, `ADMIN_PROVISIONING_KEY`, `ALLOWED_ORIGIN`, and `CLAMAV_URL` are unset, and `src/lib/env.ts` checks `STORAGE_ROOT` while `src/lib/storage/fdrStorage.ts` reads `FDR_STORAGE_DIR` (configuration mismatch).

### HIGH Blockers

5. **H1 — Non-Transactional State Mutations & Audit Desynchronization (`lifecycleService.ts`, `service.ts`)**
   - **Evidence:**
     - `lifecycleService.ts:1552–1579` (`transitionReleaseRequest`): executes `prisma.fdrReleaseRequest.update` followed sequentially by `prisma.fdrAuditLog.create` **without `$transaction`**, and never updates `fdrInstrument.administrativeState` on `APPROVED`/`DISBURSED`.
     - `service.ts:288–301` (`submitFdrRenewalAction`): executes `fdrRenewalRequest.create` and `fdrInstrument.update` sequentially without `$transaction` or audit logging, using `Date.now() + tenureMonths * 30d` instead of calendar maturity extension.

6. **H2 — Ephemeral Local Filesystem & Process-Memory State Breaks Multi-Instance / Serverless Deployments**
   - **Evidence:**
     - `fdrStorage.ts` writes sensitive uploaded files (`storage/private/fdr-documents/`) to local disk (over 50+ orphan/test `.dat` files already present locally).
     - `session.ts` stores `activeSessions` in an in-memory `Map` and revocations in local disk JSONL (`.fdr-session-revocations.jsonl`).
     - `rateLimiter.ts`, `syncCache.ts`, `ocrEngine.ts` (`inMemoryExtractionsVault`), `lifecycleService.ts` (`inMemoryAssignmentsVault`, `inMemoryReleaseRequestsVault`), and `alertEngine.ts` (`inMemoryAlertsVault`) rely on single-process memory.
   - **Impact:** Horizontal scaling, container restarts, or serverless platforms (Vercel) will lose files, bypass rate limits, desync session revocations, and fragment caches.

7. **H3 — Unscheduled Storage Orphan Reconciliation (`FdrStorageCleanupJob`) & Untracked ELA Heatmap Files**
   - **Evidence:** `reconcilePendingStorageCleanups()` in `src/lib/storage/fdrStorage.ts` is **never invoked anywhere in production code** (only in `stage2StorageRecovery.test.ts`). Also, `performErrorLevelAnalysis()` writes diagnostic ELA PNGs via `saveDocument` inside Phase 1 before the upload DB transaction runs, without passing the ELA diagnostic key to `cleanupUncommittedDocument()` on rollback.

8. **H4 — Failing Automated Test Suite (11 Failures in `npm test`) & Excluded Auth Tests**
   - **Evidence:** `npm test` exited with code `1` (`770 pass / 11 fail` across 781 tests), and `package.json`'s `test` script omits `src/lib/auth/__tests__/authentication.test.ts` (15 passing tests). Several tests conflict with subsequent security/UI changes (`pdfRasterizer.test.ts`, `phase23Remediation.test.ts`, `stage1RegistryLienIntegrity.test.ts`, `commandCenterQaAndReadiness.test.ts`, `fdrIntelligenceViews.test.ts`) or require a specific Docker test container (`stage2dPostgresRuntime.test.ts`).

9. **H5 — Unimplemented Malware Scanning (`CLAMAV_URL` Unset) & Unintegrated External Banking Adapter**
   - **Evidence:** `scanDocumentForMalware()` (`src/lib/fdr/validation.ts:314`) returns `NOT_CONFIGURED` (`isClean: false`) and lets uploaded PDFs/images proceed through `pdf-parse`, `jpeg-js`, `pngjs`, and `tesseract.js` without AV scanning. `UnconfiguredProductionBankProvider` returns `NOT_CONFIGURED`, so zero live bank confirmation exists.

### MEDIUM Blockers

10. **M1 — Air-Gapped Build Failure from Google Fonts (`src/app/layout.tsx`)**
    - **Evidence:** Running `npm run build` inside an offline/sandboxed environment **failed** (`Failed to fetch font DM Sans / JetBrains Mono from fonts.googleapis.com`). Builds only succeed with external internet access.
11. **M2 — Missing `doc.fdrId === fdrId` Ownership Parity on Several Sub-Resource Routes**
    - **Evidence:** `download/route.ts:74` enforces `docRecord.fdrId !== fdrId -> 400`, whereas `ocr/route.ts`, `ela/route.ts`, `layout/route.ts`, `metadata/route.ts`, `barcodes/route.ts`, and `visual-regions/route.ts` verify `institutionId` via `verifyFdrAccess` without confirming the document belongs to the `[fdrId]` path parameter.
12. **M3 — Unbounded Input Coercion in `ocrEngine.ts:recordFieldCorrection` & Missing Pagination / Payload Caps on Read Queries**
    - **Evidence:** `recordFieldCorrection` (`ocrEngine.ts:2133–2136`) passes `parseFloat(correctedValue) || undefined` and `new Date(correctedValue)` unvalidated to Prisma. `getCommandCenterData` loads all `FdrInstrument`, `FdrReleaseRequest`, `FdrAlert`, and `FdrRiskFinding` rows unbounded (`take` only on `auditLogs`).
13. **M4 — Broken Admin Dashboard Wiring & Seed Credential Hygiene (`src/app/admin/dashboard/page.tsx`, `prisma/seed.ts`)**
    - **Evidence:** `admin/dashboard/page.tsx` does not load applications via `fetchApplications()`, so `/admin/dashboard` always renders empty. `prisma/seed.ts` seeds placeholder `"argon2id$mock_hash..."` hashes that cannot actually log in via `scrypt$v2` `verifyPassword()`. `eslint` runs are disabled during `next build`.

### LOW Blockers

14. **L1 — Repo Hygiene & Deployment Artifact Bloat**
    - Local `venv/`, `ml-prototype/data/` (907+ PNGs / 1,050 JSON annotations), `eng.traineddata` (5.2 MB at root), and `tsconfig.tsbuildinfo` / `.next` artifacts require an explicit `.dockerignore` before container builds.
15. **L2 — Stubbed Export Buttons in Reports Tab & Synthetic ID Fallback in Keyboard Shortcut**
    - `FdrControlRoom.tsx:1682–1739` ("Download Digest PDF" / "Export Schedule CSV") only triggers a toast notification without generating or downloading actual files. Line 93 binds shortcut `"4"` to `/fdr?tab=lifecycle&fdrId=fdr-synth-102`.
16. **L3 — Module-Type Reparsing Warnings & Deprecated `package.json#prisma` Config**
    - `node --test` emits `MODULE_TYPELESS_PACKAGE_JSON` warnings across 43 test files; Prisma 6.19.3 warns that `package.json#prisma` is deprecated ahead of Prisma 7.

---

## 4. Database & Supabase Status

- **Schema Validation:** `npx prisma validate` **PASSED** (`The schema at prisma\schema.prisma is valid`). The previously reported error near line 459 (`@@map("fdr_bank_verification_requests")` inside `FdrBankVerificationRequest`) is no longer present in the current working tree.
- **Git & Migration Baseline:** Current `HEAD` is `70324c9` (`feat(fdr): modernize regulatory UI shell, enforce OCR confidence integrity, and reconcile maturity telemetry`), with a clean working tree aside from this audit deliverable (`docs/production-readiness-audit.md`).
- **Migration Inventory (13 Migrations):**
  1. `20261027000000_init`
  2. `20261027130000_fdr_guardian_foundation`
  3. `20261027140000_fdr_document_storage`
  4. `20261027150000_document_metadata_forensics`
  5. `20261027160000_document_barcodes`
  6. `20261027170000_ocr_extractions`
  7. `20261027180000_ela_and_layout_forensics`
  8. `20261027190000_seal_and_signature_analysis`
  9. `20261027200000_unified_risk_findings`
  10. `20261027210000_bank_verification_provider`
  11. `20261107200000_durable_assignments_and_storage_reconciliation` (includes partial unique index `fdr_assignments_fdrId_active_unique_idx WHERE "status" = 'ACTIVE'`)
  12. `20261111234500_nullable_ocr_confidence_and_status` (adds `confidenceStatus`, backfills `0.0 -> LEGACY_UNKNOWN`)
  13. `20261115000000_drop_confidence_status_default` (drops default on `document_extractions.confidenceStatus`)
- **Supabase Connection Audit:**
  - `.env` sets `DATABASE_URL` (`length=88`), targeting `db.djpyafebswcydvexdqzc.supabase.co:5432` (direct PostgreSQL port).
  - `npx prisma migrate status` (host network, `BypassSandbox: true`) failed with `P1001: Can't reach database server at db.djpyafebswcydvexdqzc.supabase.co:5432`, and DNS lookup (`Resolve-DnsName`) returned no IPv4 A record / unreachable connection.
  - **Root Diagnosis:** Supabase direct DB hosts (`db.<ref>.supabase.co:5432`) require IPv6 unless the IPv4 add-on is enabled or the Supavisor transaction/session pooler (`*.pooler.supabase.com:6543` / `5432`) is used—or the Supabase project is currently paused. Furthermore, in serverless/Next.js environments, missing `?pgbouncer=true&connection_limit=...` causes connection exhaustion.
- **Prisma Fallback Behavior:**
  - Core Phase 2 endpoints (`getCommandCenterData`, `/api/fdr/sync`, `documents/route.ts`, `lifecycle/route.ts`, `assignments/route.ts`, `releases/route.ts`) properly propagate `DatabaseUnavailableError` (HTTP 503).
  - However, `src/app/fdr/page.tsx`, `resolveRiskFinding()` in `riskEngine.ts`, `requestAdditionalEvidenceAction()` in `service.ts`, and `admin/dashboard/actions.ts` still catch DB errors and fall back to empty/mock success payloads.

---

## 5. Storage & Security Assessment

| Control Area | Implemented Strength | Production Gap / Vulnerability |
| :--- | :--- | :--- |
| **Document Storage (`fdrStorage.ts`)** | Stored outside `public/`, opaque `fdr_doc_<ts>_<uuid>.dat` names, regex key guard, canonical `path.resolve` prefix check, SHA-256 verification on download. | Local disk only (`storage/private/fdr-documents/` already has accumulated test `.dat` artifacts); fails on ephemeral/multi-node hosts; needs S3-compatible object storage (e.g., Supabase Storage / S3 with KMS). `reconcilePendingStorageCleanups()` is never executed by a scheduler; ELA diagnostic images lack rollback cleanup tracking. |
| **Upload Validation (`validation.ts`)** | Magic-byte checks (PDF/JPEG/PNG), extension + MIME cross-check, 15 MB size cap, 36 MP image bomb check, filename sanitization. | `CLAMAV_URL` is unset, so malware scanning returns `NOT_CONFIGURED` (`isClean: false`) while documents still enter `pdf-parse` and image decoders. |
| **Authentication & Sessions (`src/lib/auth/`)** | `scrypt` (`v2`, `N=32768`) with `timingSafeEqual`, HMAC-SHA256 `HttpOnly` cookie with rotation keys, symlink-safe revocation journal, 5-attempt / 15-min rate limiter. | **CRITICAL:** No `AUTH_SECRET` in `.env` (production crash); **no `/login` UI route**; `"use server"` actions in `service.ts` and `actions.ts` perform **zero session verification**; in-memory `rateLimitStore` & disk JSONL revocations do not synchronize across instances. |
| **Authorization & Tenancy (`auth.ts`)** | `resolveAuthContext` rejects forged headers in production; `verifyFdrAccess` enforces institution-level isolation for non-regulatory users on API routes. | Server Actions trust client-supplied actor IDs/roles; several document sub-resource API routes (`ocr`, `ela`, `layout`, `metadata`, `barcodes`, `visual-regions`) do not assert `dbDoc.fdrId === fdrId`. |
| **Transport & Headers (`middleware.ts`)** | `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy`, `Permissions-Policy`, CSP (`frame-ancestors 'none'`), HSTS in production, strict CORS `OPTIONS`. | CSP includes `'unsafe-eval'` and `'unsafe-inline'` in `script-src`; verify if WASM / Next.js hydration can tighten `'unsafe-eval'` (`wasm-unsafe-eval`). |

---

## 6. ML & Dataset Inventory

All ML prototypes live inside `ml-prototype/` and are **100% decoupled** from the production Next.js runtime:

1. **Tabular Review Prioritizer (`ml-prototype/train.py`, `predict.py`, `generate_dataset.py`):**
   - **Artifact:** `ml-prototype/fdr_review_prioritizer.joblib` (537,346 bytes) — Scikit-learn `RandomForestClassifier` (100 trees, `max_depth=6`, 9 forensic features).
   - **Dataset:** `ml-prototype/synthetic_fdr_features.csv` (37,126 bytes; 1,200 synthetic samples, 960 train / 240 test).
   - **Reported Evaluation (`evaluation_metrics.json`):** Accuracy `0.8125`, Precision `0.7386`, Recall `0.7471`, F1 `0.7429`, ROC-AUC `0.8845` (synthetic split only).
   - **Production Wiring:** **Not invoked by Next.js.** `POST /api/fdr/[fdrId]/documents` computes `mlReviewPriority` / `mlElevatedProbability` using a hardcoded sigmoid heuristic over `rawRiskScore`.
2. **Image Manipulation Screening Prototype (`ml-prototype/image-model/train_image_model.py`, `MODEL_CARD.md`):**
   - **Architecture:** PyTorch ResNet-18 binary classifier specification.
   - **Dataset Present Locally:** `ml-prototype/data/kriyam-tamperflow/` (1,050 JSON annotations, 907 PNG/JPG images across compression tiers `C0`, `C2`, `C4` — CC-BY-NC 4.0 non-commercial academic license) and `ml-prototype/data/kriyam-500/` (manifest + subset images), plus `dataset_manifest.csv` (300 images / 100 docs validated in `dataset_report.json`).
   - **Model Weights Status:** **Zero trained PyTorch/ONNX weights exist** (no `.pt`, `.pth`, `.onnx`, `.h5`, or `.tflite` files found anywhere in workspace).
3. **Domain-Specialized Tesseract OCR Track (`ml-prototype/ocr/`):**
   - **Production Binary:** `./eng.traineddata` (5,199,098 bytes at repo root) — stock `tessdata_fast` integerized (`int8`) model used by `tesseract.js`.
   - **Fine-Tuning Infrastructure:** `ml-prototype/ocr/training/Dockerfile.tesstrain`, `prepare_training_lists.py`, `verify_character_set.py`, `run_container_training.sh`, targeting floating-point `tessdata_best` (`fdr_eng_float32.traineddata`) on 350 synthetic line crops. Externalized under `$FDR_OCR_DATA_ROOT`; no fine-tuned `fdr_eng*.traineddata` model is present in the workspace.
4. **Python Environment:** Local `venv/` present in workspace root; `ml-prototype/requirements.txt` & `ml-prototype/ocr/requirements.txt`.

---

## 7. Actual Test & Check Results

| Check / Suite | Command | Execution Context & Scope | Result | Notes & Root Causes |
| :--- | :--- | :--- | :--- | :--- |
| **TypeScript Check** | `npx tsc --noEmit` | Full repo typecheck | **PASS (Exit 0)** | 0 compiler errors across `src/` and tests. |
| **Prisma Schema Validation** | `npx prisma validate` | Offline static schema parse | **PASS (Exit 0)** | `prisma/schema.prisma` is valid. |
| **Prisma Migration Status** | `npx prisma migrate status` | Connected DB check (sandbox & `BypassSandbox: true`) | **FAIL (Exit 1)** | `P1001: Can't reach database server at db.djpyafebswcydvexdqzc.supabase.co:5432`. |
| **Production Build (Offline/Sandbox)** | `npm run build` | Sandboxed (`BypassSandbox: false`) | **FAIL (Exit 1)** | `next/font/google` failed to download `DM Sans` and `JetBrains Mono`. |
| **Production Build (Online Host)** | `npm run build` | Host network (`BypassSandbox: true`); lint ignored per `next.config.ts` | **PASS (Exit 0)** | Compiled in 78s; 12/12 static/dynamic routes built cleanly. |
| **IAM & Auth Security Suite** | `node --experimental-strip-types --test src/lib/auth/__tests__/authentication.test.ts` | **Unit + filesystem integration** (excluded from `npm test` glob!) | **15 / 15 PASS** | Verifies scrypt v2 hashing, HMAC tokens, revocation journal, rate limiter, BOLA checks. |
| **Default Test Script** | `npm test` (`src/lib/__tests__/*.test.ts` + `src/lib/fdr/__tests__/*.test.ts`) | **42 files, 781 tests, 129 suites** | **770 PASS / 11 FAIL (Exit 1)** | Duration 104.0s. Breakdown below. |

### Exact Classification of `npm test` + Auth Tests (43 Test Files)

1. **Pure Unit & Deterministic Algorithmic Tests (No DB / No HTTP mocks):**
   - `compliance.test.ts` (FSR & built-up area), `fdrCalculations.test.ts`, `ocrIntelligence.test.ts`, `ocrStructureBuilder.test.ts`, `ocrTypes.test.ts`, `ocrMultiPagePipeline.test.ts`, `ocrResourceGovernance.test.ts`, `pdfIntegrityAnalyzer.test.ts`, `dualStreamConsistency.test.ts`, `elaAndLayoutAnalyzer.test.ts`, `metadataAnalyzer.test.ts`, `barcodeAnalyzer.test.ts`, `sealAndSignatureDetector.test.ts`, `riskEngine.test.ts`, `pipelineValidation.test.ts`, `appShellNavigation.test.ts`, `liveMotionAndInteractions.test.ts`.
   - *Failure observed:* `pdfRasterizer.test.ts` (1 failure at line 308: expects `SANDBOX_MATCH` whereas `SandboxBankVerificationProvider` was subsequently quarantined to `UNAVAILABLE`). Remaining tests in `pdfRasterizer.test.ts` pass.
2. **Source-Inspection / Structural Governance Tests (Read `.tsx`/`.ts`/`.sql` files via `fs`):**
   - `phase3CommandCenter.test.ts`, `phase3ForensicWorkbench.test.ts`, `phase3MaturityRadar.test.ts`, `stage5MigrationReadiness.test.ts`, `phase23Remediation.test.ts` (1 failure at line 239), `stage1RegistryLienIntegrity.test.ts` (2 failures at lines 49 & 152).
   - *Failure root cause:* Static regex/string assertions on `MetadataFieldRow.tsx` and `FdrForensicWorkbench.tsx` became stale after Stage 3C UI refactoring.
3. **Mocked-Prisma / Stubbed-Route / In-Memory Tests (No Real PostgreSQL):**
   - `ocrEngine.test.ts`, `ocrRouteConfidenceStatus.test.ts`, `ocrStageE2Remediation.test.ts`, `lifecycleConfidenceStatus.test.ts`, `serviceConfidenceStatus.test.ts`, `documentStorage.test.ts`, `stage2StorageRecovery.test.ts`, `stage3AssignmentConflict.test.ts`, `reactiveSync.test.ts`, `bankVerificationProvider.test.ts`, `e2eForensicPipeline.test.ts`, `forensicWorkbench.test.ts`, `realDataContainment.test.ts`, `middlewareSecurityHeaders.test.ts`, `stage4HttpIntegration.test.ts`, `authentication.test.ts` (all passing against mocks/local temp dirs or asserting DB-offline 503 behavior).
   - *Failures observed (DB expected by legacy tests):*
     - `commandCenterQaAndReadiness.test.ts:328` (1 failure — `getInstrumentLifecycleDetail("fdr-synth-102")` fails with `DatabaseUnavailableError` after synthetic fallback removal).
     - `fdrIntelligenceViews.test.ts:96, 347, 357, 380, 564` (5 failures — calls `getInstrumentLifecycleDetail` / `transitionReleaseRequest` expecting synthetic data or offline success).
4. **Genuine Connected-Database Integration Tests:**
   - `stage2dPostgresRuntime.test.ts` (**1 suite failure**) — The **only** true live-PostgreSQL integration suite in the repo; targets isolated Docker container `fdr-phase26-postgres-v2` on `127.0.0.1:5434/fdr_phase26_test`, which is not currently running/provisioned.
   - **Zero tests currently execute against the configured Supabase PostgreSQL instance.**

---

## 8. Recommended Implementation Sequence

- **Phase 01 — Environment, Supabase PostgreSQL Connectivity & Migration Baseline:**
  - Verify/unpause Supabase project, configure IPv4-compatible Supavisor pooler URL (`DATABASE_URL` with `?pgbouncer=true` + `DIRECT_URL` for Prisma Migrate), provision `.env` secrets (`AUTH_SECRET`, `ADMIN_PROVISIONING_KEY`, `ALLOWED_ORIGIN`), reconcile `STORAGE_ROOT` vs `FDR_STORAGE_DIR`, run `npx prisma migrate deploy`, and harden `prisma/seed.ts` with real `scrypt$v2` hashes.
- **Phase 02 — Authentication UX, Server Action Authorization & Fallback Elimination:**
  - Build `/login` UI and session hydration; wrap every `"use server"` action (`service.ts`, `admin/dashboard/actions.ts`) in server-side cookie authentication + role/tenant enforcement; remove `RESOLVED_MOCK`, `source: "simulated"`, and silent error swallowing; add `doc.fdrId === fdrId` checks across all sub-resource routes; wire `admin/dashboard/page.tsx` to `fetchApplications()`.
- **Phase 03 — Workflow Transaction Atomicity & Audit Integrity:**
  - Wrap `submitFdrRenewalAction` (proper calendar maturity calculation + audit log) and `transitionReleaseRequest` (updating `FdrInstrument.administrativeState` + `FdrReleaseRequest` + `FdrAuditLog`) inside `prisma.$transaction`; validate inputs strictly in `recordFieldCorrection`.
- **Phase 04 — Durable Storage, Scheduled Orphan Cleanup & Distributed State:**
  - Abstract `fdrStorage.ts` behind an S3-compatible/Supabase Storage adapter; register ELA diagnostic keys for orphan rollback; schedule `reconcilePendingStorageCleanups()` via an authenticated cron/worker endpoint; move session revocations and rate limiting to PostgreSQL or Redis for multi-instance deployment; integrate ClamAV or quarantine untrusted buffers cleanly.
- **Phase 05 — Build/Test Stabilization, Operational Monitoring & Deployment Packaging:**
  - Bundle `DM Sans` and `JetBrains Mono` locally (`next/font/local` or `@fontsource`) so builds succeed offline; fix or retire the 11 stale/outdated tests and add `src/lib/auth/__tests__/*.test.ts` to `npm test`; add `/api/health` readiness probe, structured JSON logging, bounded query pagination, and production `.dockerignore` / `Dockerfile`.
- **Phase 06 — ML & External Banking Integration (Post-Core Stabilization):**
  - Only after Phases 01–05 pass in staging: wire a real `PRODUCTION_LIVE` bank verification adapter (with mTLS/PKI), optionally train/export non-academic document screening models (checking CC-BY-NC dataset licensing restrictions before any commercial use), and run `fdr_review_prioritizer` via a dedicated inference service if desired.

---

## 9. Acceptance Criteria for Each Phase

- **Phase 01 Done When:** `npx prisma migrate status` reports schema up to date against PostgreSQL over IPv4/Supavisor; `env.ts` validates with zero production exceptions; `stage2dPostgresRuntime.test.ts` passes against a live PostgreSQL instance.
- **Phase 02 Done When:** Unauthenticated calls to any `"use server"` action return/throw `Unauthorized`; browser login/logout works end-to-end via `/login` and `/api/auth/me`; `/api/fdr/sync` returns HTTP 200 for signed-in sessions; zero `RESOLVED_MOCK` or simulated-success returns exist in production paths.
- **Phase 03 Done When:** Induced failure on audit-log writes cleanly rolls back `submitFdrRenewalAction`, `transitionReleaseRequest`, and `recordFieldCorrection`; release `DISBURSED` atomically updates `FdrInstrument.administrativeState`; invalid dates/amounts return typed 400 validation errors.
- **Phase 04 Done When:** Uploaded certificates & ELA heatmaps survive container replacement; `FdrStorageCleanupJob` pending rows are automatically reconciled; session revocation and rate limiting persist across multiple worker processes.
- **Phase 05 Done When:** `npm test` (including `auth/__tests__`), `npx tsc --noEmit`, `npm run lint`, and offline `npm run build` all pass with **0 failures**; `/api/health` accurately reports DB and storage readiness; real PDF/CSV exports download from the Reports tab.
- **Phase 06 Done When:** Production bank verification runs strictly behind configured credentials with immutable correlation logs, and no academic CC-BY-NC artifacts ship inside production containers.

---

## Five Highest-Priority Blockers

1. **Unauthenticated `"use server"` Mutations + Missing `/login` UI:** All server actions in `src/lib/fdr/service.ts` and `src/app/admin/dashboard/actions.ts` bypass `fdr_session` cookie validation and trust client-supplied actor IDs/roles, while no login page exists in `src/app/` for officers to obtain a session cookie.
2. **Unreachable Supabase PostgreSQL (`P1001` on `db.djpyafebswcydvexdqzc.supabase.co:5432`):** The configured direct Postgres endpoint fails from host/network (no IPv4/Supavisor pooler `DIRECT_URL` / `DATABASE_URL` split), leaving all 13 migrations unverified against live Supabase.
3. **Missing Required Production Secrets (`AUTH_SECRET` & Variable Mismatch):** `.env` omits `AUTH_SECRET` (throwing a fatal error under `NODE_ENV=production`), `ADMIN_PROVISIONING_KEY`, `ALLOWED_ORIGIN`, and `src/lib/env.ts` (`STORAGE_ROOT`) disagrees with `fdrStorage.ts` (`FDR_STORAGE_DIR`).
4. **Silent Mock-Success Fallbacks in Risk & Scrutiny Adjudication:** `resolveRiskFinding()` (`riskEngine.ts:1048`) returns `{ success: true, riskCode: "RESOLVED_MOCK" }` on DB failure, `updateApplicationScrutiny()` returns `{ success: true, source: "simulated" }`, and `requestAdditionalEvidenceAction()` swallows audit-log write failures.
5. **Non-Transactional Financial State Transitions & Unscheduled Storage Cleanup:** `transitionReleaseRequest()` (`lifecycleService.ts`) and `submitFdrRenewalAction()` (`service.ts`) mutate workflow state outside `$transaction` without atomic `FdrAuditLog` / instrument-state updates, while `reconcilePendingStorageCleanups()` is never invoked outside tests.

## Exact First Implementation Action

Resolve **Supabase connectivity and environment configuration (Phase 01, Step 1)** before touching any application feature code: verify whether Supabase project `djpyafebswcydvexdqzc` is active or paused, switch `.env` `DATABASE_URL` to the IPv4-compatible **Supavisor pooler connection string** (plus `DIRECT_URL` in `prisma/schema.prisma` for migrations), and generate/set a high-entropy 32+ character `AUTH_SECRET` and `ADMIN_PROVISIONING_KEY` in `.env`, then verify live connectivity with `npx prisma migrate status` (read-only) prior to running any migration or auth-hardening work.
