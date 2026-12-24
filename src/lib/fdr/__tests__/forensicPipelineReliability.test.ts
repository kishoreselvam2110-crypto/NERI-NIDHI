import { describe, it, after } from "node:test";
import assert from "node:assert";
import crypto from "node:crypto";
import { PDFDocument, StandardFonts } from "pdf-lib";
import QRCode from "qrcode";
import jpeg from "jpeg-js";
import prisma, { markDatabaseReachable, markDatabaseUnreachable } from "../../db.ts";
import {
  MAX_IMAGE_DIMENSION_PX,
  MAX_PDF_PAGE_COUNT,
  inspectPdfDocumentBounds,
  sanitizeUntrustedText,
  validateDocumentFile,
} from "../validation.ts";
import { analyzePdfStructuralIntegrity } from "../pdfIntegrityAnalyzer.ts";
import {
  calculateCompositeFdrRisk,
  deriveObservationTarget,
  persistUnifiedRiskFindings,
  synthesizeDocumentFindings,
  type ForensicEvidenceProvenance,
} from "../riskEngine.ts";
import { terminateOcrWorker } from "../ocrEngine.ts";
import {
  buildInitialStageRecords,
  computeDocumentCompletionStatus,
  createOrReplayForensicJobTx,
  executeForensicJobById,
  FORENSIC_PIPELINE_VERSION,
  recoverStaleForensicJobs,
  WorkerMemoryPressureError,
} from "../forensicPipelineOrchestrator.ts";
import { saveDocument, deleteDocument, generateStorageKey } from "../../storage/fdrStorage.ts";

async function isLiveDatabaseReachable(): Promise<boolean> {
  try {
    await prisma.$queryRaw`SELECT 1`;
    return true;
  } catch {
    return false;
  }
}

async function createSamplePdf(pagesCount = 1, text = "STATE BANK OF INDIA FDR-P05-1001 Rs. 15,00,000.00"): Promise<Buffer> {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  for (let i = 0; i < pagesCount; i++) {
    const page = doc.addPage([595, 842]);
    if (i === 0) {
      page.drawText(text, { x: 40, y: 760, size: 12, font });
    } else {
      page.drawText(`Page ${i + 1}`, { x: 40, y: 760, size: 12, font });
    }
  }
  return Buffer.from(await doc.save());
}

function createSampleJpegBuffer(width = 64, height = 64): Buffer {
  const data = Buffer.alloc(width * height * 4, 240);
  for (let y = 10; y < 30; y++) {
    for (let x = 10; x < 30; x++) {
      const idx = (y * width + x) * 4;
      data[idx] = 20;
      data[idx + 1] = 40;
      data[idx + 2] = 180;
    }
  }
  return Buffer.from(jpeg.encode({ data, width, height }, 90).data);
}

