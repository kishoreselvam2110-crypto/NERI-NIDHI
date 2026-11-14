# FDR Guardian AI — OCR Intelligence Engine Architecture & Security Audit
**Problem Statement SIH26265 | Fixed Deposit Receipt / Security Deposit Verification Portal**  
**Document ID:** `DOC-ML-OCR-AUDIT-20261108`  
**Stage:** Stage A — Read-Only Repository Audit & Proposed Implementation Plan  
**Target Branch:** `feature/fdr-ocr-ml` | **Baseline Commit:** `fdac6a00b35ff0326a1a33a655a8ed62c413e988`  
**Date:** November 2026  
**Status:** AUDIT COMPLETE — PENDING STAGE A APPROVAL  

---

## 1. Executive Summary

This audit establishes the baseline architectural, security, data-governance, and engineering state of the Optical Character Recognition (OCR) and candidate extraction subsystems within the **FDR Guardian AI** platform (`SIH26265`). 

FDR Guardian AI is a high-assurance financial document verification portal designed for statutory authorities (such as AICTE) to scrutinize bank-issued Fixed Deposit Receipts (FDRs) pledged as security deposits by educational institutions. Unlike consumer document processing, financial document scrutiny requires:
1. **Zero Fabrication:** Neither text, bounding boxes, confidence scores, nor validation statuses may ever be invented or defaulted to mock values.
2. **Transparent Failure Semantics:** Failures, timeouts, and unreadable scans must be reported as explicit typed errors, never masked as high-confidence outputs.
3. **Evidence-Backed Traceability:** Every extracted field must link directly to recognized word tokens, character bounding boxes, source pages, and normalized coordinate systems.
4. **Strict Model & Data Governance:** Quarantined synthetic research artifacts (`fdr_eng_pilot25.traineddata`, `fdr_review_prioritizer.joblib`, synthetic line crops) must remain completely excluded from production execution paths. Real-world OCR accuracy must be transparently reported as `NOT_VALIDATED` unless evaluated on authorized, traceable bank documents.

---

## 2. Regulatory & Data Governance Mandate

### 2.1 Non-Invention & Containment Invariants
- **No Synthetic Financial Records:** Synthetic FDR certificates, fabricated bank confirmation letters, generated IFSC codes, randomized deposit amounts, and simulated verification API responses are strictly prohibited in runtime and active workflows.
- **Quarantine of Synthetic ML Models:**
  - `fdr_eng_pilot25.traineddata` (located in research archives) was trained on synthetic line crops; it is **quarantined** and MUST NOT be loaded into the production OCR pipeline.
  - `fdr_review_prioritizer.joblib` was trained on synthetic tabular datasets; it is **quarantined** and excluded from production routing.
  - The production pipeline must run exclusively on the upstream, trusted `eng.traineddata` (v7.0.0 fast English model, SHA-256 verified, local offline execution).
- **Domain Independence:** Datasets derived from Aadhaar, PAN cards, commercial invoices, or generic resumes must not be claimed as FDR validation benchmarks.
- **Accuracy Status:** In the absence of an authorized, multi-bank corpus of genuine statutory FDR documents with independent legal ground truth, system documentation and UI telemetry must explicitly state:
  $$\text{REAL\_WORLD\_FDR\_OCR\_ACCURACY: NOT\_VALIDATED}$$

---

## 3. Inventory of Existing OCR Architecture & Source Files

