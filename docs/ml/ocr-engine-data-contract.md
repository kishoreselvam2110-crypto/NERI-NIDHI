# FDR Guardian AI — OCR Engine Data Contract & Schema Specification
**Problem Statement SIH26265 | Fixed Deposit Receipt / Security Deposit Verification Portal**  
**Document ID:** `DOC-ML-DATA-CONTRACT-20261111`  
**Stage:** Stage B — Unified Types & Hierarchical Result Schema  
**Target Branch:** `feature/fdr-ocr-ml` | **Baseline Commit:** `fdac6a00b35ff0326a1a33a655a8ed62c413e988`  
**Date:** November 2026  
**Status:** SPECIFICATION COMPLETE & TEST-VERIFIED  

---

## 1. Executive Overview

This document specifies the canonical, strongly typed data contract and hierarchical schema for the Optical Character Recognition (OCR) and financial document scrutiny subsystem within **FDR Guardian AI** (`SIH26265`).

Prior to Stage B, OCR extraction produced a flat array of word tokens and an unstratified text string. The canonical schema introduced in Stage B establishes an explicit, multi-tier document representation:

$$\text{OcrDocumentResult} \longrightarrow \text{OcrPage}[] \longrightarrow \text{OcrBlock}[] \longrightarrow \text{OcrLine}[] \longrightarrow \text{OcrWord}[]$$

This structure guarantees that every extracted field is anchored to traceable word tokens with verified bounding boxes, normalized coordinates, genuine confidence scores, and structural inference provenance.

---

## 2. Canonical Hierarchy Architecture

```mermaid
classDiagram
    class OcrDocumentResult {
        +string documentId
        +string fileSha256
        +string mimeType
        +number pageCount
        +string fullText
        +OcrPage[] pages
        +OcrWord[] words
        +OcrLine[] lines
        +OcrBlock[] blocks
        +OcrStandardFields fieldCandidates
        +string status
        +OcrProcessingMetadata processingMetadata
        +OcrQualityWarning[] warnings
        +OcrEngineError error
    }

    class OcrPage {
        +number pageIndex
        +number pageNumber
        +number width
        +number height
        +OcrCoordinateSpace coordinateSpace
        +number rotation
        +boolean isDigital
        +boolean hasRasterOcr
        +string fullText
        +number readingOrder
        +OcrBlock[] blocks
        +OcrLine[] lines
        +OcrWord[] words
        +OcrQualityWarning[] qualityWarnings
    }

    class OcrBlock {
        +string id
        +number pageNumber
        +OcrBlockType blockType
        +number readingOrder
        +string text
        +OcrLine[] lines
        +OcrBoundingBox bbox
        +OcrNormalizedBoundingBox bboxNorm
        +number confidence
        +OcrStructuralInference structuralInference
    }

    class OcrLine {
        +string id
        +number pageNumber
        +string blockId
        +number readingOrder
        +string text
        +OcrWord[] words
        +OcrBoundingBox bbox
        +OcrNormalizedBoundingBox bboxNorm
        +number confidence
    }

    class OcrWord {
        +string id
        +string text
        +string normalizedText
        +number pageNumber
        +number readingOrder
        +OcrBoundingBox bbox
        +OcrNormalizedBoundingBox bboxNorm
        +number confidence
        +string lineId
        +string blockId
        +string recognitionSource
        +string language
    }

    OcrDocumentResult *-- OcrPage
    OcrPage *-- OcrBlock
    OcrBlock *-- OcrLine
    OcrLine *-- OcrWord
```

---

## 3. Coordinate Contract & Dual-Representation

### 3.1 Coordinate Systems
The data contract mandates two distinct coordinate systems:
1. **Original Source Coordinates (`OcrBoundingBox`):**
   - Expressed in either `RASTER_PIXEL` (for rasterized PDF pages and JPEG/PNG camera images) or `PDF_POINT` ($72\text{ DPI}$ PDF vector points).
   - Coordinates are defined with origin $(0, 0)$ at the **top-left**.
   - Requires explicit `sourceWidth` and `sourceHeight` to eliminate ambiguity.
2. **Normalized Coordinates (`OcrNormalizedBoundingBox`):**
   - Finite numbers constrained strictly within the inclusive interval $[0, 1]$.
   - Derived as:
     $$x_{0\text{Norm}} = \frac{x_0}{W_{\text{source}}}, \quad y_{0\text{Norm}} = \frac{y_0}{H_{\text{source}}}, \quad x_{1\text{Norm}} = \frac{x_1}{W_{\text{source}}}, \quad y_{1\text{Norm}} = \frac{y_1}{H_{\text{source}}}$$
   - Enables high-DPI canvas overlay rendering in the frontend reviewer workbench without re-calculating scaling transforms on resize.

### 3.2 Non-Fabrication Invariant
- If bounding box coordinates are not supplied by the engine (e.g. native PDF font glyphs with lost matrices), coordinates **must remain undefined or null**.
- Coordinates must **never** be fabricated with artificial defaults like $(0, 0, 0, 0)$ or estimated bounding boxes unless explicitly flagged in provenance metadata.

