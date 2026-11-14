# FDR Guardian AI — OCR Machine Learning Phase 1
## Existing OCR Engine Audit & Custom Model Architecture Specification

- **Project:** FDR Guardian AI
- **SIH Problem Statement:** SIH26265 — Streamline of Security Deposit / FDR Portal
- **Development Branch:** `feature/fdr-ocr-ml`
- **Document Version:** 1.0.0
- **Status:** COMPLETED (Phase 1 Baseline Audit & Architectural Design)
- **Author:** Senior Machine Learning Engineer & OCR Systems Architect

---

## 1. Executive Summary & Purpose

FDR Guardian AI is a specialized regulatory verification platform designed to ingest, authenticate, reconcile, and audit Fixed Deposit Receipts (FDRs) pledged as security deposits by educational institutions and government contractors. A foundational pillar of this platform is its **Optical Character Recognition (OCR) and candidate field extraction pipeline**, which translates high-resolution scans, multi-page PDFs, and scanned camera images into structured banking parameters (FDR instrument reference, issuing bank, IFSC code, principal deposit amount, issue date, and maturity date).

Under **Phase 1 of the dedicated OCR Machine Learning track**, this document establishes a comprehensive forensic audit of the existing production OCR implementation, evaluates domain-specialized machine learning alternatives (Tesseract LSTM `tesstrain` fine-tuning vs. PaddleOCR PP-OCRv6 recognition fine-tuning), conducts a rigorous development environment audit, and defines the complete dataset schema, evaluation framework, and seven-phase development roadmap.

> **CRITICAL PHASE 1 BOUNDARY NOTE:**  
> This specification encompasses audit, analysis, and architecture design **only**. In accordance with Phase 1 constraints, no production engine files are altered, no existing API routes or database schemas are modified, and no production model weights are retrained.

---

## 2. Comprehensive Audit of Current OCR Implementation

### 2.1 Trace of Complete Execution Path

The complete document lifecycle from user upload to UI canvas rendering was traced across the codebase:

```mermaid
flowchart TD
    A["Uploaded Document (Multipart Form)"] --> B["API Route: POST /api/fdr/[fdrId]/documents"]
    B --> C["Auth & Authorization (resolveAuthContext / verifyFdrAccess)"]
    C --> D["File Validation (validateDocumentFile: Magic Bytes, Size, MIME)"]
    D --> E["Private Storage Vault (saveDocument: storage/documents/<key>.bin)"]
    
    E --> F["Parallel Stage 1 Extraction"]
    F --> G["analyzeDocumentMetadata()"]
    F --> H["extractAndValidateBarcodes()"]
    F --> I["processDocumentOcr()"]
    F --> J["performErrorLevelAnalysis()"]
    
    I --> K{"MIME Type == 'application/pdf'?"}
    K -- Yes --> L["extractPdfTextAndOcr() (pdfRasterizer.ts)"]
    K -- No --> M["executeTesseractOcr() (ocrEngine.ts)"]
    
    L --> N["PDFParse Canvas Rasterization (scale: 1.5, max 3 pages)"]
    N --> O{"Page isDigital Heuristic?"}
    O -- Digital Vector --> P["Native PDF text stream + segmentTextItemIntoWords() (conf: 98.0)"]
    O -- Scanned/Raster --> Q["executeTesseractOcr() on rendered imageBuffer"]
    
    M --> R["normalizeImageBufferForOcr() (Downscale >1800px to 1600px)"]
    Q --> R
    R --> S["Tesseract.js WASM Engine (eng.traineddata, offline)"]
    S --> T["Word Tokens Extraction [x0, y0, x1, y1, conf]"]
    
    P --> U["Combined Text & Word Tokens"]
    T --> U
    U --> V["extractCandidateFieldsFromText() (Regex & Dictionary Parsing)"]
    V --> W["findFieldBoundingBox() (Multi-token BBox Union)"]
    
    W --> X["Parallel Stage 2 Extraction"]
    X --> Y["analyzeTextLayoutConsistency(rawWords)"]
    X --> Z["detectSealAndSignatureRegions(rawWords)"]
    
    Y --> AA["synthesizeDocumentFindings() (riskEngine.ts)"]
    Z --> AA
    AA --> AB["persistDocumentExtraction() (Prisma DB + In-Memory Vault)"]
    AB --> AC["EvidenceDiscrepancyWorkbench & ForensicDocumentViewer UI"]
```

#### Detailed Execution Steps:
1. **Document Ingestion (`POST /api/fdr/[fdrId]/documents`):**
   - Ingested via multipart `FormData` with fields `file` (Blob) and optional `documentType` (`FDR_CERTIFICATE_SCAN`, `BANK_CONFIRMATION_LETTER`, etc.).
   - Authenticated via session context (`resolveAuthContext`) and validated against institutional boundaries (`verifyFdrAccess`).
2. **File Validation (`validateDocumentFile` in `src/lib/fdr/validation.ts`):**
   - Validates file size ($\le 15\,\text{MB}$).
   - Validates magic header bytes: PDF (`%PDF-`), JPEG (`\xFF\xD8\xFF`), PNG (`\x89PNG\r\n\x1a\n`).
   - Rejects mismatched extensions, spoofed MIME headers, and corrupt headers with strict HTTP 400/413/415 status codes.
3. **Private Vault Persistence (`saveDocument` in `src/lib/storage/fdrStorage.ts`):**
   - Generates cryptographically secure storage key (`gen_<uuid>_<nanoid>.bin`).
   - Persists binary data outside public web root to `storage/documents/`.
   - Computes SHA-256 integrity checksum.
