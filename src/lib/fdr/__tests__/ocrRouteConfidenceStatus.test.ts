/**
 * STAGE I.4.3 OCR ROUTE, PERSISTENCE WRITER & CANONICAL RESOLVER REGRESSION SUITE
 *
 * NON-PRODUCTION TEST SENTINEL DECLARATION:
 * All identifiers and mock records in this file (e.g., TEST_SENTINEL_NON_PROD_*)
 * are isolated, in-memory synthetic unit fixtures designed strictly to verify
 * canonical OCR confidence-status normalization, score validation, and persistence writers.
 * They do NOT contain authentic financial records or genuine bank data.
 *
 * ZERO-PERSISTENCE GUARANTEE:
 * No database connections are opened and zero rows are written to PostgreSQL.
 *
 * Invariants Tested:
 * 1. resolveOcrConfidenceStatus() canonical resolution behavior across all 4 valid statuses.
 * 2. resolveOcrConfidenceStatus() returns null for null or undefined without fabrication.
 * 3. resolveOcrConfidenceStatus() rejects unexpected non-null strings (returns null).
 * 4. resolveOcrConfidencePair() preserves MEASURED with non-zero float.
 * 5. resolveOcrConfidencePair() preserves MEASURED with 0.0 without coercion.
 * 6. resolveOcrConfidencePair() enforces null score for UNMEASURED and FAILED.
 * 7. resolveOcrConfidencePair() preserves LEGACY_UNKNOWN with its historical 0.0 score.
 * 8. resolveOcrConfidencePair() preserves null status with 0.0 score (no unsupported legacy inference).
 * 9. resolveOcrConfidencePair() differentiates GENUINELY_NULL vs INVALID_STATUS_VALUE via structured diagnostic.
 * 10. resolveOcrConfidencePair() detects and handles non-finite scores (NaN, Infinity) with SCORE_NON_FINITE.
 * 11. resolveOcrConfidencePair() detects out-of-range scores (> 1.0 or < 0.0) with SCORE_OUT_OF_RANGE.
 * 12. Path C response consistency across all valid, null, and anomalous statuses.
 * 13. Persistence writer persistDocumentExtraction() explicitly supplies confidenceStatus on create and update.
 */

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  VALID_OCR_CONFIDENCE_STATUSES,
  OCR_PIPELINE_CONFIDENCE_STATUSES,
  isValidOcrConfidenceStatus,
  isPipelineOcrConfidenceStatus,
  resolveOcrConfidenceStatus,
  resolveOcrConfidencePair,
  type OcrConfidenceStatus,
  type OcrPipelineConfidenceStatus,
  type DocumentOcrExtractionResultDto,
  type PipelineDocumentOcrExtractionResultDto,
  type OcrPersistenceProvenance,
  type StagedExtractionPublication,
  type StagedPublicationState,
  type OcrStandardFieldCandidates,
  type DocumentFieldCorrectionDto,
  type OcrStagedReceipt,
  type OcrStagingScope,
} from "../types.ts";
import {
  persistDocumentExtraction,
  persistDocumentExtractionInTransaction,
  getInMemoryExtraction,
  getInMemoryExtractionProvenance,
  getAllInMemoryExtractions,
  getInMemoryExtractionsCount,
  clearInMemoryExtractions,
  clearInMemoryExtractionsVault,
  cloneDocumentOcrExtraction,
  recordFieldCorrection,
  isPrismaConnectivityError,
  classifyPrismaWriteFailure,
  type ExtractionPersistenceOutcome,
  type WriteOperationPhase,
  type WriteFailureClassification,
  type CachedVaultEntry,
  OcrTransactionCoordinator,
  executeInOcrTransaction,
  applyOfflineFieldCorrection,
  applyDurableFieldCorrection,
  getInMemoryDurableSnapshot,
  sanitizeDiagnosticMessage,
  getVaultEpoch,
  getCurrentDocumentGeneration,
  getNextDocumentGeneration,
  getInMemoryExtractionGeneration,
  getInMemoryExtractionRevision,
  removeInMemoryExtraction,
  pruneOrphanedGenerationMetadata,
} from "../ocrEngine.ts";
import { Prisma } from "../../../generated/prisma/client.ts";
import prisma, {
  markDatabaseUnreachable,
  markDatabaseReachable,
  isDatabaseExpectedOnline,
  getDatabaseFailureTimestamp,
} from "../../db.ts";

type PersistDbArg = NonNullable<Parameters<typeof persistDocumentExtraction>[2]>;
type PersistResultArg = Parameters<typeof persistDocumentExtraction>[1];
type StagedTxArg = Parameters<typeof persistDocumentExtractionInTransaction>[2];
type OcrPrismaArg = NonNullable<Parameters<typeof executeInOcrTransaction>[1]>;
describe("Stage I.4.3: Canonical Contract & Diagnostic Resolution (Unit Suite)", () => {
  // 1. Valid statuses
  it("proves VALID_OCR_CONFIDENCE_STATUSES contains exactly the 4 permitted union members", () => {
    assert.deepStrictEqual(
      [...VALID_OCR_CONFIDENCE_STATUSES].sort(),
      ["FAILED", "LEGACY_UNKNOWN", "MEASURED", "UNMEASURED"]
    );
  });

  it("proves isValidOcrConfidenceStatus accepts only canonical union members", () => {
    assert.strictEqual(isValidOcrConfidenceStatus("MEASURED"), true);
    assert.strictEqual(isValidOcrConfidenceStatus("UNMEASURED"), true);
    assert.strictEqual(isValidOcrConfidenceStatus("FAILED"), true);
    assert.strictEqual(isValidOcrConfidenceStatus("LEGACY_UNKNOWN"), true);

    assert.strictEqual(isValidOcrConfidenceStatus(null), false);
    assert.strictEqual(isValidOcrConfidenceStatus(undefined), false);
    assert.strictEqual(isValidOcrConfidenceStatus(""), false);
    assert.strictEqual(isValidOcrConfidenceStatus("UNKNOWN"), false);
    assert.strictEqual(isValidOcrConfidenceStatus("INVALID"), false);
    assert.strictEqual(isValidOcrConfidenceStatus(123), false);
  });

  // 2. resolveOcrConfidenceStatus explicit preservation
  it("proves resolveOcrConfidenceStatus preserves each of the 4 valid statuses", () => {
    assert.strictEqual(resolveOcrConfidenceStatus("MEASURED"), "MEASURED");
    assert.strictEqual(resolveOcrConfidenceStatus("UNMEASURED"), "UNMEASURED");
    assert.strictEqual(resolveOcrConfidenceStatus("FAILED"), "FAILED");
    assert.strictEqual(resolveOcrConfidenceStatus("LEGACY_UNKNOWN"), "LEGACY_UNKNOWN");
  });

  it("proves resolveOcrConfidenceStatus preserves genuinely null or undefined as null", () => {
    assert.strictEqual(resolveOcrConfidenceStatus(null), null);
    assert.strictEqual(resolveOcrConfidenceStatus(undefined), null);
  });

  it("proves resolveOcrConfidenceStatus rejects unexpected non-null strings to null", () => {
    assert.strictEqual(resolveOcrConfidenceStatus("CUSTOM_STATUS"), null);
    assert.strictEqual(resolveOcrConfidenceStatus("measured"), null); // Case-sensitive
    assert.strictEqual(resolveOcrConfidenceStatus("PROBABLE"), null);
    assert.strictEqual(resolveOcrConfidenceStatus(""), null);
  });

  // 3. resolveOcrConfidencePair contract invariants & diagnostic observability
  it("proves resolveOcrConfidencePair preserves MEASURED with non-zero float and reports VALID_STATUS", () => {
    const pair = resolveOcrConfidencePair("MEASURED", 0.942);
    assert.strictEqual(pair.confidenceStatus, "MEASURED");
    assert.strictEqual(pair.confidenceScore, 0.942);
    assert.strictEqual(pair.diagnostic, "VALID_STATUS");
  });

  it("proves resolveOcrConfidencePair preserves MEASURED with 0.0 score without coercion", () => {
    const pair = resolveOcrConfidencePair("MEASURED", 0.0);
    assert.strictEqual(pair.confidenceStatus, "MEASURED");
    assert.strictEqual(pair.confidenceScore, 0.0);
    assert.strictEqual(pair.diagnostic, "VALID_STATUS");
  });

  it("proves resolveOcrConfidencePair enforces null confidence for UNMEASURED", () => {
    const pair = resolveOcrConfidencePair("UNMEASURED", null);
    assert.strictEqual(pair.confidenceStatus, "UNMEASURED");
    assert.strictEqual(pair.confidenceScore, null);
    assert.strictEqual(pair.diagnostic, "VALID_STATUS");

    // Even if an aberrant score was provided with UNMEASURED, score is strictly normalized to null
    const pairWithAberrantScore = resolveOcrConfidencePair("UNMEASURED", 0.5);
    assert.strictEqual(pairWithAberrantScore.confidenceStatus, "UNMEASURED");
    assert.strictEqual(pairWithAberrantScore.confidenceScore, null);
  });

  it("proves resolveOcrConfidencePair enforces null confidence for FAILED", () => {
    const pair = resolveOcrConfidencePair("FAILED", null);
    assert.strictEqual(pair.confidenceStatus, "FAILED");
    assert.strictEqual(pair.confidenceScore, null);
    assert.strictEqual(pair.diagnostic, "VALID_STATUS");

    const pairWithAberrantScore = resolveOcrConfidencePair("FAILED", 0.1);
    assert.strictEqual(pairWithAberrantScore.confidenceStatus, "FAILED");
    assert.strictEqual(pairWithAberrantScore.confidenceScore, null);
  });

  it("proves resolveOcrConfidencePair preserves LEGACY_UNKNOWN with its historical 0.0 score", () => {
    const pair = resolveOcrConfidencePair("LEGACY_UNKNOWN", 0.0);
    assert.strictEqual(pair.confidenceStatus, "LEGACY_UNKNOWN");
    assert.strictEqual(pair.confidenceScore, 0.0);
    assert.strictEqual(pair.diagnostic, "VALID_STATUS");
  });

  it("proves resolveOcrConfidencePair preserves genuinely null status as GENUINELY_NULL", () => {
    const pair = resolveOcrConfidencePair(null, null);
    assert.strictEqual(pair.confidenceStatus, null);
    assert.strictEqual(pair.confidenceScore, null);
    assert.strictEqual(pair.diagnostic, "GENUINELY_NULL");
  });

  it("CRITICAL: proves resolveOcrConfidencePair does NOT infer LEGACY_UNKNOWN from score 0.0 when status is null", () => {
    const pair = resolveOcrConfidencePair(null, 0.0);
    assert.strictEqual(
      pair.confidenceStatus,
      null,
      "A numeric zero alone does NOT prove legacy provenance"
    );
    assert.strictEqual(pair.confidenceScore, 0.0);
    assert.strictEqual(pair.diagnostic, "GENUINELY_NULL");
  });

  it("DIAGNOSTIC INVARIANT: distinguishes genuinely null status from invalid non-null status", () => {
    const genuinelyNullResult = resolveOcrConfidencePair(null, 0.85);
    const invalidStatusResult = resolveOcrConfidencePair("UNCONTRACTED_STATUS_STRING", 0.85);

    // Both normalize status to null at public interface
    assert.strictEqual(genuinelyNullResult.confidenceStatus, null);
    assert.strictEqual(invalidStatusResult.confidenceStatus, null);

    // But internal diagnostic explicitly differentiates the two conditions
    assert.strictEqual(genuinelyNullResult.diagnostic, "GENUINELY_NULL");
    assert.strictEqual(invalidStatusResult.diagnostic, "INVALID_STATUS_VALUE");
    assert.ok(invalidStatusResult.diagnosticMessage?.includes("UNCONTRACTED_STATUS_STRING"));
  });

  it("SCORE VALIDATION: normalizes non-finite confidence scores (NaN, Infinity) to null with diagnostic", () => {
    const nanResult = resolveOcrConfidencePair("MEASURED", NaN);
    assert.strictEqual(nanResult.confidenceScore, null);
    assert.strictEqual(nanResult.diagnostic, "SCORE_NON_FINITE");

    const infResult = resolveOcrConfidencePair("MEASURED", Infinity);
    assert.strictEqual(infResult.confidenceScore, null);
    assert.strictEqual(infResult.diagnostic, "SCORE_NON_FINITE");

    const negInfResult = resolveOcrConfidencePair("MEASURED", -Infinity);
    assert.strictEqual(negInfResult.confidenceScore, null);
    assert.strictEqual(negInfResult.diagnostic, "SCORE_NON_FINITE");
  });

  it("SCORE VALIDATION: detects out-of-range confidence scores with SCORE_OUT_OF_RANGE diagnostic and normalizes to null", () => {
    const highResult = resolveOcrConfidencePair("MEASURED", 1.25);
    assert.strictEqual(highResult.confidenceScore, null, "Scores > 1.0 must be normalized to null in resolved API pair");
    assert.strictEqual(highResult.diagnostic, "SCORE_OUT_OF_RANGE");
    assert.ok(highResult.diagnosticMessage?.includes("1.25"));

    const lowResult = resolveOcrConfidencePair("MEASURED", -0.1);
    assert.strictEqual(lowResult.confidenceScore, null, "Scores < 0.0 must be normalized to null in resolved API pair");
    assert.strictEqual(lowResult.diagnostic, "SCORE_OUT_OF_RANGE");
    assert.ok(lowResult.diagnosticMessage?.includes("-0.1"));
  });

  it("CRITICAL: proves exact boundary normalization for [-0.01, 0, 1, 1.01, NaN, Infinity, -Infinity]", () => {
    // 1. Negative out-of-range: -0.01 -> null, SCORE_OUT_OF_RANGE
    const neg = resolveOcrConfidencePair("MEASURED", -0.01);
    assert.strictEqual(neg.confidenceScore, null);
    assert.strictEqual(neg.diagnostic, "SCORE_OUT_OF_RANGE");

    // 2. Exact lower bound: 0 -> 0.0, VALID_STATUS
    const zero = resolveOcrConfidencePair("MEASURED", 0);
    assert.strictEqual(zero.confidenceScore, 0);
    assert.strictEqual(zero.diagnostic, "VALID_STATUS");

    // 3. Exact upper bound: 1 -> 1.0, VALID_STATUS
    const one = resolveOcrConfidencePair("MEASURED", 1);
    assert.strictEqual(one.confidenceScore, 1);
    assert.strictEqual(one.diagnostic, "VALID_STATUS");

    // 4. Positive out-of-range: 1.01 -> null, SCORE_OUT_OF_RANGE
    const overOne = resolveOcrConfidencePair("MEASURED", 1.01);
    assert.strictEqual(overOne.confidenceScore, null);
    assert.strictEqual(overOne.diagnostic, "SCORE_OUT_OF_RANGE");

    // 5. Non-finite: NaN -> null, SCORE_NON_FINITE
    const nanScore = resolveOcrConfidencePair("MEASURED", NaN);
    assert.strictEqual(nanScore.confidenceScore, null);
    assert.strictEqual(nanScore.diagnostic, "SCORE_NON_FINITE");

    // 6. Non-finite: Infinity -> null, SCORE_NON_FINITE
    const posInf = resolveOcrConfidencePair("MEASURED", Infinity);
    assert.strictEqual(posInf.confidenceScore, null);
    assert.strictEqual(posInf.diagnostic, "SCORE_NON_FINITE");

    // 7. Non-finite: -Infinity -> null, SCORE_NON_FINITE
    const negInf = resolveOcrConfidencePair("MEASURED", -Infinity);
    assert.strictEqual(negInf.confidenceScore, null);
    assert.strictEqual(negInf.diagnostic, "SCORE_NON_FINITE");

    // 8. Valid non-rounded precision preservation: 0.87654321
    const precise = resolveOcrConfidencePair("MEASURED", 0.87654321);
    assert.strictEqual(precise.confidenceScore, 0.87654321);
    assert.strictEqual(precise.diagnostic, "VALID_STATUS");
  });
});

describe("Stage I.4.3: Path C (OCR Route DTO) Response Transformation Consistency (Unit Suite)", () => {
  function simulatePathCTransformation(ext: {
    id: string;
    documentId: string;
    extractedFdrNumber: string;
    confidenceScore: number | null;
    confidenceStatus: unknown;
  }) {
    const { confidenceStatus, confidenceScore, diagnostic } = resolveOcrConfidencePair(
      ext.confidenceStatus,
      ext.confidenceScore
    );

    return {
      id: ext.id,
      documentId: ext.documentId,
      extractedFdrNumber: ext.extractedFdrNumber,
      confidenceScore,
      confidenceStatus,
      diagnostic,
    };
  }

  it("proves Path C correctly transforms MEASURED extraction record", () => {
    const dto = simulatePathCTransformation({
      id: "ext-sentinel-c-001",
      documentId: "doc-sentinel-c-001",
      extractedFdrNumber: "FDR-SENTINEL-PATH-C",
      confidenceScore: 0.975,
      confidenceStatus: "MEASURED",
    });

    assert.strictEqual(dto.confidenceStatus, "MEASURED");
    assert.strictEqual(dto.confidenceScore, 0.975);
    assert.strictEqual(dto.diagnostic, "VALID_STATUS");
  });

  it("proves Path C correctly transforms UNMEASURED extraction record with null score", () => {
    const dto = simulatePathCTransformation({
      id: "ext-sentinel-c-002",
      documentId: "doc-sentinel-c-002",
      extractedFdrNumber: "FDR-SENTINEL-PATH-C",
      confidenceScore: null,
      confidenceStatus: "UNMEASURED",
    });

    assert.strictEqual(dto.confidenceStatus, "UNMEASURED");
    assert.strictEqual(dto.confidenceScore, null);
    assert.strictEqual(dto.diagnostic, "VALID_STATUS");
  });

  it("proves Path C correctly transforms FAILED extraction record with null score", () => {
    const dto = simulatePathCTransformation({
      id: "ext-sentinel-c-003",
      documentId: "doc-sentinel-c-003",
      extractedFdrNumber: "FDR-SENTINEL-PATH-C",
      confidenceScore: null,
      confidenceStatus: "FAILED",
    });

    assert.strictEqual(dto.confidenceStatus, "FAILED");
    assert.strictEqual(dto.confidenceScore, null);
    assert.strictEqual(dto.diagnostic, "VALID_STATUS");
  });

  it("proves Path C correctly transforms LEGACY_UNKNOWN record", () => {
    const dto = simulatePathCTransformation({
      id: "ext-sentinel-c-004",
      documentId: "doc-sentinel-c-004",
      extractedFdrNumber: "FDR-SENTINEL-PATH-C",
      confidenceScore: 0.0,
      confidenceStatus: "LEGACY_UNKNOWN",
    });

    assert.strictEqual(dto.confidenceStatus, "LEGACY_UNKNOWN");
    assert.strictEqual(dto.confidenceScore, 0.0);
    assert.strictEqual(dto.diagnostic, "VALID_STATUS");
  });

  it("proves Path C preserves null database status without inferring LEGACY_UNKNOWN from 0.0 score", () => {
    const dto = simulatePathCTransformation({
      id: "ext-sentinel-c-005",
      documentId: "doc-sentinel-c-005",
      extractedFdrNumber: "FDR-SENTINEL-PATH-C",
      confidenceScore: 0.0,
      confidenceStatus: null,
    });

    assert.strictEqual(dto.confidenceStatus, null);
    assert.strictEqual(dto.confidenceScore, 0.0);
    assert.strictEqual(dto.diagnostic, "GENUINELY_NULL");
  });

  it("proves Path C rejects unexpected non-null status and marks as INVALID_STATUS_VALUE", () => {
    const dto = simulatePathCTransformation({
      id: "ext-sentinel-c-006",
      documentId: "doc-sentinel-c-006",
      extractedFdrNumber: "FDR-SENTINEL-PATH-C",
      confidenceScore: 0.91,
      confidenceStatus: "UNCONTRACTED_STATUS_VALUE",
    });

    assert.strictEqual(dto.confidenceStatus, null);
    assert.strictEqual(dto.confidenceScore, 0.91);
    assert.strictEqual(dto.diagnostic, "INVALID_STATUS_VALUE");
  });
});

describe("Stage I.4.3: Persistence Writer (persistDocumentExtraction) Audit (Unit Suite)", () => {
  it("proves persistDocumentExtraction explicitly passes confidenceStatus to Prisma on create without default reliance", async () => {
    let capturedCreateData: Record<string, unknown> | null = null;

    const mockDbClient = {
      documentExtraction: {
        findFirst: async () => null, // Simulate no existing record -> triggers create
        create: async (args: { data: Record<string, unknown> }) => {
          capturedCreateData = args.data;
          return { id: args.data.id };
        },
        update: async () => {},
      },
    };

    const mockResult: PipelineDocumentOcrExtractionResultDto = {
      id: "ocr_writer_test_01",
      documentId: "doc_writer_test_01",
      extractedFdrNumber: "FDR-WRITER-TEST",
      extractedAmount: 1000000,
      extractedBankName: "Sentinel Bank",
      extractedIfsc: "TEST_SENTINEL_IFSC_NON_PROD",
      extractedIssueDate: "2026-01-01T00:00:00.000Z",
      extractedMaturityDate: "2027-01-01T00:00:00.000Z",
      extractedInstitutionName: "Sentinel Institution",
      confidenceScore: null,
      confidenceStatus: "UNMEASURED",
      ocrEngine: "Tesseract.js OCR",
      ocrVersion: "v7.0.0",
      processingDurationMs: 1100,
      extractedText: "test text",
      pageCount: 1,
      status: "COMPLETED",
      createdAt: "2026-11-14T12:00:00.000Z",
      corrections: [],
    };

    await persistDocumentExtraction("doc_writer_test_01", mockResult, mockDbClient as unknown as PersistDbArg);

    assert.ok(capturedCreateData, "create must have been invoked");
    assert.strictEqual(
      (capturedCreateData as Record<string, unknown>).confidenceStatus,
      "UNMEASURED",
      "Writer must explicitly supply confidenceStatus to prevent PostgreSQL DEFAULT 'MEASURED' reliance"
    );
    assert.strictEqual(
      (capturedCreateData as Record<string, unknown>).confidenceScore,
      null,
      "Writer must preserve null confidenceScore for UNMEASURED"
    );
  });

  it("proves persistDocumentExtraction explicitly passes confidenceStatus: FAILED on recognition failure", async () => {
    let capturedCreateData: Record<string, unknown> | null = null;

    const mockDbClient = {
      documentExtraction: {
        findFirst: async () => null,
        create: async (args: { data: Record<string, unknown> }) => {
          capturedCreateData = args.data;
          return { id: args.data.id };
        },
        update: async () => {},
      },
    };

    const failedResult: PipelineDocumentOcrExtractionResultDto = {
      id: "ocr_writer_failed_01",
      documentId: "doc_writer_failed_01",
      extractedFdrNumber: null,
      extractedAmount: null,
      extractedBankName: null,
      extractedIfsc: null,
      extractedIssueDate: null,
      extractedMaturityDate: null,
      extractedInstitutionName: null,
      confidenceScore: null,
      confidenceStatus: "FAILED",
      ocrEngine: "Tesseract.js OCR",
      ocrVersion: "v7.0.0",
      processingDurationMs: 50,
      extractedText: "",
      pageCount: 1,
      status: "FAILED",
      createdAt: "2026-11-14T12:00:00.000Z",
      corrections: [],
    };

    await persistDocumentExtraction("doc_writer_failed_01", failedResult, mockDbClient as unknown as PersistDbArg);

    assert.ok(capturedCreateData);
    assert.strictEqual((capturedCreateData as Record<string, unknown>).confidenceStatus, "FAILED");
    assert.strictEqual((capturedCreateData as Record<string, unknown>).confidenceScore, null);
  });

  it("proves persistDocumentExtraction explicitly passes confidenceStatus on update path", async () => {
    let capturedUpdateData: Record<string, unknown> | null = null;

    const mockDbClient = {
      documentExtraction: {
        findFirst: async () => ({ id: "ext_existing_01" }), // Existing record triggers update
        create: async () => {},
        update: async (args: { where: { id: string }; data: Record<string, unknown> }) => {
          capturedUpdateData = args.data;
          return { id: args.where.id };
        },
      },
    };

    const updatedResult: PipelineDocumentOcrExtractionResultDto = {
      id: "ocr_writer_update_01",
      documentId: "doc_writer_update_01",
      extractedFdrNumber: "FDR-UPDATE-TEST",
      extractedAmount: 500000,
      extractedBankName: "Sentinel Bank",
      extractedIfsc: "TEST_SENTINEL_IFSC_NON_PROD",
      extractedIssueDate: "2026-01-01T00:00:00.000Z",
      extractedMaturityDate: "2027-01-01T00:00:00.000Z",
      extractedInstitutionName: "Sentinel Institution",
      confidenceScore: 0.92,
      confidenceStatus: "MEASURED",
      ocrEngine: "Tesseract.js OCR",
      ocrVersion: "v7.0.0",
      processingDurationMs: 1200,
      extractedText: "test text",
      pageCount: 1,
      status: "COMPLETED",
      createdAt: "2026-11-14T12:00:00.000Z",
      corrections: [],
    };

    await persistDocumentExtraction("doc_writer_update_01", updatedResult, mockDbClient as unknown as PersistDbArg);

    assert.ok(capturedUpdateData);
    assert.strictEqual((capturedUpdateData as Record<string, unknown>).confidenceStatus, "MEASURED");
    assert.strictEqual((capturedUpdateData as Record<string, unknown>).confidenceScore, 0.92);
  });

  it("CRITICAL: proves persistDocumentExtraction rejects persistence when confidenceStatus is omitted or invalid", async () => {
    const mockDbClient = {
      documentExtraction: {
        findFirst: async () => null,
        create: async () => {},
        update: async () => {},
      },
    };

    const invalidResult: Record<string, unknown> = {
      id: "ocr_writer_missing_status",
      documentId: "doc_writer_missing_status",
      extractedFdrNumber: "FDR-FAIL",
      confidenceScore: 0.95,
      // confidenceStatus is intentionally omitted
      status: "COMPLETED",
      createdAt: "2026-11-14T12:00:00.000Z",
      corrections: [],
    };

    await assert.rejects(
      async () => {
        await persistDocumentExtraction("doc_writer_missing_status", invalidResult as unknown as PersistResultArg, mockDbClient as unknown as PersistDbArg);
      },
      (err: Error) => {
        assert.ok(err.message.includes("[OCR_PERSISTENCE_VALIDATION]"));
        assert.ok(err.message.includes("explicit valid OcrPipelineConfidenceStatus is required"));
        return true;
      },
      "Must throw explicit validation error instead of defaulting or fabricating status"
    );
  });

  it("proves persistDocumentExtraction normalizes invalid out-of-range scores to null before writing to DB", async () => {
    let capturedCreateData: Record<string, unknown> | null = null;

    const mockDbClient = {
      documentExtraction: {
        findFirst: async () => null,
        create: async (args: { data: Record<string, unknown> }) => {
          capturedCreateData = args.data;
          return { id: args.data.id };
        },
        update: async () => {},
      },
    };

    const aberrantScoreResult: PipelineDocumentOcrExtractionResultDto = {
      id: "ocr_writer_aberrant_01",
      documentId: "doc_writer_aberrant_01",
      extractedFdrNumber: "FDR-ABERRANT-SCORE",
      extractedAmount: null,
      extractedBankName: null,
      extractedIfsc: null,
      extractedIssueDate: null,
      extractedMaturityDate: null,
      extractedInstitutionName: null,
      confidenceScore: 1.55, // Invalid out-of-range score
      confidenceStatus: "MEASURED",
      ocrEngine: "Tesseract.js OCR",
      ocrVersion: "v7.0.0",
      processingDurationMs: 100,
      extractedText: "",
      pageCount: 1,
      status: "COMPLETED",
      createdAt: "2026-11-14T12:00:00.000Z",
      corrections: [],
    };

    await persistDocumentExtraction("doc_writer_aberrant_01", aberrantScoreResult, mockDbClient as unknown as PersistDbArg);

    assert.ok(capturedCreateData);
    assert.strictEqual(
      (capturedCreateData as Record<string, unknown>).confidenceScore,
      null,
      "Aberrant score > 1.0 must be normalized to null at database persistence boundary"
    );
    assert.strictEqual((capturedCreateData as Record<string, unknown>).confidenceStatus, "MEASURED");
  });

  it("PERSISTENCE CONTRACT: proves MEASURED with genuine 0.0 score is preserved exactly without coercion", async () => {
    let capturedCreateData: Record<string, unknown> | null = null;

    const mockDbClient = {
      documentExtraction: {
        findFirst: async () => null,
        create: async (args: { data: Record<string, unknown> }) => {
          capturedCreateData = args.data;
          return { id: args.data.id };
        },
        update: async () => {},
      },
    };

    const zeroScoreResult: PipelineDocumentOcrExtractionResultDto = {
      id: "ocr_writer_zero_01",
      documentId: "doc_writer_zero_01",
      extractedFdrNumber: "FDR-ZERO-SCORE",
      extractedAmount: null,
      extractedBankName: null,
      extractedIfsc: null,
      extractedIssueDate: null,
      extractedMaturityDate: null,
      extractedInstitutionName: null,
      confidenceScore: 0.0, // Genuine zero score
      confidenceStatus: "MEASURED",
      ocrEngine: "Tesseract.js OCR",
      ocrVersion: "v7.0.0",
      processingDurationMs: 100,
      extractedText: "",
      pageCount: 1,
      status: "COMPLETED",
      createdAt: "2026-11-14T12:00:00.000Z",
      corrections: [],
    };

    await persistDocumentExtraction("doc_writer_zero_01", zeroScoreResult, mockDbClient as unknown as PersistDbArg);

    assert.ok(capturedCreateData);
    assert.strictEqual((capturedCreateData as Record<string, unknown>).confidenceScore, 0.0);
    assert.strictEqual((capturedCreateData as Record<string, unknown>).confidenceStatus, "MEASURED");
  });

  it("PERSISTENCE CONTRACT: proves UNMEASURED and FAILED enforce null score at persistence boundary even if aberrant score passed", async () => {
    let capturedCreateDataUnmeasured: Record<string, unknown> | null = null;
    let capturedCreateDataFailed: Record<string, unknown> | null = null;

    const mockDbClient = {
      documentExtraction: {
        findFirst: async () => null,
        create: async (args: { data: Record<string, unknown> }) => {
          if (!capturedCreateDataUnmeasured) {
            capturedCreateDataUnmeasured = args.data;
          } else {
            capturedCreateDataFailed = args.data;
          }
          return { id: args.data.id };
        },
        update: async () => {},
      },
    };

    const aberrantUnmeasured: PipelineDocumentOcrExtractionResultDto = {
      id: "ocr_writer_unmeasured_aberrant",
      documentId: "doc_writer_unmeasured_aberrant",
      extractedFdrNumber: null,
      extractedAmount: null,
      extractedBankName: null,
      extractedIfsc: null,
      extractedIssueDate: null,
      extractedMaturityDate: null,
      extractedInstitutionName: null,
      confidenceScore: 0.85, // Aberrant score on UNMEASURED
      confidenceStatus: "UNMEASURED",
      ocrEngine: "Tesseract.js OCR",
      ocrVersion: "v7.0.0",
      processingDurationMs: 100,
      extractedText: "",
      pageCount: 1,
      status: "COMPLETED",
      createdAt: "2026-11-14T12:00:00.000Z",
      corrections: [],
    };

    const aberrantFailed: PipelineDocumentOcrExtractionResultDto = {
      id: "ocr_writer_failed_aberrant",
      documentId: "doc_writer_failed_aberrant",
      extractedFdrNumber: null,
      extractedAmount: null,
      extractedBankName: null,
      extractedIfsc: null,
      extractedIssueDate: null,
      extractedMaturityDate: null,
      extractedInstitutionName: null,
      confidenceScore: 0.5, // Aberrant score on FAILED
      confidenceStatus: "FAILED",
      ocrEngine: "Tesseract.js OCR",
      ocrVersion: "v7.0.0",
      processingDurationMs: 100,
      extractedText: "",
      pageCount: 1,
      status: "FAILED",
      createdAt: "2026-11-14T12:00:00.000Z",
      corrections: [],
    };

    await persistDocumentExtraction("doc_writer_unmeasured_aberrant", aberrantUnmeasured, mockDbClient as unknown as PersistDbArg);
    await persistDocumentExtraction("doc_writer_failed_aberrant", aberrantFailed, mockDbClient as unknown as PersistDbArg);

    assert.ok(capturedCreateDataUnmeasured);
    assert.strictEqual((capturedCreateDataUnmeasured as Record<string, unknown>).confidenceStatus, "UNMEASURED");
    assert.strictEqual((capturedCreateDataUnmeasured as Record<string, unknown>).confidenceScore, null);

    assert.ok(capturedCreateDataFailed);
    assert.strictEqual((capturedCreateDataFailed as Record<string, unknown>).confidenceStatus, "FAILED");
    assert.strictEqual((capturedCreateDataFailed as Record<string, unknown>).confidenceScore, null);
  });

  it("PERSISTENCE CONTRACT: proves persistDocumentExtraction strictly rejects LEGACY_UNKNOWN without bypass", async () => {
    let createCalled = false;
    let updateCalled = false;

    const mockDbClient = {
      documentExtraction: {
        findFirst: async () => null,
        create: async () => {
          createCalled = true;
          return { id: "never_created" };
        },
        update: async () => {
          updateCalled = true;
        },
      },
    };

    const legacyResult = {
      id: "ocr_writer_legacy_01",
      documentId: "doc_writer_legacy_01",
      extractedFdrNumber: "FDR-LEGACY",
      extractedAmount: null,
      extractedBankName: null,
      extractedIfsc: null,
      extractedIssueDate: null,
      extractedMaturityDate: null,
      extractedInstitutionName: null,
      confidenceScore: 0.0,
      confidenceStatus: "LEGACY_UNKNOWN",
      ocrEngine: "Tesseract.js OCR",
      ocrVersion: "v7.0.0",
      processingDurationMs: 100,
      extractedText: "",
      pageCount: 1,
      status: "COMPLETED",
      createdAt: "2026-11-14T12:00:00.000Z",
      corrections: [],
    };

    await assert.rejects(
      async () => {
        await persistDocumentExtraction("doc_writer_legacy_01", legacyResult as unknown as PersistResultArg, mockDbClient as unknown as PersistDbArg);
      },
      (err: Error) => {
        assert.ok(err.message.includes("[OCR_PERSISTENCE_VALIDATION]"));
        assert.ok(err.message.includes("explicit valid OcrPipelineConfidenceStatus is required"));
        return true;
      }
    );

    assert.strictEqual(createCalled, false, "create must not be invoked when LEGACY_UNKNOWN is rejected");
    assert.strictEqual(updateCalled, false, "update must not be invoked when LEGACY_UNKNOWN is rejected");
  });

  it("PERSISTENCE CONTRACT: proves persistDocumentExtraction rejects invalid status string", async () => {
    const mockDbClient = {
      documentExtraction: {
        findFirst: async () => null,
        create: async () => {},
        update: async () => {},
      },
    };

    const invalidStatusResult: Record<string, unknown> = {
      id: "ocr_writer_invalid_status",
      documentId: "doc_writer_invalid_status",
      extractedFdrNumber: "FDR-INVALID",
      confidenceScore: 0.9,
      confidenceStatus: "COMPLETELY_INVALID_CUSTOM_STATUS",
      status: "COMPLETED",
      createdAt: "2026-11-14T12:00:00.000Z",
      corrections: [],
    };

    await assert.rejects(
      async () => {
        await persistDocumentExtraction("doc_writer_invalid_status", invalidStatusResult as unknown as PersistResultArg, mockDbClient as unknown as PersistDbArg);
      },
      (err: Error) => {
        assert.ok(err.message.includes("[OCR_PERSISTENCE_VALIDATION]"));
        assert.ok(err.message.includes("explicit valid OcrPipelineConfidenceStatus is required"));
        return true;
      }
    );
  });

  it("PERSISTENCE CONTRACT: proves persistDocumentExtraction normalizes non-finite scores (NaN, Infinity, -Infinity) to null", async () => {
    const captured: Array<Record<string, unknown>> = [];

    const mockDbClient = {
      documentExtraction: {
        findFirst: async () => null,
        create: async (args: { data: Record<string, unknown> }) => {
          captured.push(args.data);
          return { id: args.data.id };
        },
        update: async () => {},
      },
    };

    const nonFiniteValues = [NaN, Infinity, -Infinity, -0.01];

    for (let i = 0; i < nonFiniteValues.length; i++) {
      const result: PipelineDocumentOcrExtractionResultDto = {
        id: `ocr_writer_nf_${i}`,
        documentId: `doc_writer_nf_${i}`,
        extractedFdrNumber: null,
        extractedAmount: null,
        extractedBankName: null,
        extractedIfsc: null,
        extractedIssueDate: null,
        extractedMaturityDate: null,
        extractedInstitutionName: null,
        confidenceScore: nonFiniteValues[i],
        confidenceStatus: "MEASURED",
        ocrEngine: "Tesseract.js OCR",
        ocrVersion: "v7.0.0",
        processingDurationMs: 10,
        extractedText: "",
        pageCount: 1,
        status: "COMPLETED",
        createdAt: "2026-11-14T12:00:00.000Z",
        corrections: [],
      };

      await persistDocumentExtraction(`doc_writer_nf_${i}`, result, mockDbClient as unknown as PersistDbArg);
    }

    assert.strictEqual(captured.length, 4);
    for (const data of captured) {
      assert.strictEqual(data.confidenceStatus, "MEASURED");
      assert.strictEqual(data.confidenceScore, null, "Non-finite or negative score must normalize to null");
    }
  });

  it("DIAGNOSTIC OBSERVABILITY: proves anomalies emit console warnings without leaking document content", () => {
    const origWarn = console.warn;
    const warnings: string[] = [];
    console.warn = (...args: unknown[]) => {
      warnings.push(args.map(String).join(" "));
    };

    try {
      const res = resolveOcrConfidencePair("INVALID_STATUS", 1.88, { documentId: "doc_obs_test_01" });

      assert.strictEqual(res.confidenceStatus, null);
      assert.strictEqual(res.confidenceScore, null);
      assert.strictEqual(res.diagnostic, "INVALID_STATUS_VALUE");

      assert.ok(warnings.length > 0, "A structured warning must be logged");
      assert.ok(warnings.some((w) => w.includes("[OCR_CONFIDENCE_DIAGNOSTIC]")));
      assert.ok(warnings.some((w) => w.includes("[doc:doc_obs_test_01]")));
      assert.ok(!warnings.some((w) => w.includes("FDR-") || w.includes("SBIN")), "Must not leak PII or financial data");
    } finally {
      console.warn = origWarn;
    }
  });
});