---

## 4. Word, Line, and Block Contracts

### 4.1 Word Contract (`OcrWord`)
- **Stable ID:** Deterministic string identifier (e.g. `p1_w0042`).
- **Text Preservation:** Exact recognized text (`text`) is preserved independently of any sanitized or normalized representation (`normalizedText`).
- **Confidence Semantics:** True engine-reported confidence (or `null` if the provider does not provide word-level certainty). No fake defaults.
- **Reading Order:** Sequential 0-based integer indicating position in the natural reading flow of the page.

### 4.2 Line Contract (`OcrLine`)
- Represents a coherent horizontal text run composed of ordered `OcrWord` tokens.
- Carries page association, block association, line text, and average line confidence.

### 4.3 Block Contract (`OcrBlock`)
- Classified into 7 explicit semantic block types:
  - `HEADING`: Document titles, bank headers, certificate headings.
  - `PARAGRAPH`: Standard continuous prose clauses.
  - `TABLE`: Tabular data rows, schedules, deposit breakdowns.
  - `KEY_VALUE`: Labeled attributes (e.g. `FDR No: 12345`).
  - `HEADER`: Top running headers, page numbers.
  - `FOOTER`: Regulatory disclaimers, bottom notices.
  - `UNKNOWN`: Unclassified textual regions.
- **Structural Inference Provenance (`OcrStructuralInference`):**
  Records whether the block classification was derived directly from OCR layout analysis (e.g. `TESSERACT_LAYOUT_ANALYSIS`) or inferred heuristically by geometry (`isEstimated: true`).

---

## 5. FDR Field Intelligence Contract

### 5.1 The 12 Statutory FDR Fields
The canonical contract structures the 12 fields required for institutional FDR scrutiny:

| Field Key | Type | Description |
|---|---|---|
| `fdrNumber` | `string \| null` | Instrument reference number / certificate identifier. |
| `bankName` | `string \| null` | Canonical issuing scheduled commercial bank name. |
| `branchName` | `string \| null` | Issuing branch name and locality. |
| `ifsc` | `string \| null` | 11-character RBI Indian Financial System Code. |
| `amount` | `number \| null` | Principal deposit amount in INR figures. |
| `amountInWords` | `string \| null` | Deposit amount transcribed in words. |
| `issueDate` | `string \| null` | Date of issue (normalized ISO-8601 `YYYY-MM-DD`). |
| `maturityDate` | `string \| null` | Date of maturity (normalized ISO-8601 `YYYY-MM-DD`). |
| `institutionName` | `string \| null` | Applicant educational institution or society name. |
| `tenureText` | `string \| null` | Contracted duration (e.g. `"60 Months"`). |
| `interestRate` | `number \| null` | Contracted annual interest rate (e.g. `7.25`). |
| `lienEndorsementText` | `string \| null` | AICTE / statutory lien endorsement clause. |

### 5.2 Six-Value Status Model (`OcrFieldStatus`)
To prevent conflating missing fields with formatting errors or low-certainty readings:

1. `FOUND`: Field successfully extracted with high confidence, syntax verified, and non-ambiguous evidence.
2. `LOW_CONFIDENCE`: Extracted field matches regex/heuristics, but underlying OCR character confidence is below statutory threshold ($<0.60$).
3. `NOT_FOUND`: Field was not present in the document text (never defaulted to mock values or empty strings).
4. `AMBIGUOUS`: Multiple competing non-identical values detected within the same page with equivalent confidence.
5. `CONFLICT`: Incompatible values extracted across different pages of a multi-page document (e.g. Page 1 says ₹25,00,000, Page 2 says ₹50,000).
6. `INVALID_FORMAT`: A field was located, but its content fails statutory formatting (e.g. IFSC code with invalid character structure).

### 5.3 Evidence Linkage (`OcrFieldEvidence`)
Every field candidate preserves:
- `pageNumber`: Source page index.
- `evidenceWordIds`: Array of unique `OcrWord.id` strings that formed the value.
- `boundingBox` & `normalizedBoundingBox`: Enclosing bounding box of the extracted value.
- `extractionMethod`: String identifying algorithm (`EXACT_REGEX`, `CONTEXTUAL_LABEL`, `KEY_VALUE_PROXIMITY`, etc.).
- `validationMessages`: Structured syntactic and cross-field validation rules and outcomes.

---

## 6. Error & Quality Warning Representations

