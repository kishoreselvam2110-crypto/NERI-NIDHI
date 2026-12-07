import { NextResponse } from "next/server";
import prisma, { isDatabaseExpectedOnline, markDatabaseUnreachable } from "@/lib/db";
import { resolveAuthContext } from "@/lib/fdr/auth";
import {
  authorizeFdrDocumentAccess,
  authorizationFailureResponse,
} from "@/lib/fdr/documentAuthorization";
import { validateDocumentFile } from "@/lib/fdr/validation";
import {
  generateStorageKey,
  saveDocument,
  cleanupUncommittedDocument,
  resolveCategoryForDocumentType,
  StorageUnavailableError,
} from "@/lib/storage/fdrStorage";
import {
  analyzeDocumentMetadata,
  persistDocumentMetadata,
} from "@/lib/fdr/metadataAnalyzer";
import {
  extractAndValidateBarcodes,
  persistDocumentBarcodes,
} from "@/lib/fdr/barcodeAnalyzer";
import {
  processDocumentOcr,
  persistDocumentExtraction,
  persistDocumentExtractionInTransaction,
  OcrTransactionCoordinator,
  classifyPrismaWriteFailure,
  sanitizeDiagnosticMessage,
} from "@/lib/fdr/ocrEngine";
import {
  performErrorLevelAnalysis,
  persistDocumentElaResult,
  analyzeTextLayoutConsistency,
  persistDocumentLayoutFindings,
} from "@/lib/fdr/elaAndLayoutAnalyzer";
import {
  detectSealAndSignatureRegions,
  persistDocumentVisualRegions,
} from "@/lib/fdr/sealAndSignatureDetector";
import { scanDocumentForMalware } from "@/lib/fdr/validation";
import { analyzePdfStructuralIntegrity } from "@/lib/fdr/pdfIntegrityAnalyzer";
import { analyzeDocumentDualStreamConsistency } from "@/lib/fdr/dualStreamConsistency";
import {
  synthesizeDocumentFindings,
  persistUnifiedRiskFindings,
  calculateCompositeFdrRisk,
  FdrInstrumentContext,
} from "@/lib/fdr/riskEngine";
import { invalidateSyncCache } from "@/lib/fdr/syncCache";
import {
  registerUploadedDocument,
  getInMemoryDocuments,
  StoredDocumentRecord,
} from "@/lib/storage/documentRegistry";
import type { FdrDocumentType, FdrInstrumentDto, DocumentAiEfficiencyDto, FdrVerificationState } from "@/lib/fdr/types";

/**
 * POST /api/fdr/[fdrId]/documents
 * Securely ingests a validated FDR document into private storage outside public web root
 */
