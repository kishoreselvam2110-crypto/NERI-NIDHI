# FDR GUARDIAN AI — STAGE F.1 FORENSIC ARCHITECTURE AUDIT
## Comprehensive Forensic Integrity, Document Tampering & Evidence Architecture Audit

**Project:** FDR Guardian AI  
**SIH:** Smart India Hackathon 2026 — Problem Statement SIH26265  
**Workspace:** `C:\Users\Kishore\OneDrive\Desktop\SIH 2026`  
**Branch:** `feature/fdr-ocr-ml`  
**Baseline Commit:** `fdac6a00b35ff0326a1a33a655a8ed62c413e988`  
**Previous Milestones:** Stage D (Accepted), Stage E.1 (Audit), Stage E.2 (Implementation & Acceptance)  
**Audit Date:** November 12, 2026  
**Auditor:** Independent Regulatory & Forensic Architecture Auditor  
**Authorization:** STAGE F.1 READ-ONLY AUDIT ONLY (No Source Code / Schema Modifications)  

---

## 1. Executive Summary & Forensic Maturity Verdict

### 1.1 Executive Summary
FDR Guardian AI is designed to automate and safeguard the verification of Fixed Deposit Receipts (FDRs) pledged as security deposits by educational institutions to regulatory bodies (e.g., AICTE). Physical and digital document tampering on FDR instruments poses substantial financial and regulatory risks, including forged lien endorsements, manipulated deposit figures, fictitious bank branch guarantees, and unauthorized releases.

This Stage F.1 Forensic Architecture Audit provides an exhaustive, source-code-grounded evaluation of the system's forensic integrity, document tampering detection, and evidence provenance architecture. Every claim in this audit is substantiated by direct inspection of production code, database schemas, API routes, and test suites.

### 1.2 Forensic Maturity Verdict
**VERDICT: PARTIALLY READY WITH DOCUMENTED LIMITATIONS**

The forensic architecture exhibits robust foundational practices in evidence hygiene, statutory disclaimers, and defense-in-depth security:
1. **Ethical and Truthful Framing:** The system rigorously adheres to anti-prejudgment rules. It never declares a document "authentic" based on the absence of anomalies; instead, it issues explicit regulatory disclaimers (`RISK_ENGINE_REGULATORY_DISCLAIMER`, `NO_INDICATORS_FOUND`).
2. **Heuristic Disclosure:** The visual seal and signature detector honestly self-reports as `EXPERIMENTAL_HEURISTIC` without fabricating nonexistent neural network weights.
3. **Quarantine Adherence:** Synthetic banking fixtures remain strictly quarantined and deactivated in accordance with real-data compliance directives.
4. **Evidence Non-Destructiveness:** Reviewer corrections never overwrite original OCR or forensic extractions; full audit trails are preserved.

However, critical forensic gaps prevent an unqualified production-ready status:
1. **Rendered vs. Text Layer Desynchronization (Critical):** In `ocrEngine.ts:377-404`, digital PDF pages bypass raster OCR. Consequently, an adversary can overlay a visual patch with an altered deposit amount while retaining original underlying text, escaping detection.
2. **Missing Cryptographic PDF Signature Verification (High):** Neither PKCS#7 / CMS digital signatures nor X.509 certificate chains are parsed or validated.
3. **Incomplete PDF Revision History (High):** Incremental updates, AcroForms/XFA overrides, and structural object modifications are not analyzed.
4. **Heuristic Pseudo-ML in Ingestion Route (Medium):** The ingestion API calculates `mlElevatedProbability` via a hardcoded logistic sigmoid equation over heuristic weights, rather than a trained machine learning model.
5. **Unconfigured Malware Scanning (Medium):** ClamAV malware scanning is defined in code but unconfigured (`CLAMAV_URL` missing in environment), operating in pass-through mode.
6. **Local Disk Storage Vault (Low/Medium):** Document persistence relies on local disk storage with `wx` flags, lacking distributed object-store replication and immutable append-only ledgers.

---

## 2. Complete Forensic Architecture Map

The forensic analysis pipeline processes uploaded FDR documents through a multi-stage, parallelized extraction and analysis pipeline, converging into a unified risk synthesis engine.

