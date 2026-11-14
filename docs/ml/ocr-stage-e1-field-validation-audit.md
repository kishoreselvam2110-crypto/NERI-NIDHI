# FDR Guardian AI — Stage E.1 Read-Only Architecture Audit
## Field-Level Extraction Validation & Evidence Traceability
**Project:** FDR Guardian AI — Statutory Security Deposit / FDR Verification Portal  
**Problem Statement:** SIH 2026 | SIH26265  
**Workspace:** `C:\Users\Kishore\OneDrive\Desktop\SIH 2026`  
**Branch:** `feature/fdr-ocr-ml`  
**Baseline Commit:** `fdac6a00b35ff0326a1a33a655a8ed62c413e988`  
**Milestone:** Stage E.1 Read-Only Architecture Audit  
**Author:** Senior OCR/Document AI & Security Software Engineer  
**Date:** November 2026  

---

## 1. Executive Summary

### 1.1 Overall Readiness Verdict
- **Stage E.2 Implementation Planning Readiness:** **READY FOR PLANNING**. The architecture, contracts, pipeline stages, and test harnesses established in Stages B, C, and D provide a solid foundation for field candidate extraction and evidence traceability.
- **Production Release Readiness of Field Extraction & Evidence Traceability:** **NOT READY FOR PRODUCTION**. Severe gaps exist at the field-evidence boundary: extracted field candidates are currently disconnected from word identifiers, normalized bounding boxes are unpopulated, UI components inject fabricated demonstration bounding boxes when database records lack word geometry, and database persistence silently converts unavailable/null confidence scores to `0.0`.

### 1.2 Summary of Verified Implementation
1. **Canonical Structural Hierarchy:** `OcrDocumentResult`, `OcrPage`, `OcrBlock`, `OcrLine`, and `OcrWord` models are fully defined in `src/lib/fdr/types.ts` and constructed in `src/lib/fdr/ocrStructureBuilder.ts`.
2. **Multi-Page Hybrid PDF Processing:** `src/lib/fdr/pdfRasterizer.ts` and `src/lib/fdr/ocrEngine.ts` reliably process multi-page documents containing born-digital native text (`PDF_TEXT`), scanned raster pages (`RASTER_OCR`), or mixed pages, with deterministic page ordering and isolated page failure handling.
3. **Null Confidence Semantics:** The core pipeline accurately distinguishes between measured OCR confidence (from Tesseract) and unmeasured native PDF text extraction, setting `confidenceScore: null` for pure native extractions.
4. **Risk Engine Decoupling:** `src/lib/fdr/riskEngine.ts` maintains strict separation between optical scanning clarity (`TARGET_SCAN_QUALITY`) and banking authenticity verification (`bankVerificationProvider.ts`). OCR quality is never conflated with fraud.
5. **Deterministic Spatial Identifiers:** Hierarchy builder generates unique IDs (`doc_hybrid`, `p1`, `p1_b0001`, `p1_l0001`, `p1_w0001`) with bounding box geometry across pixel and normalized spaces.

### 1.3 Summary of Incomplete and Broken Areas
1. **Missing Source File:** Documentation and specifications repeatedly reference `src/lib/fdr/ocrIntelligence.ts`, but this file **does not exist** in the repository. All field extraction regexes and discrepancy checks are located in `src/lib/fdr/ocrEngine.ts` (lines 595–1310).
2. **Evidence Word ID Disconnection:** During pipeline handoff in `ocrEngine.ts`, word IDs are stripped when converting `OcrWord` into `RawOcrOutput["words"]`. Consequently, `extractCandidateFieldsFromText` and `findFieldBoundingBox` cannot attach `evidenceWordIds` to `OcrFieldCandidate`.
3. **Missing Normalized Bounding Boxes:** `OcrFieldCandidate.normalizedBoundingBox` is never computed or populated during candidate extraction; only pixel coordinates are generated.
4. **Hierarchy Field Candidates Skeleton Disconnect:** In `ocrStructureBuilder.ts`, `hierarchy.fieldCandidates` is initialized as empty placeholders (`buildEmptyStandardFields(1)`). Extracted candidates are attached to legacy `result.candidates` but are never reconciled into `result.hierarchy.fieldCandidates`.
5. **Database Serialization Flaw (Null Confidence Destruction):** `DocumentExtraction.confidenceScore` in `prisma/schema.prisma` is defined as non-nullable `Float @default(0.0)`. In `ocrEngine.ts`, `persistDocumentExtraction` executes `result.confidenceScore ?? 0.0`. Upon reading back from the database via `GET /api/fdr/[fdrId]/documents/[documentId]/ocr/route.ts`, `confidenceScore` is returned as `0.0`, destroying null-confidence semantics.
6. **Loss of Hierarchy on Database Retrieval:** `GET /api/fdr/.../ocr/route.ts` reconstructs only flat fields from `DocumentExtraction.extractedFields`. It does not persist or reconstruct `hierarchy`, `pages`, `blocks`, `lines`, or `words`.
7. **Fabricated Demonstration Bounding Boxes in UI:** `src/components/fdr/ForensicDocumentViewer.tsx` (lines 203–272) injects hardcoded fake bounding boxes (`box-bank`, `box-fdr-no`, `box-principal`, `box-lien`, `box-seal`, `box-signature`) with fabricated confidence percentages (`99.1%`, `98.4%`, `98.8%`, `96.8%`, `94.2%`, `91.5%`) whenever `document.extractedData.words` is empty.
8. **Primitive Validation Rules:** Discrepancy checks in `ocrEngine.ts` are hardcoded to only 3 banks (SBI, HDFC, ICICI) and 5 amount values (35L, 25L, 50L, 1Cr, 10L). No general Indian currency words-to-number parser or date ambiguity validator exists.