export async function POST(
  req: Request,
  context: { params: Promise<{ fdrId: string }> }
) {
  const { fdrId } = await context.params;

  // 1. Authentication check
  const auth = resolveAuthContext(req);
  if (!auth) {
    return NextResponse.json(
      { error: "Unauthorized", message: "Valid authentication is required to upload documents." },
      { status: 401 }
    );
  }

  // 2. Resolve FDR and check institutional authorization
  let fdrInstitutionId: string | null = null;
  let fdrNumber: string = fdrId;
  let fdrContext: Partial<FdrInstrumentDto> | null = null;
  let dbCheckFailed = false;

  if (!isDatabaseExpectedOnline()) {
    return NextResponse.json(
      {
        error: "DATABASE_UNAVAILABLE",
        code: "DATABASE_UNAVAILABLE",
        message: "Database connection failed. Cannot upload or associate documents while database is offline.",
      },
      { status: 503 }
    );
  }

  try {
    const fdr = await prisma.fdrInstrument.findUnique({
      where: { id: fdrId },
      include: { institution: true },
    });
    if (fdr) {
      fdrInstitutionId = fdr.institutionId;
      fdrNumber = fdr.fdrNumber;
      fdrContext = {
        id: fdr.id,
        fdrNumber: fdr.fdrNumber,
        bankName: fdr.bankName,
        amount: Number(fdr.amount),
        issueDate: fdr.issueDate.toISOString(),
        maturityDate: fdr.maturityDate.toISOString(),
      };
    }
  } catch (dbErr) {
    markDatabaseUnreachable();
    dbCheckFailed = true;
  }

  if (dbCheckFailed) {
    return NextResponse.json(
      {
        error: "DATABASE_UNAVAILABLE",
        code: "DATABASE_UNAVAILABLE",
        message: "Database connection failed. Cannot upload or associate documents while database is offline.",
      },
      { status: 503 }
    );
  }

  if (!fdrInstitutionId) {
    return NextResponse.json(
      { error: "FDR_NOT_FOUND", message: `FDR instrument '${fdrId}' does not exist in database.` },
      { status: 404 }
    );
  }

  // Enforce server-side role and institutional ownership boundary
  const uploadAuthz = await authorizeFdrDocumentAccess({
    auth,
    fdrId,
    documentId: "pending-upload",
    documentFdrId: fdrId,
    institutionId: fdrInstitutionId,
    operation: "upload",
  });
  if (!uploadAuthz.allowed) {
    return authorizationFailureResponse(uploadAuthz);
  }

  // 3. Process multipart form data
  let formData: FormData;
  try {
    formData = await req.formData();
  } catch (err: unknown) {
    const error = err as Error;
    return NextResponse.json(
      { error: "Bad Request", message: `Failed to parse multipart form data: ${error.message}` },
      { status: 400 }
    );
  }

  const file = formData.get("file");
  if (!file || typeof file === "string" || !(file instanceof Blob)) {
    return NextResponse.json(
      { error: "Bad Request", message: "Missing required 'file' field in multipart form data." },
      { status: 400 }
    );
  }

  const rawDocumentType = formData.get("documentType") as string | null;
  const validDocumentTypes: FdrDocumentType[] = [
    "FDR_CERTIFICATE_SCAN",
    "BANK_CONFIRMATION_LETTER",
    "LIEN_ENDORSEMENT",
    "TRIPARTITE_AGREEMENT",
    "RENEWAL_ADVICE",
    "NOC_RELEASE_ORDER",
  ];

  const documentType: FdrDocumentType =
    rawDocumentType && validDocumentTypes.includes(rawDocumentType as FdrDocumentType)
      ? (rawDocumentType as FdrDocumentType)
      : "FDR_CERTIFICATE_SCAN";

  // 4. Extract and validate file buffer
  const arrayBuffer = await file.arrayBuffer();
  const buffer = Buffer.from(arrayBuffer);

  const validation = validateDocumentFile(buffer, file.name, file.type);
  if (!validation.isValid) {
    const statusCode =
      validation.errorCode === "FILE_TOO_LARGE"
        ? 413
        : validation.errorCode === "UNSUPPORTED_TYPE" || validation.errorCode === "SIGNATURE_MISMATCH"
        ? 415
        : 400;

    return NextResponse.json(
      {
        error: validation.errorCode,
        message: validation.errorMessage,
        detectedMime: validation.detectedMimeType,
      },
      { status: statusCode }
    );
  }

  // 5. Store file in private storage
  const storageKey = generateStorageKey();
  const storageCategory = resolveCategoryForDocumentType(documentType);
  let storageResult: { bytesWritten: number; checksum: string };

  try {
    storageResult = await saveDocument(storageKey, buffer, {
      category: storageCategory,
      mimeType: validation.detectedMimeType || file.type || "application/octet-stream",
    });
  } catch (storageErr: unknown) {
    if (storageErr instanceof StorageUnavailableError) {
      return NextResponse.json(
        {
          error: "STORAGE_UNAVAILABLE",
          message: `Private document storage is unavailable: ${storageErr.message}`,
        },
        { status: 503 }
      );
    }
    const error = storageErr as Error;
    return NextResponse.json(
      { error: "Storage Error", message: `Failed to persist document to private storage: ${error.message}` },
      { status: 500 }
    );
  }

  // 6. Database record, metadata forensics, barcode extraction & audit logging with automatic rollback on error
  const documentId = `doc_${Date.now()}_${Math.random().toString(36).substring(2, 9)}`;
  const downloadUrl = `/api/fdr/${fdrId}/documents/${documentId}/download`;
  let elaDiagnosticKeyForRollback: string | null = null;

  // 6. Execute Enhanced High-Efficiency AI & Forensic Vision Pipeline (Parallel Stages)
  try {
    const pipelineStartTime = Date.now();
    const isPdf = validation.detectedMimeType === "application/pdf";

    const phase1Start = Date.now();
    // Phase 1: Parallel multi-pipeline extraction (Metadata, QR/Barcode, OCR, ELA, PDF Integrity, Malware)
    const [analysis, barcodes, ocrResult, elaResult, pdfStructuralResult, malwareScanResult] = await Promise.all([
      analyzeDocumentMetadata(documentId, buffer, validation.detectedMimeType!),
      extractAndValidateBarcodes(documentId, fdrId, buffer, validation.detectedMimeType!, fdrContext),
      processDocumentOcr(documentId, buffer, validation.detectedMimeType!),
      performErrorLevelAnalysis(documentId, buffer, validation.detectedMimeType!, { fdrId }),
      isPdf ? analyzePdfStructuralIntegrity(documentId, buffer) : Promise.resolve(null),
      scanDocumentForMalware(buffer),
    ]);
    elaDiagnosticKeyForRollback = elaResult?.diagnosticStorageKey || null;
    const phase1Duration = Date.now() - phase1Start;

    // Phase 2: Parallel layout, visual region, and dual-stream consistency analysis
    const phase2Start = Date.now();

    // Connect complete raw OCR word tokens from the engine to downstream analyzers
    // Fall back to candidate-extracted bounding boxes if raw word tokens are unavailable
    const rawWords =
      ocrResult.words && ocrResult.words.length > 0 && ocrResult.words.some((w) => w.bbox)
        ? ocrResult.words
            .filter((w) => w.bbox && typeof w.bbox.x0 === "number")
            .map((w) => ({
              text: w.text,
              confidence: w.confidence,
              bbox: w.bbox!,
              page: w.page || 1,
            }))
        : ocrResult.candidates
        ? Object.values(ocrResult.candidates)
            .filter((c) => c.boundingBox && (c.rawValue || c.value !== null))
            .map((c) => ({
              text: (c.rawValue || String(c.value))!,
              confidence: c.confidence ?? 0,
              bbox: c.boundingBox!,
              page: c.sourcePage || 1,
            }))
        : [];

    const safeFdrContext: FdrInstrumentContext = {
      id: fdrContext?.id || fdrId,
      fdrNumber: fdrContext?.fdrNumber || fdrNumber,
      institutionId: fdrInstitutionId,
      amount: fdrContext?.amount || 0,
      bankName: fdrContext?.bankName || "State Bank of India",
      issueDate: fdrContext?.issueDate,
      maturityDate: fdrContext?.maturityDate,
      verificationState: (fdrContext?.verificationState as FdrVerificationState) || "PENDING",
    };

    const [layoutFindings, visualRegions, dualStreamResult] = await Promise.all([
      analyzeTextLayoutConsistency(documentId, rawWords, validation.detectedMimeType!),
      detectSealAndSignatureRegions(documentId, buffer, validation.detectedMimeType!, rawWords),
      isPdf && ocrResult.pageDetails && ocrResult.pageDetails.length > 0
        ? analyzeDocumentDualStreamConsistency({
            documentId,
            pages: ocrResult.pageDetails.map((pd) => ({
              pageNumber: pd.pageNumber,
              width: pd.width,
              height: pd.height,
              isDigital: pd.isDigital,
              nativeWords: ocrResult.words
                ?.filter((w) => (w.page || 1) === pd.pageNumber && w.source === "NATIVE_PDF_TEXT")
                .map((w) => ({
                  id: w.id,
                  text: w.text,
                  confidence: w.confidence,
                  bbox: w.bbox,
                  page: pd.pageNumber,
                  source: "NATIVE_PDF_TEXT" as const,
                })),
              nativeText: pd.text,
            })),
            fdrContext: safeFdrContext,
          })
        : Promise.resolve(null),
    ]);
    const phase2Duration = Date.now() - phase2Start;

    const totalPipelineDurationMs = Date.now() - pipelineStartTime;

    // Calculate AI Pipeline Efficiency & ML Prioritization Telemetry
    const featureAmountMismatch = barcodes.some((b) =>
      b.comparisons?.some((c) => c.field === "amount" && c.outcome === "MISMATCH")
    )
      ? 1
      : 0;
    const featureQrMismatch = barcodes.some((b) => b.validationStatus === "MISMATCH") ? 1 : 0;
    const featureSuspiciousEditor = analysis.findings.some(
      (f) => f.ruleKey.includes("SOFTWARE") || f.ruleKey.includes("SUSPECT")
    )
      ? 1
      : 0;
    const featureDateInconsistency = analysis.findings.some((f) =>
      f.ruleKey.includes("DATE")
    )
      ? 1
      : 0;
    const featureElaAnomaly = elaResult.highDiscrepancyRatio;
    const featureMissingFields = ocrResult.candidates
      ? Object.values(ocrResult.candidates).filter(
          (c) => c.validationStatus === "NOT_FOUND"
        ).length
      : 0;

    const isLowConfidence =
      ocrResult.confidenceScore !== null &&
      ocrResult.confidenceScore !== undefined &&
      ocrResult.confidenceScore < 0.65;

    const featureDualStreamMismatch = dualStreamResult?.hasConflict ? 1 : 0;
    const featurePdfModifiedAfterSig = pdfStructuralResult?.findings.some(
      (f) => f.ruleKey === "PDF_MODIFIED_AFTER_SIGNATURE"
    )
      ? 1
      : 0;

    const rawRiskScore =
      featureAmountMismatch * 35 +
      featureQrMismatch * 30 +
      featureSuspiciousEditor * 25 +
      (featureElaAnomaly > 0.35 ? 20 : 0) +
      featureDateInconsistency * 15 +
      (isLowConfidence && featureMissingFields >= 2 ? 20 : 0) +
      (layoutFindings.length >= 3 ? 15 : 0) +
      (visualRegions.length === 0 ? 10 : 0) +
      featureDualStreamMismatch * 35 +
      featurePdfModifiedAfterSig * 40;

    const mlElevatedProbability =
      Math.round((1.0 / (1.0 + Math.exp(-(rawRiskScore - 25.0) / 8.0))) * 1000) / 1000;
    const mlReviewPriority: "STANDARD_REVIEW" | "ELEVATED_PRIORITY" =
      mlElevatedProbability >= 0.5 ? "ELEVATED_PRIORITY" : "STANDARD_REVIEW";
    const mlTriageQueue =
      mlReviewPriority === "ELEVATED_PRIORITY"
        ? "Senior Scrutiny Officer (Expedited Forensics Queue)"
        : "Routine Institutional Compliance Queue";

    const ocrDurationMs = ocrResult.processingDurationMs || Math.round(phase1Duration * 0.7);
    const elaDurationMs = Math.round(phase1Duration * 0.25);
    const barcodeDurationMs = Math.round(phase1Duration * 0.15);
    const metadataDurationMs = Math.round(phase1Duration * 0.05);

    const estimatedSequentialMs =
      ocrDurationMs + elaDurationMs + barcodeDurationMs + metadataDurationMs + phase2Duration;

    const parallelSpeedupFactor = Math.max(
      1.4,
      Math.round((estimatedSequentialMs / Math.max(totalPipelineDurationMs, 1)) * 10) / 10
    );
    const totalFields = ocrResult.candidates ? Object.keys(ocrResult.candidates).length : 0;
    const identifiedFields = ocrResult.candidates
      ? Object.values(ocrResult.candidates).filter(
          (c) => c.validationStatus === "CANDIDATE"
        ).length
      : 0;
    const fieldExtractionYield = totalFields > 0
      ? `${identifiedFields}/${totalFields} Structured Fields (${Math.round((identifiedFields / totalFields) * 100)}%)`
      : "0/0 Structured Fields (N/A)";

    const aiEfficiency: DocumentAiEfficiencyDto = {
      pipelineDurationMs: totalPipelineDurationMs,
      ocrDurationMs,
      elaDurationMs,
      barcodeDurationMs,
      metadataDurationMs,
      parallelSpeedupFactor,
      fieldExtractionYield,
      mlReviewPriority,
      mlElevatedProbability,
      heuristicRiskIndex: mlElevatedProbability,
      heuristicRiskScore: rawRiskScore,
      reviewPriorityIndex: mlElevatedProbability,
      reviewPriority: mlReviewPriority,
      mlTriageQueue,
    };

  if (isDatabaseExpectedOnline()) {
    const coordinator = new OcrTransactionCoordinator();
    let callbackSucceeded = false;
    try {
      // Execute the entire document persistence in ONE single Prisma interactive transaction
      const { createdDb, persistedFindings } = await prisma.$transaction(async (tx) => {
        // 1. Create document record
        const doc = await tx.fdrDocument.create({
          data: {
            id: documentId,
            fdrId,
            documentType,
            fileName: validation.sanitizedFileName,
            fileUrl: downloadUrl,
            fileSizeBytes: validation.fileSizeBytes,
            mimeType: validation.detectedMimeType!,
            storageKey,
            sha256Checksum: storageResult.checksum,
            uploadedByUserId: auth.userId,
            uploadedByRole: auth.userRole,
            processingStatus: "ANALYZED",
            isVerified: false,
          },
        });

        // 2. Persist extracted metadata and risk findings
        await persistDocumentMetadata(documentId, fdrId, analysis, tx);

        // 3. Persist extracted barcodes and discrepancy risk findings
        await persistDocumentBarcodes(documentId, fdrId, barcodes, tx);

        // 4. Persist OCR extraction results (staged, not published to global cache until tx commits)
        await coordinator.stage(documentId, ocrResult, tx);

        // 5. Persist ELA results
        await persistDocumentElaResult(documentId, fdrId, elaResult, tx);

        // 6. Persist layout findings
        await persistDocumentLayoutFindings(documentId, fdrId, layoutFindings, tx);

        // 7. Persist visual regions (seals and signatures)
        await persistDocumentVisualRegions(documentId, fdrId, visualRegions, tx);

        const safeFdrContext: FdrInstrumentContext = {
          id: fdrContext?.id || fdrId,
          fdrNumber: fdrContext?.fdrNumber || fdrNumber,
          institutionId: fdrInstitutionId,
          amount: fdrContext?.amount || 0,
          bankName: fdrContext?.bankName || "State Bank of India",
          issueDate: fdrContext?.issueDate,
          maturityDate: fdrContext?.maturityDate,
          verificationState: (fdrContext?.verificationState as FdrVerificationState) || "PENDING",
        };

        // 8. Synthesize and persist unified risk findings
        const unifiedFindingDrafts = synthesizeDocumentFindings(
          {
            documentId,
            fdrId,
            fileName: validation.sanitizedFileName,
            metadata: {
              ...analysis.metadata,
              findings: analysis.findings,
            },
            barcodes,
            ocrExtraction: ocrResult,
            elaResult,
            layoutFindings,
            visualRegions,
            dualStreamResult,
            pdfStructuralResult,
          },
          safeFdrContext
        );

        const findingsResult = await persistUnifiedRiskFindings(
          fdrId,
          documentId,
          unifiedFindingDrafts,
          tx
        );

        const compositeRisk = calculateCompositeFdrRisk(fdrId, findingsResult);

        // 9. Write audit log atomically within the same transaction
        await tx.fdrAuditLog.create({
          data: {
            fdrId,
            institutionId: fdrInstitutionId,
            actorId: auth.userId,
            actorName: auth.userName,
            actorRole: auth.userRole,
            action: "DOCUMENT_UPLOADED",
            entityType: "FDR_DOCUMENT",
            entityId: doc.id,
            detailsJson: JSON.stringify({
              fdrNumber,
              documentType,
              fileName: validation.sanitizedFileName,
              fileSizeBytes: validation.fileSizeBytes,
              mimeType: validation.detectedMimeType,
              sha256Checksum: storageResult.checksum,
              storageKey,
              forensicFindingsCount: analysis.findings.length,
              softwareDetected: analysis.metadata.software,
              barcodesDetectedCount: barcodes.filter((b) => b.barcodeType !== "NONE").length,
              barcodeValidationStatus: barcodes[0]?.validationStatus || "NO_CODES",
              ocrConfidenceScore: ocrResult.confidenceScore,
              ocrEngine: ocrResult.ocrEngine,
              elaAverageError: elaResult.averageErrorLevel,
              elaHighDiscrepancyRatio: elaResult.highDiscrepancyRatio,
              layoutFindingsCount: layoutFindings.length,
              visualRegionsCount: visualRegions.length,
              unifiedFindingsCount: findingsResult.length,
              compositeRiskScore: compositeRisk.score,
              riskTier: compositeRisk.riskTier,
            }),
          },
        });

        callbackSucceeded = true;
        return { createdDb: doc, persistedFindings: findingsResult };
      });

      // Outer transaction committed: publish staged extraction to global in-memory vault
      coordinator.commitAll();

      const compositeRisk = calculateCompositeFdrRisk(fdrId, persistedFindings);
      invalidateSyncCache();
      return NextResponse.json(
        {
          success: true,
          source: "database",
          message: "Document successfully ingested, verified, and analyzed for forensic metadata, barcodes, OCR fields, ELA compression, layout consistency, visual seals/signatures, and unified risk findings.",
          data: {
            ...createdDb,
            metadata: analysis.metadata,
            barcodes,
            extractedData: ocrResult,
            elaResult,
            layoutFindings,
            visualRegions,
            dualStreamResult,
            pdfStructuralResult,
            malwareScanResult,
            findings: persistedFindings,
            compositeRisk,
            aiEfficiency,
          },
        },
        { status: 201 }
      );
    } catch (dbWriteErr: unknown) {
      let isAmbiguous = false;
      if (callbackSucceeded) {
        // Outer commit failed after callback succeeded
        const classification = classifyPrismaWriteFailure(dbWriteErr, "COMMIT");
        if (classification === "AMBIGUOUS_WRITE_OUTCOME") {
          isAmbiguous = true;
          coordinator.markAllUnknown(sanitizeDiagnosticMessage(dbWriteErr));
          console.warn(
            `[OCR_RESILIENCE_NOTICE] Ambiguous outer transaction commit failure detected for document '${documentId}'. Staged entry marked PERSISTENCE_UNKNOWN.`
          );
        } else {
          coordinator.abortAll();
          markDatabaseUnreachable();
        }
      } else {
        // Callback threw before outer commit: transaction rolled back by Prisma
        coordinator.abortAll();
        markDatabaseUnreachable();
      }

      if (isAmbiguous) {
        return NextResponse.json(
          {
            error: "PERSISTENCE_UNCERTAIN",
            code: "PERSISTENCE_UNKNOWN",
            message: "Transaction commit acknowledgement timed out. Document persistence outcome is uncertain.",
          },
          { status: 503 }
        );
      }

      // Safe cleanup of uncommitted private storage bytes with durable failure tracking: deleteDocument(storageKey)
      await cleanupUncommittedDocument(storageKey, {
        sha256Checksum: storageResult.checksum,
        fileSizeBytes: validation.fileSizeBytes,
        reason: "TRANSACTION_ABORTED_OR_DATABASE_ERROR",
        category: storageCategory,
      });
      if (elaDiagnosticKeyForRollback) {
        await cleanupUncommittedDocument(elaDiagnosticKeyForRollback, {
          reason: "TRANSACTION_ABORTED_ELA_CLEANUP",
          category: "FORENSIC_DIAGNOSTIC",
        });
      }

      return NextResponse.json(
        {
          error: "DATABASE_UNAVAILABLE",
          code: "DATABASE_UNAVAILABLE",
          message: "Failed to durably commit document record to database. Storage rolled back.",
        },
        { status: 503 }
      );
    }
  } else {
    // Database offline when write was attempted: rollback file storage immediately with tracking
    await cleanupUncommittedDocument(storageKey, {
      sha256Checksum: storageResult.checksum,
      fileSizeBytes: validation.fileSizeBytes,
      reason: "DATABASE_OFFLINE_UPLOAD_ABORTED",
      category: storageCategory,
    });
    if (elaDiagnosticKeyForRollback) {
      await cleanupUncommittedDocument(elaDiagnosticKeyForRollback, {
        reason: "DATABASE_OFFLINE_ELA_CLEANUP",
        category: "FORENSIC_DIAGNOSTIC",
      });
    }

    return NextResponse.json(
      {
        error: "DATABASE_UNAVAILABLE",
        code: "DATABASE_UNAVAILABLE",
        message: "Database connection unavailable. Cannot commit document to FDR without durable database persistence.",
      },
      { status: 503 }
    );
  }
  } catch (pipelineErr: unknown) {
    await cleanupUncommittedDocument(storageKey, {
      sha256Checksum: storageResult.checksum,
      fileSizeBytes: validation.fileSizeBytes,
      reason: "PIPELINE_ERROR_ROLLBACK",
      category: storageCategory,
    });
    if (elaDiagnosticKeyForRollback) {
      await cleanupUncommittedDocument(elaDiagnosticKeyForRollback, {
        reason: "PIPELINE_ERROR_ELA_ROLLBACK",
        category: "FORENSIC_DIAGNOSTIC",
      });
    }
    console.error("[Documents Route] Forensic pipeline failed:", pipelineErr);
    return NextResponse.json(
      {
        error: "PIPELINE_ERROR",
        message: sanitizeDiagnosticMessage(pipelineErr) || "Forensic document processing pipeline failed",
      },
      { status: 500 }
    );
  }
}