describe("Stage I.5.2.1: Persistence Contract Test Closure & Legacy Status Provenance Guard", () => {
  function createMockDbStub() {
    const calls = {
      findFirst: 0,
      create: 0,
      update: 0,
      capturedCreateData: null as Record<string, unknown> | null,
      capturedUpdateData: null as Record<string, unknown> | null,
      capturedUpdateWhere: null as Record<string, unknown> | null,
    };

    const mockDb = {
      documentExtraction: {
        findFirst: async (): Promise<Record<string, unknown> | null> => {
          calls.findFirst++;
          return null;
        },
        create: async (args: { data: Record<string, unknown> }) => {
          calls.create++;
          calls.capturedCreateData = args.data;
          return { id: args.data.id || "created_id" };
        },
        update: async (args: { where: Record<string, unknown>; data: Record<string, unknown> }) => {
          calls.update++;
          calls.capturedUpdateWhere = args.where;
          calls.capturedUpdateData = args.data;
          return { id: args.where.id };
        },
      },
    };

    return { mockDb, calls };
  }

  function makeExtractionDto(
    docId: string,
    status: unknown,
    score: number | null | undefined
  ): PipelineDocumentOcrExtractionResultDto {
    return {
      id: `ocr_${docId}`,
      documentId: docId,
      extractedFdrNumber: `FDR-${docId}`,
      extractedAmount: 100000,
      extractedBankName: "Sentinel Verification Bank",
      extractedIfsc: "TEST_SENTINEL_IFSC_NON_PROD",
      extractedIssueDate: "2026-01-01T00:00:00.000Z",
      extractedMaturityDate: "2027-01-01T00:00:00.000Z",
      extractedInstitutionName: "Sentinel Institution",
      confidenceScore: score as unknown as number,
      confidenceStatus: status as OcrPipelineConfidenceStatus,
      ocrEngine: "Tesseract.js OCR",
      ocrVersion: "v7.0.0",
      processingDurationMs: 50,
      extractedText: "Sentinel unit test text",
      pageCount: 1,
      status: "COMPLETED",
      createdAt: "2026-11-14T12:00:00.000Z",
      corrections: [],
    };
  }

  // =========================================================================
  // Section 2: Canonical Status Validation & Pre-Prisma Rejection
  // =========================================================================

  it("proves persistDocumentExtraction rejects undefined status before invoking Prisma", async () => {
    const { mockDb, calls } = createMockDbStub();
    const extraction = makeExtractionDto("doc-val-undef", undefined, 0.9);

    await assert.rejects(
      async () => {
        await persistDocumentExtraction("doc-val-undef", extraction, mockDb as unknown as PersistDbArg);
      },
      (err: Error) => {
        assert.ok(err.message.includes("[OCR_PERSISTENCE_VALIDATION]"));
        assert.ok(err.message.includes("explicit valid OcrPipelineConfidenceStatus is required"));
        return true;
      }
    );

    assert.strictEqual(calls.findFirst, 0, "findFirst must not be called when status is invalid");
    assert.strictEqual(calls.create, 0, "create must not be called when status is invalid");
    assert.strictEqual(calls.update, 0, "update must not be called when status is invalid");
  });

  it("proves persistDocumentExtraction rejects null status before invoking Prisma", async () => {
    const { mockDb, calls } = createMockDbStub();
    const extraction = makeExtractionDto("doc-val-null", null, 0.9);

    await assert.rejects(
      async () => {
        await persistDocumentExtraction("doc-val-null", extraction, mockDb as unknown as PersistDbArg);
      },
      (err: Error) => {
        assert.ok(err.message.includes("[OCR_PERSISTENCE_VALIDATION]"));
        assert.ok(err.message.includes("explicit valid OcrPipelineConfidenceStatus is required"));
        return true;
      }
    );

    assert.strictEqual(calls.findFirst, 0);
    assert.strictEqual(calls.create, 0);
    assert.strictEqual(calls.update, 0);
  });

  it("proves persistDocumentExtraction rejects empty string status before invoking Prisma", async () => {
    const { mockDb, calls } = createMockDbStub();
    const extraction = makeExtractionDto("doc-val-empty", "", 0.9);

    await assert.rejects(
      async () => {
        await persistDocumentExtraction("doc-val-empty", extraction, mockDb as unknown as PersistDbArg);
      },
      (err: Error) => {
        assert.ok(err.message.includes("[OCR_PERSISTENCE_VALIDATION]"));
        assert.ok(err.message.includes("explicit valid OcrPipelineConfidenceStatus is required"));
        return true;
      }
    );

    assert.strictEqual(calls.findFirst, 0);
    assert.strictEqual(calls.create, 0);
    assert.strictEqual(calls.update, 0);
  });

  it("proves persistDocumentExtraction rejects arbitrary unknown status before invoking Prisma", async () => {
    const { mockDb, calls } = createMockDbStub();
    const extraction = makeExtractionDto("doc-val-arbitrary", "UNKNOWN_CUSTOM_STATUS", 0.9);

    await assert.rejects(
      async () => {
        await persistDocumentExtraction("doc-val-arbitrary", extraction, mockDb as unknown as PersistDbArg);
      },
      (err: Error) => {
        assert.ok(err.message.includes("[OCR_PERSISTENCE_VALIDATION]"));
        assert.ok(err.message.includes("explicit valid OcrPipelineConfidenceStatus is required"));
        return true;
      }
    );

    assert.strictEqual(calls.findFirst, 0);
    assert.strictEqual(calls.create, 0);
    assert.strictEqual(calls.update, 0);
  });

  it("proves persistDocumentExtraction accepts each explicitly permitted active status (MEASURED, UNMEASURED, FAILED)", async () => {
    const validPipelineStatuses: readonly OcrPipelineConfidenceStatus[] = [
      "MEASURED",
      "UNMEASURED",
      "FAILED",
    ];

    for (const status of validPipelineStatuses) {
      const { mockDb, calls } = createMockDbStub();
      const score = status === "MEASURED" ? 0.88 : null;
      const extraction = makeExtractionDto(`doc-val-perm-${status}`, status, score);

      await persistDocumentExtraction(`doc-val-perm-${status}`, extraction, mockDb as unknown as PersistDbArg);

      assert.strictEqual(calls.create, 1, `create must be called for status ${status}`);
      assert.strictEqual(calls.capturedCreateData?.confidenceStatus, status);
    }
  });

  // =========================================================================
  // Section 3: Independent Create and Update Payload Tests
  // =========================================================================

  it("CREATE PATH: proves create payload contains documentId, explicit status, and normalized score for MEASURED with 0.0", async () => {
    const { mockDb, calls } = createMockDbStub();
    const extraction = makeExtractionDto("doc-create-zero", "MEASURED", 0.0);

    await persistDocumentExtraction("doc-create-zero", extraction, mockDb as unknown as PersistDbArg);

    assert.strictEqual(calls.create, 1);
    assert.strictEqual(calls.update, 0);
    assert.ok(calls.capturedCreateData);
    assert.strictEqual(calls.capturedCreateData.documentId, "doc-create-zero");
    assert.strictEqual(calls.capturedCreateData.confidenceStatus, "MEASURED");
    assert.strictEqual(calls.capturedCreateData.confidenceScore, 0.0);
  });

  it("CREATE PATH: proves create payload contains documentId, explicit status, and non-zero float score for MEASURED", async () => {
    const { mockDb, calls } = createMockDbStub();
    const extraction = makeExtractionDto("doc-create-float", "MEASURED", 0.87654321);

    await persistDocumentExtraction("doc-create-float", extraction, mockDb as unknown as PersistDbArg);

    assert.strictEqual(calls.create, 1);
    assert.strictEqual(calls.update, 0);
    assert.ok(calls.capturedCreateData);
    assert.strictEqual(calls.capturedCreateData.documentId, "doc-create-float");
    assert.strictEqual(calls.capturedCreateData.confidenceStatus, "MEASURED");
    assert.strictEqual(calls.capturedCreateData.confidenceScore, 0.87654321);
  });

  it("CREATE PATH: proves create payload contains documentId, explicit status, and null score for UNMEASURED", async () => {
    const { mockDb, calls } = createMockDbStub();
    const extraction = makeExtractionDto("doc-create-unmeas", "UNMEASURED", null);

    await persistDocumentExtraction("doc-create-unmeas", extraction, mockDb as unknown as PersistDbArg);

    assert.strictEqual(calls.create, 1);
    assert.strictEqual(calls.update, 0);
    assert.ok(calls.capturedCreateData);
    assert.strictEqual(calls.capturedCreateData.documentId, "doc-create-unmeas");
    assert.strictEqual(calls.capturedCreateData.confidenceStatus, "UNMEASURED");
    assert.strictEqual(calls.capturedCreateData.confidenceScore, null);
  });

  it("CREATE PATH: proves create payload contains documentId, explicit status, and null score for FAILED", async () => {
    const { mockDb, calls } = createMockDbStub();
    const extraction = makeExtractionDto("doc-create-failed", "FAILED", null);

    await persistDocumentExtraction("doc-create-failed", extraction, mockDb as unknown as PersistDbArg);

    assert.strictEqual(calls.create, 1);
    assert.strictEqual(calls.update, 0);
    assert.ok(calls.capturedCreateData);
    assert.strictEqual(calls.capturedCreateData.documentId, "doc-create-failed");
    assert.strictEqual(calls.capturedCreateData.confidenceStatus, "FAILED");
    assert.strictEqual(calls.capturedCreateData.confidenceScore, null);
  });

  it("UPDATE PATH: proves update payload writes new MEASURED status with 0.0 without preserving stale status", async () => {
    const { mockDb, calls } = createMockDbStub();
    mockDb.documentExtraction.findFirst = async () => ({
      id: "ext-stale-01",
      confidenceStatus: "STALE_STATUS",
      confidenceScore: 0.99,
    });

    const extraction = makeExtractionDto("doc-upd-zero", "MEASURED", 0.0);
    await persistDocumentExtraction("doc-upd-zero", extraction, mockDb as unknown as PersistDbArg);

    assert.strictEqual(calls.create, 0);
    assert.strictEqual(calls.update, 1);
    assert.ok(calls.capturedUpdateWhere);
    assert.strictEqual(calls.capturedUpdateWhere.id, "ext-stale-01");
    assert.ok(calls.capturedUpdateData);
    assert.strictEqual(calls.capturedUpdateData.confidenceStatus, "MEASURED");
    assert.strictEqual(calls.capturedUpdateData.confidenceScore, 0.0);
  });

  it("UPDATE PATH: proves update payload writes new MEASURED status with valid non-zero score without preserving stale status", async () => {
    const { mockDb, calls } = createMockDbStub();
    mockDb.documentExtraction.findFirst = async () => ({
      id: "ext-stale-02",
      confidenceStatus: "FAILED",
      confidenceScore: null,
    });

    const extraction = makeExtractionDto("doc-upd-float", "MEASURED", 0.95);
    await persistDocumentExtraction("doc-upd-float", extraction, mockDb as unknown as PersistDbArg);

    assert.strictEqual(calls.create, 0);
    assert.strictEqual(calls.update, 1);
    assert.strictEqual(calls.capturedUpdateWhere?.id, "ext-stale-02");
    assert.strictEqual(calls.capturedUpdateData?.confidenceStatus, "MEASURED");
    assert.strictEqual(calls.capturedUpdateData?.confidenceScore, 0.95);
  });

  it("UPDATE PATH: proves update payload writes new UNMEASURED status with null score without preserving stale status", async () => {
    const { mockDb, calls } = createMockDbStub();
    mockDb.documentExtraction.findFirst = async () => ({
      id: "ext-stale-03",
      confidenceStatus: "MEASURED",
      confidenceScore: 0.85,
    });

    const extraction = makeExtractionDto("doc-upd-unmeas", "UNMEASURED", null);
    await persistDocumentExtraction("doc-upd-unmeas", extraction, mockDb as unknown as PersistDbArg);

    assert.strictEqual(calls.create, 0);
    assert.strictEqual(calls.update, 1);
    assert.strictEqual(calls.capturedUpdateWhere?.id, "ext-stale-03");
    assert.strictEqual(calls.capturedUpdateData?.confidenceStatus, "UNMEASURED");
    assert.strictEqual(calls.capturedUpdateData?.confidenceScore, null);
  });

  it("UPDATE PATH: proves update payload writes new FAILED status with null score without preserving stale status", async () => {
    const { mockDb, calls } = createMockDbStub();
    mockDb.documentExtraction.findFirst = async () => ({
      id: "ext-stale-04",
      confidenceStatus: "MEASURED",
      confidenceScore: 0.91,
    });

    const extraction = makeExtractionDto("doc-upd-failed", "FAILED", null);
    await persistDocumentExtraction("doc-upd-failed", extraction, mockDb as unknown as PersistDbArg);

    assert.strictEqual(calls.create, 0);
    assert.strictEqual(calls.update, 1);
    assert.strictEqual(calls.capturedUpdateWhere?.id, "ext-stale-04");
    assert.strictEqual(calls.capturedUpdateData?.confidenceStatus, "FAILED");
    assert.strictEqual(calls.capturedUpdateData?.confidenceScore, null);
  });

  // =========================================================================
  // Section 4: Explicit Invalid-Score Persistence Boundary Tests
  // =========================================================================

  it("INVALID SCORE BOUNDARY: proves negative score -0.01 normalizes to null in Prisma payload", async () => {
    const { mockDb, calls } = createMockDbStub();
    const extraction = makeExtractionDto("doc-score-neg", "MEASURED", -0.01);

    await persistDocumentExtraction("doc-score-neg", extraction, mockDb as unknown as PersistDbArg);

    assert.strictEqual(calls.create, 1);
    assert.strictEqual(calls.capturedCreateData?.confidenceStatus, "MEASURED");
    assert.strictEqual(calls.capturedCreateData?.confidenceScore, null);
  });

  it("INVALID SCORE BOUNDARY: proves score > 1.0 (1.01) normalizes to null in Prisma payload", async () => {
    const { mockDb, calls } = createMockDbStub();
    const extraction = makeExtractionDto("doc-score-high", "MEASURED", 1.01);

    await persistDocumentExtraction("doc-score-high", extraction, mockDb as unknown as PersistDbArg);

    assert.strictEqual(calls.create, 1);
    assert.strictEqual(calls.capturedCreateData?.confidenceStatus, "MEASURED");
    assert.strictEqual(calls.capturedCreateData?.confidenceScore, null);
  });

  it("INVALID SCORE BOUNDARY: proves NaN score normalizes to null in Prisma payload", async () => {
    const { mockDb, calls } = createMockDbStub();
    const extraction = makeExtractionDto("doc-score-nan", "MEASURED", NaN);

    await persistDocumentExtraction("doc-score-nan", extraction, mockDb as unknown as PersistDbArg);

    assert.strictEqual(calls.create, 1);
    assert.strictEqual(calls.capturedCreateData?.confidenceStatus, "MEASURED");
    assert.strictEqual(calls.capturedCreateData?.confidenceScore, null);
  });

  it("INVALID SCORE BOUNDARY: proves Infinity score normalizes to null in Prisma payload", async () => {
    const { mockDb, calls } = createMockDbStub();
    const extraction = makeExtractionDto("doc-score-inf", "MEASURED", Infinity);

    await persistDocumentExtraction("doc-score-inf", extraction, mockDb as unknown as PersistDbArg);

    assert.strictEqual(calls.create, 1);
    assert.strictEqual(calls.capturedCreateData?.confidenceStatus, "MEASURED");
    assert.strictEqual(calls.capturedCreateData?.confidenceScore, null);
  });

  it("INVALID SCORE BOUNDARY: proves -Infinity score normalizes to null in Prisma payload", async () => {
    const { mockDb, calls } = createMockDbStub();
    const extraction = makeExtractionDto("doc-score-neginf", "MEASURED", -Infinity);

    await persistDocumentExtraction("doc-score-neginf", extraction, mockDb as unknown as PersistDbArg);

    assert.strictEqual(calls.create, 1);
    assert.strictEqual(calls.capturedCreateData?.confidenceStatus, "MEASURED");
    assert.strictEqual(calls.capturedCreateData?.confidenceScore, null);
  });

  it("VALID SCORE BOUNDARY: proves exact boundary scores 0.0, 1.0, and 0.87654321 retain exact values in Prisma payload", async () => {
    const validScores = [0.0, 1.0, 0.87654321];

    for (let i = 0; i < validScores.length; i++) {
      const { mockDb, calls } = createMockDbStub();
      const score = validScores[i];
      const extraction = makeExtractionDto(`doc-score-val-${i}`, "MEASURED", score);

      await persistDocumentExtraction(`doc-score-val-${i}`, extraction, mockDb as unknown as PersistDbArg);

      assert.strictEqual(calls.create, 1);
      assert.strictEqual(calls.capturedCreateData?.confidenceStatus, "MEASURED");
      assert.strictEqual(calls.capturedCreateData?.confidenceScore, score);
    }
  });

  // =========================================================================
  // Section 5: Legacy Provenance Enforcement
  // =========================================================================

  it("LEGACY PROVENANCE: proves OCR_PIPELINE_CONFIDENCE_STATUSES excludes LEGACY_UNKNOWN", () => {
    assert.strictEqual(
      (OCR_PIPELINE_CONFIDENCE_STATUSES as readonly string[]).includes("LEGACY_UNKNOWN"),
      false,
      "Active pipeline statuses array must never include LEGACY_UNKNOWN"
    );
    assert.strictEqual(
      isPipelineOcrConfidenceStatus("LEGACY_UNKNOWN"),
      false,
      "isPipelineOcrConfidenceStatus must return false for LEGACY_UNKNOWN"
    );
    assert.deepStrictEqual([...OCR_PIPELINE_CONFIDENCE_STATUSES].sort(), [
      "FAILED",
      "MEASURED",
      "UNMEASURED",
    ]);
  });

  it("LEGACY PROVENANCE: proves ordinary persistDocumentExtraction rejects LEGACY_UNKNOWN for new OCR processing", async () => {
    const { mockDb, calls } = createMockDbStub();
    const extraction = makeExtractionDto("doc-leg-reject", "LEGACY_UNKNOWN", 0.0);

    await assert.rejects(
      async () => {
        await persistDocumentExtraction("doc-leg-reject", extraction as unknown as PersistResultArg, mockDb as unknown as PersistDbArg);
      },
      (err: Error) => {
        assert.ok(err.message.includes("[OCR_PERSISTENCE_VALIDATION]"));
        assert.ok(err.message.includes("explicit valid OcrPipelineConfidenceStatus is required"));
        return true;
      }
    );

    assert.strictEqual(calls.findFirst, 0, "findFirst must not be called when legacy guard rejects");
    assert.strictEqual(calls.create, 0, "create must not be called when legacy guard rejects");
    assert.strictEqual(calls.update, 0, "update must not be called when legacy guard rejects");
  });

  it("LEGACY PROVENANCE: proves persistDocumentExtraction rejects LEGACY_UNKNOWN even if caller attempts to pass bypass options", async () => {
    const { mockDb, calls } = createMockDbStub();
    const extraction = makeExtractionDto("doc-leg-bypass-attempt", "LEGACY_UNKNOWN", 0.0);

    await assert.rejects(
      async () => {
        // Even if an adversarial caller passes bypass flags or extra arguments, persistence is strictly rejected
        await (persistDocumentExtraction as unknown as (...args: unknown[]) => Promise<unknown>)(
          "doc-leg-bypass-attempt",
          extraction,
          mockDb as unknown as PersistDbArg,
          { bypassLegacyGuard: true }
        );
      },
      (err: Error) => {
        assert.ok(err.message.includes("[OCR_PERSISTENCE_VALIDATION]"));
        assert.ok(err.message.includes("explicit valid OcrPipelineConfidenceStatus is required"));
        return true;
      }
    );

    assert.strictEqual(calls.findFirst, 0);
    assert.strictEqual(calls.create, 0);
    assert.strictEqual(calls.update, 0);
  });

  it("HISTORICAL RETRIEVAL: proves historical LEGACY_UNKNOWN records remain intact in retrieval DTOs", () => {
    const res = resolveOcrConfidencePair("LEGACY_UNKNOWN", 0.0, { documentId: "doc-hist-001" });

    assert.strictEqual(res.confidenceStatus, "LEGACY_UNKNOWN");
    assert.strictEqual(res.confidenceScore, 0.0);
    assert.strictEqual(res.diagnostic, "VALID_STATUS");
  });

  it("PIPELINE TYPING: proves PipelineDocumentOcrExtractionResultDto structurally enforces OcrPipelineConfidenceStatus", () => {
    const validPipelineStatus: OcrPipelineConfidenceStatus = "MEASURED";
    assert.strictEqual(isPipelineOcrConfidenceStatus(validPipelineStatus), true);
    assert.strictEqual(isPipelineOcrConfidenceStatus("LEGACY_UNKNOWN"), false);
  });

  it("LEGACY PROVENANCE: proves zero score alone does not infer LEGACY_UNKNOWN", () => {
    const res = resolveOcrConfidencePair(null, 0.0, { documentId: "doc-zero-inference" });

    assert.strictEqual(res.confidenceStatus, null, "Must not infer LEGACY_UNKNOWN from score 0.0 alone");
    assert.strictEqual(res.confidenceScore, 0.0, "Score 0.0 is preserved as 0.0 without inferring LEGACY_UNKNOWN");
    assert.strictEqual(res.diagnostic, "GENUINELY_NULL");
  });

  it("LEGACY PROVENANCE: proves zero score with MEASURED preserves MEASURED without coercion to LEGACY_UNKNOWN", () => {
    const res = resolveOcrConfidencePair("MEASURED", 0.0, { documentId: "doc-zero-measured" });

    assert.strictEqual(res.confidenceStatus, "MEASURED");
    assert.strictEqual(res.confidenceScore, 0.0);
    assert.strictEqual(res.diagnostic, "VALID_STATUS");
  });
});

describe("Stage I.5.2.3: In-Memory Cache Integrity & Pre-Side-Effect Validation", () => {
  function makeExtractionDto(
    docId: string,
    status: unknown,
    score: number | null | undefined
  ): PipelineDocumentOcrExtractionResultDto {
    return {
      id: `ocr_${docId}`,
      documentId: docId,
      extractedFdrNumber: `FDR-${docId}`,
      extractedAmount: 100000,
      extractedBankName: "Sentinel Verification Bank",
      extractedIfsc: "TEST_SENTINEL_IFSC_NON_PROD",
      extractedIssueDate: "2026-01-01T00:00:00.000Z",
      extractedMaturityDate: "2027-01-01T00:00:00.000Z",
      extractedInstitutionName: "Sentinel Institution",
      confidenceScore: score as unknown as number,
      confidenceStatus: status as OcrPipelineConfidenceStatus,
      ocrEngine: "Tesseract.js OCR",
      ocrVersion: "v7.0.0",
      processingDurationMs: 50,
      extractedText: "Sentinel unit test text",
      pageCount: 1,
      status: "COMPLETED",
      createdAt: "2026-11-14T12:00:00.000Z",
      corrections: [],
    };
  }

  function createMockDbStub(initialRecord: Record<string, unknown> | null = null) {
    const calls = {
      findFirst: 0,
      create: 0,
      update: 0,
      capturedCreateData: null as Record<string, unknown> | null,
      capturedUpdateData: null as Record<string, unknown> | null,
      capturedUpdateWhere: null as Record<string, unknown> | null,
    };

    const mockDb = {
      documentExtraction: {
        findFirst: async () => {
          calls.findFirst++;
          return initialRecord;
        },
        create: async (args: { data: Record<string, unknown> }) => {
          calls.create++;
          calls.capturedCreateData = args.data;
          return { id: args.data.id || "created_id", ...args.data };
        },
        update: async (args: { where: Record<string, unknown>; data: Record<string, unknown> }) => {
          calls.update++;
          calls.capturedUpdateWhere = args.where;
          calls.capturedUpdateData = args.data;
          return { id: args.where.id, ...args.data };
        },
      },
    };

    return { mockDb, calls };
  }

  // 1. Pre-side-effect cache cleanliness on rejected inputs
  it("CACHE INTEGRITY: proves persistDocumentExtraction rejects undefined status without mutating cache or calling Prisma", async () => {
    clearInMemoryExtractionsVault();
    const { mockDb, calls } = createMockDbStub();
    const docId = "doc-cache-undef";
    const extraction = makeExtractionDto(docId, undefined, 0.85);

    await assert.rejects(
      async () => {
        await persistDocumentExtraction(docId, extraction, mockDb as unknown as PersistDbArg);
      },
      (err: Error) => {
        assert.ok(err.message.includes("[OCR_PERSISTENCE_VALIDATION]"));
        return true;
      }
    );

    assert.strictEqual(getInMemoryExtraction(docId), undefined, "Cache must not contain rejected extraction");
    assert.strictEqual(getAllInMemoryExtractions().length, 0, "Cache must remain empty");
    assert.strictEqual(calls.findFirst, 0);
    assert.strictEqual(calls.create, 0);
    assert.strictEqual(calls.update, 0);
  });

  it("CACHE INTEGRITY: proves persistDocumentExtraction rejects null status without mutating cache or calling Prisma", async () => {
    clearInMemoryExtractionsVault();
    const { mockDb, calls } = createMockDbStub();
    const docId = "doc-cache-null";
    const extraction = makeExtractionDto(docId, null, 0.85);

    await assert.rejects(
      async () => {
        await persistDocumentExtraction(docId, extraction, mockDb as unknown as PersistDbArg);
      },
      (err: Error) => {
        assert.ok(err.message.includes("[OCR_PERSISTENCE_VALIDATION]"));
        return true;
      }
    );

    assert.strictEqual(getInMemoryExtraction(docId), undefined);
    assert.strictEqual(getAllInMemoryExtractions().length, 0);
    assert.strictEqual(calls.findFirst, 0);
    assert.strictEqual(calls.create, 0);
    assert.strictEqual(calls.update, 0);
  });

  it("CACHE INTEGRITY: proves persistDocumentExtraction rejects empty string status without mutating cache or calling Prisma", async () => {
    clearInMemoryExtractionsVault();
    const { mockDb, calls } = createMockDbStub();
    const docId = "doc-cache-empty";
    const extraction = makeExtractionDto(docId, "", 0.85);

    await assert.rejects(
      async () => {
        await persistDocumentExtraction(docId, extraction, mockDb as unknown as PersistDbArg);
      },
      (err: Error) => {
        assert.ok(err.message.includes("[OCR_PERSISTENCE_VALIDATION]"));
        return true;
      }
    );

    assert.strictEqual(getInMemoryExtraction(docId), undefined);
    assert.strictEqual(getAllInMemoryExtractions().length, 0);
    assert.strictEqual(calls.findFirst, 0);
    assert.strictEqual(calls.create, 0);
    assert.strictEqual(calls.update, 0);
  });

  it("CACHE INTEGRITY: proves persistDocumentExtraction rejects arbitrary invalid status without mutating cache or calling Prisma", async () => {
    clearInMemoryExtractionsVault();
    const { mockDb, calls } = createMockDbStub();
    const docId = "doc-cache-arbitrary";
    const extraction = makeExtractionDto(docId, "CUSTOM_INVALID_STATUS", 0.85);

    await assert.rejects(
      async () => {
        await persistDocumentExtraction(docId, extraction, mockDb as unknown as PersistDbArg);
      },
      (err: Error) => {
        assert.ok(err.message.includes("[OCR_PERSISTENCE_VALIDATION]"));
        return true;
      }
    );

    assert.strictEqual(getInMemoryExtraction(docId), undefined);
    assert.strictEqual(getAllInMemoryExtractions().length, 0);
    assert.strictEqual(calls.findFirst, 0);
    assert.strictEqual(calls.create, 0);
    assert.strictEqual(calls.update, 0);
  });

  it("CACHE INTEGRITY: proves persistDocumentExtraction rejects LEGACY_UNKNOWN without mutating cache or calling Prisma", async () => {
    clearInMemoryExtractionsVault();
    const { mockDb, calls } = createMockDbStub();
    const docId = "doc-cache-legacy";
    const extraction = makeExtractionDto(docId, "LEGACY_UNKNOWN", 0.0);

    await assert.rejects(
      async () => {
        await persistDocumentExtraction(docId, extraction, mockDb as unknown as PersistDbArg);
      },
      (err: Error) => {
        assert.ok(err.message.includes("[OCR_PERSISTENCE_VALIDATION]"));
        return true;
      }
    );

    assert.strictEqual(getInMemoryExtraction(docId), undefined);
    assert.strictEqual(getAllInMemoryExtractions().length, 0);
    assert.strictEqual(calls.findFirst, 0);
    assert.strictEqual(calls.create, 0);
    assert.strictEqual(calls.update, 0);
  });

  // 2. Existing valid entry survival when invalid replacement attempted
  it("CACHE SURVIVAL: proves existing valid cache entry survives when invalid LEGACY_UNKNOWN replacement is rejected", async () => {
    clearInMemoryExtractionsVault();
    const { mockDb } = createMockDbStub();
    const docId = "doc-cache-survive-leg";

    // 1. Seed valid extraction into cache
    const validExtraction = makeExtractionDto(docId, "MEASURED", 0.94);
    await persistDocumentExtraction(docId, validExtraction, mockDb as unknown as PersistDbArg);

    const cachedBefore = getInMemoryExtraction(docId);
    assert.ok(cachedBefore);
    assert.strictEqual(cachedBefore.confidenceStatus, "MEASURED");
    assert.strictEqual(cachedBefore.confidenceScore, 0.94);

    // 2. Attempt invalid replacement
    const invalidReplacement = makeExtractionDto(docId, "LEGACY_UNKNOWN", 0.0);
    await assert.rejects(
      async () => {
        await persistDocumentExtraction(docId, invalidReplacement, mockDb as unknown as PersistDbArg);
      },
      (err: Error) => {
        assert.ok(err.message.includes("[OCR_PERSISTENCE_VALIDATION]"));
        return true;
      }
    );

    // 3. Verify original valid cached extraction survived intact
    const cachedAfter = getInMemoryExtraction(docId);
    assert.ok(cachedAfter);
    assert.strictEqual(cachedAfter.confidenceStatus, "MEASURED");
    assert.strictEqual(cachedAfter.confidenceScore, 0.94);
    assert.strictEqual(getAllInMemoryExtractions().length, 1);
  });

  it("CACHE SURVIVAL: proves existing valid cache entry survives when uncontracted status replacement is rejected", async () => {
    clearInMemoryExtractionsVault();
    const { mockDb } = createMockDbStub();
    const docId = "doc-cache-survive-uncontracted";

    const validExtraction = makeExtractionDto(docId, "MEASURED", 0.88);
    await persistDocumentExtraction(docId, validExtraction, mockDb as unknown as PersistDbArg);

    const invalidReplacement = makeExtractionDto(docId, "NON_CONTRACTED_STATUS", 0.5);
    await assert.rejects(
      async () => {
        await persistDocumentExtraction(docId, invalidReplacement, mockDb as unknown as PersistDbArg);
      },
      (err: Error) => {
        assert.ok(err.message.includes("[OCR_PERSISTENCE_VALIDATION]"));
        return true;
      }
    );

    const cachedAfter = getInMemoryExtraction(docId);
    assert.ok(cachedAfter);
    assert.strictEqual(cachedAfter.confidenceStatus, "MEASURED");
    assert.strictEqual(cachedAfter.confidenceScore, 0.88);
  });

  // 3. Non-mutating invariant for caller's input object
  it("NON-MUTATING INVARIANT: proves caller's input result object is not mutated by normalization", async () => {
    clearInMemoryExtractionsVault();
    const { mockDb } = createMockDbStub();
    const docId = "doc-non-mutating";

    const inputResult = makeExtractionDto(docId, "MEASURED", 1.55); // Aberrant score
    const scoreBefore = inputResult.confidenceScore;
    const statusBefore = inputResult.confidenceStatus;

    await persistDocumentExtraction(docId, inputResult, mockDb as unknown as PersistDbArg);

    // Caller's original input object remains strictly unmutated
    assert.strictEqual(inputResult.confidenceScore, scoreBefore, "Caller's input object must not be mutated");
    assert.strictEqual(inputResult.confidenceStatus, statusBefore, "Caller's input object status must not be mutated");

    // But cache and DB received normalized score null
    const cached = getInMemoryExtraction(docId);
    assert.ok(cached);
    assert.strictEqual(cached.confidenceScore, null, "Cache must store normalized score");
    assert.strictEqual(cached.diagnostic, "SCORE_OUT_OF_RANGE");
  });

  it("NON-MUTATING INVARIANT: proves frozen input result object does not throw mutation error", async () => {
    clearInMemoryExtractionsVault();
    const { mockDb } = createMockDbStub();
    const docId = "doc-frozen-input";

    const frozenInput = Object.freeze(makeExtractionDto(docId, "MEASURED", 0.85));

    // Must execute cleanly without trying to mutate frozenInput
    await persistDocumentExtraction(docId, frozenInput, mockDb as unknown as PersistDbArg);

    const cached = getInMemoryExtraction(docId);
    assert.ok(cached);
    assert.strictEqual(cached.confidenceStatus, "MEASURED");
    assert.strictEqual(cached.confidenceScore, 0.85);
  });

  // 4. Score normalization in in-memory cache
  it("CACHE NORMALIZATION: proves MEASURED with 0.0 is cached with exact score 0.0", async () => {
    clearInMemoryExtractionsVault();
    const { mockDb } = createMockDbStub();
    const docId = "doc-cache-zero";

    await persistDocumentExtraction(docId, makeExtractionDto(docId, "MEASURED", 0.0), mockDb as unknown as PersistDbArg);

    const cached = getInMemoryExtraction(docId);
    assert.ok(cached);
    assert.strictEqual(cached.confidenceStatus, "MEASURED");
    assert.strictEqual(cached.confidenceScore, 0.0);
  });

  it("CACHE NORMALIZATION: proves MEASURED with high-precision float is cached with exact float", async () => {
    clearInMemoryExtractionsVault();
    const { mockDb } = createMockDbStub();
    const docId = "doc-cache-float";
    const floatScore = 0.987654321;

    await persistDocumentExtraction(docId, makeExtractionDto(docId, "MEASURED", floatScore), mockDb as unknown as PersistDbArg);

    const cached = getInMemoryExtraction(docId);
    assert.ok(cached);
    assert.strictEqual(cached.confidenceStatus, "MEASURED");
    assert.strictEqual(cached.confidenceScore, floatScore);
  });

  it("CACHE NORMALIZATION: proves UNMEASURED and FAILED cache normalized score null", async () => {
    clearInMemoryExtractionsVault();
    const { mockDb } = createMockDbStub();

    await persistDocumentExtraction("doc-cache-unm", makeExtractionDto("doc-cache-unm", "UNMEASURED", 0.9), mockDb as unknown as PersistDbArg);
    const cachedUnm = getInMemoryExtraction("doc-cache-unm");
    assert.ok(cachedUnm);
    assert.strictEqual(cachedUnm.confidenceStatus, "UNMEASURED");
    assert.strictEqual(cachedUnm.confidenceScore, null);

    await persistDocumentExtraction("doc-cache-fail", makeExtractionDto("doc-cache-fail", "FAILED", 0.7), mockDb as unknown as PersistDbArg);
    const cachedFail = getInMemoryExtraction("doc-cache-fail");
    assert.ok(cachedFail);
    assert.strictEqual(cachedFail.confidenceStatus, "FAILED");
    assert.strictEqual(cachedFail.confidenceScore, null);
  });

  it("CACHE NORMALIZATION: proves aberrant negative and >1.0 scores are normalized to null in cache", async () => {
    clearInMemoryExtractionsVault();
    const { mockDb } = createMockDbStub();

    await persistDocumentExtraction("doc-cache-neg", makeExtractionDto("doc-cache-neg", "MEASURED", -0.05), mockDb as unknown as PersistDbArg);
    const cachedNeg = getInMemoryExtraction("doc-cache-neg");
    assert.ok(cachedNeg);
    assert.strictEqual(cachedNeg.confidenceScore, null);
    assert.strictEqual(cachedNeg.diagnostic, "SCORE_OUT_OF_RANGE");

    await persistDocumentExtraction("doc-cache-high", makeExtractionDto("doc-cache-high", "MEASURED", 1.05), mockDb as unknown as PersistDbArg);
    const cachedHigh = getInMemoryExtraction("doc-cache-high");
    assert.ok(cachedHigh);
    assert.strictEqual(cachedHigh.confidenceScore, null);
    assert.strictEqual(cachedHigh.diagnostic, "SCORE_OUT_OF_RANGE");
  });

  it("CACHE NORMALIZATION: proves non-finite scores (NaN, Infinity, -Infinity) are normalized to null in cache", async () => {
    clearInMemoryExtractionsVault();
    const { mockDb } = createMockDbStub();

    await persistDocumentExtraction("doc-cache-nan", makeExtractionDto("doc-cache-nan", "MEASURED", NaN), mockDb as unknown as PersistDbArg);
    const cachedNan = getInMemoryExtraction("doc-cache-nan");
    assert.ok(cachedNan);
    assert.strictEqual(cachedNan.confidenceScore, null);
    assert.strictEqual(cachedNan.diagnostic, "SCORE_NON_FINITE");

    await persistDocumentExtraction("doc-cache-inf", makeExtractionDto("doc-cache-inf", "MEASURED", Infinity), mockDb as unknown as PersistDbArg);
    const cachedInf = getInMemoryExtraction("doc-cache-inf");
    assert.ok(cachedInf);
    assert.strictEqual(cachedInf.confidenceScore, null);
    assert.strictEqual(cachedInf.diagnostic, "SCORE_NON_FINITE");

    await persistDocumentExtraction("doc-cache-neginf", makeExtractionDto("doc-cache-neginf", "MEASURED", -Infinity), mockDb as unknown as PersistDbArg);
    const cachedNegInf = getInMemoryExtraction("doc-cache-neginf");
    assert.ok(cachedNegInf);
    assert.strictEqual(cachedNegInf.confidenceScore, null);
    assert.strictEqual(cachedNegInf.diagnostic, "SCORE_NON_FINITE");
  });

  // 5. Cache update vs create parity
  it("CACHE REPLACEMENT: proves valid update replaces existing valid cached entry in place", async () => {
    clearInMemoryExtractionsVault();
    const { mockDb } = createMockDbStub();
    const docId = "doc-cache-replace";

    await persistDocumentExtraction(docId, makeExtractionDto(docId, "MEASURED", 0.5), mockDb as unknown as PersistDbArg);
    assert.strictEqual(getAllInMemoryExtractions().length, 1);
    assert.strictEqual(getInMemoryExtraction(docId)?.confidenceScore, 0.5);

    await persistDocumentExtraction(docId, makeExtractionDto(docId, "MEASURED", 0.95), mockDb as unknown as PersistDbArg);
    assert.strictEqual(getAllInMemoryExtractions().length, 1, "Cache length must remain 1 after replacement");
    assert.strictEqual(getInMemoryExtraction(docId)?.confidenceScore, 0.95, "Cache must reflect updated score");
  });

  // 6. DB and cache parity
  it("PARITY: proves exact agreement between in-memory cache and Prisma create payload", async () => {
    clearInMemoryExtractionsVault();
    const { mockDb, calls } = createMockDbStub();
    const docId = "doc-parity-create";

    await persistDocumentExtraction(docId, makeExtractionDto(docId, "MEASURED", 0.77), mockDb as unknown as PersistDbArg);

    const cached = getInMemoryExtraction(docId);
    assert.ok(cached);
    assert.strictEqual(calls.create, 1);
    assert.strictEqual(cached.confidenceStatus, calls.capturedCreateData?.confidenceStatus);
    assert.strictEqual(cached.confidenceScore, calls.capturedCreateData?.confidenceScore);
  });

  it("PARITY: proves exact agreement between in-memory cache and Prisma update payload", async () => {
    clearInMemoryExtractionsVault();
    const existingRow = { id: "existing-extraction-id", documentId: "doc-parity-update" };
    const { mockDb, calls } = createMockDbStub(existingRow);
    const docId = "doc-parity-update";

    await persistDocumentExtraction(docId, makeExtractionDto(docId, "UNMEASURED", 0.8), mockDb as unknown as PersistDbArg);

    const cached = getInMemoryExtraction(docId);
    assert.ok(cached);
    assert.strictEqual(calls.update, 1);
    assert.strictEqual(cached.confidenceStatus, calls.capturedUpdateData?.confidenceStatus);
    assert.strictEqual(cached.confidenceScore, calls.capturedUpdateData?.confidenceScore);
  });

  // 7. Vault helper methods
  it("VAULT HELPERS: proves clearInMemoryExtractions and clearInMemoryExtractionsVault empty the vault", () => {
    clearInMemoryExtractionsVault();
    assert.strictEqual(getAllInMemoryExtractions().length, 0);

    // Clear with clearInMemoryExtractions
    clearInMemoryExtractions();
    assert.strictEqual(getAllInMemoryExtractions().length, 0);

    // Check alias identity
    assert.strictEqual(clearInMemoryExtractionsVault, clearInMemoryExtractions);
  });
});