4. **Parallel Forensic Pipeline (`src/app/api/fdr/[fdrId]/documents/route.ts`):**
   - **Phase 1 (Concurrent Execution via `Promise.all`):**
     - Metadata analysis (`analyzeDocumentMetadata`).
     - Barcode & QR extraction (`extractAndValidateBarcodes`).
     - Real OCR processing (`processDocumentOcr`).
     - Error Level Analysis (`performErrorLevelAnalysis`).
   - **Phase 2 (Dependent on OCR Words):**
     - Layout anomaly consistency (`analyzeTextLayoutConsistency`).
     - Seal and signature anchor detection (`detectSealAndSignatureRegions`).
5. **OCR Pipeline Routing (`processDocumentOcr` in `src/lib/fdr/ocrEngine.ts`):**
   - Direct images (`image/jpeg`, `image/png`) invoke `executeTesseractOcr(buffer)`.
   - PDFs invoke `extractPdfTextAndOcr(buffer, { maxPages: 3, scale: 1.5 })`.
6. **PDF Ingestion & Hybrid Rasterization (`pdfRasterizer.ts`):**
   - Invokes `PDFParse` with Node.js canvas backend.
   - Restricts execution by `MAX_PDF_PAGES_OCR = 3` and memory safety limit `maxTotalPixels = 16,000,000`.
   - Standard scale $1.5\times$ maps standard A4 ($595 \times 842\,\text{pt}$) to $893 \times 1263\,\text{px}$.
   - Evaluates digital vs. scanned heuristic per page:
     $$\text{isDigital} = (\text{cleanLength} \ge 25) \land (\text{nativeWords} \ge 4) \land \left(\frac{\text{alphaNumCount}}{\text{cleanLength}} \ge 0.55\right)$$
   - If digital: extracts user-space coordinates from `pageProxy.getTextContent()`, converts them to viewport pixels via `convertToViewportRectangle()`, and runs `segmentTextItemIntoWords()`. Assigns baseline confidence of $98.0\%$.
   - If scanned: renders raster page buffer, invokes `executeTesseractOcr()`, and captures optical word tokens and engine confidence.
   - If digital text is sparse ($<8$ words), runs raster OCR in parallel to capture stamped or handwritten overlay annotations.
7. **Image Preprocessing & Tesseract Worker Management:**
   - Normalization: `normalizeImageBufferForOcr` checks dimensions; if width or height $> 1800\,\text{px}$, downscales proportionally to $1600\,\text{px}$ using custom RGBA bilinear downsampling and re-encodes to JPEG at quality 90.
   - Worker Lifecycle: Manages a pre-warmed singleton worker (`sharedWorkerInstance`) created via `createWorker("eng", 1, options)`. If the shared worker is currently occupied, creates an isolated transient worker.
   - Safety Timeout: Enforces a 15-second hard timeout (`MAX_OCR_EXECUTION_TIMEOUT_MS = 15000`) via `Promise.race()`.
   - Resilience: On worker crash or timeout, terminates the worker, clears the singleton promise, and falls back gracefully to a non-blocking diagnostic string without crashing the upload.
8. **FDR Field Extraction & Bounding Box Generation:**
   - `extractCandidateFieldsFromText()` scans lines against contextual regexes for 7 primary fields:
     - `fdrNumber`: Contextual header regex + alphanumeric pattern ($5$–$35$ chars) + stopword exclusion.
     - `bankName`: Dictionary regex matching 11 major scheduled commercial Indian banks.
     - `amount`: Currency symbol/keyword match + Indian numbering system decimal parser (`parseNumericAmount`).
     - `issueDate` & `maturityDate`: Multi-format date regex (DD/MM/YYYY, DD-MMM-YYYY, YYYY-MM-DD) normalized to ISO `YYYY-MM-DD`.
     - `ifsc`: Strict RBI format regex `^[A-Z]{4}0[A-Z0-9]{6}$`.
     - `institutionName`: Contextual institution affiliation regex.
   - Geometric Mapping (`findFieldBoundingBox`):
     - Maps extracted string tokens to the underlying `words` array.
     - Single tokens: Exact or substring token match.
     - Multi-word phrases: Sliding-window token sequence search with $\ge 70\%$ match score threshold, computing the enclosing rectangle union:
       $$[x_0, y_0, x_1, y_1] = \left[\min_i x_{0,i},\, \min_i y_{0,i},\, \max_i x_{1,i},\, \max_i y_{1,i}\right]$$
     - Strict no-hallucination constraint: Leaves `boundingBox` strictly `undefined` if no confident token match exists.
9. **Persistence & Downstream Propagation:**
   - Upserts into Prisma model `DocumentExtraction` (and in-memory cache `inMemoryExtractionsVault`).
   - Feeds extracted fields into `riskEngine.ts`: triggers `OCR_AMOUNT_MISMATCH` (warning), `OCR_FDR_NUMBER_MISMATCH` (warning), and `OCR_LOW_CONFIDENCE` (info if $<0.65$).
   - Synchronizes with `ForensicDocumentViewer.tsx` canvas overlay and `EvidenceDiscrepancyWorkbench.tsx` 3-way reconciliation ledger.

---

### 2.2 Current Production OCR Engine Specification Table