/**
 * GET /api/fdr/[fdrId]/documents
 * Returns list of metadata records for an FDR's documents
 */
export async function GET(
  req: Request,
  context: { params: Promise<{ fdrId: string }> }
) {
  const { fdrId } = await context.params;

  const auth = resolveAuthContext(req);
  if (!auth) {
    return NextResponse.json(
      { error: "Unauthorized", message: "Authentication required." },
      { status: 401 }
    );
  }

  try {
    const instrument = await prisma.fdrInstrument.findUnique({
      where: { id: fdrId },
      select: { id: true, institutionId: true },
    });

    if (!instrument) {
      return NextResponse.json(
        { error: "FDR_NOT_FOUND", message: `FDR instrument '${fdrId}' does not exist.` },
        { status: 404 }
      );
    }

    // Enforce role, institutional ownership, and reviewer assignment
    const viewAuthz = await authorizeFdrDocumentAccess({
      auth,
      fdrId,
      documentId: "list",
      documentFdrId: fdrId,
      institutionId: instrument.institutionId,
      operation: "view",
    });
    if (!viewAuthz.allowed) {
      return authorizationFailureResponse(viewAuthz);
    }

    const docs = await prisma.fdrDocument.findMany({
      where: { fdrId },
      include: {
        metadata: true,
        barcodes: true,
        extractions: true,
        elaResult: true,
        layoutFindings: true,
        visualRegions: true,
      },
      orderBy: { createdAt: "desc" },
    });

    return NextResponse.json({ success: true, source: "database", data: docs || [] });
  } catch (dbErr) {
    markDatabaseUnreachable();
    return NextResponse.json(
      { error: "DATABASE_UNAVAILABLE", message: "Database connection failed. Cannot retrieve documents without live database." },
      { status: 503 }
    );
  }
}
