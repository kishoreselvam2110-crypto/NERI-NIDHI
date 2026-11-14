/**
 * FDR Guardian AI — OCR Type Hierarchy & Coordinate Contract Test Suite
 * Problem Statement: SIH 2026 — SIH26265
 * Stage B: Unified OCR Types & Hierarchical Result Schema
 *
 * NOTE: All fixtures in this suite are strictly synthetic software type-test
 * fixtures designed solely for verifying TypeScript schema contracts and runtime
 * validation helpers. None of these fixtures represent genuine FDR documents,
 * real bank verifications, or OCR accuracy evidence.
 */

import { describe, it } from "node:test";
import assert from "node:assert";

import {
  type OcrDocumentResult,
  type OcrPage,
  type OcrBlock,
  type OcrLine,
  type OcrWord,
  type OcrBoundingBox,
  type OcrNormalizedBoundingBox,
  type OcrFieldCandidate,
  type OcrStandardFields,
  type OcrFieldStatus,
  type OcrErrorCode,
  type OcrEngineError,
  type OcrQualityWarning,
  type DocumentOcrExtractionResultDto,
  type ExtractedFieldCandidate,
  validateOcrBoundingBox,
  validateOcrNormalizedBoundingBox,
  validateOcrWord,
  validateOcrLine,
  validateOcrBlock,
  validateOcrPage,
  validateOcrFieldCandidate,
  validateOcrDocumentResult,
  normalizeBoundingBox,
  denormalizeBoundingBox,
} from "../types.ts";

