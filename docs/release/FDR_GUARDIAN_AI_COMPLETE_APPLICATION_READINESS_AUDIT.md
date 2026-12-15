# FDR Guardian AI — Complete Application Readiness Audit
## Current Application Visualization, Feature Verification & Development Roadmap

- **Project:** SIH 2026 — SIH26265 (Streamline of Security Deposit / FDR Portal)
- **Workspace:** `C:\Users\Kishore\OneDrive\Desktop\SIH 2026`
- **Git Branch / HEAD:** `feature/fdr-ocr-ml` @ `9123826` (`refactor(prisma): migrate production runtime imports to Prisma 7 client`)
- **Audit Scope:** Read-only runtime & architecture readiness evaluation post Prisma 7.10.1 Steps 1–4.1
- **Audit Date:** 2026-12-15

---

## Executive Summary

FDR Guardian AI has substantial server-side domain logic implemented across authentication, tenant scoping, private Supabase Storage, a 10-stage forensic pipeline orchestrator, deterministic INR financial accounting, and controlled ML governance. However, **the live web application is currently NOT launch-ready** due to three runtime blockers discovered during live server and browser inspection:

1. **Fatal `/fdr` Client-Bundle Build Failure (`HTTP 500`):** After the Prisma 7.10.1 migration, Client Components (`FdrControlRoom.tsx`, `FdrForensicWorkbench.tsx`, `MaturityRadarView.tsx`, `EvidenceDiscrepancyWorkbench.tsx`) still import pure helpers (`calculateCompositeFdrRisk`, `evaluateMaturityFollowUpTasks`, `compareEvidenceFields`) from server database modules (`riskEngine.ts`, `lifecycleService.ts`), pulling `src/lib/db.ts` -> `pg` + `src/generated/prisma/client.ts` (`node:module`, `dns`, `fs`, `net`, `tls`, `util/types`) into Next.js browser chunks. Every `/fdr` and `/fdr?tab=*` request fails with `HTTP 500`.
2. **Global Dev Overlay Occlusion & Auth/Favicon `HTTP 500`:** Because `/login` and `/admin/dashboard` contain `<Link href="/fdr">`, Next.js dev prefetch compiles `/fdr`, triggering the Build Error overlay over `/login` and `/admin/dashboard` (occluding pointer interaction). Additionally, `POST /api/auth/login`, `GET /api/auth/me`, and `GET /favicon.ico` returned `HTTP 500` under `next dev --turbopack` with the isolated offline sentinel.
3. **Disconnected Pages & Incomplete Test/External Integrations:** `/admin/dashboard` never calls `fetchApplications()`, leaving the Scrutiny Console permanently in an empty `"Institution not configured"` state; `ApplicationWizard.tsx` is completely orphaned (its linked `"← Applicant Portal"` `/` immediately redirects to `/fdr`); 5 deferred test/seed/E2E files still import legacy `@prisma/client` (breaking `ocrRouteConfidenceStatus.test.ts` and TypeScript `tsc --noEmit` with 17 errors); 3 `mlScreeningIntegration.test.ts` cases hit the `15,000ms` Python timeout; and external ClamAV, SFMS Bank Gateway, WORM archive shipping, and PDF PKI CA/CRL/OCSP trust validation remain `NOT_CONFIGURED`.

---

## Phase A — Repository & Environment Preflight

### 1. Git & Toolchain State
- **Branch:** `feature/fdr-ocr-ml`
- **HEAD Commit:** `9123826 refactor(prisma): migrate production runtime imports to Prisma 7 client`
- **Working Tree (`git status --short`):**
  - `M src/lib/fdr/errors.ts` (Step 4.1 P2002 structured-metadata-only classification)
  - `M src/lib/fdr/__tests__/stage3AssignmentConflict.test.ts` (Step 4.1 regression tests)
- **Package Runtime (`package.json`):** `"type": "module"`, `next: ^15.5.29`, `react: 19.1.0`, `prisma: 7.10.1`, `@prisma/client: 7.10.1`, `@prisma/adapter-pg: 7.10.1`, `pg: 8.23.1`, `tesseract.js: ^7.0.0`, `pdf-parse: ^2.4.5`, `pdf-lib: ^1.17.1`, `jsqr: ^1.4.0`, `@zxing/library: ^0.23.0`, `exifr: ^7.1.3`.
- **Overrides (`package.json`):** `next.postcss = "8.5.34"`, `@prisma/config.effect = "3.22.1"`.
- **Prisma Config (`prisma7.config.ts`):** Uses `defineConfig` pointing to `prisma/schema.prisma`, `prisma/migrations`, seed `node --experimental-strip-types prisma/seed.ts`, and `process.env.DATABASE_URL ?? ""`.
- **Generated Prisma 7 Client (`src/generated/prisma/`):** Present (`browser.ts`, `client.ts`, `commonInputTypes.ts`, `enums.ts`, `models.ts`).

### 2. Sanitized Environment Inspection & Database Safety Decision
Checked `.env*` presence (`.env`, `.env.example`, `.env.test.example` exist; `.env.local`, `.env.development`, `.env.development.local`, `.env.production` are absent).

Sanitized destination extracted from `.env` (no credentials printed):
- **`DATABASE_URL` Host:** `db.djpyafebswcydvexdqzc.supabase.co`
- **Port:** `5432`
- **Database Name:** `postgres`
- **Schema:** `public`
- **Target Classification:** External (`local=False`, shared Supabase PostgreSQL)
- **`SUPABASE_URL` Origin Host:** `djpyafebswcydvexdqzc.supabase.co`
- **`SUPABASE_SERVICE_ROLE_KEY`:** Configured (`len=219`)
- **`FDR_STORAGE_PROVIDER`:** `supabase`

Local port availability check (`127.0.0.1`):
- `PORT_3000`: `False` (before dev start)
- `PORT_5432`: `False` (no local Postgres)
- `PORT_5434`: `False` (no isolated Phase 2.6 Postgres container running)

**Preflight Blocker Action:** Because `.env` targets the external shared Supabase project (`db.djpyafebswcydvexdqzc.supabase.co:5432`) and no local disposable PostgreSQL instance is running on ports `5432` or `5434`, **all live database-dependent testing was halted**. To inspect the running UI safely without any connection to shared Supabase or modification of `.env`, `npm run dev` was launched with a process-local offline sentinel override (`DATABASE_URL=postgresql://postgres:offline_audit@127.0.0.1:59999/fdr_audit_offline?schema=public`).

---

