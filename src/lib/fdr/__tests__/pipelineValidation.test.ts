/**
 * SIH26265 FDR Guardian AI - Phase 4 End-to-End Document Pipeline Validation Test Suite
 *
 * Verifies:
 * 1. Controlled test document pipeline execution:
 *    - PDF creation with known FDR text, valid QR code, and signature anchor
 *    - Validation (magic bytes, size, name sanitization)
 *    - Private storage persistence and SHA-256 verification
 *    - OCR extraction, candidate field parsing, and bounding-box coordinate propagation
 *    - Metadata forensics, Barcode extraction & cross-validation
 *    - ELA compression & text layout analysis
 *    - Seal and signature anchor detection
 *    - Unified risk synthesis & composite risk calculation
 * 2. PostgreSQL connectivity and real persistence verification (non-destructive)
 * 3. Edge-case and failure mode handling:
 *    - Oversized files (>15MB)
 *    - Unsupported MIME types (.exe, .zip)
 *    - File signature / magic-byte mismatch spoofing
 *    - Unreadable / corrupt document buffers (never declaring authenticity)
 * 4. Authentication and institutional authorization boundaries:
 *    - Unauthenticated access rejection
 *    - Cross-institution tenant isolation enforcement
 *    - Central Regulatory Officer permitted oversight
 */

import { describe, it, after } from "node:test";
import assert from "node:assert/strict";
import { PDFDocument, rgb, StandardFonts } from "pdf-lib";
import QRCode from "qrcode";
import prisma, { isDatabaseExpectedOnline } from "../../db.ts";
import { validateDocumentFile } from "../validation.ts";
import {
  saveDocument,
  retrieveDocument,
  deleteDocument,
  generateStorageKey,
} from "../../storage/fdrStorage.ts";
import { analyzeDocumentMetadata } from "../metadataAnalyzer.ts";
import { extractAndValidateBarcodes } from "../barcodeAnalyzer.ts";
import { processDocumentOcr, terminateOcrWorker } from "../ocrEngine.ts";
import {
  performErrorLevelAnalysis,
  analyzeTextLayoutConsistency,
} from "../elaAndLayoutAnalyzer.ts";
import { detectSealAndSignatureRegions } from "../sealAndSignatureDetector.ts";
import {
  synthesizeDocumentFindings,
  calculateCompositeFdrRisk,
  type FdrInstrumentContext,
} from "../riskEngine.ts";
import { resolveAuthContext, verifyFdrAccess, type AuthContext } from "../auth.ts";
import type { FdrInstrumentDto, RiskFindingDto, FdrVerificationState } from "../types.ts";