describe("Stage B: OCR Coordinate Contract & Bounding Box Validation", () => {
  it("TC-B-01: Validates original bounding box with valid raster pixel coordinates", () => {
    const validBox: OcrBoundingBox = {
      x0: 100,
      y0: 150,
      x1: 450,
      y1: 220,
      coordinateSpace: "RASTER_PIXEL",
      sourceWidth: 1600,
      sourceHeight: 2200,
    };

    const result = validateOcrBoundingBox(validBox);
    assert.strictEqual(result.isValid, true);
    assert.strictEqual(result.errors.length, 0);
  });

  it("TC-B-02: Validates original bounding box with PDF point coordinates (72 DPI)", () => {
    const pdfBox: OcrBoundingBox = {
      x0: 72,
      y0: 144,
      x1: 288,
      y1: 180,
      coordinateSpace: "PDF_POINT",
      sourceWidth: 595,
      sourceHeight: 842,
    };

    const result = validateOcrBoundingBox(pdfBox);
    assert.strictEqual(result.isValid, true);
    assert.strictEqual(result.errors.length, 0);
  });

  it("TC-B-03: Rejects bounding box with inverted coordinates (x1 < x0 or y1 < y0)", () => {
    const invertedBox: OcrBoundingBox = {
      x0: 450,
      y0: 220,
      x1: 100,
      y1: 150,
      coordinateSpace: "RASTER_PIXEL",
      sourceWidth: 1600,
      sourceHeight: 2200,
    };

    const result = validateOcrBoundingBox(invertedBox);
    assert.strictEqual(result.isValid, false);
    assert.ok(result.errors.some((e) => e.includes("x1 (100) cannot be less than x0 (450)")));
    assert.ok(result.errors.some((e) => e.includes("y1 (150) cannot be less than y0 (220)")));
  });

  it("TC-B-04: Rejects bounding box containing NaN, Infinity, or non-finite numbers", () => {
    const nanBox = {
      x0: NaN,
      y0: 100,
      x1: Infinity,
      y1: 200,
      coordinateSpace: "RASTER_PIXEL",
      sourceWidth: 1600,
      sourceHeight: 2200,
    };

    const result = validateOcrBoundingBox(nanBox);
    assert.strictEqual(result.isValid, false);
    assert.ok(result.errors.some((e) => e.includes("x0 must be a finite number")));
    assert.ok(result.errors.some((e) => e.includes("x1 must be a finite number")));
  });

  it("TC-B-05: Rejects bounding box with non-positive source dimensions", () => {
    const invalidDimensionsBox = {
      x0: 10,
      y0: 10,
      x1: 50,
      y1: 50,
      coordinateSpace: "RASTER_PIXEL",
      sourceWidth: 0,
      sourceHeight: -100,
    };

    const result = validateOcrBoundingBox(invalidDimensionsBox);
    assert.strictEqual(result.isValid, false);
    assert.ok(result.errors.some((e) => e.includes("sourceWidth must be a positive finite number")));
    assert.ok(result.errors.some((e) => e.includes("sourceHeight must be a positive finite number")));
  });

  it("TC-B-06: Validates normalized bounding box within inclusive [0, 1] interval", () => {
    const validNormBox: OcrNormalizedBoundingBox = {
      x0Norm: 0.05,
      y0Norm: 0.1,
      x1Norm: 0.45,
      y1Norm: 0.25,
    };

    const result = validateOcrNormalizedBoundingBox(validNormBox);
    assert.strictEqual(result.isValid, true);
    assert.strictEqual(result.errors.length, 0);
  });

  it("TC-B-07: Validates normalized bounding box exact boundary conditions (0.0 and 1.0)", () => {
    const fullPageNormBox: OcrNormalizedBoundingBox = {
      x0Norm: 0.0,
      y0Norm: 0.0,
      x1Norm: 1.0,
      y1Norm: 1.0,
    };

    const result = validateOcrNormalizedBoundingBox(fullPageNormBox);
    assert.strictEqual(result.isValid, true);
    assert.strictEqual(result.errors.length, 0);
  });

  it("TC-B-08: Rejects normalized bounding box with out-of-range coordinates (< 0 or > 1)", () => {
    const outOfRangeBox = {
      x0Norm: -0.05,
      y0Norm: 0.2,
      x1Norm: 1.15,
      y1Norm: 0.8,
    };

    const result = validateOcrNormalizedBoundingBox(outOfRangeBox);
    assert.strictEqual(result.isValid, false);
    assert.ok(result.errors.some((e) => e.includes("x0Norm (-0.05) must be in the inclusive interval [0, 1]")));
    assert.ok(result.errors.some((e) => e.includes("x1Norm (1.15) must be in the inclusive interval [0, 1]")));
  });

  it("TC-B-09: Correctly converts and clamps pixel box to normalized box", () => {
    const pixelBox: OcrBoundingBox = {
      x0: 160,
      y0: 220,
      x1: 800,
      y1: 440,
      coordinateSpace: "RASTER_PIXEL",
      sourceWidth: 1600,
      sourceHeight: 2200,
    };

    const norm = normalizeBoundingBox(pixelBox);
    assert.ok(norm);
    assert.strictEqual(norm.x0Norm, 0.1);
    assert.strictEqual(norm.y0Norm, 0.1);
    assert.strictEqual(norm.x1Norm, 0.5);
    assert.strictEqual(norm.y1Norm, 0.2);
  });

  it("TC-B-10: Correctly denormalizes box back to pixel space with target dimensions", () => {
    const normBox: OcrNormalizedBoundingBox = {
      x0Norm: 0.25,
      y0Norm: 0.5,
      x1Norm: 0.75,
      y1Norm: 0.8,
    };

    const denorm = denormalizeBoundingBox(normBox, 1000, 2000, "RASTER_PIXEL");
    assert.ok(denorm);
    assert.strictEqual(denorm.x0, 250);
    assert.strictEqual(denorm.y0, 1000);
    assert.strictEqual(denorm.x1, 750);
    assert.strictEqual(denorm.y1, 1600);
    assert.strictEqual(denorm.coordinateSpace, "RASTER_PIXEL");
  });
});