| Module / Path | Lines | Purpose & Current Responsibilities |
|---|---|---|
| `src/lib/fdr/ocrEngine.ts` | 1,508 | Core OCR execution engine: Tesseract.js WASM v7.0.0 worker management, hybrid PDF text extraction, 12-field regex candidate extraction, bounding box matching (`findFieldBoundingBox`), discrepancy checks, database persistence (`persistDocumentExtraction`), and reviewer correction logging (`recordFieldCorrection`). |
| `src/lib/fdr/pdfRasterizer.ts` | 410 | Pure Node.js server-side PDF rasterization pipeline: scale 1.5 rendering, rotation normalization (0°, 90°, 180°, 270°), resource ceilings (max 5 pages, 4096px dimension, 16 MP aggregate, 25s timeout), native text extraction, and proportional word-token segmentation (`segmentTextItemIntoWords`). |
| `src/lib/fdr/types.ts` | 788 | Shared DTO definitions: `DocumentOcrExtractionResultDto`, `ExtractedFieldCandidate`, `DocumentFieldCorrectionDto`, forensic analysis DTOs, and lifecycle states. |
| `prisma/schema.prisma` | 606 | PostgreSQL schema: `DocumentExtraction` (stores extracted fields, confidence, engine metadata, `rawExtractionJson`, `provenanceJson`) and `DocumentFieldCorrection` (immutable reviewer audit trail). |
| `src/lib/fdr/validation.ts` | 324 | Binary magic-byte validation (`%PDF-`, JPEG, PNG), extension matching, file size limits (15 MB), and image dimension decompression bomb prevention (36 MP ceiling). |
| `src/lib/fdr/elaAndLayoutAnalyzer.ts` | 892 | Error Level Analysis (ELA) and layout consistency analysis (`analyzeTextLayoutConsistency`). Consumes OCR word tokens to detect font anomalies and baseline misalignments. |
| `src/lib/fdr/sealAndSignatureDetector.ts` | 412 | Seal and signature region detection (`detectSealAndSignatureRegions`). Consumes OCR word tokens to identify semantic anchors (`"Branch Manager"`, `"Official Seal"`). |
| `src/app/api/fdr/[fdrId]/documents/route.ts` | 575 | Upload route: ingests files, triggers parallel analysis (Metadata, Barcode, OCR via `processDocumentOcr`, ELA), passes OCR words to Phase 2 analyzers, and commits extraction via Prisma transaction. |
| `src/app/api/fdr/[fdrId]/documents/[documentId]/ocr/route.ts` | 308 | Dedicated OCR endpoint: `GET` returns cached or database extractions; `POST` executes audited on-demand OCR reprocessing. |
| `src/components/fdr/ForensicDocumentViewer.tsx` | 646 | Reviewer canvas: displays document scan, renders bounding box overlays for words and fields, and presents extracted intelligence panels. |
| `src/components/fdr/EvidenceDiscrepancyWorkbench.tsx` | 520 | Reviewer reconciliation workbench: side-by-side comparison of Registry Values vs. OCR Extracted Text vs. Core Banking records, with correction modal. |
| `src/lib/fdr/__tests__/ocrEngine.test.ts` | 406 | 13 automated unit tests: candidate parsing, end-to-end PDF OCR, corrupt buffer recovery, reviewer corrections, and bounding box mapping. |
| `src/lib/fdr/__tests__/ocrIntelligence.test.ts` | 135 | 16 automated unit tests: individual tests for all 12 statutory FDR fields, cross-checks (dates, IFSC vs bank, amount figures vs words), and sparse document non-invention. |
| `src/lib/fdr/__tests__/ocrResourceGovernance.test.ts` | 123 | 7 automated unit tests: 36 MP image dimension limits, 15 MB file ceiling, corrupt buffer handling, concurrency safety, and worker termination. |
| `src/lib/fdr/__tests__/pdfRasterizer.test.ts` | 357 | 15 automated unit tests: PDF magic bytes, rotation handling, memory bounds, hybrid digital vs scanned classification, and bank boundary invariants. |

---

## 4. Detailed Gap Analysis & Audit Findings

### 4.1 Existing Strengths
1. **Real Offline WASM OCR:** Tesseract.js v7.0.0 executes locally without external third-party API dependencies or network egress, preserving institutional data confidentiality.
2. **Hybrid PDF Pipeline:** Digital PDFs extract native font glyphs at high fidelity while rasterizing scanned pages, avoiding unnecessary OCR compute when digital vector text is present.
3. **12-Field Candidate Coverage:** Specific regex patterns and token search algorithms exist for all 12 statutory FDR fields (`fdrNumber`, `bankName`, `branchName`, `ifsc`, `amount`, `amountInWords`, `issueDate`, `maturityDate`, `institutionName`, `tenureText`, `interestRate`, `lienEndorsementText`).
4. **Bounding Box Association:** `findFieldBoundingBox()` dynamically correlates extracted text with OCR word bounding boxes and computes enclosing rectangles for multi-word phrases.
5. **Strict Resource Governance:** Upload ceiling (15 MB), image dimension ceiling (36 MP), raster limit (16 MP cumulative), and safety timeouts (15s–25s) effectively mitigate denial-of-service and decompression bomb risks.
6. **Immutable Reviewer Audit Trail:** `DocumentFieldCorrection` records reviewer identity, timestamp, original value, corrected value, and mandatory justification without mutating the raw OCR extraction record.