### Diagram A: End-to-End Document Forensic Pipeline
```mermaid
flowchart TD
    subgraph INGESTION["1. Document Ingestion & Validation"]
        A["Incoming Document Upload<br/>(PDF, JPEG, PNG <= 15MB)"] --> B["validateDocumentFile()<br/>- Magic Byte Check<br/>- Extension Whitelist<br/>- Decompression Bomb Guard<br/>- Filename Sanitization"]
        B --> C["saveDocument()<br/>- SHA-256 Checksum<br/>- Atomic Disk Write (wx)<br/>- Storage Key Generation"]
    end

    subgraph PIPELINE["2. Parallel Forensic Extraction Pipeline"]
        C --> D["analyzeDocumentMetadata()<br/>- exifr (EXIF/TIFF, GPS stripped)<br/>- pdf-lib (Info Dict)<br/>- Graphic Software Signatures<br/>- Temporal Inversion (mod < create)"]
        C --> E["extractAndValidateBarcodes()<br/>- jsQR & ZXing<br/>- Offline URL Parsing (Anti-SSRF)<br/>- Cross-Validation vs FDR Fields"]
        C --> F["extractStructuredOcrFromDocument()<br/>- Multi-page Raster/Vector Hybrid<br/>- Null Confidence Integrity<br/>- Word Geometry [0, 1]"]
        C --> G["performErrorLevelAnalysis()<br/>- JPEG Q90 Recompression<br/>- Discrepancy Heatmap Ratio<br/>- Skip for Vector PDF"]
        C --> H["analyzeDocumentLayoutConsistency()<br/>- Line Clustering<br/>- Baseline Variance<br/>- Font Height Jump<br/>- Text Collision"]
        C --> I["detectSealAndSignatureRegions()<br/>- EXPERIMENTAL_HEURISTIC<br/>- OCR Text Anchors<br/>- Chromatic Violet Stamp Ink<br/>- Stroke Density Analysis"]
    end

    subgraph SYNTHESIS["3. Risk Synthesis & Reviewer Governance"]
        D & E & F & G & H & I --> J["synthesizeDocumentFindings()<br/>- Finding Deduplication<br/>- Normalization to FdrRiskFinding"]
        J --> K["calculateCompositeFdrRisk()<br/>- Weighted Score (Max 100)<br/>- Risk Tier: LOW/MED/HIGH/CRIT<br/>- Status: NO_INDICATORS_FOUND"]
        K --> L["Transactional Persistence<br/>- Single Prisma Transaction<br/>- DocumentExtraction<br/>- DocumentElaAnalysis<br/>- FdrRiskFinding Rows"]
        L --> M["Reviewer Governance<br/>- Scrutiny Officer Workbench<br/>- Justified Decision Audit Trail<br/>- Statutory Disclaimers"]
    end
```

### Diagram B: PDF Processing & Digital/Scanned Branching
```mermaid
flowchart TD
    A["Uploaded PDF File"] --> B["pdfRasterizer: rasterizePdfDocument()"]
    B --> C{"Page Analysis<br/>(nativeWords >= 3?)"}
    
    C -- "YES (Digital Page)" --> D["Fast-Path Vector Extraction<br/>- Extract Native PDF Words<br/>- Set confidence: null<br/>- status: UNMEASURED<br/>- BYPASS RASTER OCR"]
    C -- "NO (Scanned Page)" --> E["Rasterization via PDF.js<br/>- Max 5 Pages, 4096px, 16MP<br/>- Viewport Pixel Coordinates<br/>- Tesseract.js Raster OCR<br/>- Measured Confidence Score"]

    D --> F["Vector Page Geometry"]
    E --> G["Raster Page Geometry"]

    D -. "CRITICAL GAP: Visual Alterations Over Native Text Ignored" .-> H["VULNERABILITY:<br/>Rendered vs. Text Layer<br/>Desynchronization Unchecked"]
```

### Diagram C: Forensic Evidence Traceability & Reviewer Workbench
```mermaid
flowchart LR
    A["Raw Document Artifact<br/>(SHA-256 Vault)"] --> B["Forensic Finding<br/>(id, category, severity, page)"]
    B --> C["Spatial Bounding Box<br/>(x0, y0, x1, y1 in [0, 1])"]
    C --> D["ForensicDocumentViewer.tsx<br/>- Canvas Highlight Overlay<br/>- ELA Difference Canvas<br/>- Candidate Stamp/Sign Boxes"]
    D --> E["Scrutiny Officer Review"]
    E --> F["Resolution Decision<br/>(ACCEPTED_RISK / FALSE_POSITIVE / CONFIRMED_TAMPER)"]
    F --> G["Audit Log Entry<br/>(Non-destructive, immutable log)"]
```

---

## 3. Forensic Capability Matrix