### 1.4 Unverified External Dependencies
1. **Live PostgreSQL Persistence:** Supabase PostgreSQL instance is unreachable in the sandboxed local development environment (`DATABASE_UNAVAILABLE`).
2. **External Bank Verification Gateway:** Sandbox gateway endpoint is `NOT_CONFIGURED` / unreachable offline.
3. **Real Confidential FDR Documents:** In compliance with SIH26265 data governance, synthetic ML models and fixtures remain quarantined, and no confidential bank FDR documents are accessed.

---

## 2. Architecture Map

The diagram below details the concrete, audited code path from incoming document buffer to the reviewer-facing UI components:

```
[Incoming Document Buffer] (PDF / Image)
            │
            ▼
┌────────────────────────────────────────────────────────────────────────┐
│ Entry Point: processDocumentOcr()                                     │
│ File: src/lib/fdr/ocrEngine.ts (Line 1424)                             │
└────────────────────────────────────────────────────────────────────────┘
            │
            ├──────────────────────────────────────┬─────────────────────────────────────┐
            │ (application/pdf)                    │ (image/png, image/jpeg, etc.)       │
            ▼                                      ▼                                     │
┌────────────────────────────────────────┐ ┌────────────────────────────────────────┐    │
│ Multi-Page Router:                     │ │ Single Image Engine:                   │    │
│ extractPdfTextAndOcr()                 │ │ recognizeBuffer()                      │    │
│ File: src/lib/fdr/ocrEngine.ts:1312    │ │ File: src/lib/fdr/ocrEngine.ts:411     │    │
└────────────────────────────────────────┘ └────────────────────────────────────────┘    │
            │                                      │                                     │
            ▼                                      ▼                                     │
┌────────────────────────────────────────┐ ┌────────────────────────────────────────┐    │
│ Multi-Page Hybrid Pipeline:            │ │ Tesseract Worker Pool:                 │    │
│ rasterizeAndOcrPdfMultiPage()          │ │ worker.recognize()                     │    │
│ File: src/lib/fdr/pdfRasterizer.ts:438 │ │ Tesseract.js v7.0.0                    │    │
│                                        │ └────────────────────────────────────────┘    │
│ - Native Text:                         │                 │                             │
│   extractNativeTextFromPdf():219       │                 │                             │
│ - Raster Render:                       │                 │                             │
│   renderPdfPageToImage():324           │                 │                             │
│ - Hybrid Decision:                     │                 │                             │
│   meetsNativeThreshold():492           │                 │                             │
└────────────────────────────────────────┘                 │                             │
            │                                              │                             │
            ├──────────────────────────────────────────────┘                             │
            ▼                                                                            │
┌────────────────────────────────────────────────────────────────────────┐               │
│ Structural Hierarchy Assembly:                                         │               │
│ File: src/lib/fdr/ocrStructureBuilder.ts                               │               │
│ - buildPageFromNativeWords():670     (PDF_TEXT, conf = null)           │               │
│ - buildPageFromTesseractResult():447 (RASTER_OCR, measured conf)       │               │
│ - buildMultiPageHybridDocumentResult():880                             │               │
│   (Emits OcrDocumentResult with OcrPage, OcrBlock, OcrLine, OcrWord)   │               │
└────────────────────────────────────────────────────────────────────────┘               │
            │                                                                            │
            ▼                                                                            │
┌────────────────────────────────────────────────────────────────────────┐               │
│ Field Candidate Extraction & Spatial Search:                           │               │
│ File: src/lib/fdr/ocrEngine.ts                                         │               │
│ - extractCandidateFieldsFromText():595                                 │               │
│   [Regex patterns for 12 FDR fields]                                   │               │
│ - findFieldBoundingBox():542                                           │               │
│   [Scans words to compute pixel bounding box]                          │               │
│ - performDiscrepancyChecks():887                                       │               │
│   [Checks amount, dates, bank consistency]                             │               │
│                                                                        │               │
│ CRITICAL GAP:                                                          │               │
│ - Words passed lack IDs -> evidenceWordIds is undefined                │               │
│ - normalizedBoundingBox is never computed                              │               │
│ - Candidates saved in result.candidates, NOT in hierarchy              │               │
└────────────────────────────────────────────────────────────────────────┘               │
            │                                                                            │
            ├────────────────────────────────────────────────────────────────────────────┤
            ▼                                                                            ▼
┌────────────────────────────────────────┐ ┌─────────────────────────────────────────────────────┐
│ Persistence Boundary:                  │ │ API Route Boundary:                                 │
│ persistDocumentExtraction()            │ │ POST /api/fdr/[fdrId]/documents/[documentId]/ocr    │
│ File: src/lib/fdr/ocrEngine.ts:1618    │ │ GET  /api/fdr/[fdrId]/documents/[documentId]/ocr    │
│ Target: Prisma DocumentExtraction      │ │ File: src/app/api/fdr/.../ocr/route.ts              │
│                                        │ │                                                     │
│ CRITICAL GAP:                          │ │ CRITICAL GAP:                                       │
│ - confidenceScore: null -> 0.0         │ │ - GET route returns flat fields; fails to           │
│ - hierarchy/words NOT saved to DB      │ │   reconstruct hierarchy, pages, or word geometry    │
└────────────────────────────────────────┘ └─────────────────────────────────────────────────────┘
                                                                    │
                                                                    ▼
                                           ┌─────────────────────────────────────────────────────┐
                                           │ Reviewer UI Presentation:                           │
                                           │ - ForensicDocumentViewer.tsx                        │
                                           │ - EvidenceDiscrepancyWorkbench.tsx                  │
                                           │ - ForensicEvidenceCard.tsx                          │
                                           │                                                     │
                                           │ CRITICAL GAP:                                       │
                                           │ - Injects 6 fake hardcoded bounding boxes and       │
                                           │   fabricated confidences (99.1%, 98.4%, etc.)       │
                                           │   when word coordinates are missing                 │
                                           └─────────────────────────────────────────────────────┘
```

---

## 3. Twelve-Field Audit Matrix

The following matrix documents the exact extraction, validation, confidence, and evidence traceability implementation for each of the 12 standard FDR fields in `src/lib/fdr/ocrEngine.ts`:

| # | Field Name | Extraction Source & Method | Candidate Generation | Validation Logic | Provenance Tracking | Confidence Handling | Evidence Traceability | Known Limitations & Gaps |
|---|---|---|---|---|---|---|---|---|
| 1 | `fdrNumber` | Regex scan on full text (`ocrEngine.ts:608-616`): `(?:FDR\|FD\|A\/C\|Account\|Deposit)[\s\w\/.:#-]*?([A-Z0-9\/-]{6,25})` | First match only; regex match terminates loop (`break`). | Basic regex check: length between 6 and 25 characters, alphanumeric. | Unspecified; inherits document-level provenance. | Unmeasured; assigned document-level OCR confidence score. | Pixel box from `findFieldBoundingBox`; `evidenceWordIds` is `undefined`. | Drops competing FDR numbers; prone to capturing deposit account prefixes or transaction IDs. |
| 2 | `bankName` | Regex scan (`ocrEngine.ts:620-629`): Matches keywords for State Bank of India, HDFC, ICICI, Punjab National Bank, Bank of Baroda, Canara, Axis, Union Bank. | First match only; sets normalized bank name (`STATE_BANK_OF_INDIA`, etc.). | Known bank whitelist matching. | Inferred from text match. | Unmeasured; assigned document-level OCR confidence. | Pixel box from matching word span; `evidenceWordIds` is `undefined`. | Limited to 8 pre-programmed banks; fails on regional rural banks or co-operative banks. |
| 3 | `branchName` | Regex scan (`ocrEngine.ts:633-640`): `(?:Branch\|Br\.)[\s:]*([A-Za-z0-9\s,.-]{3,35})(?:\n\|\r\|IFSC\|Pin\|Tel\|$)` | First match only; stripped of trailing punctuation. | Non-empty string check; length 3-35 characters. | Inferred from text match. | Unmeasured; assigned document-level OCR confidence. | Pixel box from matching word span; `evidenceWordIds` is `undefined`. | Frequently over-captures multi-line address text or halts prematurely at special characters. |
| 4 | `ifsc` | Regex scan (`ocrEngine.ts:644-651`): `[A-Z]{4}0[A-Z0-9]{6}` (standard RBI IFSC pattern). | First match only; uppercased. | Standard RBI 11-character format check (`^[A-Z]{4}0[A-Z0-9]{6}$`). | Inferred from text match. | Unmeasured; assigned document-level OCR confidence. | Pixel box from matching word span; `evidenceWordIds` is `undefined`. | Does not validate bank code prefix against extracted `bankName`; does not check RBI branch directory. |
| 5 | `amount` | Regex scan (`ocrEngine.ts:655-674`): `(?:Rs\.?\|INR\|₹\|Amount[\s:]*Rs\.?)[\s]*([\d,]+(?:\.\d{2})?)` | First match only; strips commas and parses float. | Numerical parse check; checks consistency against `amountInWords` in discrepancy checks. | Inferred from text match. | Unmeasured; assigned document-level OCR confidence. | Pixel box from matching word span; `evidenceWordIds` is `undefined`. | Indian comma grouping (`1,00,000.00`) is stripped; potential confusion with maturity amount. |
| 6 | `amountInWords` | Regex scan (`ocrEngine.ts:678-687`): `(?:Rupees\|words[\s:]*)[\s]*([A-Za-z\s]+(?:Only\|Lakh\|Crore\|Thousand\|Hundred))` | First match only; trimmed string. | Discrepancy checks compare against 5 hardcoded amounts (35L, 25L, 50L, 1Cr, 10L). | Inferred from text match. | Unmeasured; assigned document-level OCR confidence. | Pixel box from matching word span; `evidenceWordIds` is `undefined`. | No general words-to-number parser; fails validation on amounts other than the 5 hardcoded presets. |
| 7 | `issueDate` | Regex scan (`ocrEngine.ts:691-705`): `(?:Date of Issue\|Issue Date\|Dated?[\s:]*)[\s]*(\d{1,2}[\/-]\d{1,2}[\/-]\d{2,4})` | First match only; regex match terminates loop. | Parsed with `new Date()`; checked in discrepancy rules for validity. | Inferred from text match. | Unmeasured; assigned document-level OCR confidence. | Pixel box from matching word span; `evidenceWordIds` is `undefined`. | DD/MM/YYYY vs MM/DD/YYYY ambiguity unresolved; `new Date()` parses ambiguous dates inconsistently. |
| 8 | `maturityDate` | Regex scan (`ocrEngine.ts:709-723`): `(?:Maturity Date\|Due Date\|Date of Maturity)[\s:]*(\d{1,2}[\/-]\d{1,2}[\/-]\d{2,4})` | First match only; regex match terminates loop. | Parsed with `new Date()`; compared against `issueDate` (`maturityDate > issueDate`). | Inferred from text match. | Unmeasured; assigned document-level OCR confidence. | Pixel box from matching word span; `evidenceWordIds` is `undefined`. | Fails when maturity date is expressed as tenure (e.g., "36 months from issue"). |
| 9 | `institutionName` | Regex scan (`ocrEngine.ts:727-738`): Matches government/court/department names (PWD, Irrigation, Court, Commissioner, etc.). | First match only. | Substring match against known beneficiary institutions. | Inferred from text match. | Unmeasured; assigned document-level OCR confidence. | Pixel box from matching word span; `evidenceWordIds` is `undefined`. | Hardcoded to specific department names; fails on private entities, municipalities, or contractors. |
| 10 | `tenureText` | Regex scan (`ocrEngine.ts:742-751`): `(?:Period\|Tenure\|Term)[\s:]*([\d]+\s*(?:Months?\|Years?\|Days?))` | First match only. | Regex structural format validation. | Inferred from text match. | Unmeasured; assigned document-level OCR confidence. | Pixel box from matching word span; `evidenceWordIds` is `undefined`. | Fails to parse complex compound tenures (e.g., "1 Year 3 Months 15 Days"). |
| 11 | `interestRate` | Regex scan (`ocrEngine.ts:755-764`): `(?:Rate\|Interest\|ROI|@)[\s:]*([\d]+(?:\.[\d]+)?)\s*%` | First match only; parsed to float. | Floating-point range check (typically 0% to 15%). | Inferred from text match. | Unmeasured; assigned document-level OCR confidence. | Pixel box from matching word span; `evidenceWordIds` is `undefined`. | Can capture penalty interest rates or TDS percentages instead of contracted deposit ROI. |
| 12 | `lienEndorsementText` | Regex scan (`ocrEngine.ts:768-780`): Matches phrases containing "Lien", "Hypothecated", "In favour of", "Pledged to". | First match only; captures surrounding clause up to 100 characters. | Keyword presence check. | Inferred from text match. | Unmeasured; assigned document-level OCR confidence. | Pixel box from matching word span; `evidenceWordIds` is `undefined`. | Captures partial clauses; does not extract lien holder entity or authority reference separately. |