---

### 4.2 Missing Functionality (Gaps)

#### Gap 1: Incomplete Hierarchical Document Layout Model
- **Current State:** The OCR result exposes a flat `words` array and flat `extractedText` string.
- **Deficiency:** Lacks the structured hierarchy:
  $$\text{Document} \longrightarrow \text{Page}[] \longrightarrow \text{Block}[] \longrightarrow \text{Line}[] \longrightarrow \text{Word}[]$$
- **Impact:** Reviewers cannot inspect structured paragraphs, tables, key-value blocks, headers, or footers. Non-field document content (clauses, instructions, bank terms) cannot be navigated hierarchically or mapped to reading order.

#### Gap 2: Incomplete Coordinate Representation
- **Current State:** Bounding boxes are stored as raw pixel coordinates (`{ x0, y0, x1, y1 }`) or PDF viewport points.
- **Deficiency:** Lacks normalized $[0, 1]$ coordinates:
  $$x_{\text{norm}} = \frac{x}{\text{width}}, \quad y_{\text{norm}} = \frac{y}{\text{height}}$$
- **Impact:** Frontend UI components must recompute normalization on every resize or high-DPI scaling. Furthermore, PDF point coordinates ($72\text{ dpi}$) and raster pixel coordinates ($150\text{--}300\text{ dpi}$) are mixed without explicit coordinate-system discrimination.

#### Gap 3: Missing Image Preprocessing Pipeline
- **Current State:** Direct image inputs and rasterized PDF pages are fed directly into Tesseract without preprocessing, except for basic downscaling if $>1800\text{px}$.
- **Deficiency:** No orientation detection (0°, 90°, 180°, 270°), no deskewing, no adaptive thresholding, no contrast normalization.
- **Impact:** Skewed camera photos or rotated mobile uploads suffer degraded OCR character recognition and miss field candidate regexes.

#### Gap 4: Worker Concurrency & Queue Governance
- **Current State:** A single `sharedWorkerInstance` with a boolean `isWorkerBusy` flag. When busy, it calls `createWorker("eng", 1, ...)` ad-hoc and terminates it immediately after recognition.
- **Deficiency:** No bounded request queue, no managed worker pool (e.g., max 2 concurrent workers), and no concurrency backpressure. Multiple simultaneous document uploads cause CPU and memory spikes during worker initialization.
- **Lack of Cancellation:** Does not accept an `AbortSignal` for user cancellations or request timeouts.

#### Gap 5: Candidate Status Granularity
- **Current State:** Candidate fields use a 3-value enum: `"CANDIDATE" | "AMBIGUOUS" | "NOT_FOUND"`.
- **Deficiency:** Requirement mandates 6 distinct statuses:
  $$\text{FOUND} \mid \text{LOW\_CONFIDENCE} \mid \text{NOT\_FOUND} \mid \text{AMBIGUOUS} \mid \text{CONFLICT} \mid \text{INVALID\_FORMAT}$$
- **Impact:** Syntax errors (e.g., malformed IFSC `SBIN000` with 7 characters) are lumped with valid candidates or not-found fields instead of being explicitly flagged as `INVALID_FORMAT`. Multiple conflicting values across pages (e.g., page 1 says ₹25,00,000, page 2 says ₹50,000) cannot be represented as `CONFLICT`.

#### Gap 6: Evidence Traceability per Candidate
- **Current State:** Candidates store `supportingTextSnippet` and `boundingBox`.
- **Deficiency:** Lacks `evidenceWordIds: string[]`, `extractionMethod: "EXACT_REGEX" | "CONTEXTUAL_LABEL" | "TABLE_ROW" | "HEURISTIC"`, and `validationMessages: string[]`.
- **Impact:** Reviewer cannot highlight the exact individual words contributing to a multi-word field.

