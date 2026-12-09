/**
 * FDR Guardian AI — Stage C: OCR Structure Builder & Word-Level Extraction Test Suite
 * Problem Statement: SIH 2026 — SIH26265
 * Stage C: Complete Word-Level OCR and Structural Extraction
 *
 * NOTE: All fixtures in this suite are strictly synthetic software test fixtures
 * designed solely for testing deterministic mapping, structural invariants, coordinate
 * transformations, and failure semantics. None of these fixtures represent genuine
 * FDR documents, real bank verifications, or OCR accuracy evidence.
 */

import { describe, it } from "node:test";
import assert from "node:assert";

import {
  buildWordId,
  buildLineId,
  buildBlockId,
  normalizeRawText,
  mapTesseractBlockType,
  createSafeBoundingBoxes,
  computeEnclosingBoundingBox,
  buildEmptyStandardFields,
  buildHierarchyFromTesseract,
  buildHierarchyFromNativePdf,
  buildFailedOcrResult,
} from "../ocrStructureBuilder.ts";
import {
  validateOcrDocumentResult,
  validateOcrPage,
  validateOcrBlock,
  validateOcrLine,
  validateOcrWord,
  type OcrEngineError,
} from "../types.ts";

describe("Stage C: Deterministic ID Generation & String Normalization", () => {
  it("TC-C-01: Generates deterministic, collision-free IDs for words, lines, and blocks", () => {
    const wordId1 = buildWordId(1, 1);
    const wordId42 = buildWordId(1, 42);
    const wordIdPage2 = buildWordId(2, 5);
    const lineId = buildLineId(1, 3);
    const blockId = buildBlockId(1, 2);

    assert.strictEqual(wordId1, "p1_w0001");
    assert.strictEqual(wordId42, "p1_w0042");
    assert.strictEqual(wordIdPage2, "p2_w0005");
    assert.strictEqual(lineId, "p1_l0003");
    assert.strictEqual(blockId, "p1_b0002");

    // Verify determinism across multiple invocations
    assert.strictEqual(buildWordId(1, 42), wordId42);
    assert.strictEqual(buildLineId(1, 3), lineId);
    assert.strictEqual(buildBlockId(1, 2), blockId);
  });

  it("TC-C-02: Preserves exact raw text and computes normalizedText separately", () => {
    const rawMessyText = "  STATE   BANK   OF   INDIA\r\nCOMMERCIAL  BRANCH  \r\n";
    const normalized = normalizeRawText(rawMessyText);

    assert.strictEqual(rawMessyText.includes("\r\n"), true);
    assert.strictEqual(normalized, "STATE BANK OF INDIA\nCOMMERCIAL BRANCH");
    assert.strictEqual(normalized.includes("\r"), false);
  });
});