| Attribute | Verified Actual Implementation | Source File Location |
| :--- | :--- | :--- |
| **Engine Identity** | `Tesseract.js (WASM Core)` | `src/lib/fdr/ocrEngine.ts:41` |
| **Engine Version** | `7.0.0` (`tesseract.js@^7.0.0`) | `package.json:28`, `ocrEngine.ts:42` |
| **Language Model** | `eng.traineddata` (English LSTM, fast float model, 5,199,098 bytes) | Root directory: `./eng.traineddata` |
| **Model Location** | Local workspace root (100% offline, `langPath: process.cwd()`) | `src/lib/fdr/ocrEngine.ts:73` |
| **Worker Initialization** | Shared singleton with `isWorkerBusy` mutex; fallback to transient worker | `src/lib/fdr/ocrEngine.ts:92-110` |
| **Pre-warming** | `warmupOcrWorker()` non-blocking background initialization | `src/lib/fdr/ocrEngine.ts:115` |
| **Execution Timeout** | `15,000 ms` enforced via `Promise.race()` | `src/lib/fdr/ocrEngine.ts:45, 184` |
| **Image Normalization** | Downscales $>1800\,\text{px}$ buffers to $1600\,\text{px}$ max dimension; JPEG q90 | `src/lib/fdr/ocrEngine.ts:139-159` |
| **Coordinate System** | `PAGE_PIXEL_COORDINATES` (viewport pixels, default scale $1.5\times$) | `src/lib/fdr/pdfRasterizer.ts:17` |
| **Confidence Scoring** | Real engine confidence: word-level (0–100), normalized to 0.00–1.00 float | `src/lib/fdr/ocrEngine.ts:1019` |
| **Field Extraction** | Deterministic regexes, stopword filtering, 11-bank dictionary, date normalizer | `src/lib/fdr/ocrEngine.ts:635-970` |
| **Auditing & Corrections**| `recordFieldCorrection()` records original vs. corrected value + justification | `src/lib/fdr/ocrEngine.ts:1145` |
| **Database Persistence** | Upserts `DocumentExtraction` table (`rawExtractionJson`, `provenanceJson`) | `src/lib/fdr/ocrEngine.ts:1062` |
| **Unit Test Coverage** | 13 passing unit tests in `src/lib/fdr/__tests__/ocrEngine.test.ts` | `ocrEngine.test.ts` |

---

### 2.3 Identified Technical Limitations of the Current Implementation

While the current architecture is robust, fault-tolerant, and well-tested, deep forensic inspection reveals key accuracy and capability ceilings:

1. **Generic Character Set & Domain Lexicon Blindness:**
   - The active model `eng.traineddata` is the generic Tesseract English model trained on literature and general typography.
   - It possesses no specialized domain vocabulary for Indian banking terms (e.g., *Special Term Deposit*, *Cumulative Interest*, *Lien Marked*, *Auto Renewal*, *STDR*).
   - Character confusion is prevalent on scanned dot-matrix or thermal bank printouts:
     - Number `0` confused with uppercase letter `O` or `D`.
     - Number `1` confused with lowercase `l` or uppercase `I`.
     - Number `8` confused with uppercase `B` (critical failure mode for deposit amounts).
     - Currency symbol `₹` (Indian Rupee symbol, Unicode `U+20B9`) is frequently misrecognized as `?`, `F`, `t`, or dropped entirely.
2. **Fixed Dictionary Bank Matching:**
   - `KNOWN_BANKS` in `ocrEngine.ts:721-733` hardcodes only 11 major scheduled commercial banks.
   - Regional rural banks (RRBs), cooperative banks, and foreign banks (e.g., *Bank of Maharashtra*, *Punjab & Sind Bank*, *Federal Bank*, *Karnataka Bank*, *Standard Chartered*) fail dictionary matching even when clearly visible in the text.
3. **Line-Level Bounding Box Inconsistencies:**
   - `tesseract.js` provides word-level bounding boxes, but bounding box union for multi-line bank names or split account numbers can produce skewed bounding envelopes when text lines have slight angular skew.
4. **Resolution Downscaling Artifacts:**
   - `normalizeImageBufferForOcr()` aggressively downscales oversized scans to 1600px. While this protects Node.js memory, low-contrast, 150-DPI scans lose stroke definition on small 7pt account table footnotes.
5. **Lack of Orientation / Skew Correction:**
   - The rasterizer handles page-level 90-degree rotations (`0, 90, 180, 270`), but does not perform sub-degree deskewing or perspective rectification for mobile photos taken at an angle.

---

## 3. Training Approach Investigation & Candidate Comparison

We evaluate two distinct paths for developing a domain-specialized FDR OCR recognition capability:

### 3.1 Approach A: Tesseract LSTM Fine-Tuning (`tesseract-ocr/tesstrain`)

#### Architecture & Workflow:
Tesseract 4/5/7 uses a line-oriented Hybrid Neural Network combining 1D convolutional feature extraction layers with stacked bidirectional LSTM layers and a Connectionist Temporal Classification (CTC) loss function.

```mermaid
flowchart LR
    A["Line-Level Image Crops + .gt.txt"] --> B["tesstrain / make training"]
    B --> C["Extract .lstmf Feature Files"]
    C --> D["Extract Base eng.lstm from eng.traineddata"]
    D --> E["lstmtraining --continue_from eng.lstm --trained_text ..."]
    E --> F["combine_tessdata --output fdr_eng.traineddata"]
    F --> G["Drop-in Replacement into Node.js / Tesseract.js"]
```

- **Training Process:**
  1. Prepare line-level PNG crops with exact matching UTF-8 `.gt.txt` transcription files.
  2. Extract character unicharset and existing LSTM weights from `eng.traineddata` using `combine_tessdata -e`.
  3. Run `lstmtraining` in fine-tuning mode (`--continue_from eng.lstm`), preserving the base vocabulary while adjusting weight tensors for banking-specific typography, alphanumeric serial codes, IFSC structures, and Indian currency notations.
  4. Package converged weights into `fdr_eng.traineddata`.
- **Integration with Existing Pipeline:**
  - **100% Drop-in Compatibility**: Replaces `./eng.traineddata` with `./fdr_eng.traineddata`.
  - Zero modifications required to Next.js API routes, TypeScript service logic, WebAssembly loader, or bounding-box geometry pipelines.
  - Zero Python dependencies required in production.