---

### 4.3 Duplicate Functionality & Type Inconsistencies

1. **Word Token Definitions Duplicated Across 5 Modules:**
   - `RawOcrOutput["words"]` in `src/lib/fdr/ocrEngine.ts`
   - `NativePdfWordToken` in `src/lib/fdr/pdfRasterizer.ts`
   - `WordToken` in `src/lib/fdr/elaAndLayoutAnalyzer.ts`
   - `WordAnchor` in `src/lib/fdr/sealAndSignatureDetector.ts`
   - `words` in `DocumentOcrExtractionResultDto` in `src/lib/fdr/types.ts`
   *Resolution:* Unify into canonical `OcrWordDto` and `BoundingBoxDto` in `src/lib/fdr/types.ts` and export for all analyzers.

2. **Bounding Box Interface Duplicated Across 4 Files:**
   - `BoundingBox` in `pdfRasterizer.ts`
   - Inline `{ x0: number; y0: number; x1: number; y1: number }` in `ocrEngine.ts`, `types.ts`, `sealAndSignatureDetector.ts`.
   *Resolution:* Standardize on `OcrBoundingBox` supporting both absolute pixel coordinates and normalized $[0, 1]$ coordinates.

3. **Discrepancy Checking Logic Fragmented:**
   - Date chronologies and IFSC-to-bank consistency are partially evaluated in `ocrEngine.ts` and partially in `riskEngine.ts`.
   *Resolution:* Maintain extraction-level textual discrepancies within the OCR result DTO while reserving forensic risk scoring for `riskEngine.ts`.

---

### 4.4 Performance & Reliability Bottlenecks

1. **Worker Spin-Up Latency:** Spawning an ephemeral Tesseract worker takes $1,200\text{--}2,500\text{ms}$ on Node.js/WASM due to WebAssembly compilation and language data loading. Spawning ephemeral workers for concurrent uploads saturates CPU.
2. **Memory Footprint of Canvas & Image Buffers:** Decompressing 4096px images into raw RGBA requires $4096 \times 4096 \times 4 \approx 67\text{ MB}$ uncompressed RAM per page. Processing 5 pages in parallel without bounded concurrency risks out-of-memory errors on memory-constrained servers.
3. **Timeout Asymmetry:** `MAX_OCR_EXECUTION_TIMEOUT_MS` is set to $15,000\text{ms}$ in `ocrEngine.ts`, while `DEFAULT_RASTERIZER_CONFIG.timeoutMs` is $25,000\text{ms}$. A single multi-page PDF can time out in the OCR stage before rasterization finishes.

---

### 4.5 Security and Data Integrity Risks

| Risk ID | Severity | Description | Current Code Location | Remediation Plan |
|---|---|---|---|---|
| **SEC-1** | **CRITICAL** | **Fake Confidence on Error:** When `executeTesseractOcr` encounters an unhandled exception or timeout, it catches and returns `meanConfidence: 85.0` with placeholder text `"[DOCUMENT_IMAGE_PARSED]: Certificate image scan received and secured."`. This violates transparency by reporting high confidence on failed OCR. | `src/lib/fdr/ocrEngine.ts:238-243` | Remove fake fallback. Return `status: "FAILED"`, `meanConfidence: 0.0`, `words: []`, and a structured `OcrEngineError` with failure classification (`TIMEOUT`, `CORRUPT_BUFFER`, `WORKER_CRASH`). |
| **SEC-2** | **HIGH** | **Fabricated UI Bounding Boxes:** `ForensicDocumentViewer.tsx` contains hardcoded mock bounding boxes (`box-bank`, `box-principal`, `box-seal`) that are injected into the viewer canvas if `boxes.length === 0`. | `src/components/fdr/ForensicDocumentViewer.tsx:202-260` | Purge all hardcoded fallback boxes. When no bounding boxes are returned by the OCR engine, render an honest informational notice: *"No textual bounding boxes detected for this document."* |
| **SEC-3** | **MEDIUM** | **PII Exposure in Error Logs:** OCR error handlers log full error strings which could contain unmasked candidate values or applicant names. | `src/lib/fdr/ocrEngine.ts:228` | Sanitize all error logs to strip financial account numbers, institution names, and applicant PII. |
| **SEC-4** | **HIGH** | **Quarantined Model Contamination Risk:** `fdr_eng_pilot25.traineddata` and `fdr_review_prioritizer.joblib` reside in the workspace repository. | `ml-prototype/` | Enforce programmatic assert in worker configuration ensuring `lang === 'eng'` and `langPath` strictly points to validated upstream data. |