describe("Phase 4: End-to-End Document Pipeline Validation", () => {
  const testFdrContext: FdrInstrumentContext & Partial<FdrInstrumentDto> = {
    id: "fdr-synth-101",
    fdrNumber: "FDR-2021-SBI-88210",
    institutionId: "inst-synth-001",
    bankName: "State Bank of India",
    amount: 3500000,
    issueDate: "2021-01-15T00:00:00.000Z",
    maturityDate: "2026-01-15T00:00:00.000Z",
    verificationState: "VERIFIED" as FdrVerificationState,
  };

  /**
   * Helper to build a controlled test PDF with known FDR fields and embedded QR
   */
  async function createControlledFdrPdf(): Promise<Buffer> {
    const pdfDoc = await PDFDocument.create();
    pdfDoc.setTitle("Fixed Deposit Receipt Certificate");
    pdfDoc.setAuthor("State Bank of India");
    pdfDoc.setProducer("Core Banking Solution CBS-5.2");
    pdfDoc.setCreationDate(new Date("2021-01-15T10:00:00Z"));

    const page = pdfDoc.addPage([595.28, 841.89]); // A4
    const font = await pdfDoc.embedFont(StandardFonts.Helvetica);
    const fontBold = await pdfDoc.embedFont(StandardFonts.HelveticaBold);

    // Header & Bank
    page.drawText("STATE BANK OF INDIA", { x: 50, y: 790, size: 18, font: fontBold, color: rgb(0, 0.2, 0.5) });
    page.drawText("FIXED DEPOSIT RECEIPT / TERM DEPOSIT ADVICE", { x: 50, y: 765, size: 12, font: fontBold });
    page.drawText("Industrial Finance Branch, Bengaluru | IFSC: SBIN0004132", { x: 50, y: 745, size: 9, font });

    // FDR Instrument Details
    page.drawText("FDR Certificate Number: FDR-2021-SBI-88210", { x: 50, y: 710, size: 11, font: fontBold });
    page.drawText("Account / Deposit Reference: 39824719024", { x: 50, y: 690, size: 10, font });
    page.drawText("Principal Deposit Amount: Rs. 35,00,000.00", { x: 50, y: 670, size: 11, font: fontBold });
    page.drawText("In the name of: Apex Institute of Technology [Synthetic]", { x: 50, y: 650, size: 10, font });
    page.drawText("Joint Holder: Regional Officer (AICTE / State Board)", { x: 50, y: 630, size: 10, font });
    page.drawText("Booking / Issue Date: 15/01/2021", { x: 50, y: 610, size: 10, font });
    page.drawText("Maturity Date: 15/01/2026", { x: 50, y: 590, size: 10, font });
    page.drawText("Tenure: 60 Months | Interest Rate: 7.10% p.a.", { x: 50, y: 570, size: 10, font });
    page.drawText("Lien Status: Marked in favour of AICTE / Regulatory Council", { x: 50, y: 550, size: 10, font });

    // Regulatory Signatory Anchor
    page.drawText("Branch Manager / Authorized Signatory", { x: 350, y: 450, size: 10, font: fontBold });
    page.drawText("State Bank of India - Official Bank Stamp", { x: 350, y: 390, size: 9, font });

    // Generate real QR code image and embed into PDF
    const qrPayload = "FDR:FDR-2021-SBI-88210|AMT:3500000|BANK:State Bank of India|MAT:2026-01-15";
    const qrDataUrl = await QRCode.toDataURL(qrPayload, { width: 120, margin: 1 });
    const qrPngBuffer = Buffer.from(qrDataUrl.replace(/^data:image\/png;base64,/, ""), "base64");
    const embeddedQr = await pdfDoc.embedPng(qrPngBuffer);
    page.drawImage(embeddedQr, { x: 50, y: 420, width: 90, height: 90 });

    const pdfBytes = await pdfDoc.save();
    return Buffer.from(pdfBytes);
  }

  // --------------------------------------------------------------------------
  // 1. End-to-End Pipeline Execution on Controlled Test Document
  // --------------------------------------------------------------------------
  it("executes complete pipeline on controlled test PDF with verified field extraction & provenance", async () => {
    const docId = `val_doc_${Date.now()}`;
    const pdfBuffer = await createControlledFdrPdf();

    // Stage 1: Validation
    const validation = validateDocumentFile(pdfBuffer, "SBI_FDR_88210_Test.pdf", "application/pdf");
    assert.equal(validation.isValid, true);
    assert.equal(validation.detectedMimeType, "application/pdf");
    assert.equal(validation.sanitizedFileName, "SBI_FDR_88210_Test.pdf");

    // Stage 2: Private Vault Storage (declare explicit validated PDF MIME type)
    const storageKey = generateStorageKey();
    try {
      const saveResult = await saveDocument(storageKey, pdfBuffer, {
        mimeType: "application/pdf",
        category: "ORIGINAL_FDR",
      });
      assert.ok(saveResult.bytesWritten > 0);
      assert.equal(typeof saveResult.checksum, "string");
      assert.equal(saveResult.checksum.length, 64); // SHA-256

      const retrieved = await retrieveDocument(storageKey);
      assert.ok(retrieved);
      assert.equal(retrieved.size, pdfBuffer.length);

    // Stage 3: Metadata Forensics
    const metaRes = await analyzeDocumentMetadata(docId, pdfBuffer, "application/pdf");
    assert.equal(metaRes.metadata.documentId, docId);
    assert.equal(metaRes.metadata.producer, "Core Banking Solution CBS-5.2");
    assert.ok(metaRes.metadata.creator?.includes("pdf-lib"));
    // Verified no suspicious editor was detected
    assert.ok(!metaRes.findings.some((f) => f.ruleKey === "RULE_EDITOR_DETECTED"));

    // Stage 4: Barcode & QR Extraction
    const barcodes = await extractAndValidateBarcodes(
      docId,
      testFdrContext.id,
      pdfBuffer,
      "application/pdf",
      testFdrContext
    );
    assert.ok(Array.isArray(barcodes));
    assert.ok(barcodes.length > 0);

    // Stage 5: OCR & Candidate Extraction
    const ocrResult = await processDocumentOcr(docId, pdfBuffer, "application/pdf");
    assert.equal(ocrResult.documentId, docId);
    assert.ok(ocrResult.extractedText.includes("STATE BANK OF INDIA"));
    assert.ok(ocrResult.extractedText.includes("FDR-2021-SBI-88210"));
    assert.ok(ocrResult.confidenceScore === null || ocrResult.confidenceScore > 0.7);

    // Verify candidate field extraction & bounding box coordinates
    const candidates = ocrResult.candidates!;
    assert.ok(candidates.fdrNumber);
    assert.equal(candidates.fdrNumber.validationStatus, "CANDIDATE");
    assert.equal(candidates.fdrNumber.value, "FDR-2021-SBI-88210");
    assert.ok(candidates.fdrNumber.boundingBox, "fdrNumber candidate must have bounding box");
    assert.equal(typeof candidates.fdrNumber.boundingBox?.x0, "number");

    // Stage 6: ELA & Layout Analysis
    const elaResult = await performErrorLevelAnalysis(docId, pdfBuffer, "application/pdf", {
      fdrId: testFdrContext.id,
    });
    assert.equal(elaResult.documentId, docId);
    assert.ok(["PDF_VECTOR", "PDF_RASTER", "COMPLETED", "SKIPPED"].includes(elaResult.formatType) || elaResult.status);

    const rawWords = (ocrResult.words || []).map((w) => ({
      text: w.text,
      confidence: w.confidence,
      bbox: w.bbox || { x0: 0, y0: 0, x1: 50, y1: 20 },
      page: 1,
    }));
    const layoutFindings = await analyzeTextLayoutConsistency(docId, rawWords, "application/pdf");
    assert.ok(Array.isArray(layoutFindings));

    // Stage 7: Seal & Signature Region Screening
    const visualRegions = await detectSealAndSignatureRegions(docId, pdfBuffer, "application/pdf", rawWords);
    assert.ok(Array.isArray(visualRegions));
    for (const vr of visualRegions) {
      assert.equal(vr.detectionMethod, "EXPERIMENTAL_HEURISTIC");
      assert.ok(vr.limitations.includes("EXPERIMENTAL HEURISTIC LIMITATION"));
    }

    // Stage 8: Risk Synthesis & Composite Risk Calculation
    const unifiedFindings = synthesizeDocumentFindings(
      {
        documentId: docId,
        fdrId: testFdrContext.id,
        fileName: validation.sanitizedFileName,
        metadata: { ...metaRes.metadata, findings: metaRes.findings },
        barcodes,
        ocrExtraction: ocrResult,
        elaResult,
        layoutFindings,
        visualRegions,
      },
      testFdrContext
    );
    assert.ok(Array.isArray(unifiedFindings));

    const findingDtos: RiskFindingDto[] = unifiedFindings.map((f, i) => ({
      id: `find_val_${i}`,
      fdrId: testFdrContext.id,
      documentId: docId,
      riskCode: f.riskCode,
      severity: f.severity,
      description: f.description,
      isResolved: false,
      createdAt: new Date().toISOString(),
    }));

      const compositeRisk = calculateCompositeFdrRisk(testFdrContext.id, findingDtos);
      assert.equal(typeof compositeRisk.score, "number");
      assert.ok(compositeRisk.score >= 0 && compositeRisk.score <= 100);
      assert.ok(["LOW", "MEDIUM", "HIGH", "CRITICAL"].includes(compositeRisk.riskTier));
    } finally {
      // Cleanup storage file reliably even if assertions throw
      await deleteDocument(storageKey).catch(() => {});
    }
  });

  // --------------------------------------------------------------------------
  // 2. PostgreSQL Connectivity and Document Persistence (DB Integration Tier)
  // --------------------------------------------------------------------------
  it("verifies live PostgreSQL connectivity and persists document record without destructive changes", async (t) => {
    if (process.env.FDR_TEST_TIER === "UNIT" || process.env.FDR_TEST_TIER === "MOCKED_SERVICE") {
      t.skip("Database persistence test executes in test:supabase / test:db:local tier.");
      return;
    }

    const suffix = `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    const ephUserId = `usr_pv_${suffix}`;
    const ephInstId = `inst_pv_${suffix}`;
    const ephFdrId = `fdr_pv_${suffix}`;
    const tempDocId = `doc_val_pg_${suffix}`;

    try {
      await prisma.user.create({
        data: {
          id: ephUserId,
          email: `pv.${suffix}@test.local`,
          password_hash: "scrypt$dummy",
          role: "applicant",
        },
      });
      await prisma.institution.create({
        data: {
          id: ephInstId,
          userId: ephUserId,
          name: `Validation Inst ${suffix}`,
          trustName: "Validation Trust",
          landAreaAcres: 5.0,
        },
      });
      await prisma.fdrInstrument.create({
        data: {
          id: ephFdrId,
          institutionId: ephInstId,
          fdrNumber: `FDR-PV-${suffix}`,
          bankName: "State Bank of India",
          branchName: "Main Branch",
          ifscCode: "SBIN0004132",
          amount: "3500000.00",
          issueDate: new Date("2021-01-15T00:00:00.000Z"),
          maturityDate: new Date("2026-01-15T00:00:00.000Z"),
          tenureMonths: 60,
          interestRate: "7.10",
          jointHolderName: "AICTE",
        },
      });

      const createdDoc = await prisma.fdrDocument.create({
        data: {
          id: tempDocId,
          fdrId: ephFdrId,
          documentType: "FDR_CERTIFICATE_SCAN",
          fileName: "validation_test_record.pdf",
          fileUrl: `/api/fdr/${ephFdrId}/documents/${tempDocId}/download`,
          fileSizeBytes: 1024,
          mimeType: "application/pdf",
          storageKey: `val_storage_${suffix}`,
          sha256Checksum: "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855",
          uploadedByUserId: ephUserId,
          uploadedByRole: "applicant",
          processingStatus: "ANALYZED",
          isVerified: false,
        },
      });

      assert.equal(createdDoc.id, tempDocId);
      assert.equal(createdDoc.fdrId, ephFdrId);

      const retrievedDoc = await prisma.fdrDocument.findUnique({
        where: { id: tempDocId },
      });
      assert.ok(retrievedDoc);
      assert.equal(retrievedDoc.fileName, "validation_test_record.pdf");
    } finally {
      await prisma.fdrDocument.deleteMany({ where: { id: tempDocId } }).catch(() => {});
      await prisma.fdrInstrument.deleteMany({ where: { id: ephFdrId } }).catch(() => {});
      await prisma.institution.deleteMany({ where: { id: ephInstId } }).catch(() => {});
      await prisma.user.deleteMany({ where: { id: ephUserId } }).catch(() => {});
    }
  });

  // --------------------------------------------------------------------------
  // 3. Robust Handling of Malformed, Unsupported, and Oversized Files
  // --------------------------------------------------------------------------
  it("rejects files exceeding the 15 MB limit with FILE_TOO_LARGE", () => {
    // Create oversized virtual buffer (16 MB)
    const largeBuffer = Buffer.alloc(16 * 1024 * 1024);
    // Write PDF magic bytes so format passes but size fails
    largeBuffer.write("%PDF-1.4", 0);

    const result = validateDocumentFile(largeBuffer, "huge_document.pdf", "application/pdf");
    assert.equal(result.isValid, false);
    assert.equal(result.errorCode, "FILE_TOO_LARGE");
    assert.ok(result.errorMessage?.includes("15 MB"));
  });

  it("rejects unsupported executable / archive extensions with UNSUPPORTED_TYPE", () => {
    const exeBuffer = Buffer.from("MZ\x90\x00\x03\x00\x00\x00"); // DOS executable header
    const result = validateDocumentFile(exeBuffer, "malicious.exe", "application/x-msdownload");
    assert.equal(result.isValid, false);
    assert.equal(result.errorCode, "UNSUPPORTED_TYPE");
  });

  it("rejects magic-byte spoofing when extension contradicts binary signature", () => {
    // Genuine PNG image buffer disguised with .pdf extension
    const pngBuffer = Buffer.from([
      0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
    ]);
    const result = validateDocumentFile(pngBuffer, "fake_certificate.pdf", "application/pdf");
    assert.equal(result.isValid, false);
    assert.equal(result.errorCode, "SIGNATURE_MISMATCH");
    assert.ok(result.errorMessage?.includes("does not match its detected binary format"));
  });

  it("fails safely and never declares an unreadable buffer authentic", async () => {
    const corruptBuffer = Buffer.from("%PDF-1.7 corrupt unreadable data %%%%");
    const docId = `corrupt_${Date.now()}`;

    // OCR on corrupted buffer should handle error gracefully without throwing uncaught exceptions
    const ocrResult = await processDocumentOcr(docId, corruptBuffer, "application/pdf");
    assert.ok(ocrResult);
    assert.strictEqual(ocrResult.status, "FAILED");
    assert.strictEqual(ocrResult.confidenceScore, null);
    assert.strictEqual(ocrResult.candidates, null);

    // ELA on corrupted buffer should return FAILED status or handle error gracefully
    const elaResult = await performErrorLevelAnalysis(docId, corruptBuffer, "application/pdf");
    assert.ok(elaResult);
  });

  // --------------------------------------------------------------------------
  // 4. Authentication and Institutional Authorization Boundaries
  // --------------------------------------------------------------------------
  it("rejects unauthenticated requests lacking credentials", () => {
    const unauthReq = new Request("http://localhost:3000/api/fdr/fdr-synth-101/documents", {
      headers: { "x-unauthenticated": "true" },
    });
    const auth = resolveAuthContext(unauthReq);
    assert.equal(auth, null);
  });

  it("strictly enforces tenant boundary: rejects applicant accessing another institution's FDR", () => {
    const applicantAuth = {
      userId: "usr-applicant-99",
      userName: "External Trustee",
      userRole: "applicant",
      institutionId: "inst-delhi-001",
      isRegulatoryOfficer: false,
    };

    // Attempting to access another institution's FDR ('inst-mumbai-999')
    const accessCheck = verifyFdrAccess(applicantAuth, "inst-mumbai-999");
    assert.equal(accessCheck.allowed, false);
    assert.ok(accessCheck.reason?.includes("Access Denied"));
  });

  it("allows jurisdiction-scoped regulatory officers to access documents across institutions for scrutiny", () => {
    const officerAuth = {
      userId: "usr-officer-01",
      userName: "Dr. R. Ramanathan",
      userRole: "scrutiny_officer",
      regulatoryDesignation: "SCRUTINY_OFFICER" as const,
      institutionId: undefined,
      jurisdictionScopes: [
        {
          scopeType: "GLOBAL" as const,
          status: "ACTIVE" as const,
          effectiveFrom: new Date(Date.now() - 60_000).toISOString(),
        },
      ],
      isRegulatoryOfficer: true,
    };

    const accessCheck = verifyFdrAccess(officerAuth, "inst-synth-001");
    assert.equal(accessCheck.allowed, true);

    const unscopedCheck = verifyFdrAccess(
      { ...officerAuth, jurisdictionScopes: [] },
      "inst-synth-001"
    );
    assert.equal(unscopedCheck.allowed, false);
  });

  after(async () => {
    await terminateOcrWorker();
  });
});