- **Hardware & Training Requirements:**
  - Fast convergence on small datasets (500–2,000 lines).
  - Feasible on CPU (12-core Intel i7/Xeon finishes in 1–3 hours).

---

### 3.2 Approach B: PaddleOCR Pretrained Inference & Domain Fine-Tuning (PP-OCRv6)

#### Architecture & Workflow:
PP-OCR is a modular two-stage deep learning framework:
1. **Text Detection:** DBNet++ (Real-time Differentiable Binarization with adaptive thresholds).
2. **Text Recognition:** SVTR-LCNet / SVTR-HGNet (Vision Transformer / RepVGG backbone with CTC decoding).

```mermaid
flowchart LR
    A["FDR Document Image"] --> B["PP-OCR Detection (DBNet++)"]
    B --> C["Rotated Text Bounding Polygons"]
    C --> D["Perspective Transform & Rectification"]
    D --> E["PP-OCR Recognition (SVTR-LCNet)"]
    E --> F["Text Lines + Confidences"]
    F --> G["External Python FastAPI Bridge"]
    G --> H["Next.js Application Layer"]
```

- **Training Process:**
  - Uses PaddlePaddle deep learning framework.
  - Fine-tunes recognition head (`ch_PP-OCRv4_rec` or `PP-OCRv6_rec`) on cropped text lines with CTC loss, AdamW optimizer, cosine learning rate decay, and heavy photometric augmentations.
- **Integration with Existing Pipeline:**
  - **High Architectural Disruption:**
    - Cannot execute natively within the existing Node.js WASM runtime without heavy native C++ binaries or bulky ONNX WASM runtimes.
    - Requires deploying an external Python microservice (FastAPI + Uvicorn) or a separate containerized inference service.
    - Requires rewriting geometry pipelines: PP-OCR outputs 4-point polygon coordinates (`[[x1,y1], [x2,y2], [x3,y3], [x4,y4]]`) at the line level, requiring custom algorithms to decompose them into word-level axis-aligned bounding boxes expected by `ForensicDocumentViewer.tsx`.

---

### 3.3 Direct Architectural & Operational Comparison

| Evaluation Dimension | Approach A: Tesseract LSTM Fine-Tuning | Approach B: PaddleOCR PP-OCRv6 Fine-Tuning | Technical Assessment |
| :--- | :--- | :--- | :--- |
| **Pipeline Compatibility** | **Seamless (100% Drop-in)**. Yields `.traineddata` consumed directly by `tesseract.js`. | **Disruptive**. Requires Python microservice or native ONNX wrapper. | **Tesseract Wins** |
| **Custom Model Loading** | Supported natively via `createWorker("fdr_eng", 1, options)`. | Requires custom Python REST endpoint or ONNX Runtime loader. | **Tesseract Wins** |
| **Production Dependencies**| **Zero new dependencies**. Stays pure TypeScript/WASM. | Requires Python 3.10+, PaddlePaddle, PaddleOCR, FastAPI, Uvicorn. | **Tesseract Wins** |
| **Dev Environment (Win/WSL2)**| Training requires WSL2/Ubuntu container (`tesstrain` Makefile). | Training runs on native Windows or WSL2 via `pip install paddlepaddle`. | **PaddleOCR Wins** |
| **Training Hardware** | Efficient on 12-core CPU; GPU optional. Fast convergence. | Highly benefits from CUDA GPU. CPU training is slow and memory-heavy. | **Tesseract Wins** |
| **Inference Latency** | **$600 - 1,200\,\text{ms}$** per A4 page in local WASM thread. | **$1,500 - 3,500\,\text{ms}$** on CPU without TensorRT; $200\,\text{ms}$ on GPU. | **Tesseract Wins** (on CPU) |
| **Memory Footprint** | Low ($\approx 15 - 35\,\text{MB}$ heap per worker). | High ($\approx 350 - 800\,\text{MB}$ resident Python memory). | **Tesseract Wins** |
| **Bounding Box Consistency**| Direct word-level $[x_0, y_0, x_1, y_1]$ in `PAGE_PIXEL_COORDINATES`. | 4-point line polygons; requires word segmentation heuristic. | **Tesseract Wins** |
| **Recognition on Degraded Scans**| Moderate. Vulnerable to heavy background noise or tilt. | **Superior**. Vision Transformer backbone excels on noise and blur. | **PaddleOCR Wins** |
| **Long-Term Maintenance** | Single codebase, zero sidecars, fully offline. | Dual-stack maintenance (Next.js + Python ML service). | **Tesseract Wins** |

---

### 3.4 Technically Justified Recommendation

**Primary Recommendation: Domain-Specialized Tesseract LSTM Fine-Tuning (`fdr_eng.traineddata`).**

#### Rationale:
1. **Architectural Integrity & Zero Disruption:** FDR Guardian AI is designed as a standalone, regulatory-compliant application with an embedded offline-first architecture. Introducing a persistent Python sidecar would double the infrastructure attack surface, complicate container orchestration, and violate the zero-downtime, offline operational model.
2. **Deterministic Geometry Synchronization:** Downstream analyzers (`analyzeTextLayoutConsistency`, `detectSealAndSignatureRegions`) and the interactive canvas in `ForensicDocumentViewer.tsx` are tightly coupled to Tesseract's word-level token structure. Tesseract LSTM fine-tuning preserves this exact data contract without requiring a line-to-word polygon decomposition layer.
3. **Resource Fit:** In our environment audit, the available host system has **no active NVIDIA GPU** and **only 2.3 GB of available physical RAM**. Running a heavy Python deep learning framework (PaddlePaddle) alongside Next.js 15 dev servers would create severe memory pressure and CPU bottlenecks. Tesseract fine-tuning on CPU via WSL2/container and WASM deployment is the only approach fully compatible with the existing host envelope.
4. **Targeted Precision:** The primary failure modes of the current system are not scene-text detection issues, but **specific character confusions** on structured alphanumeric codes (`FDR-2026-SBI-88210`), IFSC codes (`SBIN0004132`), and numeric amounts (`Rs. 25,00,000.00`). LSTM fine-tuning on a curated vocabulary directly addresses these error modes with minimal data requirements.