---

### 4.6 Existing Callers and API Contracts

```
[Client / UI]
   │
   ├── POST /api/fdr/[fdrId]/documents (Upload & Ingestion)
   │     └── Calls: processDocumentOcr(documentId, buffer, mimeType)
   │     └── Feeds: ocrResult.words -> analyzeTextLayoutConsistency()
   │     └── Feeds: ocrResult.words -> detectSealAndSignatureRegions()
   │     └── Calls: persistDocumentExtraction(documentId, ocrResult, tx)
   │
   ├── GET /api/fdr/[fdrId]/documents/[documentId]/ocr
   │     └── Queries: prisma.documentExtraction OR inMemoryExtractionsVault
   │     └── Returns: DocumentOcrExtractionResultDto
   │
   ├── POST /api/fdr/[fdrId]/documents/[documentId]/ocr (Reprocess)
   │     └── Retrieves vault buffer -> processDocumentOcr() -> persistDocumentExtraction()
   │     └── Audits: fdrAuditLog (DOCUMENT_OCR_REPROCESSED)
   │
   └── UI Consumers:
         ├── ForensicDocumentViewer.tsx (renders bounding boxes from extractedData.words)
         ├── EvidenceDiscrepancyWorkbench.tsx (compares candidates vs registry vs bank)
         └── RegulatoryCommandCenter.tsx (displays OCR extraction pipeline step)
```

**Backward Compatibility Requirement:**  
Because `rawExtractionJson` and `provenanceJson` are JSON text columns in `prisma/schema.prisma`, we can embed the complete hierarchical layout contract (`pages`, `blocks`, `lines`, normalized coordinates) into these payloads without modifying the database schema or running migrations against PostgreSQL.

---

## 5. Comprehensive File-Level Implementation Plan (Stages B through K)

The proposed work is structured into sequential, independently verifiable stages. **No production code changes will occur until this plan is approved.**

```mermaid
flowchart TD
    StageA["Stage A: Audit & Plan (Current)"] --> StageB["Stage B: Unified Types & Schema Contract"]
    StageB --> StageC["Stage C: Word/Line/Block Extraction Engine"]
    StageC --> StageD["Stage D: Hybrid PDF & Image Pipeline"]
    StageD --> StageE["Stage E: Measured Preprocessing"]
    StageE --> StageF["Stage F: Worker Pool & Queue Governance"]
    StageF --> StageG["Stage G: 12-Field FDR Intelligence"]
    StageG --> StageH["Stage H: Validation & Discrepancy Reporting"]
    StageH --> StageI["Stage I: API & Reviewer UI Integration"]
    StageI --> StageJ["Stage J: Adversarial Testing & Containment"]
    StageJ --> StageK["Stage K: Final Acceptance & Closure"]
```

---

### Stage B — Unified Types and OCR Result Schema
- **Scope:** Define strongly typed, hierarchical document models and coordinate contracts. Ensure zero breaking changes for existing callers.
- **Files to Modify:**
  - `src/lib/fdr/types.ts`
  - `src/lib/fdr/__tests__/ocrTypes.test.ts` (New test file)
- **Implementation Deliverables:**
  - Define `OcrBoundingBox` with both pixel (`x0, y0, x1, y1`) and normalized $[0, 1]$ (`x0Norm, y0Norm, x1Norm, y1Norm`) fields.
  - Define `OcrWordDto`, `OcrLineDto`, `OcrBlockDto` (`heading | paragraph | table | key_value | header | footer | unknown`), `OcrPageDto`, and `OcrDocumentHierarchyDto`.
  - Update `ExtractedFieldCandidate` to support the 6 mandatory statuses: `FOUND | LOW_CONFIDENCE | NOT_FOUND | AMBIGUOUS | CONFLICT | INVALID_FORMAT`.
  - Add `evidenceWordIds: string[]`, `extractionMethod: string`, and `validationMessages: string[]` to candidate contracts.
  - Export unified types so `elaAndLayoutAnalyzer.ts` and `sealAndSignatureDetector.ts` eliminate duplicate `WordToken` and `WordAnchor` definitions.