describe("Stage C: Coordinate Mapping & Non-Fabrication Invariants", () => {
  it("TC-C-03: Maps valid pixel bounding box to both pixel and normalized [0, 1] boxes", () => {
    const rawBbox = { x0: 160, y0: 220, x1: 800, y1: 440 };
    const { bbox, bboxNorm } = createSafeBoundingBoxes(rawBbox, 1600, 2200, "RASTER_PIXEL");

    assert.ok(bbox);
    assert.ok(bboxNorm);
    assert.strictEqual(bbox.x0, 160);
    assert.strictEqual(bbox.y0, 220);
    assert.strictEqual(bbox.x1, 800);
    assert.strictEqual(bbox.y1, 440);
    assert.strictEqual(bbox.coordinateSpace, "RASTER_PIXEL");
    assert.strictEqual(bbox.sourceWidth, 1600);
    assert.strictEqual(bbox.sourceHeight, 2200);

    assert.strictEqual(bboxNorm.x0Norm, 0.1);
    assert.strictEqual(bboxNorm.y0Norm, 0.1);
    assert.strictEqual(bboxNorm.x1Norm, 0.5);
    assert.strictEqual(bboxNorm.y1Norm, 0.2);
  });

  it("TC-C-04: Leaves bounding box undefined when engine provides missing, null, or invalid coordinates", () => {
    const missingBoxes = [
      undefined,
      null,
      { x0: NaN, y0: 0, x1: 100, y1: 50 },
      { x0: 100, y0: 50, x1: 50, y1: 20 }, // inverted
      { x0: 0, y0: 0, x1: 100, y1: 100 }, // with 0 source dimensions
    ];

    for (const raw of missingBoxes) {
      const sourceW = raw && raw.x1 === 100 && raw.y1 === 100 ? 0 : 1000;
      const { bbox, bboxNorm } = createSafeBoundingBoxes(raw as Parameters<typeof createSafeBoundingBoxes>[0], sourceW, 1000, "RASTER_PIXEL");
      assert.strictEqual(bbox, undefined, "Missing/invalid coordinates must NOT produce a bounding box");
      assert.strictEqual(bboxNorm, undefined, "Missing/invalid coordinates must NOT produce a normalized box");
    }
  });

  it("TC-C-05: Computes minimal enclosing bounding box from child bounding boxes correctly", () => {
    // Enclosing rectangle rule:
    // left = min(x0) = 50
    // top = min(y0) = 95
    // right = max(x1) = 300
    // bottom = max(y1) = 135
    const box1 = createSafeBoundingBoxes({ x0: 50, y0: 100, x1: 150, y1: 130 }, 1000, 1000, "RASTER_PIXEL").bbox;
    const box2 = createSafeBoundingBoxes({ x0: 160, y0: 95, x1: 300, y1: 135 }, 1000, 1000, "RASTER_PIXEL").bbox;

    const enclosing = computeEnclosingBoundingBox([box1, box2], 1000, 1000, "RASTER_PIXEL");
    assert.ok(enclosing.bbox);
    assert.strictEqual(enclosing.bbox.x0, 50, "left must be minimum word left coordinate");
    assert.strictEqual(enclosing.bbox.y0, 95, "top must be minimum word top coordinate");
    assert.strictEqual(enclosing.bbox.x1, 300, "right must be maximum word right coordinate");
    assert.strictEqual(enclosing.bbox.y1, 135, "bottom must be maximum word bottom coordinate");
  });

  it("TC-C-05B: Enforces coordinate-space consistency and rejects incompatible spaces", () => {
    const rasterBox = createSafeBoundingBoxes({ x0: 50, y0: 100, x1: 150, y1: 130 }, 1000, 1000, "RASTER_PIXEL").bbox;
    const pdfBox = createSafeBoundingBoxes({ x0: 200, y0: 200, x1: 400, y1: 250 }, 1000, 1000, "PDF_POINT").bbox;

    // Aggregating in RASTER_PIXEL space must reject the incompatible PDF_POINT box
    const enclosing = computeEnclosingBoundingBox([rasterBox, pdfBox], 1000, 1000, "RASTER_PIXEL");
    assert.ok(enclosing.bbox);
    assert.strictEqual(enclosing.bbox.x0, 50);
    assert.strictEqual(enclosing.bbox.x1, 150, "Incompatible PDF_POINT box must not contaminate RASTER_PIXEL aggregation");
    assert.strictEqual(enclosing.bbox.coordinateSpace, "RASTER_PIXEL");

    // Aggregating only incompatible boxes must return undefined (zero coordinate invention)
    const incompatibleOnly = computeEnclosingBoundingBox([pdfBox], 1000, 1000, "RASTER_PIXEL");
    assert.strictEqual(incompatibleOnly.bbox, undefined);
    assert.strictEqual(incompatibleOnly.bboxNorm, undefined);
  });

  it("TC-C-05C: Rejects invalid or inverted child boxes without inventing coordinates", () => {
    const invalidBoxes = [
      { x0: 200, y0: 100, x1: 100, y1: 150, coordinateSpace: "RASTER_PIXEL" as const, sourceWidth: 1000, sourceHeight: 1000 }, // inverted x
      { x0: 50, y0: 300, x1: 150, y1: 200, coordinateSpace: "RASTER_PIXEL" as const, sourceWidth: 1000, sourceHeight: 1000 }, // inverted y
      { x0: NaN, y0: 100, x1: 150, y1: 150, coordinateSpace: "RASTER_PIXEL" as const, sourceWidth: 1000, sourceHeight: 1000 }, // NaN
      undefined,
    ];

    const result = computeEnclosingBoundingBox(invalidBoxes, 1000, 1000, "RASTER_PIXEL");
    assert.strictEqual(result.bbox, undefined, "Invalid boxes must strictly result in undefined");
    assert.strictEqual(result.bboxNorm, undefined);
  });
});

