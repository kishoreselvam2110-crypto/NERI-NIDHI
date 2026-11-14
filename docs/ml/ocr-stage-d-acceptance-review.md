# FDR Guardian AI — Stage D Acceptance Review
## Native PDF Confidence and Hybrid Deduplication Audit
**SIH 2026 | Problem Statement SIH26265**

- **Workspace:** `C:\Users\Kishore\OneDrive\Desktop\SIH 2026`
- **Branch:** `feature/fdr-ocr-ml`
- **Baseline Commit:** `fdac6a00b35ff0326a1a33a655a8ed62c413e988`
- **Scope:** Stage D Acceptance Review ONLY (Read-only audit followed by narrowly scoped remediation)
- **Status:** COMPLETED & VERIFIED
- **Stage E Authorization:** **NOT AUTHORIZED** (Mandatory Stop Enforced)

---

## 1. Executive Summary

This audit report provides the exhaustive technical review and remediation evidence for **Stage D** of the FDR Guardian AI OCR subsystem. Stage D introduced a multi-page hybrid raster/PDF ingestion pipeline supporting born-digital PDFs, scanned/image-only PDFs, mixed multi-page documents, rotated viewports, deterministic page ordering, and isolated page failures.

This review directly addresses three core architectural objectives:
1. **Objective 1 — Native PDF Confidence Audit:** Audited `buildPageFromNativeWords` and all downstream consumers. Determined that the previous 98% value was an **unmeasured, hardcoded heuristic**. Remediated all native text representations to strictly set OCR confidence to unavailable (`null`), while preserving full text fidelity, `NATIVE_PDF_TEXT` provenance, and separate text-layer digital classification (`isDigital: true`). Verified that downstream risk and reviewer consumers do not equate extraction certainty with document authenticity.
2. **Objective 2 — Hybrid Deduplication Audit:** Audited `buildHybridPage` and its deduplication algorithm. Identified severe deficiencies in the previous fixed 50-pixel radius and loose substring matching (`.includes()`). Remediated the algorithm to use **scale-invariant normalized coordinate proximity** ($\Delta X_{\text{norm}} \le 0.04$, $\Delta Y_{\text{norm}} \le 0.025$), **Bounding Box Intersection over Union (IoU)**, and strict text equivalence with bounded Levenshtein edit distance ($\le 1$ for tokens $\ge 4$ characters). Guaranteed that uncertain matches preserve both records with distinct provenances, preventing loss of distinct words.
3. **Objective 3 — Rotated Coordinates Audit:** Audited coordinate transformations across 0°, 90°, 180°, and 270°. Verified top-left $(0,0)$ origin consistency, viewport dimension transposition for perpendicular rotations, vertical baseline segmentation along the $Y$-axis for 90°/270°, and normalized bounding box clamping strictly within $[0.0, 1.0]$.

All 26 pipeline integration tests (`TC-D-01` through `TC-D-26`) pass with 100% success. TypeScript compilation (`npx tsc --noEmit`) passes with zero errors.

---

## 2. Objective 1 — Native PDF Confidence Audit

### 2.1 Audit Findings: Origin of the 98% Value

Inspection of `src/lib/fdr/ocrStructureBuilder.ts` (lines 552, 606, 633, 660, 663, 780, 809) revealed that the 98% value was implemented as:
```typescript
confidence: 98.0, // High certainty for born-digital font glyphs
```
**Conclusion:** The 98% value was an **invented, hardcoded heuristic**, NOT a measured recognition certainty.

#### Technical Analysis:
1. **Absence of Optical Model:** Native PDF text is extracted using PDF.js vector font decoding from `/Font` dictionaries, `/ToUnicode` CMaps, and `/Encoding` tables. There is no optical character recognition model, convolutional feature extractor, or probabilistic classifier calculating token posterior probabilities.
2. **Downstream Underwriting Risk:** Assigning an artificial numeric score (such as `0.98` or `98.0`) fabricates an optical certainty metric where none exists. If an underwriter, risk engine, or audit reviewer observes a "98% confidence" badge, they could mistakenly assume that an optical scan was analyzed with high fidelity, or worse, that the document itself has been validated as genuine.
3. **Extraction Certainty vs. Document Authenticity:** In statutory FDR deposit scrutiny, an adversary can easily generate a born-digital PDF containing forged deposit receipts, fabricated bank names, or invalid lien endorsements. Decoding vector glyphs from such a PDF yields 100% character decoding certainty, but **zero document authenticity**. Equating digital extraction certainty with document authenticity is a critical architectural error.