describe("Stage B: Word, Line, Block & Page Hierarchy Validation", () => {
  it("TC-B-11: Validates canonical OcrWord token with nullable confidence and genuine bbox", () => {
    const wordWithConf: OcrWord = {
      id: "p1_w0001",
      text: "STATE",
      normalizedText: "STATE",
      pageNumber: 1,
      readingOrder: 0,
      confidence: 99.4,
      recognitionSource: "RASTER_OCR",
      language: "eng",
      bbox: {
        x0: 50,
        y0: 40,
        x1: 120,
        y1: 65,
        coordinateSpace: "RASTER_PIXEL",
        sourceWidth: 1000,
        sourceHeight: 1400,
      },
      bboxNorm: {
        x0Norm: 0.05,
        y0Norm: 0.028571,
        x1Norm: 0.12,
        y1Norm: 0.046429,
      },
    };

    const result = validateOcrWord(wordWithConf);
    assert.strictEqual(result.isValid, true);
  });

  it("TC-B-12: Accepts OcrWord with null confidence when engine does not supply confidence", () => {
    const wordNullConf: OcrWord = {
      id: "p1_w0002",
      text: "CERTIFICATE",
      pageNumber: 1,
      readingOrder: 1,
      confidence: null,
      recognitionSource: "NATIVE_PDF_TEXT",
    };

    const result = validateOcrWord(wordNullConf);
    assert.strictEqual(result.isValid, true);
  });

  it("TC-B-13: Accepts OcrWord without bounding box without fabricating zero coordinates", () => {
    const wordNoBox: OcrWord = {
      id: "p1_w0003",
      text: "CLAUSE_NOTE",
      pageNumber: 1,
      readingOrder: 2,
      confidence: 88.0,
      recognitionSource: "NATIVE_PDF_TEXT",
      // bbox intentionally omitted (never fabricated as 0,0,0,0)
    };

    const result = validateOcrWord(wordNoBox);
    assert.strictEqual(result.isValid, true);
    assert.strictEqual(wordNoBox.bbox, undefined);
    assert.strictEqual(wordNoBox.bboxNorm, undefined);
  });

  it("TC-B-14: Rejects OcrWord with empty ID, invalid pageNumber, or negative readingOrder", () => {
    const invalidWord = {
      id: "",
      text: "TEST",
      pageNumber: 0, // Invalid: must be >= 1
      readingOrder: -1, // Invalid: must be >= 0
      recognitionSource: "INVALID_SOURCE",
    };

    const result = validateOcrWord(invalidWord);
    assert.strictEqual(result.isValid, false);
    assert.ok(result.errors.some((e) => e.includes("id must be a non-empty string")));
    assert.ok(result.errors.some((e) => e.includes("pageNumber must be a positive integer >= 1")));
    assert.ok(result.errors.some((e) => e.includes("readingOrder must be an integer >= 0")));
    assert.ok(result.errors.some((e) => e.includes("recognitionSource must be 'NATIVE_PDF_TEXT'")));
  });

  it("TC-B-15: Validates OcrLine composed of valid child words", () => {
    const word1: OcrWord = {
      id: "p1_w0010",
      text: "FIXED",
      pageNumber: 1,
      readingOrder: 0,
      confidence: 98.0,
      recognitionSource: "RASTER_OCR",
      lineId: "p1_l0002",
    };
    const word2: OcrWord = {
      id: "p1_w0011",
      text: "DEPOSIT",
      pageNumber: 1,
      readingOrder: 1,
      confidence: 97.5,
      recognitionSource: "RASTER_OCR",
      lineId: "p1_l0002",
    };

    const line: OcrLine = {
      id: "p1_l0002",
      pageNumber: 1,
      blockId: "p1_b0001",
      readingOrder: 0,
      text: "FIXED DEPOSIT",
      words: [word1, word2],
      confidence: 97.75,
    };

    const result = validateOcrLine(line);
    assert.strictEqual(result.isValid, true);
  });

  it("TC-B-16: Validates OcrBlock with all 7 block types and structural inference provenance", () => {
    const validBlockTypes = [
      "HEADING",
      "PARAGRAPH",
      "TABLE",
      "KEY_VALUE",
      "HEADER",
      "FOOTER",
      "UNKNOWN",
    ] as const;

    for (const bType of validBlockTypes) {
      const block: OcrBlock = {
        id: `b_${bType.toLowerCase()}`,
        pageNumber: 1,
        blockType: bType,
        readingOrder: 1,
        text: `Sample content for ${bType}`,
        lines: [],
        confidence: 95.0,
        structuralInference: {
          inferredBy: bType === "TABLE" ? "GEOMETRIC_TABLE_DETECTOR" : "TESSERACT_LAYOUT",
          confidence: 0.85,
          isEstimated: bType === "TABLE",
          details: bType === "TABLE" ? "Inferred from grid alignment heuristic" : undefined,
        },
      };

      const result = validateOcrBlock(block);
      assert.strictEqual(result.isValid, true, `Block type ${bType} must be valid`);
    }
  });

  it("TC-B-17: Rejects OcrBlock with invalid block type", () => {
    const invalidBlock = {
      id: "b_invalid",
      pageNumber: 1,
      blockType: "NOT_A_REAL_BLOCK_TYPE",
      readingOrder: 0,
      text: "Sample text",
      lines: [],
    };

    const result = validateOcrBlock(invalidBlock);
    assert.strictEqual(result.isValid, false);
    assert.ok(result.errors.some((e) => e.includes("Invalid blockType: NOT_A_REAL_BLOCK_TYPE")));
  });

  it("TC-B-18: Validates full OcrPage contract with rotation, coordinateSpace, and blocks", () => {
    const page: OcrPage = {
      pageIndex: 0,
      pageNumber: 1,
      width: 1600,
      height: 2200,
      coordinateSpace: "RASTER_PIXEL",
      rotation: 0,
      isDigital: false,
      hasRasterOcr: true,
      fullText: "STATE BANK OF INDIA\nFIXED DEPOSIT RECEIPT",
      readingOrder: 0,
      blocks: [],
      lines: [],
      words: [],
      qualityWarnings: [
        {
          code: "LOW_MEAN_CONFIDENCE",
          message: "Mean confidence across page is below threshold",
          severity: "WARNING",
          pageNumber: 1,
        },
      ],
    };

    const result = validateOcrPage(page);
    assert.strictEqual(result.isValid, true);
  });
});