## Phase B — Application Startup & Live Verification

### 1. Startup Output
Command run: `npm run dev` (`next dev --turbopack`, with process-scoped offline `DATABASE_URL`):
- **Framework:** `Next.js 15.5.29 (Turbopack)`
- **Local URL:** `http://localhost:3000`
- **Startup Time:** `✓ Compiled middleware in 405ms` -> `✓ Ready in 5.5s`
- **Server Running Status:** **Currently Running** (background daemon active on `http://localhost:3000`).

### 2. Observed Route & Runtime Results

| Endpoint / Page | Method | Observed HTTP Status | Render & Runtime Behavior |
|---|---|---:|---|
| `/` | `GET` | `307` | Server redirect to `/fdr`. |
| `/fdr` & `/fdr?tab=workbench`, `register`, `audit` | `GET` | **`500`** | Fails browser-bundle compilation: `pg` (`dns`, `fs`, `net`, `tls`, `util/types`) and `@prisma/client/runtime/client.mjs` (`node:module`) pulled into Client Component chunk via `FdrControlRoom.tsx -> riskEngine.ts -> db.ts`. Renders Turbopack Build Error overlay only. |
| `/login` | `GET` | `200` | Underlying login form DOM renders (`CSP`, `X-Frame-Options: DENY` headers present), **but occluded in dev** by Next.js Build Error modal triggered by `<Link href="/fdr">` prefetch compilation; React hydration mismatch warning in console. |
| `/api/auth/login` | `POST` | **`500`** | Submitting credentials (`test@example.com` / `WrongPass123`) returns HTML `500` instead of JSON `503`/`401` under current dev runtime; UI catches non-JSON failure and displays `"Authentication failed. Verify your institutional or officer credentials."` |
| `/api/auth/me` | `GET` | **`500`** | Returned `500` in dev runtime when probed directly. |
| `/admin/dashboard` | `GET` | `200` | Header + `"Institution not configured"` / `"Zero verified applications loaded"` DOM renders (`CSP`, `X-Frame-Options: DENY`), **but occluded in dev** by `/fdr` prefetch Build Error overlay; `page.tsx` passes no applications to `<DashboardClient />`. |
| `/favicon.ico` | `GET` | **`500`** | Repeated `HTTP 500` on browser requests in Turbopack dev server. |

### 3. Existing Verification Commands Observed (No External DB)

| Command | Result | Details |
|---|---|---|
| `npm run test:unit` | **PASS** (exit `0`) | `356` tests / `78` suites: `356` pass, `0` fail, `0` skipped. |
| `npm run test:mocked` | **FAIL** (exit `1`) | `208` tests / `44` suites: `203` pass, **`4` fail**, `1` skipped (`ML` worker `15,000ms` timeout in tests 3–5 of `mlScreeningIntegration.test.ts`; missing `@prisma/client/runtime/library.js` in un-migrated `ocrRouteConfidenceStatus.test.ts`). |
| `npx tsc --noEmit` | **FAIL** (exit `1`) | `17` errors across 3 deferred legacy-import files (`e2e/fdr.spec.ts` [1], `stage2dPostgresRuntime.test.ts` [5], `supabasePostgresIntegration.test.ts` [11]); `0` errors in production runtime files. |
| `npm run lint` | **PASS** (exit `0`) | `186` problems (`0` errors, `186` warnings). |

---

## Phase C — Complete Page & Route Inventory

### 1. Application Pages (`src/app/`)

| Page | Route | Purpose | Render Status (Observed) | Functional Status | Main Issues |
|---|---|---|---|---|---|
| Root Redirect | `/` (`src/app/page.tsx`) | Redirects visitors to `/fdr` | HTTP `307` -> `/fdr` | **PARTIALLY READY** | `/admin/dashboard` links `href="/"` as `"← Applicant Portal"`, but no portal exists at `/`; `ApplicationWizard.tsx` is orphaned. |
| Authentication Screen | `/login` (`src/app/login/page.tsx`) | Email + password sign-in posting to `/api/auth/login` | HTTP `200` (occluded by dev Build Error modal) | **BLOCKED** | Clicking `Sign In` blocked by `/fdr` prefetch error overlay in dev; `POST /api/auth/login` returns `500` in dev; no registration, forgot-password, or institutional self-onboarding flow. |
| Admin Scrutiny Console | `/admin/dashboard` (`src/app/admin/dashboard/page.tsx`) | Legacy AICTE inspection split-view (`DashboardClient.tsx`) | HTTP `200` (occluded by dev Build Error modal) | **PARTIALLY READY** | `page.tsx` never calls `fetchApplications()` so `initialApplications` is always `[]` (`"Institution not configured"`); unguarded `selectedApp.id` access inside `handleSaveScrutiny` if ever called when empty; `"← Applicant Portal"` link broken. |
| FDR Guardian Control Room | `/fdr` (`src/app/fdr/page.tsx` + `FdrControlRoom.tsx`) | Single SPA-style shell hosting all **12 operational workspaces** via `?tab=` | **HTTP `500` (Build Error)** | **BLOCKED** | Client Components import `riskEngine.ts` and `lifecycleService.ts`, dragging `db.ts` / `pg` / Prisma 7 `client.ts` into browser chunks. Cannot render in browser until pure helpers are separated. |

#### Coverage of Requested Domain Screens
- **Present inside `/fdr?tab=*` tabs (not standalone App Router pages):** Main Dashboard (`overview`), FDR Register (`register`), FDR Details (quick drawer + `workbench` / `lifecycle` / `documents`), Document Upload (modal in `FdrControlRoom.tsx`), Document Scrutiny & OCR Results (`workbench`, `discrepancies`, `documents`), Forensic Analysis & Risk Analysis (`workbench`, `trust-guard`), Reviewer Assignment (modal in `FdrControlRoom.tsx` -> `POST /api/fdr/[fdrId]/assignments`), Lifecycle & Maturity Monitoring (`maturity`, `lifecycle`, `renewals`, `releases`), Audit Trail (`audit`), Reports & Exports (`reports`), Notifications (top-header drawer + `alerts` tab).
- **Not Implemented as Pages:** Dedicated Institution Administration CRUD page, User & Role Management UI (only `POST /api/auth/provision-admin` CLI/API exists), dedicated Account/System Settings page, standalone FDR `/fdr/[fdrId]` detail route, and mounted Applicant Portal (`ApplicationWizard.tsx` exists in `src/components/` but has no route).

### 2. API Routes Inventory (`29` routes verified in `src/app/api/`)

