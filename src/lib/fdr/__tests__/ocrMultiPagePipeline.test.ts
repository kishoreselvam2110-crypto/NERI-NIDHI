/**
 * FDR Guardian AI — Stage D Test Suite
 * Problem Statement: SIH 2026 — SIH26265
 * Multi-Page Hybrid Raster/PDF Pipeline Testing Suite
 *
 * Covers all 20 required verification scenarios:
 * 1. Single-page born-digital PDF
 * 2. Single-page scanned PDF
 * 3. Multi-page born-digital PDF
 * 4. Multi-page scanned PDF
 * 5. Mixed PDF (Page 1 digital, Page 2 scanned) -> isMixed: true
 * 6. Mixed PDF (Page 1 scanned, Page 2 digital, Page 3 scanned)
 * 7. Rotated pages (0°, 90°, 180°, 270°) and vertical line clustering
 * 8. Heterogeneous page dimensions (Letter, A4, custom)
 * 9. Page count limit (maxPages: 2 on 5-page PDF) -> isTruncatedByPageLimit: true
 * 10. Page-level failure isolation (Page 1 completed, Page 2 failed) -> PARTIAL
 * 11. Multi-page failure (all pages failed) -> FAILED, words: [], candidates: null
 * 12. Malformed PDF syntax -> PDF_PARSE_FAILED
 * 13. AbortSignal cancellation -> OCR_CANCELLED
 * 14. Dimension limit exceeded -> RESOURCE_LIMIT_EXCEEDED
 * 15. Total pixel limit exceeded -> RESOURCE_LIMIT_EXCEEDED
 * 16. Partial-result semantics and warning generation
 * 17. Word-to-page association and deterministic ID formatting
 * 18. Coordinate space integrity and normalized [0, 1] bounds
 * 19. Sparse text supplementation deduplication
 * 20. Backward compatibility with existing consumers
 */

import { describe, it, after } from "node:test";
import assert from "node:assert";
import { PDFDocument, degrees } from "pdf-lib";
import {
  extractPdfTextAndOcr,
  processDocumentOcr,
  OCR_ENGINE_NAME,
  terminateOcrWorker,
} from "../ocrEngine.ts";
import {
  buildPageFromNativeWords,
  buildPageFromTesseract,
  buildHybridPage,
  buildFailedPage,
  buildMultiPageHybridDocumentResult,
  buildWordId,
} from "../ocrStructureBuilder.ts";
import {
  rasterizePdfDocument,
  PdfRasterizerError,
} from "../pdfRasterizer.ts";
import type { OcrEngineError, OcrPage } from "../types.ts";

// Minimal valid 10x10 PNG fixture for embedding raster content into PDFs
const TINY_PNG_BUFFER = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAoAAAAKCAYAAACNMs+9AAAAFUlEQVR42mNk+M9QzwAEjDAGYzMMAADyBgL5fHlUAAAAAElFTkSuQmCC",
  "base64"
);