describe("Stage B: FDR Field Candidate Contract & Status Model", () => {
  it("TC-B-19: Validates all 6 canonical field statuses and legacy CANDIDATE status", () => {
    const statuses: OcrFieldStatus[] = [
      "FOUND",
      "LOW_CONFIDENCE",
      "NOT_FOUND",
      "AMBIGUOUS",
      "CONFLICT",
      "INVALID_FORMAT",
    ];

    for (const status of statuses) {
      const candidate: OcrFieldCandidate<string | null> = {
        field: "fdrNumber",
        value: status === "NOT_FOUND" ? null : "FDR-2026-SBI-88210",
        rawValue: status === "NOT_FOUND" ? null : "FDR-2026-SBI-88210",
        confidence: status === "NOT_FOUND" ? null : status === "LOW_CONFIDENCE" ? 0.45 : 0.96,
        status,
        pageNumber: 1,
        evidenceText: status === "NOT_FOUND" ? null : "FDR No: FDR-2026-SBI-88210",
        evidenceWordIds: status === "NOT_FOUND" ? [] : ["p1_w0008"],
        extractionMethod: "CONTEXTUAL_LABEL",
        validationMessages:
          status === "INVALID_FORMAT"
            ? [{ rule: "FDR_SYNTAX", severity: "ERROR", message: "Failed check digit or format" }]
            : [],
      };

      const result = validateOcrFieldCandidate(candidate);
      assert.strictEqual(result.isValid, true, `Candidate status ${status} must be valid`);
    }
  });

  it("TC-B-20: Rejects OcrFieldCandidate with unrecognized status", () => {
    const badStatusCandidate = {
      field: "amount",
      value: 2500000,
      status: "COMPLETELY_FABRICATED_STATUS",
      pageNumber: 1,
    };

    const result = validateOcrFieldCandidate(badStatusCandidate);
    assert.strictEqual(result.isValid, false);
    assert.ok(result.errors.some((e) => e.includes("Invalid candidate status")));
  });

  it("TC-B-21: Rejects OcrFieldCandidate with empty field name or invalid page number", () => {
    const badCandidate = {
      field: "",
      value: null,
      status: "NOT_FOUND",
      pageNumber: 0,
    };

    const result = validateOcrFieldCandidate(badCandidate);
    assert.strictEqual(result.isValid, false);
    assert.ok(result.errors.some((e) => e.includes("Candidate field must be a non-empty string")));
    assert.ok(result.errors.some((e) => e.includes("Candidate page number must be an integer >= 1")));
  });

  it("TC-B-22: Verifies all 12 statutory FDR fields can be structured in OcrStandardFields", () => {
    const createCandidate = <T>(field: string, value: T, status: OcrFieldStatus): OcrFieldCandidate<T> => ({
      field,
      value,
      rawValue: value !== null ? String(value) : null,
      confidence: value !== null ? 0.95 : null,
      status,
      pageNumber: 1,
      evidenceText: value !== null ? `${field}: ${value}` : null,
      evidenceWordIds: [],
      extractionMethod: "CONTEXTUAL_LABEL",
      validationMessages: [],
    });

    const standardFields: OcrStandardFields = {
      fdrNumber: createCandidate("fdrNumber", "FDR-2026-SBI-88210", "FOUND"),
      bankName: createCandidate("bankName", "State Bank of India", "FOUND"),
      branchName: createCandidate("branchName", "Commercial Branch, Bengaluru", "FOUND"),
      ifsc: createCandidate("ifsc", "SBIN0004132", "FOUND"),
      amount: createCandidate("amount", 2500000, "FOUND"),
      amountInWords: createCandidate("amountInWords", "TWENTY FIVE LAKH ONLY", "FOUND"),
      issueDate: createCandidate("issueDate", "2026-01-15", "FOUND"),
      maturityDate: createCandidate("maturityDate", "2031-01-15", "FOUND"),
      institutionName: createCandidate("institutionName", "Apex Institute of Technology", "FOUND"),
      tenureText: createCandidate("tenureText", "60 Months", "FOUND"),
      interestRate: createCandidate("interestRate", 7.25, "FOUND"),
      lienEndorsementText: createCandidate(
        "lienEndorsementText",
        "Pledged in favour of Member Secretary, AICTE",
        "FOUND"
      ),
    };

    assert.strictEqual(standardFields.fdrNumber.value, "FDR-2026-SBI-88210");
    assert.strictEqual(standardFields.amount.value, 2500000);
    assert.strictEqual(standardFields.interestRate.value, 7.25);
    assert.strictEqual(Object.keys(standardFields).length, 12);
  });
});