| Forensic Capability | Implementation Function | Execution Status | Evidence Output Schema | Confidence Semantics | Production Integration | Test Coverage | Known Boundaries & Gaps |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **Error Level Analysis (ELA)** | `performErrorLevelAnalysis` | Implemented | `DocumentElaAnalysisDto`<br/>`FdrRiskFinding` | Calculated `discrepancyRatio` (0.0–1.0) | Integrated via `/ela` and `/documents` routes | 5 dedicated tests | Fixed Q90 recompression; no custom quantization table parsing; skips vector PDF. |
| **Layout Consistency Analysis** | `analyzeDocumentLayoutConsistency` | Implemented | `DocumentLayoutAnalysisDto`<br/>`FdrRiskFinding` | Heuristic count of anomalies | Integrated in document ingestion pipeline | 5 dedicated tests | Word clustering uses simple Y-distance thresholds; cannot handle complex multi-column forms. |
| **Metadata Software Signatures** | `analyzeDocumentMetadata` | Implemented | `DocumentMetadataAnalysisDto`<br/>`FdrRiskFinding` | Binary match against graphic tool dictionary | Integrated in document ingestion pipeline | 5 dedicated tests | Regex keyword search on creator/producer strings; trivially defeated by stripping tools. |
| **Metadata Temporal Consistency** | `analyzeDocumentMetadata` | Implemented | `DocumentMetadataAnalysisDto`<br/>`FdrRiskFinding` | Chronological comparison (mod < create) | Integrated in document ingestion pipeline | 3 dedicated tests | Relies on internal clock tags; stripped metadata produces inconclusive outcome. |
| **Barcode / QR Decoding** | `extractAndValidateBarcodes` | Implemented | `DocumentBarcodeDto`<br/>`FdrRiskFinding` | Match / Mismatch classification | Integrated in document ingestion pipeline | 7 dedicated tests | Supports QR, Code128, DataMatrix; cannot detect replay of legitimate QR on forged paper. |
| **Barcode Cross-Validation** | `crossValidateBarcodeData` | Implemented | `BarcodeValidationResultDto` | Exact field equality (normalized) | Evaluated against active FDR record | 6 dedicated tests | Relies on known bank QR schemas; unstructured payloads marked `UNRECOGNIZED_SCHEMA`. |
| **Seal & Signature Detection** | `detectSealAndSignatureRegions` | Implemented (Heuristic) | `DocumentVisualRegionDto`<br/>`FdrRiskFinding` | Heuristic pixel density/chromaticity | Integrated in document ingestion pipeline | 6 dedicated tests | **NO ML MODEL**. Uses text anchors and blue/violet pixel clustering. Cannot detect signature forgery. |
| **Digital vs. Raster Consistency** | `buildHybridPage` (Partial) | Incomplete Gap | Merged Page Hierarchy | N/A | Digital pages bypass raster OCR | Tested in Stage D | **CRITICAL GAP:** Visual text layer modifications over digital text streams are not compared. |
| **Cryptographic PDF Signatures** | None | **NOT IMPLEMENTED** | None | None | None | 0 tests | PKCS#7 / CMS digital signatures, X.509 cert chains, and PAdES signatures are uninspected. |
| **PDF Revision History** | None | **NOT IMPLEMENTED** | None | None | None | 0 tests | Incremental updates, object streams, and AcroForm modifications are not tracked. |
| **Document Integrity Hash** | `computeSha256` / `saveDocument` | Implemented | Hex 64-char string | Cryptographic SHA-256 | Persisted in `FdrDocument.sha256Checksum` | 6 dedicated tests | Enforces storage immutability with `wx` flag; single local disk node. |
| **Malware & Virus Scanning** | `scanBufferForMalware` | Unconfigured | `ScanResult` (`status: NOT_CONFIGURED`) | N/A | Returns pass-through when `CLAMAV_URL` unset | 2 dedicated tests | ClamAV daemon connection is unconfigured; zero virus inspection in live deployment. |

---

## 4. Image Forensics Audit (ELA, Compression, Resampling, Noise)

### 4.1 Error Level Analysis (ELA) Engine
- **Implementation File:** `src/lib/fdr/elaAndLayoutAnalyzer.ts`
- **Recompression Pipeline:** 
  Uses `jpeg-js` (`jpeg.encode({ data, width, height }, 90)`).
  1. Downscales images exceeding `MAX_ELA_DIMENSION = 1280` preserving aspect ratio (`scaleX`, `scaleY`).
  2. Encodes uncompressed pixel buffer to JPEG Q90.
  3. Decodes the recompressed JPEG buffer back to RGBA.
  4. Computes per-pixel absolute difference:
     $$\Delta = \frac{|R_1 - R_2| + |G_1 - G_2| + |B_1 - B_2|}{3}$$
  5. Counts pixels where $\Delta > 15$ (high-discrepancy threshold).
  6. Computes ratio: `discrepancyRatio = highDiscrepancyPixels / totalPixels`.

### 4.2 Severity Thresholds and Risk Findings
- `discrepancyRatio > 0.15`: Severity `CRITICAL`, finding `ELA_SUSPICIOUS_ARTIFACTS`.
- `discrepancyRatio > 0.08`: Severity `HIGH`, finding `ELA_MODERATE_INCONSISTENCY`.
- `discrepancyRatio > 0.03`: Severity `MEDIUM`, finding `ELA_SLIGHT_INCONSISTENCY`.
- `discrepancyRatio <= 0.03`: Severity `INFO`, finding `ELA_UNIFORM_PATTERN`.

### 4.3 Format Handling (PNG, JPEG, PDF)
- **JPEG:** Full recompression analysis performed.
- **PNG:** Handled as `formatType: "PNG_LOSSLESS"`. The engine executes recompression but attaches explicit metadata noting that PNG sources lack prior lossy compression grids, meaning differences reflect initial quantization rather than splice boundaries.
- **Born-Digital PDF:** When `mimeType === "application/pdf"` and vector content is detected, the engine sets `status: "SKIPPED"` and `formatType: "PDF_VECTOR"`, with the explanation:
  > *"Vector PDF format detected. ELA recompression analysis is mathematically invalid for native vector text/graphics."*