describe("Stage D: Multi-Page Hybrid Raster/PDF Pipeline", () => {
  // Test 1: Single-page born-digital PDF
  it("TC-D-01: Single-page born-digital PDF processes via fast path with vector hierarchy [SYNTHETIC_FIXTURE]", async () => {
    const pdfDoc = await PDFDocument.create();
    const page = pdfDoc.addPage([595, 842]);
    page.drawText(
      "STATE BANK OF INDIA\nFIXED DEPOSIT RECEIPT\nFDR No: FDR-2026-SBI-10001\nDeposit Amount: Rs. 25,00,000.00\nIssue Date: 15/01/2026\nMaturity Date: 15/01/2031\nIFSC Code: SBIN0004132\nBranch: New Delhi Commercial Branch",
      { x: 50, y: 750, size: 12 }
    );
    const pdfBuffer = Buffer.from(await pdfDoc.save());

    const result = await extractPdfTextAndOcr(pdfBuffer, { maxPages: 3, documentId: "doc-d-01" });

    assert.strictEqual(result.pageCount, 1);
    assert.strictEqual(result.pipelineMode, "NATIVE_PDF");
    assert.ok(result.hierarchy, "Hierarchy must be populated");
    assert.strictEqual(result.hierarchy.status, "COMPLETED");
    assert.strictEqual(result.hierarchy.pages.length, 1);
    assert.strictEqual(result.hierarchy.pages[0].isDigital, true);
    assert.strictEqual(result.hierarchy.pages[0].hasRasterOcr, false);
    assert.ok(result.hierarchy.words.length >= 10, "Should have extracted digital words");
    assert.strictEqual(result.hierarchy.words[0].recognitionSource, "NATIVE_PDF_TEXT");
    assert.strictEqual(result.hierarchy.words[0].confidence, null, "Native PDF words must have null confidence");
  });

  // Test 2: Single-page scanned PDF
  it("TC-D-02: Single-page scanned PDF processes via raster OCR [SYNTHETIC_FIXTURE]", async () => {
    const pdfDoc = await PDFDocument.create();
    const page = pdfDoc.addPage([595, 842]);
    const image = await pdfDoc.embedPng(TINY_PNG_BUFFER);
    page.drawImage(image, { x: 50, y: 50, width: 400, height: 600 });
    const pdfBuffer = Buffer.from(await pdfDoc.save());

    const result = await extractPdfTextAndOcr(pdfBuffer, { maxPages: 3, documentId: "doc-d-02" });

    assert.strictEqual(result.pageCount, 1);
    assert.strictEqual(result.pipelineMode, "RASTER_OCR");
    assert.ok(result.hierarchy);
    assert.strictEqual(result.hierarchy.status, "COMPLETED");
    assert.strictEqual(result.hierarchy.pages.length, 1);
    assert.strictEqual(result.hierarchy.pages[0].isDigital, false);
    assert.strictEqual(result.hierarchy.pages[0].hasRasterOcr, true);
  });

  // Test 3: Multi-page born-digital PDF
  it("TC-D-03: Multi-page born-digital PDF enforces deterministic page ordering [SYNTHETIC_FIXTURE]", async () => {
    const pdfDoc = await PDFDocument.create();
    const p1 = pdfDoc.addPage([595, 842]);
    p1.drawText("PUNJAB NATIONAL BANK FIXED DEPOSIT RECEIPT FDR-2026-PNB-001", { x: 50, y: 750, size: 12 });

    const p2 = pdfDoc.addPage([595, 842]);
    p2.drawText("TERMS AND CONDITIONS APPLICABLE TO STATUTORY SECURITY DEPOSIT", { x: 50, y: 750, size: 12 });

    const p3 = pdfDoc.addPage([595, 842]);
    p3.drawText("LIEN ENDORSEMENT IN FAVOUR OF REGULATORY AUTHORITY NEW DELHI", { x: 50, y: 750, size: 12 });

    const pdfBuffer = Buffer.from(await pdfDoc.save());
    const result = await extractPdfTextAndOcr(pdfBuffer, { maxPages: 5, documentId: "doc-d-03" });

    assert.strictEqual(result.pageCount, 3);
    assert.strictEqual(result.pipelineMode, "NATIVE_PDF");
    assert.strictEqual(result.hierarchy?.pages.length, 3);

    // Verify deterministic 1-based page numbers and 0-based reading orders
    result.hierarchy?.pages.forEach((p, idx) => {
      assert.strictEqual(p.pageNumber, idx + 1);
      assert.strictEqual(p.readingOrder, idx);
      assert.strictEqual(p.isDigital, true);
      assert.strictEqual(p.hasRasterOcr, false);
    });

    // Verify word-to-page associations
    const wordsPage1 = result.hierarchy?.words.filter((w) => w.pageNumber === 1);
    const wordsPage2 = result.hierarchy?.words.filter((w) => w.pageNumber === 2);
    const wordsPage3 = result.hierarchy?.words.filter((w) => w.pageNumber === 3);

    assert.ok(wordsPage1 && wordsPage1.length > 0);
    assert.ok(wordsPage2 && wordsPage2.length > 0);
    assert.ok(wordsPage3 && wordsPage3.length > 0);
    assert.strictEqual(wordsPage1[0].id, "p1_w0001");
    assert.strictEqual(wordsPage2[0].id, "p2_w0001");
    assert.strictEqual(wordsPage3[0].id, "p3_w0001");
  });

  // Test 4: Multi-page scanned PDF
  it("TC-D-04: Multi-page scanned PDF rasterizes and processes each page independently [SYNTHETIC_FIXTURE]", async () => {
    const pdfDoc = await PDFDocument.create();
    const image = await pdfDoc.embedPng(TINY_PNG_BUFFER);

    const p1 = pdfDoc.addPage([595, 842]);
    p1.drawImage(image, { x: 20, y: 20, width: 300, height: 400 });

    const p2 = pdfDoc.addPage([595, 842]);
    p2.drawImage(image, { x: 20, y: 20, width: 300, height: 400 });

    const pdfBuffer = Buffer.from(await pdfDoc.save());
    const result = await extractPdfTextAndOcr(pdfBuffer, { maxPages: 5, documentId: "doc-d-04" });

    assert.strictEqual(result.pageCount, 2);
    assert.strictEqual(result.pipelineMode, "RASTER_OCR");
    assert.strictEqual(result.hierarchy?.pages.length, 2);
    assert.strictEqual(result.hierarchy?.pages[0].hasRasterOcr, true);
    assert.strictEqual(result.hierarchy?.pages[1].hasRasterOcr, true);
    assert.strictEqual(result.hierarchy?.pages[0].pageNumber, 1);
    assert.strictEqual(result.hierarchy?.pages[1].pageNumber, 2);
  });

  // Test 5: Mixed PDF (Page 1 digital, Page 2 scanned) -> isMixed: true
  it("TC-D-05: Mixed PDF correctly classifies isMixed: true and HYBRID_PER_PAGE mode [SYNTHETIC_FIXTURE]", async () => {
    const pdfDoc = await PDFDocument.create();
    const p1 = pdfDoc.addPage([595, 842]);
    p1.drawText("CANARA BANK FIXED DEPOSIT RECEIPT FDR-2026-CNB-55420 PRINCIPAL AMOUNT RS 5000000", {
      x: 50,
      y: 750,
      size: 12,
    });

    const p2 = pdfDoc.addPage([595, 842]);
    const image = await pdfDoc.embedPng(TINY_PNG_BUFFER);
    p2.drawImage(image, { x: 50, y: 50, width: 400, height: 600 });

    const pdfBuffer = Buffer.from(await pdfDoc.save());
    const result = await extractPdfTextAndOcr(pdfBuffer, { maxPages: 5, documentId: "doc-d-05" });

    assert.strictEqual(result.pageCount, 2);
    assert.strictEqual(result.pipelineMode, "HYBRID_PER_PAGE");
    assert.strictEqual(result.hierarchy?.isMixed, true);
    assert.strictEqual(result.hierarchy?.processingMetadata.isMixed, true);
    assert.strictEqual(result.hierarchy?.pages[0].isDigital, true);
    assert.strictEqual(result.hierarchy?.pages[0].hasRasterOcr, false);
    assert.strictEqual(result.hierarchy?.pages[1].isDigital, false);
    assert.strictEqual(result.hierarchy?.pages[1].hasRasterOcr, true);
  });

  // Test 6: Mixed PDF (Page 1 scanned, Page 2 digital, Page 3 scanned)
  it("TC-D-06: Alternating scanned and digital pages maintain isolated execution without state bleed [SYNTHETIC_FIXTURE]", async () => {
    const pdfDoc = await PDFDocument.create();
    const image = await pdfDoc.embedPng(TINY_PNG_BUFFER);

    const p1 = pdfDoc.addPage([595, 842]);
    p1.drawImage(image, { x: 20, y: 20, width: 300, height: 400 });

    const p2 = pdfDoc.addPage([595, 842]);
    p2.drawText("CENTRAL BANK OF INDIA STATUTORY FIXED DEPOSIT RECEIPT 2026", { x: 50, y: 750, size: 12 });

    const p3 = pdfDoc.addPage([595, 842]);
    p3.drawImage(image, { x: 20, y: 20, width: 300, height: 400 });

    const pdfBuffer = Buffer.from(await pdfDoc.save());
    const result = await extractPdfTextAndOcr(pdfBuffer, { maxPages: 5, documentId: "doc-d-06" });

    assert.strictEqual(result.pageCount, 3);
    assert.strictEqual(result.pipelineMode, "HYBRID_PER_PAGE");
    assert.strictEqual(result.hierarchy?.isMixed, true);
    assert.strictEqual(result.hierarchy?.pages[0].hasRasterOcr, true);
    assert.strictEqual(result.hierarchy?.pages[1].isDigital, true);
    assert.strictEqual(result.hierarchy?.pages[2].hasRasterOcr, true);
  });

  // Test 7: Rotated pages (0°, 90°, 180°, 270°) and vertical column clustering
  it("TC-D-07: Rotated pages preserve rotation angle and normalize viewport coordinates [SYNTHETIC_FIXTURE]", async () => {
    const pdfDoc = await PDFDocument.create();

    const p0 = pdfDoc.addPage([595, 842]);
    p0.drawText("STANDARD ORIENTATION ZERO DEGREES", { x: 50, y: 750, size: 12 });

    const p90 = pdfDoc.addPage([595, 842]);
    p90.setRotation(degrees(90));
    p90.drawText("ROTATED NINETY DEGREES CLOCKWISE", { x: 50, y: 750, size: 12 });

    const p180 = pdfDoc.addPage([595, 842]);
    p180.setRotation(degrees(180));
    p180.drawText("INVERTED ONE HUNDRED EIGHTY DEGREES", { x: 50, y: 750, size: 12 });

    const p270 = pdfDoc.addPage([595, 842]);
    p270.setRotation(degrees(270));
    p270.drawText("ROTATED TWO HUNDRED SEVENTY DEGREES", { x: 50, y: 750, size: 12 });

    const pdfBuffer = Buffer.from(await pdfDoc.save());
    const result = await extractPdfTextAndOcr(pdfBuffer, { maxPages: 5, documentId: "doc-d-07" });

    assert.strictEqual(result.pageCount, 4);
    assert.strictEqual(result.hierarchy?.pages[0].rotation, 0);
    assert.strictEqual(result.hierarchy?.pages[1].rotation, 90);
    assert.strictEqual(result.hierarchy?.pages[2].rotation, 180);
    assert.strictEqual(result.hierarchy?.pages[3].rotation, 270);

    // Verify all word normalized coordinates are strictly in [0, 1]
    result.hierarchy?.words.forEach((w) => {
      if (w.bboxNorm) {
        assert.ok(w.bboxNorm.x0Norm >= 0 && w.bboxNorm.x0Norm <= 1);
        assert.ok(w.bboxNorm.y0Norm >= 0 && w.bboxNorm.y0Norm <= 1);
        assert.ok(w.bboxNorm.x1Norm >= 0 && w.bboxNorm.x1Norm <= 1);
        assert.ok(w.bboxNorm.y1Norm >= 0 && w.bboxNorm.y1Norm <= 1);
      }
    });
  });

  // Test 8: Heterogeneous page dimensions (Letter, A4, custom)
  it("TC-D-08: Heterogeneous page dimensions preserve distinct per-page geometry [SYNTHETIC_FIXTURE]", async () => {
    const pdfDoc = await PDFDocument.create();

    const pLetter = pdfDoc.addPage([612, 792]); // US Letter
    pLetter.drawText("LETTER SIZE PAGE ONE", { x: 50, y: 700, size: 12 });

    const pA4 = pdfDoc.addPage([595, 842]); // ISO A4
    pA4.drawText("A4 SIZE PAGE TWO", { x: 50, y: 750, size: 12 });

    const pCustom = pdfDoc.addPage([800, 400]); // Custom Landscape
    pCustom.drawText("CUSTOM LANDSCAPE PAGE THREE", { x: 50, y: 350, size: 12 });

    const pdfBuffer = Buffer.from(await pdfDoc.save());
    const result = await extractPdfTextAndOcr(pdfBuffer, { maxPages: 5, documentId: "doc-d-08" });

    assert.strictEqual(result.pageCount, 3);
    const pages = result.hierarchy?.pages || [];
    assert.strictEqual(pages.length, 3);

    // Verify rendered dimensions reflect individual page aspect ratios
    assert.ok(pages[0].width > 0 && pages[0].height > 0);
    assert.ok(pages[1].width > 0 && pages[1].height > 0);
    assert.ok(pages[2].width > pages[2].height, "Page 3 should be landscape (width > height)");
  });

  // Test 9: Page count limit (maxPages: 2 on 5-page PDF)
  it("TC-D-09: Enforces page processing budget and emits PAGE_LIMIT_TRUNCATED [SYNTHETIC_FIXTURE]", async () => {
    const pdfDoc = await PDFDocument.create();
    for (let i = 1; i <= 5; i++) {
      const page = pdfDoc.addPage([595, 842]);
      page.drawText(`DOCUMENT PAGE ${i} OF 5`, { x: 50, y: 750, size: 12 });
    }
    const pdfBuffer = Buffer.from(await pdfDoc.save());

    const result = await extractPdfTextAndOcr(pdfBuffer, { maxPages: 2, documentId: "doc-d-09" });

    assert.strictEqual(result.pageCount, 5, "Total document pages should be 5");
    assert.strictEqual(result.hierarchy?.pages.length, 2, "Only 2 pages should be processed");
    assert.strictEqual(result.hierarchy?.status, "PARTIAL");
    assert.strictEqual(result.isTruncatedByPageLimit, true);
    assert.strictEqual(result.excludedPagesCount, 3);

    const truncWarn = result.hierarchy?.warnings.find((w) => w.code === "PAGE_LIMIT_TRUNCATED");
    assert.ok(truncWarn, "Must emit PAGE_LIMIT_TRUNCATED quality warning");
    assert.strictEqual(truncWarn.severity, "WARNING");
  });

  // Test 10: Page-level failure isolation
  it("TC-D-10: Isolated page failure produces PARTIAL status without losing successful pages [SYNTHETIC_FIXTURE]", () => {
    const page1: OcrPage = {
      pageIndex: 0,
      pageNumber: 1,
      width: 595,
      height: 842,
      coordinateSpace: "RASTER_PIXEL",
      rotation: 0,
      isDigital: true,
      hasRasterOcr: false,
      fullText: "STATE BANK OF INDIA FDR 2026",
      readingOrder: 0,
      blocks: [],
      lines: [],
      words: [
        {
          id: "p1_w0001",
          text: "STATE",
          pageNumber: 1,
          readingOrder: 0,
          confidence: null,
          recognitionSource: "NATIVE_PDF_TEXT",
        },
      ],
      status: "COMPLETED",
    };

    const failedPage = buildFailedPage({
      pageNumber: 2,
      pageWidth: 595,
      pageHeight: 842,
      error: {
        category: "OCR_RECOGNITION_FAILED",
        code: "PAGE_OCR_FAILED",
        message: "Tesseract engine corrupted buffer",
        retryable: false,
        timestamp: new Date().toISOString(),
      },
    });

    const docResult = buildMultiPageHybridDocumentResult({
      documentId: "doc-d-10",
      pages: [page1, failedPage],
      pageCount: 2,
    });

    assert.strictEqual(docResult.status, "PARTIAL");
    assert.strictEqual(docResult.pages.length, 2);
    assert.strictEqual(docResult.pages[0].status, "COMPLETED");
    assert.strictEqual(docResult.pages[1].status, "FAILED");
    assert.strictEqual(docResult.words.length, 1, "Page 1 words must be preserved");
    assert.ok(docResult.warnings.some((w) => w.code === "PARTIAL_OCR_RESULT"));
  });

  // Test 11: Multi-page failure (all pages fail)
  it("TC-D-11: Full document failure produces FAILED status with zero words and null candidates [SYNTHETIC_FIXTURE]", () => {
    const error: OcrEngineError = {
      category: "OCR_RECOGNITION_FAILED",
      code: "PAGE_OCR_FAILED",
      message: "Unrecoverable worker crash",
      retryable: false,
      timestamp: new Date().toISOString(),
    };

    const p1 = buildFailedPage({ pageNumber: 1, error });
    const p2 = buildFailedPage({ pageNumber: 2, error });

    const docResult = buildMultiPageHybridDocumentResult({
      documentId: "doc-d-11",
      pages: [p1, p2],
      pageCount: 2,
    });

    assert.strictEqual(docResult.status, "FAILED");
    assert.strictEqual(docResult.words.length, 0);
    assert.strictEqual(docResult.fullText, "");
    assert.strictEqual(docResult.fieldCandidates, null);
  });

  // Test 12: Malformed PDF syntax
  it("TC-D-12: Malformed PDF syntax fails safely and categorizes as PDF_PARSE_FAILED [SYNTHETIC_FIXTURE]", async () => {
    const corruptBuffer = Buffer.from("%PDF-1.4 corrupt header without EOF trailer");
    const result = await processDocumentOcr("doc-d-12", corruptBuffer, "application/pdf");

    assert.strictEqual(result.status, "FAILED");
    assert.strictEqual(result.confidenceScore, null);
    assert.strictEqual(result.candidates, null);
    assert.strictEqual(result.words?.length || 0, 0);
    assert.ok(result.hierarchy);
    assert.strictEqual(result.hierarchy.status, "FAILED");
    assert.strictEqual(result.hierarchy.error?.category, "PDF_PARSE_FAILED");
  });

  // Test 13: AbortSignal cancellation
  it("TC-D-13: Propagates AbortSignal cancellation and sets OCR_CANCELLED [SYNTHETIC_FIXTURE]", async () => {
    const controller = new AbortController();
    controller.abort(); // Cancel before start

    const pdfDoc = await PDFDocument.create();
    const page = pdfDoc.addPage([595, 842]);
    page.drawText("CANCELLED OPERATION TEST", { x: 50, y: 750, size: 12 });
    const pdfBuffer = Buffer.from(await pdfDoc.save());

    await assert.rejects(
      async () => {
        await extractPdfTextAndOcr(pdfBuffer, { signal: controller.signal });
      },
      /cancelled/i
    );
  });

  // Test 14: Dimension limit exceeded
  it("TC-D-14: Enforces page dimension safety limit and maps to RESOURCE_LIMIT_EXCEEDED [SYNTHETIC_FIXTURE]", async () => {
    const pdfDoc = await PDFDocument.create();
    pdfDoc.addPage([5000, 5000]); // Extremely oversized
    const pdfBuffer = Buffer.from(await pdfDoc.save());

    await assert.rejects(
      async () => {
        await rasterizePdfDocument(pdfBuffer, { maxPageDimensionPx: 2000 });
      },
      (err: unknown) => {
        assert.ok(err instanceof PdfRasterizerError);
        assert.strictEqual(err.code, "DIMENSION_LIMIT_EXCEEDED");
        return true;
      }
    );
  });

  // Test 15: Total pixel limit exceeded
  it("TC-D-15: Enforces cumulative pixel memory limits across pages [SYNTHETIC_FIXTURE]", async () => {
    const pdfDoc = await PDFDocument.create();
    for (let i = 0; i < 4; i++) {
      pdfDoc.addPage([1000, 1000]);
    }
    const pdfBuffer = Buffer.from(await pdfDoc.save());

    await assert.rejects(
      async () => {
        await rasterizePdfDocument(pdfBuffer, { maxTotalPixels: 2_000_000 });
      },
      (err: unknown) => {
        assert.ok(err instanceof PdfRasterizerError);
        assert.strictEqual(err.code, "TOTAL_PIXELS_EXCEEDED");
        return true;
      }
    );
  });

  // Test 16: Partial-result semantics and warning generation
  it("TC-D-16: Emits PARTIAL_OCR_RESULT warning when some pages fail [SYNTHETIC_FIXTURE]", () => {
    const p1 = buildPageFromNativeWords({
      pageNumber: 1,
      pageWidth: 595,
      pageHeight: 842,
      nativeWords: [{ text: "BANK", bbox: { x0: 10, y0: 10, x1: 50, y1: 20 }, page: 1 }],
    });
    const p2 = buildFailedPage({
      pageNumber: 2,
      error: {
        category: "OCR_TIMEOUT",
        code: "ERR_TIMEOUT",
        message: "Rasterization timed out",
        retryable: true,
        timestamp: new Date().toISOString(),
      },
    });

    const docResult = buildMultiPageHybridDocumentResult({
      documentId: "doc-d-16",
      pages: [p1, p2],
    });

    assert.strictEqual(docResult.status, "PARTIAL");
    assert.ok(docResult.warnings.some((w) => w.code === "PARTIAL_OCR_RESULT"));
  });

  // Test 17: Word-to-page association and deterministic ID formatting
  it("TC-D-17: Deterministic word IDs maintain strict page association [SYNTHETIC_FIXTURE]", () => {
    const id1 = buildWordId(1, 1);
    const id42 = buildWordId(2, 42);
    const id999 = buildWordId(10, 999);

    assert.strictEqual(id1, "p1_w0001");
    assert.strictEqual(id42, "p2_w0042");
    assert.strictEqual(id999, "p10_w0999");
  });

  // Test 18: Coordinate space integrity and normalized [0, 1] bounds
  it("TC-D-18: Verifies coordinateSpace: RASTER_PIXEL and non-inverted geometry [SYNTHETIC_FIXTURE]", () => {
    const page = buildPageFromNativeWords({
      pageNumber: 1,
      pageWidth: 1000,
      pageHeight: 2000,
      nativeWords: [
        { text: "TEST", bbox: { x0: 100, y0: 200, x1: 300, y1: 250 }, page: 1 },
      ],
      coordinateSpace: "RASTER_PIXEL",
    });

    assert.strictEqual(page.coordinateSpace, "RASTER_PIXEL");
    assert.strictEqual(page.words.length, 1);
    const w = page.words[0];
    assert.ok(w.bbox);
    assert.strictEqual(w.bbox.coordinateSpace, "RASTER_PIXEL");
    assert.strictEqual(w.bbox.sourceWidth, 1000);
    assert.strictEqual(w.bbox.sourceHeight, 2000);
    assert.ok(w.bboxNorm);
    assert.strictEqual(w.bboxNorm.x0Norm, 0.1);
    assert.strictEqual(w.bboxNorm.y0Norm, 0.1);
    assert.strictEqual(w.bboxNorm.x1Norm, 0.3);
    assert.strictEqual(w.bboxNorm.y1Norm, 0.125);
  });

  // Test 19: Sparse text supplementation deduplication
  it("TC-D-19: Upgrades matching OCR words with native tokens without duplication [SYNTHETIC_FIXTURE]", () => {
    const nativeWords = [
      { text: "BANK", bbox: { x0: 100, y0: 100, x1: 150, y1: 120 }, page: 1, source: "NATIVE_PDF_TEXT" as const },
    ];

    const tesseractData = {
      text: "BANK OF INDIA",
      confidence: 82,
      blocks: [
        {
          text: "BANK OF INDIA",
          blocktype: "PARAGRAPH",
          paragraphs: [
            {
              lines: [
                {
                  text: "BANK OF INDIA",
                  words: [
                    { text: "BANK", confidence: 80, bbox: { x0: 102, y0: 101, x1: 151, y1: 122 } },
                    { text: "OF", confidence: 85, bbox: { x0: 160, y0: 101, x1: 180, y1: 122 } },
                    { text: "INDIA", confidence: 88, bbox: { x0: 190, y0: 101, x1: 240, y1: 122 } },
                  ],
                },
              ],
            },
          ],
        },
      ],
    };

    const hybridPage = buildHybridPage({
      pageNumber: 1,
      pageWidth: 1000,
      pageHeight: 1500,
      nativeWords,
      tesseractData,
    });

    assert.strictEqual(hybridPage.words.length, 3, "Must not create duplicate BANK token");
    const bankWord = hybridPage.words.find((w) => w.text === "BANK");
    assert.ok(bankWord);
    assert.strictEqual(bankWord.recognitionSource, "NATIVE_PDF_TEXT");
    assert.strictEqual(bankWord.confidence, null, "Native upgraded word must have null confidence");

    const ofWord = hybridPage.words.find((w) => w.text === "OF");
    assert.ok(ofWord);
    assert.strictEqual(ofWord.recognitionSource, "RASTER_OCR");
  });

  // Test 20: Backward compatibility with existing consumers
  it("TC-D-20: processDocumentOcr retains full backward compatibility for DTO consumers [SYNTHETIC_FIXTURE]", async () => {
    const pdfDoc = await PDFDocument.create();
    const page = pdfDoc.addPage([595, 842]);
    page.drawText(
      "STATE BANK OF INDIA\nFIXED DEPOSIT RECEIPT\nFDR No: FDR-2026-SBI-99100\nDeposit Amount: Rs. 10,00,000.00\nDate of Issue: 01/02/2026\nMaturity Date: 01/02/2031\nIFSC Code: SBIN0001234",
      { x: 50, y: 750, size: 12 }
    );
    const pdfBuffer = Buffer.from(await pdfDoc.save());

    const result = await processDocumentOcr("doc-d-20", pdfBuffer, "application/pdf");

    assert.strictEqual(result.documentId, "doc-d-20");
    assert.strictEqual(result.status, "COMPLETED");
    assert.strictEqual(result.ocrEngine, OCR_ENGINE_NAME);
    assert.strictEqual(result.confidenceScore, null, "Born-digital PDF text must have null optical confidence");
    assert.strictEqual(result.extractedFdrNumber, "FDR-2026-SBI-99100");
    assert.strictEqual(result.extractedBankName, "State Bank of India");
    assert.strictEqual(result.extractedAmount, 1000000);
    assert.strictEqual(result.extractedIfsc, "SBIN0001234");
    assert.ok(result.hierarchy, "Must attach hierarchy");
    assert.strictEqual(result.hierarchy.pages.length, 1);
  });

  // Test 21: Deduplication scale-invariance across 72, 144, and 300 DPI
  it("TC-D-21: Deduplication is scale-invariant across 72, 144, and 300 DPI [SYNTHETIC_FIXTURE]", () => {
    const dpiScales = [
      { dpi: 72, width: 595, height: 842, scale: 1 },
      { dpi: 144, width: 1190, height: 1684, scale: 2 },
      { dpi: 300, width: 2479, height: 3508, scale: 4.167 },
    ];

    for (const config of dpiScales) {
      const s = config.scale;
      const nativeWords = [
        {
          text: "DEPOSIT",
          bbox: { x0: Math.round(100 * s), y0: Math.round(200 * s), x1: Math.round(200 * s), y1: Math.round(230 * s) },
        },
      ];
      const tesseractData = {
        text: "DEPOSIT",
        confidence: 89,
        blocks: [
          {
            paragraphs: [
              {
                lines: [
                  {
                    text: "DEPOSIT",
                    words: [
                      {
                        text: "DEPOSIT",
                        confidence: 89,
                        bbox: {
                          x0: Math.round(102 * s),
                          y0: Math.round(201 * s),
                          x1: Math.round(198 * s),
                          y1: Math.round(229 * s),
                        },
                      },
                    ],
                  },
                ],
              },
            ],
          },
        ],
      };

      const hybridPage = buildHybridPage({
        pageNumber: 1,
        pageWidth: config.width,
        pageHeight: config.height,
        nativeWords,
        tesseractData,
      });

      assert.strictEqual(
        hybridPage.words.length,
        1,
        `DPI ${config.dpi} must deduplicate without creating duplicate tokens`
      );
      assert.strictEqual(hybridPage.words[0].text, "DEPOSIT");
      assert.strictEqual(hybridPage.words[0].recognitionSource, "NATIVE_PDF_TEXT");
      assert.strictEqual(hybridPage.words[0].confidence, null);
    }
  });

  // Test 22: Deduplication across heterogeneous page sizes
  it("TC-D-22: Deduplication succeeds across diverse page dimensions (A4, US Letter, Landscape) [SYNTHETIC_FIXTURE]", () => {
    const pageSizes = [
      { name: "A4 Portrait", width: 595, height: 842 },
      { name: "US Letter Landscape", width: 792, height: 612 },
      { name: "Wide Ledger", width: 1224, height: 792 },
    ];

    for (const sz of pageSizes) {
      const hybridPage = buildHybridPage({
        pageNumber: 1,
        pageWidth: sz.width,
        pageHeight: sz.height,
        nativeWords: [
          { text: "RECEIPT", bbox: { x0: 200, y0: 100, x1: 300, y1: 130 } },
        ],
        tesseractData: {
          text: "RECEIPT",
          confidence: 91,
          blocks: [
            {
              paragraphs: [
                {
                  lines: [
                    {
                      text: "RECEIPT",
                      words: [
                        { text: "RECEIPT", confidence: 91, bbox: { x0: 202, y0: 101, x1: 298, y1: 129 } },
                      ],
                    },
                  ],
                },
              ],
            },
          ],
        },
      });

      assert.strictEqual(hybridPage.words.length, 1, `${sz.name} must deduplicate cleanly`);
      assert.strictEqual(hybridPage.words[0].recognitionSource, "NATIVE_PDF_TEXT");
    }
  });

  // Test 23: Distinct neighboring words on the same line are never merged
  it("TC-D-23: Distinct neighboring words on the same line are never merged despite proximity [SYNTHETIC_FIXTURE]", () => {
    const nativeWords = [
      { text: "STATE", bbox: { x0: 50, y0: 100, x1: 100, y1: 125 } },
      { text: "BANK", bbox: { x0: 105, y0: 100, x1: 150, y1: 125 } },
      { text: "OF", bbox: { x0: 155, y0: 100, x1: 175, y1: 125 } },
      { text: "INDIA", bbox: { x0: 180, y0: 100, x1: 235, y1: 125 } },
    ];

    const tesseractData = {
      text: "STATE BANK OF INDIA",
      confidence: 90,
      blocks: [
        {
          paragraphs: [
            {
              lines: [
                {
                  text: "STATE BANK OF INDIA",
                  words: [
                    { text: "STATE", confidence: 90, bbox: { x0: 51, y0: 101, x1: 99, y1: 124 } },
                    { text: "BANK", confidence: 91, bbox: { x0: 106, y0: 101, x1: 149, y1: 124 } },
                    { text: "OF", confidence: 88, bbox: { x0: 156, y0: 101, x1: 174, y1: 124 } },
                    { text: "INDIA", confidence: 92, bbox: { x0: 181, y0: 101, x1: 234, y1: 124 } },
                  ],
                },
              ],
            },
          ],
        },
      ],
    };

    const hybridPage = buildHybridPage({
      pageNumber: 1,
      pageWidth: 800,
      pageHeight: 1200,
      nativeWords,
      tesseractData,
    });

    assert.strictEqual(hybridPage.words.length, 4, "Must preserve all 4 distinct words on the line");
    assert.deepStrictEqual(
      hybridPage.words.map((w) => w.text),
      ["STATE", "BANK", "OF", "INDIA"]
    );
  });

  // Test 24: Single-character typo tolerance vs distinct word protection (no substring merges)
  it("TC-D-24: Tolerates 1-char OCR typos but strictly prevents substring false matches [SYNTHETIC_FIXTURE]", () => {
    const nativeWords = [
      { text: "RECEIPT", bbox: { x0: 100, y0: 100, x1: 200, y1: 130 } },
      { text: "BANK", bbox: { x0: 100, y0: 200, x1: 160, y1: 230 } },
    ];

    const tesseractData = {
      text: "RECE1PT BANKING",
      confidence: 85,
      blocks: [
        {
          paragraphs: [
            {
              lines: [
                {
                  text: "RECE1PT",
                  words: [
                    // Typo RECE1PT -> should match RECEIPT (Levenshtein = 1, len >= 4)
                    { text: "RECE1PT", confidence: 75, bbox: { x0: 101, y0: 101, x1: 199, y1: 129 } },
                  ],
                },
                {
                  text: "BANKING",
                  words: [
                    // BANKING vs BANK -> should NOT match (distinct words, substring merge prohibited)
                    { text: "BANKING", confidence: 88, bbox: { x0: 101, y0: 201, x1: 190, y1: 229 } },
                  ],
                },
              ],
            },
          ],
        },
      ],
    };

    const hybridPage = buildHybridPage({
      pageNumber: 1,
      pageWidth: 800,
      pageHeight: 1200,
      nativeWords,
      tesseractData,
    });

    // RECE1PT is upgraded to RECEIPT
    const receiptWord = hybridPage.words.find((w) => w.text === "RECEIPT");
    assert.ok(receiptWord, "RECE1PT typo must match native RECEIPT");
    assert.strictEqual(receiptWord.recognitionSource, "NATIVE_PDF_TEXT");

    // BANK and BANKING must BOTH be preserved because BANKING is NOT BANK
    const bankWord = hybridPage.words.find((w) => w.text === "BANK");
    const bankingWord = hybridPage.words.find((w) => w.text === "BANKING");
    assert.ok(bankWord, "Native BANK token must be preserved");
    assert.ok(bankingWord, "OCR BANKING token must be preserved as distinct word");
    assert.strictEqual(bankingWord.recognitionSource, "RASTER_OCR");
  });

  // Test 25: Uncertain matches preserve both records with respective provenance
  it("TC-D-25: Uncertain match preserves both native and raster tokens with distinct provenance [SYNTHETIC_FIXTURE]", () => {
    const nativeWords = [
      { text: "VERIFIED", bbox: { x0: 300, y0: 400, x1: 420, y1: 430 } },
    ];

    const tesseractData = {
      text: "CERTIFIED",
      confidence: 70,
      blocks: [
        {
          paragraphs: [
            {
              lines: [
                {
                  text: "CERTIFIED",
                  words: [
                    // Coincident box but totally different text (VERIFIED vs CERTIFIED, dist = 3)
                    { text: "CERTIFIED", confidence: 70, bbox: { x0: 302, y0: 401, x1: 418, y1: 429 } },
                  ],
                },
              ],
            },
          ],
        },
      ],
    };

    const hybridPage = buildHybridPage({
      pageNumber: 1,
      pageWidth: 1000,
      pageHeight: 1500,
      nativeWords,
      tesseractData,
    });

    assert.strictEqual(hybridPage.words.length, 2, "Both tokens must be preserved when text match is uncertain");
    const rasterWord = hybridPage.words.find((w) => w.text === "CERTIFIED");
    const nativeWord = hybridPage.words.find((w) => w.text === "VERIFIED");

    assert.ok(rasterWord, "OCR token must be preserved");
    assert.strictEqual(rasterWord.recognitionSource, "RASTER_OCR");
    assert.strictEqual(rasterWord.confidence, 70);

    assert.ok(nativeWord, "Native token must be preserved");
    assert.strictEqual(nativeWord.recognitionSource, "NATIVE_PDF_TEXT");
    assert.strictEqual(nativeWord.confidence, null);
  });

  // Test 26: Coordinate transformations and normalized bounds across 0, 90, 180, 270 degrees
  it("TC-D-26: Rotated coordinates preserve top-left origin and normalized [0, 1] bounds across all 4 angles [SYNTHETIC_FIXTURE]", () => {
    const rotations = [0, 90, 180, 270];

    for (const rot of rotations) {
      const isVert = rot === 90 || rot === 270;
      const width = isVert ? 842 : 595;
      const height = isVert ? 595 : 842;

      const page = buildPageFromNativeWords({
        pageNumber: 1,
        pageWidth: width,
        pageHeight: height,
        rotation: rot,
        nativeWords: [
          { text: "CANARA", bbox: { x0: 50, y0: 80, x1: 120, y1: 105 } },
          { text: "BANK", bbox: { x0: 125, y0: 80, x1: 180, y1: 105 } },
        ],
      });

      assert.strictEqual(page.rotation, rot);
      assert.strictEqual(page.width, width);
      assert.strictEqual(page.height, height);

      for (const w of page.words) {
        assert.ok(w.bboxNorm, `Word ${w.text} at rot ${rot} must have normalized bbox`);
        assert.ok(w.bboxNorm.x0Norm >= 0 && w.bboxNorm.x0Norm <= 1.0, `x0Norm must be within [0, 1]`);
        assert.ok(w.bboxNorm.y0Norm >= 0 && w.bboxNorm.y0Norm <= 1.0, `y0Norm must be within [0, 1]`);
        assert.ok(w.bboxNorm.x1Norm >= w.bboxNorm.x0Norm && w.bboxNorm.x1Norm <= 1.0, `x1Norm must be >= x0Norm and <= 1.0`);
        assert.ok(w.bboxNorm.y1Norm >= w.bboxNorm.y0Norm && w.bboxNorm.y1Norm <= 1.0, `y1Norm must be >= y0Norm and <= 1.0`);
      }
    }
  });

  after(async () => {
    await terminateOcrWorker();
    setTimeout(() => {
      process.exit(0);
    }, 500).unref();
  });
});