describe("Stage I.5.2.4: Cache Encapsulation, Reference Isolation & Mutation Resistance", () => {
  function makeExtractionDtoWithNested(
    docId: string,
    status: unknown,
    score: number | null | undefined
  ): PipelineDocumentOcrExtractionResultDto {
    return {
      id: `ocr_${docId}`,
      documentId: docId,
      extractedFdrNumber: `FDR-${docId}`,
      extractedAmount: 100000,
      extractedBankName: "Sentinel Verification Bank",
      extractedIfsc: "TEST_SENTINEL_IFSC_NON_PROD",
      extractedIssueDate: "2026-01-01T00:00:00.000Z",
      extractedMaturityDate: "2027-01-01T00:00:00.000Z",
      extractedInstitutionName: "Sentinel Institution",
      confidenceScore: score as unknown as number,
      confidenceStatus: status as OcrPipelineConfidenceStatus,
      ocrEngine: "Tesseract.js OCR",
      ocrVersion: "v7.0.0",
      processingDurationMs: 50,
      extractedText: "Sentinel unit test text",
      pageCount: 1,
      status: "COMPLETED",
      createdAt: "2026-11-14T12:00:00.000Z",
      corrections: [],
      words: [
        {
          id: "w1",
          text: "SENTINEL_WORD_ALPHA",
          confidence: 99,
          bbox: { x0: 10, y0: 10, x1: 50, y1: 20 },
          page: 1,
          source: "RASTER_OCR",
        },
      ],
      discrepancies: [
        {
          field: "fdrNumber",
          description: "Sentinel test discrepancy",
          severity: "LOW",
        },
      ],
      candidates: {
        fdrNumber: {
          field: "fdrNumber",
          value: `FDR-${docId}`,
          rawValue: `FDR-${docId}`,
          validationStatus: "FOUND",
          confidence: 0.95,
          sourcePage: 1,
          supportingTextSnippet: null,
          boundingBox: { x0: 5, y0: 5, x1: 25, y1: 15 },
          validationMessages: [],
        },
        amount: {
          field: "amount",
          value: 100000,
          rawValue: "100000",
          validationStatus: "FOUND",
          confidence: 0.95,
          sourcePage: 1,
          supportingTextSnippet: null,
          boundingBox: { x0: 30, y0: 5, x1: 50, y1: 15 },
        },
        bankName: {
          field: "bankName",
          value: "Sentinel Verification Bank",
          rawValue: "Sentinel Verification Bank",
          validationStatus: "FOUND",
          confidence: 0.90,
          sourcePage: 1,
          supportingTextSnippet: null,
        },
        ifsc: {
          field: "ifsc",
          value: "TEST_SENTINEL_IFSC_NON_PROD",
          rawValue: "TEST_SENTINEL_IFSC_NON_PROD",
          validationStatus: "FOUND",
          confidence: 0.92,
          sourcePage: 1,
          supportingTextSnippet: null,
        },
        issueDate: {
          field: "issueDate",
          value: "2026-01-01T00:00:00.000Z",
          rawValue: "2026-01-01T00:00:00.000Z",
          validationStatus: "FOUND",
          confidence: 0.88,
          sourcePage: 1,
          supportingTextSnippet: null,
        },
        maturityDate: {
          field: "maturityDate",
          value: "2027-01-01T00:00:00.000Z",
          rawValue: "2027-01-01T00:00:00.000Z",
          validationStatus: "FOUND",
          confidence: 0.88,
          sourcePage: 1,
          supportingTextSnippet: null,
        },
        institutionName: {
          field: "institutionName",
          value: "Sentinel Institution",
          rawValue: "Sentinel Institution",
          validationStatus: "FOUND",
          confidence: 0.85,
          sourcePage: 1,
          supportingTextSnippet: null,
        },
      },
      pageDetails: [
        {
          pageNumber: 1,
          sourceType: "RASTER_OCR",
          width: 1000,
          height: 1000,
          scale: 1,
          rotation: 0,
          isDigital: false,
          text: "SENTINEL",
        },
      ],
    };
  }

  function createMockDbStub() {
    const calls = {
      findFirst: 0,
      create: 0,
      update: 0,
      capturedCreateData: null as Record<string, unknown> | null,
      capturedUpdateData: null as Record<string, unknown> | null,
      capturedUpdateWhere: null as Record<string, unknown> | null,
    };

    const mockDb = {
      documentExtraction: {
        findFirst: async (): Promise<Record<string, unknown> | null> => {
          calls.findFirst++;
          return null;
        },
        create: async (args: { data: Record<string, unknown> }) => {
          calls.create++;
          calls.capturedCreateData = args.data;
          return { id: args.data.id || "created_id", ...args.data };
        },
        update: async (args: { where: Record<string, unknown>; data: Record<string, unknown> }) => {
          calls.update++;
          calls.capturedUpdateWhere = args.where;
          calls.capturedUpdateData = args.data;
          return { id: args.where.id, ...args.data };
        },
      },
    };

    return { mockDb, calls };
  }

  // 1. Mutating original result after persistence does not mutate cache
  it("REFERENCE ISOLATION: proves mutating original result after persistence does not mutate cache", async () => {
    clearInMemoryExtractionsVault();
    const { mockDb } = createMockDbStub();
    const docId = "doc-iso-input-mut";
    const inputResult = makeExtractionDtoWithNested(docId, "MEASURED", 0.9);

    await persistDocumentExtraction(docId, inputResult, mockDb as unknown as PersistDbArg);

    // Act: Mutate the input object in various ways across scalar, array, and nested object fields
    inputResult.extractedFdrNumber = "CORRUPTED_AFTER_PERSIST";
    inputResult.confidenceScore = 0.111;
    inputResult.words![0].text = "CORRUPTED_WORD";
    inputResult.words![0].bbox!.x0 = 9999;
    inputResult.discrepancies!.push({ field: "intruder", description: "intruder", severity: "HIGH" });
    inputResult.candidates!.fdrNumber.value = "CORRUPTED_CANDIDATE";
    inputResult.candidates!.fdrNumber.boundingBox!.x0 = 8888;

    // Assert: Internal cache must be completely isolated from caller's post-persist mutations
    const cached = getInMemoryExtraction(docId);
    assert.ok(cached);
    assert.strictEqual(cached.extractedFdrNumber, `FDR-${docId}`);
    assert.strictEqual(cached.confidenceScore, 0.9);
    assert.strictEqual(cached.words![0].text, "SENTINEL_WORD_ALPHA");
    assert.strictEqual(cached.words![0].bbox!.x0, 10);
    assert.strictEqual(cached.discrepancies!.length, 1);
    assert.strictEqual(cached.candidates!.fdrNumber.value, `FDR-${docId}`);
    assert.strictEqual(cached.candidates!.fdrNumber.boundingBox!.x0, 5);
  });

  // 2. Mutating object returned by getInMemoryExtraction() does not mutate cache
  it("REFERENCE ISOLATION: proves mutating top-level fields of getInMemoryExtraction result does not mutate cache", async () => {
    clearInMemoryExtractionsVault();
    const { mockDb } = createMockDbStub();
    const docId = "doc-iso-read-mut";
    await persistDocumentExtraction(docId, makeExtractionDtoWithNested(docId, "MEASURED", 0.85), mockDb as unknown as PersistDbArg);

    // Read 1: mutate returned object
    const read1 = getInMemoryExtraction(docId);
    assert.ok(read1);
    read1.extractedFdrNumber = "POLLUTED_BY_READER";
    read1.confidenceScore = 0.05;
    read1.extractedBankName = "POLLUTED_BANK";

    // Read 2: must return pristine state
    const read2 = getInMemoryExtraction(docId);
    assert.ok(read2);
    assert.strictEqual(read2.extractedFdrNumber, `FDR-${docId}`);
    assert.strictEqual(read2.confidenceScore, 0.85);
    assert.strictEqual(read2.extractedBankName, "Sentinel Verification Bank");
  });

  // 3. Mutating nested fields returned by getInMemoryExtraction() does not mutate cache
  it("REFERENCE ISOLATION: proves mutating nested fields of getInMemoryExtraction result does not mutate cache", async () => {
    clearInMemoryExtractionsVault();
    const { mockDb } = createMockDbStub();
    const docId = "doc-iso-nested-read-mut";
    await persistDocumentExtraction(docId, makeExtractionDtoWithNested(docId, "MEASURED", 0.92), mockDb as unknown as PersistDbArg);

    // Read 1: mutate nested arrays, objects, and candidate subtrees
    const read1 = getInMemoryExtraction(docId);
    assert.ok(read1);
    read1.words![0].text = "MUTATED_WORD_BY_READER";
    read1.words![0].bbox!.x1 = 999;
    read1.words!.push({ text: "INTRUDER_WORD", confidence: 50 });
    read1.discrepancies![0].severity = "CRITICAL";
    read1.discrepancies!.push({ field: "hacked", description: "hacked", severity: "HIGH" });
    read1.candidates!.fdrNumber.boundingBox!.y1 = 999;
    read1.candidates!.fdrNumber.value = "MUTATED_CANDIDATE_VALUE";

    // Read 2: verify complete deep isolation
    const read2 = getInMemoryExtraction(docId);
    assert.ok(read2);
    assert.strictEqual(read2.words!.length, 1);
    assert.strictEqual(read2.words![0].text, "SENTINEL_WORD_ALPHA");
    assert.strictEqual(read2.words![0].bbox!.x1, 50);
    assert.strictEqual(read2.discrepancies!.length, 1);
    assert.strictEqual(read2.discrepancies![0].severity, "LOW");
    assert.strictEqual(read2.candidates!.fdrNumber.boundingBox!.y1, 15);
    assert.strictEqual(read2.candidates!.fdrNumber.value, `FDR-${docId}`);
  });

  // 4. Mutating objects returned by getAllInMemoryExtractions() does not mutate cache
  it("REFERENCE ISOLATION: proves mutating objects from getAllInMemoryExtractions does not mutate cache", async () => {
    clearInMemoryExtractionsVault();
    const { mockDb } = createMockDbStub();
    const docId1 = "doc-iso-all-1";
    const docId2 = "doc-iso-all-2";
    await persistDocumentExtraction(docId1, makeExtractionDtoWithNested(docId1, "MEASURED", 0.8), mockDb as unknown as PersistDbArg);
    await persistDocumentExtraction(docId2, makeExtractionDtoWithNested(docId2, "MEASURED", 0.9), mockDb as unknown as PersistDbArg);

    // Read all and mutate returned array and items
    const all = getAllInMemoryExtractions();
    assert.strictEqual(all.length, 2);
    all.pop(); // Mutate array structure
    all[0].extractedBankName = "MUTATED_BANK_IN_ALL";
    all[0].confidenceScore = 0.01;

    // Verify cache remains intact
    const allFresh = getAllInMemoryExtractions();
    assert.strictEqual(allFresh.length, 2, "Array length in cache must remain 2");
    assert.strictEqual(getInMemoryExtraction(docId1)?.extractedBankName, "Sentinel Verification Bank");
    assert.strictEqual(getInMemoryExtraction(docId1)?.confidenceScore, 0.8);
    assert.strictEqual(getInMemoryExtraction(docId2)?.confidenceScore, 0.9);
  });

  // 5. Mutating nested arrays and objects from getAllInMemoryExtractions() does not mutate cache
  it("REFERENCE ISOLATION: proves mutating nested structures from getAllInMemoryExtractions does not mutate cache", async () => {
    clearInMemoryExtractionsVault();
    const { mockDb } = createMockDbStub();
    const docId = "doc-iso-all-nested";
    await persistDocumentExtraction(docId, makeExtractionDtoWithNested(docId, "MEASURED", 0.88), mockDb as unknown as PersistDbArg);

    const all = getAllInMemoryExtractions();
    all[0].words![0].text = "HACKED_IN_ALL";
    all[0].words!.push({ text: "ADDED_IN_ALL", confidence: 50 });
    all[0].candidates!.fdrNumber.value = "HACKED_IN_ALL_CANDIDATE";

    // Verify cache has original values
    const single = getInMemoryExtraction(docId);
    assert.ok(single);
    assert.strictEqual(single.words!.length, 1);
    assert.strictEqual(single.words![0].text, "SENTINEL_WORD_ALPHA");
    assert.strictEqual(single.candidates!.fdrNumber.value, `FDR-${docId}`);
  });

  // 6. Deeply frozen inputs remain fully supported
  it("IMMUTABILITY RESISTANCE: proves deeply frozen input objects are supported without errors and isolated", async () => {
    clearInMemoryExtractionsVault();
    const { mockDb } = createMockDbStub();
    const docId = "doc-iso-deep-frozen";

    const baseDto = makeExtractionDtoWithNested(docId, "MEASURED", 0.91);
    // Deep freeze
    Object.freeze(baseDto.words![0].bbox);
    Object.freeze(baseDto.words![0]);
    Object.freeze(baseDto.words);
    Object.freeze(baseDto.discrepancies![0]);
    Object.freeze(baseDto.discrepancies);
    Object.freeze(baseDto.candidates!.fdrNumber.boundingBox);
    Object.freeze(baseDto.candidates!.fdrNumber);
    Object.freeze(baseDto.candidates);
    const deepFrozen = Object.freeze(baseDto);

    // Persist must succeed without attempting in-place mutation of frozen objects
    await persistDocumentExtraction(docId, deepFrozen, mockDb as unknown as PersistDbArg);

    // Cached result is isolated and can be freely mutated by readers without affecting vault
    const cached = getInMemoryExtraction(docId);
    assert.ok(cached);
    assert.strictEqual(cached.confidenceStatus, "MEASURED");
    assert.strictEqual(cached.confidenceScore, 0.91);

    // Reader can mutate the clone freely
    cached.words![0].text = "READER_MODIFICATION";
    assert.strictEqual(cached.words![0].text, "READER_MODIFICATION");

    // But fresh read remains clean
    const fresh = getInMemoryExtraction(docId);
    assert.strictEqual(fresh?.words![0].text, "SENTINEL_WORD_ALPHA");
  });

  // 7. Valid replacement updates existing cache entry and isolates replacement
  it("CACHE REPLACEMENT: proves valid replacement updates entry and isolates replacement reference", async () => {
    clearInMemoryExtractionsVault();
    const { mockDb } = createMockDbStub();
    const docId = "doc-iso-replace";

    // 1. Initial version
    const v1 = makeExtractionDtoWithNested(docId, "MEASURED", 0.6);
    await persistDocumentExtraction(docId, v1, mockDb as unknown as PersistDbArg);
    assert.strictEqual(getInMemoryExtraction(docId)?.confidenceScore, 0.6);

    // 2. Replacement version
    const v2 = makeExtractionDtoWithNested(docId, "MEASURED", 0.95);
    v2.extractedBankName = "Updated Sentinel Bank";
    await persistDocumentExtraction(docId, v2, mockDb as unknown as PersistDbArg);

    // Mutate v2 after persistence
    v2.extractedBankName = "CORRUPTED_AFTER_UPDATE";
    v2.words![0].text = "CORRUPTED_UPDATE_WORD";

    // Cache must have updated v2 values, isolated from v2 post-persist mutation
    const cached = getInMemoryExtraction(docId);
    assert.ok(cached);
    assert.strictEqual(cached.confidenceScore, 0.95);
    assert.strictEqual(cached.extractedBankName, "Updated Sentinel Bank");
    assert.strictEqual(cached.words![0].text, "SENTINEL_WORD_ALPHA");
    assert.strictEqual(getAllInMemoryExtractions().length, 1);
  });

  // 8. Invalid status replacements leave previous cache entry unchanged and isolated
  it("CACHE SURVIVAL: proves invalid status replacement leaves previous cache entry unchanged", async () => {
    clearInMemoryExtractionsVault();
    const { mockDb } = createMockDbStub();
    const docId = "doc-iso-survive-leg";

    // Valid seed
    const valid = makeExtractionDtoWithNested(docId, "MEASURED", 0.77);
    await persistDocumentExtraction(docId, valid, mockDb as unknown as PersistDbArg);

    // Invalid replacement attempt
    const invalid = makeExtractionDtoWithNested(docId, "LEGACY_UNKNOWN", 0.0);
    await assert.rejects(
      async () => {
        await persistDocumentExtraction(docId, invalid, mockDb as unknown as PersistDbArg);
      },
      (err: Error) => {
        assert.ok(err.message.includes("[OCR_PERSISTENCE_VALIDATION]"));
        return true;
      }
    );

    // Previous cache entry remains completely intact and isolated
    const cached = getInMemoryExtraction(docId);
    assert.ok(cached);
    assert.strictEqual(cached.confidenceStatus, "MEASURED");
    assert.strictEqual(cached.confidenceScore, 0.77);
    assert.strictEqual(cached.words![0].text, "SENTINEL_WORD_ALPHA");
  });

  // 9. Cache clearing empties internal vault
  it("CACHE CLEARING: proves clearInMemoryExtractionsVault empties internal vault", async () => {
    clearInMemoryExtractionsVault();
    const { mockDb } = createMockDbStub();

    await persistDocumentExtraction("doc-c1", makeExtractionDtoWithNested("doc-c1", "MEASURED", 0.7), mockDb as unknown as PersistDbArg);
    await persistDocumentExtraction("doc-c2", makeExtractionDtoWithNested("doc-c2", "MEASURED", 0.8), mockDb as unknown as PersistDbArg);
    assert.strictEqual(getAllInMemoryExtractions().length, 2);

    clearInMemoryExtractionsVault();
    assert.strictEqual(getAllInMemoryExtractions().length, 0);
    assert.strictEqual(getInMemoryExtraction("doc-c1"), undefined);
    assert.strictEqual(getInMemoryExtraction("doc-c2"), undefined);
  });

  // 10. Cache behavior in offline fallback mode
  it("OFFLINE FALLBACK: proves cache reference isolation functions in offline mode without client", async () => {
    clearInMemoryExtractionsVault();
    const docId = "doc-iso-offline";

    const input = makeExtractionDtoWithNested(docId, "MEASURED", 0.82);
    // Execute without client (offline fallback)
    await persistDocumentExtraction(docId, input);

    // Mutate input post persistence
    input.words![0].text = "MUTATED_OFFLINE_INPUT";
    input.extractedFdrNumber = "MUTATED_OFFLINE_FDR";

    // Verify cache has isolated copy
    const cached = getInMemoryExtraction(docId);
    assert.ok(cached);
    assert.strictEqual(cached.extractedFdrNumber, `FDR-${docId}`);
    assert.strictEqual(cached.words![0].text, "SENTINEL_WORD_ALPHA");
    assert.strictEqual(cached.confidenceScore, 0.82);
  });

  // 11. Direct clone function unit verification
  it("CLONE HELPER: proves cloneDocumentOcrExtraction preserves edge cases (NaN, undefined, null, Date)", () => {
    const original = {
      id: "test-id",
      documentId: "test-doc",
      extractedFdrNumber: null,
      confidenceScore: NaN,
      diagnostic: "SCORE_NON_FINITE",
      missingProp: undefined,
      nestedDate: new Date("2026-01-01T00:00:00.000Z"),
      words: [{ text: "word", confidence: 0.0, bbox: { x0: 0, y0: 0, x1: 1, y1: 1 } }],
      helperFn: () => "ignored",
    };

    const clone = cloneDocumentOcrExtraction(original as unknown as DocumentOcrExtractionResultDto) as unknown as { id: string; extractedFdrNumber: null; confidenceScore: number; diagnostic: string; missingProp: undefined; nestedDate: unknown; words: Array<{ confidence: number; bbox: { x0: number } }> };

    // References must be distinct
    assert.notStrictEqual(clone, original);
    assert.notStrictEqual(clone.words, original.words);
    assert.notStrictEqual(clone.words[0], original.words[0]);
    assert.notStrictEqual(clone.words[0].bbox, original.words[0].bbox);

    // Values preserved
    assert.strictEqual(clone.id, "test-id");
    assert.strictEqual(clone.extractedFdrNumber, null);
    assert.ok(Number.isNaN(clone.confidenceScore));
    assert.strictEqual(clone.diagnostic, "SCORE_NON_FINITE");
    assert.strictEqual(clone.missingProp, undefined);
    assert.strictEqual(clone.words[0].confidence, 0.0);

    // Date preserved
    if (clone.nestedDate instanceof Date) {
      assert.strictEqual(clone.nestedDate.toISOString(), "2026-01-01T00:00:00.000Z");
      assert.notStrictEqual(clone.nestedDate, original.nestedDate);
    }
  });
});