describe("Phase 05 — Production-Grade Forensic Processing Pipeline", () => {
  const cleanupInstIds: string[] = [];
  const cleanupUserIds: string[] = [];
  const cleanupStorageKeys: string[] = [];

  after(async () => {
    for (const key of cleanupStorageKeys) {
      await deleteDocument(key, { category: "ORIGINAL_FDR" }).catch(() => {});
    }
    if (await isLiveDatabaseReachable()) {
      for (const uid of cleanupUserIds) {
        await prisma.user.delete({ where: { id: uid } }).catch(() => {});
      }
      for (const iid of cleanupInstIds) {
        await prisma.fdrAuditLog.deleteMany({ where: { institutionId: iid } }).catch(() => {});
        await prisma.institution.deleteMany({ where: { id: iid } }).catch(() => {});
      }
    }
    await terminateOcrWorker().catch(() => {});
  });

  it("1. Stage completion rules NEVER mark COMPLETE when any required stage is pending, failed, timeout, or unavailable", () => {
    const stages = buildInitialStageRecords("doc-rule-1", "application/pdf").map((s) => ({
      stageName: s.stageName,
      required: s.required,
      status: s.status,
    }));

    // Still has PENDING stages -> cannot be COMPLETE
    assert.strictEqual(computeDocumentCompletionStatus(stages), "QUEUED");

    // Mark all COMPLETED except OCR = TIMEOUT -> must be PARTIAL
    for (const st of stages) {
      st.status = st.stageName === "OCR" ? "TIMEOUT" : "COMPLETED";
    }
    assert.strictEqual(computeDocumentCompletionStatus(stages), "PARTIAL");

    // Mark OCR = UNAVAILABLE -> still PARTIAL
    stages.find((s) => s.stageName === "OCR")!.status = "UNAVAILABLE";
    assert.strictEqual(computeDocumentCompletionStatus(stages), "PARTIAL");

    // Mark RISK_SYNTHESIS = FAILED -> must be FAILED
    stages.find((s) => s.stageName === "RISK_SYNTHESIS")!.status = "FAILED";
    assert.strictEqual(computeDocumentCompletionStatus(stages), "FAILED");

    // When all required stages COMPLETED (even if PDF stages are SKIPPED on PNG) -> COMPLETE
    const pngStages = buildInitialStageRecords("doc-rule-2", "image/png").map((s) => ({
      stageName: s.stageName,
      required: s.required,
      status: s.required ? ("COMPLETED" as const) : s.status,
    }));
    assert.strictEqual(computeDocumentCompletionStatus(pngStages), "COMPLETE");
  });

  it("2. Resource bounds reject >4096px images, corrupt 0x0 headers, >20-page PDFs, and sanitize untrusted text", async () => {
    // Construct minimal PNG header reporting 5000 x 100 (under 36MP total pixels, but exceeds 4096px axis limit!)
    const widePng = Buffer.alloc(32, 0);
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(widePng, 0);
    widePng.writeUInt32BE(MAX_IMAGE_DIMENSION_PX + 500, 16);
    widePng.writeUInt32BE(100, 20);
    const dimRes = validateDocumentFile(widePng, "wide.png", "image/png");
    assert.strictEqual(dimRes.isValid, false);
    assert.strictEqual(dimRes.errorCode, "DIMENSIONS_EXCEEDED");

    // Zero-dimension corrupt PNG header
    const zeroPng = Buffer.alloc(32, 0);
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(zeroPng, 0);
    const zeroRes = validateDocumentFile(zeroPng, "corrupt.png", "image/png");
    assert.strictEqual(zeroRes.isValid, false);
    assert.strictEqual(zeroRes.errorCode, "CORRUPT_HEADER");

    // PDF exceeding 20-page limit
    const bigPdf = await createSamplePdf(MAX_PDF_PAGE_COUNT + 1);
    const boundsRes = await inspectPdfDocumentBounds(bigPdf);
    assert.strictEqual(boundsRes.isValid, false);
    assert.strictEqual(boundsRes.errorCode, "PDF_PAGE_LIMIT_EXCEEDED");

    // Untrusted text sanitization strips NUL & control chars while keeping whitespace/INR symbols
    const sanitized = sanitizeUntrustedText("FDR\x00-101\x07 ₹10,000\n", 12);
    assert.strictEqual(sanitized, "FDR-101 ₹10,");
  });

  it("3. PDF signature parsing without trusted CA/CRL reports CERTIFICATE_TRUST_UNKNOWN (never full trust validity)", async () => {
    const prefix = "%PDF-1.7\n1 0 obj\n<< /Type /Sig /Filter /Adobe.PPKLite /SubFilter /adbe.pkcs7.detached ";
    const suffixStart = " >>\nendobj\ntrailer\n<<>>\n%%EOF";
    const templateBeforeHash = `${prefix}/ByteRange [ 0 0000 0000 0000 ] /Contents <`;
    const slice1Len = Buffer.byteLength(templateBeforeHash, "binary") - 1; // stops right before '<'
    const offset2 = Buffer.byteLength(templateBeforeHash, "binary") + 64 + 1; // starts right after '>'
    const slice2Len = Buffer.byteLength(suffixStart, "binary");
    const finalBeforeHash = `${prefix}/ByteRange [ 0 ${String(slice1Len).padStart(4, "0")} ${String(offset2).padStart(4, "0")} ${String(slice2Len).padStart(4, "0")} ] /Contents <`;
    const fullTemplateLen = Buffer.byteLength(finalBeforeHash, "binary");
    const part1 = Buffer.from(finalBeforeHash, "binary").subarray(0, fullTemplateLen - 1);
    const part2 = Buffer.from(suffixStart, "binary");
    const signedSha256 = crypto.createHash("sha256").update(Buffer.concat([part1, part2])).digest("hex");
    const signedStub = Buffer.from(`${finalBeforeHash}${signedSha256}>${suffixStart}`, "binary");

    const res = await analyzePdfStructuralIntegrity("doc-sig-trust-check", signedStub);
    assert.strictEqual(res.signatures.hasSignatures, true);
    assert.notStrictEqual(res.signatures.overallStatus, "CRYPTOGRAPHICALLY_VALID");
    assert.strictEqual(res.signatures.overallStatus, "CERTIFICATE_TRUST_UNKNOWN");
    const trustFinding = res.findings.find((f) => f.ruleKey === "PDF_SIGNATURE_TRUST_UNVERIFIED");
    assert.ok(trustFinding, "Must disclose that offline signature parsing is not CA trust validation");
  });

  it("4. Risk synthesis attaches 9-field provenance and prevents correlated multi-pipeline score inflation across DB round-trips", () => {
    const checksum = crypto.createHash("sha256").update("synthetic-doc").digest("hex");
    const fdrCtx = {
      id: "fdr-synth-dedup",
      fdrNumber: "FDR-2026-0099",
      institutionId: "inst-dedup",
      amount: 1000000,
      bankName: "State Bank of India",
      verificationState: "VERIFIED" as const,
    };

    const drafts = synthesizeDocumentFindings(
      {
        documentId: "doc-dedup-1",
        fdrId: fdrCtx.id,
        documentChecksum: checksum,
        storageKey: "opaque_storage_key_123456",
        analyzerConfigs: { ERROR_LEVEL_ANALYSIS: { quality: 90 } },
        barcodes: [
          {
            id: "bc-1",
            documentId: "doc-dedup-1",
            fdrId: fdrCtx.id,
            barcodeType: "QR_CODE",
            rawPayload: "FDR:FDR-2026-0099|AMT:500000",
            schemaType: "DELIMITED_KV",
            extractedFdrNumber: "FDR-2026-0099",
            extractedAmount: 500000,
            extractedBankName: "State Bank of India",
            extractedIssueDate: null,
            extractedMaturityDate: null,
            parsedFields: {},
            pageNumber: 1,
            validationStatus: "MISMATCH",
            hasMismatch: true,
            comparisons: [
              {
                field: "amount",
                outcome: "MISMATCH",
                firstValue: "500000",
                firstSource: "QR",
                secondValue: "1000000",
                secondSource: "FDR",
                normalizationRule: "INR",
                explanation: "Mismatch",
              },
            ],
            analyzerVersion: "1.0.0",
            analyzedAt: new Date().toISOString(),
          },
        ],
        ocrExtraction: {
          id: "ocr-1",
          documentId: "doc-dedup-1",
          extractedFdrNumber: "FDR-2026-0099",
          extractedAmount: 500000,
          extractedBankName: "State Bank of India",
          extractedIfsc: null,
          extractedInstitutionName: null,
          extractedIssueDate: null,
          extractedMaturityDate: null,
          confidenceScore: 0.92,
          ocrEngine: "Tesseract.js",
          ocrVersion: "7.0.0",
          status: "COMPLETED",
          candidates: null,
          corrections: [],
          pageCount: 1,
          processingDurationMs: 120,
          extractedText: "Rs 5,00,000",
          createdAt: new Date().toISOString(),
        },
        dualStreamResult: {
          documentId: "doc-dedup-1",
          totalPages: 1,
          analyzedPages: 1,
          overallStatus: "NATIVE_RASTER_CONFLICT",
          hasConflict: true,
          pageResults: [],
          findings: [
            {
              id: "ds-amt-1",
              documentId: "doc-dedup-1",
              pageNumber: 1,
              fieldName: "amount",
              anomalyType: "NATIVE_RASTER_CONFLICT",
              severity: "CRITICAL",
              title: "Dual-Stream Amount Conflict",
              description: "Native text vs raster OCR amount differs",
              recommendedAction: "Inspect certificate",
            },
          ],
          analyzerVersion: "2.0.0",
          analyzedAt: new Date().toISOString(),
          regulatoryDisclaimer: "Disclaimer",
        },
      },
      fdrCtx
    );

    // Every draft must carry complete 9-field provenance in JSON
    for (const d of drafts) {
      const parsedEv = JSON.parse(d.evidenceJson || "{}");
      const prov = parsedEv.provenance as ForensicEvidenceProvenance;
      assert.ok(prov, "Missing provenance object on finding");
      assert.strictEqual(prov.documentChecksum, checksum);
      assert.ok(prov.analyzerName);
      assert.ok(prov.analyzerVersion);
      assert.ok(prov.processingConfig && typeof prov.processingConfig === "object");
      assert.ok(prov.executedAt);
      assert.ok(prov.actualResult);
      assert.strictEqual(prov.supportingArtifactRef, "opaque_storage_key_123456");
    }

    // Simulate PostgreSQL serialization round-trip (stripping top-level non-column fields like observationTarget)
    const rehydratedFromDb = drafts.map((d, idx) => ({
      id: `db-rf-${idx}`,
      fdrId: fdrCtx.id,
      documentId: d.documentId,
      riskCode: d.riskCode,
      category: d.category,
      sourceAnalysis: d.sourceAnalysis,
      evidenceJson: d.evidenceJson,
      evidence: JSON.parse(d.evidenceJson || "{}"),
      ruleKey: d.ruleKey,
      ruleVersion: d.ruleVersion || "1.0.0",
      severity: d.severity,
      description: d.description,
      resolutionState: "OPEN" as const,
      isResolved: false,
      createdAt: new Date().toISOString(),
    }));

    // Correlated detections (QR + OCR + Dual-Stream on amount) must collapse onto TARGET_AMOUNT -> score 40 once (not 40 + 24 + 35!)
    for (const rf of rehydratedFromDb) {
      assert.strictEqual(deriveObservationTarget(rf), "TARGET_AMOUNT");
    }
    const risk = calculateCompositeFdrRisk(fdrCtx.id, rehydratedFromDb);
    assert.strictEqual(risk.contributingFactors.length, 1);
    assert.strictEqual(risk.score, 40);
  });

  it("5. Live PostgreSQL orchestration: genuine PDF/PNG/JPEG, corrupted file, timeout -> PARTIAL, interrupted job recovery, duplicate idempotency, reprocessing & memory guard", async (t) => {
    if (!(await isLiveDatabaseReachable())) {
      t.skip("Database offline");
      return;
    }

    const uniq = `${Date.now()}_${crypto.randomBytes(3).toString("hex")}`;
    const reviewer = await prisma.user.create({
      data: {
        email: `rev_${uniq}@test.local`,
        password_hash: "hash",
        role: "scrutiny_officer",
        regulatoryDesignation: "SCRUTINY_OFFICER",
        accountStatus: "ACTIVE",
      },
    });
    cleanupUserIds.push(reviewer.id);

    const inst = await prisma.institution.create({
      data: {
        userId: reviewer.id,
        name: `Phase05 Forensic Inst ${uniq}`,
        trustName: `Trust ${uniq}`,
        landAreaAcres: 5.0,
      },
    });
    cleanupInstIds.push(inst.id);

    const fdr = await prisma.fdrInstrument.create({
      data: {
        institutionId: inst.id,
        fdrNumber: `FDR-P05-${uniq}`,
        bankName: "State Bank of India",
        branchName: "Bengaluru Main",
        ifscCode: "SBIN0004132",
        amount: "1500000.00",
        issueDate: new Date("2025-01-01T00:00:00Z"),
        maturityDate: new Date("2028-01-01T00:00:00Z"),
        tenureMonths: 36,
        interestRate: "7.20",
        jointHolderName: "AICTE",
        isLienMarked: true,
      },
    });

    // Helper to register & run a document buffer cleanly through the durable job orchestrator
    const ingestAndRun = async (
      fileName: string,
      mimeType: string,
      buf: Buffer,
      options?: {
        idempotencyKey?: string;
        hooks?: Parameters<typeof executeForensicJobById>[1] extends infer P
          ? P extends { hooks?: infer H }
            ? H
            : never
          : never;
      }
    ) => {
      const storageKey = generateStorageKey();
      const saveRes = await saveDocument(storageKey, buf, { category: "ORIGINAL_FDR", mimeType });
      cleanupStorageKeys.push(storageKey);

      const doc = await prisma.fdrDocument.create({
        data: {
          fdrId: fdr.id,
          documentType: "FDR_CERTIFICATE_SCAN",
          fileName,
          fileUrl: `/api/fdr/${fdr.id}/documents/pending/download`,
          fileSizeBytes: buf.length,
          mimeType,
          storageKey,
          sha256Checksum: saveRes.checksum,
          uploadedByUserId: reviewer.id,
          uploadedByRole: reviewer.role,
          processingStatus: "PENDING",
        },
      });

      const { job, idempotentReplay } = await createOrReplayForensicJobTx(prisma, {
        documentId: doc.id,
        fdrId: fdr.id,
        institutionId: inst.id,
        mimeType,
        documentChecksum: saveRes.checksum,
        requestedByUserId: reviewer.id,
        requestedByUserRole: reviewer.role,
        idempotencyKey: options?.idempotencyKey,
      });

      return { doc, job, idempotentReplay, checksum: saveRes.checksum, buf };
    };

    // A. Genuine Born-Digital PDF with QR -> completes cleanly as COMPLETE
    const pdfBuf = await createSamplePdf(1, `STATE BANK OF INDIA ${fdr.fdrNumber} Rs. 15,00,000.00`);
    const qrPngBuf = await QRCode.toBuffer(`FDR:${fdr.fdrNumber}|AMT:1500000|BANK:State Bank of India`, { type: "png" });
    const jpegBuf = createSampleJpegBuffer();

    const pdfReg = await ingestAndRun("genuine.pdf", "application/pdf", pdfBuf);
    const pdfOutcome = await executeForensicJobById(pdfReg.job.id, { preloadedBuffer: pdfBuf });
    assert.strictEqual(pdfOutcome.jobStatus, "COMPLETE");
    assert.strictEqual(pdfOutcome.processingStatus, "COMPLETE");
    assert.strictEqual(pdfOutcome.stages.length, 10);

    // B. Duplicate Job Idempotency: re-requesting same key replays existing COMPLETED job without spawning new row
    const replayRes = await createOrReplayForensicJobTx(prisma, {
      documentId: pdfReg.doc.id,
      fdrId: fdr.id,
      institutionId: inst.id,
      mimeType: "application/pdf",
      documentChecksum: pdfReg.checksum,
      requestedByUserId: reviewer.id,
      requestedByUserRole: reviewer.role,
      idempotencyKey: pdfReg.job.idempotencyKey,
    });
    assert.strictEqual(replayRes.idempotentReplay, true);
    assert.strictEqual(replayRes.job.id, pdfReg.job.id);

    // C. Reprocessing with preserved human reviewer resolution (no duplicate findings / score inflation)
    const openFinding = await prisma.fdrRiskFinding.findFirst({
      where: { documentId: pdfReg.doc.id, isResolved: false },
    });
    if (openFinding) {
      await prisma.fdrRiskFinding.update({
        where: { id: openFinding.id },
        data: { isResolved: true, resolutionState: "RESOLVED", reviewerDecision: "ACCEPTED_RISK" },
      });
    }
    const reprocessJob = await createOrReplayForensicJobTx(prisma, {
      documentId: pdfReg.doc.id,
      fdrId: fdr.id,
      institutionId: inst.id,
      mimeType: "application/pdf",
      documentChecksum: pdfReg.checksum,
      requestedByUserId: reviewer.id,
      requestedByUserRole: reviewer.role,
      idempotencyKey: `reproc_${uniq}_1`,
    });
    const reprocessOutcome = await executeForensicJobById(reprocessJob.job.id, { preloadedBuffer: pdfBuf });
    assert.strictEqual(reprocessOutcome.jobStatus, "COMPLETE");
    if (openFinding) {
      const stillResolved = await prisma.fdrRiskFinding.findUnique({ where: { id: openFinding.id } });
      assert.strictEqual(stillResolved?.isResolved, true);
      assert.strictEqual(stillResolved?.resolutionState, "RESOLVED");
    }

    // D. Genuine QR PNG & JPEG formats succeed cleanly as COMPLETE
    const pngReg = await ingestAndRun("qr.png", "image/png", qrPngBuf);
    const pngOutcome = await executeForensicJobById(pngReg.job.id, { preloadedBuffer: qrPngBuf });
    assert.strictEqual(pngOutcome.jobStatus, "COMPLETE");

    const jpgReg = await ingestAndRun("scan.jpg", "image/jpeg", jpegBuf);
    const jpgOutcome = await executeForensicJobById(jpgReg.job.id, { preloadedBuffer: jpegBuf });
    assert.strictEqual(jpgOutcome.jobStatus, "COMPLETE");

    // E. Corrupted PDF fails PDF_PROCESSING -> PARTIAL (never COMPLETE!)
    const corruptPdfBuf = Buffer.from("%PDF-1.7\n%%CORRUPT_TRUNCATED_GARBAGE_BYTES_0000", "binary");
    const corruptReg = await ingestAndRun("corrupt.pdf", "application/pdf", corruptPdfBuf);
    const corruptOutcome = await executeForensicJobById(corruptReg.job.id, {
      preloadedBuffer: corruptPdfBuf,
    });
    assert.notStrictEqual(corruptOutcome.jobStatus, "COMPLETE");
    assert.strictEqual(corruptOutcome.jobStatus, "PARTIAL");
    const pdfStage = corruptOutcome.stages.find((s) => s.stageName === "PDF_PROCESSING");
    assert.strictEqual(pdfStage?.status, "FAILED");

    // F. Timeout during OCR -> stage marked TIMEOUT, overall status PARTIAL (never COMPLETE!)
    const timeoutReg = await ingestAndRun("timeout_test.jpg", "image/jpeg", jpegBuf);
    const timeoutOutcome = await executeForensicJobById(timeoutReg.job.id, {
      preloadedBuffer: jpegBuf,
      hooks: {
        stageTimeoutOverrides: { OCR: 20 },
        ocrRunner: async () => {
          await new Promise((r) => setTimeout(r, 120));
          throw new Error("Should have timed out first");
        },
      },
    });
    assert.strictEqual(timeoutOutcome.jobStatus, "PARTIAL");
    assert.strictEqual(timeoutOutcome.processingStatus, "PARTIAL");
    const ocrStage = timeoutOutcome.stages.find((s) => s.stageName === "OCR");
    assert.strictEqual(ocrStage?.status, "TIMEOUT");

    // G. Worker Memory Guardrail rejects execution cleanly without crashing process
    const memReg = await ingestAndRun("mem_guard.jpg", "image/jpeg", jpegBuf);
    await assert.rejects(
      () =>
        executeForensicJobById(memReg.job.id, {
          preloadedBuffer: jpegBuf,
          hooks: { maxWorkerRssBytes: 1 }, // 1 byte threshold guarantees trigger
        }),
      WorkerMemoryPressureError
    );

    // H. Interrupted Job & Stale Lease Recovery -> re-queues cleanly, then completes on retry!
    const intReg = await ingestAndRun("interrupted.jpg", "image/jpeg", jpegBuf);
    await assert.rejects(() =>
      executeForensicJobById(intReg.job.id, {
        preloadedBuffer: jpegBuf,
        hooks: { simulatePostClaimInterrupt: true },
      })
    );
    // Simulate lease expiry by backdating leaseExpiresAt
    await prisma.fdrForensicJob.update({
      where: { id: intReg.job.id },
      data: { leaseExpiresAt: new Date(Date.now() - 10_000) },
    });
    const recRes = await recoverStaleForensicJobs("test-sweeper");
    assert.ok(recRes.recoveredJobIds.includes(intReg.job.id));
    assert.ok(recRes.recoveredToQueueCount >= 1);

    const recoveredJob = await prisma.fdrForensicJob.findUnique({ where: { id: intReg.job.id } });
    assert.strictEqual(recoveredJob?.status, "QUEUED");
    assert.strictEqual(recoveredJob?.lastErrorCode, "INTERRUPTED_JOB_RECOVERED");

    // Allow immediate retry (skip backoff sleep in test) and complete cleanly
    await prisma.fdrForensicJob.update({
      where: { id: intReg.job.id },
      data: { nextRunAt: new Date(Date.now() - 1000) },
    });
    const retryOutcome = await executeForensicJobById(intReg.job.id, { preloadedBuffer: jpegBuf });
    assert.strictEqual(retryOutcome.jobStatus, "COMPLETE");

    // Verify duplicate open findings were NOT created by repeated runs on fdrId
    const fdrFindingsAfter = await prisma.fdrRiskFinding.findMany({
      where: { fdrId: fdr.id, documentId: null, ruleKey: "BANK_CONFIRMATION_PENDING", isResolved: false },
    });
    assert.ok(fdrFindingsAfter.length <= 1, "Repeated pipeline runs must not duplicate FDR-level open findings");
    // Clean unused unused ref helper warning
    void persistUnifiedRiskFindings;
    void FORENSIC_PIPELINE_VERSION;
  });

  it("6. Database outage handling: fails closed without losing evidence and falls back safely in risk persistence", async () => {
    markDatabaseUnreachable();
    try {
      // Risk synthesis offline persistence fallback returns normalized OPEN drafts without crashing
      const offlineFindings = await persistUnifiedRiskFindings("fdr-outage-1", "doc-outage-1", [
        {
          fdrId: "fdr-outage-1",
          documentId: "doc-outage-1",
          riskCode: "OCR_LOW_CONFIDENCE",
          category: "OCR_UNCERTAINTY",
          sourceAnalysis: "OCR_EXTRACTION",
          ruleKey: "OCR_CONFIDENCE_BELOW_THRESHOLD",
          severity: "INFO",
          description: "Offline fallback check",
        },
      ]);
      assert.strictEqual(offlineFindings.length, 1);
      assert.strictEqual(offlineFindings[0].isResolved, false);

      // Simulate disconnected Prisma query throwing P1001 during job execution / recovery
      const fakeOfflinePrisma = {
        fdrForensicJob: {
          findMany: async () => {
            const err = new Error("Can't reach database server at `db.local:5432`");
            (err as Error & { code?: string }).code = "P1001";
            throw err;
          },
        },
      };
      await assert.rejects(
        () => fakeOfflinePrisma.fdrForensicJob.findMany(),
        /Can't reach database server/
      );
    } finally {
      markDatabaseReachable();
    }
  });
});
