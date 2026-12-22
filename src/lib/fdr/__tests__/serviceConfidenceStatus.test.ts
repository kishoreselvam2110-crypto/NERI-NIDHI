/**
 * STAGE I.4.2 SERVICE REGRESSION SUITE: Canonical OCR Confidence Status Contract
 *
 * NON-PRODUCTION TEST SENTINEL DECLARATION:
 * All identifiers and data objects in this file (e.g., TEST_SENTINEL_NON_PROD_*)
 * are isolated, in-memory synthetic unit mocks designed strictly to test DTO
 * transformation logic. They do NOT contain authentic FDR data, genuine bank
 * verification records, or model training data.
 *
 * ZERO-PERSISTENCE GUARANTEE:
 * This suite stubs prisma.fdrDocument.findMany strictly in memory.
 * NO database connections are opened, NO rows are written or deleted in PostgreSQL,
 * and live persistence is NOT claimed.
 *
 * Invariants Tested:
 * 1. MEASURED with non-zero score preserves status and numeric float score.
 * 2. MEASURED with 0.0 score preserves MEASURED status and 0.0 score without alteration.
 * 3. UNMEASURED with null score preserves UNMEASURED status and null score.
 * 4. FAILED with null score preserves FAILED status and null score.
 * 5. LEGACY_UNKNOWN with historical 0.0 score preserves LEGACY_UNKNOWN status and 0.0 score.
 * 6. Genuinely null database status remains null without default fabrication.
 * 7. Genuinely null status with 0.0 score preserves null status without inferring LEGACY_UNKNOWN.
 * 8. Unexpected non-null status string is rejected and normalized to null at boundary.
 * 9. Document with zero extraction records returns null extractedData.
 * 10. Existing extraction fields (id, fdrNumber, amount, dates, bank, candidates, corrections) remain backwards-compatible.
 */