---

## 4. Development Environment Audit

A full forensic probe of the host operating system, hardware resources, runtimes, and libraries was conducted:

### 4.1 Verified Environment Telemetry

```
[SYSTEM TELEMETRY SUMMARY]
--------------------------------------------------------------------------------
Operating System           : Windows 10/11 Professional (Build 10.0.26300, 64-bit AMD64)
Processor / Microarchitecture: Intel64 Family 6 Model 186 Stepping 3, GenuineIntel
Logical CPU Cores          : 12 Cores (6 Physical P/E Cores with Hyper-Threading)
System Physical RAM        : Total: 15.69 GB | Available: 2.31 GB | System Memory Load: 85%
Workspace Disk Space       : Drive C: Total: 293.07 GB | Used: 223.23 GB | Free: 69.83 GB
NVIDIA GPU / CUDA Driver   : nvidia-smi: NOT DETECTED (No discrete NVIDIA GPU / CPU-only execution)
PyTorch Configuration      : Version 2.2.0+cpu | CUDA Available: False | Device Count: 0
Active Git Branch          : feature/fdr-ocr-ml (Clean working tree on core libs)
Node.js Runtime            : v24.13.0 (64-bit Windows)
Git CLI Version            : 2.53.0.windows.2
Python Global Interpreter  : Python 3.11.9 (tags/v3.11.9:de54cf5, Apr 2 2024, 10:12:12) [MSC v.1938 64 bit]
Virtual Environment        : ./venv (Isolated, bare: pip 24.0, setuptools 65.5.0)
WSL2 Subsystem Access      : wsl.exe returned Wsl/E_ACCESSDENIED in sandbox mode (requires host elevation)
Native Tesseract CLI       : NOT INSTALLED on Windows PATH (Tesseract.js WASM engine utilized)
--------------------------------------------------------------------------------
```

### 4.2 Installed Dependencies & Prerequisites Analysis

- **JavaScript / TypeScript Runtime Stack:**
  - Next.js: `15.5.28`
  - React / React-DOM: `19.1.0`
  - Tesseract.js: `^7.0.0`
  - PDF Utilities: `pdf-lib@^1.17.1`, `pdf-parse@^2.4.5`
  - Image Buffers: `pngjs@^7.0.0`, `jpeg-js@^0.4.4`
  - Barcode Utilities: `@zxing/library@^0.23.0`, `jsqr@^1.4.0`
  - Database ORM: `@prisma/client@^6.19.3`
- **Global Python Stack:**
  - Core ML / Math: `torch` (2.2.0+cpu), `torchvision`, `transformers`, `sentence_transformers`, `scikit-learn`, `scipy`, `pandas`, `numpy`, `joblib`
  - Imaging & PDF: `Pillow (PIL)`, `opencv-python (cv2)`, `pymupdf (fitz)`, `pypdf`, `reportlab`
  - API / Backend: `fastapi`, `uvicorn`, `pydantic`
- **Missing Prerequisites for Model Training:**
  - `tesseract` native training utilities (`lstmtraining`, `combine_tessdata`, `unicharset_extractor`).
  - `tesstrain` Makefile workflow dependencies (Pango, Cairo, Leptonica, Automake, Libtool).
  - Isolated training virtualenv containing dataset generation and evaluation tooling.

---

## 5. Dataset Design for FDR Text Recognition

### 5.1 Dataset Schema Specification

The dataset is structured at the **line-level and multi-word token level**, optimizing model convergence on the specific typographical features of Indian FDR instruments.

Each sample consists of a paired cropped image file and a corresponding metadata record in a centralized master manifest (`fdr_ocr_manifest.json` and `fdr_ocr_manifest.csv`).

```json
{
  "$schema": "https://json-schema.org/draft/2020-12/schema",
  "title": "FdrOcrTrainingSample",
  "type": "object",
  "required": [
    "sample_id",
    "image_path",
    "ground_truth_text",
    "document_id",
    "page_number",
    "crop_coordinates",
    "image_dimensions",
    "field_category",
    "provenance_category",
    "image_quality_category",
    "script",
    "validation_status"
  ],
  "properties": {
    "sample_id": {
      "type": "string",
      "format": "uuid",
      "description": "Unique identifier for the line/word crop sample"
    },
    "image_path": {
      "type": "string",
      "description": "Relative POSIX path to normalized PNG crop: data/crops/<split>/<sample_id>.png"
    },
    "ground_truth_text": {
      "type": "string",
      "description": "Exact character-for-character ground truth transcription"
    },
    "document_id": {
      "type": "string",
      "description": "Identifier of the parent document (used for leakage-free group splitting)"
    },
    "page_number": {
      "type": "integer",
      "minimum": 1,
      "description": "1-based source page number"
    },
    "crop_coordinates": {
      "type": "object",
      "required": ["x0", "y0", "x1", "y1"],
      "properties": {
        "x0": { "type": "integer" },
        "y0": { "type": "integer" },
        "x1": { "type": "integer" },
        "y1": { "type": "integer" }
      },
      "description": "Source pixel coordinates in parent page image"
    },
    "image_dimensions": {
      "type": "object",
      "required": ["width", "height", "channels"],
      "properties": {
        "width": { "type": "integer" },
        "height": { "type": "integer" },
        "channels": { "type": "integer", "enum": [1, 3] }
      }
    },
    "field_category": {
      "type": "string",
      "enum": [
        "FDR_NUMBER",
        "BANK_NAME",
        "DEPOSIT_AMOUNT",
        "ISSUE_DATE",
        "MATURITY_DATE",
        "IFSC_CODE",
        "INSTITUTION_NAME",
        "HEADER_LABEL",
        "GENERAL_TABLE_ROW",
        "TENURE_PERIOD",
        "INTEREST_RATE"
      ]
    },
    "provenance_category": {
      "type": "string",
      "enum": [
        "GENUINE_AUTHORIZED",
        "REDACTED_RESEARCH",
        "SYNTHETIC_GENERATED"
      ]
    },
    "image_quality_category": {
      "type": "string",
      "enum": [
        "PRISTINE_DIGITAL",
        "CLEAN_SCAN_300DPI",
        "MODERATE_NOISE_200DPI",
        "HEAVY_NOISE_BLUR",
        "STAMP_OCCLUDED",
        "DOT_MATRIX_THERMAL"
      ]
    },
    "script": {
      "type": "string",
      "enum": ["LATIN_ENGLISH", "DEVANAGARI_HINDI", "BILINGUAL"]
    },
    "validation_status": {
      "type": "string",
      "enum": ["DRAFT", "VERIFIED_SINGLE", "VERIFIED_DUAL_CONSENSUS", "GOLD_BENCHMARK"]
    }
  }
}
```

