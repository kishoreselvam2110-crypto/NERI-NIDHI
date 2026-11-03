# FDR Guardian AI — Phase 3 Implementation Report
**Document Version**: 1.0.0  
**Phase Completed**: Phase 3 — Bounded Server-Side PDF Page Rasterization & Legacy Bank Verification Cleanup  
**Timestamp**: 2026-10-29T19:08:00+05:30  
**Problem Statement**: SIH26265 — Streamline of Security Deposit / FDR Portal  
**Lead Engineer**: Senior Software Architect & Document-AI Engineer  

---

## 1. Executive Summary

Phase 3 resolved the two critical architectural objectives specified for FDR Guardian AI:
1. **Server-Side Bounded PDF Page Rasterization & Hybrid OCR Pipeline**:
   - Replaced fragmented, unbounded PDF text extraction with a centralized, memory-bounded rasterization engine: [`src/lib/fdr/pdfRasterizer.ts`](file:///C:/Users/Kishore/OneDrive/Desktop/SIH%202026/src/lib/fdr/pdfRasterizer.ts).
   - Enforced strict resource limits: max 5 pages, max 4096px per dimension, max 16 megapixels total cumulative render, 25s timeout, with typed `PdfRasterizerError` exceptions.
   - Built a **per-page hybrid processing pipeline**:
     - **Born-Digital Pages**: Native PDF text items are extracted via PDF.js and transformed into the standard `PAGE_PIXEL_COORDINATES` system with rotation and viewport adjustments.
     - **Scanned / Image-Only Pages**: Automatically detected when digital text is sparse or missing; rendered to high-resolution PNG and processed via local WASM Tesseract.js OCR.
     - **Mixed PDFs**: Processed per-page without forcing an all-digital or all-scanned assumption.
     - **Discrepancy Preservation**: Native text and OCR text are recorded with full provenance (`pipelineMode`, `nativeText`, `ocrText`, `pageDetails`).
   - Consolidated PDF screenshot calls in [`src/lib/fdr/elaAndLayoutAnalyzer.ts`](file:///C:/Users/Kishore/OneDrive/Desktop/SIH%202026/src/lib/fdr/elaAndLayoutAnalyzer.ts) and [`src/lib/fdr/sealAndSignatureDetector.ts`](file:///C:/Users/Kishore/OneDrive/Desktop/SIH%202026/src/lib/fdr/sealAndSignatureDetector.ts) through the unified rasterizer.

2. **Legacy Bank Verification Duplicate Cleanup**:
   - Confirmed that the obsolete duplicate [`src/lib/fdr/bankVerification.ts`](file:///C:/Users/Kishore/OneDrive/Desktop/SIH%202026/docs/implementation/archive/bankVerification.legacy.ts.txt) was unreferenced across the application.
   - Safely preserved its historical code in a non-executable documentation archive at [`docs/implementation/archive/bankVerification.legacy.ts.txt`](file:///C:/Users/Kishore/OneDrive/Desktop/SIH%202026/docs/implementation/archive/bankVerification.legacy.ts.txt).
   - Removed `src/lib/fdr/bankVerification.ts` from the TypeScript source tree, eliminating any risk of sandbox status spoofing or referencing non-existent Prisma models.
   - Verified that the authoritative [`src/lib/fdr/bankVerificationProvider.ts`](file:///C:/Users/Kishore/OneDrive/Desktop/SIH%202026/src/lib/fdr/bankVerificationProvider.ts) strictly maintains `SANDBOX_MATCH` and returns `NOT_CONFIGURED` for production.

---

## 2. Coordinate System & Bounding Box Contract

All modules in FDR Guardian AI now strictly share a single documented coordinate contract:

- **Coordinate System Name**: `PAGE_PIXEL_COORDINATES`
- **Origin $(0, 0)$**: Top-left corner of the rendered page image.
- **Orientation**:
  - $x$-axis: Horizontal, left ($0$) to right (`pageWidth`).
  - $y$-axis: Vertical, top ($0$) to bottom (`pageHeight`).
- **Geometry Format**: `{ x0: number; y0: number; x1: number; y1: number }`
  - Invariant: $0 \le x_0 < x_1 \le \text{pageWidth}$ and $0 \le y_0 < y_1 \le \text{pageHeight}$.
- **Rotation Transform**: Page rotations ($90^\circ, 180^\circ, 270^\circ$) are evaluated through the PDF.js viewport matrix:
  ```typescript
  const renderedViewport = pageProxy.getViewport({ scale, rotation: pageProxy.rotate });
  const viewportRect = renderedViewport.convertToViewportRectangle([tx, ty, tx + w, ty + h]);
  ```
  The resulting rectangle is normalized:
  $$x_0 = \min(vx_0, vx_1), \quad y_0 = \min(vy_0, vy_1), \quad x_1 = \max(vx_0, vx_1), \quad y_1 = \max(vy_0, vy_1)$$
- **Multi-Word Enclosing Box**: Contiguous multi-word tokens (e.g. Bank Names, Institution Names) envelop all component word boxes:
  $$x_0 = \min(x_{0, i}), \quad y_0 = \min(y_{0, i}), \quad x_1 = \max(x_{1, i}), \quad y_1 = \max(y_{1, i})$$

---

## 3. Files Changed, Added, and Removed

| Action | File Path | Description |
| :--- | :--- | :--- |
| **ADDED** | [`src/lib/fdr/pdfRasterizer.ts`](file:///C:/Users/Kishore/OneDrive/Desktop/SIH%202026/src/lib/fdr/pdfRasterizer.ts) | Server-side bounded PDF rasterizer, viewport transformer, and typed error module. |
| **ADDED** | [`src/lib/fdr/__tests__/pdfRasterizer.test.ts`](file:///C:/Users/Kishore/OneDrive/Desktop/SIH%202026/src/lib/fdr/__tests__/pdfRasterizer.test.ts) | 15 unit and regression tests for PDF rasterization, rotation, limits, and bank invariant checks. |
| **ADDED** | [`docs/implementation/archive/bankVerification.legacy.ts.txt`](file:///C:/Users/Kishore/OneDrive/Desktop/SIH%202026/docs/implementation/archive/bankVerification.legacy.ts.txt) | Non-executable documentation archive of obsolete duplicate provider. |
| **REMOVED** | `src/lib/fdr/bankVerification.ts` | Completely deleted obsolete duplicate executable TypeScript source file. |
| **MODIFIED**| [`src/lib/fdr/types.ts`](file:///C:/Users/Kishore/OneDrive/Desktop/SIH%202026/src/lib/fdr/types.ts) | Extended `DocumentOcrExtractionResultDto` with `pipelineMode`, `nativeText`, `ocrText`, and `pageDetails`. |
| **MODIFIED**| [`src/lib/fdr/ocrEngine.ts`](file:///C:/Users/Kishore/OneDrive/Desktop/SIH%202026/src/lib/fdr/ocrEngine.ts) | Rewrote `extractPdfTextAndOcr` to use `rasterizePdfDocument` with hybrid per-page decision logic. |
| **MODIFIED**| [`src/lib/fdr/elaAndLayoutAnalyzer.ts`](file:///C:/Users/Kishore/OneDrive/Desktop/SIH%202026/src/lib/fdr/elaAndLayoutAnalyzer.ts) | Replaced raw `PDFParse` screenshot calls with `rasterizePdfDocument`. Digital vector PDFs skip ELA with `formatType: "PDF_VECTOR"`. |
| **MODIFIED**| [`src/lib/fdr/sealAndSignatureDetector.ts`](file:///C:/Users/Kishore/OneDrive/Desktop/SIH%202026/src/lib/fdr/sealAndSignatureDetector.ts) | Replaced raw `PDFParse` screenshot calls with `rasterizePdfDocument`. |

---

## 4. Dependencies & Compatibility Verification

No new npm packages were added. `pdf-parse ^2.4.5`, which was already installed in `package.json`, was inspected and found to bundle PDF.js and a pure JavaScript DOM/Canvas renderer (`dist/pdf-parse/cjs/index.cjs`). This avoided installing heavy native canvas packages (`node-canvas`), preventing C++ Cairo/Pango build failures on Windows.

---

## 5. Verification Commands and Actual Observed Results

### 1. Targeted PDF Rasterizer & Hybrid OCR Tests
```bash
node --experimental-strip-types --test src/lib/fdr/__tests__/pdfRasterizer.test.ts
```
**Exit Code**: `0`  
**Results**:
- 15 tests, 3 suites, 15 passed, 0 failed.
- Valid born-digital PDF rasterization: PASSED.
- Scanned / image-only PDF rasterization: PASSED.
- Multi-page limit (`maxPages: 2` of 3 pages): PASSED.
- Mixed digital + scanned PDF (`isMixed: true`): PASSED.
- Rotated pages ($90^\circ$ dimension swap): PASSED.
- Dimension limits (`DIMENSION_LIMIT_EXCEEDED`): PASSED.
- Pixel memory limits (`TOTAL_PIXELS_EXCEEDED`): PASSED.
- Removal of obsolete `bankVerification.ts`: PASSED.
- Sandbox `EXTERNAL_VERIFIED` prohibition: PASSED.
- Production `NOT_CONFIGURED` status: PASSED.

### 2. Full Workspace Test Suite
```bash
npm test
```
**Exit Code**: `0`  
**Results**:
- **223 tests passed, 0 failed across 59 test suites** (increased from 208 in Phase 2).
- Zero broken regressions in compliance, bank verification, barcode, ELA, layout, metadata, OCR, risk engine, or seal detection.

### 3. Prisma Schema Validation
```bash
npx prisma validate
```
**Exit Code**: `0`  
**Output**: `The schema at prisma\schema.prisma is valid 🚀`

### 4. TypeScript Strict Compilation
```bash
npx tsc --noEmit
```
**Exit Code**: `0`  
**Output**: Zero type errors across all files.

### 5. Next.js Production Build
```bash
npm run build
```
**Exit Code**: `0`  
**Output**: Compiled successfully in 62s; generated static and dynamic routes (23 routes optimized) with zero bundle or webpack errors.

---

## 6. Known Limitations & Next Steps

1. **Text Item Word Segmentation**:
   - Digital vector PDFs with complex font kerning or non-standard font encodings may have minor proportional boundary offsets for multi-word runs, which is mitigated by our enclosing bounding rectangle calculation.
2. **Next Recommended Task (Phase 4)**:
   - Package `ml-prototype/` into a lightweight, independently testable FastAPI microservice exposing `POST /api/v1/triage/prioritize` to provide an advisory triage signal to Next.js.