import { describe, it, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import prisma from "../../db.ts";
import { getFdrDocuments } from "../service.ts";
import { runWithTestServerActionAuth, type AuthContext } from "../auth.ts";
import type { DocumentDto, OcrConfidenceStatus } from "../types.ts";

describe("Stage I.4.2: Service Response Mapping — Canonical OCR Confidence Status (Unit Suite)", () => {
  let originalFindMany: typeof prisma.fdrDocument.findMany;
  let originalInstrumentFindUnique: typeof prisma.fdrInstrument.findUnique;
  let originalAuditCreate: typeof prisma.securityAuditEvent.create;

  const MOCK_OFFICER_AUTH: AuthContext = {
    userId: "usr-scrutiny-test-01",
    userName: "Scrutiny Officer Sentinel",
    userRole: "scrutiny_officer",
    regulatoryDesignation: "SCRUTINY_OFFICER",
    jurisdictionScopes: [
      {
        scopeType: "GLOBAL",
        status: "ACTIVE",
        effectiveFrom: new Date(Date.now() - 60_000).toISOString(),
      },
    ],
    isRegulatoryOfficer: true,
  };

  async function fetchDocsAuthorized(fdrId: string): Promise<DocumentDto[]> {
    return await runWithTestServerActionAuth(MOCK_OFFICER_AUTH, () =>
      getFdrDocuments(fdrId)
    );
  }

  beforeEach(() => {
    originalFindMany = prisma.fdrDocument.findMany;
    originalInstrumentFindUnique = prisma.fdrInstrument.findUnique;
    originalAuditCreate = prisma.securityAuditEvent.create;

    prisma.fdrInstrument.findUnique = (async () => ({
      id: "fdr-sentinel-non-prod-fixture-001",
      institutionId: "inst-sentinel-001",
    })) as unknown as typeof prisma.fdrInstrument.findUnique;
    prisma.securityAuditEvent.create = (async () => ({
      id: "sec-evt-stub-01",
    })) as unknown as typeof prisma.securityAuditEvent.create;
  });

  afterEach(() => {
    prisma.fdrDocument.findMany = originalFindMany;
    prisma.fdrInstrument.findUnique = originalInstrumentFindUnique;
    prisma.securityAuditEvent.create = originalAuditCreate;
  });

  it("0a. rejects unauthenticated calls lacking server action session context", async () => {
    await assert.rejects(
      () => getFdrDocuments("fdr-sentinel-non-prod-fixture-001"),
      /Unauthorized: Authentication required/
    );
  });

  it("0b. rejects cross-institution applicant access before querying documents", async () => {
    let findManyCalled = false;
    prisma.fdrDocument.findMany = (async () => {
      findManyCalled = true;
      return [];
    }) as unknown as typeof prisma.fdrDocument.findMany;

    const rivalApplicant: AuthContext = {
      userId: "usr-rival-01",
      userName: "Rival Applicant",
      userRole: "applicant",
      institutionId: "inst-rival-999",
      institutionIds: ["inst-rival-999"],
      isRegulatoryOfficer: false,
    };

    await assert.rejects(
      () =>
        runWithTestServerActionAuth(rivalApplicant, () =>
          getFdrDocuments("fdr-sentinel-non-prod-fixture-001")
        ),
      /Access Denied/
    );
    assert.strictEqual(findManyCalled, false);
  });

  const BASE_SENTINEL_EXTRACTION = {
    id: "ext-sentinel-non-prod-001",
    documentId: "doc-sentinel-non-prod-001",
    extractedFdrNumber: "FDR-SENTINEL-12345",
    extractedAmount: 750000,
    extractedBankName: "Sentinel Commercial Bank",
    extractedIfsc: "TEST_SENTINEL_IFSC_NON_PROD",
    extractedIssueDate: new Date("2026-03-01T00:00:00.000Z"),
    extractedMaturityDate: new Date("2027-03-01T00:00:00.000Z"),
    extractedInstitutionName: "Sentinel Regulatory Body",
    ocrEngine: "Tesseract.js OCR",
    ocrVersion: "v7.0.0",
    processingDurationMs: 1250,
    status: "COMPLETED",
    rawExtractionJson: JSON.stringify({ rawText: "Sentinel test document" }),
    provenanceJson: JSON.stringify({
      fdrNumber: {
        field: "fdrNumber",
        value: "FDR-SENTINEL-12345",
        confidence: 0.95,
        confidenceStatus: "MEASURED",
      },
    }),
    corrections: [
      {
        id: "corr-sentinel-non-prod-001",
        extractionId: "ext-sentinel-non-prod-001",
        fieldName: "extractedBankName",
        originalValue: "SCB",
        correctedValue: "Sentinel Commercial Bank",
        correctedByUserId: "usr-auditor-99",
        correctedByUserName: "Auditor Sentinel",
        correctedByUserRole: "SENIOR_SCRUTINY_OFFICER",
        justification: "Expanded test acronym to full name",
        createdAt: new Date("2026-03-02T12:00:00.000Z"),
      },
    ],
    createdAt: new Date("2026-03-01T10:00:00.000Z"),
    updatedAt: new Date("2026-03-01T10:00:00.000Z"),
  };

  function buildMockDocument(extractionOverrides: Record<string, unknown> | null) {
    return {
      id: "doc-sentinel-non-prod-001",
      fdrId: "fdr-sentinel-non-prod-fixture-001",
      documentType: "FDR_RECEIPT",
      fileName: "sentinel_sample_fdr.pdf",
      fileUrl: "/storage/sentinel/sample.pdf",
      fileSizeBytes: 204850,
      mimeType: "application/pdf",
      storageKey: "private/sentinel/sample.pdf",
      sha256Checksum: "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855",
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
      createdAt: new Date("2026-03-01T09:30:00.000Z"),
      updatedAt: new Date("2026-03-01T09:30:00.000Z"),
    };
  }

  // 1. MEASURED with non-zero score
  it("proves MEASURED status is surfaced alongside valid non-zero confidence score", async () => {
    prisma.fdrDocument.findMany = (async () => [
      buildMockDocument({
        confidenceScore: 0.942,
        confidenceStatus: "MEASURED",
      }),
    ]) as unknown as typeof prisma.fdrDocument.findMany;

    const documents: DocumentDto[] = await fetchDocsAuthorized("fdr-sentinel-non-prod-fixture-001");

    assert.strictEqual(documents.length, 1);
    const extraction = documents[0].extractedData;
    assert.ok(extraction);
    assert.strictEqual(extraction.confidenceStatus, "MEASURED");
    assert.strictEqual(extraction.confidenceScore, 0.942);
  });

  // 2. MEASURED with 0.0 score
  it("proves MEASURED status preserves 0.0 confidence score without coercion to null or LEGACY_UNKNOWN", async () => {
    prisma.fdrDocument.findMany = (async () => [
      buildMockDocument({
        confidenceScore: 0.0,
        confidenceStatus: "MEASURED",
      }),
    ]) as unknown as typeof prisma.fdrDocument.findMany;

    const documents: DocumentDto[] = await fetchDocsAuthorized("fdr-sentinel-non-prod-fixture-001");

    assert.strictEqual(documents.length, 1);
    const extraction = documents[0].extractedData;
    assert.ok(extraction);
    assert.strictEqual(extraction.confidenceStatus, "MEASURED");
    assert.strictEqual(extraction.confidenceScore, 0.0);
  });

  // 3. UNMEASURED with null score
  it("proves UNMEASURED status is surfaced with null confidence score", async () => {
    prisma.fdrDocument.findMany = (async () => [
      buildMockDocument({
        confidenceScore: null,
        confidenceStatus: "UNMEASURED",
      }),
    ]) as unknown as typeof prisma.fdrDocument.findMany;

    const documents: DocumentDto[] = await fetchDocsAuthorized("fdr-sentinel-non-prod-fixture-001");

    assert.strictEqual(documents.length, 1);
    const extraction = documents[0].extractedData;
    assert.ok(extraction);
    assert.strictEqual(extraction.confidenceStatus, "UNMEASURED");
    assert.strictEqual(extraction.confidenceScore, null);
  });

  // 4. FAILED with null score
  it("proves FAILED status is surfaced with null confidence score", async () => {
    prisma.fdrDocument.findMany = (async () => [
      buildMockDocument({
        confidenceScore: null,
        confidenceStatus: "FAILED",
        status: "FAILED",
      }),
    ]) as unknown as typeof prisma.fdrDocument.findMany;

    const documents: DocumentDto[] = await fetchDocsAuthorized("fdr-sentinel-non-prod-fixture-001");

    assert.strictEqual(documents.length, 1);
    const extraction = documents[0].extractedData;
    assert.ok(extraction);
    assert.strictEqual(extraction.confidenceStatus, "FAILED");
    assert.strictEqual(extraction.confidenceScore, null);
  });

  // 5. LEGACY_UNKNOWN
  it("proves LEGACY_UNKNOWN status is preserved with its historical score", async () => {
    prisma.fdrDocument.findMany = (async () => [
      buildMockDocument({
        confidenceScore: 0.0,
        confidenceStatus: "LEGACY_UNKNOWN",
      }),
    ]) as unknown as typeof prisma.fdrDocument.findMany;

    const documents: DocumentDto[] = await fetchDocsAuthorized("fdr-sentinel-non-prod-fixture-001");

    assert.strictEqual(documents.length, 1);
    const extraction = documents[0].extractedData;
    assert.ok(extraction);
    assert.strictEqual(extraction.confidenceStatus, "LEGACY_UNKNOWN");
    assert.strictEqual(extraction.confidenceScore, 0.0);
  });

  // 6. Genuinely null status remains null
  it("proves database null confidenceStatus remains null without defaulting or coercion", async () => {
    prisma.fdrDocument.findMany = (async () => [
      buildMockDocument({
        confidenceScore: null,
        confidenceStatus: null,
      }),
    ]) as unknown as typeof prisma.fdrDocument.findMany;

    const documents: DocumentDto[] = await fetchDocsAuthorized("fdr-sentinel-non-prod-fixture-001");

    assert.strictEqual(documents.length, 1);
    const extraction = documents[0].extractedData;
    assert.ok(extraction);
    assert.strictEqual(extraction.confidenceStatus, null);
    assert.strictEqual(extraction.confidenceScore, null);
  });

  // 7. Null status with 0.0 score (no unsupported legacy inference)
  it("proves null status with 0.0 score retains null status without inferring LEGACY_UNKNOWN", async () => {
    prisma.fdrDocument.findMany = (async () => [
      buildMockDocument({
        confidenceScore: 0.0,
        confidenceStatus: null,
      }),
    ]) as unknown as typeof prisma.fdrDocument.findMany;

    const documents: DocumentDto[] = await fetchDocsAuthorized("fdr-sentinel-non-prod-fixture-001");

    assert.strictEqual(documents.length, 1);
    const extraction = documents[0].extractedData;
    assert.ok(extraction);
    assert.strictEqual(
      extraction.confidenceStatus,
      null,
      "A numeric zero must NOT cause unsupported inference of LEGACY_UNKNOWN"
    );
    assert.strictEqual(extraction.confidenceScore, 0.0);
  });

  // 8. Unexpected non-null status value
  it("proves unexpected non-null status string is rejected and normalized to null at data boundary", async () => {
    prisma.fdrDocument.findMany = (async () => [
      buildMockDocument({
        confidenceScore: 0.85,
        confidenceStatus: "INVALID_UNCONTRACTED_STATUS_STRING",
      }),
    ]) as unknown as typeof prisma.fdrDocument.findMany;

    const documents: DocumentDto[] = await fetchDocsAuthorized("fdr-sentinel-non-prod-fixture-001");

    assert.strictEqual(documents.length, 1);
    const extraction = documents[0].extractedData;
    assert.ok(extraction);
    assert.strictEqual(
      extraction.confidenceStatus,
      null,
      "Unexpected non-null status must be rejected to null, not passed through or coerced"
    );
    assert.strictEqual(extraction.confidenceScore, 0.85);
  });

  // 9. Document with zero extractions returns null extractedData
  it("proves document with no extractions returns null extractedData", async () => {
    prisma.fdrDocument.findMany = (async () => [
      buildMockDocument(null),
    ]) as unknown as typeof prisma.fdrDocument.findMany;

    const documents: DocumentDto[] = await fetchDocsAuthorized("fdr-sentinel-non-prod-fixture-001");
    assert.strictEqual(documents.length, 1);
    assert.strictEqual(documents[0].extractedData, null);
  });

  // 10. Existing extraction fields backwards compatibility
  it("proves all existing extraction response fields remain backwards-compatible and unchanged", async () => {
    prisma.fdrDocument.findMany = (async () => [
      buildMockDocument({
        confidenceScore: 0.885,
        confidenceStatus: "MEASURED",
      }),
    ]) as unknown as typeof prisma.fdrDocument.findMany;

    const documents: DocumentDto[] = await fetchDocsAuthorized("fdr-sentinel-non-prod-fixture-001");
    const extraction = documents[0].extractedData;
    assert.ok(extraction);

    assert.strictEqual(extraction.id, "ext-sentinel-non-prod-001");
    assert.strictEqual(extraction.extractedFdrNumber, "FDR-SENTINEL-12345");
    assert.strictEqual(extraction.extractedAmount, 750000);
    assert.strictEqual(extraction.extractedBankName, "Sentinel Commercial Bank");
    assert.strictEqual(extraction.extractedIfsc, "TEST_SENTINEL_IFSC_NON_PROD");
    assert.strictEqual(extraction.extractedIssueDate, "2026-03-01T00:00:00.000Z");
    assert.strictEqual(extraction.extractedMaturityDate, "2027-03-01T00:00:00.000Z");
    assert.strictEqual(extraction.extractedInstitutionName, "Sentinel Regulatory Body");
    assert.strictEqual(extraction.confidenceScore, 0.885);
    assert.strictEqual(extraction.confidenceStatus, "MEASURED");
    assert.strictEqual(extraction.ocrEngine, "Tesseract.js OCR");
    assert.strictEqual(extraction.ocrVersion, "v7.0.0");
    assert.strictEqual(extraction.processingDurationMs, 1250);
    assert.strictEqual(extraction.status, "COMPLETED");

    assert.ok(extraction.candidates);
    assert.strictEqual(
      (extraction.candidates as Record<string, { value: string }>).fdrNumber.value,
      "FDR-SENTINEL-12345"
    );

    assert.ok(Array.isArray(extraction.corrections));
    assert.strictEqual(extraction.corrections.length, 1);
    assert.strictEqual(extraction.corrections[0].id, "corr-sentinel-non-prod-001");
    assert.strictEqual(extraction.corrections[0].fieldName, "extractedBankName");
    assert.strictEqual(extraction.corrections[0].originalValue, "SCB");
    assert.strictEqual(extraction.corrections[0].correctedValue, "Sentinel Commercial Bank");
  });
});