describe("Stage C: Tesseract WASM Hierarchy Mapping", () => {
  it("TC-C-06: Maps full Tesseract block/para/line/word tree into canonical hierarchy", () => {
    const mockTessData = {
      text: "STATE BANK OF INDIA\nFIXED DEPOSIT RECEIPT",
      confidence: 96.5,
      blocks: [
        {
          text: "STATE BANK OF INDIA",
          confidence: 98.0,
          bbox: { x0: 50, y0: 40, x1: 350, y1: 70 },
          blocktype: "HEADING_TEXT",
          paragraphs: [
            {
              text: "STATE BANK OF INDIA",
              confidence: 98.0,
              bbox: { x0: 50, y0: 40, x1: 350, y1: 70 },
              lines: [
                {
                  text: "STATE BANK OF INDIA",
                  confidence: 98.0,
                  bbox: { x0: 50, y0: 40, x1: 350, y1: 70 },
                  words: [
                    { text: "STATE", confidence: 99.0, bbox: { x0: 50, y0: 40, x1: 120, y1: 70 } },
                    { text: "BANK", confidence: 98.0, bbox: { x0: 130, y0: 40, x1: 190, y1: 70 } },
                    { text: "OF", confidence: 99.0, bbox: { x0: 200, y0: 40, x1: 230, y1: 70 } },
                    { text: "INDIA", confidence: 96.0, bbox: { x0: 240, y0: 40, x1: 350, y1: 70 } },
                  ],
                },
              ],
            },
          ],
        },
        {
          text: "FIXED DEPOSIT RECEIPT",
          confidence: 95.0,
          bbox: { x0: 50, y0: 90, x1: 400, y1: 120 },
          blocktype: "FLOWING_TEXT",
          paragraphs: [
            {
              text: "FIXED DEPOSIT RECEIPT",
              confidence: 95.0,
              bbox: { x0: 50, y0: 90, x1: 400, y1: 120 },
              lines: [
                {
                  text: "FIXED DEPOSIT RECEIPT",
                  confidence: 95.0,
                  bbox: { x0: 50, y0: 90, x1: 400, y1: 120 },
                  words: [
                    { text: "FIXED", confidence: 95.0, bbox: { x0: 50, y0: 90, x1: 130, y1: 120 } },
                    { text: "DEPOSIT", confidence: 96.0, bbox: { x0: 140, y0: 90, x1: 250, y1: 120 } },
                    { text: "RECEIPT", confidence: 94.0, bbox: { x0: 260, y0: 90, x1: 400, y1: 120 } },
                  ],
                },
              ],
            },
          ],
        },
      ],
    };

    const docResult = buildHierarchyFromTesseract({
      documentId: "doc_test_c_001",
      tesseractData: mockTessData,
      imageWidth: 1000,
      imageHeight: 1400,
      mimeType: "image/png",
    });

    const validation = validateOcrDocumentResult(docResult);
    assert.strictEqual(validation.isValid, true);
    assert.strictEqual(docResult.pages.length, 1);
    assert.strictEqual(docResult.blocks.length, 2);
    assert.strictEqual(docResult.lines.length, 2);
    assert.strictEqual(docResult.words.length, 7);

    // Verify parent-child ID linkages
    const word0 = docResult.words[0];
    assert.strictEqual(word0.id, "p1_w0001");
    assert.strictEqual(word0.text, "STATE");
    assert.strictEqual(word0.lineId, "p1_l0001");
    assert.strictEqual(word0.blockId, "p1_b0001");
    assert.strictEqual(word0.readingOrder, 0);

    const block0 = docResult.blocks[0];
    assert.strictEqual(block0.blockType, "HEADING");
    assert.strictEqual(block0.structuralInference?.inferredBy, "TESSERACT_WASM_LAYOUT");
    assert.strictEqual(block0.structuralInference?.isEstimated, false);

    const block1 = docResult.blocks[1];
    assert.strictEqual(block1.blockType, "PARAGRAPH");
  });

  it("TC-C-07: Correctly handles words with null or missing confidence values", () => {
    const tessDataNullConf = {
      text: "SPECIAL CLAUSE",
      confidence: 80.0,
      blocks: [
        {
          text: "SPECIAL CLAUSE",
          blocktype: "UNKNOWN",
          paragraphs: [
            {
              lines: [
                {
                  words: [
                    { text: "SPECIAL", confidence: NaN, bbox: { x0: 10, y0: 10, x1: 80, y1: 30 } },
                    { text: "CLAUSE", confidence: undefined as unknown as number, bbox: { x0: 90, y0: 10, x1: 160, y1: 30 } },
                  ],
                },
              ],
            },
          ],
        },
      ],
    };

    const docResult = buildHierarchyFromTesseract({
      documentId: "doc_test_null_conf",
      tesseractData: tessDataNullConf,
      imageWidth: 800,
      imageHeight: 600,
    });

    assert.strictEqual(docResult.words[0].confidence, null);
    assert.strictEqual(docResult.words[1].confidence, null);
    assert.strictEqual(docResult.lines[0].confidence, null);
  });

  it("TC-C-08: Falls back to UNKNOWN block type when engine blocktype is unclassified", () => {
    assert.strictEqual(mapTesseractBlockType("RANDOM_CUSTOM_TYPE"), "UNKNOWN");
    assert.strictEqual(mapTesseractBlockType(undefined), "UNKNOWN");
    assert.strictEqual(mapTesseractBlockType(""), "UNKNOWN");
  });
});