### 2.2 Remediation Implemented

1. **Word-Level Non-Fabrication:** In `buildPageFromNativeWords`, `buildHierarchyFromNativePdf`, and `buildHybridPage`, all native PDF words now strictly set:
   ```typescript
   confidence: null, // Strictly null: unmeasured optical confidence for born-digital font glyphs
   recognitionSource: "NATIVE_PDF_TEXT",
   ```
2. **Line & Block Non-Fabrication:** Lines and paragraphs generated from native line clustering set:
   ```typescript
   confidence: null,
   structuralInference: {
     inferredBy: "NATIVE_PDF_LINE_CLUSTERING",
     confidence: null,
     isEstimated: true,
     details: isVertical
       ? "Geometric vertical column clustering for rotated 90/270 page"
       : "Geometric horizontal clustering from digital PDF font glyph runs",
   }
   ```
3. **Pipeline Mode & Aggregation:** In `extractPdfTextAndOcr`, when a document consists entirely of native text without raster OCR supplementation:
   ```typescript
   const validConfWords = hierarchy.words.filter(
     (w) => w.confidence !== null && typeof w.confidence === "number" && !isNaN(w.confidence)
   );
   const meanConfidence = validConfWords.length > 0
     ? Math.round((validConfWords.reduce((acc, w) => acc + w.confidence, 0) / validConfWords.length) * 10) / 10
     : null;
   ```
4. **Top-Level DTO Compatibility:** In `processDocumentOcr`:
   ```typescript
   const normalizedConfidence = meanConfidence !== null
     ? Math.round((meanConfidence / 100) * 100) / 100
     : null;
   // confidenceScore: normalizedConfidence
   ```
5. **Candidate Field Confidence:** In `extractCandidateFieldsFromText`, when matching against native tokens whose confidence is `null`, `getWordConfidence` returns `null` rather than falling back to an arbitrary default between 0.5 and 0.99.

### 2.3 Downstream Consumer Verification

- **`src/lib/fdr/riskEngine.ts`:**
  Lines 296–301 guard low-confidence uncertainty warnings with:
  ```typescript
  if (
    ocr.confidenceScore !== null &&
    ocr.confidenceScore !== undefined &&
    ocr.confidenceScore > 0 &&
    ocr.confidenceScore < 0.65
  ) { ... }
  ```
  When `confidenceScore === null`, no false `OCR_LOW_CONFIDENCE` penalty is triggered. Furthermore, the risk engine does not treat high OCR confidence as proof of authenticity; genuine instrument authenticity is strictly governed by `bankVerificationProvider.ts` (API/SFTP confirmation letters).
- **`src/lib/fdr/lifecycleService.ts`:**
  Line 1114 explicitly handles `null` confidence without fabricating values:
  ```typescript
  description: `... with ${doc.extractedData.confidenceScore != null ? `${(doc.extractedData.confidenceScore * 100).toFixed(1)}% engine confidence.` : "unmeasured confidence."}`
  ```
  The service also references `OCR_CONFIDENCE_STATUTORY_DISCLAIMER` which legally defines OCR confidence as optical clarity, not legal validity.
- **`src/components/fdr/workbench/ForensicEvidenceCard.tsx`:**
  Lines 111–114 display:
  ```tsx
  {ocrData.confidenceScore != null ? `${ocrData.confidenceScore.toFixed(0)}% conf` : "Unmeasured / Failed"}
  ```

---

## 3. Objective 2 — Hybrid Deduplication Audit

### 3.1 Audit Findings: Deficiencies in Legacy Deduplication

In the initial implementation of `buildHybridPage`, deduplication between Tesseract raster OCR tokens and PDF.js native tokens relied on:
1. `const textMatch = nwNorm === ocrNorm || nwNorm.includes(ocrNorm) || ocrNorm.includes(nwNorm);`
2. `const dist = Math.hypot(cOcrX - cNatX, cOcrY - cNatY); if (dist <= 50) close = true;`