- **Verification Gate:** Targeted unit tests verifying JSON serialization, coordinate normalization, and candidate status mappings.

---

### Stage C — Complete Word-Level OCR & Structural Extraction
- **Scope:** Enhance Tesseract extraction to capture complete block, line, and word hierarchies with reading order, character bounds, and genuine engine confidence.
- **Files to Modify:**
  - `src/lib/fdr/ocrEngine.ts`
  - `src/lib/fdr/__tests__/ocrEngine.test.ts`
- **Implementation Deliverables:**
  - Traverse full Tesseract WASM result hierarchy: `blocks -> paragraphs -> lines -> words`.
  - Calculate normalized $[0, 1]$ bounding boxes relative to page pixel dimensions.
  - Compute line-level and block-level average confidences.
  - Preserve reading order with deterministic sequential indexing.
  - Purge fake fallback `meanConfidence: 85.0` on error; return explicit error structures with zeroed confidence.
- **Verification Gate:** Unit tests with synthetic PDF/image fixtures verifying block, line, word counts, reading order, and coordinate bounds.

---

### Stage D — Hybrid Document Processing (Digital & Scanned PDFs, Images)
- **Scope:** Robust handling of multi-page born-digital, scanned, and mixed PDFs, as well as PNG and JPEG images.
- **Files to Modify:**
  - `src/lib/fdr/pdfRasterizer.ts`
  - `src/lib/fdr/ocrEngine.ts`
  - `src/lib/fdr/__tests__/pdfRasterizer.test.ts`
- **Implementation Deliverables:**
  - Support multi-page processing up to 5 pages (harmonizing `MAX_PDF_PAGES_OCR = 5` with rasterizer config).
  - Extract native PDF text runs, map viewport coordinates into normalized bounding boxes, and construct lines and blocks.
  - Seamlessly handle mixed documents (e.g., Page 1 digital, Page 2 scanned stamp).
  - Add timeout safety and propagate `AbortSignal` through rasterization steps.
- **Verification Gate:** Tests verifying 1-page, multi-page, scanned, native-text, and mixed-mode PDF processing.

---

### Stage E — Image Preprocessing (Measured & Safe)
- **Scope:** Non-destructive image optimization for scanned documents prior to Tesseract OCR.
- **Files to Create / Modify:**
  - `src/lib/fdr/imagePreprocessor.ts` (New module)
  - `src/lib/fdr/ocrEngine.ts`
  - `src/lib/fdr/__tests__/imagePreprocessor.test.ts` (New test file)
- **Implementation Deliverables:**
  - EXIF orientation detection and upright rotation for JPEG/PNG.
  - Non-destructive grayscale and contrast normalization for low-contrast scans.
  - Pure in-memory transformations; never modify or overwrite original uploaded documents.
  - Record applied preprocessing operations in extraction metadata (`provenanceJson`).
  - Fallback to raw buffer if preprocessing encounters any parsing anomaly.
- **Verification Gate:** Automated unit tests measuring OCR text recovery on low-contrast and rotated synthetic fixtures before and after preprocessing.

---

### Stage F — OCR Worker Reliability & Resource Governance
- **Scope:** Worker pooling, bounded queueing, memory controls, cancellation, and cleanup.
- **Files to Modify:**
  - `src/lib/fdr/ocrWorkerPool.ts` (New module)
  - `src/lib/fdr/ocrEngine.ts`
  - `src/lib/fdr/__tests__/ocrResourceGovernance.test.ts`
- **Implementation Deliverables:**
  - Bounded worker pool (e.g., max 2 concurrent workers in Node.js) with request queueing and max queue wait timeout.
  - Support `AbortSignal` cancellation to cleanly abort recognition if the HTTP request closes.
  - Graceful worker recycling after $N$ documents to prevent WebAssembly memory leaks.
  - Explicit `OcrEngineError` hierarchy: `WORKER_INIT_FAILED | TIMEOUT | MEMORY_LIMIT | CORRUPT_BUFFER | CANCELED`.