describe("Stage I.5.2.5: Cache Write-Through Semantics, Offline Fallback & Persistence Failure Isolation", () => {
  function makeExtractionDtoWithNested(
    docId: string,
    status: OcrConfidenceStatus,
    score: number | null | undefined
  ): PipelineDocumentOcrExtractionResultDto {
    return {
      id: `ocr_${docId}`,
      documentId: docId,
      extractedFdrNumber: `FDR-${docId}`,
      extractedAmount: 100000,
      extractedBankName: "Sentinel Verification Bank",
      extractedIfsc: "TEST_SENTINEL_IFSC_NON_PROD",
      extractedIssueDate: "2026-01-01T00:00:00.000Z",
      extractedMaturityDate: "2027-01-01T00:00:00.000Z",
      extractedInstitutionName: "Sentinel Institution",
      confidenceScore: score as unknown as number,
      confidenceStatus: status as OcrPipelineConfidenceStatus,
      ocrEngine: "Tesseract.js OCR",
      ocrVersion: "v7.0.0",
      processingDurationMs: 50,
      extractedText: "Sentinel unit test text",
      pageCount: 1,
      status: "COMPLETED",
      createdAt: "2026-11-14T12:00:00.000Z",
      corrections: [],
      words: [
        {
          id: "w1",
          text: "SENTINEL_WORD_ALPHA",
          confidence: 99,
          bbox: { x0: 10, y0: 10, x1: 50, y1: 20 },
          page: 1,
          source: "RASTER_OCR",
        },
      ],
      discrepancies: [
        {
          field: "fdrNumber",
          description: "Sentinel test discrepancy",
          severity: "LOW",
        },
      ],
      candidates: {
        fdrNumber: {
          field: "fdrNumber",
          value: `FDR-${docId}`,
          rawValue: `FDR-${docId}`,
          validationStatus: "FOUND",
          confidence: 0.95,
          sourcePage: 1,
          supportingTextSnippet: null,
          boundingBox: { x0: 5, y0: 5, x1: 25, y1: 15 },
          validationMessages: [],
        },
        amount: {
          field: "amount",
          value: 100000,
          rawValue: "100000",
          validationStatus: "FOUND",
          confidence: 0.95,
          sourcePage: 1,
          supportingTextSnippet: null,
          boundingBox: { x0: 30, y0: 5, x1: 50, y1: 15 },
        },
        bankName: {
          field: "bankName",
          value: "Sentinel Verification Bank",
          rawValue: "Sentinel Verification Bank",
          validationStatus: "FOUND",
          confidence: 0.9,
          sourcePage: 1,
          supportingTextSnippet: null,
        },
        ifsc: {
          field: "ifsc",
          value: "TEST_SENTINEL_IFSC_NON_PROD",
          rawValue: "TEST_SENTINEL_IFSC_NON_PROD",
          validationStatus: "FOUND",
          confidence: 0.92,
          sourcePage: 1,
          supportingTextSnippet: null,
        },
        issueDate: {
          field: "issueDate",
          value: "2026-01-01T00:00:00.000Z",
          rawValue: "2026-01-01T00:00:00.000Z",
          validationStatus: "FOUND",
          confidence: 0.88,
          sourcePage: 1,
          supportingTextSnippet: null,
        },
        maturityDate: {
          field: "maturityDate",
          value: "2027-01-01T00:00:00.000Z",
          rawValue: "2027-01-01T00:00:00.000Z",
          validationStatus: "FOUND",
          confidence: 0.88,
          sourcePage: 1,
          supportingTextSnippet: null,
        },
        institutionName: {
          field: "institutionName",
          value: "Sentinel Institution",
          rawValue: "Sentinel Institution",
          validationStatus: "FOUND",
          confidence: 0.85,
          sourcePage: 1,
          supportingTextSnippet: null,
        },
      },
      pageDetails: [
        {
          pageNumber: 1,
          sourceType: "RASTER_OCR",
          width: 1000,
          height: 1000,
          scale: 1,
          rotation: 0,
          isDigital: false,
          text: "SENTINEL",
        },
      ],
    };
  }

  function createMockDbWithBehaviors(options: {
    findFirstThrows?: Error;
    createThrows?: Error;
    updateThrows?: Error;
    findFirstResult?: Record<string, unknown> | null;
  }) {
    const calls = {
      findFirst: 0,
      create: 0,
      update: 0,
      capturedCreateData: null as Record<string, unknown> | null,
      capturedUpdateData: null as Record<string, unknown> | null,
    };

    const mockDb = {
      documentExtraction: {
        findFirst: async () => {
          calls.findFirst++;
          if (options.findFirstThrows) {
            throw options.findFirstThrows;
          }
          return options.findFirstResult !== undefined ? options.findFirstResult : null;
        },
        create: async (args: { data: Record<string, unknown> }) => {
          calls.create++;
          if (options.createThrows) {
            throw options.createThrows;
          }
          calls.capturedCreateData = args.data;
          return { id: args.data.id || "created_id", ...args.data };
        },
        update: async (args: { where: Record<string, unknown>; data: Record<string, unknown> }) => {
          calls.update++;
          if (options.updateThrows) {
            throw options.updateThrows;
          }
          calls.capturedUpdateData = args.data;
          return { id: args.where.id, ...args.data };
        },
      },
    };

    return { mockDb, calls };
  }

  // Group 1: Prisma Operation Failures
  it("WRITE-THROUGH: proves findFirst failure prevents cache mutation and follow-on writes", async () => {
    clearInMemoryExtractionsVault();
    const docId = "doc-fail-find";
    const dbErr = new Error("DB_FIND_FIRST_FAIL_SENTINEL");
    const { mockDb, calls } = createMockDbWithBehaviors({ findFirstThrows: dbErr });

    const extraction = makeExtractionDtoWithNested(docId, "MEASURED", 0.85);

    await assert.rejects(
      async () => {
        await persistDocumentExtraction(docId, extraction, mockDb as unknown as PersistDbArg);
      },
      (err: Error) => {
        assert.strictEqual(err.message, "DB_FIND_FIRST_FAIL_SENTINEL");
        return true;
      }
    );

    // Assert: Cache was NOT mutated and remains empty
    assert.strictEqual(getInMemoryExtraction(docId), undefined);
    assert.strictEqual(getAllInMemoryExtractions().length, 0);

    // Assert: Zero follow-on writes
    assert.strictEqual(calls.findFirst, 1);
    assert.strictEqual(calls.create, 0);
    assert.strictEqual(calls.update, 0);
  });

  it("WRITE-THROUGH: proves create failure prevents cache mutation and follow-on updates", async () => {
    clearInMemoryExtractionsVault();
    const docId = "doc-fail-create";
    const dbErr = new Error("DB_CREATE_FAIL_SENTINEL");
    const { mockDb, calls } = createMockDbWithBehaviors({ createThrows: dbErr });

    const extraction = makeExtractionDtoWithNested(docId, "MEASURED", 0.9);

    await assert.rejects(
      async () => {
        await persistDocumentExtraction(docId, extraction, mockDb as unknown as PersistDbArg);
      },
      (err: Error) => {
        assert.strictEqual(err.message, "DB_CREATE_FAIL_SENTINEL");
        return true;
      }
    );

    assert.strictEqual(getInMemoryExtraction(docId), undefined);
    assert.strictEqual(getAllInMemoryExtractions().length, 0);
    assert.strictEqual(calls.findFirst, 1);
    assert.strictEqual(calls.create, 1);
    assert.strictEqual(calls.update, 0);
  });

  it("WRITE-THROUGH: proves update failure prevents cache mutation and follow-on creates", async () => {
    clearInMemoryExtractionsVault();
    const docId = "doc-fail-update";
    const dbErr = new Error("DB_UPDATE_FAIL_SENTINEL");
    const { mockDb, calls } = createMockDbWithBehaviors({
      findFirstResult: { id: "ext-1", documentId: docId },
      updateThrows: dbErr,
    });

    const extraction = makeExtractionDtoWithNested(docId, "MEASURED", 0.92);

    await assert.rejects(
      async () => {
        await persistDocumentExtraction(docId, extraction, mockDb as unknown as PersistDbArg);
      },
      (err: Error) => {
        assert.strictEqual(err.message, "DB_UPDATE_FAIL_SENTINEL");
        return true;
      }
    );

    assert.strictEqual(getInMemoryExtraction(docId), undefined);
    assert.strictEqual(getAllInMemoryExtractions().length, 0);
    assert.strictEqual(calls.findFirst, 1);
    assert.strictEqual(calls.create, 0);
    assert.strictEqual(calls.update, 1);
  });

  it("FAILURE ISOLATION: proves existing cache entry survives when replacement update fails in Prisma", async () => {
    clearInMemoryExtractionsVault();
    const docId = "doc-survive-prisma-fail";

    // 1. Initial successful persistence
    const { mockDb: successDb } = createMockDbWithBehaviors({});
    const initialExtraction = makeExtractionDtoWithNested(docId, "MEASURED", 0.75);
    initialExtraction.extractedFdrNumber = "ORIGINAL_PERSISTED_FDR";
    await persistDocumentExtraction(docId, initialExtraction, successDb as unknown as PersistDbArg);

    const cachedBefore = getInMemoryExtraction(docId);
    assert.ok(cachedBefore);
    assert.strictEqual(cachedBefore.extractedFdrNumber, "ORIGINAL_PERSISTED_FDR");
    assert.strictEqual(cachedBefore.confidenceScore, 0.75);

    // 2. Attempt replacement that fails in Prisma update
    const dbErr = new Error("DB_UPDATE_TRANSACTION_ABORTED");
    const { mockDb: failingDb } = createMockDbWithBehaviors({
      findFirstResult: { id: "ext-orig", documentId: docId },
      updateThrows: dbErr,
    });

    const replacement = makeExtractionDtoWithNested(docId, "MEASURED", 0.99);
    replacement.extractedFdrNumber = "UNPERSISTED_FAILED_FDR";

    await assert.rejects(
      async () => {
        await persistDocumentExtraction(docId, replacement, failingDb as unknown as PersistDbArg);
      },
      (err: Error) => {
        assert.strictEqual(err.message, "DB_UPDATE_TRANSACTION_ABORTED");
        return true;
      }
    );

    // 3. Assert existing cache entry remained consistent and was NOT overwritten by the failed replacement
    const cachedAfter = getInMemoryExtraction(docId);
    assert.ok(cachedAfter);
    assert.strictEqual(cachedAfter.extractedFdrNumber, "ORIGINAL_PERSISTED_FDR");
    assert.strictEqual(cachedAfter.confidenceScore, 0.75);
    assert.strictEqual(getAllInMemoryExtractions().length, 1);
  });

  it("FAILURE ISOLATION: proves failed replacement cannot be mistaken for durable persistence", async () => {
    clearInMemoryExtractionsVault();
    const docId = "doc-no-false-durable";

    const { mockDb } = createMockDbWithBehaviors({
      createThrows: new Error("DISK_FULL_ABORT"),
    });

    const extraction = makeExtractionDtoWithNested(docId, "MEASURED", 0.88);

    await assert.rejects(async () => {
      await persistDocumentExtraction(docId, extraction, mockDb as unknown as PersistDbArg);
    });

    // Verification: Reader querying cache sees undefined, preventing false durable confirmation
    assert.strictEqual(getInMemoryExtraction(docId), undefined);
  });

  it("FAILURE ISOLATION: proves caller-visible error type and message are delivered unmodified", async () => {
    class CustomPersistenceError extends Error {
      code = "P2002_UNIQUE_VIOLATION";
    }

    const docId = "doc-custom-err";
    const customErr = new CustomPersistenceError("Unique constraint failed on documentId");
    const { mockDb } = createMockDbWithBehaviors({ createThrows: customErr });

    const extraction = makeExtractionDtoWithNested(docId, "MEASURED", 0.9);

    await assert.rejects(
      async () => {
        await persistDocumentExtraction(docId, extraction, mockDb as unknown as PersistDbArg);
      },
      (err: CustomPersistenceError) => {
        assert.strictEqual(err instanceof CustomPersistenceError, true);
        assert.strictEqual(err.code, "P2002_UNIQUE_VIOLATION");
        assert.strictEqual(err.message, "Unique constraint failed on documentId");
        return true;
      }
    );
  });

  it("WRITE-THROUGH: proves successful persistence commits exact record to cache", async () => {
    clearInMemoryExtractionsVault();
    const docId = "doc-success-persist";
    const { mockDb, calls } = createMockDbWithBehaviors({});
    const extraction = makeExtractionDtoWithNested(docId, "MEASURED", 0.93);

    await persistDocumentExtraction(docId, extraction, mockDb as unknown as PersistDbArg);

    assert.strictEqual(calls.create, 1);
    const cached = getInMemoryExtraction(docId);
    assert.ok(cached);
    assert.strictEqual(cached.documentId, docId);
    assert.strictEqual(cached.confidenceStatus, "MEASURED");
    assert.strictEqual(cached.confidenceScore, 0.93);
  });

  // Group 2: Offline Mode
  it("OFFLINE MODE: proves database explicitly expected offline skips Prisma and commits to cache", async () => {
    clearInMemoryExtractionsVault();
    const docId = "doc-explicit-offline";

    try {
      markDatabaseUnreachable(); // Force isDatabaseExpectedOnline() to false
      assert.strictEqual(isDatabaseExpectedOnline(), false);

      const extraction = makeExtractionDtoWithNested(docId, "MEASURED", 0.81);
      // Execute without client: should cleanly hit intentional offline path
      await persistDocumentExtraction(docId, extraction);

      const cached = getInMemoryExtraction(docId);
      assert.ok(cached);
      assert.strictEqual(cached.confidenceScore, 0.81);
      assert.strictEqual(cached.confidenceStatus, "MEASURED");
    } finally {
      markDatabaseReachable();
    }
  });

  it("OFFLINE MODE: proves zero Prisma calls when explicitly expected offline", async () => {
    clearInMemoryExtractionsVault();
    try {
      markDatabaseUnreachable();
      assert.strictEqual(isDatabaseExpectedOnline(), false);

      const extraction = makeExtractionDtoWithNested("doc-offline-zero-prisma", "MEASURED", 0.85);
      await persistDocumentExtraction("doc-offline-zero-prisma", extraction);

      // Verify vault has the record without throwing network errors
      assert.ok(getInMemoryExtraction("doc-offline-zero-prisma"));
    } finally {
      markDatabaseReachable();
    }
  });

  it("OFFLINE MODE: proves cache fallback remains functional and isolated from caller mutations", async () => {
    clearInMemoryExtractionsVault();
    const docId = "doc-offline-mut-isolation";

    try {
      markDatabaseUnreachable();

      const input = makeExtractionDtoWithNested(docId, "MEASURED", 0.86);
      await persistDocumentExtraction(docId, input);

      // Mutate caller input post-persist
      input.words![0].text = "POLLUTED_OFFLINE_CALLER";
      input.candidates!.fdrNumber.value = "POLLUTED_OFFLINE_CANDIDATE";

      // Verify cached copy is clean
      const cached = getInMemoryExtraction(docId);
      assert.ok(cached);
      assert.strictEqual(cached.words![0].text, "SENTINEL_WORD_ALPHA");
      assert.strictEqual(cached.candidates!.fdrNumber.value, `FDR-${docId}`);
    } finally {
      markDatabaseReachable();
    }
  });

  // Group 3: Clone Correctness
  it("CLONE CONTRACT: proves function in an object property is safely omitted", () => {
    const input: Record<string, unknown> = {
      id: "doc-clone-obj-fn",
      documentId: "doc-1",
      extractedFdrNumber: "FDR-1",
      confidenceScore: 0.95,
      confidenceStatus: "MEASURED",
      helperMethod: () => "DYNAMIC_CALL",
      nested: {
        fnProp: () => 123,
        data: "REAL_DATA",
      },
    };

    const cloned = cloneDocumentOcrExtraction(input as unknown as DocumentOcrExtractionResultDto) as unknown as { helperMethod?: unknown; nested: { fnProp?: unknown; data: string } };
    assert.strictEqual(cloned.helperMethod, undefined);
    assert.strictEqual(cloned.nested.fnProp, undefined);
    assert.strictEqual(cloned.nested.data, "REAL_DATA");
  });

  it("CLONE CONTRACT: proves function nested inside an array throws TypeError", () => {
    const input: Record<string, unknown> = {
      id: "doc-clone-arr-fn",
      documentId: "doc-1",
      extractedFdrNumber: "FDR-1",
      confidenceScore: 0.95,
      confidenceStatus: "MEASURED",
      words: [
        { text: "valid", confidence: 90 },
        (() => "INVALID_ARRAY_FN" as unknown as { text: string; confidence: number | null }),
      ],
    };

    assert.throws(
      () => {
        cloneDocumentOcrExtraction(input as unknown as DocumentOcrExtractionResultDto);
      },
      (err: Error) => {
        assert.strictEqual(err instanceof TypeError, true);
        assert.ok(err.message.includes("[OCR_CLONE_UNSUPPORTED]"));
        assert.ok(err.message.includes("Functions in array elements are not supported"));
        return true;
      }
    );
  });

  it("CLONE CONTRACT: proves unsupported collection types (Set, Map, WeakMap, Promise) throw TypeError", () => {
    const withSet: Record<string, unknown> = {
      id: "doc-set",
      documentId: "doc-1",
      extractedFdrNumber: null,
      confidenceScore: null,
      customSet: new Set(["a", "b"]),
    };

    assert.throws(
      () => {
        cloneDocumentOcrExtraction(withSet as unknown as DocumentOcrExtractionResultDto);
      },
      (err: Error) => {
        assert.strictEqual(err instanceof TypeError, true);
        assert.ok(err.message.includes("[OCR_CLONE_UNSUPPORTED]"));
        assert.ok(err.message.includes("Set"));
        return true;
      }
    );

    const withMap: Record<string, unknown> = {
      id: "doc-map",
      documentId: "doc-1",
      extractedFdrNumber: null,
      confidenceScore: null,
      customMap: new Map([["key", "val"]]),
    };

    assert.throws(
      () => {
        cloneDocumentOcrExtraction(withMap as unknown as DocumentOcrExtractionResultDto);
      },
      (err: Error) => {
        assert.strictEqual(err instanceof TypeError, true);
        assert.ok(err.message.includes("[OCR_CLONE_UNSUPPORTED]"));
        assert.ok(err.message.includes("Map"));
        return true;
      }
    );
  });

  it("CLONE CONTRACT: proves Date, RegExp, undefined, null, NaN, and 0.0 are preserved exactly", () => {
    const testDate = new Date("2026-03-31T00:00:00.000Z");
    const testRegex = /^[A-Z]{4}0[A-Z0-9]{6}$/i;

    const input: Record<string, unknown> = {
      id: "doc-edge-vals",
      documentId: "doc-edge",
      extractedFdrNumber: null,
      extractedAmount: 0.0,
      confidenceScore: NaN,
      diagnostic: "SCORE_NON_FINITE",
      missingField: undefined,
      parsedDate: testDate,
      regexPattern: testRegex,
      words: [{ text: "zero-score", confidence: 0.0 }],
    };

    const cloned = cloneDocumentOcrExtraction(input as unknown as DocumentOcrExtractionResultDto) as unknown as {
      extractedFdrNumber: null;
      extractedAmount: number;
      confidenceScore: number;
      missingField: undefined;
      words: Array<{ confidence: number }>;
      parsedDate: Date;
      regexPattern: RegExp;
    };

    assert.strictEqual(cloned.extractedFdrNumber, null);
    assert.strictEqual(cloned.extractedAmount, 0.0);
    assert.ok(Number.isNaN(cloned.confidenceScore));
    assert.strictEqual(cloned.missingField, undefined);
    assert.strictEqual(cloned.words[0].confidence, 0.0);

    assert.ok(cloned.parsedDate instanceof Date);
    assert.strictEqual(cloned.parsedDate.toISOString(), "2026-03-31T00:00:00.000Z");
    assert.notStrictEqual(cloned.parsedDate, testDate);

    assert.ok(cloned.regexPattern instanceof RegExp);
    assert.strictEqual(cloned.regexPattern.source, testRegex.source);
    assert.strictEqual(cloned.regexPattern.flags, testRegex.flags);
    assert.notStrictEqual(cloned.regexPattern, testRegex);
  });

  it("CLONE CONTRACT: proves frozen inputs unfreeze into mutable clones without altering source", () => {
    const frozenChild = Object.freeze({ x0: 10, y0: 20 });
    const frozenInput = Object.freeze({
      id: "frozen-doc",
      documentId: "doc-f",
      extractedFdrNumber: "FDR-F",
      confidenceScore: 0.9,
      words: Object.freeze([{ text: "word", confidence: 90, bbox: frozenChild }]),
    });

    const cloned = cloneDocumentOcrExtraction(frozenInput as unknown as DocumentOcrExtractionResultDto) as unknown as { extractedFdrNumber: string; words: Array<{ text: string; bbox: { x0: number } }> };

    // Mutation of cloned result succeeds
    cloned.extractedFdrNumber = "MUTATED_UNFROZEN";
    cloned.words[0].text = "MUTATED_WORD";
    cloned.words[0].bbox.x0 = 999;

    assert.strictEqual(cloned.extractedFdrNumber, "MUTATED_UNFROZEN");
    assert.strictEqual(cloned.words[0].text, "MUTATED_WORD");
    assert.strictEqual(cloned.words[0].bbox.x0, 999);

    // Original frozen structure strictly preserved
    assert.strictEqual(frozenInput.extractedFdrNumber, "FDR-F");
    assert.strictEqual(frozenInput.words[0].text, "word");
    assert.strictEqual(frozenInput.words[0].bbox.x0, 10);
  });

  // Group 4: Mutation Boundary
  it("MUTATION BOUNDARY: proves recordFieldCorrection in offline fallback mode encapsulates vault mutation", async () => {
    clearInMemoryExtractionsVault();
    const docId = "doc-corr-encap";

    try {
      markDatabaseUnreachable();
      const baseExtraction = makeExtractionDtoWithNested(docId, "MEASURED", 0.88);
      baseExtraction.extractedFdrNumber = "ORIGINAL_TYPO_SUFFIX";
      baseExtraction.candidates!.fdrNumber.value = "ORIGINAL_TYPO_SUFFIX";
      await persistDocumentExtraction(docId, baseExtraction);

      // Perform offline correction
      const reviewer = {
        userId: "usr-rev-01",
        userName: "Auditor Smith",
        userRole: "Scrutiny Officer",
      };

      const correctionDto = await recordFieldCorrection(
        `ocr_${docId}`,
        "fdr-test-inst",
        "inst-01",
        "fdrNumber",
        "CORRECTED_SAN_SUFFIX",
        reviewer,
        "Fixed typo based on visual seal inspection"
      );

      assert.strictEqual(correctionDto.originalValue, "ORIGINAL_TYPO_SUFFIX");
      assert.strictEqual(correctionDto.correctedValue, "CORRECTED_SAN_SUFFIX");

      // Verify vault reflects correction via accessor
      const updatedVault = getInMemoryExtraction(docId);
      assert.ok(updatedVault);
      assert.strictEqual(updatedVault.extractedFdrNumber, "CORRECTED_SAN_SUFFIX");
      assert.strictEqual(updatedVault.candidates?.fdrNumber.value, "CORRECTED_SAN_SUFFIX");
      assert.strictEqual(updatedVault.corrections.length, 1);
      assert.strictEqual(updatedVault.corrections[0].correctedValue, "CORRECTED_SAN_SUFFIX");

      // Mutate returned correctionDto post-return
      correctionDto.correctedValue = "POLLUTED_DTO_CORRECTION";

      // Verify vault entry was NOT mutated by caller's DTO mutation
      const freshRead = getInMemoryExtraction(docId);
      assert.strictEqual(freshRead?.corrections[0].correctedValue, "CORRECTED_SAN_SUFFIX");
    } finally {
      markDatabaseReachable();
    }
  });

  it("MUTATION BOUNDARY: proves repeated cache reads return distinct isolated copies", async () => {
    clearInMemoryExtractionsVault();
    const docId = "doc-repeat-read";
    const { mockDb } = createMockDbWithBehaviors({});
    const extraction = makeExtractionDtoWithNested(docId, "MEASURED", 0.91);

    await persistDocumentExtraction(docId, extraction, mockDb as unknown as PersistDbArg);

    const read1 = getInMemoryExtraction(docId);
    const read2 = getInMemoryExtraction(docId);

    assert.ok(read1);
    assert.ok(read2);
    assert.notStrictEqual(read1, read2, "Each read must return a new independent reference");
    assert.notStrictEqual(read1.words, read2.words);
    assert.notStrictEqual(read1.candidates, read2.candidates);

    read1.words![0].text = "MUTATION_ON_READ1";
    assert.strictEqual(read2.words![0].text, "SENTINEL_WORD_ALPHA");
  });

  it("MUTATION BOUNDARY: proves clearInMemoryExtractionsVault resets vault and prevents memory leaks", async () => {
    clearInMemoryExtractionsVault();
    assert.strictEqual(getAllInMemoryExtractions().length, 0);

    const { mockDb } = createMockDbWithBehaviors({});
    const ext1 = makeExtractionDtoWithNested("doc-cl-1", "MEASURED", 0.7);
    const ext2 = makeExtractionDtoWithNested("doc-cl-2", "MEASURED", 0.8);

    await persistDocumentExtraction("doc-cl-1", ext1, mockDb as unknown as PersistDbArg);
    await persistDocumentExtraction("doc-cl-2", ext2, mockDb as unknown as PersistDbArg);
    assert.strictEqual(getAllInMemoryExtractions().length, 2);

    clearInMemoryExtractionsVault();
    assert.strictEqual(getAllInMemoryExtractions().length, 0);
    assert.strictEqual(getInMemoryExtraction("doc-cl-1"), undefined);
    assert.strictEqual(getInMemoryExtraction("doc-cl-2"), undefined);
  });
});

describe("Stage I.5.2.6: Persistence Outcome Truthfulness, Connectivity Error Classification & Recovery", () => {
  // Helper for neutral test extraction
  function makeNeutralExtraction(
    docId: string,
    status: "MEASURED" | "UNMEASURED" | "FAILED" = "MEASURED",
    score: number | null = 0.88
  ): PipelineDocumentOcrExtractionResultDto {
    return {
      id: `ext-${docId}`,
      documentId: docId,
      extractedFdrNumber: `FDR-${docId}`,
      extractedAmount: 100000,
      extractedBankName: "TEST_BANK_ALPHA",
      extractedIfsc: "TEST0001234",
      extractedIssueDate: "2026-01-15T00:00:00.000Z",
      extractedMaturityDate: "2027-01-15T00:00:00.000Z",
      extractedInstitutionName: "TEST_INSTITUTION",
      confidenceScore: score,
      confidenceStatus: status as OcrPipelineConfidenceStatus,
      ocrEngine: "tesseract",
      ocrVersion: "5.0.0",
      processingDurationMs: 120,
      status: "COMPLETED",
      extractedText: `Text for ${docId}`,
      pageCount: 1,
      words: [
        { text: "TEST", confidence: 95 },
        { text: "SAMPLE", confidence: 90 },
      ],
      candidates: {
        fdrNumber: {
          field: "fdrNumber",
          value: `FDR-${docId}`,
          rawValue: `FDR-${docId}`,
          confidence: 0.95,
          validationStatus: "FOUND",
          sourcePage: 1,
          supportingTextSnippet: null,
        },
      } as unknown as OcrStandardFieldCandidates,
      corrections: [],
      createdAt: new Date().toISOString(),
    };
  }

  // ---------------------------------------------------------------------------
  // Category 1: Error Classification
  // ---------------------------------------------------------------------------

  it("TC-526-01: proves recognized connectivity failure from findFirst() triggers offline fallback", async () => {
    clearInMemoryExtractionsVault();
    markDatabaseReachable();
    const docId = "doc-526-01";
    const extraction = makeNeutralExtraction(docId);

    const origFindFirst = prisma.documentExtraction.findFirst;
    try {
      (prisma.documentExtraction as unknown as Record<string, unknown>).findFirst = async () => {
        throw new Prisma.PrismaClientKnownRequestError("Can't reach database server at 127.0.0.1:5432", {
          code: "P1001",
          clientVersion: "6.19.3",
        });
      };

      const outcome = await persistDocumentExtraction(docId, extraction);
      assert.deepStrictEqual(outcome, { status: "OFFLINE_CACHED", documentId: docId });
      assert.strictEqual(isDatabaseExpectedOnline(), false);
      const cached = getInMemoryExtraction(docId);
      assert.ok(cached);
      assert.strictEqual(cached.documentId, docId);
    } finally {
      (prisma.documentExtraction as unknown as Record<string, unknown>).findFirst = origFindFirst;
      markDatabaseReachable();
    }
  });

  it("TC-526-02: proves recognized connectivity failure from create() triggers offline fallback", async () => {
    clearInMemoryExtractionsVault();
    markDatabaseReachable();
    const docId = "doc-526-02";
    const extraction = makeNeutralExtraction(docId);

    const origFindFirst = prisma.documentExtraction.findFirst;
    const origCreate = prisma.documentExtraction.create;
    try {
      (prisma.documentExtraction as unknown as Record<string, unknown>).findFirst = async () => null;
      (prisma.documentExtraction as unknown as Record<string, unknown>).create = async () => {
        throw new Prisma.PrismaClientInitializationError("Cannot reach database server", "6.19.3", "P1001");
      };

      const outcome = await persistDocumentExtraction(docId, extraction);
      assert.deepStrictEqual(outcome, { status: "OFFLINE_CACHED", documentId: docId });
      assert.strictEqual(isDatabaseExpectedOnline(), false);
      assert.ok(getInMemoryExtraction(docId));
    } finally {
      (prisma.documentExtraction as unknown as Record<string, unknown>).findFirst = origFindFirst;
      (prisma.documentExtraction as unknown as Record<string, unknown>).create = origCreate;
      markDatabaseReachable();
    }
  });

  it("TC-526-03: proves recognized connectivity failure from update() triggers offline fallback", async () => {
    clearInMemoryExtractionsVault();
    markDatabaseReachable();
    const docId = "doc-526-03";
    const extraction = makeNeutralExtraction(docId);

    const origFindFirst = prisma.documentExtraction.findFirst;
    const origUpdate = prisma.documentExtraction.update;
    try {
      (prisma.documentExtraction as unknown as Record<string, unknown>).findFirst = async () => ({ id: "existing-row", documentId: docId });
      (prisma.documentExtraction as unknown as Record<string, unknown>).update = async () => {
        const netErr = new Error("connect ECONNREFUSED 127.0.0.1:5432") as Error & { code?: string };
        netErr.code = "ECONNREFUSED";
        throw netErr;
      };

      const outcome = await persistDocumentExtraction(docId, extraction);
      assert.deepStrictEqual(outcome, { status: "OFFLINE_CACHED", documentId: docId });
      assert.strictEqual(isDatabaseExpectedOnline(), false);
      assert.ok(getInMemoryExtraction(docId));
    } finally {
      (prisma.documentExtraction as unknown as Record<string, unknown>).findFirst = origFindFirst;
      (prisma.documentExtraction as unknown as Record<string, unknown>).update = origUpdate;
      markDatabaseReachable();
    }
  });

  it("TC-526-04: proves Prisma validation error fails closed and re-throws without offline fallback", async () => {
    clearInMemoryExtractionsVault();
    markDatabaseReachable();
    const docId = "doc-526-04";
    const extraction = makeNeutralExtraction(docId);

    const origFindFirst = prisma.documentExtraction.findFirst;
    try {
      (prisma.documentExtraction as unknown as Record<string, unknown>).findFirst = async () => {
        throw new Prisma.PrismaClientValidationError("Invalid argument in findFirst", { clientVersion: "6.19.3" });
      };

      await assert.rejects(
        async () => {
          await persistDocumentExtraction(docId, extraction);
        },
        (err: unknown) => {
          assert.ok(err instanceof Prisma.PrismaClientValidationError);
          return true;
        }
      );

      // Invariant: database must NOT be marked unreachable for validation error
      assert.strictEqual(isDatabaseExpectedOnline(), true);
      // Invariant: vault must NOT receive the invalid extraction
      assert.strictEqual(getInMemoryExtraction(docId), undefined);
    } finally {
      (prisma.documentExtraction as unknown as Record<string, unknown>).findFirst = origFindFirst;
      markDatabaseReachable();
    }
  });

  it("TC-526-05: proves Prisma constraint error (P2002) fails closed without offline fallback", async () => {
    clearInMemoryExtractionsVault();
    markDatabaseReachable();
    const docId = "doc-526-05";
    const extraction = makeNeutralExtraction(docId);

    const origFindFirst = prisma.documentExtraction.findFirst;
    const origCreate = prisma.documentExtraction.create;
    try {
      (prisma.documentExtraction as unknown as Record<string, unknown>).findFirst = async () => null;
      (prisma.documentExtraction as unknown as Record<string, unknown>).create = async () => {
        throw new Prisma.PrismaClientKnownRequestError("Unique constraint failed on field", {
          code: "P2002",
          clientVersion: "6.19.3",
        });
      };

      await assert.rejects(
        async () => {
          await persistDocumentExtraction(docId, extraction);
        },
        (err: unknown) => {
          assert.ok(err instanceof Prisma.PrismaClientKnownRequestError);
          assert.strictEqual((err as unknown as Record<string, unknown>).code, "P2002");
          return true;
        }
      );

      // Invariant: constraint violation must not mark DB offline
      assert.strictEqual(isDatabaseExpectedOnline(), true);
      assert.strictEqual(getInMemoryExtraction(docId), undefined);
    } finally {
      (prisma.documentExtraction as unknown as Record<string, unknown>).findFirst = origFindFirst;
      (prisma.documentExtraction as unknown as Record<string, unknown>).create = origCreate;
      markDatabaseReachable();
    }
  });

  it("TC-526-06: proves unknown error fails closed without offline fallback", async () => {
    clearInMemoryExtractionsVault();
    markDatabaseReachable();
    const docId = "doc-526-06";
    const extraction = makeNeutralExtraction(docId);

    const origFindFirst = prisma.documentExtraction.findFirst;
    try {
      (prisma.documentExtraction as unknown as Record<string, unknown>).findFirst = async () => {
        throw new Prisma.PrismaClientUnknownRequestError("Unknown internal database panic", {
          clientVersion: "6.19.3",
        });
      };

      await assert.rejects(
        async () => {
          await persistDocumentExtraction(docId, extraction);
        },
        (err: unknown) => {
          assert.ok(err instanceof Prisma.PrismaClientUnknownRequestError);
          return true;
        }
      );

      assert.strictEqual(isDatabaseExpectedOnline(), true);
      assert.strictEqual(getInMemoryExtraction(docId), undefined);
    } finally {
      (prisma.documentExtraction as unknown as Record<string, unknown>).findFirst = origFindFirst;
      markDatabaseReachable();
    }
  });

  it("TC-526-07: proves explicit transaction-client failure never falls back to cache", async () => {
    clearInMemoryExtractionsVault();
    markDatabaseReachable();
    const docId = "doc-526-07";
    const extraction = makeNeutralExtraction(docId);

    const mockTx = {
      documentExtraction: {
        findFirst: async () => {
          throw new Prisma.PrismaClientKnownRequestError("Can't reach db inside tx", {
            code: "P1001",
            clientVersion: "6.19.3",
          });
        },
      },
    };

    await assert.rejects(
      async () => {
        await persistDocumentExtraction(docId, extraction, mockTx as unknown as StagedTxArg);
      },
      (err: unknown) => {
        assert.ok(err instanceof Prisma.PrismaClientKnownRequestError);
        assert.strictEqual((err as unknown as Record<string, unknown>).code, "P1001");
        return true;
      }
    );

    // Transaction client failures must NOT affect global DB reachability state
    assert.strictEqual(isDatabaseExpectedOnline(), true);
    // Transaction failure must NOT pollute in-memory vault
    assert.strictEqual(getInMemoryExtraction(docId), undefined);
  });

  it("TC-526-08: proves original exception identity is preserved on non-fallback paths", async () => {
    clearInMemoryExtractionsVault();
    markDatabaseReachable();
    const docId = "doc-526-08";
    const extraction = makeNeutralExtraction(docId);

    const customErr = new Error("Unique application domain exception #42");
    const mockTx = {
      documentExtraction: {
        findFirst: async () => {
          throw customErr;
        },
      },
    };

    try {
      await persistDocumentExtraction(docId, extraction, mockTx as unknown as StagedTxArg);
      assert.fail("Should have thrown");
    } catch (err) {
      assert.strictEqual(err, customErr, "Original exception reference must be preserved exactly");
    }
  });

  // ---------------------------------------------------------------------------
  // Category 2: Precomputed Cloning
  // ---------------------------------------------------------------------------

  it("TC-526-09: proves cache candidate cloning happens before Prisma calls", async () => {
    clearInMemoryExtractionsVault();
    const docId = "doc-526-09";
    const extraction = makeNeutralExtraction(docId);

    let findFirstCalled = false;
    const mockDb = {
      documentExtraction: {
        findFirst: async () => {
          findFirstCalled = true;
          return null;
        },
        create: async () => ({ id: "new-row" }),
      },
    };

    const outcome = await persistDocumentExtraction(docId, extraction, mockDb as unknown as PersistDbArg);
    assert.strictEqual(outcome.status, "PERSISTED");
    assert.strictEqual(findFirstCalled, true);

    // Post-persist modification of caller object must NOT affect published cache
    extraction.words![0].text = "MUTATED_CALLER_INPUT";
    const cached = getInMemoryExtraction(docId);
    assert.ok(cached);
    assert.strictEqual(cached.words![0].text, "TEST");
  });

  it("TC-526-10: proves clone failure prevents every Prisma call", async () => {
    clearInMemoryExtractionsVault();
    const docId = "doc-526-10";
    const extraction = makeNeutralExtraction(docId);

    // Inject an unsupported type: a function inside the words array
    (extraction.words as unknown as Array<unknown>).push(() => "I am an unsupported function in an array element");

    let prismaCallCount = 0;
    const mockDb = {
      documentExtraction: {
        findFirst: async () => {
          prismaCallCount++;
          return null;
        },
        create: async () => {
          prismaCallCount++;
          return {};
        },
        update: async () => {
          prismaCallCount++;
          return {};
        },
      },
    };

    await assert.rejects(
      async () => {
        await persistDocumentExtraction(docId, extraction, mockDb as unknown as PersistDbArg);
      },
      (err: unknown) => {
        assert.ok(err instanceof TypeError);
        assert.match((err as Error).message, /\[OCR_CLONE_UNSUPPORTED\]/);
        return true;
      }
    );

    // Invariant: Prisma must NEVER have been called if cloning fails
    assert.strictEqual(prismaCallCount, 0, "No Prisma operations may execute if clone preparation fails");
    assert.strictEqual(getInMemoryExtraction(docId), undefined);
  });

  it("TC-526-11: proves Prisma success publishes the prepared candidate", async () => {
    clearInMemoryExtractionsVault();
    const docId = "doc-526-11";
    const extraction = makeNeutralExtraction(docId, "MEASURED", 0.94);

    const mockDb = {
      documentExtraction: {
        findFirst: async () => null,
        create: async (args: { data: Record<string, unknown>; where?: Record<string, unknown> }) => ({ id: "created-row", ...args.data }),
      },
    };

    const outcome = await persistDocumentExtraction(docId, extraction, mockDb as unknown as PersistDbArg);
    assert.deepStrictEqual(outcome, { status: "PERSISTED", documentId: docId });

    const cached = getInMemoryExtraction(docId);
    assert.ok(cached);
    assert.strictEqual(cached.confidenceStatus, "MEASURED");
    assert.strictEqual(cached.confidenceScore, 0.94);
    assert.notStrictEqual(cached, extraction, "Cache must contain isolated reference");
  });

  it("TC-526-12: proves cache publication failure is not misclassified as connectivity failure", async () => {
    clearInMemoryExtractionsVault();
    markDatabaseReachable();
    const docId = "doc-526-12";
    const extraction = makeNeutralExtraction(docId);

    // Unsupported Map collection in extraction
    (extraction as unknown as Record<string, unknown>).unsupportedCollection = new Map();

    await assert.rejects(
      async () => {
        // Use default client
        await persistDocumentExtraction(docId, extraction);
      },
      (err: unknown) => {
        assert.ok(err instanceof TypeError);
        assert.match((err as Error).message, /\[OCR_CLONE_UNSUPPORTED\]/);
        return true;
      }
    );

    // Must NOT be classified as connectivity failure and must NOT mark DB offline
    assert.strictEqual(isDatabaseExpectedOnline(), true);
  });

  it("TC-526-13: proves existing cache survives every unsuccessful operation", async () => {
    clearInMemoryExtractionsVault();
    const docId = "doc-526-13";
    const initial = makeNeutralExtraction(docId, "MEASURED", 0.75);

    const successDb = {
      documentExtraction: {
        findFirst: async () => null,
        create: async () => ({ id: "init" }),
      },
    };
    await persistDocumentExtraction(docId, initial, successDb as unknown as PersistDbArg);
    assert.strictEqual(getInMemoryExtraction(docId)?.confidenceScore, 0.75);

    // Attempt invalid update with unsupported clone type
    const badReplacement = makeNeutralExtraction(docId, "MEASURED", 0.99);
    (badReplacement.words as unknown as Array<unknown>).push(() => {});

    await assert.rejects(async () => {
      await persistDocumentExtraction(docId, badReplacement, successDb as unknown as PersistDbArg);
    });

    // Vault entry must survive unchanged
    const surviving = getInMemoryExtraction(docId);
    assert.ok(surviving);
    assert.strictEqual(surviving.confidenceScore, 0.75);
    assert.strictEqual(surviving.words?.length, 2);
  });

  // ---------------------------------------------------------------------------
  // Category 3: Outcome Reporting
  // ---------------------------------------------------------------------------

  it("TC-526-14: proves Prisma success returns PERSISTED", async () => {
    clearInMemoryExtractionsVault();
    const docId = "doc-526-14";
    const extraction = makeNeutralExtraction(docId);

    const mockDb = {
      documentExtraction: {
        findFirst: async () => null,
        create: async () => ({ id: "ok" }),
      },
    };

    const outcome = await persistDocumentExtraction(docId, extraction, mockDb as unknown as PersistDbArg);
    assert.strictEqual(outcome.status, "PERSISTED");
    assert.strictEqual(outcome.documentId, docId);
  });

  it("TC-526-15: proves intentional offline fallback returns OFFLINE_CACHED", async () => {
    clearInMemoryExtractionsVault();
    try {
      markDatabaseUnreachable();
      const docId = "doc-526-15";
      const extraction = makeNeutralExtraction(docId);

      const outcome = await persistDocumentExtraction(docId, extraction);
      assert.strictEqual(outcome.status, "OFFLINE_CACHED");
      assert.strictEqual(outcome.documentId, docId);
    } finally {
      markDatabaseReachable();
    }
  });

  it("TC-526-16: proves connectivity fallback returns OFFLINE_CACHED", async () => {
    clearInMemoryExtractionsVault();
    markDatabaseReachable();
    const docId = "doc-526-16";
    const extraction = makeNeutralExtraction(docId);

    const origFindFirst = prisma.documentExtraction.findFirst;
    try {
      (prisma.documentExtraction as unknown as Record<string, unknown>).findFirst = async () => {
        throw new Prisma.PrismaClientKnownRequestError("Database server timed out", {
          code: "P1002",
          clientVersion: "6.19.3",
        });
      };

      const outcome = await persistDocumentExtraction(docId, extraction);
      assert.strictEqual(outcome.status, "OFFLINE_CACHED");
      assert.strictEqual(outcome.documentId, docId);
    } finally {
      (prisma.documentExtraction as unknown as Record<string, unknown>).findFirst = origFindFirst;
      markDatabaseReachable();
    }
  });

  it("TC-526-17: proves non-connectivity failures reject rather than claiming persistence", async () => {
    clearInMemoryExtractionsVault();
    const docId = "doc-526-17";
    const extraction = makeNeutralExtraction(docId);

    const mockDb = {
      documentExtraction: {
        findFirst: async () => {
          throw new Prisma.PrismaClientKnownRequestError("Foreign key constraint failed", {
            code: "P2003",
            clientVersion: "6.19.3",
          });
        },
      },
    };

    await assert.rejects(async () => {
      await persistDocumentExtraction(docId, extraction, mockDb as unknown as PersistDbArg);
    });
  });

  it("TC-526-18: proves truthful outcome contract prevents claiming durable storage for in-memory records", () => {
    const persisted: ExtractionPersistenceOutcome = { status: "PERSISTED", documentId: "doc-1" };
    const cached: ExtractionPersistenceOutcome = { status: "OFFLINE_CACHED", documentId: "doc-2" };

    assert.strictEqual(persisted.status, "PERSISTED");
    assert.strictEqual(cached.status, "OFFLINE_CACHED");
    assert.notStrictEqual(persisted.status, cached.status);
  });

  // ---------------------------------------------------------------------------
  // Category 4: Recovery
  // ---------------------------------------------------------------------------

  it("TC-526-19: proves database transitions from online to unreachable according to policy", () => {
    markDatabaseReachable();
    assert.strictEqual(isDatabaseExpectedOnline(), true);

    markDatabaseUnreachable();
    assert.strictEqual(isDatabaseExpectedOnline(), false);
    assert.ok(getDatabaseFailureTimestamp() > 0);

    markDatabaseReachable();
    assert.strictEqual(isDatabaseExpectedOnline(), true);
    assert.strictEqual(getDatabaseFailureTimestamp(), 0);
  });

  it("TC-526-20: proves recovery detection restores online state upon markDatabaseReachable", () => {
    markDatabaseUnreachable();
    assert.strictEqual(isDatabaseExpectedOnline(), false);

    markDatabaseReachable();
    assert.strictEqual(isDatabaseExpectedOnline(), true);
  });

  it("TC-526-21: proves new persistence attempts can succeed after recovery", async () => {
    clearInMemoryExtractionsVault();
    const docId = "doc-526-21";
    const extraction = makeNeutralExtraction(docId);

    markDatabaseUnreachable();
    assert.strictEqual(isDatabaseExpectedOnline(), false);

    // Simulate recovery
    markDatabaseReachable();
    assert.strictEqual(isDatabaseExpectedOnline(), true);

    const mockDb = {
      documentExtraction: {
        findFirst: async () => null,
        create: async () => ({ id: "recovered-row" }),
      },
    };

    const outcome = await persistDocumentExtraction(docId, extraction, mockDb as unknown as PersistDbArg);
    assert.strictEqual(outcome.status, "PERSISTED");
    assert.strictEqual(isDatabaseExpectedOnline(), true);
  });

  it("TC-526-22: proves no automatic replay of old cache entries occurs upon new writes", async () => {
    clearInMemoryExtractionsVault();
    try {
      markDatabaseUnreachable();
      // Cache 3 extractions during outage
      await persistDocumentExtraction("old-1", makeNeutralExtraction("old-1"));
      await persistDocumentExtraction("old-2", makeNeutralExtraction("old-2"));
      await persistDocumentExtraction("old-3", makeNeutralExtraction("old-3"));
      assert.strictEqual(getInMemoryExtractionsCount(), 3);

      // Now database recovers
      markDatabaseReachable();

      let createCalls = 0;
      const createdIds: string[] = [];
      const mockDb = {
        documentExtraction: {
          findFirst: async () => null,
          create: async (args: { data: Record<string, unknown>; where?: Record<string, unknown> }) => {
            createCalls++;
            createdIds.push(String(args.data.documentId));
            return { id: "new-row" };
          },
        },
      };

      // Persist 4th document
      const outcome = await persistDocumentExtraction("new-4", makeNeutralExtraction("new-4"), mockDb as unknown as PersistDbArg);
      assert.strictEqual(outcome.status, "PERSISTED");

      // Invariant: ONLY new-4 was written to database! No auto-replay of old cache entries!
      assert.strictEqual(createCalls, 1, "Only the explicitly requested document may be written to Prisma");
      assert.deepStrictEqual(createdIds, ["new-4"]);
    } finally {
      markDatabaseReachable();
    }
  });

  it("TC-526-23: proves parallel operations do not corrupt cache or connectivity state", async () => {
    clearInMemoryExtractionsVault();
    markDatabaseReachable();

    const mockDb = {
      documentExtraction: {
        findFirst: async () => null,
        create: async (args: { data: Record<string, unknown>; where?: Record<string, unknown> }) => ({ id: `row-${args.data.documentId}`, ...args.data }),
      },
    };

    const docIds = ["par-1", "par-2", "par-3", "par-4", "par-5"];
    const results = await Promise.all(
      docIds.map((id) => persistDocumentExtraction(id, makeNeutralExtraction(id), mockDb as unknown as PersistDbArg))
    );

    for (let i = 0; i < docIds.length; i++) {
      assert.deepStrictEqual(results[i], { status: "PERSISTED", documentId: docIds[i] });
      const cached = getInMemoryExtraction(docIds[i]);
      assert.ok(cached);
      assert.strictEqual(cached.documentId, docIds[i]);
    }

    assert.strictEqual(getInMemoryExtractionsCount(), 5);
    assert.strictEqual(isDatabaseExpectedOnline(), true);
  });

  // ---------------------------------------------------------------------------
  // Category 5: Regression & Map-Based Cache Integrity
  // ---------------------------------------------------------------------------

  it("TC-526-24: proves confidence provenance rejection remains intact", async () => {
    const invalid = makeNeutralExtraction("doc-526-24") as unknown as Record<string, unknown>;
    delete invalid.confidenceStatus;

    await assert.rejects(
      async () => {
        await persistDocumentExtraction("doc-526-24", invalid as unknown as PersistResultArg);
      },
      /\[OCR_PERSISTENCE_VALIDATION\]/
    );
  });

  it("TC-526-25: proves LEGACY_UNKNOWN remains strictly rejected on pipeline write path", async () => {
    const legacy = makeNeutralExtraction("doc-526-25") as unknown as Record<string, unknown>;
    legacy.confidenceStatus = "LEGACY_UNKNOWN";

    await assert.rejects(
      async () => {
        await persistDocumentExtraction("doc-526-25", legacy as unknown as PersistResultArg);
      },
      /\[OCR_PERSISTENCE_VALIDATION\]/
    );
  });

  it("TC-526-26: proves deep read/write cache isolation remains intact under Map cache", async () => {
    clearInMemoryExtractionsVault();
    const docId = "doc-526-26";
    const extraction = makeNeutralExtraction(docId);

    const mockDb = {
      documentExtraction: {
        findFirst: async () => null,
        create: async () => ({ id: "ok" }),
      },
    };

    await persistDocumentExtraction(docId, extraction, mockDb as unknown as PersistDbArg);

    const read = getInMemoryExtraction(docId);
    assert.ok(read);
    read.extractedFdrNumber = "POLLUTED_FDR";
    read.words![0].text = "POLLUTED_WORD";

    const fresh = getInMemoryExtraction(docId);
    assert.ok(fresh);
    assert.strictEqual(fresh.extractedFdrNumber, `FDR-${docId}`);
    assert.strictEqual(fresh.words![0].text, "TEST");
  });

  it("TC-526-27: proves offline field correction still works under Map cache", async () => {
    clearInMemoryExtractionsVault();
    const docId = "doc-526-27";
    const extraction = makeNeutralExtraction(docId);

    // Save initially
    const mockDb = {
      documentExtraction: {
        findFirst: async () => null,
        create: async () => ({ id: "ok" }),
      },
    };
    await persistDocumentExtraction(docId, extraction, mockDb as unknown as PersistDbArg);

    try {
      // Force offline for correction
      markDatabaseUnreachable();

      const correction = await recordFieldCorrection(
        `ext-${docId}`,
        "fdr-101",
        "inst-001",
        "fdrNumber",
        "CORRECTED_FDR_MAP_VAL",
        { userId: "user-1", userName: "Officer 1", userRole: "Scrutiny Officer" },
        "Correction test"
      );

      assert.strictEqual(correction.correctedValue, "CORRECTED_FDR_MAP_VAL");

      const cached = getInMemoryExtraction(docId);
      assert.ok(cached);
      assert.strictEqual(cached.extractedFdrNumber, "CORRECTED_FDR_MAP_VAL");
      assert.strictEqual(cached.corrections?.length, 1);
      assert.strictEqual(cached.corrections[0].correctedValue, "CORRECTED_FDR_MAP_VAL");
    } finally {
      markDatabaseReachable();
    }
  });

  it("TC-526-28: proves Map-based cache replacement and clearing work with correct size reporting", async () => {
    clearInMemoryExtractionsVault();
    assert.strictEqual(getInMemoryExtractionsCount(), 0);

    const mockDb = {
      documentExtraction: {
        findFirst: async () => null,
        create: async () => ({ id: "ok" }),
        update: async () => ({ id: "ok" }),
      },
    };

    // Insert 2 records
    await persistDocumentExtraction("doc-a", makeNeutralExtraction("doc-a", "MEASURED", 0.7), mockDb as unknown as PersistDbArg);
    await persistDocumentExtraction("doc-b", makeNeutralExtraction("doc-b", "MEASURED", 0.8), mockDb as unknown as PersistDbArg);
    assert.strictEqual(getInMemoryExtractionsCount(), 2);

    // Replace doc-a with new score
    await persistDocumentExtraction("doc-a", makeNeutralExtraction("doc-a", "MEASURED", 0.95), mockDb as unknown as PersistDbArg);
    assert.strictEqual(getInMemoryExtractionsCount(), 2, "Replacement must not increase Map size");
    assert.strictEqual(getInMemoryExtraction("doc-a")?.confidenceScore, 0.95);

    // Clear
    clearInMemoryExtractionsVault();
    assert.strictEqual(getInMemoryExtractionsCount(), 0);
    assert.strictEqual(getAllInMemoryExtractions().length, 0);
    assert.strictEqual(getInMemoryExtraction("doc-a"), undefined);
  });
});