### 6.1 Categorical Error Model (`OcrEngineError`)
OCR operations that fail return a structured error with explicit categorization:
- `INPUT_INVALID`: Zero-byte, empty, or corrupt input buffer.
- `UNSUPPORTED_FORMAT`: File type outside supported whitelist.
- `PDF_PARSE_FAILED`: PDF structure malformed or encrypted.
- `RASTERIZATION_FAILED`: Failure during PDF page rendering.
- `OCR_INITIALIZATION_FAILED`: WebAssembly worker failed to compile or load language data.
- `OCR_RECOGNITION_FAILED`: Engine crashed during page recognition.
- `OCR_TIMEOUT`: Recognition exceeded per-document or per-page deadline.
- `OCR_CANCELLED`: Processing aborted via `AbortSignal`.
- `RESOURCE_LIMIT_EXCEEDED`: Input exceeded page, pixel, or memory ceiling.
- `INTERNAL_ERROR`: Unhandled runtime exception.

### 6.2 Quality Warnings (`OcrQualityWarning`)
Non-fatal scan deficiencies are reported without failing the pipeline:
- `POOR_SCAN_QUALITY`
- `LOW_MEAN_CONFIDENCE`
- `ROTATED_CONTENT`
- `SPARSE_TEXT`
- `UNSUPPORTED_LANGUAGE`
- `CROPPED_MARGINS`
- `POSSIBLE_OCCLUSION`
- `HIGH_SKEW_DETECTED`
- `PARTIAL_OCR_TIMEOUT`

---

## 7. Backward Compatibility Architecture

To prevent regressions across existing API endpoints, Prisma database interactions, and UI components:
1. **`ExtractedFieldCandidate<T>` Retained:**
   Existing callers can continue reading `field`, `value`, `rawValue`, `confidence`, `sourcePage`, `supportingTextSnippet`, `boundingBox`, and `validationStatus`. The `validationStatus` union was extended to accept both legacy values (`"CANDIDATE" | "AMBIGUOUS" | "NOT_FOUND"`) and new canonical statuses (`"FOUND" | "LOW_CONFIDENCE" | "CONFLICT" | "INVALID_FORMAT"`).
2. **`DocumentOcrExtractionResultDto` Retained:**
   All 24 original properties remain intact. Optional hierarchical properties (`documentResult`, `hierarchy`, `pages`, `lines`, `blocks`) were added to allow progressive migration in Stage I without schema disruptions.
3. **Database Schema Parity:**
   `prisma/schema.prisma` stores `rawExtractionJson` and `provenanceJson`. The new hierarchical model serializes cleanly into `rawExtractionJson` without modifying database columns or requiring migrations against PostgreSQL.

---

## 8. Validation Utility Functions

The following validation functions in [`src/lib/fdr/types.ts`](file:///C:/Users/Kishore/OneDrive/Desktop/SIH%202026/src/lib/fdr/types.ts) enforce schema integrity at runtime without external dependencies:

| Function | Validation Scope |
|---|---|
| `validateOcrBoundingBox(box)` | Checks coordinate finiteness, positive source dimensions, valid `x1 >= x0, y1 >= y0`, and valid `coordinateSpace`. |
| `validateOcrNormalizedBoundingBox(box)` | Checks that all normalized bounds fall within $[0.0, 1.0]$ and $x_{1\text{Norm}} \ge x_{0\text{Norm}}, y_{1\text{Norm}} \ge y_{0\text{Norm}}$. |
| `normalizeBoundingBox(box)` | Safely converts pixel/point coordinates to normalized $[0, 1]$ coordinates clamped to 6 decimal places. |
| `denormalizeBoundingBox(normBox, targetW, targetH)` | Converts normalized bounds back to pixel or point dimensions. |
| `validateOcrWord(word)` | Verifies non-empty ID, text, integer `pageNumber >= 1`, integer `readingOrder >= 0`, valid recognition source, and valid optional bbox. |
| `validateOcrLine(line)` | Verifies non-empty ID, line text, child words array, and line-level coordinates. |
| `validateOcrBlock(block)` | Verifies block ID, recognized block type enum, child lines, and structural inference provenance. |
| `validateOcrPage(page)` | Verifies page index, positive dimensions, valid rotation ($0, 90, 180, 270$), and arrays of blocks, lines, and words. |
| `validateOcrFieldCandidate(candidate)` | Verifies non-empty field name, valid status enum, page number, and evidence fields. |
| `validateOcrDocumentResult(result)` | Verifies top-level document result metadata, status, and page collections. |

---

## 9. Future Integration Roadmap (Stages C through K)

- **Stage C (OCR Engine):** Populate hierarchical `OcrDocumentResult` directly from Tesseract.js WASM `result.data.blocks -> paragraphs -> lines -> words`.
- **Stage D (Hybrid Pipeline):** Map born-digital vector text into the same line and block hierarchy with normalized bounds.
- **Stage F (Worker Pool):** Return typed `OcrEngineError` on timeouts or memory limits.
- **Stage G (Field Extractor):** Populate `OcrStandardFields` with `evidenceWordIds` and the 6-value status model.
- **Stage I (API & UI):** Expose hierarchical JSON from `/api/fdr/[fdrId]/documents/[documentId]/ocr` and consume normalized coordinates in `ForensicDocumentViewer.tsx`.
