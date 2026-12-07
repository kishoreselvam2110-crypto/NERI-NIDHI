/**
 * STAGE I.4.2 LIFECYCLE REGRESSION SUITE: Canonical OCR Confidence Status Contract
 *
 * NON-PRODUCTION TEST SENTINEL DECLARATION:
 * All identifiers and mock records in this file (e.g., TEST_SENTINEL_LIFECYCLE_*)
 * are isolated, in-memory synthetic unit fixtures designed strictly to verify the
 * getInstrumentLifecycleDetail() response object mapping. They do NOT contain
 * genuine banking instruments, authentic institutional data, or real bank verification calls.
 *
 * ZERO-PERSISTENCE GUARANTEE:
 * This suite stubs prisma.fdrInstrument.findUnique in memory.
 * NO database connection is initiated, NO records are inserted into PostgreSQL,
 * and live persistence is NOT claimed.
 *
 * Invariants Tested:
 * 1. MEASURED with non-zero score exposes status and numeric score on lifecycle document.
 * 2. MEASURED with 0.0 score preserves MEASURED status and 0.0 score without alteration.
 * 3. UNMEASURED with null score exposes UNMEASURED status with null score.
 * 4. FAILED with null score exposes FAILED status with null score.
 * 5. LEGACY_UNKNOWN with historical 0.0 score exposes LEGACY_UNKNOWN status and 0.0 score.
 * 6. Genuinely null status exposes null without defaulting or fabricating a status.
 * 7. Genuinely null status with 0.0 score preserves null status without inferring LEGACY_UNKNOWN.
 * 8. Unexpected non-null status string is rejected and normalized to null at boundary.
 * 9. Document with zero extraction records exposes null extractedData on lifecycle DTO.
 * 10. Existing lifecycle DTO properties (instrument, predecessor, lineage, documents) remain intact.
 */