describe("Stage B: OCR Engine Error Categorization & Quality Warnings", () => {
  it("TC-B-23: Validates all 10 typed OCR failure categories in OcrEngineError", () => {
    const categories: OcrErrorCode[] = [
      "INPUT_INVALID",
      "UNSUPPORTED_FORMAT",
      "PDF_PARSE_FAILED",
      "RASTERIZATION_FAILED",
      "OCR_INITIALIZATION_FAILED",
      "OCR_RECOGNITION_FAILED",
      "OCR_TIMEOUT",
      "OCR_CANCELLED",
      "RESOURCE_LIMIT_EXCEEDED",
      "INTERNAL_ERROR",
    ];

    for (const cat of categories) {
      const err: OcrEngineError = {
        category: cat,
        code: `ERR_${cat}`,
        message: `Failure under category ${cat}`,
        retryable: cat === "OCR_TIMEOUT" || cat === "RESOURCE_LIMIT_EXCEEDED",
        timestamp: new Date().toISOString(),
        details: { reason: "Simulated software failure condition" },
      };

      assert.strictEqual(err.category, cat);
      assert.ok(typeof err.retryable === "boolean");
      assert.ok(err.timestamp.length > 0);
    }
  });

  it("TC-B-24: Verifies structured quality warnings with severity and evidence", () => {
    const warning: OcrQualityWarning = {
      code: "HIGH_SKEW_DETECTED",
      message: "Document image scan exhibits 4.2 degree rotational skew",
      pageNumber: 1,
      severity: "WARNING",
      evidenceDetails: "Estimated baseline skew angle: +4.2 degrees",
    };

    assert.strictEqual(warning.code, "HIGH_SKEW_DETECTED");
    assert.strictEqual(warning.severity, "WARNING");
    assert.strictEqual(warning.pageNumber, 1);
  });
});