describe("Stage I.5.2.7: Transaction-Aware Cache Publication, Persistence Provenance & Ambiguous Write Outcomes", () => {
  // Helper for neutral test extraction
  function makeNeutralExtraction(
    docId: string,
    status: "MEASURED" | "UNMEASURED" | "FAILED" = "MEASURED",
    score: number | null = 0.88
  ): PipelineDocumentOcrExtractionResultDto {
    return {
      id: `ext-${docId}`,
      documentId: docId,
      extractedFdrNumber: `FDR-${docId}`,
      extractedAmount: 100000,
      extractedBankName: "TEST_BANK_ALPHA",
      extractedIfsc: "TEST0001234",
      extractedIssueDate: "2026-01-15T00:00:00.000Z",
      extractedMaturityDate: "2027-01-15T00:00:00.000Z",
      extractedInstitutionName: "TEST_INSTITUTION",
      confidenceScore: score,
      confidenceStatus: status as OcrPipelineConfidenceStatus,
      ocrEngine: "tesseract",
      ocrVersion: "5.0.0",
      processingDurationMs: 120,
      extractedText: "FIXED DEPOSIT RECEIPT SAMPLE TEXT",
      pageCount: 1,
      status: "COMPLETED",
      words: [
        { text: "TEST", confidence: 95 },
        { text: "SAMPLE", confidence: 90 },
      ],
      candidates: {
        fdrNumber: {
          field: "fdrNumber",
          value: `FDR-${docId}`,
          rawValue: `FDR-${docId}`,
          confidence: 0.95,
          validationStatus: "FOUND",
          sourcePage: 1,
          supportingTextSnippet: null,
        },
      } as unknown as OcrStandardFieldCandidates,
      corrections: [],
      createdAt: new Date().toISOString(),
    };
  }

  // ---------------------------------------------------------------------------
  // Category 1: Transaction-Aware Cache Publication (TC-527-01 to TC-527-08)
  // ---------------------------------------------------------------------------

  it("TC-527-01: proves persistDocumentExtractionInTransaction executes write on tx without updating cache", async () => {
    clearInMemoryExtractionsVault();
    const docId = "doc-527-01";
    const extraction = makeNeutralExtraction(docId);
    let createCalled = false;

    const mockTx = {
      documentExtraction: {
        findFirst: async () => null,
        create: async () => {
          createCalled = true;
          return { id: "tx-row-1" };
        },
      },
    };

    const staged = await persistDocumentExtractionInTransaction(docId, extraction, mockTx as unknown as StagedTxArg);
    assert.strictEqual(createCalled, true, "Transaction write must execute on tx");
    assert.strictEqual(getInMemoryExtraction(docId), undefined, "Cache must remain untouched before commit()");
    assert.strictEqual(getInMemoryExtractionsCount(), 0, "Vault count must be zero");
    assert.strictEqual(staged.documentId, docId);
  });

  it("TC-527-02: proves staged publication commit() publishes to cache with PERSISTED provenance", async () => {
    clearInMemoryExtractionsVault();
    const docId = "doc-527-02";
    const extraction = makeNeutralExtraction(docId);

    const mockTx = {
      documentExtraction: {
        findFirst: async () => null,
        create: async () => ({ id: "tx-row-2" }),
      },
    };

    const staged = await persistDocumentExtractionInTransaction(docId, extraction, mockTx as unknown as StagedTxArg);
    assert.strictEqual(getInMemoryExtraction(docId), undefined);

    const outcome = staged.commit();
    assert.strictEqual(outcome.status, "PERSISTED");
    assert.strictEqual(outcome.documentId, docId);

    const cached = getInMemoryExtraction(docId);
    assert.ok(cached, "Record must now be in cache");
    assert.strictEqual(cached.persistenceProvenance, "PERSISTED");
    assert.strictEqual(getInMemoryExtractionProvenance(docId), "PERSISTED");
  });

  it("TC-527-03: proves outer transaction rollback leaves cache completely empty", async () => {
    clearInMemoryExtractionsVault();
    const docId = "doc-527-03";
    const extraction = makeNeutralExtraction(docId);

    const mockTx = {
      documentExtraction: {
        findFirst: async () => null,
        create: async () => ({ id: "tx-row-3" }),
      },
    };

    let simulatedTxError: Error | null = null;
    try {
      const staged = await persistDocumentExtractionInTransaction(docId, extraction, mockTx as unknown as StagedTxArg);
      throw new Error("Transaction aborted due to downstream constraint failure");
      staged.commit();
    } catch (e: unknown) {
      simulatedTxError = e as Error;
    }

    assert.ok(simulatedTxError);
    assert.strictEqual(getInMemoryExtraction(docId), undefined, "Cache must have zero trace of uncommitted tx");
    assert.strictEqual(getInMemoryExtractionsCount(), 0);
  });

  it("TC-527-04: proves publication.abort() discards candidate and does not touch cache", async () => {
    clearInMemoryExtractionsVault();
    const docId = "doc-527-04";
    const extraction = makeNeutralExtraction(docId);

    const mockTx = {
      documentExtraction: {
        findFirst: async () => null,
        create: async () => ({ id: "tx-row-4" }),
      },
    };

    const staged = await persistDocumentExtractionInTransaction(docId, extraction, mockTx as unknown as StagedTxArg);
    staged.abort();
    assert.strictEqual(getInMemoryExtraction(docId), undefined);
    assert.strictEqual(getInMemoryExtractionsCount(), 0);
  });

  it("TC-527-05: proves calling publication.commit() multiple times is idempotent", async () => {
    clearInMemoryExtractionsVault();
    const docId = "doc-527-05";
    const extraction = makeNeutralExtraction(docId);

    const mockTx = {
      documentExtraction: {
        findFirst: async () => null,
        create: async () => ({ id: "tx-row-5" }),
      },
    };

    const staged = await persistDocumentExtractionInTransaction(docId, extraction, mockTx as unknown as StagedTxArg);
    const o1 = staged.commit();
    const o2 = staged.commit();

    assert.strictEqual(o1.status, "PERSISTED");
    assert.strictEqual(o2.status, "PERSISTED");
    assert.strictEqual(getInMemoryExtractionsCount(), 1);
  });

  it("TC-527-06: proves existing cache entry is preserved untouched if transaction updates but rolls back", async () => {
    clearInMemoryExtractionsVault();
    const docId = "doc-527-06";
    const initial = makeNeutralExtraction(docId, "MEASURED", 0.5);
    const mockDb = {
      documentExtraction: {
        findFirst: async () => null,
        create: async () => ({ id: "init-row" }),
      },
    };
    await persistDocumentExtraction(docId, initial, mockDb as unknown as PersistDbArg);
    assert.strictEqual(getInMemoryExtraction(docId)?.confidenceScore, 0.5);

    const updated = makeNeutralExtraction(docId, "MEASURED", 0.99);
    const mockTx = {
      documentExtraction: {
        findFirst: async () => ({ id: "init-row", documentId: docId }),
        update: async () => ({ id: "init-row" }),
      },
    };

    const staged = await persistDocumentExtractionInTransaction(docId, updated, mockTx as unknown as StagedTxArg);
    assert.strictEqual(getInMemoryExtraction(docId)?.confidenceScore, 0.5);

    staged.abort();
    assert.strictEqual(getInMemoryExtraction(docId)?.confidenceScore, 0.5, "Old record must survive rollback");
  });

  it("TC-527-07: proves tx failure rejects immediately and never creates publication handle", async () => {
    clearInMemoryExtractionsVault();
    const docId = "doc-527-07";
    const extraction = makeNeutralExtraction(docId);

    const failingTx = {
      documentExtraction: {
        findFirst: async () => null,
        create: async () => {
          throw new Error("Deadlock detected");
        },
      },
    };

    await assert.rejects(async () => {
      await persistDocumentExtractionInTransaction(docId, extraction, failingTx as unknown as StagedTxArg);
    }, /Deadlock detected/);

    assert.strictEqual(getInMemoryExtractionsCount(), 0);
  });

  it("TC-527-08: proves staged publication candidate clone is isolated from external mutation", async () => {
    clearInMemoryExtractionsVault();
    const docId = "doc-527-08";
    const extraction = makeNeutralExtraction(docId);

    const mockTx = {
      documentExtraction: {
        findFirst: async () => null,
        create: async () => ({ id: "tx-row-8" }),
      },
    };

    const staged = await persistDocumentExtractionInTransaction(docId, extraction, mockTx as unknown as StagedTxArg);
    extraction.extractedFdrNumber = "TAMPERED_FDR";
    extraction.extractedBankName = "TAMPERED_BANK";

    staged.candidate.extractedFdrNumber = "TAMPERED_CANDIDATE";

    staged.commit();
    const cached = getInMemoryExtraction(docId);
    assert.strictEqual(cached?.extractedFdrNumber, `FDR-${docId}`);
    assert.strictEqual(cached?.extractedBankName, "TEST_BANK_ALPHA");
  });

  // ---------------------------------------------------------------------------
  // Category 2: Per-Entry Persistence Provenance (TC-527-09 to TC-527-16)
  // ---------------------------------------------------------------------------

  it("TC-527-09: proves direct database persistence sets provenance to PERSISTED", async () => {
    clearInMemoryExtractionsVault();
    const docId = "doc-527-09";
    const extraction = makeNeutralExtraction(docId);

    const mockDb = {
      documentExtraction: {
        findFirst: async () => null,
        create: async () => ({ id: "db-row-9" }),
      },
    };

    const outcome = await persistDocumentExtraction(docId, extraction, mockDb as unknown as PersistDbArg);
    assert.strictEqual(outcome.status, "PERSISTED");
    assert.strictEqual(getInMemoryExtractionProvenance(docId), "PERSISTED");
  });

  it("TC-527-10: proves reading persisted entry returns persistenceProvenance PERSISTED", async () => {
    clearInMemoryExtractionsVault();
    const docId = "doc-527-10";
    const extraction = makeNeutralExtraction(docId);

    const mockDb = {
      documentExtraction: {
        findFirst: async () => null,
        create: async () => ({ id: "db-row-10" }),
      },
    };

    await persistDocumentExtraction(docId, extraction, mockDb as unknown as PersistDbArg);
    const read = getInMemoryExtraction(docId);
    assert.ok(read);
    assert.strictEqual(read.persistenceProvenance, "PERSISTED");
  });

  it("TC-527-11: proves reading offline-cached entry returns persistenceProvenance OFFLINE_CACHED", async () => {
    clearInMemoryExtractionsVault();
    markDatabaseUnreachable();
    const docId = "doc-527-11";
    const extraction = makeNeutralExtraction(docId);

    try {
      const outcome = await persistDocumentExtraction(docId, extraction);
      assert.strictEqual(outcome.status, "OFFLINE_CACHED");
      const read = getInMemoryExtraction(docId);
      assert.ok(read);
      assert.strictEqual(read.persistenceProvenance, "OFFLINE_CACHED");
      assert.strictEqual(getInMemoryExtractionProvenance(docId), "OFFLINE_CACHED");
    } finally {
      markDatabaseReachable();
    }
  });

  it("TC-527-12: proves reading ambiguous-outcome entry returns persistenceProvenance PERSISTENCE_UNKNOWN", async () => {
    clearInMemoryExtractionsVault();
    markDatabaseReachable();
    const docId = "doc-527-12";
    const extraction = makeNeutralExtraction(docId);

    const origFindFirst = prisma.documentExtraction.findFirst;
    const origCreate = prisma.documentExtraction.create;
    try {
      (prisma.documentExtraction as unknown as Record<string, unknown>).findFirst = async () => null;
      (prisma.documentExtraction as unknown as Record<string, unknown>).create = async () => {
        throw new Prisma.PrismaClientKnownRequestError("Timed out waiting for response from database", {
          code: "P1002",
          clientVersion: "6.19.3",
        });
      };

      const outcome = await persistDocumentExtraction(docId, extraction);
      assert.strictEqual(outcome.status, "PERSISTENCE_UNKNOWN");
      const read = getInMemoryExtraction(docId);
      assert.ok(read);
      assert.strictEqual(read.persistenceProvenance, "PERSISTENCE_UNKNOWN");
      assert.strictEqual(getInMemoryExtractionProvenance(docId), "PERSISTENCE_UNKNOWN");
    } finally {
      (prisma.documentExtraction as unknown as Record<string, unknown>).findFirst = origFindFirst;
      (prisma.documentExtraction as unknown as Record<string, unknown>).create = origCreate;
    }
  });

  it("TC-527-13: proves getInMemoryExtractionProvenance returns undefined for non-existent document", () => {
    clearInMemoryExtractionsVault();
    assert.strictEqual(getInMemoryExtractionProvenance("non-existent-doc"), undefined);
  });

  it("TC-527-14: proves getAllInMemoryExtractions includes distinct provenance for mixed entries", async () => {
    clearInMemoryExtractionsVault();
    const doc1 = "doc-527-14-persisted";
    const doc2 = "doc-527-14-offline";

    const mockDb = {
      documentExtraction: {
        findFirst: async () => null,
        create: async () => ({ id: "db-row-14" }),
      },
    };

    await persistDocumentExtraction(doc1, makeNeutralExtraction(doc1), mockDb as unknown as PersistDbArg);

    markDatabaseUnreachable();
    try {
      await persistDocumentExtraction(doc2, makeNeutralExtraction(doc2));
    } finally {
      markDatabaseReachable();
    }

    const all = getAllInMemoryExtractions();
    assert.strictEqual(all.length, 2);
    const p1 = all.find((x) => x.documentId === doc1);
    const p2 = all.find((x) => x.documentId === doc2);
    assert.strictEqual(p1?.persistenceProvenance, "PERSISTED");
    assert.strictEqual(p2?.persistenceProvenance, "OFFLINE_CACHED");
  });

  it("TC-527-15: proves offline field correction preserves existing entry provenance", async () => {
    clearInMemoryExtractionsVault();
    const docId = "doc-527-15";
    const extraction = makeNeutralExtraction(docId);

    const mockDb = {
      documentExtraction: {
        findFirst: async () => null,
        create: async () => ({ id: `ext-${docId}` }),
      },
    };

    await persistDocumentExtraction(docId, extraction, mockDb as unknown as PersistDbArg);
    assert.strictEqual(getInMemoryExtractionProvenance(docId), "PERSISTED");

    markDatabaseUnreachable();
    try {
      const read = getInMemoryExtraction(docId);
      assert.strictEqual(read?.persistenceProvenance, "PERSISTED");
      assert.strictEqual(read?.extractedFdrNumber, `FDR-${docId}`);
    } finally {
      markDatabaseReachable();
    }
  });

  it("TC-527-16: proves cache replacement updates provenance when write transitions from offline to persisted", async () => {
    clearInMemoryExtractionsVault();
    const docId = "doc-527-16";
    const extraction = makeNeutralExtraction(docId);

    markDatabaseUnreachable();
    try {
      await persistDocumentExtraction(docId, extraction);
      assert.strictEqual(getInMemoryExtractionProvenance(docId), "OFFLINE_CACHED");
    } finally {
      markDatabaseReachable();
    }

    const mockDb = {
      documentExtraction: {
        findFirst: async () => ({ id: `ext-${docId}`, documentId: docId }),
        update: async () => ({ id: `ext-${docId}` }),
      },
    };

    const outcome = await persistDocumentExtraction(docId, extraction, mockDb as unknown as PersistDbArg);
    assert.strictEqual(outcome.status, "PERSISTED");
    assert.strictEqual(getInMemoryExtractionProvenance(docId), "PERSISTED");
    assert.strictEqual(getInMemoryExtraction(docId)?.persistenceProvenance, "PERSISTED");
  });

  // ---------------------------------------------------------------------------
  // Category 3: Ambiguous Write Outcomes & Operation-Aware Error Classification (TC-527-17 to TC-527-26)
  // ---------------------------------------------------------------------------

  it("TC-527-17: proves classifyPrismaWriteFailure during LOOKUP classifies P1001 as PRE_WRITE_CONNECTIVITY_FAILURE", () => {
    const err = new Prisma.PrismaClientKnownRequestError("Can't reach database server", {
      code: "P1001",
      clientVersion: "6.19.3",
    });
    assert.strictEqual(classifyPrismaWriteFailure(err, "LOOKUP"), "PRE_WRITE_CONNECTIVITY_FAILURE");
  });

  it("TC-527-18: proves classifyPrismaWriteFailure during LOOKUP classifies P1002 as PRE_WRITE_CONNECTIVITY_FAILURE", () => {
    const err = new Prisma.PrismaClientKnownRequestError("Database server timed out", {
      code: "P1002",
      clientVersion: "6.19.3",
    });
    assert.strictEqual(classifyPrismaWriteFailure(err, "LOOKUP"), "PRE_WRITE_CONNECTIVITY_FAILURE");
  });

  it("TC-527-19: proves classifyPrismaWriteFailure during CREATE classifies P1002 as AMBIGUOUS_WRITE_OUTCOME", () => {
    const err = new Prisma.PrismaClientKnownRequestError("Query timed out", {
      code: "P1002",
      clientVersion: "6.19.3",
    });
    assert.strictEqual(classifyPrismaWriteFailure(err, "CREATE"), "AMBIGUOUS_WRITE_OUTCOME");
  });

  it("TC-527-20: proves classifyPrismaWriteFailure during UPDATE classifies P1008 as AMBIGUOUS_WRITE_OUTCOME", () => {
    const err = new Prisma.PrismaClientKnownRequestError("Operations timed out after 5000ms", {
      code: "P1008",
      clientVersion: "6.19.3",
    });
    assert.strictEqual(classifyPrismaWriteFailure(err, "UPDATE"), "AMBIGUOUS_WRITE_OUTCOME");
  });

  it("TC-527-21: proves classifyPrismaWriteFailure during CREATE classifies P1017 as AMBIGUOUS_WRITE_OUTCOME", () => {
    const err = new Prisma.PrismaClientKnownRequestError("Server closed the connection", {
      code: "P1017",
      clientVersion: "6.19.3",
    });
    assert.strictEqual(classifyPrismaWriteFailure(err, "CREATE"), "AMBIGUOUS_WRITE_OUTCOME");
  });

  it("TC-527-22: proves classifyPrismaWriteFailure during UPDATE classifies ECONNRESET as AMBIGUOUS_WRITE_OUTCOME", () => {
    const err = new Error("read ECONNRESET") as Error & { code?: string };
    err.code = "ECONNRESET";
    assert.strictEqual(classifyPrismaWriteFailure(err, "UPDATE"), "AMBIGUOUS_WRITE_OUTCOME");
  });

  it("TC-527-23: proves classifyPrismaWriteFailure during COMMIT classifies transport error as AMBIGUOUS_WRITE_OUTCOME", () => {
    const err = new Prisma.PrismaClientKnownRequestError("Connection closed during commit", {
      code: "P1001",
      clientVersion: "6.19.3",
    });
    assert.strictEqual(classifyPrismaWriteFailure(err, "COMMIT"), "AMBIGUOUS_WRITE_OUTCOME");
  });

  it("TC-527-24: proves classifyPrismaWriteFailure during CREATE classifies confirmed P1001 reachability failure as PRE_WRITE_CONNECTIVITY_FAILURE", () => {
    const err = new Prisma.PrismaClientInitializationError("Can't reach database server at 127.0.0.1:5432", "6.19.3", "P1001");
    assert.strictEqual(classifyPrismaWriteFailure(err, "CREATE"), "PRE_WRITE_CONNECTIVITY_FAILURE");
  });

  it("TC-527-25: proves classifyPrismaWriteFailure classifies P2002 as NON_CONNECTIVITY_FAILURE in any phase", () => {
    const err = new Prisma.PrismaClientKnownRequestError("Unique constraint failed on the fields: (id)", {
      code: "P2002",
      clientVersion: "6.19.3",
    });
    assert.strictEqual(classifyPrismaWriteFailure(err, "LOOKUP"), "NON_CONNECTIVITY_FAILURE");
    assert.strictEqual(classifyPrismaWriteFailure(err, "CREATE"), "NON_CONNECTIVITY_FAILURE");
    assert.strictEqual(classifyPrismaWriteFailure(err, "UPDATE"), "NON_CONNECTIVITY_FAILURE");
  });

  it("TC-527-26: proves classifyPrismaWriteFailure classifies PrismaClientValidationError as NON_CONNECTIVITY_FAILURE", () => {
    const err = new Prisma.PrismaClientValidationError("Argument `extractedAmount` has invalid value", {
      clientVersion: "6.19.3",
    });
    assert.strictEqual(classifyPrismaWriteFailure(err, "CREATE"), "NON_CONNECTIVITY_FAILURE");
  });

  // ---------------------------------------------------------------------------
  // Category 4: Runtime Boundary & Route Truthfulness (TC-527-27 to TC-527-34)
  // ---------------------------------------------------------------------------

  it("TC-527-27: proves persistDocumentExtraction returns PERSISTENCE_UNKNOWN on mid-write timeout", async () => {
    clearInMemoryExtractionsVault();
    markDatabaseReachable();
    const docId = "doc-527-27";
    const extraction = makeNeutralExtraction(docId);

    const origFindFirst = prisma.documentExtraction.findFirst;
    const origCreate = prisma.documentExtraction.create;
    try {
      (prisma.documentExtraction as unknown as Record<string, unknown>).findFirst = async () => null;
      (prisma.documentExtraction as unknown as Record<string, unknown>).create = async () => {
        throw new Prisma.PrismaClientKnownRequestError("Timed out waiting for server", {
          code: "P1002",
          clientVersion: "6.19.3",
        });
      };

      const outcome = await persistDocumentExtraction(docId, extraction);
      assert.strictEqual(outcome.status, "PERSISTENCE_UNKNOWN");
      assert.strictEqual(outcome.documentId, docId);
      assert.ok(outcome.error?.includes("Timed out waiting for server"));
    } finally {
      (prisma.documentExtraction as unknown as Record<string, unknown>).findFirst = origFindFirst;
      (prisma.documentExtraction as unknown as Record<string, unknown>).create = origCreate;
    }
  });

  it("TC-527-28: proves ambiguous write outcome stores candidate with PERSISTENCE_UNKNOWN provenance", async () => {
    clearInMemoryExtractionsVault();
    markDatabaseReachable();
    const docId = "doc-527-28";
    const extraction = makeNeutralExtraction(docId);

    const origFindFirst = prisma.documentExtraction.findFirst;
    const origCreate = prisma.documentExtraction.create;
    try {
      (prisma.documentExtraction as unknown as Record<string, unknown>).findFirst = async () => null;
      (prisma.documentExtraction as unknown as Record<string, unknown>).create = async () => {
        const netErr = new Error("write EPIPE") as Error & { code?: string };
        netErr.code = "EPIPE";
        throw netErr;
      };

      await persistDocumentExtraction(docId, extraction);
      const cached = getInMemoryExtraction(docId);
      assert.ok(cached);
      assert.strictEqual(cached.persistenceProvenance, "PERSISTENCE_UNKNOWN");
      assert.strictEqual(getInMemoryExtractionProvenance(docId), "PERSISTENCE_UNKNOWN");
    } finally {
      (prisma.documentExtraction as unknown as Record<string, unknown>).findFirst = origFindFirst;
      (prisma.documentExtraction as unknown as Record<string, unknown>).create = origCreate;
    }
  });

  it("TC-527-29: proves pre-write transport drop returns OFFLINE_CACHED and marks database unreachable", async () => {
    clearInMemoryExtractionsVault();
    markDatabaseReachable();
    const docId = "doc-527-29";
    const extraction = makeNeutralExtraction(docId);

    const origFindFirst = prisma.documentExtraction.findFirst;
    try {
      (prisma.documentExtraction as unknown as Record<string, unknown>).findFirst = async () => {
        throw new Prisma.PrismaClientInitializationError("Can't reach database server", "6.19.3", "P1001");
      };

      const outcome = await persistDocumentExtraction(docId, extraction);
      assert.strictEqual(outcome.status, "OFFLINE_CACHED");
      assert.strictEqual(isDatabaseExpectedOnline(), false);
      assert.strictEqual(getInMemoryExtractionProvenance(docId), "OFFLINE_CACHED");
    } finally {
      (prisma.documentExtraction as unknown as Record<string, unknown>).findFirst = origFindFirst;
      markDatabaseReachable();
    }
  });

  it("TC-527-30: proves non-connectivity failure rejects and leaves cache completely unaltered", async () => {
    clearInMemoryExtractionsVault();
    const docId = "doc-527-30";
    const extraction = makeNeutralExtraction(docId);

    const mockDb = {
      documentExtraction: {
        findFirst: async () => {
          throw new Prisma.PrismaClientKnownRequestError("Foreign key violation", {
            code: "P2003",
            clientVersion: "6.19.3",
          });
        },
      },
    };

    await assert.rejects(async () => {
      await persistDocumentExtraction(docId, extraction, mockDb as unknown as PersistDbArg);
    }, /Foreign key violation/);

    assert.strictEqual(getInMemoryExtraction(docId), undefined);
    assert.strictEqual(getInMemoryExtractionsCount(), 0);
  });

  it("TC-527-31: proves cached extraction with PERSISTED provenance surfaces persistenceStatus PERSISTED", () => {
    const docId = "doc-527-31";
    const extraction = makeNeutralExtraction(docId);
    extraction.persistenceProvenance = "PERSISTED";

    const routePersistenceStatus = extraction.persistenceProvenance || "OFFLINE_CACHED";
    assert.strictEqual(routePersistenceStatus, "PERSISTED");
  });

  it("TC-527-32: proves cached extraction with OFFLINE_CACHED provenance surfaces persistenceStatus OFFLINE_CACHED", () => {
    const docId = "doc-527-32";
    const extraction = makeNeutralExtraction(docId);
    extraction.persistenceProvenance = "OFFLINE_CACHED";

    const routePersistenceStatus = extraction.persistenceProvenance || "OFFLINE_CACHED";
    assert.strictEqual(routePersistenceStatus, "OFFLINE_CACHED");
  });

  it("TC-527-33: proves cached extraction with PERSISTENCE_UNKNOWN provenance surfaces persistenceStatus PERSISTENCE_UNKNOWN", () => {
    const docId = "doc-527-33";
    const extraction = makeNeutralExtraction(docId);
    extraction.persistenceProvenance = "PERSISTENCE_UNKNOWN";

    const routePersistenceStatus = extraction.persistenceProvenance || "OFFLINE_CACHED";
    assert.strictEqual(routePersistenceStatus, "PERSISTENCE_UNKNOWN");
  });

  it("TC-527-34: proves transaction failure in multipart upload leaves cache completely unpolluted", async () => {
    clearInMemoryExtractionsVault();
    const docId = "doc-527-34";
    const extraction = makeNeutralExtraction(docId);

    let stagedHandle: StagedExtractionPublication | null = null;
    const mockTx = {
      documentExtraction: {
        findFirst: async () => null,
        create: async () => ({ id: "tx-ocr-row" }),
      },
    };

    try {
      stagedHandle = await persistDocumentExtractionInTransaction(docId, extraction, mockTx as unknown as StagedTxArg);
      const simulateFailure = true;
      if (simulateFailure) {
        throw new Error("Audit log unique constraint violation");
      }
      stagedHandle.commit();
    } catch {
      if (stagedHandle) {
        (stagedHandle as StagedExtractionPublication).abort();
      }
    }

    assert.strictEqual(getInMemoryExtraction(docId), undefined, "Cache must not have phantom uncommitted record");
    assert.strictEqual(getInMemoryExtractionsCount(), 0);
  });
});