---

### 5.2 Strict Document-Level Train/Validation/Test Split Strategy

To eliminate **data leakage**, train/val/test partitioning is enforced at the **Document Entity Level**, never at the individual line-crop level.

```
+---------------------------------------------------------------------------+
|                          RAW DOCUMENT REPOSITORY                          |
|         (Unique Documents: D_001, D_002, D_003, ..., D_N)                 |
+---------------------------------------------------------------------------+
                                     |
              GroupKFold / Stratified Document-Level Split
                                     |
         +---------------------------+---------------------------+
         |                           |                           |
         v                           v                           v
+------------------+        +------------------+        +------------------+
|    TRAIN SET     |        |  VALIDATION SET  |        |     TEST SET     |
|   (70% Docs)     |        |   (15% Docs)     |        |   (15% Docs)     |
|                  |        |                  |        |                  |
| - Crops: D_001   |        | - Crops: D_045   |        | - Crops: D_090   |
| - Crops: D_002   |        | - Crops: D_046   |        | - Crops: D_091   |
| - Zero Test Docs |        | - Zero Train Docs|        | - Zero Train Docs|
+------------------+        +------------------+        +------------------+
```

1. **Document Stratification:** Documents are grouped by issuing bank and image quality category before partitioning.
2. **Leakage Prevention Guarantee:** All line crops derived from document $D_i$ are assigned exclusively to one split partition. If a bank layout or template exists in the training set, a distinct set of physical documents is reserved for the validation and test sets.
3. **Partition Ratios:**
   - **Training Set:** $70\%$ of unique document IDs.
   - **Validation Set:** $15\%$ of unique document IDs (used for checkpoint selection and early stopping).
   - **Test Set (Held-out Benchmark):** $15\%$ of unique document IDs (evaluated strictly after final convergence).

---

### 5.3 Provenance Segregation & Statutory Privacy Safeguards

To comply with the **Digital Personal Data Protection (DPDP) Act 2023** and Reserve Bank of India cybersecurity frameworks:

1. **`GENUINE_AUTHORIZED`:** Sourced strictly from authorized institutional repository submissions where consent and statutory necessity are documented. All personal student/guarantor identifiers (Aadhaar, personal PAN, mobile numbers) are cryptographically scrubbed or replaced prior to crop ingestion.
2. **`REDACTED_RESEARCH`:** Scanned archival specimens with irreversible black-box pixel masking applied to all customer names and account numbers.
3. **`SYNTHETIC_GENERATED`:** Programmatically generated high-fidelity deposit receipts created via headless canvas and reportlab rendering using authentic Indian banking layout templates, randomized synthetic FDR numbers, IFSC codes from the public RBI master list, and randomized deposit amounts.
4. **Public Exposure Prohibition:** Master datasets, raw image crops, and training manifests are maintained strictly in internal private storage (`ml-prototype/ocr/data/`) and listed in `.gitignore`. No real institutional deposit documents shall ever be committed to public version control or third-party cloud buckets.

---

### 5.4 Pilot Dataset & Systematic Expansion Plan

| Dataset Milestone | Target Sample Count | Document Breakdown | Primary Focus & Composition | Target Split Ratio |
| :--- | :--- | :--- | :--- | :--- |
| **Phase 2 Pilot** | **500 line crops** | 35 unique documents | • 350 Synthetic banking lines (SBI, PNB, HDFC, Canara)<br>• 150 Redacted real certificate lines<br>• Focus: Amount formats, FDR numbers, IFSC | 350 Train / 75 Val / 75 Test |
| **Phase 3 Expansion**| **1,500 line crops**| 80 unique documents | • Adds Regional Rural Banks (RRBs) & Cooperative banks<br>• Introduces 200 DPI scan noise & slight skew ($1^\circ - 3^\circ$)<br>• High-frequency currency symbol variations | 1,050 Train / 225 Val / 225 Test |
| **Phase 4 Hardening**| **3,500 line crops**| 160 unique documents | • Adds branch seal stamp occlusions & ink bleed<br>• Low-contrast dot-matrix printouts<br>• Dual-language Hindi/English headers | 2,450 Train / 525 Val / 525 Test |

---

## 6. Comprehensive Evaluation Architecture

Model evaluation is structured into optical recognition fidelity metrics, domain field exact-match metrics, geometric alignment metrics, and system runtime benchmarks.