describe("Stage C: Native PDF Vector Text Hierarchy Mapping", () => {
  it("TC-C-09: Clusters native PDF word tokens into structured lines and paragraphs", () => {
    const nativeWords = [
      { text: "CANARA", bbox: { x0: 50, y0: 50, x1: 120, y1: 65 }, page: 1, source: "NATIVE_PDF_TEXT" as const },
      { text: "BANK", bbox: { x0: 125, y0: 50, x1: 175, y1: 65 }, page: 1, source: "NATIVE_PDF_TEXT" as const },
      { text: "FDR", bbox: { x0: 50, y0: 90, x1: 90, y1: 105 }, page: 1, source: "NATIVE_PDF_TEXT" as const },
      { text: "No:", bbox: { x0: 95, y0: 90, x1: 125, y1: 105 }, page: 1, source: "NATIVE_PDF_TEXT" as const },
      { text: "CAN-11029", bbox: { x0: 130, y0: 90, x1: 220, y1: 105 }, page: 1, source: "NATIVE_PDF_TEXT" as const },
    ];

    const docResult = buildHierarchyFromNativePdf({
      documentId: "doc_native_test",
      nativeText: "CANARA BANK\nFDR No: CAN-11029",
      nativeWords,
      pageCount: 1,
      pageWidth: 600,
      pageHeight: 800,
    });

    const validation = validateOcrDocumentResult(docResult);
    assert.strictEqual(validation.isValid, true);
    assert.strictEqual(docResult.words.length, 5);
    assert.strictEqual(docResult.lines.length, 2);
    assert.strictEqual(docResult.lines[0].text, "CANARA BANK");
    assert.strictEqual(docResult.lines[1].text, "FDR No: CAN-11029");
  });
});

