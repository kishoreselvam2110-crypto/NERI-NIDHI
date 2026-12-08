# PHASE 05 — PRODUCTION-GRADE FORENSIC PROCESSING RELIABILITY REPORT

**Project:** FDR Guardian AI — SIH 2026 (`SIH26265`)  
**Workspace:** `C:\Users\Kishore\OneDrive\Desktop\SIH 2026`  
**Phase Status:** **COMPLETED & LIVE VERIFIED** — Durable PostgreSQL-backed 10-stage forensic job orchestration, strict resource bounds, 9-field provenance propagation, score-inflation deduplication, honest PDF trust & heuristic boundaries, and live Supabase PostgreSQL + Private Storage testing.

---

## 1. Deployment Request Evaluation & Durable Job Architecture

### Why Ordinary Synchronous Next.js Requests Were Insufficient
The forensic pipeline executes multi-page PDF rasterization (up to `25,000 ms` budget), Tesseract.js v7 WASM OCR (`15,000 ms` + dual-stream comparison), JPEG recompression ELA pixel analysis, barcode decoding (`jsQR` + `@zxing/library`), and multi-table transactional persistence. Running those synchronously inside standard HTTP requests without a durable job ledger creates three failure modes:
1. **Gateway / Serverless Timeout Risk:** Large scanned PDFs can exceed standard `10s–60s` proxy/serverless limits, dropping connections without preserving processing checkpoints.
2. **Concurrent Memory / OOM Spikes:** Unbounded simultaneous uploads (each decoding up to `36 MP` RGBA buffers + WASM heaps) previously also rasterized each uploaded PDF three separate times (once each in OCR, ELA, and Visual Regions).
3. **Crash Blindness & False Completion:** `FdrDocument.processingStatus` previously defaulted to `"ANALYZED"` as an opaque string, masking partial stage failures or timeouts.