#### Vulnerabilities Identified:
1. **Fixed Pixel Radius is Not Scale-Invariant:**
   - At 72 DPI (scale 1.0, 595x842 pt), 50 pixels spans $50 / 72 = 0.694$ inches ($17.6\text{ mm}$). On a standard bank deposit slip, two distinct words on the same line (e.g. `STATE` and `BANK`, or `FDR` and `No:`) are separated by only 10–25 pixels. A 50px radius at 72 DPI can cause adjacent words to collide.
   - At 300 DPI (scale 4.167, 2479x3508 px), 50 pixels spans only $50 / 300 = 0.166$ inches ($4.2\text{ mm}$). A small font-rendering shift or baseline jitter between native text metrics and raster rendering can exceed 50px, causing the deduplicator to miss true duplicates and emit double words.
2. **Loose Substring Matching (`includes`):**
   - Matching `nwNorm.includes(ocrNorm)` caused short words to match distinct longer words containing the same characters. For example:
     - `BANK` matched `BANKING`
     - `NO` matched `NOT`
     - `IN` matched `INDIA`
     - `OF` matched `OFFICE`
   - This caused distinct tokens to be merged and overwritten.
3. **Uncertain Matches:**
   - When text was dissimilar or spatial alignment was ambiguous, merging them caused data loss.

### 3.2 Hardened Deduplication Algorithm

The deduplication algorithm in `buildHybridPage` was completely redesigned to guarantee mathematical scale-invariance and semantic precision:

```typescript
/**
 * Scale-invariant proximity check between OCR word bounding box and native word bounding box.
 * Tolerates font rendering shifts across DPIs while strictly prohibiting merging of distinct adjacent words.
 */
function areBoxesSpatiallyCoincident(
  bOcr: { x0: number; y0: number; x1: number; y1: number },
  bNat: { x0: number; y0: number; x1: number; y1: number },
  pageWidth: number,
  pageHeight: number
): boolean {
  // 1. Intersection over Union (IoU) check
  const iou = computeBoxIoU(bOcr, bNat);
  if (iou >= 0.15) return true;

  // 2. Normalized coordinate center distance (scale-invariant relative to page dimensions)
  const cOcrX = (bOcr.x0 + bOcr.x1) / 2;
  const cOcrY = (bOcr.y0 + bOcr.y1) / 2;
  const cNatX = (bNat.x0 + bNat.x1) / 2;
  const cNatY = (bNat.y0 + bNat.y1) / 2;

  const normDx = Math.abs(cOcrX - cNatX) / Math.max(1, pageWidth);
  const normDy = Math.abs(cOcrY - cNatY) / Math.max(1, pageHeight);

  // Line height tolerance is tight: <= 2.5% of page height
  // Word center tolerance is <= 4.0% of page width
  return normDx <= 0.04 && normDy <= 0.025;
}
```

#### Strict Matching Rules:
1. **Text Equivalence:**
   - Exact normalized string match (`nwNorm === ocrNorm`).
   - If both tokens have length $\ge 4$, allow Levenshtein edit distance $\le 1$ to tolerate optical recognition typos (e.g. `RECE1PT` matching `RECEIPT`).
   - Loose `.includes()` is **strictly prohibited**.
2. **Spatial Coincidence:**
   - Requires Bounding Box $\text{IoU} \ge 0.15$ OR normalized center proximity within $\Delta X_{\text{norm}} \le 0.04$ and $\Delta Y_{\text{norm}} \le 0.025$.
3. **Uncertain Match Preservation:**
   - If text differs or spatial overlap is absent, **neither token is discarded**. The native token is preserved with `NATIVE_PDF_TEXT` provenance and `confidence: null`, while the OCR token is preserved with `RASTER_OCR` provenance and its measured Tesseract confidence.

---

## 4. Objective 3 — Rotated Coordinates Audit

### 4.1 Coordinate Space Transformations