---

## 4. Confidence Integrity Findings

### 4.1 Native PDF Text vs. Raster OCR Distinction
The Stage D implementation established clean distinctions between optical recognition and digital text extraction:
- **Native PDF Text (`PDF_TEXT`):** When extracted natively via `pdfjs-dist` in `src/lib/fdr/pdfRasterizer.ts`, native words are assembled by `buildPageFromNativeWords` with `confidence: null`. Page-level confidence is `null`, and the document-level `confidenceScore` is `null`.
- **Raster OCR (`RASTER_OCR`):** When rendered and processed via Tesseract.js, word confidence reflects the actual engine measurement ($0.0 \le c \le 1.0$).
- **Mixed Documents (`HYBRID`):** Pages each retain their specific `pipelineMode` and confidence. The document aggregation in `buildMultiPageHybridDocumentResult` (`ocrStructureBuilder.ts:1062-1082`) computes the average confidence **only over words where `confidence !== null`**. If all words are native, document confidence is `null`.

### 4.2 Database Serialization Flaw (Null Confidence Destruction)
A critical flaw exists at the database interface:
1. In `prisma/schema.prisma` (line 249):
   ```prisma
   confidenceScore Float @default(0.0)
   ```
   `confidenceScore` is a non-nullable Float with a default of `0.0`.
2. In `src/lib/fdr/ocrEngine.ts` (lines 1630, 1651):
   ```typescript
   confidenceScore: result.confidenceScore ?? 0.0,
   ```
   When `result.confidenceScore` is `null` (representing pure born-digital PDF extraction), it is coerced to `0.0`.
3. In `src/app/api/fdr/[fdrId]/documents/[documentId]/ocr/route.ts` (line 89):
   ```typescript
   confidenceScore: ext.confidenceScore,
   ```
   Reading from the database returns `confidenceScore: 0.0`.
4. **Impact:** The UI and downstream consumers interpret `0.0` as a failed OCR scan or completely illegible text rather than a perfect native PDF extraction. This completely breaks the Stage D confidence integrity contract upon persistence.

---

## 5. Evidence Traceability Findings

### 5.1 Stripping of Word Identifiers in Pipeline
In `src/lib/fdr/ocrEngine.ts` (lines 1391–1401), the multi-page hybrid result is flattened to provide legacy `RawOcrOutput`:
```typescript
// Flatten multi-page hierarchy for legacy consumers
const flattenedWords = hybridResult.hierarchy.pages.flatMap((p) =>
  p.words.map((w) => ({
    text: w.text,
    confidence: w.confidence ?? 0,
    bbox: {
      x0: w.boundingBox.x0,
      y0: w.boundingBox.y0,
      x1: w.boundingBox.x1,
      y1: w.boundingBox.y1,
    },
  }))
);
```
**Finding:** The canonical word ID (`w.id`, e.g., `p1_w0042`) is omitted from the mapped object. When `findFieldBoundingBox` is invoked, it operates on objects that have no `id`. As a result:
- `OcrFieldCandidate.evidenceWordIds` is never assigned and remains `undefined`.
- The reviewer UI cannot highlight the exact source words that produced a field.

### 5.2 Missing Normalized Bounding Boxes
The canonical schema `OcrFieldCandidate` in `src/lib/fdr/types.ts` defines:
```typescript
export interface OcrFieldCandidate {
  // ...
  boundingBox?: OcrBoundingBox;
  normalizedBoundingBox?: OcrNormalizedBoundingBox;
}
```
In `extractCandidateFieldsFromText`, only pixel `boundingBox` is computed from matching words. `normalizedBoundingBox` is never populated. For responsive web viewers or multi-DPI displays, raw pixel coordinates without page dimensions result in misplaced bounding box overlays.

### 5.3 Hierarchy `fieldCandidates` Skeleton Disconnection
In `src/lib/fdr/ocrStructureBuilder.ts` (lines 1116–1120):
```typescript
fieldCandidates: buildEmptyStandardFields(
  pages.length > 0 ? pages[0].pageNumber : 1
),
```
`buildMultiPageHybridDocumentResult` initializes `hierarchy.fieldCandidates` with 12 empty fields (`status: "NOT_FOUND"`, `value: null`). Meanwhile, in `ocrEngine.ts:1536`, `result.candidates` is assigned the extracted dictionary. However, `result.hierarchy.fieldCandidates` is **never updated** with these candidates! As a consequence, code that consumes `hierarchy.fieldCandidates` sees zero extracted fields.