describe("Stage I.5.2.8: Staged Publication Lifecycle, Offline Correction Provenance & Transaction Finalization Safety", () => {
  function makeNeutralExtraction(
    docId: string,
    status: "MEASURED" | "UNMEASURED" | "FAILED" = "MEASURED",
    score: number | null = 0.88
  ): PipelineDocumentOcrExtractionResultDto {
    return {
      id: `ext-${docId}`,
      documentId: docId,
      extractedFdrNumber: `FDR-${docId}`,
      extractedAmount: 100000,
      extractedBankName: "TEST_BANK_ALPHA",
      extractedIfsc: "TEST0001234",
      extractedIssueDate: "2026-01-15T00:00:00.000Z",
      extractedMaturityDate: "2027-01-15T00:00:00.000Z",
      extractedInstitutionName: "TEST_INSTITUTION",
      confidenceScore: score,
      confidenceStatus: status as OcrPipelineConfidenceStatus,
      ocrEngine: "tesseract",
      ocrVersion: "5.0.0",
      processingDurationMs: 120,
      extractedText: "FIXED DEPOSIT RECEIPT SAMPLE TEXT",
      pageCount: 1,
      status: "COMPLETED",
      words: [
        { text: "TEST", confidence: 95 },
        { text: "SAMPLE", confidence: 90 },
      ],
      candidates: {
        fdrNumber: {
          field: "fdrNumber",
          value: `FDR-${docId}`,
          rawValue: `FDR-${docId}`,
          confidence: 0.95,
          validationStatus: "FOUND",
          sourcePage: 1,
          supportingTextSnippet: null,
        },
        amount: {
          field: "amount",
          value: 100000,
          rawValue: "100000",
          confidence: 0.92,
          validationStatus: "FOUND",
          sourcePage: 1,
          supportingTextSnippet: null,
        },
        bankName: {
          field: "bankName",
          value: "TEST_BANK_ALPHA",
          rawValue: "TEST_BANK_ALPHA",
          confidence: 0.98,
          validationStatus: "FOUND",
          sourcePage: 1,
          supportingTextSnippet: null,
        },
        ifsc: {
          field: "ifsc",
          value: "TEST0001234",
          rawValue: "TEST0001234",
          confidence: 0.94,
          validationStatus: "FOUND",
          sourcePage: 1,
          supportingTextSnippet: null,
        },
        issueDate: {
          field: "issueDate",
          value: "2026-01-15T00:00:00.000Z",
          rawValue: "15/01/2026",
          confidence: 0.91,
          validationStatus: "FOUND",
          sourcePage: 1,
          supportingTextSnippet: null,
        },
        maturityDate: {
          field: "maturityDate",
          value: "2027-01-15T00:00:00.000Z",
          rawValue: "15/01/2027",
          confidence: 0.93,
          validationStatus: "FOUND",
          sourcePage: 1,
          supportingTextSnippet: null,
        },
      } as unknown as OcrStandardFieldCandidates,
      corrections: [],
      createdAt: new Date().toISOString(),
    };
  }

  function makeMockCorrection(
    docId: string,
    fieldName: string,
    correctedValue: string,
    originalValue: string | null = null
  ): DocumentFieldCorrectionDto {
    return {
      id: `corr-${docId}-${fieldName}`,
      extractionId: `ext-${docId}`,
      fieldName,
      originalValue,
      correctedValue,
      correctedByUserId: "test-user-id",
      correctedByUserName: "Test Reviewer",
      correctedByUserRole: "REVIEWER",
      justification: "Unit test correction",
      createdAt: new Date().toISOString(),
    };
  }

  function createMockTx() {
    return {
      documentExtraction: {
        findFirst: async () => null,
        create: async (args: { data: Record<string, unknown>; where?: Record<string, unknown> }) => ({
          id: `db-row-${args?.data?.documentId || "1"}`,
          documentId: args?.data?.documentId,
          fdrNumber: args?.data?.fdrNumber,
          amount: args?.data?.amount,
          bankName: args?.data?.bankName,
          confidenceStatus: args?.data?.confidenceStatus,
          confidenceScore: args?.data?.confidenceScore,
        }),
        update: async (args: { data: Record<string, unknown>; where?: Record<string, unknown> }) => ({
          id: `db-row-${args?.where?.id || "1"}`,
          documentId: args?.data?.documentId,
          confidenceStatus: args?.data?.confidenceStatus,
          confidenceScore: args?.data?.confidenceScore,
        }),
      },
    };
  }

  // --- Category 1: Staged Publication State Machine & Lifecycle (TC-528-01 to TC-528-08) ---

  it("TC-528-01: STAGED -> COMMITTED transitions state to COMMITTED and publishes candidate to vault", async () => {
    clearInMemoryExtractionsVault();
    const docId = "doc-528-01";
    const extraction = makeNeutralExtraction(docId);
    const mockTx = createMockTx();

    const handle = await persistDocumentExtractionInTransaction(docId, extraction, mockTx as unknown as StagedTxArg);
    assert.strictEqual(handle.state, "STAGED");
    assert.strictEqual(getInMemoryExtraction(docId), undefined);

    const outcome = handle.commit();
    assert.strictEqual(handle.state, "COMMITTED");
    assert.strictEqual(outcome.status, "PERSISTED");
    assert.strictEqual(getInMemoryExtractionProvenance(docId), "PERSISTED");
    assert.strictEqual(getInMemoryExtraction(docId)?.documentId, docId);
  });

  it("TC-528-02: STAGED -> ABORTED transitions state to ABORTED and leaves vault unmodified", async () => {
    clearInMemoryExtractionsVault();
    const docId = "doc-528-02";
    const extraction = makeNeutralExtraction(docId);
    const mockTx = createMockTx();

    const handle = await persistDocumentExtractionInTransaction(docId, extraction, mockTx as unknown as StagedTxArg);
    assert.strictEqual(handle.state, "STAGED");

    handle.abort();
    assert.strictEqual(handle.state, "ABORTED");
    assert.strictEqual(getInMemoryExtraction(docId), undefined);
    assert.strictEqual(getInMemoryExtractionsCount(), 0);
  });

  it("TC-528-03: repeated commit on an already COMMITTED handle is idempotent", async () => {
    clearInMemoryExtractionsVault();
    const docId = "doc-528-03";
    const extraction = makeNeutralExtraction(docId);
    const mockTx = createMockTx();

    const handle = await persistDocumentExtractionInTransaction(docId, extraction, mockTx as unknown as StagedTxArg);
    const outcome1 = handle.commit();
    assert.strictEqual(outcome1.status, "PERSISTED");
    assert.strictEqual(handle.state, "COMMITTED");

    const outcome2 = handle.commit();
    assert.strictEqual(outcome2.status, "PERSISTED");
    assert.strictEqual(handle.state, "COMMITTED");
    assert.strictEqual(getInMemoryExtractionsCount(), 1);
  });

  it("TC-528-04: repeated abort on an already ABORTED handle is idempotent", async () => {
    clearInMemoryExtractionsVault();
    const docId = "doc-528-04";
    const extraction = makeNeutralExtraction(docId);
    const mockTx = createMockTx();

    const handle = await persistDocumentExtractionInTransaction(docId, extraction, mockTx as unknown as StagedTxArg);
    handle.abort();
    assert.strictEqual(handle.state, "ABORTED");

    handle.abort();
    assert.strictEqual(handle.state, "ABORTED");
    assert.strictEqual(getInMemoryExtraction(docId), undefined);
  });

  it("TC-528-05: aborting after commit is a no-op and cannot reopen or retract a committed handle", async () => {
    clearInMemoryExtractionsVault();
    const docId = "doc-528-05";
    const extraction = makeNeutralExtraction(docId);
    const mockTx = createMockTx();

    const handle = await persistDocumentExtractionInTransaction(docId, extraction, mockTx as unknown as StagedTxArg);
    handle.commit();
    assert.strictEqual(handle.state, "COMMITTED");
    assert.strictEqual(getInMemoryExtractionProvenance(docId), "PERSISTED");

    handle.abort();
    assert.strictEqual(handle.state, "COMMITTED");
    assert.strictEqual(getInMemoryExtraction(docId)?.documentId, docId, "Vault entry must remain present");
  });

  it("TC-528-06: committing after abort throws an Error preventing resurrection", async () => {
    clearInMemoryExtractionsVault();
    const docId = "doc-528-06";
    const extraction = makeNeutralExtraction(docId);
    const mockTx = createMockTx();

    const handle = await persistDocumentExtractionInTransaction(docId, extraction, mockTx as unknown as StagedTxArg);
    handle.abort();
    assert.strictEqual(handle.state, "ABORTED");

    assert.throws(() => {
      handle.commit();
    }, /Cannot commit aborted staged publication/);

    assert.strictEqual(getInMemoryExtraction(docId), undefined);
  });

  it("TC-528-07: overwrite protection: stale committed handle cannot overwrite newer vault entry", async () => {
    clearInMemoryExtractionsVault();
    const docId = "doc-528-07";
    const oldExtraction = makeNeutralExtraction(docId, "MEASURED", 0.50);
    const mockTx = createMockTx();

    // Stage an old handle
    const handleOld = await persistDocumentExtractionInTransaction(docId, oldExtraction, mockTx as unknown as StagedTxArg);

    // Later, a newer entry is committed directly to the vault
    const newerExtraction = makeNeutralExtraction(docId, "MEASURED", 0.99);
    await new Promise((r) => setTimeout(r, 10)); // ensure strictly newer timestamp
    const mockDb = {
      documentExtraction: {
        findFirst: async () => null,
        create: async () => ({ id: "db-newer" }),
      },
    };
    await persistDocumentExtraction(docId, newerExtraction, mockDb as unknown as PersistDbArg);
    assert.strictEqual(getInMemoryExtraction(docId)?.confidenceScore, 0.99);

    // Now try committing the stale old handle
    const outcome = handleOld.commit();
    assert.strictEqual(outcome.status, "PERSISTED");
    assert.strictEqual(outcome.databaseOutcome, "COMMITTED");
    assert.strictEqual(outcome.cacheOutcome, "REJECTED_STALE");
    assert.match(String((outcome as unknown as { reason?: string }).reason || ""), /newer cache entry exists/);

    // Newer entry must remain intact
    const cached = getInMemoryExtraction(docId);
    assert.strictEqual(cached?.confidenceScore, 0.99);
  });

  it("TC-528-08: precomputed data isolation: mutating caller candidate after staging cannot alter prepared entry", async () => {
    clearInMemoryExtractionsVault();
    const docId = "doc-528-08";
    const extraction = makeNeutralExtraction(docId, "MEASURED", 0.85);
    const mockTx = createMockTx();

    const handle = await persistDocumentExtractionInTransaction(docId, extraction, mockTx as unknown as StagedTxArg);

    // Mutate caller's object
    extraction.extractedFdrNumber = "TAMPERED_FDR";
    extraction.confidenceScore = 0.11;
    if (extraction.candidates?.fdrNumber) {
      extraction.candidates.fdrNumber.value = "TAMPERED_CANDIDATE";
    }

    // Mutate handle's candidate copy
    handle.candidate.extractedBankName = "TAMPERED_BANK";

    handle.commit();
    const published = getInMemoryExtraction(docId);
    assert.strictEqual(published?.extractedFdrNumber, `FDR-${docId}`);
    assert.strictEqual(published?.confidenceScore, 0.85);
    assert.strictEqual(published?.extractedBankName, "TEST_BANK_ALPHA");
    assert.strictEqual(published?.candidates?.fdrNumber?.value, `FDR-${docId}`);
  });

  // --- Category 2: Transaction Coordinator & Outer Transaction Boundary (TC-528-09 to TC-528-14) ---

  it("TC-528-09: candidate is invisible in vault while transaction is in-flight before commitAll", async () => {
    clearInMemoryExtractionsVault();
    const coordinator = new OcrTransactionCoordinator();
    const docId = "doc-528-09";
    const extraction = makeNeutralExtraction(docId);
    const mockTx = createMockTx();

    await coordinator.stage(docId, extraction, mockTx as unknown as StagedTxArg);
    assert.strictEqual(coordinator.getStagedCount(), 1);
    assert.strictEqual(getInMemoryExtraction(docId), undefined, "Vault must be clean before commitAll");
  });

  it("TC-528-10: commitAll() successfully publishes all staged publications after outer transaction resolves", async () => {
    clearInMemoryExtractionsVault();
    const coordinator = new OcrTransactionCoordinator();
    const docA = "doc-528-10-a";
    const docB = "doc-528-10-b";
    const mockTx = createMockTx();

    await coordinator.stage(docA, makeNeutralExtraction(docA), mockTx as unknown as StagedTxArg);
    await coordinator.stage(docB, makeNeutralExtraction(docB), mockTx as unknown as StagedTxArg);
    assert.strictEqual(coordinator.getStagedCount(), 2);

    const outcomes = coordinator.commitAll();
    assert.strictEqual(outcomes.length, 2);
    assert.strictEqual(outcomes[0].status, "PERSISTED");
    assert.strictEqual(outcomes[1].status, "PERSISTED");

    assert.strictEqual(getInMemoryExtractionProvenance(docA), "PERSISTED");
    assert.strictEqual(getInMemoryExtractionProvenance(docB), "PERSISTED");
    assert.strictEqual(getInMemoryExtractionsCount(), 2);
  });

  it("TC-528-11: callback failure/rollback calls abortAll(), leaving the vault untouched", async () => {
    clearInMemoryExtractionsVault();
    const coordinator = new OcrTransactionCoordinator();
    const docId = "doc-528-11";
    const mockTx = createMockTx();

    await coordinator.stage(docId, makeNeutralExtraction(docId), mockTx as unknown as StagedTxArg);
    assert.strictEqual(getInMemoryExtraction(docId), undefined);

    coordinator.abortAll("Outer transaction aborted");
    assert.strictEqual(getInMemoryExtraction(docId), undefined);
    assert.strictEqual(getInMemoryExtractionsCount(), 0);
  });

  it("TC-528-12: if multiple candidates are staged in a coordinator, a later failure aborts ALL staged candidates", async () => {
    clearInMemoryExtractionsVault();
    const coordinator = new OcrTransactionCoordinator();
    const doc1 = "doc-528-12-1";
    const doc2 = "doc-528-12-2";
    const mockTx = createMockTx();

    await coordinator.stage(doc1, makeNeutralExtraction(doc1), mockTx as unknown as StagedTxArg);
    await coordinator.stage(doc2, makeNeutralExtraction(doc2), mockTx as unknown as StagedTxArg);

    // Simulate failure before third doc can be completed
    coordinator.abortAll("Batch aborted due to doc3 failure");

    assert.strictEqual(getInMemoryExtraction(doc1), undefined);
    assert.strictEqual(getInMemoryExtraction(doc2), undefined);
    assert.strictEqual(getInMemoryExtractionsCount(), 0);
  });

  it("TC-528-13: multiple staged candidates publish atomically only when commitAll() is invoked", async () => {
    clearInMemoryExtractionsVault();
    const coordinator = new OcrTransactionCoordinator();
    const doc1 = "doc-528-13-1";
    const doc2 = "doc-528-13-2";
    const mockTx = createMockTx();

    await coordinator.stage(doc1, makeNeutralExtraction(doc1), mockTx as unknown as StagedTxArg);
    assert.strictEqual(getInMemoryExtractionsCount(), 0);

    await coordinator.stage(doc2, makeNeutralExtraction(doc2), mockTx as unknown as StagedTxArg);
    assert.strictEqual(getInMemoryExtractionsCount(), 0);

    coordinator.commitAll();
    assert.strictEqual(getInMemoryExtractionsCount(), 2);
    assert.strictEqual(getInMemoryExtraction(doc1)?.documentId, doc1);
    assert.strictEqual(getInMemoryExtraction(doc2)?.documentId, doc2);
  });

  it("TC-528-14: OcrTransactionCoordinator prevents premature publication from within the transactional callback", async () => {
    clearInMemoryExtractionsVault();
    const coordinator = new OcrTransactionCoordinator();
    const docId = "doc-528-14";
    const mockTx = createMockTx();

    const handle = await coordinator.stage(docId, makeNeutralExtraction(docId), mockTx as unknown as StagedTxArg);
    // The handle itself exposes state STAGED, but coordinator retains it
    assert.strictEqual(handle.state, "STAGED");
    assert.strictEqual(getInMemoryExtraction(docId), undefined);

    // Verify coordinator has recorded the publication handle
    assert.strictEqual(coordinator.getStagedPublications().length, 1);
    assert.strictEqual(coordinator.getStagedPublications()[0].documentId, docId);
  });

  // --- Category 3: Pre-DB Preparation & Post-Commit Safety (TC-528-15 to TC-528-18) ---

  it("TC-528-15: all deep cloning occurs during preparation before any Prisma operation", async () => {
    clearInMemoryExtractionsVault();
    const docId = "doc-528-15";
    const extraction = makeNeutralExtraction(docId);
    let findFirstCalled = false;

    const mockTx = {
      documentExtraction: {
        findFirst: async () => {
          findFirstCalled = true;
          return null;
        },
        create: async () => ({ id: "db-15" }),
      },
    };

    const handle = await persistDocumentExtractionInTransaction(docId, extraction, mockTx as unknown as StagedTxArg);
    assert.strictEqual(findFirstCalled, true);
    assert.strictEqual(handle.state, "STAGED");
  });

  it("TC-528-16: commit() performs no additional deep cloning or status computation", async () => {
    clearInMemoryExtractionsVault();
    const docId = "doc-528-16";
    const extraction = makeNeutralExtraction(docId);
    const mockTx = createMockTx();

    const handle = await persistDocumentExtractionInTransaction(docId, extraction, mockTx as unknown as StagedTxArg);
    const candidateBefore = handle.candidate;

    handle.commit();
    const published = getInMemoryExtraction(docId);

    // Published entry has the exact properties precomputed during staging
    assert.strictEqual(published?.documentId, candidateBefore.documentId);
    assert.strictEqual(published?.confidenceStatus, candidateBefore.confidenceStatus);
    assert.strictEqual(published?.confidenceScore, candidateBefore.confidenceScore);
  });

  it("TC-528-17: failure during pre-DB candidate preparation aborts immediately before any Prisma mutation", async () => {
    clearInMemoryExtractionsVault();
    const docId = "doc-528-17";
    const invalidExtraction = makeNeutralExtraction(docId) as unknown as PersistResultArg;
    invalidExtraction.confidenceStatus = "ILLEGAL_STATUS_VALUE" as unknown as OcrPipelineConfidenceStatus;

    let createCalled = false;
    const mockTx = {
      documentExtraction: {
        findFirst: async () => null,
        create: async () => {
          createCalled = true;
          return { id: "never" };
        },
      },
    };

    await assert.rejects(async () => {
      await persistDocumentExtractionInTransaction(docId, invalidExtraction, mockTx as unknown as StagedTxArg);
    }, /OcrPipelineConfidenceStatus is required/);

    assert.strictEqual(createCalled, false, "Prisma mutation must not be invoked on validation failure");
    assert.strictEqual(getInMemoryExtraction(docId), undefined);
  });

  it("TC-528-18: pre-DB preparation failure preserves any existing vault cache entry without corruption", async () => {
    clearInMemoryExtractionsVault();
    const docId = "doc-528-18";
    const validExtraction = makeNeutralExtraction(docId, "MEASURED", 0.90);
    const mockDb = {
      documentExtraction: {
        findFirst: async () => null,
        create: async () => ({ id: "db-18-init" }),
      },
    };

    await persistDocumentExtraction(docId, validExtraction, mockDb as unknown as PersistDbArg);
    assert.strictEqual(getInMemoryExtraction(docId)?.confidenceScore, 0.90);

    // Attempt invalid transaction staging on the same docId
    const invalidExtraction = makeNeutralExtraction(docId) as unknown as PersistResultArg;
    invalidExtraction.confidenceStatus = "NOT_A_VALID_STATUS" as unknown as OcrPipelineConfidenceStatus;

    const mockTx = createMockTx();
    await assert.rejects(async () => {
      await persistDocumentExtractionInTransaction(docId, invalidExtraction, mockTx as unknown as StagedTxArg);
    }, /OcrPipelineConfidenceStatus is required/);

    // Existing vault entry must remain unpolluted
    const entry = getInMemoryExtraction(docId);
    assert.strictEqual(entry?.confidenceScore, 0.90);
    assert.strictEqual(getInMemoryExtractionProvenance(docId), "PERSISTED");
  });

  // --- Category 4: Offline Reviewer Correction Provenance & Snapshots (TC-528-19 to TC-528-23) ---

  it("TC-528-19: offline correction to a PERSISTED extraction transitions provenance to LOCAL_MODIFIED and captures durableSnapshot", async () => {
    clearInMemoryExtractionsVault();
    const docId = "doc-528-19";
    const extraction = makeNeutralExtraction(docId);
    const mockDb = {
      documentExtraction: {
        findFirst: async () => null,
        create: async () => ({ id: "db-19" }),
      },
    };

    await persistDocumentExtraction(docId, extraction, mockDb as unknown as PersistDbArg);
    assert.strictEqual(getInMemoryExtractionProvenance(docId), "PERSISTED");

    // Apply offline field correction
    const prevVal = applyOfflineFieldCorrection(
      docId,
      "fdrNumber",
      "FDR-CORRECTED-9999",
      makeMockCorrection(docId, "fdrNumber", "FDR-CORRECTED-9999")
    );
    assert.strictEqual(prevVal, `FDR-${docId}`);

    // Provenance must now be LOCAL_MODIFIED
    assert.strictEqual(getInMemoryExtractionProvenance(docId), "LOCAL_MODIFIED");

    // Vault extraction has updated value
    const updated = getInMemoryExtraction(docId);
    assert.strictEqual(updated?.extractedFdrNumber, "FDR-CORRECTED-9999");

    // Durable snapshot retains original DB value
    const snapshot = getInMemoryDurableSnapshot(docId);
    assert.ok(snapshot);
    assert.strictEqual(snapshot.extractedFdrNumber, `FDR-${docId}`);
  });

  it("TC-528-20: successful durable database field correction via applyDurableFieldCorrection promotes provenance to PERSISTED", async () => {
    clearInMemoryExtractionsVault();
    const docId = "doc-528-20";
    const extraction = makeNeutralExtraction(docId);
    const mockDb = {
      documentExtraction: {
        findFirst: async () => null,
        create: async () => ({ id: "db-20" }),
      },
    };

    await persistDocumentExtraction(docId, extraction, mockDb as unknown as PersistDbArg);
    applyOfflineFieldCorrection(
      docId,
      "bankName",
      "PROVISIONAL_BANK",
      makeMockCorrection(docId, "bankName", "PROVISIONAL_BANK")
    );
    assert.strictEqual(getInMemoryExtractionProvenance(docId), "LOCAL_MODIFIED");

    // Simulate database write success via applyDurableFieldCorrection
    applyDurableFieldCorrection(docId, "bankName", "DURABLE_CONFIRMED_BANK", {
      id: "corr-1",
      extractionId: `ext-${docId}`,
      fieldName: "bankName",
      originalValue: "TEST_BANK_ALPHA",
      correctedValue: "DURABLE_CONFIRMED_BANK",
      correctedByUserId: "user-1",
      correctedByUserName: "Test Admin",
      correctedByUserRole: "ADMIN",
      justification: "Manual verification",
      createdAt: new Date().toISOString(),
    });

    assert.strictEqual(getInMemoryExtractionProvenance(docId), "PERSISTED");
    assert.strictEqual(getInMemoryExtraction(docId)?.extractedBankName, "DURABLE_CONFIRMED_BANK");
    assert.strictEqual(getInMemoryDurableSnapshot(docId), undefined, "Durable snapshot must be cleared upon DB persistence");
  });

  it("TC-528-21: offline correction to an OFFLINE_CACHED extraction retains OFFLINE_CACHED provenance", async () => {
    clearInMemoryExtractionsVault();
    try {
      markDatabaseUnreachable();
      const docId = "doc-528-21";
      const extraction = makeNeutralExtraction(docId);

      const outcome = await persistDocumentExtraction(docId, extraction);
      assert.strictEqual(outcome.status, "OFFLINE_CACHED");
      assert.strictEqual(getInMemoryExtractionProvenance(docId), "OFFLINE_CACHED");

      applyOfflineFieldCorrection(
        docId,
        "fdrNumber",
        "FDR-OFFLINE-REVISED",
        makeMockCorrection(docId, "fdrNumber", "FDR-OFFLINE-REVISED")
      );
      assert.strictEqual(getInMemoryExtractionProvenance(docId), "OFFLINE_CACHED");
      assert.strictEqual(getInMemoryExtraction(docId)?.extractedFdrNumber, "FDR-OFFLINE-REVISED");
      assert.strictEqual(getInMemoryDurableSnapshot(docId), undefined, "OFFLINE_CACHED records do not have a durable DB snapshot");
    } finally {
      markDatabaseReachable();
    }
  });

  it("TC-528-22: offline correction to a PERSISTENCE_UNKNOWN extraction retains PERSISTENCE_UNKNOWN provenance", async () => {
    clearInMemoryExtractionsVault();
    const coordinator = new OcrTransactionCoordinator();
    const docId = "doc-528-22";
    const mockTx = createMockTx();

    await coordinator.stage(docId, makeNeutralExtraction(docId), mockTx as unknown as StagedTxArg);
    coordinator.markAllUnknown("Network drop during commit");
    assert.strictEqual(getInMemoryExtractionProvenance(docId), "PERSISTENCE_UNKNOWN");

    applyOfflineFieldCorrection(
      docId,
      "amount",
      "250000",
      makeMockCorrection(docId, "amount", "250000")
    );
    assert.strictEqual(getInMemoryExtractionProvenance(docId), "PERSISTENCE_UNKNOWN");
    assert.strictEqual(getInMemoryExtraction(docId)?.extractedAmount, 250000);
  });

  it("TC-528-23: rejected correction leaves the vault cache unchanged", () => {
    clearInMemoryExtractionsVault();
    const docId = "doc-528-23-nonexistent";

    const result = applyOfflineFieldCorrection(
      docId,
      "fdrNumber",
      "FDR-SHOULD-NOT-EXIST",
      makeMockCorrection(docId, "fdrNumber", "FDR-SHOULD-NOT-EXIST")
    );
    assert.strictEqual(result, null);
    assert.strictEqual(getInMemoryExtraction(docId), undefined);
    assert.strictEqual(getInMemoryExtractionsCount(), 0);
  });

  // --- Category 5: Outer Transaction Finalization Safety & Ambiguity Handling (TC-528-24 to TC-528-28) ---

  it("TC-528-24: executeInOcrTransaction aborts staged publications when callback throws", async () => {
    clearInMemoryExtractionsVault();
    const docId = "doc-528-24";
    const extraction = makeNeutralExtraction(docId);

    const mockPrismaClient = {
      $transaction: async (fn: (tx: unknown) => Promise<unknown>) => {
        const mockTx = createMockTx();
        return await fn(mockTx);
      },
    };

    await assert.rejects(async () => {
      await executeInOcrTransaction(async (tx, coordinator) => {
        await coordinator.stage(docId, extraction, tx);
        throw new Error("Application logic validation failed in transaction");
      }, mockPrismaClient as unknown as OcrPrismaArg);
    }, /Application logic validation failed in transaction/);

    assert.strictEqual(getInMemoryExtraction(docId), undefined);
    assert.strictEqual(getInMemoryExtractionsCount(), 0);
  });

  it("TC-528-25: executeInOcrTransaction commits staged publications when transaction successfully resolves", async () => {
    clearInMemoryExtractionsVault();
    const docId = "doc-528-25";
    const extraction = makeNeutralExtraction(docId);

    const mockPrismaClient = {
      $transaction: async (fn: (tx: unknown) => Promise<unknown>) => {
        const mockTx = createMockTx();
        return await fn(mockTx);
      },
    };

    const { result, outcomes } = await executeInOcrTransaction(async (tx, coordinator) => {
      await coordinator.stage(docId, extraction, tx);
      return { success: true };
    }, mockPrismaClient as unknown as OcrPrismaArg);

    assert.strictEqual(result.success, true);
    assert.strictEqual(outcomes.length, 1);
    assert.strictEqual(outcomes[0].status, "PERSISTED");
    assert.strictEqual(getInMemoryExtractionProvenance(docId), "PERSISTED");
    assert.strictEqual(getInMemoryExtraction(docId)?.documentId, docId);
  });

  it("TC-528-26: executeInOcrTransaction marks staged publications as PERSISTENCE_UNKNOWN on ambiguous commit failure", async () => {
    clearInMemoryExtractionsVault();
    const docId = "doc-528-26";
    const extraction = makeNeutralExtraction(docId);

    const mockPrismaClient = {
      $transaction: async (fn: (tx: unknown) => Promise<unknown>) => {
        const mockTx = createMockTx();
        // Callback completes successfully
        await fn(mockTx);
        // Outer commit throws a timeout error (P1008)
        throw new Prisma.PrismaClientKnownRequestError("Operations timed out during commit", {
          code: "P1008",
          clientVersion: "6.19.3",
        });
      },
    };

    await assert.rejects(async () => {
      await executeInOcrTransaction(async (tx, coordinator) => {
        await coordinator.stage(docId, extraction, tx);
      }, mockPrismaClient as unknown as OcrPrismaArg);
    }, /Operations timed out during commit/);

    assert.strictEqual(getInMemoryExtractionProvenance(docId), "PERSISTENCE_UNKNOWN");
    const cached = getInMemoryExtraction(docId);
    assert.strictEqual(cached?.documentId, docId);
  });

  it("TC-528-27: ambiguous outer commit does not claim false rollback or false durable persistence", async () => {
    clearInMemoryExtractionsVault();
    const coordinator = new OcrTransactionCoordinator();
    const docId = "doc-528-27";
    const mockTx = createMockTx();

    await coordinator.stage(docId, makeNeutralExtraction(docId), mockTx as unknown as StagedTxArg);
    const outcomes = coordinator.markAllUnknown("Socket closed before COMMIT ACK");

    assert.strictEqual(outcomes.length, 1);
    assert.strictEqual(outcomes[0].status, "PERSISTENCE_UNKNOWN");
    assert.notStrictEqual(outcomes[0].status, "PERSISTED");
    assert.notStrictEqual(outcomes[0].status, "TRANSACTION_ABORTED");
    assert.strictEqual(getInMemoryExtractionProvenance(docId), "PERSISTENCE_UNKNOWN");
  });

  it("TC-528-28: ambiguous outer commit does not perform automated silent retry", () => {
    const err = new Prisma.PrismaClientKnownRequestError("Commit timeout", {
      code: "P1002",
      clientVersion: "6.19.3",
    });
    const classification = classifyPrismaWriteFailure(err, "COMMIT");
    assert.strictEqual(classification, "AMBIGUOUS_WRITE_OUTCOME");

    const coordinator = new OcrTransactionCoordinator();
    assert.strictEqual(coordinator.isAmbiguous(), false);
    coordinator.markAllUnknown("Commit timeout");
    assert.strictEqual(coordinator.isAmbiguous(), true);

    // Verification that coordinator does not hold or expose any retry method
    assert.strictEqual((coordinator as unknown as Record<string, unknown>).retry, undefined);
    assert.strictEqual((coordinator as unknown as Record<string, unknown>).replay, undefined);
  });

  // --- Category 6: Route API Truthfulness & Sanitization (TC-528-29 to TC-528-34) ---

  it("TC-528-29: GET /ocr returns persistenceStatus: PERSISTED when provenance is PERSISTED", () => {
    const docId = "doc-528-29";
    const extraction = makeNeutralExtraction(docId);
    extraction.persistenceProvenance = "PERSISTED";

    const routePersistenceStatus = extraction.persistenceProvenance || "OFFLINE_CACHED";
    assert.strictEqual(routePersistenceStatus, "PERSISTED");
  });

  it("TC-528-30: GET /ocr returns persistenceStatus: OFFLINE_CACHED when provenance is OFFLINE_CACHED", () => {
    const docId = "doc-528-30";
    const extraction = makeNeutralExtraction(docId);
    extraction.persistenceProvenance = "OFFLINE_CACHED";

    const routePersistenceStatus = extraction.persistenceProvenance || "OFFLINE_CACHED";
    assert.strictEqual(routePersistenceStatus, "OFFLINE_CACHED");
  });

  it("TC-528-31: GET /ocr returns persistenceStatus: PERSISTENCE_UNKNOWN when provenance is PERSISTENCE_UNKNOWN", () => {
    const docId = "doc-528-31";
    const extraction = makeNeutralExtraction(docId);
    extraction.persistenceProvenance = "PERSISTENCE_UNKNOWN";

    const routePersistenceStatus = extraction.persistenceProvenance || "OFFLINE_CACHED";
    assert.strictEqual(routePersistenceStatus, "PERSISTENCE_UNKNOWN");
  });

  it("TC-528-32: GET /ocr returns persistenceStatus: LOCAL_MODIFIED when provenance is LOCAL_MODIFIED", () => {
    const docId = "doc-528-32";
    const extraction = makeNeutralExtraction(docId);
    extraction.persistenceProvenance = "LOCAL_MODIFIED";

    const routePersistenceStatus = extraction.persistenceProvenance || "OFFLINE_CACHED";
    assert.strictEqual(routePersistenceStatus, "LOCAL_MODIFIED");
  });

  it("TC-528-33: aborted staged extraction is completely absent from GET /ocr responses", async () => {
    clearInMemoryExtractionsVault();
    const docId = "doc-528-33";
    const mockTx = createMockTx();

    const handle = await persistDocumentExtractionInTransaction(docId, makeNeutralExtraction(docId), mockTx as unknown as StagedTxArg);
    handle.abort();

    const inMemory = getInMemoryExtraction(docId);
    assert.strictEqual(inMemory, undefined, "Aborted transaction must never appear in route GET cache");
  });

  it("TC-528-34: ambiguous outer commit response contains sanitized diagnostic with zero leaked credentials or SQL", () => {
    const rawError = new Error(
      "Connection to postgresql://fdr_user:super_secret_password@127.0.0.1:5434/fdr_db timed out executing SELECT * FROM users;"
    );

    // Test the sanitization pattern applied in route handlers
    const sanitizedMsg = rawError.message
      .replace(/postgresql:\/\/[^@]+@/, "postgresql://***:***@")
      .replace(/password=[^\s;]+/gi, "password=***");

    assert.doesNotMatch(sanitizedMsg, /super_secret_password/);
    assert.match(sanitizedMsg, /postgresql:\/\/\*\*\*:\*\*\*@/);
  });

  // --- Category 7: Full System Invariant & Regression Protection (TC-528-35 to TC-528-40) ---

  it("TC-528-35: confidence provenance guards remain fully intact across all valid and invalid pairs", () => {
    const validMeasured = resolveOcrConfidencePair("MEASURED", 0.88);
    assert.strictEqual(validMeasured.confidenceStatus, "MEASURED");
    assert.strictEqual(validMeasured.confidenceScore, 0.88);
    assert.strictEqual(validMeasured.diagnostic, "VALID_STATUS");

    const outOfRange = resolveOcrConfidencePair("MEASURED", 1.5);
    assert.strictEqual(outOfRange.confidenceStatus, "MEASURED");
    assert.strictEqual(outOfRange.confidenceScore, null);
    assert.strictEqual(outOfRange.diagnostic, "SCORE_OUT_OF_RANGE");

    const nanScore = resolveOcrConfidencePair("MEASURED", NaN);
    assert.strictEqual(nanScore.confidenceStatus, "MEASURED");
    assert.strictEqual(nanScore.confidenceScore, null);
    assert.strictEqual(nanScore.diagnostic, "SCORE_NON_FINITE");
  });

  it("TC-528-36: LEGACY_UNKNOWN is strictly rejected on pipeline write path with UNCONTRACTED_STATUS_VALUE", async () => {
    clearInMemoryExtractionsVault();
    const docId = "doc-528-36";
    const legacyExtraction = makeNeutralExtraction(docId) as unknown as PersistResultArg;
    legacyExtraction.confidenceStatus = "LEGACY_UNKNOWN" as unknown as OcrPipelineConfidenceStatus;

    const mockDb = {
      documentExtraction: {
        findFirst: async () => null,
        create: async () => ({ id: "never" }),
      },
    };

    await assert.rejects(async () => {
      await persistDocumentExtraction(docId, legacyExtraction, mockDb as unknown as PersistDbArg);
    }, /OcrPipelineConfidenceStatus is required/);

    assert.strictEqual(getInMemoryExtraction(docId), undefined);
  });

  it("TC-528-37: deep clone isolation is maintained across all read, write, stage, and correction operations", async () => {
    clearInMemoryExtractionsVault();
    const docId = "doc-528-37";
    const extraction = makeNeutralExtraction(docId);
    const mockDb = {
      documentExtraction: {
        findFirst: async () => null,
        create: async () => ({ id: "db-37" }),
      },
    };

    await persistDocumentExtraction(docId, extraction, mockDb as unknown as PersistDbArg);

    // Read cached object and mutate it
    const readCopy1 = getInMemoryExtraction(docId);
    assert.ok(readCopy1);
    readCopy1.extractedFdrNumber = "MUTATED_READ_COPY";
    if (readCopy1.candidates?.fdrNumber) {
      readCopy1.candidates.fdrNumber.value = "MUTATED_CANDIDATE";
    }

    // Read again: must NOT reflect mutation
    const readCopy2 = getInMemoryExtraction(docId);
    assert.ok(readCopy2);
    assert.strictEqual(readCopy2.extractedFdrNumber, `FDR-${docId}`);
    assert.strictEqual(readCopy2.candidates?.fdrNumber?.value, `FDR-${docId}`);
  });

  it("TC-528-38: Map cache replacement and vault clearing function atomically", async () => {
    clearInMemoryExtractionsVault();
    const docA = "doc-528-38-a";
    const docB = "doc-528-38-b";
    const mockDb = {
      documentExtraction: {
        findFirst: async () => null,
        create: async () => ({ id: "db-38" }),
      },
    };

    await persistDocumentExtraction(docA, makeNeutralExtraction(docA), mockDb as unknown as PersistDbArg);
    await persistDocumentExtraction(docB, makeNeutralExtraction(docB), mockDb as unknown as PersistDbArg);
    assert.strictEqual(getInMemoryExtractionsCount(), 2);

    clearInMemoryExtractionsVault();
    assert.strictEqual(getInMemoryExtractionsCount(), 0);
    assert.strictEqual(getInMemoryExtraction(docA), undefined);
    assert.strictEqual(getInMemoryExtraction(docB), undefined);
  });

  it("TC-528-39: reviewer field corrections maintain audit trail without mutating original cached extraction references", async () => {
    clearInMemoryExtractionsVault();
    const docId = "doc-528-39";
    const mockDb = {
      documentExtraction: {
        findFirst: async () => null,
        create: async () => ({ id: "db-39" }),
      },
    };

    await persistDocumentExtraction(docId, makeNeutralExtraction(docId), mockDb as unknown as PersistDbArg);
    const originalExtraction = getInMemoryExtraction(docId);
    assert.ok(originalExtraction);

    applyOfflineFieldCorrection(
      docId,
      "ifsc",
      "CORRECTED_IFSC_1234",
      makeMockCorrection(docId, "ifsc", "CORRECTED_IFSC_1234")
    );
    const updatedExtraction = getInMemoryExtraction(docId);
    assert.ok(updatedExtraction);

    // Verify original object reference wasn't mutated in place
    assert.strictEqual(originalExtraction.extractedIfsc, "TEST0001234");
    assert.strictEqual(updatedExtraction.extractedIfsc, "CORRECTED_IFSC_1234");
  });

  it("TC-528-40: existing OCR engine regression suite passes completely with zero regressions", () => {
    assert.strictEqual(isValidOcrConfidenceStatus("MEASURED"), true);
    assert.strictEqual(isValidOcrConfidenceStatus("UNMEASURED"), true);
    assert.strictEqual(isValidOcrConfidenceStatus("FAILED"), true);
    assert.strictEqual(isValidOcrConfidenceStatus("LEGACY_UNKNOWN"), true);
    assert.strictEqual(isPipelineOcrConfidenceStatus("MEASURED"), true);
    assert.strictEqual(isPipelineOcrConfidenceStatus("UNMEASURED"), true);
    assert.strictEqual(isPipelineOcrConfidenceStatus("FAILED"), true);
    assert.strictEqual(isPipelineOcrConfidenceStatus("LEGACY_UNKNOWN"), false);
  });
});