import { describe, it, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import prisma from "../../db.ts";
import { getInstrumentLifecycleDetail } from "../lifecycleService.ts";
import type { InstrumentLifecycleDetailDto, OcrConfidenceStatus } from "../types.ts";

describe("Stage I.4.2: Lifecycle Response Mapping — Canonical OCR Confidence Status (Unit Suite)", () => {
  let originalFindUnique: typeof prisma.fdrInstrument.findUnique;

  beforeEach(() => {
    originalFindUnique = prisma.fdrInstrument.findUnique;
  });

  afterEach(() => {
    prisma.fdrInstrument.findUnique = originalFindUnique;
  });

  const BASE_SENTINEL_EXTRACTION = {
    id: "ext-lifecycle-sentinel-001",
    documentId: "doc-lifecycle-sentinel-001",
    extractedFdrNumber: "FDR-SENTINEL-88990",
    extractedAmount: 3500000,
    extractedBankName: "Sentinel Commercial Bank",
    extractedIfsc: "TEST_SENTINEL_IFSC_NON_PROD",
    extractedIssueDate: new Date("2026-01-15T00:00:00.000Z"),
    extractedMaturityDate: new Date("2027-01-15T00:00:00.000Z"),
    extractedInstitutionName: "Sentinel Institutional Authority",
    ocrEngine: "Tesseract.js OCR",
    ocrVersion: "v7.0.0",
    processingDurationMs: 1340,
    status: "COMPLETED",
    rawExtractionJson: null,
    provenanceJson: JSON.stringify({
      fdrNumber: {
        field: "fdrNumber",
        value: "FDR-SENTINEL-88990",
        confidence: 0.96,
        confidenceStatus: "MEASURED",
      },
    }),
    corrections: [
      {
        id: "corr-lifecycle-sentinel-001",
        extractionId: "ext-lifecycle-sentinel-001",
        fieldName: "extractedBankName",
        originalValue: "SCB",
        correctedValue: "Sentinel Commercial Bank",
        correctedByUserId: "usr-auditor-10",
        correctedByUserName: "Sentinel Reviewer",
        correctedByUserRole: "SCRUTINY_OFFICER",
        justification: "Standardized bank title in lifecycle test sentinel",
        createdAt: new Date("2026-01-16T10:00:00.000Z"),
      },
    ],
    createdAt: new Date("2026-01-15T09:00:00.000Z"),
    updatedAt: new Date("2026-01-15T09:00:00.000Z"),
  };

  function buildMockLifecycleInstrument(extractionOverrides: Record<string, unknown> | null) {
    return {
      id: "fdr-lifecycle-sentinel-001",
      institutionId: "inst-sentinel-001",
      institution: {
        id: "inst-sentinel-001",
        name: "Sentinel Institutional Authority",
      },
      fdrNumber: "FDR-SENTINEL-88990",
      bankName: "Sentinel Commercial Bank",
      branchName: "Sentinel City Branch",
      ifscCode: "TEST_SENTINEL_IFSC_NON_PROD",
      amount: 3500000,
      issueDate: new Date("2026-01-15T00:00:00.000Z"),
      maturityDate: new Date("2027-01-15T00:00:00.000Z"),
      tenureMonths: 12,
      interestRate: 6.75,
      jointHolderName: null,
      isLienMarked: true,
      lienConfirmedAt: new Date("2026-01-16T00:00:00.000Z"),
      verificationState: "PENDING_VERIFICATION",
      administrativeState: "SUBMITTED",
      renewalState: "ORIGINAL",
      predecessorId: null,
      predecessor: null,
      replacements: [],
      documents: [
        {
          id: "doc-lifecycle-sentinel-001",
          fdrId: "fdr-lifecycle-sentinel-001",
          documentType: "FDR_RECEIPT",
          fileName: "sentinel_fdr_receipt.pdf",
          fileUrl: "/storage/sentinel/fdr_receipt.pdf",
          fileSizeBytes: 312000,
          mimeType: "application/pdf",
          storageKey: "private/sentinel/receipt.pdf",
          sha256Checksum: "sentinel-hash-lifecycle-receipt-12345",
          uploadedByUserId: "usr-operator-01",
          uploadedByRole: "OPERATOR",
          processingStatus: "COMPLETED",
          isVerified: false,
          verifiedAt: null,
          extractions: extractionOverrides ? [{ ...BASE_SENTINEL_EXTRACTION, ...extractionOverrides }] : [],
          metadata: null,
          barcodes: [],
          elaResult: null,
          layoutFindings: [],
          visualRegions: [],
          createdAt: new Date("2026-01-15T08:30:00.000Z"),
          updatedAt: new Date("2026-01-15T08:30:00.000Z"),
        },
      ],
      verificationEvents: [],
      bankVerifications: [],
      renewalRequests: [],
      releaseRequests: [],
      riskFindings: [],
      auditLogs: [],
      createdAt: new Date("2026-01-15T08:00:00.000Z"),
      updatedAt: new Date("2026-01-15T08:00:00.000Z"),
    };
  }

  // 1. MEASURED with non-zero score
  it("proves lifecycle response exposes MEASURED confidence status alongside numeric score", async () => {
    prisma.fdrInstrument.findUnique = (async () =>
      buildMockLifecycleInstrument({
        confidenceScore: 0.955,
        confidenceStatus: "MEASURED",
      })) as unknown as typeof prisma.fdrInstrument.findUnique;

    const detail: InstrumentLifecycleDetailDto =
      await getInstrumentLifecycleDetail("fdr-lifecycle-sentinel-001");

    assert.ok(detail.documents && detail.documents.length === 1);
    const extraction = detail.documents[0].extractedData;
    assert.ok(extraction);
    assert.strictEqual(extraction.confidenceStatus, "MEASURED");
    assert.strictEqual(extraction.confidenceScore, 0.955);
  });

  // 2. MEASURED with 0.0 score
  it("proves lifecycle response preserves MEASURED status with 0.0 score without coercion", async () => {
    prisma.fdrInstrument.findUnique = (async () =>
      buildMockLifecycleInstrument({
        confidenceScore: 0.0,
        confidenceStatus: "MEASURED",
      })) as unknown as typeof prisma.fdrInstrument.findUnique;

    const detail: InstrumentLifecycleDetailDto =
      await getInstrumentLifecycleDetail("fdr-lifecycle-sentinel-001");

    assert.ok(detail.documents && detail.documents.length === 1);
    const extraction = detail.documents[0].extractedData;
    assert.ok(extraction);
    assert.strictEqual(extraction.confidenceStatus, "MEASURED");
    assert.strictEqual(extraction.confidenceScore, 0.0);
  });

  // 3. UNMEASURED with null score
  it("proves lifecycle response exposes UNMEASURED status with null confidence score", async () => {
    prisma.fdrInstrument.findUnique = (async () =>
      buildMockLifecycleInstrument({
        confidenceScore: null,
        confidenceStatus: "UNMEASURED",
      })) as unknown as typeof prisma.fdrInstrument.findUnique;

    const detail: InstrumentLifecycleDetailDto =
      await getInstrumentLifecycleDetail("fdr-lifecycle-sentinel-001");

    assert.ok(detail.documents && detail.documents.length === 1);
    const extraction = detail.documents[0].extractedData;
    assert.ok(extraction);
    assert.strictEqual(extraction.confidenceStatus, "UNMEASURED");
    assert.strictEqual(extraction.confidenceScore, null);
  });

  // 4. FAILED with null score
  it("proves lifecycle response exposes FAILED status with null confidence score", async () => {
    prisma.fdrInstrument.findUnique = (async () =>
      buildMockLifecycleInstrument({
        confidenceScore: null,
        confidenceStatus: "FAILED",
        status: "FAILED",
      })) as unknown as typeof prisma.fdrInstrument.findUnique;

    const detail: InstrumentLifecycleDetailDto =
      await getInstrumentLifecycleDetail("fdr-lifecycle-sentinel-001");

    assert.ok(detail.documents && detail.documents.length === 1);
    const extraction = detail.documents[0].extractedData;
    assert.ok(extraction);
    assert.strictEqual(extraction.confidenceStatus, "FAILED");
    assert.strictEqual(extraction.confidenceScore, null);
  });

  // 5. LEGACY_UNKNOWN with historical 0.0 score
  it("proves lifecycle response exposes LEGACY_UNKNOWN status preserving historical 0.0 score", async () => {
    prisma.fdrInstrument.findUnique = (async () =>
      buildMockLifecycleInstrument({
        confidenceScore: 0.0,
        confidenceStatus: "LEGACY_UNKNOWN",
      })) as unknown as typeof prisma.fdrInstrument.findUnique;

    const detail: InstrumentLifecycleDetailDto =
      await getInstrumentLifecycleDetail("fdr-lifecycle-sentinel-001");

    assert.ok(detail.documents && detail.documents.length === 1);
    const extraction = detail.documents[0].extractedData;
    assert.ok(extraction);
    assert.strictEqual(extraction.confidenceStatus, "LEGACY_UNKNOWN");
    assert.strictEqual(extraction.confidenceScore, 0.0);
  });

  // 6. Genuinely null status remains null
  it("proves lifecycle response preserves database null confidenceStatus without defaulting", async () => {
    prisma.fdrInstrument.findUnique = (async () =>
      buildMockLifecycleInstrument({
        confidenceScore: null,
        confidenceStatus: null,
      })) as unknown as typeof prisma.fdrInstrument.findUnique;

    const detail: InstrumentLifecycleDetailDto =
      await getInstrumentLifecycleDetail("fdr-lifecycle-sentinel-001");

    assert.ok(detail.documents && detail.documents.length === 1);
    const extraction = detail.documents[0].extractedData;
    assert.ok(extraction);
    assert.strictEqual(extraction.confidenceStatus, null);
    assert.strictEqual(extraction.confidenceScore, null);
  });

  // 7. Null status with 0.0 score retains null status
  it("proves lifecycle response preserves null status with 0.0 score without inferring LEGACY_UNKNOWN", async () => {
    prisma.fdrInstrument.findUnique = (async () =>
      buildMockLifecycleInstrument({
        confidenceScore: 0.0,
        confidenceStatus: null,
      })) as unknown as typeof prisma.fdrInstrument.findUnique;

    const detail: InstrumentLifecycleDetailDto =
      await getInstrumentLifecycleDetail("fdr-lifecycle-sentinel-001");

    assert.ok(detail.documents && detail.documents.length === 1);
    const extraction = detail.documents[0].extractedData;
    assert.ok(extraction);
    assert.strictEqual(
      extraction.confidenceStatus,
      null,
      "A numeric zero must NOT cause unsupported inference of LEGACY_UNKNOWN"
    );
    assert.strictEqual(extraction.confidenceScore, 0.0);
  });

  // 8. Unexpected non-null status string is rejected to null
  it("proves lifecycle response rejects unexpected non-null status and normalizes to null", async () => {
    prisma.fdrInstrument.findUnique = (async () =>
      buildMockLifecycleInstrument({
        confidenceScore: 0.82,
        confidenceStatus: "UNCONTRACTED_CUSTOM_STATUS",
      })) as unknown as typeof prisma.fdrInstrument.findUnique;

    const detail: InstrumentLifecycleDetailDto =
      await getInstrumentLifecycleDetail("fdr-lifecycle-sentinel-001");

    assert.ok(detail.documents && detail.documents.length === 1);
    const extraction = detail.documents[0].extractedData;
    assert.ok(extraction);
    assert.strictEqual(
      extraction.confidenceStatus,
      null,
      "Unexpected non-null status must be rejected to null"
    );
    assert.strictEqual(extraction.confidenceScore, 0.82);
  });

  // 9. Document with zero extractions returns null extractedData
  it("proves lifecycle response handles documents without extractions returning null extractedData", async () => {
    prisma.fdrInstrument.findUnique = (async () =>
      buildMockLifecycleInstrument(null)) as unknown as typeof prisma.fdrInstrument.findUnique;

    const detail: InstrumentLifecycleDetailDto =
      await getInstrumentLifecycleDetail("fdr-lifecycle-sentinel-001");

    assert.ok(detail.documents && detail.documents.length === 1);
    assert.strictEqual(detail.documents[0].extractedData, null);
  });

  // 10. Existing lifecycle fields backwards compatibility
  it("proves lifecycle response preserves all existing document fields and extraction metadata", async () => {
    prisma.fdrInstrument.findUnique = (async () =>
      buildMockLifecycleInstrument({
        confidenceScore: 0.912,
        confidenceStatus: "MEASURED",
      })) as unknown as typeof prisma.fdrInstrument.findUnique;

    const detail: InstrumentLifecycleDetailDto =
      await getInstrumentLifecycleDetail("fdr-lifecycle-sentinel-001");

    // Verify instrument top-level
    assert.strictEqual(detail.instrument.id, "fdr-lifecycle-sentinel-001");
    assert.strictEqual(detail.instrument.fdrNumber, "FDR-SENTINEL-88990");
    assert.strictEqual(detail.instrument.amount, 3500000);

    // Verify document extraction
    const doc = detail.documents[0];
    assert.strictEqual(doc.id, "doc-lifecycle-sentinel-001");
    const extraction = doc.extractedData;
    assert.ok(extraction);
    assert.strictEqual(extraction.id, "ext-lifecycle-sentinel-001");
    assert.strictEqual(extraction.extractedFdrNumber, "FDR-SENTINEL-88990");
    assert.strictEqual(extraction.extractedAmount, 3500000);
    assert.strictEqual(extraction.extractedBankName, "Sentinel Commercial Bank");
    assert.strictEqual(extraction.extractedIfsc, "TEST_SENTINEL_IFSC_NON_PROD");
    assert.strictEqual(extraction.confidenceStatus, "MEASURED");
    assert.strictEqual(extraction.confidenceScore, 0.912);
    assert.strictEqual(extraction.ocrEngine, "Tesseract.js OCR");
    assert.strictEqual(extraction.status, "COMPLETED");

    // Verify reviewer corrections
    assert.ok(Array.isArray(extraction.corrections));
    assert.strictEqual(extraction.corrections.length, 1);
    assert.strictEqual(extraction.corrections[0].id, "corr-lifecycle-sentinel-001");
    assert.strictEqual(extraction.corrections[0].correctedValue, "Sentinel Commercial Bank");
  });
});