- **Verification Gate:** Concurrency stress tests verifying that simultaneous requests are queued safely without unhandled rejections or orphan processes.

---

### Stage G — FDR Field Intelligence & 12-Field Extraction
- **Scope:** Advanced contextual extraction for all 12 statutory FDR fields with multi-line matching, table layouts, and evidence mapping.
- **Files to Modify:**
  - `src/lib/fdr/ocrEngine.ts`
  - `src/lib/fdr/__tests__/ocrIntelligence.test.ts`
- **Implementation Deliverables:**
  - Contextual label-value proximity matching using line and word coordinates.
  - Multi-line support for long values (e.g., multi-line institution names or bank branches).
  - Robust Indian currency handling (`₹`, `Rs.`, `INR`, Lakhs, Crores) and date normalization (DD/MM/YYYY, DD-MMM-YYYY, YYYY-MM-DD).
  - Status classification:
    - `FOUND`: Confidently extracted, valid format, high confidence.
    - `LOW_CONFIDENCE`: Extracted with OCR confidence below threshold (e.g., $<0.60$).
    - `INVALID_FORMAT`: Regex matched field label, but value fails syntax (e.g., invalid IFSC).
    - `CONFLICT`: Competing incompatible values detected across lines/pages.
    - `NOT_FOUND`: Explicitly missing from document text (never defaulted).
  - Map `evidenceWordIds` and enclosing bounding boxes for every candidate.
- **Verification Gate:** Unit tests with comprehensive synthetic test cases covering all 12 fields and edge-case formatting.

---

### Stage H — Validation, Cross-Checking & Quality Reporting
- **Scope:** Independent field cross-checks, separating optical scan quality from forensic integrity and bank verification.
- **Files to Modify:**
  - `src/lib/fdr/ocrEngine.ts`
  - `src/lib/fdr/calculations.ts`
  - `src/lib/fdr/__tests__/ocrValidation.test.ts` (New test file)
- **Implementation Deliverables:**
  - Figures vs. Words validation with detailed denomination parsing.
  - Chronological issue date vs. maturity date verification.
  - IFSC syntax and bank name prefix concordance.
  - Decouple OCR confidence metric:
    $$\text{OCR Legibility Score} \neq \text{Authenticity} \neq \text{Bank Confirmation}$$
  - Add explicit diagnostic warnings: `POOR_SCAN_QUALITY`, `SPARSE_TEXT`, `DATE_CHRONOLOGY_MISMATCH`, `AMOUNT_DISCREPANCY`.
- **Verification Gate:** Tests verifying discrepancy generation for invalid dates, conflicting amounts, and mismatched IFSCs.

---

### Stage I — API and Reviewer UI Integration
- **Scope:** Connect enhanced OCR hierarchy and candidates to Next.js routes and the forensic reviewer workbench.
- **Files to Modify:**
  - `src/app/api/fdr/[fdrId]/documents/[documentId]/ocr/route.ts`
  - `src/components/fdr/ForensicDocumentViewer.tsx`
  - `src/components/fdr/EvidenceDiscrepancyWorkbench.tsx`
- **Implementation Deliverables:**
  - Update API route serialization to return full hierarchy (`pages`, `blocks`, `lines`, `words`) alongside candidate fields.
  - Purge hardcoded fallback bounding boxes in `ForensicDocumentViewer.tsx`.
  - Support clickable bounding box overlays: clicking a candidate field highlights its source words on the document viewer.
  - Present structured reading order and full document text tab for reviewer inspection.
  - Maintain complete keyboard accessibility, dark mode support, and ARIA attributes.
- **Verification Gate:** TypeScript compile check (`tsc --noEmit`), route unit tests, and component prop validation.

---

### Stage J — Adversarial Testing & Real-Data Containment
- **Scope:** Execute end-to-end test suite, verify model quarantine, and test failure edge cases.
- **Files to Create / Modify:**
  - `src/lib/fdr/__tests__/ocrAdversarial.test.ts` (New test file)
  - `src/lib/fdr/__tests__/realDataContainment.test.ts`