### 5.4 Fabricated Demonstration Bounding Boxes in UI
In `src/components/fdr/ForensicDocumentViewer.tsx` (lines 203–272):
```typescript
// Fallback demo boxes if no OCR words available
const demoBoxes = [
  { id: 'box-bank', label: 'Bank Name: State Bank of India', confidence: 0.991, ... },
  { id: 'box-fdr-no', label: 'FDR No: 39821457890', confidence: 0.984, ... },
  { id: 'box-principal', label: 'Principal: ₹50,00,000', confidence: 0.988, ... },
  { id: 'box-lien', label: 'Lien: Exec. Engineer, PWD Division I', confidence: 0.968, ... },
  { id: 'box-seal', label: 'Bank Seal & Stamp', confidence: 0.942, ... },
  { id: 'box-signature', label: 'Authorized Signatures (2)', confidence: 0.915, ... },
];
```
Whenever a document is retrieved from the database (which lacks word-level bounding boxes), the viewer displays completely fictitious bounding boxes with fabricated confidence values (e.g., `99.1%`, `98.8%`). This violates the SIH26265 core mandate against synthetic/fabricated forensic evidence.

---

## 6. API and Persistence Findings

### 6.1 Database Persistence Analysis (`prisma/schema.prisma`)
The `DocumentExtraction` model stores:
- `id`, `fdrId`, `documentId`
- `engineName`, `engineVersion`
- `confidenceScore` (`Float @default(0.0)` — Flawed: cannot store `null`)
- `extractedFields` (`Json` — Stores key-value map of candidates)
- `discrepancies` (`Json` — Stores discrepancy check results)
- `processingDurationMs` (`Int`)
- `sha256Hash` (`String?`)
- `status` (`String @default("COMPLETED")`)

### 6.2 API Route Implementation (`src/app/api/fdr/.../ocr/route.ts`)
1. **POST Endpoint (`/ocr`):**
   - Retrieves document file from disk or payload.
   - Executes `processDocumentOcr()`.
   - Persists extraction to Prisma via `persistDocumentExtraction()`.
   - Returns full in-memory `resultDto` containing `hierarchy` and `documentResult`.
2. **GET Endpoint (`/ocr`):**
   - Queries `prisma.documentExtraction.findUnique()`.
   - Builds `resultDto` from database columns.
   - **Severe Limitation:** Because `DocumentExtraction` only stores `extractedFields` (JSON) and does not store the hierarchy or word list, the GET endpoint returns:
     - `pageCount: 1` (hardcoded).
     - Missing `hierarchy`.
     - Missing `documentResult`.
     - Missing `pages`, `words`, `lines`, `blocks`.
     - Missing `nativeText`, `ocrText`, `pageDetails`.
   - When a user refreshes the page or reopens an FDR, all word geometry is lost, triggering the UI fallback to fake demo boxes.

---

## 7. Risk Engine Separation Findings

Inspection of `src/lib/fdr/riskEngine.ts` confirms clean architectural boundaries:
1. **OCR Clarity Decoupled from Authenticity:**
   - Lines 318–342 map OCR confidence directly to `TARGET_SCAN_QUALITY`.
   - A low OCR confidence score flags poor document legibility or low resolution, triggering a document re-upload request (`BLURRY_SCAN_DETECTED`).
   - It is **never** scored as fraud or forgery.
2. **Bank Verification Decoupled from OCR:**
   - FDR authenticity is determined exclusively by `bankVerificationProvider.ts` (API response from the issuing bank).
   - If bank verification is unavailable or timed out, the status is set to `GATEWAY_TIMEOUT` or `MANUAL_VERIFICATION_REQUIRED`, not `COUNTERFEIT`.
3. **No Quarantined ML Models Loaded:**
   - In accordance with Stage A & D governance, no synthetic ML models or unverified heuristic classifiers are loaded or executed in `riskEngine.ts`.

---

## 8. Test Coverage Matrix

The following matrix cross-references the required adversarial scenarios against the existing test suite:

| Adversarial Scenario | Existing Test File & Suite | Coverage Status | Test Result | Gap / Limitation |
|---|---|---|---|---|
| All 12 FDR fields extracted | `src/lib/fdr/__tests__/ocrEngine.test.ts` | Partial | PASS | Tests single synthetic text block; does not test real multi-page bank layouts. |
| Missing field handling | `src/lib/fdr/__tests__/ocrTypes.test.ts` | Covered | PASS | Verifies `buildEmptyStandardFields` outputs `NOT_FOUND` for all 12 fields. |
| Multiple candidate detection | None | **Missing** | N/A | Current regex loop breaks on first match (`break;`); cannot capture multiple candidates. |
| Conflicting candidate resolution | `src/lib/fdr/__tests__/ocrEngine.test.ts` (discrepancy) | Partial | PASS | Discrepancy checks flag mismatch between words and figures for 5 preset amounts. |
| Evidence word ID resolution | None | **Missing** | N/A | Word IDs are stripped in pipeline; no test verifies resolving field to `evidenceWordIds`. |
| Page-level provenance | `src/lib/fdr/__tests__/ocrMultiPagePipeline.test.ts` | Covered | PASS | Verifies page numbering, rotation, and dimensions across multi-page fixtures. |
| Null confidence preservation | `src/lib/fdr/__tests__/ocrStructureBuilder.test.ts` | Covered (Unit) | PASS | Verifies `PDF_TEXT` words and page have `confidence: null`. Database conversion to `0.0` is untested. |
| Mixed native/raster confidence | `src/lib/fdr/__tests__/ocrStructureBuilder.test.ts` | Covered | PASS | Verifies average confidence is computed only over non-null OCR words. |
| Invalid coordinate handling | `src/lib/fdr/__tests__/ocrStructureBuilder.test.ts` | Covered | PASS | Verifies clamped coordinates ($x0 \ge 0, x1 \le width$). |
| Rotated-page evidence | `src/lib/fdr/__tests__/ocrMultiPagePipeline.test.ts` | Covered | PASS | Verifies 90, 180, 270 degree rotation metadata. |
| Cross-page discrepancies | None | **Missing** | N/A | No test checks if amount on page 1 conflicts with amount on page 2. |
| Amount parsing & commas | `src/lib/fdr/__tests__/ocrEngine.test.ts` | Partial | PASS | Tests standard comma stripping; lacks tests for Indian lakh/crore formats (`12,34,567.89`). |
| Amount-in-words discrepancy | `src/lib/fdr/__tests__/ocrEngine.test.ts` | Covered (Narrow) | PASS | Tests discrepancy detection for 35 Lakh vs 50 Lakh. Fails on unlisted denominations. |
| Ambiguous dates (DD/MM vs MM/DD) | None | **Missing** | N/A | Current regex and parser treat `05/06/2024` without locale ambiguity detection. |
| Invalid IFSC format | `src/lib/fdr/__tests__/ocrEngine.test.ts` | Covered | PASS | Regex requires 4 letters, zero, 6 alphanumeric chars. |
| Missing source geometry | `src/lib/fdr/__tests__/ocrStructureBuilder.test.ts` | Covered | PASS | Verifies default zero bounding box fallback. |
| API DTO serialization | None | **Missing** | N/A | No automated test tests `route.ts` GET serialization and deserialization of hierarchy. |
| UI evidence navigation | None | **Missing** | N/A | UI component tests rely on static rendering; do not test word bounding box interaction. |
| Partial/failed document handling | `src/lib/fdr/__tests__/ocrMultiPagePipeline.test.ts` | Covered | PASS | Verifies document result returns `PARTIAL_SUCCESS` when individual pages fail. |