- **Authentication Routes (`6`):**
  - `POST /api/auth/login` — Public login with durable rate limiting, `scrypt` verification, transparent rehash, `HttpOnly` cookie session creation.
  - `POST /api/auth/logout`, `GET /api/auth/me`, `POST /api/auth/refresh`, `POST /api/auth/change-password`, `POST /api/auth/provision-admin` (key-gated bootstrap). All guarded (`authGuard=True`).
- **Command Center, Workflow, Sync & Export Routes (`6`):**
  - `GET/POST /api/fdr/sync` — Polling snapshot, alert resolution, and institutional scoped sync.
  - `GET /api/fdr/releases`, `GET/POST /api/fdr/releases/[requestId]` — Release petition evaluation & state transitions.
  - `GET /api/fdr/reports/export` — CSV (max 1,000 rows, formula-injection neutralized) & PDF (max 200 rows) export.
  - `GET/POST /api/fdr/[fdrId]/assignments` — Reviewer assignment (PostgreSQL partial unique index + P2002 `409`).
  - `GET /api/fdr/[fdrId]/lifecycle` — Instrument timeline, replacement lineage, obligations.
  - `GET/POST /api/fdr/[fdrId]/verify-bank` — External bank gateway adapter + quarantined sandbox.
  - `GET /api/fdr/[fdrId]/findings`, `PATCH /api/fdr/[fdrId]/findings/[findingId]` — Risk findings listing & human resolution (`APPROVED/DISMISSED` justification >= 10 chars).
- **Document Storage & Forensic Analysis Routes (`14` under `/api/fdr/[fdrId]/documents*`):**
  - `GET/POST .../documents` (upload with validation + pipeline job enqueue)
  - `.../download`, `.../access-url`, `.../pipeline`, `.../ocr`, `.../corrections`, `.../barcodes`, `.../metadata`, `.../ela`, `.../ela/image`, `.../layout`, `.../visual-regions`, `.../visual-regions/[regionId]`, `.../ml-screening`. All `23` FDR routes enforce authentication (`authGuard=True`) and institutional/role authorization helpers.

---

## Phase D — Feature-by-Feature Functional Verification

Classifications use exact statuses: `READY` | `PARTIALLY READY` | `UI ONLY` | `BLOCKED` | `NOT IMPLEMENTED` | `NOT VERIFIED`.

| Feature | Category | Observed Evidence |
|---|---|---|
| FDR Command Center & 12-Tab Console (`/fdr`) | **BLOCKED** | SSR auth/scoping logic in `page.tsx` and client handlers in `FdrControlRoom.tsx` exist, **but browser bundle fails (`HTTP 500`)** on Prisma 7 / `pg` client import. |
| Authentication Backend (`password.ts`, `session.ts`, `rateLimiter.ts`) | **PARTIALLY READY** | Offline unit security tests pass (`authentication.test.ts`), auth guards present on 28/28 protected routes, **but live DB unverified** and `POST /api/auth/login` + `GET /api/auth/me` returned `HTTP 500` in dev runtime. |
| Login Page (`/login`) | **BLOCKED** | Renders email/password form and displays alert on submit failure, **but occluded in dev** by `/fdr` prefetch error modal and blocked by `POST /api/auth/login` `500` + offline DB. |
| Scrutiny Inspection Station (`/admin/dashboard`) | **PARTIALLY READY** | `actions.ts` (`updateApplicationScrutiny`, `fetchApplications`) implements regulatory role checks and DB updates, **but `page.tsx` never fetches data** and renders empty `"Institution not configured"` card; `← Applicant Portal` link points to `/fdr` redirect. |
| Applicant Institutional Portal (`ApplicationWizard.tsx`) | **NOT IMPLEMENTED** (Orphaned) | Rich 870-line component exists with compliance helpers (`compliance.ts`), **but no route renders it** and it contains prefilled synthetic faculty names/PANs as initial state. |
| Private Document Upload, Storage & Signed Access | **NOT VERIFIED** (live) / Code Complete | `supabaseStorageProvider.ts`, `signedAccess.ts`, `documentAuthorization.ts`, `storageMigration.ts` tested offline; live Supabase upload/download stopped in Phase A due to shared DB policy. |
| 10-Stage Durable Forensic Pipeline (`forensicPipelineOrchestrator.ts`) | **PARTIALLY READY** | Orchestrator enforces per-stage states, lease recovery, resource bounds, and 9-field provenance, **but live PostgreSQL execution was not run** and end-to-end UI launch in `/fdr` is `500`-blocked. |
| OCR Extraction & Field Correction | **PARTIALLY READY** | Engine works in offline unit tests (`356/356` unit suite includes `ocrEngine.test.ts`), **but `ocrRouteConfidenceStatus.test.ts` failed** due to stale `@prisma/client` import. |
| Controlled ML Advisory Screening | **PARTIALLY READY** | Schema guard + CC-BY-NC license isolation verified in code, **but 3 of 5 tests in `mlScreeningIntegration.test.ts` failed (`15,000ms TIMEOUT`)** under offline mocked suite CPU pressure. |
| Independent Bank / SFMS Verification | **BLOCKED** | Fail-closed adapter (`bankGatewayAdapter.ts`) and quarantined sandbox (`bankVerificationProvider.ts`) implemented; no live bank endpoint, mTLS certs, or signing key configured (`NOT_CONFIGURED`). |
| Malware / Antivirus Scanning | **BLOCKED** | `scanDocumentForMalware` in `validation.ts` fails cleanly as `NOT_CONFIGURED` because `CLAMAV_URL` is unset. |
| External WORM Audit Shipping | **BLOCKED** | `externalAuditShipper.ts` defaults to `NOT_CONFIGURED` (`wormProtected: false`); no external retention-locked sink provisioned. |
| Report Export Engine (`CSV` & `PDF`) | **PARTIALLY READY** | Institution scoping, CSV formula neutralization, and row caps verified in unit/mocked code; live DB export + `/fdr?tab=reports` UI blocked. |
| Sidebar Role Switcher (`Sidebar.tsx`) | **UI ONLY** | `"Switch"` modal changes `AppShell` local `currentRole` cosmetic React state only; server routes derive authoritative role from verified session / DB. |
| User/Role Management, System Settings, Institution Admin CRUD UI | **NOT IMPLEMENTED** | Only `POST /api/auth/provision-admin` exists; no web admin screens exist for managing users, institutions, or system configuration. |