### 6.1 Mathematical Formulation of Metrics

#### 1. Character Error Rate (CER)
Measures the minimum character-level edit distance between ground truth $T$ of length $N$ and recognized text $P$:
$$\text{CER} = \frac{S_c + D_c + I_c}{N} \times 100\%$$
where $S_c$ is character substitutions, $D_c$ is deletions, and $I_c$ is insertions computed via Levenshtein dynamic programming.

#### 2. Word Error Rate (WER)
Measures word-level transcription accuracy over $N_w$ total words:
$$\text{WER} = \frac{S_w + D_w + I_w}{N_w} \times 100\%$$

#### 3. Field Exact-Match Accuracy ($\text{Acc}_{\text{field}}$)
For each critical banking parameter $k \in \{\text{FDR Number}, \text{Deposit Amount}, \text{IFSC Code}, \text{Issue Date}, \text{Maturity Date}\}$ across $M$ evaluation test documents:
$$\text{Acc}_{\text{field}} = \frac{1}{M} \sum_{i=1}^M \mathbb{I}\left(\text{Normalize}(\hat{y}_{i,k}) = \text{Normalize}(y_{i,k}^*\right)) \times 100\%$$
- **FDR Number Normalization:** Strip all non-alphanumeric characters and convert to uppercase (`FDR-2026/SBI-88210` $\to$ `FDR2026SBI88210`).
- **Amount Normalization:** Parse to floating-point number, tolerance $\le 1.00\,\text{INR}$ (`Rs. 25,00,000.00` $\to$ `2500000.00`).
- **IFSC Normalization:** 11-character uppercase exact match with 5th character verified as `0`.
- **Date Normalization:** Canonical ISO `YYYY-MM-DD` representation.

#### 4. Bounding Box Validity & Intersection over Union (IoU)
$$\text{IoU}(B_{\text{pred}}, B_{\text{gt}}) = \frac{\text{Area}(B_{\text{pred}} \cap B_{\text{gt}})}{\text{Area}(B_{\text{pred}} \cup B_{\text{gt}})}$$
- A bounding box is designated **Valid** if $\text{IoU} \ge 0.70$ and it completely encloses the target text token without intersecting adjacent rows.

#### 5. Latency Profile
- Single-page A4 inference latency recorded across 50 trials:
  - $\text{Latency}_{\text{mean}}$: Arithmetic mean runtime in milliseconds.
  - $\text{Latency}_{p95}$: 95th-percentile runtime in milliseconds.

---

### 6.2 Ground Truth Protocol & Dual-Blind Consensus

```mermaid
flowchart TD
    A["Raw Crop Sample"] --> B["Annotator 1 Transcription"]
    A --> C["Annotator 2 Independent Transcription"]
    B --> D{"Exact Match (A1 == A2)?"}
    C --> D
    D -- Yes --> E["Validated Ground Truth (.gt.txt)"]
    D -- No --> F["Senior Scrutiny Officer Adjudication"]
    F --> G["Resolved Consensus Ground Truth"]
    E --> H["Master Training & Benchmark Ledger"]
    G --> H
```

1. **Dual-Blind Transcription:** Two independent annotators transcribe each line crop without viewing model predictions.
2. **Automated Character Reconciliation:** Transcriptions are automatically compared. Perfect matches are immediately flagged as `VERIFIED_DUAL_CONSENSUS`.
3. **Adjudication for Discrepancies:** Character-level divergences (e.g., whether a faded character is `0` or `O`) are routed to a Senior Scrutiny Officer for final authoritative resolution.
4. **Strict No-Fabrication Policy:** Performance metrics are never estimated or fabricated; they are computed strictly by running the automated evaluation script against the locked held-out test split.

---

## 7. Proposed Directory Architecture

The OCR machine learning subsystem will be structured cleanly within `ml-prototype/ocr/` without polluting or modifying production application paths:

```
ml-prototype/ocr/
├── README.md                      # Primary ML developer & operations guide
├── requirements.txt               # Locked Python dependencies for ML scripts
├── scripts/
│   ├── generate_synthetic_crops.py# Programmatic generator for realistic banking crops
│   ├── prepare_tesstrain_data.py  # Converts manifest & crops to tesstrain format
│   ├── evaluate_model.py          # CER, WER, and field exact-match evaluator
│   └── benchmark_latency.py       # Latency and memory profiler
├── data/                          # Dataset root (ignored in git)
│   ├── manifests/
│   │   ├── train_manifest.json    # 70% document-level training split
│   │   ├── val_manifest.json      # 15% document-level validation split
│   │   └── test_manifest.json     # 15% held-out benchmark split
│   ├── crops/
│   │   ├── train/                 # Training PNG crops + .gt.txt files
│   │   ├── val/                   # Validation PNG crops + .gt.txt files
│   │   └── test/                  # Test PNG crops + .gt.txt files
│   └── raw_documents/             # De-identified base specimens
├── models/
│   ├── base/
│   │   └── eng.traineddata        # Baseline upstream Tesseract model
│   └── checkpoints/
│       ├── checkpoint_epoch_10.lstm
│       └── fdr_eng.traineddata    # Target converged specialized model
├── evaluation/
│   ├── baseline_report.json       # Current Tesseract.js baseline metrics
│   ├── fine_tuned_report.json     # Post-fine-tuning evaluation results
│   └── confusion_matrix.json      # Character confusion analysis
└── docker/
    ├── Dockerfile.tesstrain       # Self-contained Ubuntu container for training
    └── Makefile                   # Build and training target automation
```

---

## 8. Seven-Phase OCR ML Development Roadmap