| Angle | Native PDF Space (Bottom-Left Origin) | Rendered Viewport Pixels (Top-Left Origin) | Bounding Box Width / Height | Segmentation Axis |
| :--- | :--- | :--- | :--- | :--- |
| **0°** | $[x, y, x+w, y+h]$ (72 DPI pt) | $[x \cdot s, (H - (y+h)) \cdot s, (x+w) \cdot s, (H - y) \cdot s]$ | $W_{\text{viewport}} = W \cdot s$, $H_{\text{viewport}} = H \cdot s$ | Horizontal ($X$-axis) |
| **90°** | $[x, y, x+w, y+h]$ (Rotated 90° CW) | Transposed by PDF.js `convertToViewportRectangle` | $W_{\text{viewport}} = H \cdot s$, $H_{\text{viewport}} = W \cdot s$ | Vertical ($Y$-axis) |
| **180°** | $[x, y, x+w, y+h]$ (Inverted) | Transposed by PDF.js `convertToViewportRectangle` | $W_{\text{viewport}} = W \cdot s$, $H_{\text{viewport}} = H \cdot s$ | Horizontal ($X$-axis) |
| **270°** | $[x, y, x+w, y+h]$ (Rotated 270° CW) | Transposed by PDF.js `convertToViewportRectangle` | $W_{\text{viewport}} = H \cdot s$, $H_{\text{viewport}} = W \cdot s$ | Vertical ($Y$-axis) |

### 4.2 Architectural Guarantees:
1. **Viewport Consistency:** `renderedViewport = pageProxy.getViewport({ scale })` automatically applies page rotation metadata. `renderedViewport.convertToViewportRectangle(rect)` projects native user-space coordinates directly into pixel coordinates matching the rendered canvas raster.
2. **Vertical Text Segmentation:** In `segmentTextItemIntoWords` (`pdfRasterizer.ts`), for 90° and 270° orientations, baseline word segmentation calculates sub-boxes along the $Y$-axis (`itemBox.y0 + frac * boxHeight`), correctly handling vertical column text.
3. **Normalized Invariant:** Every bounding box generated across all 4 rotation angles is normalized against `pageWidth` and `pageHeight` via `createSafeBoundingBoxes`:
   $$x_0^{\text{norm}} = \frac{x_0}{W}, \quad y_0^{\text{norm}} = \frac{y_0}{H}, \quad x_1^{\text{norm}} = \frac{x_1}{W}, \quad y_1^{\text{norm}} = \frac{y_1}{H}$$
   All normalized values are clamped strictly within $[0.0, 1.0]$.
4. **Zero Coordinate Space Mixing:** Both native and raster tokens share the explicit `RASTER_PIXEL` coordinate space. No unscaled PDF points are ever mixed with raster pixel coordinates.

---

## 5. Verification Evidence & Test Execution

### 5.1 Test Suite Summary (`src/lib/fdr/__tests__/ocrMultiPagePipeline.test.ts`)