### Interactive Controls Audit Summary
- **Working in Code (once `/fdr` bundle blocker is resolved):** `/login` form validation & submit handler; `FdrControlRoom.tsx` tab navigation, search/filter URL syncing, 30s polling (`useFdrSync`), CSV/PDF export triggers, renewal modal, release transition modal (`ReleaseReadinessView`), discrepancy/finding resolution modal (min 10-char justification), lifecycle detail loader (`InstrumentLifecycleExplorer`), and `ConfirmDialog` flows.
- **UI-Only / Cosmetic:** `Sidebar.tsx` officer persona switcher (`REGULATORY_ROLES`), which alters display state locally without changing server authorization.
- **Broken / Disconnected:** `/admin/dashboard` never passes `initialApplications` from `fetchApplications()`, leaving the form hidden behind `"Institution not configured"`; `handleSaveScrutiny()` assumes `selectedApp` is non-null; `AssignReviewerModal` pre-populates hardcoded defaults (`officerId: "usr-officer-01"`, `officerName: "Dr. R. Ramanathan"`); `resolveRiskFindingServerAction` and `requestBankVerificationAction` callers in `FdrControlRoom.tsx` pass fallback UI strings (`"usr-officer"`, `"Regulatory Scrutiny Officer"`).

---

## Phase E — AI & Forensic Capability Audit

**Critical Principle:** No real labelled bank FDR validation dataset exists in this repository. Synthetic and third-party document datasets must never be presented as genuine FDR fraud accuracy.

| Component | Algorithm / Model | Input -> Output | Code / API Path | What Is Tested | Advisory vs Authoritative | Authentic FDR Validation Data & Accuracy |
|---|---|---|---|---|---|---|
| 1. OCR Extraction | Tesseract.js v7.0.0 WASM (`eng.traineddata` int8) + `pdf-parse` native PDF text hybrid | PDF/JPEG/PNG -> text, word confidences (`0..1`), status (`MEASURED`/`UNMEASURED`/`FAILED`/`LEGACY_UNKNOWN`), bboxes | `ocrEngine.ts`, `ocrStructureBuilder.ts`, `/api/fdr/.../ocr` | Unit tests (`ocrEngine`, `ocrMultiPagePipeline`, `ocrResourceGovernance`, `ocrStructureBuilder`) pass; `ocrRouteConfidenceStatus.test.ts` **fails** (stale `@prisma/client`) | Advisory legibility signal only; disclaimer explicitly states OCR confidence is not authenticity | **None on real bank FDRs.** Phase 2 OCR prototype baseline tested only on 60 synthetic generated line crops (CER `0.54%`, WER `2.81%`, Exact Match `90.00%`); no fine-tuned model trained yet |
| 2. 12-Field FDR Contract | Deterministic contextual regex + Indian currency words parser + date parser (`parseAndValidateDate`) | OCR lines/words -> 12 typed candidate fields (`fdrNumber`, `bankName`, `institutionName`, `amount`, `issueDate`, `maturityDate`, `ifsc`, `branchName`, `amountInWords`, `tenureText`, `interestRate`, `lienEndorsementText`) with `status` & bboxes | `ocrIntelligence.ts` | Unit tests pass (`ocrIntelligence.test.ts`, `stage1RegistryLienIntegrity.test.ts`) | Advisory candidate extraction for human verification & discrepancy matrix | **No real FDR benchmark accuracy measured** |
| 3. Document Metadata | `exifr` (EXIF/XMP/TIFF/JFIF, GPS stripped) + `pdf-lib` PDF doc info | Buffer -> software, producer, timestamps, hardware scanner vs editor keyword match (`photoshop`, `canva`, `ilovepdf`, etc.), temporal inversion check | `metadataAnalyzer.ts`, `/api/fdr/.../metadata` | Unit tested offline (`metadataAnalyzer.test.ts`) | Advisory indicator only (non-proof) | Not applicable (deterministic parser); no real FDR false-positive study |
| 4. ELA & Layout Analysis | JPEG Q90 recompression pixel diff + DQT quantization table extraction + text-box geometry variance (baseline, height jumps, negative spacing) | Image/rasterized PDF -> normalized ELA scores, private PNG heatmap artifact, layout anomaly findings | `elaAndLayoutAnalyzer.ts`, `pdfRasterizer.ts`, `/api/fdr/.../ela`, `/layout` | Unit tested (`elaAndLayoutAnalyzer.test.ts`, `pdfRasterizer.test.ts`) | Advisory screening indicator only | **No ground-truth FDR tampering evaluation** (naturally triggered by resaves/scans/skew) |
| 5. Barcode & QR Analysis | `jsQR` + `@zxing/library` (QR, Code128, Code39, DataMatrix) + strict no-fetch payload parser (SSRF-safe) | Image / embedded PDF streams -> decoded payloads + comparison against submitted FDR fields | `barcodeAnalyzer.ts`, `/api/fdr/.../barcodes` | Unit tested (`barcodeAnalyzer.test.ts`) | Consistency check only (explicit notice: QR match does not prove bank issuance) | Deterministic decoder; no real bank QR cryptogram verification |
| 6. Seal & Signature Detection | Anchor-word regex + RGB ink chromaticity segmentation (`EXPERIMENTAL_HEURISTIC`); **zero trained object-detection weights** | Image + OCR word anchors -> `DocumentVisualRegion` boxes (`BANK_SEAL`, `BRANCH_MANAGER_SIGNATURE`, `AUTHORIZED_SIGNATORY`, `JOINT_HOLDER_SIGNATURE`) | `sealAndSignatureDetector.ts`, `/api/fdr/.../visual-regions` | Unit tested (`sealAndSignatureDetector.test.ts`) | Strictly experimental visual aid for manual reviewer verification | **0% ML validation — explicitly labeled `EXPERIMENTAL_HEURISTIC` with no trained YOLO/R-CNN/ONNX weights** |
| 7. Risk Assessment | Deterministic decoupled weighted scorer (`DEFAULT_RISK_WEIGHTS`, max 100) + multi-pipeline target deduplication (`NO_INDICATORS_FOUND` when 0 open findings) | Aggregate stage findings -> composite score `0..100`, tier (`LOW`/`MEDIUM`/`HIGH`/`CRITICAL`), disclaimer | `riskEngine.ts` (split needed for client use), `/api/fdr/.../findings` | Mocked unit tests (`riskEngine.test.ts`) pass | Advisory triage score; never approves release or establishes forgery | Deterministic compliance formula (not an empirical ML classifier) |
| 8. ML Review Prioritization & Research Models | `fdr_review_prioritizer` (scikit-learn `RandomForestClassifier`, 9 features, connected advisory); `kriyam_img_tamper_screener` & `kriyam_text_tamper_screener` (`CC-BY-NC-4.0`, blocked by default); ResNet18 (`NOT_TRAINED`); DocTamper (`NOT_CONFIGURED`) | 9 bounded numeric features -> JSON advisory probability via Python subprocess worker | `mlScreeningService.ts`, `ml-prototype/`, `/api/fdr/.../ml-screening` | Input validation & license gate pass; **3 worker inference tests failed with `15,000ms` timeout** in `npm run test:mocked` | Strictly `isAdvisoryOnly: true`; isolated from `riskEngine` & release eligibility | **No authentic bank FDR validation.** `fdr_review_prioritizer`: Accuracy `81.25%`, F1 `74.29%`, ROC-AUC `0.8845` on **synthetic CSV** (240 test rows). Kriyam Image (`F1 0.9474`, **`FPR 58.33%`**) & Kriyam Text (`F1 0.9646`, synthetic negative crops) are CC-BY-NC-4.0 non-FDR Indian docs |
| 9. Evidence Traceability | 9-field provenance object (`documentChecksum`, `analyzerName`, `analyzerVersion`, `processingConfig`, `pageNumber`, `sourceRegion`, `executedAt`, `actualResult`, `failureOrInconclusiveReason`, `supportingArtifactRef`) | Orchestrator stages -> persisted `FdrRiskFinding.evidenceJson` & `ForensicStageExecution` rows | `forensicPipelineOrchestrator.ts`, `riskEngine.ts` | Covered in offline unit/orchestrator logic; live PostgreSQL suite not executed here | Authoritative audit metadata for forensic findings | Schema/contract verified in code |
| 10. Document Integrity & Hashing | SHA-256 buffer digest (`crypto.createHash`) + timing-safe comparison (`crypto.timingSafeEqual`) + optional PDF `/ByteRange` / X.509 parsing (`crypto.X509Certificate`) | Uploaded file / PDF bytes -> verified SHA-256 + structural `/ByteRange` revision status | `fdrStorage.ts`, `supabaseStorageProvider.ts`, `pdfIntegrityAnalyzer.ts` | Unit tested (`pdfIntegrityAnalyzer.test.ts`, `documentStorage.test.ts`) | Authoritative byte-integrity checksum; **PDF signature parsing always yields `CERTIFICATE_TRUST_UNKNOWN` offline** | Verified deterministically for SHA-256; **PKI CA chain & CRL/OCSP not implemented** |