- **Implementation Deliverables:**
  - Adversarial tests: zero-byte buffers, 50MB files, corrupt PDF headers, 100-page simulated requests, extreme aspect ratios.
  - Model containment assertions: verify that `fdr_eng_pilot25.traineddata` cannot be resolved by the production worker options.
  - Verify that no synthetic fixtures leak into persistent database tables.
- **Verification Gate:** 100% pass rate across all permitted test suites; zero regression in existing 246 tests.

---

### Stage K — Final Acceptance Documentation & Evidence Closure
- **Scope:** Update compliance records, architecture documentation, and publish final engineering metrics.
- **Files to Create / Update:**
  - `docs/ml/ocr-engine-architecture.md`
  - `docs/ml/ocr-engine-data-contract.md`
  - `docs/ml/ocr-engine-validation.md`
  - `docs/compliance/ocr-engine-completion-report.md`
- **Implementation Deliverables:**
  - Complete architectural specification and data flow diagrams.
  - Comprehensive type contract specification.
  - Runtime performance measurements (worker init ms, per-page latency, peak memory).
  - Explicit statement of test fixture provenance and disclaimer of real-world accuracy.
- **Verification Gate:** Complete documentation review and final user sign-off.

---

## 6. Target Test Suites & Validation Strategy

The planned test footprint ensures that every capability is verified by deterministic automated tests:

| Suite Name | Test File | Target Scope |
|---|---|---|
| OCR Schema & Types | `src/lib/fdr/__tests__/ocrTypes.test.ts` | Hierarchy validation, $[0, 1]$ coordinate normalization, 6-value candidate statuses. |
| Core OCR Engine | `src/lib/fdr/__tests__/ocrEngine.test.ts` | Tesseract WASM extraction, reading order, lines and blocks, corrupt file recovery. |
| FDR Field Intelligence | `src/lib/fdr/__tests__/ocrIntelligence.test.ts` | 12-field contextual extraction, multi-line fields, regex boundaries, sparse document handling. |
| Resource Governance | `src/lib/fdr/__tests__/ocrResourceGovernance.test.ts` | 15 MB file cap, 36 MP image limit, worker concurrency, memory safety. |
| PDF Rasterizer & Hybrid | `src/lib/fdr/__tests__/pdfRasterizer.test.ts` | Rotation, multi-page bounds, native word tokens, mixed digital/scanned PDFs. |
| Image Preprocessor | `src/lib/fdr/__tests__/imagePreprocessor.test.ts` | EXIF rotation, contrast normalization, non-destructive safety invariants. |
| Field Validation | `src/lib/fdr/__tests__/ocrValidation.test.ts` | Figures vs words, date chronology, IFSC prefixes, discrepancy generation. |
| Adversarial & Containment | `src/lib/fdr/__tests__/ocrAdversarial.test.ts` | Malformed inputs, worker crash recovery, synthetic data quarantine enforcement. |

---

## 7. Stage A Findings Summary & Verdict

1. **Architecture Viability:** The existing Tesseract.js WASM + PDFParse architecture is sound, operates fully offline, and provides a strong foundation.
2. **Key Security Fixes Required:**
   - Remove fake `meanConfidence: 85.0` fallback on OCR failure (`ocrEngine.ts`).
   - Remove hardcoded mock bounding boxes in `ForensicDocumentViewer.tsx`.
   - Maintain strict quarantine of research models in `ml-prototype/`.
3. **Core Enhancements Required:**
   - Hierarchical `Document -> Page -> Block -> Line -> Word` result model.
   - Dual-coordinate system (raw pixels + normalized $[0, 1]$ coordinates).
   - 6-value candidate status model (`FOUND`, `LOW_CONFIDENCE`, `NOT_FOUND`, `AMBIGUOUS`, `CONFLICT`, `INVALID_FORMAT`).
   - Bounded worker pool with request queueing and cancellation.
   - Non-destructive image preprocessing for scanned receipts.
4. **Zero Production Changes in Stage A:** No application code has been modified during this audit. All 58 tracked modified files and untracked artifacts remain completely intact.

**Recommendation:** Proceed to **Stage B — Unified Types and OCR Result Schema** upon explicit user review and approval.