```
+-------------------------------------------------------------------------------+
| PHASE 1: Existing Engine Audit & Architecture Design (THIS PHASE - COMPLETED) |
| - Execution path traced, baseline audited, candidate models compared          |
| - Dataset schema defined, evaluation framework formulated                     |
+-------------------------------------------------------------------------------+
                                       |
                                       v
+-------------------------------------------------------------------------------+
| PHASE 2: Pilot Dataset Generation & Tooling Scaffolding                       |
| - Synthetic banking crop generator (500 samples across top 10 Indian banks)   |
| - Automated evaluation script (CER, WER, Exact-Match on held-out test split)   |
| - Baseline performance benchmark of current Tesseract.js engine logged        |
+-------------------------------------------------------------------------------+
                                       |
                                       v
+-------------------------------------------------------------------------------+
| PHASE 3: Training Environment Setup & Containerization                        |
| - Dockerized tesstrain environment (headless Ubuntu, Pango, Cairo, Leptonica)  |
| - Data formatting pipeline (PNG + .gt.txt -> .lstmf feature tensors)          |
| - Zero disruption to Windows host environment                                 |
+-------------------------------------------------------------------------------+
                                       |
                                       v
+-------------------------------------------------------------------------------+
| PHASE 4: Custom LSTM Fine-Tuning Execution                                    |
| - Transfer learning from eng.lstm using FDR training split                    |
| - Hyperparameter tuning (learning rate 0.001 -> 0.0001, early stopping)       |
| - Convergence monitoring against validation loss                              |
+-------------------------------------------------------------------------------+
                                       |
                                       v
+-------------------------------------------------------------------------------+
| PHASE 5: Model Packaging & In-Engine Validation                               |
| - Assembly into fdr_eng.traineddata via combine_tessdata                     |
| - Offline Tesseract.js WASM drop-in validation in test harness                 |
| - Regression testing against existing 13 unit tests                           |
+-------------------------------------------------------------------------------+
                                       |
                                       v
+-------------------------------------------------------------------------------+
| PHASE 6: Advanced Multi-Model Comparative Benchmarking                        |
| - Benchmark fdr_eng.traineddata vs. baseline eng.traineddata vs. PaddleOCR    |
| - Evaluate speed, memory, CER, and field yield across all quality tiers       |
+-------------------------------------------------------------------------------+
                                       |
                                       v
+-------------------------------------------------------------------------------+
| PHASE 7: Production Promotion & Monitoring Integration                        |
| - Safe promotion of fdr_eng.traineddata to production runtime                 |
| - Reviewer correction rate telemetry tracking & dynamic drift alerts          |
+-------------------------------------------------------------------------------+
```

---

## 9. Risks, Dependencies, and Mitigation Strategies

| Risk / Dependency | Impact | Probability | Mitigation Strategy |
| :--- | :--- | :--- | :--- |
| **Windows Tooling Incompatibility:** Tesseract `text2image` and `tesstrain` require complex Linux C++ toolchains. | High | High | **Dockerized Training Container:** Encapsulate the entire training workflow in a minimal `Dockerfile.tesstrain` container running headless Ubuntu. Keeps the Windows host pristine and portable. |
| **Catastrophic Forgetting:** Overfitting on banking codes damages general English word recognition. | High | Medium | **Mixed Dataset Strategy:** Blend 20% general text lines from standard corpus into the banking training manifest; early stopping when validation loss plateaus. |
| **Limited Real Documents:** Scarcity of authentic, multi-bank real FDR specimens due to banking privacy. | High | High | **Domain-Specific Synthetic Engine:** Build a high-fidelity synthetic image generator producing thousands of realistic specimens with authentic fonts, randomized Gaussian blur, and stamp textures. |
| **Host Resource Constraints:** Host machine has only 2.3 GB available physical RAM and no NVIDIA GPU. | Medium | High | **CPU-Optimized LSTM Training:** Keep batch size small ($8-16$), train exclusively on line crops rather than full pages, and utilize Docker memory limits ($4\,\text{GB}$). |
| **Downstream Geometry Regression:** Altering recognition modifies word boundaries and breaks UI bounding boxes. | Critical | Low | **Format Preservation:** Because Tesseract WASM's output structure is preserved identically, word coordinates remain fully compatible with `PAGE_PIXEL_COORDINATES`. Regression test with `src/lib/fdr/__tests__/ocrEngine.test.ts`. |

---

## 10. Phase 2 Detailed Implementation Plan

Upon completion and sign-off of Phase 1, Phase 2 will execute the following concrete tasks:

1. **Scaffold Directory Structure:** Create `ml-prototype/ocr/scripts/`, `ml-prototype/ocr/data/`, and `ml-prototype/ocr/evaluation/`.
2. **Implement Synthetic Data Generator (`scripts/generate_synthetic_crops.py`):**
   - Synthesizes 500 line crops across 10 major scheduled commercial banks.
   - Generates variations for: FDR numbers, amounts with `₹` and `Rs.`, dates in numeric and alphanumeric formats, IFSC codes, and issuing bank headers.
   - Applies realistic noise: Gaussian blur, salt-and-pepper noise, slight perspective tilt ($0.5^\circ - 1.5^\circ$).
3. **Build Ground Truth & Partition Manifest (`scripts/prepare_manifest.py`):**
   - Implements the JSON/CSV dataset schema.
   - Executes 70/15/15 document-level stratified splitting.
4. **Develop Unified Evaluation Harness (`scripts/evaluate_model.py`):**
   - Implements Levenshtein CER, WER, and exact-match evaluators for all 7 primary banking fields.
   - Benchmarks and logs the exact baseline performance of the current production `eng.traineddata` on the held-out test split.
5. **Phase 2 Completion Report:** Deliver `docs/ml/ocr-phase-2-pilot-evaluation.md` documenting verified baseline metrics.