describe("Stage C: Failure Semantics & Non-Fabrication Invariants (Section 6)", () => {
  it("TC-C-10: buildFailedOcrResult guarantees zero words, zero lines, and strictly empty text", () => {
    const ocrError: OcrEngineError = {
      category: "OCR_TIMEOUT",
      code: "ERR_OCR_TIMEOUT",
      message: "OCR processing timed out after 15000ms",
      retryable: true,
      timestamp: new Date().toISOString(),
    };

    const failedResult = buildFailedOcrResult({
      documentId: "doc_failed_001",
      mimeType: "application/pdf",
      error: ocrError,
      durationMs: 15001,
    });

    assert.strictEqual(failedResult.status, "FAILED");
    assert.strictEqual(failedResult.fullText, ""); // NEVER placeholder text!
    assert.strictEqual(failedResult.words.length, 0); // NEVER fabricated words!
    assert.strictEqual(failedResult.lines.length, 0);
    assert.strictEqual(failedResult.blocks.length, 0);
    assert.strictEqual(failedResult.pages.length, 0);
    assert.strictEqual(failedResult.error?.category, "OCR_TIMEOUT");

    // Failed result must strictly NOT generate placeholder candidates
    assert.strictEqual(failedResult.fieldCandidates, null, "Failed OCR result must have null fieldCandidates");
  });

  it("TC-C-10B: Unsuccessful recognition produces strictly null confidence and zero placeholder candidates", () => {
    const error: OcrEngineError = {
      category: "OCR_INITIALIZATION_FAILED",
      code: "ERR_INIT",
      message: "Tesseract WASM binary load failed",
      retryable: false,
      timestamp: new Date().toISOString(),
    };
    const failedResult = buildFailedOcrResult({
      documentId: "doc_init_fail",
      mimeType: "image/png",
      error,
    });

    assert.strictEqual(failedResult.status, "FAILED");
    assert.strictEqual(failedResult.fieldCandidates, null, "fieldCandidates must be null");
    assert.strictEqual(failedResult.words.length, 0);
    assert.strictEqual(failedResult.lines.length, 0);
    assert.strictEqual(failedResult.blocks.length, 0);
    assert.strictEqual(failedResult.pages.length, 0);
  });

  it("TC-C-11: Emits SPARSE_TEXT warning when recognized words are fewer than 5", () => {
    const sparseTessData = {
      text: "STAMP ONLY",
      confidence: 85.0,
      blocks: [
        {
          text: "STAMP ONLY",
          paragraphs: [
            {
              lines: [
                {
                  words: [
                    { text: "STAMP", confidence: 85, bbox: { x0: 10, y0: 10, x1: 50, y1: 25 } },
                    { text: "ONLY", confidence: 85, bbox: { x0: 55, y0: 10, x1: 90, y1: 25 } },
                  ],
                },
              ],
            },
          ],
        },
      ],
    };

    const docResult = buildHierarchyFromTesseract({
      documentId: "doc_sparse_test",
      tesseractData: sparseTessData,
      imageWidth: 1000,
      imageHeight: 1000,
    });

    assert.ok(docResult.warnings.some((w) => w.code === "SPARSE_TEXT"));
  });

  it("TC-C-12: Emits LOW_MEAN_CONFIDENCE warning when mean confidence is below statutory threshold (60%)", () => {
    const blurryTessData = {
      text: "WORD1 WORD2 WORD3 WORD4 WORD5 WORD6",
      confidence: 45.0,
      blocks: [
        {
          paragraphs: [
            {
              lines: [
                {
                  words: [
                    { text: "WORD1", confidence: 45, bbox: { x0: 10, y0: 10, x1: 50, y1: 25 } },
                    { text: "WORD2", confidence: 40, bbox: { x0: 55, y0: 10, x1: 90, y1: 25 } },
                    { text: "WORD3", confidence: 48, bbox: { x0: 95, y0: 10, x1: 130, y1: 25 } },
                    { text: "WORD4", confidence: 52, bbox: { x0: 135, y0: 10, x1: 170, y1: 25 } },
                    { text: "WORD5", confidence: 42, bbox: { x0: 175, y0: 10, x1: 210, y1: 25 } },
                    { text: "WORD6", confidence: 44, bbox: { x0: 215, y0: 10, x1: 250, y1: 25 } },
                  ],
                },
              ],
            },
          ],
        },
      ],
    };

    const docResult = buildHierarchyFromTesseract({
      documentId: "doc_blurry_test",
      tesseractData: blurryTessData,
      imageWidth: 1000,
      imageHeight: 1000,
    });

    assert.ok(docResult.warnings.some((w) => w.code === "LOW_MEAN_CONFIDENCE"));
  });
});