---

## Phase F — Security & External Integration Status

| Control / Integration | Classification | Code & Verification Reality |
|---|---|---|
| Authentication & Session Security | **Partially Implemented** (live DB runtime blocked) | `scrypt` password hashing (`N=32768`), HMAC-SHA256 tokens with secret rotation support, `HttpOnly`/`SameSite=Lax` (+ `Secure` in prod), DB revocation + `sessionVersion` + `tokenValidAfter`, durable PostgreSQL `authRateLimit` + `.fdr-session-revocations.jsonl` fallback. Blocked in current dev check by `HTTP 500` & offline DB. |
| Role-Based Access Control (RBAC) | **Implemented** (server-side) | Authoritative role checks in `auth.ts` (`CENTRAL_REGULATORY_ROLES`, `REGULATORY_SCRUTINY_WRITE_ROLES`, `INSTITUTIONAL_USER_ROLES`), `documentAuthorization.ts`, and all 28 non-login API routes. Client header role spoofing ignored; UI role switcher is cosmetic only. |
| Institution-Level Tenant Isolation | **Implemented** (server-side; live DB not run) | `authorizeInstitutionAccess()`, `verifyFdrAccess()`, scoped `getCommandCenterData()`, export scoping in `/api/fdr/reports/export`. Cross-tenant denial logged to `securityAudit.ts`. |
| File Upload Validation | **Implemented** | 15 MB cap, magic-byte inspection (`%PDF-`, JPEG, PNG), MIME/extension parity, sanitized filenames, 4096 px axis / 36 MP image cap, 20-page PDF limit (`validation.ts`). |
| Private Document Storage | **Implemented** (live bucket unverified in this audit) | `SupabaseStorageProvider` (private buckets only, UUID storage keys, server-side `service_role` guard, signed URLs bound to actor). Live Supabase network calls skipped per Phase A isolation rules. |
| SHA-256 Document Integrity | **Implemented** | Computed on upload, verified on retrieval with `crypto.timingSafeEqual`, and preserved in `storageMigration.ts` recovery manifests. |
| Audit Logging & Hash Chain | **Partially Implemented** (DB-path only, non-WORM) | `auditLog.ts` records actor/action/entity/before-after state/correlation ID and links SHA-256 `entryHash` -> `previousHash`, explicitly disclosing (`AUDIT_CHAIN_LIMITATION_NOTICE`) it is **not** immutable against privileged DBA `UPDATE`/`DELETE`. |
| Assignment Transaction Integrity | **Implemented** (code & P2002 classification unit-tested) | Single-transaction supersession + create + audit log guarded by PostgreSQL partial unique index `fdr_assignments_fdrId_active_unique_idx`; Step 4.1 removed all message-text fallbacks from `isActiveAssignmentConflict()` (`12/12` pass). |
| Antivirus / Malware Integration | **Not Configured** | `scanDocumentForMalware` requires `CLAMAV_URL`; currently returns `NOT_CONFIGURED` pass-through notice. |
| Bank / SFMS Integration | **Not Configured** | `bankGatewayAdapter.ts` enforces HTTPS, mTLS certs, Ed25519 signature + replay checks, and defaults to `NOT_CONFIGURED`. `SandboxBankVerificationProvider` is permanently quarantined (`UNAVAILABLE`). |
| PDF CMS Signature Verification | **Partially Implemented** | `pdfIntegrityAnalyzer.ts` parses `/ByteRange`, detects post-signature appended bytes, and inspects DER X.509 certificates (`subject`, `issuer`, expiry). Explicitly **does not** perform full CMS cryptographic signature verification, CA trust chain validation, or CRL/OCSP revocation checks (`CERTIFICATE_TRUST_UNKNOWN`). |
| External WORM Immutable Archive | **Not Configured** | `externalAuditShipper.ts` defaults to `NOT_CONFIGURED` (`wormProtected: false`); no external retention-locked bucket/vault configured. |
| Environment, Secrets & Security Headers | **Implemented** (CSP dev vs prod split) | `env.ts` enforces 32+ char `AUTH_SECRET` in `NODE_ENV=production`. `next.config.ts` and `middleware.ts` enforce `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy`, `Permissions-Policy`, strict CORS, prod HSTS, and per-request CSP nonces (`'unsafe-eval'`/`'unsafe-inline'` restricted to dev script-src only, though `style-src 'self' 'unsafe-inline'` remains). |