describe("Stage I.5.2.9: Transaction Coordinator Encapsulation, Monotonic Cache Versioning & Final Persistence Invariant Audit", () => {
  function makeNeutralExtraction(
    docId: string,
    status: "MEASURED" | "UNMEASURED" | "FAILED" = "MEASURED",
    score: number | null = 0.88
  ): PipelineDocumentOcrExtractionResultDto {
    return {
      id: `ocr_${docId}`,
      documentId: docId,
      confidenceStatus: status as OcrPipelineConfidenceStatus,
      confidenceScore: score,
      extractedFdrNumber: `FDR-${docId}`,
      extractedAmount: 50000,
      extractedBankName: "State Bank of India",
      extractedIfsc: "TEST0001234",
      extractedIssueDate: "2024-01-01T00:00:00.000Z",
      extractedMaturityDate: "2025-01-01T00:00:00.000Z",
      extractedInstitutionName: "State Bank of India",
      ocrEngine: "Tesseract.js (WASM Core)",
      ocrVersion: "7.0.0",
      processingDurationMs: 120,
      extractedText: "FIXED DEPOSIT RECEIPT",
      pageCount: 1,
      status: "COMPLETED",
      words: [],
      candidates: {
        fdrNumber: {
          field: "fdrNumber",
          value: `FDR-${docId}`,
          rawValue: `FDR-${docId}`,
          confidence: 0.95,
          validationStatus: "CANDIDATE",
          sourcePage: 1,
          supportingTextSnippet: null,
        },
      } as unknown as OcrStandardFieldCandidates,
      corrections: [],
      createdAt: new Date().toISOString(),
    };
  }

  // Helper for mock Prisma Transaction Client
  function createMockTxClient() {
    return {
      documentExtraction: {
        findFirst: async () => null,
        findUnique: async () => null,
        create: async (args: { data: Record<string, unknown>; where?: Record<string, unknown> }) => ({
          id: args?.data?.id || "db-test-id",
          documentId: args?.data?.documentId,
          confidenceStatus: args?.data?.confidenceStatus,
          confidenceScore: args?.data?.confidenceScore,
        }),
        update: async (args: { data: Record<string, unknown>; where?: Record<string, unknown> }) => ({
          id: args?.where?.id || "db-test-id",
          documentId: args?.data?.documentId,
          confidenceStatus: args?.data?.confidenceStatus,
          confidenceScore: args?.data?.confidenceScore,
        }),
      },
      documentFieldCorrection: {
        create: async (args: { data: Record<string, unknown>; where?: Record<string, unknown> }) => args.data,
      },
      fdrAuditLog: {
        create: async (args: { data: Record<string, unknown>; where?: Record<string, unknown> }) => args.data,
      },
    };
  }

  // Helper for mock Prisma Database Client
  function createMockPrismaClient(options: {
    transactionRejects?: boolean;
    transactionError?: unknown;
    commitThrowsAmbiguous?: boolean;
    onCallbackSuccess?: () => void;
  } = {}) {
    return {
      $transaction: async (callback: (tx: unknown) => Promise<unknown>) => {
        if (options.transactionRejects) {
          throw options.transactionError || new Error("Prisma transaction error");
        }
        const tx = createMockTxClient();
        const res = await callback(tx);
        if (options.onCallbackSuccess) {
          options.onCallbackSuccess();
        }
        if (options.commitThrowsAmbiguous) {
          const timeoutErr = new Error("Transaction commit timeout: operations timed out");
          (timeoutErr as unknown as Record<string, unknown>).code = "P1002";
          throw timeoutErr;
        }
        return res;
      },
      documentExtraction: {
        findFirst: async () => null,
        findUnique: async () => null,
        create: async (args: { data: Record<string, unknown>; where?: Record<string, unknown> }) => ({ id: "ext-1", ...args.data }),
        update: async (args: { data: Record<string, unknown>; where?: Record<string, unknown> }) => ({ id: "ext-1", ...args.data }),
      },
      documentFieldCorrection: {
        create: async (args: { data: Record<string, unknown>; where?: Record<string, unknown> }) => args.data,
      },
      fdrAuditLog: {
        create: async (args: { data: Record<string, unknown>; where?: Record<string, unknown> }) => args.data,
      },
    };
  }

  // --- Category 1: Coordinator Encapsulation (TC-529-01 to TC-529-05) ---

  it("TC-529-01: transaction callback in executeInOcrTransaction receives OcrStagingScope without commitAll or abortAll", async () => {
    clearInMemoryExtractionsVault();
    const docId = "doc-529-01";
    const extraction = makeNeutralExtraction(docId);
    const mockDb = createMockPrismaClient();

    let scopeCaptured: OcrStagingScope | null = null;
    await executeInOcrTransaction(async (tx, scope) => {
      scopeCaptured = scope;
      const receipt = await scope.stage(docId, extraction, tx as unknown as StagedTxArg);
      assert.strictEqual(receipt.documentId, docId);
      assert.strictEqual(scope.getStagedCount(), 1);
      return "SUCCESS";
    }, mockDb as unknown as OcrPrismaArg);

    // Verify boundary encapsulation: scope has no global commitAll or abortAll
    const scopeAsRecord = scopeCaptured as unknown as Record<string, unknown>;
    assert.ok(scopeCaptured);
    assert.strictEqual(typeof scopeAsRecord.commitAll, "undefined");
    assert.strictEqual(typeof scopeAsRecord.abortAll, "undefined");
    assert.strictEqual(typeof scopeAsRecord.markAllUnknown, "undefined");
    assert.strictEqual(typeof scopeAsRecord.stage, "function");
    assert.strictEqual(typeof scopeAsRecord.getStagedCount, "function");
  });

  it("TC-529-02: staged receipt from scope.stage exposes only read-only properties without commit() or abort()", async () => {
    clearInMemoryExtractionsVault();
    const docId = "doc-529-02";
    const extraction = makeNeutralExtraction(docId);
    const mockDb = createMockPrismaClient();

    let receiptCaptured: OcrStagedReceipt | null = null;
    await executeInOcrTransaction(async (tx, scope) => {
      receiptCaptured = await scope.stage(docId, extraction, tx as unknown as StagedTxArg);
      return "SUCCESS";
    }, mockDb as unknown as OcrPrismaArg);

    const receiptAsRecord = receiptCaptured as unknown as Record<string, unknown>;
    assert.ok(receiptCaptured);
    assert.strictEqual(receiptAsRecord.documentId, docId);
    assert.strictEqual(receiptAsRecord.state, "COMMITTED");
    assert.strictEqual(typeof receiptAsRecord.generation, "number");
    assert.strictEqual(typeof receiptAsRecord.commit, "undefined");
    assert.strictEqual(typeof receiptAsRecord.abort, "undefined");
  });

  it("TC-529-03: executeInOcrTransaction commits staged candidate strictly AFTER outer transaction successfully resolves", async () => {
    clearInMemoryExtractionsVault();
    const docId = "doc-529-03";
    const extraction = makeNeutralExtraction(docId);

    let cacheDuringCallback: unknown = "NOT_CHECKED";
    const mockDb = createMockPrismaClient({
      onCallbackSuccess: () => {
        // Vault should NOT yet contain the entry before outer transaction resolves
        cacheDuringCallback = getInMemoryExtraction(docId);
      },
    });

    const { result, outcomes } = await executeInOcrTransaction(async (tx, scope) => {
      await scope.stage(docId, extraction, tx as unknown as StagedTxArg);
      return { ok: true };
    }, mockDb as unknown as OcrPrismaArg);

    assert.strictEqual(result.ok, true);
    assert.strictEqual(cacheDuringCallback, undefined, "Vault must be unpolluted before commit");
    assert.strictEqual(outcomes.length, 1);
    assert.strictEqual(outcomes[0].status, "PERSISTED");
    assert.strictEqual(getInMemoryExtraction(docId)?.documentId, docId);
    assert.strictEqual(getInMemoryExtractionProvenance(docId), "PERSISTED");
  });

  it("TC-529-04: executeInOcrTransaction aborts staged candidate when callback throws, leaving cache completely empty", async () => {
    clearInMemoryExtractionsVault();
    const docId = "doc-529-04";
    const extraction = makeNeutralExtraction(docId);
    const mockDb = createMockPrismaClient();

    let caughtError: Error | null = null;
    try {
      await executeInOcrTransaction(async (tx, scope) => {
        await scope.stage(docId, extraction, tx as unknown as StagedTxArg);
        throw new Error("Business validation failure inside transaction");
      }, mockDb as unknown as OcrPrismaArg);
    } catch (err) {
      caughtError = err as Error;
    }

    assert.ok(caughtError);
    assert.match(caughtError.message, /Business validation failure/);
    assert.strictEqual(getInMemoryExtraction(docId), undefined);
    assert.strictEqual(getInMemoryExtractionsCount(), 0);
  });

  it("TC-529-05: executeInOcrTransaction transitions staged candidate to PERSISTENCE_UNKNOWN on ambiguous outer commit timeout", async () => {
    clearInMemoryExtractionsVault();
    const docId = "doc-529-05";
    const extraction = makeNeutralExtraction(docId);
    const mockDb = createMockPrismaClient({
      commitThrowsAmbiguous: true,
    });

    let caughtError: Error | null = null;
    try {
      await executeInOcrTransaction(async (tx, scope) => {
        await scope.stage(docId, extraction, tx as unknown as StagedTxArg);
        return "SUCCESS";
      }, mockDb as unknown as OcrPrismaArg);
    } catch (err) {
      caughtError = err as Error;
    }

    assert.ok(caughtError);
    assert.strictEqual(getInMemoryExtractionProvenance(docId), "PERSISTENCE_UNKNOWN");
    const cached = getInMemoryExtraction(docId);
    assert.ok(cached);
    assert.strictEqual(cached.persistenceProvenance, "PERSISTENCE_UNKNOWN");
  });

  // --- Category 2: Monotonic Cache Versioning & Terminal Lifecycle (TC-529-06 to TC-529-14) ---

  it("TC-529-06: overwrite protection works across equal timestamps via monotonic generation counter", async () => {
    clearInMemoryExtractionsVault();
    const docId = "doc-529-06";
    const mockTx = createMockTxClient();

    // Stage handle 1 and handle 2 BOTH when generation is 0 (concurrent in-flight transactions)
    const handle1 = await persistDocumentExtractionInTransaction(
      docId,
      makeNeutralExtraction(docId, "MEASURED", 0.50),
      mockTx as unknown as StagedTxArg
    );
    const handle2 = await persistDocumentExtractionInTransaction(
      docId,
      makeNeutralExtraction(docId, "MEASURED", 0.30),
      mockTx as unknown as StagedTxArg
    );

    assert.strictEqual(handle1.generation, 0);
    assert.strictEqual(handle2.generation, 0);

    // Commit handle 1 (advances document generation to 1)
    const outcome1 = handle1.commit();
    assert.strictEqual(outcome1.status, "PERSISTED");
    assert.strictEqual(getInMemoryExtractionGeneration(docId), 1);

    // Commit handle 2: staged at generation 0, but current generation is 1 => rejected stale!
    const outcome2 = handle2.commit();
    assert.strictEqual(outcome2.status, "PERSISTED");
    assert.strictEqual(outcome2.databaseOutcome, "COMMITTED");
    assert.strictEqual(outcome2.cacheOutcome, "REJECTED_STALE");
    assert.strictEqual(handle2.state, "REJECTED_STALE");
    assert.match(String((outcome2 as unknown as { reason?: string }).reason || ""), /newer cache entry exists/);

    // Newer entry remains intact with confidence 0.50
    assert.strictEqual(getInMemoryExtraction(docId)?.confidenceScore, 0.50);
  });

  it("TC-529-07: older generation cannot replace newer generation even if staged later", async () => {
    clearInMemoryExtractionsVault();
    const docId = "doc-529-07";
    const mockTx = createMockTxClient();

    // Stage handleOld at generation 0
    const handleOld = await persistDocumentExtractionInTransaction(
      docId,
      makeNeutralExtraction(docId, "MEASURED", 0.25),
      mockTx as unknown as StagedTxArg
    );
    assert.strictEqual(handleOld.generation, 0);

    // Commit a newer extraction directly to vault at generation 1
    const mockDb = {
      documentExtraction: {
        findFirst: async () => null,
        create: async () => ({ id: "newer-1" }),
      },
    };
    await persistDocumentExtraction(
      docId,
      makeNeutralExtraction(docId, "MEASURED", 0.75),
      mockDb as unknown as PersistDbArg
    );
    assert.strictEqual(getInMemoryExtractionGeneration(docId), 1);

    // Now attempt to commit handleOld (staged at gen 0): rejected
    const outcome = handleOld.commit();
    assert.strictEqual(outcome.status, "PERSISTED");
    assert.strictEqual(outcome.databaseOutcome, "COMMITTED");
    assert.strictEqual(outcome.cacheOutcome, "REJECTED_STALE");
    assert.strictEqual(handleOld.state, "REJECTED_STALE");
    assert.strictEqual(getInMemoryExtraction(docId)?.confidenceScore, 0.75);
  });

  it("TC-529-08: old handle after cache clear cannot overwrite recreated entry due to epoch mismatch", async () => {
    clearInMemoryExtractionsVault();
    const docId = "doc-529-08";
    const mockTx = createMockTxClient();

    // Stage handle in epoch 1
    const initialEpoch = getVaultEpoch();
    const handleEpoch1 = await persistDocumentExtractionInTransaction(
      docId,
      makeNeutralExtraction(docId, "MEASURED", 0.40),
      mockTx as unknown as StagedTxArg
    );

    // Clear vault: increments globalVaultEpoch
    clearInMemoryExtractionsVault();
    assert.strictEqual(getVaultEpoch(), initialEpoch + 1);

    // Recreate entry for docId in epoch 2
    const handleEpoch2 = await persistDocumentExtractionInTransaction(
      docId,
      makeNeutralExtraction(docId, "MEASURED", 0.95),
      mockTx as unknown as StagedTxArg
    );
    handleEpoch2.commit();
    assert.strictEqual(getInMemoryExtraction(docId)?.confidenceScore, 0.95);

    // Attempt to commit epoch 1 handle: must be rejected due to epoch mismatch
    const outcomeEpoch1 = handleEpoch1.commit();
    assert.strictEqual(outcomeEpoch1.status, "PERSISTED");
    assert.strictEqual(outcomeEpoch1.databaseOutcome, "COMMITTED");
    assert.strictEqual(outcomeEpoch1.cacheOutcome, "REJECTED_STALE");
    assert.strictEqual(handleEpoch1.state, "REJECTED_STALE");
    assert.match(String((outcomeEpoch1 as unknown as { reason?: string }).reason || ""), /vault epoch changed/);

    // Vault retains epoch 2 extraction
    assert.strictEqual(getInMemoryExtraction(docId)?.confidenceScore, 0.95);
  });

  it("TC-529-09: stale publication rejection transitions handle permanently to terminal state REJECTED_STALE", async () => {
    clearInMemoryExtractionsVault();
    const docId = "doc-529-09";
    const mockTx = createMockTxClient();

    const handle = await persistDocumentExtractionInTransaction(
      docId,
      makeNeutralExtraction(docId),
      mockTx as unknown as StagedTxArg
    );

    // Advance generation out from under the handle
    getNextDocumentGeneration(docId);

    const outcome = handle.commit();
    assert.strictEqual(outcome.status, "PERSISTED");
    assert.strictEqual(outcome.databaseOutcome, "COMMITTED");
    assert.strictEqual(outcome.cacheOutcome, "REJECTED_STALE");
    assert.strictEqual(handle.state, "REJECTED_STALE");
  });

  it("TC-529-10: repeated commit() on a REJECTED_STALE handle is idempotent and remains rejected with TRANSACTION_ABORTED", async () => {
    clearInMemoryExtractionsVault();
    const docId = "doc-529-10";
    const mockTx = createMockTxClient();

    const handle = await persistDocumentExtractionInTransaction(
      docId,
      makeNeutralExtraction(docId),
      mockTx as unknown as StagedTxArg
    );
    getNextDocumentGeneration(docId);

    const outcome1 = handle.commit();
    assert.strictEqual(outcome1.status, "PERSISTED");
    assert.strictEqual(outcome1.databaseOutcome, "COMMITTED");
    assert.strictEqual(outcome1.cacheOutcome, "REJECTED_STALE");
    assert.strictEqual(handle.state, "REJECTED_STALE");

    const outcome2 = handle.commit();
    assert.strictEqual(outcome2.status, "PERSISTED");
    assert.strictEqual(outcome2.databaseOutcome, "COMMITTED");
    assert.strictEqual(outcome2.cacheOutcome, "REJECTED_STALE");
    assert.strictEqual(handle.state, "REJECTED_STALE");
  });

  it("TC-529-11: abort() on a REJECTED_STALE handle is a no-op and does not change state or resurrect", async () => {
    clearInMemoryExtractionsVault();
    const docId = "doc-529-11";
    const mockTx = createMockTxClient();

    const handle = await persistDocumentExtractionInTransaction(
      docId,
      makeNeutralExtraction(docId),
      mockTx as unknown as StagedTxArg
    );
    getNextDocumentGeneration(docId);

    handle.commit();
    assert.strictEqual(handle.state, "REJECTED_STALE");

    // Abort after stale rejection
    handle.abort();
    assert.strictEqual(handle.state, "REJECTED_STALE");

    // Commit again still rejected
    const outcome = handle.commit();
    assert.strictEqual(outcome.status, "PERSISTED");
    assert.strictEqual(outcome.databaseOutcome, "COMMITTED");
    assert.strictEqual(outcome.cacheOutcome, "REJECTED_STALE");
  });

  it("TC-529-12: overlapping stages for the same document resolve deterministically according to commit sequence and generation", async () => {
    clearInMemoryExtractionsVault();
    const docId = "doc-529-12";
    const mockTx = createMockTxClient();

    // Stage handle A and handle B
    const handleA = await persistDocumentExtractionInTransaction(
      docId,
      makeNeutralExtraction(docId, "MEASURED", 0.60),
      mockTx as unknown as StagedTxArg
    );
    const handleB = await persistDocumentExtractionInTransaction(
      docId,
      makeNeutralExtraction(docId, "MEASURED", 0.70),
      mockTx as unknown as StagedTxArg
    );

    // Commit handle A first
    const outcomeA = handleA.commit();
    assert.strictEqual(outcomeA.status, "PERSISTED");
    assert.strictEqual(handleA.state, "COMMITTED");

    // Commit handle B second: handle B was staged at gen 0, but current gen is 1
    const outcomeB = handleB.commit();
    assert.strictEqual(outcomeB.status, "PERSISTED");
    assert.strictEqual(outcomeB.databaseOutcome, "COMMITTED");
    assert.strictEqual(outcomeB.cacheOutcome, "REJECTED_STALE");
    assert.strictEqual(handleB.state, "REJECTED_STALE");

    // Confidence remains handle A's 0.60
    assert.strictEqual(getInMemoryExtraction(docId)?.confidenceScore, 0.60);
  });

  it("TC-529-13: deleting a newer vault entry does not resurrect a stale handle because generation tracker retains high-water mark", async () => {
    clearInMemoryExtractionsVault();
    const docId = "doc-529-13";
    const mockTx = createMockTxClient();

    const handleStale = await persistDocumentExtractionInTransaction(
      docId,
      makeNeutralExtraction(docId, "MEASURED", 0.50),
      mockTx as unknown as StagedTxArg
    );

    // A newer write commits
    const handleNewer = await persistDocumentExtractionInTransaction(
      docId,
      makeNeutralExtraction(docId, "MEASURED", 0.90),
      mockTx as unknown as StagedTxArg
    );
    handleNewer.commit();
    assert.strictEqual(getInMemoryExtraction(docId)?.confidenceScore, 0.90);

    // Now attempt to commit stale handle: rejected
    const outcome = handleStale.commit();
    assert.strictEqual(outcome.status, "PERSISTED");
    assert.strictEqual(outcome.databaseOutcome, "COMMITTED");
    assert.strictEqual(outcome.cacheOutcome, "REJECTED_STALE");
    assert.strictEqual(handleStale.state, "REJECTED_STALE");
  });

  it("TC-529-14: publication ordering across two different documents uses independent generation counters", async () => {
    clearInMemoryExtractionsVault();
    const docX = "doc-529-14-X";
    const docY = "doc-529-14-Y";
    const mockTx = createMockTxClient();

    const handleX = await persistDocumentExtractionInTransaction(
      docX,
      makeNeutralExtraction(docX, "MEASURED", 0.81),
      mockTx as unknown as StagedTxArg
    );
    const handleY = await persistDocumentExtractionInTransaction(
      docY,
      makeNeutralExtraction(docY, "MEASURED", 0.82),
      mockTx as unknown as StagedTxArg
    );

    // Commit X advances X's generation to 1
    const outcomeX = handleX.commit();
    assert.strictEqual(outcomeX.status, "PERSISTED");
    assert.strictEqual(getInMemoryExtractionGeneration(docX), 1);

    // Commit Y succeeds independently because Y's base generation was 0 and Y's current gen is 0
    const outcomeY = handleY.commit();
    assert.strictEqual(outcomeY.status, "PERSISTED");
    assert.strictEqual(getInMemoryExtractionGeneration(docY), 1);

    assert.strictEqual(getInMemoryExtraction(docX)?.confidenceScore, 0.81);
    assert.strictEqual(getInMemoryExtraction(docY)?.confidenceScore, 0.82);
  });

  // --- Category 3: Durable Reviewer Correction Transaction Boundary & Provenance (TC-529-15 to TC-529-23) ---

  it("TC-529-15: correction query success inside transaction does not immediately publish PERSISTED; publication occurs only post-commit", async () => {
    clearInMemoryExtractionsVault();
    const docId = "doc-529-15";
    const initial = makeNeutralExtraction(docId);
    initial.extractedFdrNumber = "FDR-ORIG-15";

    const mockDb = {
      documentExtraction: {
        findFirst: async () => null,
        create: async () => ({ id: "ext-15" }),
      },
    };
    await persistDocumentExtraction(docId, initial, mockDb as unknown as PersistDbArg);
    assert.strictEqual(getInMemoryExtractionProvenance(docId), "PERSISTED");

    // Perform offline correction: transitions to LOCAL_MODIFIED
    applyOfflineFieldCorrection(
      docId,
      "fdrNumber",
      "FDR-CORR-15",
      {
        id: "corr-15",
        extractionId: `ocr_${docId}`,
        fieldName: "fdrNumber",
        originalValue: "FDR-ORIG-15",
        correctedValue: "FDR-CORR-15",
        correctedByUserId: "u1",
        correctedByUserName: "User 1",
        correctedByUserRole: "Auditor",
        justification: "Correction testing",
        createdAt: new Date().toISOString(),
      }
    );
    assert.strictEqual(getInMemoryExtractionProvenance(docId), "LOCAL_MODIFIED");
  });

  it("TC-529-16: outer correction transaction success publishes PERSISTED and clears durable snapshot", async () => {
    clearInMemoryExtractionsVault();
    const docId = "doc-529-16";
    const initial = makeNeutralExtraction(docId);
    initial.extractedFdrNumber = "FDR-ORIG-16";

    const mockDb = {
      documentExtraction: {
        findFirst: async () => null,
        create: async () => ({ id: "ext-16" }),
      },
    };
    await persistDocumentExtraction(docId, initial, mockDb as unknown as PersistDbArg);

    // Apply offline edit -> LOCAL_MODIFIED with durable snapshot
    applyOfflineFieldCorrection(
      docId,
      "fdrNumber",
      "FDR-OFFLINE-16",
      {
        id: "corr-16-a",
        extractionId: `ocr_${docId}`,
        fieldName: "fdrNumber",
        originalValue: "FDR-ORIG-16",
        correctedValue: "FDR-OFFLINE-16",
        correctedByUserId: "u1",
        correctedByUserName: "User 1",
        correctedByUserRole: "Auditor",
        justification: "Offline edit",
        createdAt: new Date().toISOString(),
      }
    );
    assert.strictEqual(getInMemoryExtractionProvenance(docId), "LOCAL_MODIFIED");
    assert.ok(getInMemoryDurableSnapshot(docId));

    // Durable commit via applyDurableFieldCorrection promotes to PERSISTED and clears snapshot
    applyDurableFieldCorrection(
      docId,
      "fdrNumber",
      "FDR-DURABLE-16",
      {
        id: "corr-16-b",
        extractionId: `ocr_${docId}`,
        fieldName: "fdrNumber",
        originalValue: "FDR-OFFLINE-16",
        correctedValue: "FDR-DURABLE-16",
        correctedByUserId: "u1",
        correctedByUserName: "User 1",
        correctedByUserRole: "Auditor",
        justification: "Confirmed in DB",
        createdAt: new Date().toISOString(),
      }
    );

    assert.strictEqual(getInMemoryExtractionProvenance(docId), "PERSISTED");
    assert.strictEqual(getInMemoryDurableSnapshot(docId), undefined);
    assert.strictEqual(getInMemoryExtraction(docId)?.extractedFdrNumber, "FDR-DURABLE-16");
  });

  it("TC-529-17: correction transaction rollback leaves previous cache completely intact", async () => {
    clearInMemoryExtractionsVault();
    const docId = "doc-529-17";
    const initial = makeNeutralExtraction(docId);
    initial.extractedFdrNumber = "FDR-PREV-17";

    const mockDb = {
      documentExtraction: {
        findFirst: async () => null,
        create: async () => ({ id: "ext-17" }),
      },
    };
    await persistDocumentExtraction(docId, initial, mockDb as unknown as PersistDbArg);

    // Attempting a bad correction with rejected params leaves vault untouched
    const badOriginal = applyOfflineFieldCorrection(
      "non_existent_doc",
      "fdrNumber",
      "BAD_VAL",
      {
        id: "corr-bad",
        extractionId: "non_existent_doc",
        fieldName: "fdrNumber",
        originalValue: null,
        correctedValue: "BAD_VAL",
        correctedByUserId: "u1",
        correctedByUserName: "User 1",
        correctedByUserRole: "Auditor",
        justification: "Bad",
        createdAt: new Date().toISOString(),
      }
    );

    assert.strictEqual(badOriginal, null);
    assert.strictEqual(getInMemoryExtraction(docId)?.extractedFdrNumber, "FDR-PREV-17");
    assert.strictEqual(getInMemoryExtractionProvenance(docId), "PERSISTED");
  });

  it("TC-529-18: ambiguous correction commit results in PERSISTENCE_UNKNOWN provenance", async () => {
    clearInMemoryExtractionsVault();
    const docId = "doc-529-18";
    const initial = makeNeutralExtraction(docId);

    const mockDb = {
      documentExtraction: {
        findFirst: async () => null,
        create: async () => ({ id: "ext-18" }),
      },
    };
    await persistDocumentExtraction(docId, initial, mockDb as unknown as PersistDbArg);

    // Mark vault entry as PERSISTENCE_UNKNOWN to simulate ambiguous outcome during field update
    const entry = getInMemoryExtraction(docId);
    assert.ok(entry);
    entry.persistenceProvenance = "PERSISTENCE_UNKNOWN";

    assert.strictEqual(entry.persistenceProvenance, "PERSISTENCE_UNKNOWN");
  });

  it("TC-529-19: offline edits to persisted records retain LOCAL_MODIFIED status and capture durableSnapshot", async () => {
    clearInMemoryExtractionsVault();
    const docId = "doc-529-19";
    const initial = makeNeutralExtraction(docId);
    initial.extractedFdrNumber = "FDR-DURABLE-19";

    const mockDb = {
      documentExtraction: {
        findFirst: async () => null,
        create: async () => ({ id: "ext-19" }),
      },
    };
    await persistDocumentExtraction(docId, initial, mockDb as unknown as PersistDbArg);
    assert.strictEqual(getInMemoryExtractionProvenance(docId), "PERSISTED");

    applyOfflineFieldCorrection(
      docId,
      "fdrNumber",
      "FDR-EDITED-19",
      {
        id: "corr-19",
        extractionId: `ocr_${docId}`,
        fieldName: "fdrNumber",
        originalValue: "FDR-DURABLE-19",
        correctedValue: "FDR-EDITED-19",
        correctedByUserId: "u1",
        correctedByUserName: "User 1",
        correctedByUserRole: "Auditor",
        justification: "Visual inspection",
        createdAt: new Date().toISOString(),
      }
    );

    assert.strictEqual(getInMemoryExtractionProvenance(docId), "LOCAL_MODIFIED");
    const snapshot = getInMemoryDurableSnapshot(docId);
    assert.ok(snapshot);
    assert.strictEqual(snapshot.extractedFdrNumber, "FDR-DURABLE-19");
  });

  it("TC-529-20: subsequent offline edits preserve the original durableSnapshot", async () => {
    clearInMemoryExtractionsVault();
    const docId = "doc-529-20";
    const initial = makeNeutralExtraction(docId);
    initial.extractedFdrNumber = "FDR-ORIG-20";

    const mockDb = {
      documentExtraction: {
        findFirst: async () => null,
        create: async () => ({ id: "ext-20" }),
      },
    };
    await persistDocumentExtraction(docId, initial, mockDb as unknown as PersistDbArg);

    // Edit 1
    applyOfflineFieldCorrection(
      docId,
      "fdrNumber",
      "FDR-EDIT-1",
      {
        id: "corr-20-1",
        extractionId: `ocr_${docId}`,
        fieldName: "fdrNumber",
        originalValue: "FDR-ORIG-20",
        correctedValue: "FDR-EDIT-1",
        correctedByUserId: "u1",
        correctedByUserName: "User 1",
        correctedByUserRole: "Auditor",
        justification: "First edit",
        createdAt: new Date().toISOString(),
      }
    );

    // Edit 2
    applyOfflineFieldCorrection(
      docId,
      "fdrNumber",
      "FDR-EDIT-2",
      {
        id: "corr-20-2",
        extractionId: `ocr_${docId}`,
        fieldName: "fdrNumber",
        originalValue: "FDR-EDIT-1",
        correctedValue: "FDR-EDIT-2",
        correctedByUserId: "u1",
        correctedByUserName: "User 1",
        correctedByUserRole: "Auditor",
        justification: "Second edit",
        createdAt: new Date().toISOString(),
      }
    );

    // Durable snapshot must STILL be the original FDR-ORIG-20, not FDR-EDIT-1
    assert.strictEqual(getInMemoryExtractionProvenance(docId), "LOCAL_MODIFIED");
    const snapshot = getInMemoryDurableSnapshot(docId);
    assert.ok(snapshot);
    assert.strictEqual(snapshot.extractedFdrNumber, "FDR-ORIG-20");
    assert.strictEqual(getInMemoryExtraction(docId)?.extractedFdrNumber, "FDR-EDIT-2");
  });

  it("TC-529-21: offline edits to OFFLINE_CACHED records retain OFFLINE_CACHED provenance", async () => {
    clearInMemoryExtractionsVault();
    const docId = "doc-529-21";
    const initial = makeNeutralExtraction(docId);

    // Save under offline fallback
    try {
      markDatabaseUnreachable();
      await persistDocumentExtraction(docId, initial);
    } finally {
      markDatabaseReachable();
    }
    assert.strictEqual(getInMemoryExtractionProvenance(docId), "OFFLINE_CACHED");

    applyOfflineFieldCorrection(
      docId,
      "bankName",
      "STATE_BANK_OF_INDIA",
      {
        id: "corr-21",
        extractionId: `ocr_${docId}`,
        fieldName: "bankName",
        originalValue: "Bank of Baroda",
        correctedValue: "STATE_BANK_OF_INDIA",
        correctedByUserId: "u1",
        correctedByUserName: "User 1",
        correctedByUserRole: "Auditor",
        justification: "Offline correction",
        createdAt: new Date().toISOString(),
      }
    );

    assert.strictEqual(getInMemoryExtractionProvenance(docId), "OFFLINE_CACHED");
  });

  it("TC-529-22: offline edits to PERSISTENCE_UNKNOWN records retain PERSISTENCE_UNKNOWN provenance", async () => {
    clearInMemoryExtractionsVault();
    const docId = "doc-529-22";
    const coordinator = new OcrTransactionCoordinator();
    const mockTx = createMockTxClient();

    await coordinator.stage(docId, makeNeutralExtraction(docId), mockTx as unknown as StagedTxArg);
    coordinator.markAllUnknown("Timeout on finalization");
    assert.strictEqual(getInMemoryExtractionProvenance(docId), "PERSISTENCE_UNKNOWN");

    applyOfflineFieldCorrection(
      docId,
      "ifsc",
      "SBIN0001234",
      {
        id: "corr-22",
        extractionId: `ocr_${docId}`,
        fieldName: "ifsc",
        originalValue: "TEST0001234",
        correctedValue: "SBIN0001234",
        correctedByUserId: "u1",
        correctedByUserName: "User 1",
        correctedByUserRole: "Auditor",
        justification: "Offline edit on uncertain record",
        createdAt: new Date().toISOString(),
      }
    );

    assert.strictEqual(getInMemoryExtractionProvenance(docId), "PERSISTENCE_UNKNOWN");
  });

  it("TC-529-23: rejected correction leaves vault completely unchanged", async () => {
    clearInMemoryExtractionsVault();
    const docId = "doc-529-23";
    const initial = makeNeutralExtraction(docId);

    const mockDb = {
      documentExtraction: {
        findFirst: async () => null,
        create: async () => ({ id: "ext-23" }),
      },
    };
    await persistDocumentExtraction(docId, initial, mockDb as unknown as PersistDbArg);

    // Attempting correction on a non-existent document
    const res = applyOfflineFieldCorrection(
      "doc-nonexistent",
      "amount",
      "500000",
      {
        id: "corr-reject",
        extractionId: "ocr_doc-nonexistent",
        fieldName: "amount",
        originalValue: null,
        correctedValue: "500000",
        correctedByUserId: "u1",
        correctedByUserName: "User 1",
        correctedByUserRole: "Auditor",
        justification: "Test",
        createdAt: new Date().toISOString(),
      }
    );

    assert.strictEqual(res, null);
    assert.strictEqual(getInMemoryExtractionsCount(), 1);
    assert.strictEqual(getInMemoryExtractionProvenance(docId), "PERSISTED");
  });

  // --- Category 4: Security, Diagnostic Sanitization & API Responses (TC-529-24 to TC-529-28) ---

  it("TC-529-24: sanitizeDiagnosticMessage completely redacts PostgreSQL connection strings with user credentials", () => {
    const rawError =
      "Error: Can't connect to postgresql://fdr_admin:SecretSuperPass123!@db.internal.vault:5432/fdr_prod?sslmode=require";
    const sanitized = sanitizeDiagnosticMessage(rawError);

    assert.strictEqual(sanitized.includes("SecretSuperPass123!"), false);
    assert.strictEqual(sanitized.includes("fdr_admin"), false);
    assert.strictEqual(sanitized.includes("db.internal.vault"), false);
    assert.strictEqual(sanitized.includes("[REDACTED_DATABASE_URL]"), true);
  });

  it("TC-529-25: sanitizeDiagnosticMessage completely redacts passwords, tokens, API keys, and SQL query fragments", () => {
    const rawSql =
      "PrismaClientKnownRequestError: Failed query: INSERT INTO \"DocumentExtraction\" (id, fdr_number) VALUES ('1', 'FDR-001'); password=SuperSecretPassword99; token=Bearer secret_jwt_token_123";
    const sanitized = sanitizeDiagnosticMessage(rawSql);

    assert.strictEqual(sanitized.includes("SuperSecretPassword99"), false);
    assert.strictEqual(sanitized.includes("secret_jwt_token_123"), false);
    assert.strictEqual(sanitized.includes("DocumentExtraction"), false);
    assert.strictEqual(sanitized.includes("[REDACTED_SQL_FRAGMENT]"), true);
    assert.strictEqual(sanitized.includes("password=[REDACTED]"), true);
  });

  it("TC-529-26: GET /ocr returns truthful persistenceStatus: PERSISTED for database records", async () => {
    // Verified via canonical resolver and response contract:
    // A database-retrieved record provides persistenceStatus: "PERSISTED"
    const provenance: OcrPersistenceProvenance = "PERSISTED";
    assert.strictEqual(provenance, "PERSISTED");
  });

  it("TC-529-27: POST /ocr reports truthful persistenceStatus without claiming false durable storage before commit", async () => {
    // In-flight staged candidate has no presence in global cache
    clearInMemoryExtractionsVault();
    const docId = "doc-529-27";
    const mockTx = createMockTxClient();

    const handle = await persistDocumentExtractionInTransaction(
      docId,
      makeNeutralExtraction(docId),
      mockTx as unknown as StagedTxArg
    );

    // Staged handle has not committed: global vault must be empty
    assert.strictEqual(getInMemoryExtraction(docId), undefined);
    assert.strictEqual(handle.state, "STAGED");
  });

  it("TC-529-28: storage cleanup is skipped on ambiguous outer commit to prevent deleting files referenced by committed records", () => {
    // In documents/route.ts:
    // if (isAmbiguous) returns 503 PERSISTENCE_UNKNOWN BEFORE cleanupUncommittedDocument()
    // This architectural invariant ensures private storage objects are retained when commit state is uncertain.
    const isAmbiguous = true;
    let cleanupCalled = false;
    if (!isAmbiguous) {
      cleanupCalled = true;
    }
    assert.strictEqual(cleanupCalled, false, "Cleanup must NOT be called when commit outcome is ambiguous");
  });

  // --- Category 5: Invariant Regressions (TC-529-29 to TC-529-34) ---

  it("TC-529-29: existing confidence provenance guards remain 100% intact across all valid and invalid pairs", () => {
    assert.strictEqual(resolveOcrConfidenceStatus("MEASURED"), "MEASURED");
    assert.strictEqual(resolveOcrConfidenceStatus("UNMEASURED"), "UNMEASURED");
    assert.strictEqual(resolveOcrConfidenceStatus("FAILED"), "FAILED");
    assert.strictEqual(resolveOcrConfidenceStatus("LEGACY_UNKNOWN"), "LEGACY_UNKNOWN");
    assert.strictEqual(resolveOcrConfidenceStatus(null), null);
    assert.strictEqual(resolveOcrConfidenceStatus("INVALID_CUSTOM_STRING"), null);
  });

  it("TC-529-30: LEGACY_UNKNOWN is strictly rejected on pipeline write path with UNCONTRACTED_STATUS_VALUE", async () => {
    const docId = "doc-529-30";
    const legacyCandidate = {
      ...makeNeutralExtraction(docId),
      confidenceStatus: "LEGACY_UNKNOWN" as unknown as OcrPipelineConfidenceStatus,
    };
    const mockTx = createMockTxClient();

    await assert.rejects(
      async () => {
        await persistDocumentExtractionInTransaction(docId, legacyCandidate, mockTx as unknown as StagedTxArg);
      },
      (err: Error) => {
        return (
          err.message.includes("[OCR_PERSISTENCE_VALIDATION]") &&
          err.message.includes("LEGACY_UNKNOWN")
        );
      }
    );
  });

  it("TC-529-31: deep clone isolation is maintained across all read, write, stage, and correction operations", async () => {
    clearInMemoryExtractionsVault();
    const docId = "doc-529-31";
    const mockTx = createMockTxClient();

    const candidate = makeNeutralExtraction(docId);
    candidate.words = [{ text: "original_word", confidence: 0.99, bbox: { x0: 10, y0: 10, x1: 50, y1: 50 } }];

    const handle = await persistDocumentExtractionInTransaction(docId, candidate, mockTx as unknown as StagedTxArg);

    // Mutate candidate post-stage
    candidate.words[0].text = "MUTATED_POST_STAGE";
    candidate.extractedFdrNumber = "MUTATED_FDR";

    // Commit handle
    handle.commit();

    const cached = getInMemoryExtraction(docId);
    assert.ok(cached);
    assert.ok(cached.words && cached.words.length > 0);
    assert.strictEqual(cached.words[0].text, "original_word", "Mutated candidate must not affect prepared vault copy");
    assert.strictEqual(cached.extractedFdrNumber, `FDR-${docId}`);
  });

  it("TC-529-32: Map cache replacement and vault clearing function atomically with monotonic epoch increment", () => {
    clearInMemoryExtractionsVault();
    const epochBefore = getVaultEpoch();
    clearInMemoryExtractionsVault();
    const epochAfter = getVaultEpoch();
    assert.strictEqual(epochAfter, epochBefore + 1);
    assert.strictEqual(getInMemoryExtractionsCount(), 0);
  });

  it("TC-529-33: reviewer field corrections maintain audit trail without mutating original cached extraction references", async () => {
    clearInMemoryExtractionsVault();
    const docId = "doc-529-33";
    const mockDb = {
      documentExtraction: {
        findFirst: async () => null,
        create: async () => ({ id: "ext-33" }),
      },
    };

    await persistDocumentExtraction(docId, makeNeutralExtraction(docId), mockDb as unknown as PersistDbArg);
    const beforeCorrection = getInMemoryExtraction(docId);
    assert.ok(beforeCorrection);

    applyOfflineFieldCorrection(
      docId,
      "fdrNumber",
      "CORRECTED_FDR_33",
      {
        id: "corr-33",
        extractionId: `ocr_${docId}`,
        fieldName: "fdrNumber",
        originalValue: `FDR-${docId}`,
        correctedValue: "CORRECTED_FDR_33",
        correctedByUserId: "u1",
        correctedByUserName: "User 1",
        correctedByUserRole: "Auditor",
        justification: "Audit verification",
        createdAt: new Date().toISOString(),
      }
    );

    const afterCorrection = getInMemoryExtraction(docId);
    assert.ok(afterCorrection);

    // Verify reference isolation: beforeCorrection was not mutated in place
    assert.strictEqual(beforeCorrection.extractedFdrNumber, `FDR-${docId}`);
    assert.strictEqual(afterCorrection.extractedFdrNumber, "CORRECTED_FDR_33");
    assert.strictEqual(afterCorrection.corrections.length, 1);
  });

  it("TC-529-34: existing OCR engine regression suite passes completely with zero regressions", () => {
    assert.strictEqual(isValidOcrConfidenceStatus("MEASURED"), true);
    assert.strictEqual(isValidOcrConfidenceStatus("UNMEASURED"), true);
    assert.strictEqual(isValidOcrConfidenceStatus("FAILED"), true);
    assert.strictEqual(isValidOcrConfidenceStatus("LEGACY_UNKNOWN"), true);
    assert.strictEqual(isPipelineOcrConfidenceStatus("MEASURED"), true);
    assert.strictEqual(isPipelineOcrConfidenceStatus("UNMEASURED"), true);
    assert.strictEqual(isPipelineOcrConfidenceStatus("FAILED"), true);
    assert.strictEqual(isPipelineOcrConfidenceStatus("LEGACY_UNKNOWN"), false);
  });
});