### 4.4 Image Forensic Limitations
1. **Fixed Recompression Quality (Q90):** The engine re-encodes at a fixed Q90 without extracting the original quantization table from the JPEG DQT marker. If the original image was saved at Q70, recompressing at Q90 produces widespread synthetic error levels across the entire image.
2. **Absence of Resampling / Interpolation Detection:** The engine does not compute Radon or Hough transforms to detect periodic interpolation artifacts indicative of upscaling, downscaling, or local warping.
3. **Absence of PRNU / Sensor Noise Analysis:** The system cannot extract Photo-Response Non-Uniformity (PRNU) sensor fingerprints or detect inconsistent noise variance across document subregions.
4. **Copy-Move / Clone Stamp Detection:** Block-matching algorithms (e.g., SIFT, SURF, DCT block clustering) for detecting duplicate stamped regions are not implemented.

---

## 5. PDF Structural Integrity Audit

### 5.1 PDF Parser Architecture
PDF processing is split across two libraries:
- `pdf-parse` (v2.4.5, wrapping Mozilla's PDF.js) for page extraction, text streams, and canvas rasterization.
- `pdf-lib` (v1.17.1) for document metadata mutation and low-level object inspection.

### 5.2 PDF Structural Integrity Evaluation
| Structural Feature | Current Status | Architectural Assessment |
| :--- | :--- | :--- |
| **Incremental Updates** | **NOT ANALYZED** | PDFs modified by appending revisions after `%%EOF` are processed as a single flattened state. Historical revisions are invisible. |
| **Object Cross-Reference (XRef)** | **PASS-THROUGH** | Handled internally by PDF.js. Corrupt or manipulated XRef tables either fail to open or are silently repaired without flagging structural manipulation. |
| **AcroForms / XFA Fields** | **NOT ANALYZED** | Interactive form fields and dynamic XML Forms Architecture (XFA) overlays are ignored. If form field values contradict underlying text, the discrepancy is missed. |
| **PDF Annotations (`/Annots`)** | **NOT ANALYZED** | Opaque redactions, visual comments, or stamp annotations overlaying text are not parsed as separate semantic objects. |
| **Embedded Files (`/EmbeddedFiles`)**| **NOT ANALYZED** | Attachments embedded within PDF streams are not scanned or extracted. |
| **Font Encodings & CMap Spoofing** | **NOT ANALYZED** | Custom ToUnicode CMaps where glyphs display as digit "8" but decode as digit "0" are not validated against visual OCR glyph shapes. |
| **Cryptographic Digital Signatures** | **NOT IMPLEMENTED** | PKCS#7 / CMS signatures (`/ByteRange`, `/SubFilter /adbe.pkcs7.detached`) are neither parsed nor cryptographically validated against DSC token certificates. |

---

## 6. Text-Layer vs Rendered-Content Consistency Audit

### 6.1 The Digital Page OCR Bypass Vulnerability
In `src/lib/fdr/ocrEngine.ts:377-404`, the multi-page hybrid pipeline inspects each page's native extraction result:
```typescript
if (page.isDigital && page.nativeWords && page.nativeWords.length >= 3) {
  // Born-digital fast-path: Extract native words, bypass raster OCR
  return buildPageFromNativeWords(page, pageIndex);
} else {
  // Scanned page: Rasterize to image buffer, run Tesseract.js OCR
  return runRasterOcrOnPage(page, pageIndex);
}
```

### 6.2 Threat Vector Analysis: Visual Splice Over Digital PDF
1. **Attack Scenario:** An attacker obtains a genuine digital FDR PDF issued for ₹25,000.
2. Using a graphic editor or PDF tool, the attacker draws a white opaque rectangle over "₹25,000" and places "₹25,00,000" on top as an image stamp or flattened vector object.
3. The underlying PDF content stream retains the text token "25,000" or has conflicting streams.
4. When uploaded:
   - `page.isDigital` is evaluated as `true` (native words $\ge 3$).
   - The engine selects the fast path and reads the native stream ("₹25,000").
   - **Raster OCR is never invoked on the rendered page.**
   - The human reviewer in the UI sees the rendered canvas showing "₹25,00,000", but the system extracted "₹25,000", or vice versa, with zero anomaly flagged.

### 6.3 Required Stage F.2 Remediation
Implement an active **Dual-Stream Consistency Analyzer**:
- For digital pages, render the viewport to a temporary bitmap and run targeted OCR across numerical and statutory fields.
- Compare the native character sequence with the optical character sequence using normalized Levenshtein distance.
- Flag any mismatch exceeding 5% as `RENDERED_TEXT_STREAM_DISCREPANCY` with `CRITICAL` severity.

---

## 7. Seal and Signature Analysis (Heuristics vs. ML Reality)

### 7.1 Method Truthfulness & Architecture
- **Implementation File:** `src/lib/fdr/sealAndSignatureDetector.ts`
- **Reported Method:** `VISUAL_DETECTION_METHOD: "EXPERIMENTAL_HEURISTIC"`.
- **Machine Learning Status:** **NO NEURAL NETWORK WEIGHTS EXIST.** There is no YOLO, Faster R-CNN, or MobileNet model in the runtime environment.
- The system includes an explicit statutory limitation note:
  > `HEURISTIC_LIMITATIONS_NOTE`: *"Visual regions identified by this module are candidate approximations generated via color clustering and OCR anchor proximity. They do NOT constitute biometric signature verification or official stamp authentication."*

### 7.2 Detection Mechanisms
1. **Signature Detection:**
   - Evaluates OCR text tokens matching `SIGNATURE_ANCHOR_PATTERNS`:
     - `/branch\s+manager|manager\s+signature/i`
     - `/authorized\s+signator|authoris?ed\s+sign/i`
     - `/joint\s+holder|second\s+holder/i`
   - Defines a candidate bounding box immediately above the anchor token (e.g., $y - 70\text{px}$ to $y - 10\text{px}$).
   - Inspects pixel stroke density: flags as candidate if dark pixels constitute between $2\%$ and $40\%$ of the region.
2. **Bank Seal Detection:**
   - Inspects chromatic pixel clustering for rubber stamp ink colors typical of Indian banking:
     - Blue / Violet ink: $R \in [60, 160], G \in [20, 100], B \in [120, 220]$, requiring $(B - G > 30)$ and $(R > G)$.
   - Evaluates circularity or cluster density. If chromatic density exceeds $5\%$, flags candidate stamp.

### 7.3 Forensic Limitations
- Cannot differentiate between a legitimate rubber stamp and a color inkjet-printed replica.
- Cannot analyze signature pen dynamics, stroke acceleration, or pen lifts.
- Cannot detect a forged signature pasted from another document if stroke density matches thresholds.

---

## 8. Document Identity and Chain of Custody

### 8.1 Cryptographic Fingerprinting
- **Implementation File:** `src/lib/storage/fdrStorage.ts`
- **Hash Algorithm:** Cryptographic SHA-256 (`crypto.createHash("sha256").update(buffer).digest("hex")`).
- **Persistence:** SHA-256 checksum is stored in `FdrDocument.sha256Checksum` and verified on subsequent retrievals (`retrieved.checksum === expectedChecksum`).

### 8.2 Vault Storage Architecture
- Documents are written to a dedicated private vault outside the public web root (`getStorageDirectory()`).
- File creation uses the exclusive write flag (`flag: "wx"`), preventing accidental overwrite of existing storage keys.
- Directory traversal attacks are prevented via strict alphanumeric key validation: `/^[a-f0-9]{32,64}\.[a-z0-9]{3,4}$/i`.

### 8.3 Chain of Custody & Audit Gaps
1. **Single Local Disk Dependency:** Files are stored on the local file system of the application server. In multi-instance or serverless container deployments, local storage is ephemeral unless mounted to shared NFS/EFS.
2. **Relational Database Audit Trail:** Reviewer resolutions and status transitions are written to standard PostgreSQL rows (`AuditLog`, `FdrRiskFinding`). While transactionally consistent, database rows are mutable by privileged database administrators and lack cryptographic Merkle-tree anchoring or immutable write-once-read-many (WORM) storage.

---

## 9. Forensic Evidence Provenance

### 9.1 Coordinate Contract & Normalization
All visual regions, bounding boxes, and forensic artifacts adhere to the unified coordinate contract established in Stage B and refined in Stage E.2:
- Bounding boxes are normalized to the unit interval $[0.0, 1.0]$:
  $$\text{Box} = [x_0, y_0, x_1, y_1], \quad 0.0 \le x_0 < x_1 \le 1.0, \quad 0.0 \le y_0 < y_1 \le 1.0$$
- Coordinate conversion from pixel coordinates $(X, Y)$ uses explicit viewport dimensions:
  $$x_0 = \frac{X_0}{\text{width}}, \quad y_0 = \frac{Y_0}{\text{height}}, \quad x_1 = \frac{X_1}{\text{width}}, \quad y_1 = \frac{Y_1}{\text{height}}$$
- Denormalization in UI canvas rendering clamps values strictly within $[0, \text{canvasDimension}]$, eliminating off-screen drawing anomalies.

### 9.2 Finding Data Contract
Every forensic anomaly is converted to an `FdrRiskFinding` adhering to `src/lib/fdr/types.ts`:
- `id`: Unique UUID.
- `fdrId`: Associated FDR instrument ID.
- `documentId`: Source document ID.
- `pageNumber`: 1-based page index.
- `category`: Strongly typed category (`ELA_ANOMALY`, `LAYOUT_ANOMALY`, `METADATA_SUSPICIOUS_SOFTWARE`, `BARCODE_TAMPER_DETECTED`, `SEAL_SIGNATURE_ANOMALY`).
- `riskCode`: Machine-readable code (e.g., `ELA_SUSPICIOUS_ARTIFACTS`).
- `severity`: `CRITICAL` (35 pts), `HIGH` (20 pts), `MEDIUM` (10 pts), `LOW` (5 pts), `INFO` (0 pts).
- `evidence`: JSON object containing exact coordinates, discrepancy ratios, detected strings, and software signatures.
- `isResolved`: Boolean resolution state with reviewer audit trail (`resolvedByUserId`, `resolvedAt`, `resolutionJustification`).

---

## 10. Risk Engine and Reviewer Separation

### 10.1 Composite Risk Calculation
- **Implementation File:** `src/lib/fdr/riskEngine.ts`
- **Formula:** 
  $$\text{RawScore} = \sum_{f \in \text{OpenFindings}} \text{Weight}(f.\text{severity})$$
  $$\text{Score} = \min(100, \max(0, \text{RawScore}))$$
- **Weights:** `CRITICAL` = 35, `HIGH` = 20, `MEDIUM` = 10, `LOW` = 5, `INFO` = 0.
- **Tiers:**
  - $\ge 70$: `CRITICAL`
  - $\ge 45$: `HIGH`
  - $\ge 20$: `MEDIUM`
  - $< 20$: `LOW`

### 10.2 Statutory Anti-Prejudgment Guarantees
The risk engine enforces strict regulatory language:
1. **Absence of Indicators $\ne$ Authenticity:** When zero findings exist, `evaluationStatus` is set to `NO_INDICATORS_FOUND`, with the user-facing label:
   > *"No Screening Indicators Found"* (NEVER "Authentic" or "Verified").
2. **Mandatory Disclaimer:** Every risk response attaches `RISK_ENGINE_REGULATORY_DISCLAIMER`:
   > *"This automated assessment represents an exploratory forensic screening indicator. Automated tools cannot declare legal validity or physical authenticity. Final verification requires confirmation with the issuing financial institution."*
3. **Inconclusive States:** Documents lacking external bank verification are explicitly flagged `VERIFICATION_INCONCLUSIVE`.

### 10.3 Pseudo-ML Ingestion Formula
In `src/app/api/fdr/[fdrId]/documents/route.ts:285-300`, the document upload route calculates:
```typescript
const mlElevatedProbability = 1.0 / (1.0 + Math.exp(-(rawRiskScore - 25.0) / 8.0));
```
**AUDIT FINDING:** This is a hardcoded logistic sigmoid mathematical formula over static weights, not a trained machine learning classification model. Labeling this property `mlElevatedProbability` creates an unintended impression of machine learning inference.

---

## 11. Security and Resource Governance

### 11.1 File Validation Guardrails
- **Implementation File:** `src/lib/fdr/validation.ts`
- **Magic Byte Validation:**
  - PDF: `%PDF-` (`0x25 0x50 0x44 0x46 0x2D`)
  - JPEG: `0xFF 0xD8 0xFF`
  - PNG: `0x89 0x50 0x4E 0x47 0x0D 0x0A 0x1A 0x0A`
- **File Size Limit:** $15\text{ MB}$ (`15 * 1024 * 1024` bytes).
- **Decompression Bomb Guard:** Images exceeding $36\text{ Megapixels}$ ($6000 \times 6000\text{px}$) are rejected prior to memory decompression.
- **Filename Sanitization:** Path traversal sequences (`../`, `..\`) and control characters are stripped.

### 11.2 Malware Scanning Status
- **Implementation:** `scanBufferForMalware` in `src/lib/fdr/validation.ts`.
- **Production Status:** `CLAMAV_URL` is undefined in `.env`. The function logs:
  > `[MALWARE_SCAN_WARNING]: CLAMAV_URL not configured. Operating in PASS-THROUGH mode.`
  and returns `status: "NOT_CONFIGURED"`.
- **Verdict:** Documents uploaded to the system are **not scanned for malware**.

---

## 12. API, Persistence and UI Integration

### 12.1 Transactional Database Persistence
Document processing results are committed inside a single atomic Prisma transaction (`prisma.$transaction`) in `src/app/api/fdr/[fdrId]/documents/route.ts`:
1. Creates `FdrDocument` record with SHA-256 and MIME metadata.
2. Creates `DocumentExtraction` record with OCR text, normalized standard fields, and nullable confidence scores.
3. Creates `DocumentElaAnalysis` record with discrepancy ratios and base64 diff preview.
4. Creates `DocumentBarcode` records.
5. Creates `DocumentVisualRegion` records.
6. Upserts all derived `FdrRiskFinding` records.
7. Commits or rolls back atomically, preventing partial orphan state.

### 12.2 UI Document Viewer Integration
`src/components/fdr/ForensicDocumentViewer.tsx`:
- Renders PDF and image documents on an HTML5 canvas.
- Renders bounding box overlays dynamically linked to `FdrRiskFinding` coordinates.
- Displays an interactive ELA heatmap toggle allowing reviewers to inspect compression discrepancies.
- Accurately renders null confidence as `"Unmeasured (PDF Native)"` and distinguishes it from measured OCR scores, adhering to Stage E.2 remediation.

---

## 13. Test Coverage and Execution Results

### 13.1 Forensic Test Suite Execution
Targeted execution of all forensic test suites was conducted via Node.js test runner:
```powershell
node --experimental-strip-types --test `
  src/lib/fdr/__tests__/elaAndLayoutAnalyzer.test.ts `
  src/lib/fdr/__tests__/sealAndSignatureDetector.test.ts `
  src/lib/fdr/__tests__/metadataAnalyzer.test.ts `
  src/lib/fdr/__tests__/barcodeAnalyzer.test.ts `
  src/lib/fdr/__tests__/riskEngine.test.ts `
  src/lib/fdr/__tests__/e2eForensicPipeline.test.ts
```

### 13.2 Execution Summary
- **Total Test Suites:** 17 suites
- **Total Tests:** 80 tests
- **Passed:** 79 tests
- **Failed:** 1 test
- **Execution Duration:** 40.48 seconds

### 13.3 Test Failure Analysis (e2eForensicPipeline.test.ts:262)
- **Failing Test:** `Step 11 & 12: Sandbox gateway simulation and scrutiny officer resolution lifecycle`
- **Error:** `AssertionError [ERR_ASSERTION]: Expected 'UNAVAILABLE' to equal 'SANDBOX_MATCH'`
- **Root Cause Analysis:** In `src/lib/fdr/bankVerificationProvider.ts`, `SYNTHETIC_BANK_FIXTURES` was permanently emptied and `verifyInstrument` was updated to return `outcome: "UNAVAILABLE"` under the real-data quarantine compliance directive. However, line 276 of `e2eForensicPipeline.test.ts` was still expecting the legacy simulated outcome `'SANDBOX_MATCH'`.
- **Forensic Assessment:** The runtime code is **correctly enforcing real-data quarantine**, but the test assertion was not updated during the quarantine refactoring.

---

## 14. Stage E Regression Verification

Regression testing of all Stage E.2 OCR integrity test suites was executed:
```powershell
node --experimental-strip-types --test `
  src/lib/fdr/__tests__/ocrTypes.test.ts `
  src/lib/fdr/__tests__/ocrStructureBuilder.test.ts `
  src/lib/fdr/__tests__/ocrEngine.test.ts `
  src/lib/fdr/__tests__/ocrMultiPagePipeline.test.ts `
  src/lib/fdr/__tests__/ocrResourceGovernance.test.ts `
  src/lib/fdr/__tests__/pipelineValidation.test.ts `
  src/lib/fdr/__tests__/ocrStageE2Remediation.test.ts
```

### 14.1 Regression Results
- **Total Tests:** 138 tests across 33 test suites
- **Passed:** 138 / 138 (100% Pass)
- **Failed:** 0
- **Duration:** 46.41 seconds

### 14.2 Integrity Verification
1. **Null Confidence Semantics:** Born-digital PDF text continues to report `confidenceScore: null` and `confidenceStatus: "UNMEASURED"` without fabrication.
2. **Word Evidence IDs:** All extracted standard fields retain valid `evidenceWordIds` linking candidate values directly to underlying word tokens.
3. **Database Migration:** Prisma schema validation (`npx prisma validate`) and TypeScript compilation (`npx tsc --noEmit`) completed with zero errors.

---

## 15. Dataset and ML Readiness

### 15.1 Authentic Dataset Availability
- **Live Bank Records:** ZERO genuine production bank FDR documents exist in the repository or sandbox environment.
- **Compliance Boundary:** Synthetic bank demonstration fixtures are strictly quarantined (`SYNTHETIC_BANK_FIXTURES = {}`).

### 15.2 ML Training Feasibility & Risks
1. **Tesseract Fine-Tuning / Tesstrain:** Scripts exist in `ml-prototype/ocr/training/` (`Dockerfile.tesstrain`, `prepare_training_lists.py`). However, fine-tuning an OCR engine on synthetic crops risks model collapse and severe overfitting to artificial fonts, degrading recognition on degraded physical paper.
2. **Visual Model Weights (YOLOv8 / Faster R-CNN):** Developing a reliable neural network for Indian bank stamps requires a diverse, certified dataset of $\ge 5,000$ genuine bank instruments across public and private sector banks. Training on synthetic shapes will produce unacceptable false positive rates in regulatory production.

---

## 16. Findings by Severity

### CRITICAL SEVERITY

#### [CRIT-01] Rendered vs. Native Text Layer Desynchronization
- **File:** `src/lib/fdr/ocrEngine.ts:377-404`
- **Description:** Born-digital PDF pages (`page.isDigital === true`) bypass raster OCR entirely. Visual overlays, image stamps, or opaque masks altering numerical deposit figures in the rendered image are completely invisible to the native text extractor.
- **Remediation:** Implement a dual-stream cross-validation step that renders digital pages, performs targeted OCR on critical bounding boxes, and flags character discrepancies against the native stream.

### HIGH SEVERITY

#### [HIGH-01] Absence of Cryptographic PDF Signature Verification
- **Files:** `src/lib/fdr/pdfRasterizer.ts`, `src/lib/fdr/ocrEngine.ts`
- **Description:** Digitally signed PDFs containing PKCS#7 / CMS digital signatures are processed without verifying digital signature validity, certificate revocation status (CRL/OCSP), or document modification after signing.
- **Remediation:** Integrate a dedicated cryptographic PDF signature validator inspecting `/ByteRange` and certifying X.509 chains against the Indian Controller of Certifying Authorities (CCA) root trust store.

#### [HIGH-02] Absence of PDF Revision and Incremental Update Analysis
- **Files:** `src/lib/fdr/metadataAnalyzer.ts`, `src/lib/fdr/pdfRasterizer.ts`
- **Description:** Incremental updates appended after `%%EOF` or modified AcroForm form fields are flattened. Attackers can modify visible form fields without altering original body streams.
- **Remediation:** Implement an incremental update parser that extracts distinct revision versions and flags multi-revision documents for manual scrutiny.

### MEDIUM SEVERITY

#### [MED-01] Pseudo-ML Probability Formula in Document Ingestion Route
- **File:** `src/app/api/fdr/[fdrId]/documents/route.ts:285-300`
- **Description:** `mlElevatedProbability` is calculated via a static logistic sigmoid function over heuristic risk scores rather than an inferenced machine learning model.
- **Remediation:** Rename the field to `heuristicRiskProbability` or integrate a validated, trained calibration model; disclose the heuristic formula in API documentation.

#### [MED-02] ClamAV Malware Scanning Unconfigured in Production
- **File:** `src/lib/fdr/validation.ts:108-135`
- **Description:** Malware scanning runs in pass-through mode because `CLAMAV_URL` is undefined. Uploaded PDFs with malicious embedded JavaScript or buffer overflow exploits bypass antivirus screening.
- **Remediation:** Enforce mandatory ClamAV daemon connectivity in production deployments or configure a cloud-native malware scanning hook.

#### [MED-03] Fixed Quality ELA Recompression Without Quantization Table Extraction
- **File:** `src/lib/fdr/elaAndLayoutAnalyzer.ts:104-125`
- **Description:** ELA encodes images at a hardcoded JPEG Q90 without analyzing the source image's actual Discrete Cosine Transform (DCT) quantization tables.
- **Remediation:** Parse the JPEG DQT marker to determine the native quantization matrix and recompress at the matched quality factor.

### LOW SEVERITY

#### [LOW-01] Local Disk Vault Storage Dependency
- **File:** `src/lib/storage/fdrStorage.ts:50-85`
- **Description:** Vault documents are stored on local file systems. In serverless or containerized environments with ephemeral storage, documents will be lost upon pod recycling.
- **Remediation:** Implement an S3-compatible object store adapter with server-side encryption and object-locking (WORM) capabilities.

#### [LOW-02] Outdated Sandbox Outcome Assertion in E2E Pipeline Test
- **File:** `src/lib/fdr/__tests__/e2eForensicPipeline.test.ts:276`
- **Description:** Test asserts `'SANDBOX_MATCH'` while the provider returns `'UNAVAILABLE'` pursuant to real-data quarantine.
- **Remediation:** Update test assertion to expect `'UNAVAILABLE'` with error code `'SANDBOX_DISABLED'`.

---

## 17. Stage F.2 Recommendation

Stage F.2 should focus on high-impact structural integrity and fraud prevention enhancements, executed under strict implementation authorization.

### Prioritized File-by-File Implementation Plan

| Priority | Target File | Proposed Enhancement |
| :--- | :--- | :--- |
| **P1 (Immediate)** | `src/lib/fdr/ocrEngine.ts` | **Dual-Stream Consistency Analyzer:** For digital pages, render to bitmap and run optical verification on amount and date bounding boxes; flag visual/text discrepancies. |
| **P2 (Security)** | `src/lib/fdr/pdfIntegrityAnalyzer.ts` (New) | **Cryptographic Signature & Revision Parser:** Extract PKCS#7 signatures, validate X.509 certificates, and detect incremental update revisions. |
| **P3 (Forensics)** | `src/lib/fdr/elaAndLayoutAnalyzer.ts` | **Dynamic DQT Quantization Matching:** Extract JPEG DQT tables to match recompression quality to original source quality. |
| **P4 (Integrity)** | `src/app/api/fdr/[fdrId]/documents/route.ts` | **Heuristic Clarification:** Replace `mlElevatedProbability` with explicit heuristic scoring naming and connect ClamAV scanning. |
| **P5 (Test Suite)**| `src/lib/fdr/__tests__/e2eForensicPipeline.test.ts`| **Quarantine Alignment:** Update test assertion at line 276 to align with `UNAVAILABLE` quarantine response. |

---

## 18. Production Readiness Verdict

```
+-----------------------------------------------------------------------+
|                     STAGE F.1 FINAL VERDICT                           |
|                                                                       |
|              PARTIALLY READY WITH DOCUMENTED LIMITATIONS              |
|                                                                       |
|  The forensic pipeline demonstrates exemplary anti-prejudgment        |
|  hygiene, honest heuristic reporting, strict quarantine containment,  |
|  and immutable SHA-256 storage. It is suitable for supervisory        |
|  screening assistance.                                                |
|                                                                       |
|  However, it MUST NOT be used for autonomous financial release        |
|  decisions due to the digital text overlay vulnerability (CRIT-01)   |
|  and the lack of cryptographic PDF signature verification (HIGH-01).  |
+-----------------------------------------------------------------------+
```

---

## 19. Mandatory Stop Declarations

In strict adherence to the Stage F.1 Master Prompt authorization terms:
1. **Read-Only Scope Maintained:** Zero source code files, database schemas, migration scripts, or configuration files were modified during this audit.
2. **Single Deliverable Produced:** This report (`docs/ml/forensic-stage-f1-architecture-audit.md`) constitutes the sole authorized artifact.
3. **No Implementation Undertaken:** Stage F.2 has not been initiated.
4. **Mandatory Final Stop:** Execution terminates upon delivery of this report. Further work requires explicit Stage F.2 authorization.