describe("Stage B: Top-Level OcrDocumentResult & Backward Compatibility", () => {
  it("TC-B-25: Validates canonical OcrDocumentResult hierarchy end-to-end", () => {
    const word: OcrWord = {
      id: "p1_w0001",
      text: "FDR",
      pageNumber: 1,
      readingOrder: 0,
      confidence: 98.0,
      recognitionSource: "RASTER_OCR",
    };

    const line: OcrLine = {
      id: "p1_l0001",
      pageNumber: 1,
      readingOrder: 0,
      text: "FDR No: 12345",
      words: [word],
      confidence: 98.0,
    };

    const block: OcrBlock = {
      id: "p1_b0001",
      pageNumber: 1,
      blockType: "KEY_VALUE",
      readingOrder: 0,
      text: "FDR No: 12345",
      lines: [line],
      confidence: 98.0,
    };

    const page: OcrPage = {
      pageIndex: 0,
      pageNumber: 1,
      width: 1200,
      height: 1600,
      coordinateSpace: "RASTER_PIXEL",
      rotation: 0,
      isDigital: false,
      hasRasterOcr: true,
      fullText: "FDR No: 12345",
      readingOrder: 0,
      blocks: [block],
      lines: [line],
      words: [word],
    };

    const docResult: OcrDocumentResult = {
      documentId: "doc_test_stage_b_001",
      fileSha256: "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855",
      mimeType: "application/pdf",
      pageCount: 1,
      fullText: "FDR No: 12345",
      pages: [page],
      words: [word],
      lines: [line],
      blocks: [block],
      fieldCandidates: {
        fdrNumber: {
          field: "fdrNumber",
          value: "12345",
          rawValue: "12345",
          confidence: 0.98,
          status: "FOUND",
          pageNumber: 1,
          evidenceText: "FDR No: 12345",
          evidenceWordIds: ["p1_w0001"],
          extractionMethod: "EXACT_REGEX",
          validationMessages: [],
        },
        bankName: { field: "bankName", value: null, rawValue: null, confidence: null, status: "NOT_FOUND", pageNumber: 1, evidenceText: null, evidenceWordIds: [], extractionMethod: "NONE", validationMessages: [] },
        branchName: { field: "branchName", value: null, rawValue: null, confidence: null, status: "NOT_FOUND", pageNumber: 1, evidenceText: null, evidenceWordIds: [], extractionMethod: "NONE", validationMessages: [] },
        ifsc: { field: "ifsc", value: null, rawValue: null, confidence: null, status: "NOT_FOUND", pageNumber: 1, evidenceText: null, evidenceWordIds: [], extractionMethod: "NONE", validationMessages: [] },
        amount: { field: "amount", value: null, rawValue: null, confidence: null, status: "NOT_FOUND", pageNumber: 1, evidenceText: null, evidenceWordIds: [], extractionMethod: "NONE", validationMessages: [] },
        amountInWords: { field: "amountInWords", value: null, rawValue: null, confidence: null, status: "NOT_FOUND", pageNumber: 1, evidenceText: null, evidenceWordIds: [], extractionMethod: "NONE", validationMessages: [] },
        issueDate: { field: "issueDate", value: null, rawValue: null, confidence: null, status: "NOT_FOUND", pageNumber: 1, evidenceText: null, evidenceWordIds: [], extractionMethod: "NONE", validationMessages: [] },
        maturityDate: { field: "maturityDate", value: null, rawValue: null, confidence: null, status: "NOT_FOUND", pageNumber: 1, evidenceText: null, evidenceWordIds: [], extractionMethod: "NONE", validationMessages: [] },
        institutionName: { field: "institutionName", value: null, rawValue: null, confidence: null, status: "NOT_FOUND", pageNumber: 1, evidenceText: null, evidenceWordIds: [], extractionMethod: "NONE", validationMessages: [] },
        tenureText: { field: "tenureText", value: null, rawValue: null, confidence: null, status: "NOT_FOUND", pageNumber: 1, evidenceText: null, evidenceWordIds: [], extractionMethod: "NONE", validationMessages: [] },
        interestRate: { field: "interestRate", value: null, rawValue: null, confidence: null, status: "NOT_FOUND", pageNumber: 1, evidenceText: null, evidenceWordIds: [], extractionMethod: "NONE", validationMessages: [] },
        lienEndorsementText: { field: "lienEndorsementText", value: null, rawValue: null, confidence: null, status: "NOT_FOUND", pageNumber: 1, evidenceText: null, evidenceWordIds: [], extractionMethod: "NONE", validationMessages: [] },
      },
      status: "COMPLETED",
      processingMetadata: {
        engineName: "Tesseract.js (WASM Core)",
        engineVersion: "7.0.0",
        pipelineMode: "RASTER_OCR",
        languageConfig: "eng",
        startedAt: new Date().toISOString(),
        completedAt: new Date().toISOString(),
        durationMs: 420,
        pageCount: 1,
        nativeTextLength: 0,
        ocrTextLength: 13,
      },
      warnings: [],
    };

    const result = validateOcrDocumentResult(docResult);
    assert.strictEqual(result.isValid, true);
    assert.strictEqual(result.errors.length, 0);
  });

  it("TC-B-26: Preserves existing DocumentOcrExtractionResultDto backward compatibility", () => {
    // Construct legacy DTO as used across existing routes, database queries, and UI components
    const legacyDto: DocumentOcrExtractionResultDto = {
      id: "ocr_doc_legacy_001",
      documentId: "doc_legacy_001",
      extractedFdrNumber: "FDR-2026-SBI-88210",
      extractedAmount: 2500000,
      extractedBankName: "State Bank of India",
      extractedIfsc: "SBIN0004132",
      extractedIssueDate: "2026-01-15",
      extractedMaturityDate: "2031-01-15",
      extractedInstitutionName: "Apex Institute of Technology",
      confidenceScore: 0.95,
      ocrEngine: "Tesseract.js (WASM Core)",
      ocrVersion: "7.0.0",
      processingDurationMs: 500,
      extractedText: "STATE BANK OF INDIA\nFDR No: FDR-2026-SBI-88210",
      pageCount: 1,
      status: "COMPLETED",
      candidates: {
        fdrNumber: {
          field: "fdrNumber",
          value: "FDR-2026-SBI-88210",
          rawValue: "FDR-2026-SBI-88210",
          confidence: 0.95,
          sourcePage: 1,
          supportingTextSnippet: "FDR No: FDR-2026-SBI-88210",
          validationStatus: "CANDIDATE", // Legacy enum status
        },
        bankName: { field: "bankName", value: "State Bank of India", rawValue: "State Bank of India", confidence: 0.95, sourcePage: 1, supportingTextSnippet: "State Bank of India", validationStatus: "CANDIDATE" },
        institutionName: { field: "institutionName", value: "Apex Institute of Technology", rawValue: "Apex Institute of Technology", confidence: 0.95, sourcePage: 1, supportingTextSnippet: null, validationStatus: "CANDIDATE" },
        amount: { field: "amount", value: 2500000, rawValue: "2500000", confidence: 0.95, sourcePage: 1, supportingTextSnippet: null, validationStatus: "CANDIDATE" },
        issueDate: { field: "issueDate", value: "2026-01-15", rawValue: "2026-01-15", confidence: 0.95, sourcePage: 1, supportingTextSnippet: null, validationStatus: "CANDIDATE" },
        maturityDate: { field: "maturityDate", value: "2031-01-15", rawValue: "2031-01-15", confidence: 0.95, sourcePage: 1, supportingTextSnippet: null, validationStatus: "CANDIDATE" },
        ifsc: { field: "ifsc", value: "SBIN0004132", rawValue: "SBIN0004132", confidence: 0.95, sourcePage: 1, supportingTextSnippet: null, validationStatus: "CANDIDATE" },
      },
      corrections: [],
      words: [
        {
          text: "STATE",
          confidence: 99.0,
          bbox: { x0: 50, y0: 40, x1: 120, y1: 65 },
          page: 1,
          source: "RASTER_OCR",
        },
      ],
      createdAt: new Date().toISOString(),
    };

    // Verify existing consumers can still access flat properties exactly as before
    assert.strictEqual(legacyDto.extractedFdrNumber, "FDR-2026-SBI-88210");
    assert.strictEqual(legacyDto.candidates?.fdrNumber.validationStatus, "CANDIDATE");
    assert.strictEqual(legacyDto.words?.[0].text, "STATE");
    assert.strictEqual(legacyDto.status, "COMPLETED");
  });

  it("TC-B-27: Validates DocumentOcrExtractionResultDto with null confidence and null candidates on failure", () => {
    const failedDto: DocumentOcrExtractionResultDto = {
      id: "ocr_failed_sample",
      documentId: "doc_failed_sample",
      extractedFdrNumber: null,
      extractedAmount: null,
      extractedBankName: null,
      extractedIfsc: null,
      extractedIssueDate: null,
      extractedMaturityDate: null,
      extractedInstitutionName: null,
      confidenceScore: null, // Strictly null when unavailable / failed
      ocrEngine: "Tesseract.js (WASM Core)",
      ocrVersion: "7.0.0",
      processingDurationMs: 120,
      extractedText: "",
      pageCount: 1,
      status: "FAILED",
      candidates: null, // Strictly null: no placeholder candidates
      corrections: [],
      words: [],
      createdAt: new Date().toISOString(),
    };

    assert.strictEqual(failedDto.status, "FAILED");
    assert.strictEqual(failedDto.confidenceScore, null);
    assert.strictEqual(failedDto.candidates, null);
  });
});