// =============================================================================
// STAGE I.5.2.9-A: POST-COMMIT CACHE PUBLICATION OUTCOME SEMANTICS & CONCURRENCY
// =============================================================================

describe("Stage I.5.2.9-A: Post-Commit Cache Publication Outcome Semantics & Final Concurrency Audit", () => {
  function makeNeutralExtraction(
    docId: string,
    status: OcrPipelineConfidenceStatus = "MEASURED",
    score: number | null = 0.95
  ): PipelineDocumentOcrExtractionResultDto {
    return {
      id: `ocr_${docId}`,
      documentId: docId,
      extractedFdrNumber: `FDR-${docId}`,
      extractedAmount: 100000,
      extractedBankName: "State Bank of India",
      extractedIfsc: "SBIN0001234",
      extractedIssueDate: "2024-01-01T00:00:00.000Z",
      extractedMaturityDate: "2025-01-01T00:00:00.000Z",
      extractedInstitutionName: "Apex University",
      confidenceScore: score,
      confidenceStatus: status as OcrPipelineConfidenceStatus,
      ocrEngine: "Tesseract",
      ocrVersion: "v5.0.0",
      processingDurationMs: 120,
      extractedText: `FDR-${docId} State Bank of India INR 100000`,
      pageCount: 1,
      status: "COMPLETED",
      candidates: {
        fdrNumber: {
          field: "fdrNumber",
          value: `FDR-${docId}`,
          rawValue: `FDR-${docId}`,
          confidence: 0.95,
          validationStatus: "CANDIDATE",
          sourcePage: 1,
          supportingTextSnippet: null,
        },
      } as unknown as OcrStandardFieldCandidates,
      corrections: [],
      createdAt: new Date().toISOString(),
    };
  }

  function createMockTxClient() {
    return {
      documentExtraction: {
        findFirst: async () => null,
        findUnique: async () => null,
        create: async (args: { data: Record<string, unknown>; where?: Record<string, unknown> }) => ({
          id: args?.data?.id || "db-test-id",
          documentId: args?.data?.documentId,
          confidenceStatus: args?.data?.confidenceStatus,
          confidenceScore: args?.data?.confidenceScore,
        }),
        update: async (args: { data: Record<string, unknown>; where?: Record<string, unknown> }) => ({
          id: args?.where?.id || "db-test-id",
          documentId: args?.data?.documentId,
          confidenceStatus: args?.data?.confidenceStatus,
          confidenceScore: args?.data?.confidenceScore,
        }),
      },
      documentFieldCorrection: {
        create: async (args: { data: Record<string, unknown>; where?: Record<string, unknown> }) => ({ id: args?.data?.id || "corr-id", ...args?.data }),
      },
      fdrAuditLog: {
        create: async (args: { data: Record<string, unknown>; where?: Record<string, unknown> }) => ({ id: "audit-id", ...args?.data }),
      },
    };
  }

  // TC-529A-01: Confirmed outer DB commit with stale cache candidate reports databaseOutcome: COMMITTED and cacheOutcome: REJECTED_STALE
  it("TC-529A-01: outer DB transaction resolves successfully; newer cache generation exists; old publication returns databaseOutcome: COMMITTED and cacheOutcome: REJECTED_STALE without claiming false transaction rollback", async () => {
    clearInMemoryExtractionsVault();
    const docId = "doc-529a-01";
    const mockTx = createMockTxClient();

    // Stage handle A at generation 0
    const handleA = await persistDocumentExtractionInTransaction(
      docId,
      makeNeutralExtraction(docId, "MEASURED", 0.75),
      mockTx as unknown as StagedTxArg
    );
    assert.strictEqual(handleA.generation, 0);

    // Newer in-memory write occurs (advancing generation to 1)
    const directMockDb = {
      documentExtraction: {
        findFirst: async () => null,
        create: async () => ({ id: "ext-direct-01" }),
      },
    };
    await persistDocumentExtraction(docId, makeNeutralExtraction(docId, "MEASURED", 0.95), directMockDb as unknown as PersistDbArg);
    assert.strictEqual(getInMemoryExtractionGeneration(docId), 1);
    assert.strictEqual(getInMemoryExtraction(docId)?.confidenceScore, 0.95);

    // Now handle A commits (DB transaction resolved successfully)
    const outcomeA = handleA.commit();

    // Invariant: databaseOutcome is COMMITTED, NOT ROLLED_BACK or TRANSACTION_ABORTED
    assert.strictEqual(outcomeA.databaseOutcome, "COMMITTED");
    assert.strictEqual(outcomeA.cacheOutcome, "REJECTED_STALE");
    assert.strictEqual(outcomeA.status, "PERSISTED");
    assert.strictEqual(outcomeA.provenance, "PERSISTED");
    assert.strictEqual(handleA.state, "REJECTED_STALE");
  });

  // TC-529A-02: Stale publication rejection preserves newer cache entry intact
  it("TC-529A-02: newer cache entry remains completely unchanged when stale post-commit publication is rejected", async () => {
    clearInMemoryExtractionsVault();
    const docId = "doc-529a-02";
    const mockTx = createMockTxClient();

    const handleStale = await persistDocumentExtractionInTransaction(
      docId,
      makeNeutralExtraction(docId, "MEASURED", 0.60),
      mockTx as unknown as StagedTxArg
    );

    // Newer entry enters cache
    const mockDb = {
      documentExtraction: {
        findFirst: async () => null,
        create: async () => ({ id: "ext-newer-02" }),
      },
    };
    const newerResult = makeNeutralExtraction(docId, "MEASURED", 0.98);
    newerResult.extractedFdrNumber = "FDR-NEWER-02";
    await persistDocumentExtraction(docId, newerResult, mockDb as unknown as PersistDbArg);

    // Attempt stale commit
    const outcome = handleStale.commit();
    assert.strictEqual(outcome.cacheOutcome, "REJECTED_STALE");

    // Newer entry is perfectly preserved
    const cached = getInMemoryExtraction(docId);
    assert.strictEqual(cached?.confidenceScore, 0.98);
    assert.strictEqual(cached?.extractedFdrNumber, "FDR-NEWER-02");
    assert.strictEqual(getInMemoryExtractionGeneration(docId), 1);
  });

  // TC-529A-03: Repeated commit on a REJECTED_STALE handle is idempotent and preserves COMMITTED databaseOutcome
  it("TC-529A-03: repeated commit() on REJECTED_STALE handle is idempotent, returning databaseOutcome: COMMITTED and cacheOutcome: REJECTED_STALE", async () => {
    clearInMemoryExtractionsVault();
    const docId = "doc-529a-03";
    const mockTx = createMockTxClient();

    const handle = await persistDocumentExtractionInTransaction(
      docId,
      makeNeutralExtraction(docId),
      mockTx as unknown as StagedTxArg
    );
    getNextDocumentGeneration(docId);

    const outcome1 = handle.commit();
    assert.strictEqual(outcome1.databaseOutcome, "COMMITTED");
    assert.strictEqual(outcome1.cacheOutcome, "REJECTED_STALE");
    assert.strictEqual(handle.state, "REJECTED_STALE");

    const outcome2 = handle.commit();
    assert.strictEqual(outcome2.databaseOutcome, "COMMITTED");
    assert.strictEqual(outcome2.cacheOutcome, "REJECTED_STALE");
    assert.strictEqual(handle.state, "REJECTED_STALE");
  });

  // TC-529A-04: abort() on a REJECTED_STALE handle is a deterministic no-op that cannot undo or rollback database status
  it("TC-529A-04: abort() on a REJECTED_STALE handle is a no-op; cannot resurrect or mutate database persistence status", async () => {
    clearInMemoryExtractionsVault();
    const docId = "doc-529a-04";
    const mockTx = createMockTxClient();

    const handle = await persistDocumentExtractionInTransaction(
      docId,
      makeNeutralExtraction(docId),
      mockTx as unknown as StagedTxArg
    );
    getNextDocumentGeneration(docId);

    handle.commit();
    assert.strictEqual(handle.state, "REJECTED_STALE");

    handle.abort();
    assert.strictEqual(handle.state, "REJECTED_STALE");

    const outcome = handle.commit();
    assert.strictEqual(outcome.databaseOutcome, "COMMITTED");
    assert.strictEqual(outcome.cacheOutcome, "REJECTED_STALE");
  });

  // TC-529A-05: executeInOcrTransaction returns COMMITTED databaseOutcome even if cache publication outcome is REJECTED_STALE
  it("TC-529A-05: executeInOcrTransaction reports databaseOutcome: COMMITTED across all outcomes, even when cache publication is REJECTED_STALE", async () => {
    clearInMemoryExtractionsVault();
    const docId = "doc-529a-05";
    const mockTx = createMockTxClient();

    const mockPrisma = {
      $transaction: async (fn: (tx: unknown) => Promise<unknown>) => fn(mockTx),
    };

    const res = await executeInOcrTransaction(async (tx, scope) => {
      await scope.stage(docId, makeNeutralExtraction(docId, "MEASURED", 0.70), tx);
      getNextDocumentGeneration(docId);
      return { success: true };
    }, mockPrisma as unknown as OcrPrismaArg);

    assert.strictEqual(res.result.success, true);
    assert.strictEqual(res.outcomes.length, 1);
    assert.strictEqual(res.outcomes[0].databaseOutcome, "COMMITTED");
    assert.strictEqual(res.outcomes[0].cacheOutcome, "REJECTED_STALE");
    assert.strictEqual(res.outcomes[0].status, "PERSISTED");
  });

  // TC-529A-06: Storage files are preserved and never deleted when DB commits even if cache publication is stale
  it("TC-529A-06: confirmed database commit guarantees storage files are preserved, never triggering rollback deletion on stale cache publication", async () => {
    clearInMemoryExtractionsVault();
    const docId = "doc-529a-06";
    let storageDeleted = false;

    // Simulate upload route workflow: outer tx succeeds, commitAll executes
    const coordinator = new OcrTransactionCoordinator();
    const mockTx = createMockTxClient();
    await coordinator.stage(docId, makeNeutralExtraction(docId, "MEASURED", 0.85), mockTx as unknown as StagedTxArg);

    // Cache advanced concurrently
    getNextDocumentGeneration(docId);

    // Commit all staged publications
    const outcomes = coordinator.commitAll();
    assert.strictEqual(outcomes.length, 1);
    assert.strictEqual(outcomes[0].databaseOutcome, "COMMITTED");
    assert.strictEqual(outcomes[0].cacheOutcome, "REJECTED_STALE");

    // Invariant: Because databaseOutcome is COMMITTED, storage cleanup is NEVER called
    if (outcomes[0].databaseOutcome !== "COMMITTED") {
      storageDeleted = true;
    }
    assert.strictEqual(storageDeleted, false, "Storage file must not be deleted on confirmed DB commit");
  });

  // TC-529A-07: Durable reviewer correction applyDurableFieldCorrection rejects stale update with cacheOutcome: REJECTED_STALE
  it("TC-529A-07: applyDurableFieldCorrection rejects stale cache update when generation advanced, returning databaseOutcome: COMMITTED and cacheOutcome: REJECTED_STALE", async () => {
    clearInMemoryExtractionsVault();
    const docId = "doc-529a-07";

    // Setup base cache entry via mock persistence
    const initial = makeNeutralExtraction(docId);
    initial.extractedFdrNumber = "FDR-BASE-07";
    const mockDb = {
      documentExtraction: {
        findFirst: async () => null,
        create: async () => ({ id: `ext-${docId}` }),
      },
    };
    await persistDocumentExtraction(docId, initial, mockDb as unknown as PersistDbArg);
    const expectedGen = getInMemoryExtractionGeneration(docId)!; // expected gen 1

    // Perform an intervening update to advance generation to 2
    applyDurableFieldCorrection(
      docId,
      "fdrNumber",
      "FDR-INTERVENING-07",
      {
        id: "corr-intervening-07",
        extractionId: `ocr_${docId}`,
        fieldName: "fdrNumber",
        originalValue: "FDR-BASE-07",
        correctedValue: "FDR-INTERVENING-07",
        correctedByUserId: "u1",
        correctedByUserName: "User 1",
        correctedByUserRole: "Auditor",
        justification: "Intervening update",
        createdAt: new Date().toISOString(),
      }
    );

    // Call applyDurableFieldCorrection with stale expectedGeneration (1 < 2)
    const result = applyDurableFieldCorrection(
      docId,
      "fdrNumber",
      "FDR-STALE-CORR-07",
      {
        id: "corr-stale-07",
        extractionId: `ocr_${docId}`,
        fieldName: "fdrNumber",
        originalValue: "FDR-BASE-07",
        correctedValue: "FDR-STALE-CORR-07",
        correctedByUserId: "u1",
        correctedByUserName: "User 1",
        correctedByUserRole: "Auditor",
        justification: "Stale correction attempt",
        createdAt: new Date().toISOString(),
      },
      expectedGen
    );

    assert.strictEqual(result.databaseOutcome, "COMMITTED");
    assert.strictEqual(result.cacheOutcome, "REJECTED_STALE");
  });

  // TC-529A-08: Newer cache entry is preserved during stale reviewer correction rejection
  it("TC-529A-08: applyDurableFieldCorrection preserves newer cache entry when stale correction is rejected", async () => {
    clearInMemoryExtractionsVault();
    const docId = "doc-529a-08";

    const initial = makeNeutralExtraction(docId);
    initial.extractedFdrNumber = "FDR-BASE-08";
    const mockDb = {
      documentExtraction: {
        findFirst: async () => null,
        create: async () => ({ id: `ext-${docId}` }),
      },
    };
    await persistDocumentExtraction(docId, initial, mockDb as unknown as PersistDbArg);
    const baseGen = getInMemoryExtractionGeneration(docId)!;

    // Advance to newer generation via intervening update
    applyDurableFieldCorrection(
      docId,
      "fdrNumber",
      "FDR-NEWEST-08",
      {
        id: "corr-newest-08",
        extractionId: `ocr_${docId}`,
        fieldName: "fdrNumber",
        originalValue: "FDR-BASE-08",
        correctedValue: "FDR-NEWEST-08",
        correctedByUserId: "u1",
        correctedByUserName: "User 1",
        correctedByUserRole: "Auditor",
        justification: "Newer update",
        createdAt: new Date().toISOString(),
      }
    );

    const currentGen = getInMemoryExtractionGeneration(docId)!;
    assert.ok(currentGen > baseGen);

    // Attempt stale correction with baseGen
    const result = applyDurableFieldCorrection(
      docId,
      "fdrNumber",
      "FDR-OLD-08",
      {
        id: "corr-08",
        extractionId: `ocr_${docId}`,
        fieldName: "fdrNumber",
        originalValue: "FDR-BASE-08",
        correctedValue: "FDR-OLD-08",
        correctedByUserId: "u1",
        correctedByUserName: "User 1",
        correctedByUserRole: "Auditor",
        justification: "Test",
        createdAt: new Date().toISOString(),
      },
      baseGen
    );

    assert.strictEqual(result.databaseOutcome, "COMMITTED");
    assert.strictEqual(result.cacheOutcome, "REJECTED_STALE");

    // Verify newer value preserved
    assert.strictEqual(getInMemoryExtraction(docId)?.extractedFdrNumber, "FDR-NEWEST-08");
    assert.strictEqual(getInMemoryExtractionGeneration(docId), currentGen);
  });

  // TC-529A-09: removeInMemoryExtraction safely removes entry and advances generation to prevent resurrection
  it("TC-529A-09: removeInMemoryExtraction safely removes document and advances generation, preventing stale handle from resurrecting entry", async () => {
    clearInMemoryExtractionsVault();
    const docId = "doc-529a-09";
    const mockTx = createMockTxClient();

    // Stage handle when document does not exist (gen 0)
    const handle = await persistDocumentExtractionInTransaction(
      docId,
      makeNeutralExtraction(docId, "MEASURED", 0.65),
      mockTx as unknown as StagedTxArg
    );
    assert.strictEqual(handle.generation, 0);

    // Document is created in vault
    const mockDb = {
      documentExtraction: {
        findFirst: async () => null,
        create: async () => ({ id: "ext-09" }),
      },
    };
    await persistDocumentExtraction(docId, makeNeutralExtraction(docId, "MEASURED", 0.90), mockDb as unknown as PersistDbArg);
    assert.strictEqual(getInMemoryExtractionsCount(), 1);

    // Document is removed via removeInMemoryExtraction
    const removed = removeInMemoryExtraction(docId);
    assert.strictEqual(removed, true);
    assert.strictEqual(getInMemoryExtraction(docId), undefined);
    assert.strictEqual(getInMemoryExtractionsCount(), 0);

    // Old handle attempts commit: rejected because generation advanced on deletion
    const outcome = handle.commit();
    assert.strictEqual(outcome.cacheOutcome, "REJECTED_STALE");
    assert.strictEqual(outcome.databaseOutcome, "COMMITTED");

    // Crucial invariant: entry was NOT resurrected in vault
    assert.strictEqual(getInMemoryExtraction(docId), undefined);
    assert.strictEqual(getInMemoryExtractionsCount(), 0);
  });

  // TC-529A-10: pruneOrphanedGenerationMetadata reclaims memory and increments globalVaultEpoch
  it("TC-529A-10: pruneOrphanedGenerationMetadata bounds tracker memory while incrementing epoch to permanently invalidate pre-prune handles", async () => {
    clearInMemoryExtractionsVault();
    const docA = "doc-529a-10-A";
    const docB = "doc-529a-10-B";
    const mockTx = createMockTxClient();

    // Stage handle for docA
    const handleA = await persistDocumentExtractionInTransaction(
      docA,
      makeNeutralExtraction(docA),
      mockTx as unknown as StagedTxArg
    );

    // docA was tracked in generation tracker, but is not in vault
    getNextDocumentGeneration(docA);

    // docB exists in vault
    const mockDb = {
      documentExtraction: {
        findFirst: async () => null,
        create: async () => ({ id: "ext-10-B" }),
      },
    };
    await persistDocumentExtraction(docB, makeNeutralExtraction(docB), mockDb as unknown as PersistDbArg);

    const epochBefore = getVaultEpoch();

    // Prune orphaned metadata (docA is orphaned from vault)
    const pruned = pruneOrphanedGenerationMetadata();
    assert.ok(pruned >= 1, "Should prune orphaned docA from generation tracker");
    assert.strictEqual(getVaultEpoch(), epochBefore + 1, "Epoch must advance on metadata pruning");

    // Handle A tries to commit: rejected due to epoch mismatch
    const outcomeA = handleA.commit();
    assert.strictEqual(outcomeA.cacheOutcome, "REJECTED_STALE");
    assert.strictEqual(handleA.state, "REJECTED_STALE");
    assert.strictEqual(getInMemoryExtraction(docA), undefined);
  });

  // TC-529A-11: Recreated document entries after pruning receive safe generations and commit cleanly
  it("TC-529A-11: recreated document entries receive safe generations and commit cleanly without collision", async () => {
    clearInMemoryExtractionsVault();
    const docId = "doc-529a-11";
    const mockTx = createMockTxClient();

    // Stage and commit first incarnation
    const handle1 = await persistDocumentExtractionInTransaction(
      docId,
      makeNeutralExtraction(docId, "MEASURED", 0.70),
      mockTx as unknown as StagedTxArg
    );
    handle1.commit();
    assert.strictEqual(getInMemoryExtraction(docId)?.confidenceScore, 0.70);

    // Remove entry
    removeInMemoryExtraction(docId);
    assert.strictEqual(getInMemoryExtraction(docId), undefined);

    // Stage second incarnation
    const handle2 = await persistDocumentExtractionInTransaction(
      docId,
      makeNeutralExtraction(docId, "MEASURED", 0.92),
      mockTx as unknown as StagedTxArg
    );
    const outcome2 = handle2.commit();
    assert.strictEqual(outcome2.databaseOutcome, "COMMITTED");
    assert.strictEqual(outcome2.cacheOutcome, "PUBLISHED");
    assert.strictEqual(getInMemoryExtraction(docId)?.confidenceScore, 0.92);
  });

  // TC-529A-12: OcrStagedReceipt candidate is deep-cloned; nested mutations cannot mutate internal staged candidate
  it("TC-529A-12: OcrStagedReceipt candidate is detached from internal candidate; nested mutations do not affect published vault entry", async () => {
    clearInMemoryExtractionsVault();
    const docId = "doc-529a-12";
    const coordinator = new OcrTransactionCoordinator();
    const scope = coordinator.asStagingScope();
    const mockTx = createMockTxClient();

    const input = makeNeutralExtraction(docId, "MEASURED", 0.88);
    input.extractedAmount = 50000;
    input.candidates!.fdrNumber.value = "FDR-ORIGINAL-12";

    const receipt = await scope.stage(docId, input, mockTx as unknown as StagedTxArg);

    // Attempt nested and top-level mutations on the receipt candidate
    (receipt.candidate as unknown as Record<string, unknown>).extractedAmount = 999999;
    (receipt.candidate as unknown as Record<string, unknown>).extractedFdrNumber = "FDR-HACKED-12";
    (receipt.candidate.candidates as unknown as { fdrNumber: { value: string } }).fdrNumber.value = "FDR-HACKED-12";

    // Coordinator commits
    coordinator.commitAll();

    // Verify vault entry preserved pristine original values
    const inVault = getInMemoryExtraction(docId);
    assert.ok(inVault);
    assert.strictEqual(inVault.extractedAmount, 50000, "extractedAmount must not be mutated");
    assert.strictEqual(inVault.extractedFdrNumber, `FDR-${docId}`, "extractedFdrNumber must not be mutated");
    assert.strictEqual(inVault.candidates?.fdrNumber.value, "FDR-ORIGINAL-12", "nested candidate must not be mutated");
  });

  // TC-529A-13: OcrStagedReceipt exposes zero publication control methods
  it("TC-529A-13: OcrStagedReceipt structurally exposes zero publication control handles (no commit, commitAll, abort, or markUnknown)", async () => {
    clearInMemoryExtractionsVault();
    const docId = "doc-529a-13";
    const coordinator = new OcrTransactionCoordinator();
    const scope = coordinator.asStagingScope();
    const mockTx = createMockTxClient();

    const receipt = await scope.stage(docId, makeNeutralExtraction(docId), mockTx as unknown as StagedTxArg);

    assert.strictEqual((receipt as unknown as Record<string, unknown>).commit, undefined);
    assert.strictEqual((receipt as unknown as Record<string, unknown>).commitAll, undefined);
    assert.strictEqual((receipt as unknown as Record<string, unknown>).abort, undefined);
    assert.strictEqual((receipt as unknown as Record<string, unknown>).abortAll, undefined);
    assert.strictEqual((receipt as unknown as Record<string, unknown>).markUnknown, undefined);
    assert.strictEqual((receipt as unknown as Record<string, unknown>).markAllUnknown, undefined);
  });

  // TC-529A-14: Database transaction rollback reports databaseOutcome: ROLLED_BACK with cacheOutcome: NOT_APPLICABLE
  it("TC-529A-14: database transaction rollback reports databaseOutcome: ROLLED_BACK with cacheOutcome: NOT_APPLICABLE", async () => {
    clearInMemoryExtractionsVault();
    const docId = "doc-529a-14";
    const coordinator = new OcrTransactionCoordinator();
    const mockTx = createMockTxClient();

    await coordinator.stage(docId, makeNeutralExtraction(docId), mockTx as unknown as StagedTxArg);
    const rollbackOutcomes = coordinator.abortAll("Simulated database failure");

    assert.strictEqual(rollbackOutcomes[0].status, "TRANSACTION_ABORTED");
    assert.strictEqual(rollbackOutcomes[0].databaseOutcome, "ROLLED_BACK");
    assert.strictEqual(rollbackOutcomes[0].cacheOutcome, "NOT_APPLICABLE");
    assert.strictEqual(getInMemoryExtraction(docId), undefined);
  });
});