---

## 9. Findings and Severity Classification

### 9.1 Summary of Findings by Severity
- **CRITICAL:** 2
- **HIGH:** 4
- **MEDIUM:** 3
- **LOW:** 1
- **INFORMATIONAL:** 2
- **Total Verified Findings:** 12

---

### Finding CRITICAL-01: Fabricated Demonstration Bounding Boxes and Confidence Scores in Reviewer UI
- **Location:** `src/components/fdr/ForensicDocumentViewer.tsx` (lines 203–272).
- **Code Evidence:**
  ```typescript
  const demoBoxes = [
    { id: 'box-bank', label: 'Bank Name: State Bank of India', confidence: 0.991, x0Norm: 0.08, y0Norm: 0.04, ... },
    { id: 'box-fdr-no', label: 'FDR No: 39821457890', confidence: 0.984, x0Norm: 0.58, y0Norm: 0.08, ... },
    { id: 'box-principal', label: 'Principal: ₹50,00,000', confidence: 0.988, x0Norm: 0.08, y0Norm: 0.28, ... },
    { id: 'box-lien', label: 'Lien: Exec. Engineer, PWD Division I', confidence: 0.968, x0Norm: 0.08, y0Norm: 0.56, ... },
    { id: 'box-seal', label: 'Bank Seal & Stamp', confidence: 0.942, x0Norm: 0.62, y0Norm: 0.72, ... },
    { id: 'box-signature', label: 'Authorized Signatures (2)', confidence: 0.915, x0Norm: 0.60, y0Norm: 0.84, ... },
  ];
  ```
- **Impact:** When a user reviews an extracted FDR loaded from the database, the viewer displays fake boxes and invented confidence percentages (`99.1%`, `98.4%`). This directly violates SIH26265 anti-fabrication guidelines and can mislead government audit officers.
- **Remediation:** Remove `demoBoxes` completely. If OCR geometry is absent, display a clear, honest UI banner: *"Field bounding box coordinates unavailable for this extraction"* and render the raw extracted text instead.

---

### Finding CRITICAL-02: Database Schema and Persistence Destroys Null Confidence Semantics
- **Location:** `prisma/schema.prisma` (line 249) and `src/lib/fdr/ocrEngine.ts` (lines 1630, 1651).
- **Code Evidence:**
  ```prisma
  // prisma/schema.prisma:249
  confidenceScore Float @default(0.0)
  ```
  ```typescript
  // src/lib/fdr/ocrEngine.ts:1630
  confidenceScore: result.confidenceScore ?? 0.0,
  ```
- **Impact:** Born-digital native PDF extractions have `confidenceScore: null` (indicating unmeasured OCR confidence). Upon persisting to the database, `null` is coerced to `0.0`. Upon reading via the API, the document appears as a total OCR failure ($0.0\%$), misrepresenting the document's true quality.
- **Remediation:** In Stage E.2 / database migration, alter `confidenceScore` in `DocumentExtraction` to `Float?` (nullable). Update `persistDocumentExtraction` to preserve `null`.

---

### Finding HIGH-01: Word Identifier Stripping Eliminates Field Evidence Traceability
- **Location:** `src/lib/fdr/ocrEngine.ts` (lines 1391–1401).
- **Code Evidence:**
  ```typescript
  const flattenedWords = hybridResult.hierarchy.pages.flatMap((p) =>
    p.words.map((w) => ({
      text: w.text,
      confidence: w.confidence ?? 0,
      bbox: { x0: w.boundingBox.x0, y0: w.boundingBox.y0, x1: w.boundingBox.x1, y1: w.boundingBox.y1 },
    }))
  );
  ```
- **Impact:** Word records in `flattenedWords` lack the `id` property (`w.id`). When `findFieldBoundingBox` matches candidate text to words, it cannot populate `OcrFieldCandidate.evidenceWordIds`. Reviewers cannot trace which specific words formed a field.
- **Remediation:** Include `id: w.id` in `flattenedWords` and update `findFieldBoundingBox` to return `matchingWordIds: string[]`. Populate `candidate.evidenceWordIds = matchingWordIds`.

---

### Finding HIGH-02: `hierarchy.fieldCandidates` Remains Empty Placeholder in Final Result
- **Location:** `src/lib/fdr/ocrStructureBuilder.ts` (lines 1116–1120) and `src/lib/fdr/ocrEngine.ts` (line 1536).
- **Code Evidence:**
  ```typescript
  // ocrStructureBuilder.ts:1116
  fieldCandidates: buildEmptyStandardFields(pages.length > 0 ? pages[0].pageNumber : 1),
  ```
  `ocrEngine.ts` assigns `result.candidates = candidates`, but never maps `candidates` back into `result.hierarchy.fieldCandidates`.