---

## Phase G — Current User Interface Review

### 1. Visual Evidence & Live Browser Findings
- Inspected live at `http://localhost:3000` via Playwright WebView across `/`, `/login`, `/fdr`, `/fdr?tab=workbench`, `/fdr?tab=register`, `/fdr?tab=audit`, and `/admin/dashboard` on Desktop (`1440x900`) and Mobile (`390x844`).
- Verified latest host screenshot: [final_step_16.png](file:///C:/Users/Kishore/.gemini/antigravity/brain/25ee7ab0-25dd-4d62-b941-a34baa1db88c/browser_evidence/84d28614-d21b-4d24-9b40-ca2222123d7b/final_step_16.png) — confirms the Next.js `15.5.29` (Turbopack) Build Error modal (`Module not found: Can't resolve 'dns'` via `./src/lib/db.ts -> ./src/lib/fdr/riskEngine.ts -> ./src/app/fdr/FdrControlRoom.tsx -> ./src/app/fdr/page.tsx`) rendering over the mobile viewport.

### 2. Concrete UI & Information Architecture Deficiencies Found in Code & Browser
1. **Blocking Error Overlay Across App:** Prefetching `/fdr` from `/login` or `/admin/dashboard` raises the full-screen Turbopack Build Error overlay, occluding clickable controls (causing `ELEMENT_OCCLUDED` when clicking Sign In).
2. **Orphaned & Mislinked Entry Points:** `/admin/dashboard` shows `"← Applicant Portal"` pointing to `/`, which redirects back to `/fdr`; `ApplicationWizard.tsx` is unmounted. Meanwhile, `/admin/dashboard` always renders `"Institution not configured"` because `page.tsx` does not invoke `fetchApplications()`.
3. **Duplicated Icon Badge Colors & Mixed Iconography:** In `Sidebar.tsx`, `"Forensic Workbench"` (`microscope`) and `"FDR Trust Guard"` (`shield-check`) share identical purple badge styling (`bg-purple-50 text-purple-700`), while `"Discrepancy Workbench"` (`file-diff`) and `"Alerts & Escalations"` (`alert-triangle`) share identical rose badge styling (`bg-rose-50 text-rose-700`). Across `FdrControlRoom.tsx` and `DashboardClient.tsx`, raw emoji glyphs (`🔬`, `🏦`, `⚖️`, `🛡️`, `🏛`) sit alongside Lucide vector icons, reducing visual consistency.
4. **Cosmetic Client Role Switcher & Hardcoded Actor Strings:** `Sidebar.tsx` exposes `"Switch Officer Persona"` (`REGULATORY_ROLES`) which mutates `AppShell` local `currentRole` state only — creating the misleading impression of changing authorization when server access is strictly cookie-bound. In `FdrControlRoom.tsx`, `assignReviewerModal` and action payloads still retain hardcoded defaults (`"usr-officer"`, `"usr-officer-01"`, `"Dr. R. Ramanathan"`).
5. **Monolithic Single-Route Architecture:** All 12 workspaces live inside a 2,526-line client component (`FdrControlRoom.tsx`) switched by `?tab=`, rather than separate App Router segments, making independent route code-splitting and targeted error boundaries harder.
6. **Hydration Warning:** Browser console on `/login` and `/admin/dashboard` emitted a React server/client hydration attribute mismatch warning.

---

## Phase H — Consolidated Feature Readiness Matrix

| Feature | Page / API | Backend | Frontend | Test Evidence | Accuracy Evidence | Status | Required Upgrade |
|---|---|---|---|---|---|---|---|
| Command Center & 12 Workspaces | `/fdr`, `/api/fdr/sync` | DB queries & Decimal KPIs present | Implemented in `FdrControlRoom.tsx` (`500` on bundle) | Unit/mocked KPI tests pass; live DB UI broken (`HTTP 500`) | Deterministic INR sums | **BLOCKED** | Extract client-safe pure fns out of `riskEngine.ts` & `lifecycleService.ts` |
| Authentication & Sessions | `/login`, `/api/auth/*` | Implemented (`scrypt`, HMAC, DB revocation & rate limits) | Login form renders (occluded in dev; no signup/reset UI) | `authentication.test.ts` passes offline; live `POST /api/auth/login` & `/me` returned `500` in dev | N/A | **BLOCKED** | Fix dev `500` on `/api/auth/*`, point local/staging PG cleanly, verify login/logout flow |
| Admin Inspection Station | `/admin/dashboard`, `actions.ts` | Server Actions exist & enforce role checks | `page.tsx` passes no data; empty state only | Not covered by E2E tests | Compliance norm math unit-tested (`compliance.test.ts`) | **PARTIALLY READY** | Wire `fetchApplications()` in `page.tsx`, guard null `selectedApp`, fix broken portal link |
| Applicant Onboarding Wizard | `ApplicationWizard.tsx` (no route) | No API route saving new institutional applications from wizard | Component exists, orphaned | `compliance.test.ts` covers FSR/area formulas only | Deterministic AICTE norms | **NOT IMPLEMENTED** | Either mount at `/apply` with authenticated persistence API or remove dead links |
| Private Document Vault & Signed Access | `/api/fdr/.../documents*` | `SupabaseStorageProvider`, `signedAccess.ts`, `documentAuthorization.ts` | Upload modal + doc viewer | `documentStorage.test.ts`, `stage2StorageRecovery.test.ts` pass; live Supabase unverified here | N/A | **PARTIALLY READY** | Verify live private upload/download/ELA flow against isolated Postgres + Supabase bucket |
| Forensic 10-Stage Pipeline | `/api/fdr/.../pipeline` | `forensicPipelineOrchestrator.ts` (lease, retry, 10 stages) | Workbench triggers & displays stages | Offline unit suites pass; live DB job recovery not executed here | Mixed heuristic + deterministic rules | **PARTIALLY READY** | Isolate local PG DB & verify 10-stage job execution end-to-end |
| OCR & 12-Field Extraction | `/api/fdr/.../ocr`, `corrections` | `ocrEngine.ts`, `ocrIntelligence.ts` | Workbench field table & bbox highlight | `ocrEngine.test.ts` passes; **`ocrRouteConfidenceStatus.test.ts` fails** (`@prisma/client`) | Synthetic crop baseline only (CER 0.54%); **0 real FDR evals** | **PARTIALLY READY** | Migrate remaining 5 files from `@prisma/client` & evaluate on consent-cleared FDR scans |
| Experimental ML Screening | `/api/fdr/.../ml-screening` | `mlScreeningService.ts`, `inference_worker.py` | Optional workbench inspection | 2/5 pass; **3/5 fail (`15,000ms TIMEOUT`)** in `mlScreeningIntegration.test.ts` | Synthetic CSV F1 74.3% (`prioritizer`); Kriyam CC-BY-NC non-FDR | **PARTIALLY READY** | Fix Python worker cold-start timeout in concurrent test runs; keep strictly advisory |
| Bank Verification Gateway | `/api/fdr/[fdrId]/verify-bank` | `bankGatewayAdapter.ts` (mTLS, Ed25519), quarantined sandbox | Trust Guard modal | `bankVerificationProvider.test.ts`, `externalIntegrationBoundaries.test.ts` pass | N/A | **BLOCKED** | Provision real SFMS/bank API endpoint, mTLS certs, and signing key |
| Antivirus Malware Scan | `validation.ts` (`scanDocumentForMalware`) | HTTP/ICAP ClamAV adapter | Surfaced in validation pipeline | Unit tested with mock (`NOT_CONFIGURED` / `THREAT_DETECTED`) | N/A | **BLOCKED** | Deploy ClamAV daemon & configure `CLAMAV_URL` |
| PDF Digital Signature Trust | `pdfIntegrityAnalyzer.ts` | Parses `/ByteRange` & X.509 DER metadata | Surfaced in structural card | `pdfIntegrityAnalyzer.test.ts` passes | Integrity range only; **no CA/CRL/OCSP trust** | **PARTIALLY READY** | Add full PKCS#7 CMS signature verification + Root CA / CCA India trust store |
| External WORM Audit Archive | `auditLog.ts`, `externalAuditShipper.ts` | PostgreSQL SHA-256 hash chain + export shipper interface | Audit log tab (`500`-blocked) | Unit checks pass; external shipper `NOT_CONFIGURED` | N/A | **BLOCKED** | Provision retention-locked Object Lock S3/WORM bucket & shipper credentials |
| CSV/PDF Report Exports | `/api/fdr/reports/export` | `reportExport.ts` (formula-safe CSV, ASCII PDF, scoped) | Reports tab & topbar CTA (`500`-blocked) | Tested in mocked suite | Deterministic aggregation | **PARTIALLY READY** | Verify download flow after resolving `/fdr` bundle blocker & connecting isolated DB |

---

## Phase I — Prioritized Development Roadmap

### Priority 1 — Application Must Launch & Core Workflows Must Function (Mandatory)
1. **Decouple Client Components from Server `db.ts` / Prisma 7 Modules [MANDATORY]**
   - **Missing:** Pure client-callable functions (`calculateCompositeFdrRisk`, `evaluateMaturityFollowUpTasks`, `compareEvidenceFields`) currently live inside server files importing `src/lib/db.ts`.
   - **Why it matters:** Blocks `/fdr`, triggers global Next.js build overlays across `/login` and `/admin/dashboard`, and prevents production build/launch.
   - **Modules:** Move pure risk computation to `src/lib/fdr/riskCalculator.ts` (client-safe) and pure maturity/discrepancy comparisons to `src/lib/fdr/lifecycleCalculators.ts`; update imports in `FdrControlRoom.tsx`, `FdrForensicWorkbench.tsx`, `MaturityRadarView.tsx`, and `EvidenceDiscrepancyWorkbench.tsx`.
   - **Dependencies:** None.
   - **Acceptance Criteria:** `GET /fdr` and all 12 `?tab=` views return `HTTP 200` with zero client bundle `Module not found` errors; `npm run build` succeeds.
   - **Verification:** Browser check + `npm run build` + grep verifying zero client components import `db.ts` or `src/generated/prisma`.
2. **Resolve Dev Auth `500`, Favicon `500`, & Complete Remaining Prisma 7 Test/Seed Imports [MANDATORY]**
   - **Missing:** Root cause of `GET /api/auth/me`, `POST /api/auth/login`, and `GET /favicon.ico` returning `500` in dev; 5 remaining files still import `@prisma/client` (`ocrRouteConfidenceStatus.test.ts`, `stage2dPostgresRuntime.test.ts`, `supabasePostgresIntegration.test.ts`, `prisma/seed.ts`, `e2e/fdr.spec.ts`).
   - **Why it matters:** Login/session APIs cannot fail with `500`, and CI `tsc --noEmit` + `test:mocked` must be green.
   - **Modules:** 5 legacy `@prisma/client` files, `src/app/api/auth/*`, `src/lib/auth/*`, `src/app/favicon.ico`.
   - **Dependencies:** Priority 1.1.
   - **Acceptance Criteria:** `npx tsc --noEmit` returns `0` errors; unauthenticated `/api/auth/me` returns `401`; `/api/auth/login` returns `401` (or clean JSON `503` when DB offline); valid `favicon.ico` returns `200`; local disposable PostgreSQL container (`127.0.0.1:5434`) provisioned for dev/demo without touching shared Supabase.
   - **Verification:** `npx tsc --noEmit`, `npm run test:unit`, `npm run test:mocked`, `npm run test:db:local`.

### Priority 2 — Complete FDR Upload, OCR, Scrutiny & Lifecycle Workflows (Mandatory for SIH Demo)
1. **Fix `/admin/dashboard` Data Loading & Remove Broken Portal Link [MANDATORY]**
   - **Missing:** `src/app/admin/dashboard/page.tsx` must fetch initial applications via `fetchApplications()` and handle unauthenticated/offline states explicitly; fix `← Applicant Portal` link and null-guard `selectedApp`.
   - **Modules:** `src/app/admin/dashboard/page.tsx`, `DashboardClient.tsx`, `actions.ts`.
   - **Acceptance Criteria:** Authenticated scrutiny officers see live PostgreSQL applications on `/admin/dashboard`; unauthenticated users get clear sign-in prompt.
   - **Verification:** Playwright browser flow & integration test.
2. **Remove Hardcoded Officer Strings & Cosmetic Role Switcher [MANDATORY]**
   - **Missing:** `FdrControlRoom.tsx` passes hardcoded fallback strings (`"usr-officer"`, `"usr-officer-01"`, `"Dr. R. Ramanathan"`); `Sidebar.tsx` `"Switch Officer Persona"` alters client state only.
   - **Modules:** `Sidebar.tsx`, `AppShell.tsx`, `TopHeader.tsx`, `FdrControlRoom.tsx`.
   - **Acceptance Criteria:** Displayed identity reflects authenticated `currentUser` solely (disable client spoofing toggle in production; keep role toggle only in explicit demo/test fixtures if desired).
   - **Verification:** Browser inspection across regulatory and institution roles.
3. **Applicant Onboarding / Instrument Creation UI [OPTIONAL for Officer-Only Demo / MANDATORY for End-to-End Portal]**
   - **Missing:** Route to mount/submit `ApplicationWizard.tsx` + create new `FdrInstrument` records via authenticated UI (`POST` endpoint currently missing for standalone FDR creation outside seed).
   - **Modules:** `src/app/apply/page.tsx` (or register `"New FDR"` drawer + API), `ApplicationWizard.tsx`.
   - **Acceptance Criteria:** Authenticated institution admin can register an FDR and upload a PDF/image end-to-end without seed scripts.

### Priority 3 — Forensic Evidence, Risk Analysis & Reviewer Workflows (Mandatory for Stability)
1. **Stabilize Python ML Worker Cold-Start & Timeout Behavior [MANDATORY]**
   - **Missing:** `mlScreeningIntegration.test.ts` fails 3 tests (`15,000ms` timeout) when workers start under test CPU load.
   - **Why it matters:** Live forensic/ML screening routes will fail reliably under concurrent requests on constrained hosts.
   - **Modules:** `src/lib/fdr/mlScreeningService.ts`, `ml-prototype/inference_worker.py`.
   - **Acceptance Criteria:** `npm run test:mocked` passes 100% (`208/208`) reliably with worker warm-up or explicit queue budget.
   - **Verification:** `npm run test:mocked` run 3x cleanly.
2. **Split `FdrControlRoom.tsx` Workspace Views & Add Independent Error Boundaries [OPTIONAL / RECOMMENDED]**
   - **Missing:** 2,526-line client monolith renders all 12 tabs in one bundle.
   - **Modules:** `src/app/fdr/FdrControlRoom.tsx`, React error boundaries / dynamic tab imports.

### Priority 4 — External Bank Verification, Antivirus & Cryptographic Integrations (Environment-Dependent)
1. **Live Bank / SFMS Verification Gateway Integration [MANDATORY FOR PRODUCTION / ENVIRONMENT-BLOCKED FOR STAGING]**
   - **Modules:** `bankGatewayAdapter.ts`, mTLS client certs, Ed25519 verification key, environment secrets.
2. **ClamAV Antivirus Daemon Integration [MANDATORY FOR PRODUCTION]**
   - **Modules:** `validation.ts`, containerized `clamav-rest` sidecar + `CLAMAV_URL`.
3. **Full PDF PKCS#7 / CMS Signature & CCA India Root CA / CRL / OCSP Trust Verification [MANDATORY FOR CRYPTOGRAPHIC E-SIGN VERIFICATION]**
   - **Modules:** `pdfIntegrityAnalyzer.ts` (`node-forge` or OpenSSL CMS verification + CA bundle).
4. **External Retention-Locked WORM Audit Shipping [MANDATORY FOR STATUTORY COMPLIANCE]**
   - **Modules:** `externalAuditShipper.ts` + S3 Object Lock / Azure Immutable Blob target.
5. **IPv4-Compatible PostgreSQL Pooler Networking [MANDATORY FOR IPV4 CLOUD DEPLOYMENTS]**
   - **Dependency:** Verified Supavisor IPv4 session/transaction pooler host if hosting on IPv4-only PaaS.

### Priority 5 — Dashboard UX, Visual Consistency, Accessibility & Responsive Polish (Recommended for SIH Presentation)
1. **Unify Visual Language & Fix Repeated Sidebar Badge Tones [MANDATORY FOR POLISHED DEMO]**
   - **Modules:** `Sidebar.tsx` (distinct colors for `trust-guard` vs `workbench`, and `alerts` vs `discrepancies`), replace raw emojis (`🔬`, `🏦`, `⚖️`, `🛡️`, `🏛`) in `FdrControlRoom.tsx` and `DashboardClient.tsx` with Lucide icons from `icons.tsx`.
2. **Resolve React Hydration Mismatch Warning & Mobile Spacing Polish [RECOMMENDED]**
   - **Modules:** `ThemeProvider.tsx`, `TopHeader.tsx`, `layout.tsx`, Playwright visual checks (`1440x900` and `390x844`).
3. **Add Dedicated Institution & User Management Console [OPTIONAL]**
   - **Modules:** New `/admin/users` or `/fdr?tab=admin` guarded by `ADMIN` role.

### Priority 6 — Authentic Validation, Accuracy Reporting & Controlled Release Readiness (Mandatory Before Production)
1. **Collect Authorized Real / Non-Confidential Bank FDR Evaluation Corpus [MANDATORY FOR ACCURACY CLAIMS]**
   - **Missing:** Zero measured OCR/12-field/tampering accuracy on genuine bank FDR receipts.
   - **Acceptance Criteria:** Signed off accuracy report reporting precision, recall, F1, CER/WER, and false-positive rate per bank template without mixing synthetic/Kriyam CC-BY-NC metrics into production claims.
2. **Execute CI Quality Gate & Playwright E2E Suite Against Isolated Disposable PostgreSQL [MANDATORY]**
   - **Modules:** `.github/workflows/ci-quality-gate.yml`, `e2e/fdr.spec.ts` (migrated to Prisma 7 `client.ts`).
   - **Verification:** Passing CI run covering `test:unit`, `test:mocked`, `test:db:local`, `test:e2e:browser`, `tsc --noEmit`, `lint`, and `next build`.

---

## Live Server Status
- **Local Development URL:** `http://localhost:3000`
- **Process Status:** **Running** (`npm run dev`, Next.js 15.5.29 Turbopack, bound to an isolated offline sentinel `DATABASE_URL=127.0.0.1:59999` so shared Supabase is never touched).
- **Current Launch Verdict:** **NOT READY FOR LAUNCH / DEMO** until Priority 1.1 (client bundle Prisma/pg separation fixing `/fdr` `HTTP 500`) and Priority 1.2 (dev `/api/auth/*` `500` + isolated local PostgreSQL setup) are resolved.