### Chosen Architecture: PostgreSQL Durable Job Queue (Zero Unnecessary Broker)
Because the platform runs on managed Supabase PostgreSQL, introducing an external Redis/RabbitMQ broker was avoided. Instead, schema migration `20261207180000_phase05_forensic_pipeline_jobs` adds two durable relational tables implemented via [`src/lib/fdr/forensicPipelineOrchestrator.ts`](file:///c:/Users/Kishore/OneDrive/Desktop/SIH%202026/src/lib/fdr/forensicPipelineOrchestrator.ts):

- **`FdrForensicJob` (`fdr_forensic_jobs`):** Tracks `documentId`, `fdrId`, `institutionId`, `requestedByUserId`, `requestedByUserRole`, `documentChecksum`, `pipelineVersion`, `executionMode` (`SYNC_BOUNDED` | `ASYNC_DURABLE`), `status` (`QUEUED` | `RUNNING` | `COMPLETE` | `PARTIAL` | `FAILED`), `idempotencyKey` (`@unique`), `attemptCount` / `maxAttempts` (`3`), `lockedByWorkerId`, `lockedAt`, `leaseExpiresAt` (`120,000 ms`), `nextRunAt` (exponential backoff), `lastErrorCode`, and `configSnapshotJson`.
- **`FdrForensicStageState` (`fdr_forensic_stages`):** Persists individual status (`PENDING`, `RUNNING`, `COMPLETED`, `SKIPPED`, `FAILED`, `TIMEOUT`, `UNAVAILABLE`, `NOT_CONFIGURED`), `stageOrder`, `required`, `analyzerName`, `analyzerVersion`, `processingConfigJson`, `artifactRef`, `actualResultSummary`, `failureReason`, and millisecond timings for every stage per job.

### Pipeline & Job Lifecycle Diagrams

```mermaid
flowchart LR
  U["Upload Request POST /documents"] --> V["1. File Validation (Magic Bytes, Size, Dimensions, Bounds)"]
  V --> S["Private Storage Save (SHA-256 + Opaque Key)"]
  S --> D["Tx: Create FdrDocument PENDING + FdrForensicJob QUEUED + 10 Stages"]
  D --> M{"Mode"}
  M -- "mode=async" --> R202["Return 202 Accepted + Detached Worker"]
  M -- "mode=sync (bounded)" --> W["Claim Lease + Semaphore Slot (Max 2)"]
  R202 --> W
  W --> P2["2. PDF Processing (Single-Pass Rasterize)"]
  P2 --> P35["Parallel Stages: 3. OCR | 4. Barcode | 5. Metadata | 6. PDF Structural/Sig | 7. ELA"]
  P35 --> P89["Parallel Stages: 8. Layout Analysis | 9. Visual Regions + Dual-Stream"]
  P89 --> P10["10. Risk Synthesis + 9-Field Provenance + Deduplication"]
  P10 --> TX["Tx (30s timeout): Persist Results + Honest Rollup + Audit Chain"]
```

```mermaid
stateDiagram-v2
  [*] --> QUEUED: Create job with idempotencyKey
  QUEUED --> RUNNING: Conditional updateMany acquires lease
  RUNNING --> COMPLETE: All required stages COMPLETED
  RUNNING --> PARTIAL: Non-fatal required stage FAILED or TIMEOUT
  RUNNING --> FAILED: Critical stage failed or maxAttempts exhausted
  RUNNING --> QUEUED: Stale lease recovered or retryable error backoff
```

---

## 2. Explicit 10-Stage Processing Ledger & Completion Rule

Implemented in `FORENSIC_PIPELINE_STAGES` and `computeDocumentCompletionStatus()` inside `src/lib/fdr/forensicPipelineOrchestrator.ts`:

| Order | Stage Identifier | Analyzer Module & Version | Required Condition | Failure / Skip Semantics |
| :--- | :--- | :--- | :--- | :--- |
| 1 | `FILE_VALIDATION` | `DocumentFileValidator` (`2.0.0`) | Always required | Blocks ingestion on size/MIME/signature/dimension/page-limit violations (`400`/`413`/`415`/`422`). |
| 2 | `PDF_PROCESSING` | `PdfRasterizerAndBounds` (`2.0.0`) | Required for `application/pdf` | `SKIPPED` for PNG/JPEG. Single-pass PDF raster + native text extraction shared downstream; corrupt PDF -> `FAILED` (overall `PARTIAL`). |
| 3 | `OCR` | `Tesseract.js (WASM Core)` (`7.0.0`) | Always required | Bounded timeout (`20,000 ms`); failure/timeout yields `FAILED`/`TIMEOUT` -> overall `PARTIAL` (never `COMPLETE`). |
| 4 | `BARCODE_EXTRACTION` | `BarcodeAndQrCrossValidator` (`1.0.0`) | Always required | `jsQR` + `@zxing/library` offline parsing (zero URL fetching). |
| 5 | `METADATA_ANALYSIS` | `ExifAndPdfMetadataAnalyzer` (`1.0.0`) | Always required | EXIF/XMP/PDF metadata extraction (`gps: false` privacy safeguard). |
| 6 | `PDF_STRUCTURAL_SIGNATURE` | `PdfStructuralAndSignatureAnalyzer` (`2.0.0-stage-f3-f4`) | Required for `application/pdf` | `SKIPPED` for PNG/JPEG. Inspects revisions, JS/Launch actions, `/Tr 3`, `/ByteRange`, X.509 headers. |
| 7 | `ELA` | `ErrorLevelAnalyzer` (`1.0.0`) | Always required | Intentionally `SKIPPED` for born-digital `PDF_VECTOR`; pixel decode error -> `FAILED` -> blocks `COMPLETE`. |
| 8 | `LAYOUT_ANALYSIS` | `TextLayoutGeometryAnalyzer` (`1.0.0`) | Always required | Evaluates baseline variance, font height jumps, horizontal collisions. |
| 9 | `VISUAL_REGION_SCREENING` | `ExperimentalSealSignatureHeuristic` (`1.0.0`) | Always required | Explicitly flagged `EXPERIMENTAL_HEURISTIC` (OCR anchors + ink chromaticity). |
| 10 | `RISK_SYNTHESIS` | `UnifiedRiskSynthesisEngine` (`2.0.0`) | Always required | Must reach `COMPLETED` for `COMPLETE`; attaches 9-field provenance and persists findings atomically. |

**Strict Completion Invariant:** `computeDocumentCompletionStatus()` NEVER returns `COMPLETE` if any stage is `PENDING` or `RUNNING`, or if any `required` stage is `FAILED`, `TIMEOUT`, or `UNAVAILABLE`.

---

## 3. Resource Constraints & Untrusted Input Hardening

Enforced across [`src/lib/fdr/validation.ts`](file:///c:/Users/Kishore/OneDrive/Desktop/SIH%202026/src/lib/fdr/validation.ts), [`src/lib/fdr/pdfRasterizer.ts`](file:///c:/Users/Kishore/OneDrive/Desktop/SIH%202026/src/lib/fdr/pdfRasterizer.ts), and `forensicPipelineOrchestrator.ts`:

- **Maximum File Size:** `15 MB` (`MAX_FILE_SIZE_BYTES = 15 * 1024 * 1024`).
- **Maximum Image Dimensions:** `4096 px` per axis (`MAX_IMAGE_DIMENSION_PX = 4096`, rejecting extreme aspect-ratio `1 x 100000` bombs and `0 x 0` corrupt headers cleanly).
- **Maximum Total Pixels:** `36,000,000 px` at upload (`MAX_SAFE_IMAGE_PIXELS`); `16,000,000 px` total across PDF rasterized pages (`DEFAULT_RASTERIZER_CONFIG.maxTotalPixels`).
- **PDF Page Count Caps:** Hard reject above `20` pages (`MAX_PDF_PAGE_COUNT = 20`); bounded rasterization of first `5` pages and OCR on first `3` pages.
- **Per-Stage Execution Timeouts (`STAGE_TIMEOUT_MS`):** `FILE_VALIDATION` `5s`, `PDF_PROCESSING` `25s`, `OCR` `20s`, `BARCODE_EXTRACTION` `10s`, `METADATA_ANALYSIS` `8s`, `PDF_STRUCTURAL_SIGNATURE` `10s`, `ELA` `15s`, `LAYOUT_ANALYSIS` `8s`, `VISUAL_REGION_SCREENING` `12s`, `RISK_SYNTHESIS` `10s`.
- **Worker Concurrency & Memory Guard:** In-process semaphore caps concurrent forensic jobs at `2` (`maxConcurrentJobsPerWorker = 2`), checks `process.memoryUsage().rss` against `1024 MB` (`WorkerMemoryPressureError` defers jobs cleanly to `QUEUED` rather than risking OOM), and reuses single-pass PDF rasterization buffers instead of 3x redundant decoding.
- **Untrusted Input Sanitization:** `sanitizeUntrustedText()` strips NUL bytes and control characters (`[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]`) and truncates extracted OCR/QR/metadata strings (`250,000` chars max for OCR, `2,048` for QR, `500` for metadata software strings).

---

## 4. Evidence Provenance & Forensic Correctness Posture

### 9-Field Evidence Provenance Contract
Every synthesized `FdrRiskFinding` (`riskEngine.ts`) now embeds `ForensicEvidenceProvenance` inside `evidenceJson.provenance`:
1. `documentChecksum` (original SHA-256)
2. `analyzerName`
3. `analyzerVersion`
4. `processingConfig`
5. `pageNumber` & `sourceRegion` (`{ x0, y0, x1, y1 }` when spatial bounds exist)
6. `executedAt` (ISO-8601 UTC timestamp)
7. `actualResult` (human-readable finding observation)
8. `failureOrInconclusiveReason` (`null` or explicit limitation/error note)
9. `supportingArtifactRef` (opaque private `storageKey` or internal authenticated API endpoint — never public URLs)

### Forensic Boundaries & Score-Inflation Prevention
- **OCR Confidence != Authenticity:** Explicit `REGULATORY_OCR_DISCLAIMER` (`OcrConfidenceStatus` separates `MEASURED`, `UNMEASURED`, `FAILED`, `LEGACY_UNKNOWN`).
- **Metadata & ELA = Screening Indicators Only:** Neither independently proves tampering or non-manipulation.
- **QR Content != Bank Issuance:** Offline decoding checks submission parity only; bank verification remains mandatory.
- **Seal/Signature Analysis = `EXPERIMENTAL_HEURISTIC`:** No trained CV/ML model weights exist in the repository (`HEURISTIC_LIMITATIONS_NOTE`).
- **PDF Signature Parsing Guard (`pdfIntegrityAnalyzer.ts`):** Fixed offline `/ByteRange` + `/Contents` rollup so unvalidated trust chains report `CERTIFICATE_TRUST_UNKNOWN` (plus finding `PDF_SIGNATURE_TRUST_UNVERIFIED`) instead of claiming full certificate validity or PKI trust-chain/CRL verification.
- **Score-Inflation & Reprocessing Deduplication (`riskEngine.ts`):** `deriveObservationTarget()` preserves canonical `observationTarget` inside `evidenceJson` and maps correlated findings across QR, OCR, and Dual-Stream (e.g., `QR_AMOUNT_MISMATCH`, `OCR_AMOUNT_MISMATCH`, `NATIVE_RASTER_CONFLICT(amount)`) onto shared `TARGET_*` buckets so correlated detections count once even after PostgreSQL serialization/hydration. Repeated pipeline execution preserves previously resolved human findings and deduplicates `documentId: null` FDR-level findings.
- **No Unverified Accuracy Claims:** This codebase includes heuristic, optical, compression, and structural indicators calibrated on controlled synthetic fixtures; **no empirical precision/recall/F1 accuracy metric against real bank-forgery ground-truth datasets is claimed**.

---

## 5. Actual Verification & Test Results

- **Prisma Migration (`npx prisma migrate status`):** `16 migrations found in prisma/migrations`, `Database schema is up to date!`.
- **TypeScript Typecheck (`npx tsc --noEmit`):** Passed (`exit code 0`).
- **Next.js Production Build (`npm run build`):** Passed (`exit code 0`, 21.4s webpack compile, routes compiled including `/api/fdr/[fdrId]/documents` and `/api/fdr/[fdrId]/documents/[documentId]/pipeline`).
- **Phase 05 Reliability Suite (`node --test src/lib/fdr/__tests__/forensicPipelineReliability.test.ts`, live Supabase PostgreSQL + Private Storage):** **`6 / 6` passed (`0` failed, `0` skipped):**
  - Stage completion rules never mark `COMPLETE` when required stages are pending, failed, timed out, or unavailable.
  - Resource boundaries reject `>4096px` wide images, `0x0` corrupt PNG headers, `>20`-page PDFs, and sanitize NUL/control characters in untrusted text.
  - Offline PDF signature parsing reports `CERTIFICATE_TRUST_UNKNOWN` + `PDF_SIGNATURE_TRUST_UNVERIFIED` rather than claiming full PKI certificate trust validity.
  - 9-field evidence provenance and post-DB correlated target deduplication (`TARGET_AMOUNT` score = `40` once instead of `99` across QR + OCR + Dual-Stream).
  - Live PostgreSQL + Supabase Private Storage orchestration: genuine `PDF`, `PNG` (QR), and `JPEG` reach `COMPLETE`; corrupt PDF fails `PDF_PROCESSING` cleanly (`PARTIAL`, never `COMPLETE`); OCR timeout triggers `TIMEOUT` -> `PARTIAL`; worker memory guard throws `WorkerMemoryPressureError`; interrupted job with expired lease recovers via `recoverStaleForensicJobs` (`INTERRUPTED_JOB_RECOVERED`) and completes on retry; duplicate `idempotencyKey` replays existing job; reprocessing preserves resolved reviewer findings and avoids duplicate `OPEN` findings.
  - Database outage handling (`markDatabaseUnreachable()`, offline `persistUnifiedRiskFindings` fallback, simulated `P1001` DB connectivity failure).
- **Regression Suites (`node --test`, live Supabase PostgreSQL):** **`76 / 76` passed (`16` suites, `0` failed, `0` skipped):**
  - `pdfIntegrityAnalyzer.test.ts`, `elaAndLayoutAnalyzer.test.ts`, `sealAndSignatureDetector.test.ts`, `barcodeAnalyzer.test.ts`, `riskEngine.test.ts`, `lifecycleIntegrityAndTransactions.test.ts`, and `productionAuthSecurity.test.ts`.
- **Legacy End-to-End Suites Under Local Storage (`FDR_STORAGE_PROVIDER="local"`):** `e2eForensicPipeline.test.ts` + `pipelineValidation.test.ts`: **`30 / 30` passed (`4` suites, `0` failed, `0` skipped)**. *(Note: Under `.env`'s default `FDR_STORAGE_PROVIDER="supabase"`, those two legacy pre-Phase-02 tests fail HTTP `415 InvalidMimeType` because their fixtures call `saveDocument(key, buf)` without specifying `{ mimeType: "application/pdf" }`, triggering Supabase's strict `application/octet-stream` rejection on private buckets.)*