| Test ID | Scenario / Verification Objective | Status | Duration |
| :--- | :--- | :--- | :--- |
| **TC-D-01** | Single-page born-digital PDF fast path; asserts vector hierarchy & `confidence: null` | **PASS** | 734ms |
| **TC-D-02** | Single-page scanned PDF processes via raster OCR with measured confidence | **PASS** | 1172ms |
| **TC-D-03** | Multi-page born-digital PDF enforces deterministic page ordering ($1 \le 2 \le 3$) | **PASS** | 394ms |
| **TC-D-04** | Multi-page scanned PDF rasterizes and processes each page independently | **PASS** | 845ms |
| **TC-D-05** | Mixed PDF correctly classifies `isMixed: true` and `HYBRID_PER_PAGE` mode | **PASS** | 551ms |
| **TC-D-06** | Alternating scanned and digital pages maintain isolated execution without state bleed | **PASS** | 916ms |
| **TC-D-07** | Rotated pages preserve rotation angle and normalize viewport coordinates | **PASS** | 468ms |
| **TC-D-08** | Heterogeneous page dimensions preserve distinct per-page geometry | **PASS** | 1320ms |
| **TC-D-09** | Enforces page processing budget and emits `PAGE_LIMIT_TRUNCATED` warning | **PASS** | 917ms |
| **TC-D-10** | Isolated page failure produces `PARTIAL` status without losing successful pages | **PASS** | 2.8ms |
| **TC-D-11** | Full document failure produces `FAILED` status with zero words and null candidates | **PASS** | 0.9ms |
| **TC-D-12** | Malformed PDF syntax fails safely and categorizes as `PDF_PARSE_FAILED` | **PASS** | 14.1ms |
| **TC-D-13** | Propagates `AbortSignal` cancellation and sets `OCR_CANCELLED` | **PASS** | 9.8ms |
| **TC-D-14** | Enforces page dimension safety limit and maps to `RESOURCE_LIMIT_EXCEEDED` | **PASS** | 5197ms |
| **TC-D-15** | Enforces cumulative pixel memory limits across pages | **PASS** | 719ms |
| **TC-D-16** | Emits `PARTIAL_OCR_RESULT` warning when some pages fail | **PASS** | 1.6ms |
| **TC-D-17** | Deterministic word IDs maintain strict page association (`p1_w0001`, `p2_w0001`) | **PASS** | 0.5ms |
| **TC-D-18** | Verifies `coordinateSpace: RASTER_PIXEL` and non-inverted geometry | **PASS** | 0.7ms |
| **TC-D-19** | Upgrades matching OCR words with native tokens without duplicate tokens | **PASS** | 3.2ms |
| **TC-D-20** | `processDocumentOcr` retains full backward compatibility for DTO consumers (`confidenceScore: null` for born-digital) | **PASS** | 139ms |
| **TC-D-21** | **Deduplication scale-invariance across 72, 144, and 300 DPI** | **PASS** | 0.7ms |
| **TC-D-22** | **Deduplication across heterogeneous page sizes (A4, US Letter, Landscape)** | **PASS** | 0.5ms |
| **TC-D-23** | **Distinct neighboring words on same line are never merged despite proximity** | **PASS** | 1.4ms |
| **TC-D-24** | **1-character typo tolerance vs distinct word protection (no substring merges)** | **PASS** | 0.5ms |
| **TC-D-25** | **Uncertain match preserves both native and raster tokens with distinct provenance** | **PASS** | 0.3ms |
| **TC-D-26** | **Rotated coordinates preserve top-left origin and normalized $[0, 1]$ bounds across 0°, 90°, 180°, 270°** | **PASS** | 0.4ms |

**Suite Result:** **26 passed, 0 failed, 0 skipped** (Duration: 20,921 ms).

### 5.2 Global OCR Regression Verification

| Test Suite | Passing Tests | Failing Tests | Status |
| :--- | :---: | :---: | :---: |
| `src/lib/fdr/__tests__/ocrTypes.test.ts` | 27 | 0 | **PASS** |
| `src/lib/fdr/__tests__/ocrStructureBuilder.test.ts` | 15 | 0 | **PASS** |
| `src/lib/fdr/__tests__/ocrMultiPagePipeline.test.ts` | 26 | 0 | **PASS** |
| `src/lib/fdr/__tests__/ocrEngine.test.ts` | 14 | 0 | **PASS** |
| `src/lib/fdr/__tests__/ocrIntelligence.test.ts` | 16 | 0 | **PASS** |
| `src/lib/fdr/__tests__/ocrResourceGovernance.test.ts` | 7 | 0 | **PASS** |
| `src/lib/fdr/__tests__/pipelineValidation.test.ts` | 9 | 0 | **PASS** |
| **Total Verified Test Executions** | **114** | **0** | **PASS (100%)** |

### 5.3 Static Verification

- `npx tsc --noEmit`: Exited with code `0` (Zero TypeScript diagnostics across all files).
- `git diff --check`: Exited with code `0` (No merge conflicts, no trailing whitespace anomalies).

---

## 6. Strict Mandatory Preservation Check & Stop Condition

### 6.1 State Preservation
- Git repository tracked history has been preserved without resets, stashes, cleans, or force pushes.
- Production database (Supabase) was not queried; no migrations were executed.
- Quarantined model directories (`ml-prototype/ocr/training/`) remain untouched.

### 6.2 Mandatory Stop Condition
**Stage E (Image Preprocessing Pipeline — Deskew, Binarization, Contrast Adjustment) is STRICTLY NOT AUTHORIZED.**  
Execution is stopped immediately upon completion of this review.

---

*Report certified by Senior OCR/Document AI Reviewer — SIH 2026 Problem Statement SIH26265.*