- **Impact:** Any component or consumer navigating `result.hierarchy.fieldCandidates` finds all 12 fields set to `status: "NOT_FOUND"` and `value: null`.
- **Remediation:** Synchronize `result.candidates` into `result.hierarchy.fieldCandidates` before returning `OcrExecutionResult`.

---

### Finding HIGH-03: API Route Fails to Reconstruct OCR Hierarchy on Database Read
- **Location:** `src/app/api/fdr/[fdrId]/documents/[documentId]/ocr/route.ts` (lines 80–100).
- **Code Evidence:**
  ```typescript
  const resultDto = {
    documentId: ext.documentId,
    fdrId: ext.fdrId,
    status: ext.status,
    confidenceScore: ext.confidenceScore,
    pageCount: 1, // Hardcoded!
    candidates: ext.extractedFields as Record<string, unknown>,
    discrepancies: ext.discrepancies as unknown[],
    // Hierarchy, pages, words, lines are completely missing!
  };
  ```
- **Impact:** On page reload or fresh query, the frontend receives no hierarchy, no page list, and no word geometry, causing the UI to fall back to the fabricated demo boxes.
- **Remediation:** Persist the structural hierarchy JSON (or page/word geometry) in `DocumentExtraction` (e.g., `hierarchyJson Json?`) and reconstruct the complete `OcrExecutionResult` in `GET`.

---

### Finding HIGH-04: Non-Existent Source File `ocrIntelligence.ts`
- **Location:** Repository root / `src/lib/fdr/`.
- **Evidence:** File does not exist on disk. All 12-field extraction regexes, heuristic parsers, and discrepancy checks are embedded directly in `src/lib/fdr/ocrEngine.ts` (lines 595–1310).
- **Impact:** Engineering documentation claims a modular separation between OCR execution (`ocrEngine.ts`) and field intelligence (`ocrIntelligence.ts`). The absence of this file creates developer confusion and bloats `ocrEngine.ts` to over 1,700 lines.
- **Remediation:** In Stage E.2, extract candidate extraction, geometry matching, and discrepancy validation into a dedicated, modular `src/lib/fdr/ocrIntelligence.ts`.

---

### Finding MEDIUM-01: Missing Normalized Bounding Boxes on Field Candidates
- **Location:** `src/lib/fdr/ocrEngine.ts` (lines 542–593).
- **Code Evidence:** `findFieldBoundingBox` calculates only pixel coordinates (`x0, y0, x1, y1`). It does not compute or assign `normalizedBoundingBox` (`x0Norm, y0Norm, x1Norm, y1Norm`).
- **Impact:** In responsive web viewers, raw pixel coordinates cannot be scaled correctly without knowing the source image DPI and display aspect ratio, causing misaligned highlight boxes.
- **Remediation:** Pass page width and height to `findFieldBoundingBox` and compute `normalizedBoundingBox` alongside pixel coordinates.

---

### Finding MEDIUM-02: Hardcoded Field Discrepancy Checks
- **Location:** `src/lib/fdr/ocrEngine.ts` (lines 887–995).
- **Code Evidence:**
  ```typescript
  const bankPatterns: Record<string, RegExp> = {
    STATE_BANK_OF_INDIA: /state\s*bank\s*of\s*india|sbi/i,
    HDFC_BANK: /hdfc/i,
    ICICI_BANK: /icici/i,
  };
  // Amounts restricted to 3500000, 2500000, 5000000, 10000000, 1000000
  ```
- **Impact:** Discrepancy checks only support 3 banks and 5 fixed monetary values. Real-world FDR amounts (e.g., ₹12,45,670) cannot be verified against words and fail discrepancy validation.
- **Remediation:** Implement an algorithmic Indian currency number-to-words parser supporting Lakhs and Crores.

---

### Finding MEDIUM-03: Lack of Date Ambiguity and Temporal Order Validation
- **Location:** `src/lib/fdr/ocrEngine.ts` (lines 691–723).
- **Code Evidence:** Dates in format `04/05/2024` are parsed directly using JavaScript `new Date()`.
- **Impact:** `new Date("04/05/2024")` can be interpreted as April 5 or May 4 depending on Node runtime locale. In India, DD/MM/YYYY is standard. Furthermore, invalid calendar dates (e.g., February 30) are not validated before parsing.
- **Remediation:** Implement explicit date parsing assuming DD/MM/YYYY with ISO normalization and reject impossible calendar dates.

---

### Finding LOW-01: First-Match-Only Regex Loop Discards Competing Candidates
- **Location:** `src/lib/fdr/ocrEngine.ts` (lines 608–780).
- **Code Evidence:** Every regex pattern matching block executes `break;` immediately upon finding the first match.
- **Impact:** If an FDR contains both a deposit account number and a certificate number, the first match is chosen unconditionally; competing candidates cannot be evaluated for confidence or presented to the reviewer.
- **Remediation:** Collect all regex matches as competing candidates and assign confidence or ambiguity status (`AMBIGUOUS`).

---

### Finding INFORMATIONAL-01: Risk Engine Maintained Complete Decoupling
- **Location:** `src/lib/fdr/riskEngine.ts`.
- **Evidence:** `riskEngine.ts` evaluates OCR scan clarity strictly as an image-quality signal (`TARGET_SCAN_QUALITY`). It never treats low OCR confidence as fraud. External bank verification remains isolated in `bankVerificationProvider.ts`.

---

### Finding INFORMATIONAL-02: Strict Quarantine of Synthetic ML Models and Fixtures
- **Location:** Repository-wide.
- **Evidence:** Synthetic models, synthetic OCR crops, and mock bank verification fixtures remain completely quarantined. No prohibited fixtures were restored.

---

## 10. Stage E.2 Implementation Proposal

The following prioritized plan is proposed for Stage E.2:

```
┌────────────────────────────────────────────────────────────────────────┐
│ Task 1: Dedicated Field Intelligence Module (src/lib/fdr/ocrIntelligence.ts) │
├────────────────────────────────────────────────────────────────────────┤
│ - Objective: Extract field candidate extraction, spatial word matching,│
│   and discrepancy checking from ocrEngine.ts into ocrIntelligence.ts.  │
│ - Files: Create src/lib/fdr/ocrIntelligence.ts; refactor ocrEngine.ts. │
│ - Dependencies: src/lib/fdr/types.ts.                                  │
│ - Acceptance Criteria: 100% of candidate extraction logic cleanly     │
│   separated; unit tests passing.                                       │
│ - Regression Tests: src/lib/fdr/__tests__/ocrEngine.test.ts.           │
│ - Scope Exclusions: No database schema or UI modifications.            │
└────────────────────────────────────────────────────────────────────────┘
                                    │
                                    ▼
┌────────────────────────────────────────────────────────────────────────┐
│ Task 2: Word Identifier Preservation & Evidence Traceability           │
├────────────────────────────────────────────────────────────────────────┤
│ - Objective: Retain word IDs in flattenedWords; map matched word IDs to│
│   evidenceWordIds; compute normalizedBoundingBox.                      │
│ - Files: src/lib/fdr/ocrIntelligence.ts, src/lib/fdr/ocrEngine.ts.     │
│ - Dependencies: Task 1.                                                │
│ - Acceptance Criteria: Every extracted candidate field contains        │
│   non-empty evidenceWordIds and normalizedBoundingBox.                 │
│ - Regression Tests: New unit tests in ocrIntelligence.test.ts.         │
│ - Scope Exclusions: UI styling changes.                                │
└────────────────────────────────────────────────────────────────────────┘
                                    │
                                    ▼
┌────────────────────────────────────────────────────────────────────────┐
│ Task 3: Structural Hierarchy Field Candidates Synchronization          │
├────────────────────────────────────────────────────────────────────────┤
│ - Objective: Synchronize extracted candidates dictionary into          │
│   result.hierarchy.fieldCandidates with canonical statuses.            │
│ - Files: src/lib/fdr/ocrStructureBuilder.ts, src/lib/fdr/ocrEngine.ts. │
│ - Dependencies: Task 2.                                                │
│ - Acceptance Criteria: result.hierarchy.fieldCandidates reflects the   │
│   extracted fields with matching evidence references and statuses.     │
│ - Regression Tests: src/lib/fdr/__tests__/ocrStructureBuilder.test.ts. │
│ - Scope Exclusions: No changes to page rasterization logic.            │
└────────────────────────────────────────────────────────────────────────┘
                                    │
                                    ▼
┌────────────────────────────────────────────────────────────────────────┐
│ Task 4: Fix Database Schema & Hierarchy Persistence                    │
├────────────────────────────────────────────────────────────────────────┤
│ - Objective: Make DocumentExtraction.confidenceScore nullable (Float?);│
│   persist hierarchy JSON; reconstruct hierarchy in GET /ocr route.     │
│ - Files: prisma/schema.prisma, src/lib/fdr/ocrEngine.ts, route.ts.     │
│ - Dependencies: Task 3.                                                │
│ - Acceptance Criteria: Pure native PDF extractions maintain null conf; │
│   GET /ocr returns complete page and word geometry.                    │
│ - Regression Tests: API integration tests.                             │
│ - Scope Exclusions: No changes to external bank verification tables.   │
└────────────────────────────────────────────────────────────────────────┘
                                    │
                                    ▼
┌────────────────────────────────────────────────────────────────────────┐
│ Task 5: Eliminate Fabricated Bounding Boxes in Reviewer UI             │
├────────────────────────────────────────────────────────────────────────┤
│ - Objective: Remove demoBoxes fallback; display honest unavailable     │
│   status banner when word geometry is absent.                          │
│ - Files: src/components/fdr/ForensicDocumentViewer.tsx.                │
│ - Dependencies: Task 4.                                                │
│ - Acceptance Criteria: Zero fabricated coordinates or confidences in UI│
│ - Regression Tests: Component rendering tests.                         │
│ - Scope Exclusions: Visual design overhauls.                           │
└────────────────────────────────────────────────────────────────────────┘
                                    │
                                    ▼
┌────────────────────────────────────────────────────────────────────────┐
│ Task 6: Comprehensive Validation Engine (Currency & Date Ambiguity)    │
├────────────────────────────────────────────────────────────────────────┤
│ - Objective: Implement general Indian currency words-to-number parser  │
│   and DD/MM/YYYY date validation with ambiguity detection.             │
│ - Files: src/lib/fdr/ocrIntelligence.ts.                               │
│ - Dependencies: Task 1.                                                │
│ - Acceptance Criteria: Validates any legal rupee amount in words;      │
│   flags conflicting or impossible calendar dates as INVALID_FORMAT.    │
│ - Regression Tests: Comprehensive validation test suite.               │
│ - Scope Exclusions: External AI model dependencies.                    │
└────────────────────────────────────────────────────────────────────────┘
```

---

## 11. Limitations and External Dependencies

The following elements could not be verified directly during this read-only audit:
1. **Remote Supabase PostgreSQL Database:** Unreachable in the sandboxed local development environment (`DATABASE_UNAVAILABLE`). Database queries were verified via static analysis of `prisma/schema.prisma` and Prisma client query construction.
2. **External Bank Verification Gateway:** The gateway endpoint is offline and configured as `NOT_CONFIGURED`. Live verification calls cannot be executed.
3. **Confidential Bank FDR Ground Truth Documents:** In strict adherence to SIH26265 data governance, synthetic ML models and mock fixtures remain quarantined, and no confidential or private bank deposit receipts are processed.

---

## 12. Final Verdict and Stop Condition

Stage E.1 architecture audit has concluded that the pipeline has solid foundational components but requires critical remediation in field evidence linking, database confidence persistence, and UI truthfulness.

Stage E is **READY FOR IMPLEMENTATION PLANNING**.

---

STAGE E.1 READ-ONLY AUDIT COMPLETE.

STAGE E.2 IMPLEMENTATION NOT AUTHORIZED.

NO SOURCE CODE OR CONFIGURATION MODIFIED.
