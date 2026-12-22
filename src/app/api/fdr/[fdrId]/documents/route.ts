import { NextResponse } from "next/server";
import prisma, { isDatabaseExpectedOnline, markDatabaseUnreachable } from "@/lib/db";
import { requireApiAuth } from "@/lib/fdr/auth";
import {
  authorizeFdrDocumentAccess,
  authorizationFailureResponse,
} from "@/lib/fdr/documentAuthorization";
import { validateDocumentFile, inspectPdfDocumentBounds } from "@/lib/fdr/validation";
import {
  generateStorageKey,
  saveDocument,
  cleanupUncommittedDocument,
  resolveCategoryForDocumentType,
  StorageUnavailableError,
} from "@/lib/storage/fdrStorage";
import {
  classifyPrismaWriteFailure,
  sanitizeDiagnosticMessage,
} from "@/lib/fdr/ocrEngine";
import {
  createOrReplayForensicJobTx,
  enqueueDetachedForensicJobExecution,
  executeForensicJobById,
  recoverStaleForensicJobs,
  WorkerMemoryPressureError,
} from "@/lib/fdr/forensicPipelineOrchestrator";
import { recordFdrAuditLogTx } from "@/lib/fdr/auditLog";
import { invalidateSyncCache } from "@/lib/fdr/syncCache";
import type { FdrDocumentType, FdrInstrumentDto } from "@/lib/fdr/types";

/**
 * POST /api/fdr/[fdrId]/documents
 * Securely ingests a validated FDR document into private storage outside public web root
 */
export async function POST(
  req: Request,
  context: { params: Promise<{ fdrId: string }> }
) {
  const { fdrId } = await context.params;

  const authResult = await requireApiAuth(
    req,
    "Valid authentication is required to upload documents."
  );
  if (!authResult.ok) return authResult.response;
  const auth = authResult.auth;

  // 2. Resolve FDR and check institutional/jurisdiction/capability authorization
  let fdrInstitutionId: string | null = null;
  let fdrInstitutionMeta: {
    id: string;
    regionCode: string | null;
    state: string | null;
    district: string | null;
    verificationStatus: string;
  } | null = null;
  let fdrCreatedByUserId: string | null = null;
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
      fdrCreatedByUserId = fdr.createdByUserId;
      fdrInstitutionMeta = fdr.institution;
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

  // Enforce server-side role, jurisdiction, and institutional ownership boundary
  const uploadAuthz = await authorizeFdrDocumentAccess({
    auth,
    fdrId,
    documentId: "pending-upload",
    documentFdrId: fdrId,
    institutionId: fdrInstitutionId,
    institution: fdrInstitutionMeta,
    createdByUserId: fdrCreatedByUserId,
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

  const url = new URL(req.url);
  const rawMode =
    url.searchParams.get("mode") ||
    (formData.get("executionMode") as string | null) ||
    req.headers.get("x-forensic-mode");
  const isAsyncRequested =
    rawMode?.toLowerCase() === "async" || rawMode?.toUpperCase() === "ASYNC_DURABLE";
  const clientIdempotencyKey =
    (formData.get("idempotencyKey") as string | null) ||
    req.headers.get("idempotency-key") ||
    undefined;

  const validation = validateDocumentFile(buffer, file.name, file.type);
  if (!validation.isValid) {
    const statusCode =
      validation.errorCode === "FILE_TOO_LARGE"
        ? 413
        : validation.errorCode === "UNSUPPORTED_TYPE" || validation.errorCode === "SIGNATURE_MISMATCH"
        ? 415
        : validation.errorCode === "DIMENSIONS_EXCEEDED" || validation.errorCode === "PIXELS_EXCEEDED"
        ? 422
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

  // Enforce hard PDF page-count limit cleanly before persisting bytes
  if (validation.detectedMimeType === "application/pdf") {
    const pdfBounds = await inspectPdfDocumentBounds(buffer);
    if (pdfBounds.errorCode === "PDF_PAGE_LIMIT_EXCEEDED") {
      return NextResponse.json(
        {
          error: pdfBounds.errorCode,
          message: pdfBounds.errorMessage,
          pageCount: pdfBounds.pageCount,
        },
        { status: 422 }
      );
    }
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

  // 6. Durable Document Registration + Forensic Pipeline Job Enqueue + Orchestrated Execution
  const documentId = `doc_${Date.now()}_${Math.random().toString(36).substring(2, 9)}`;
  const downloadUrl = `/api/fdr/${fdrId}/documents/${documentId}/download`;

  if (!isDatabaseExpectedOnline()) {
    await cleanupUncommittedDocument(storageKey, {
      sha256Checksum: storageResult.checksum,
      fileSizeBytes: validation.fileSizeBytes,
      reason: "DATABASE_OFFLINE_UPLOAD_ABORTED",
      category: storageCategory,
    });
    return NextResponse.json(
      {
        error: "DATABASE_UNAVAILABLE",
        code: "DATABASE_UNAVAILABLE",
        message: "Database connection unavailable. Cannot commit document to FDR without durable database persistence.",
      },
      { status: 503 }
    );
  }

  let createdDoc: Awaited<ReturnType<typeof prisma.fdrDocument.create>>;
  let createdJob: Awaited<ReturnType<typeof createOrReplayForensicJobTx>>["job"];

  try {
    const registration = await prisma.$transaction(async (tx) => {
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
          processingStatus: "PENDING",
          isVerified: false,
        },
      });

      const { job } = await createOrReplayForensicJobTx(tx, {
        documentId: doc.id,
        fdrId,
        institutionId: fdrInstitutionId!,
        mimeType: validation.detectedMimeType!,
        documentChecksum: storageResult.checksum,
        requestedByUserId: auth.userId,
        requestedByUserRole: auth.userRole,
        executionMode: isAsyncRequested ? "ASYNC_DURABLE" : "SYNC_BOUNDED",
        idempotencyKey: clientIdempotencyKey,
        validationSummary: `Validated ${validation.sanitizedFileName} (${validation.detectedMimeType}, ${validation.fileSizeBytes} bytes, sha256=${storageResult.checksum.slice(0, 12)}...).`,
      });

      await recordFdrAuditLogTx(tx, {
        fdrId,
        institutionId: fdrInstitutionId,
        actorId: auth.userId,
        actorName: auth.userName,
        actorRole: auth.userRole,
        action: "DOCUMENT_UPLOADED",
        entityType: "FDR_DOCUMENT",
        entityId: doc.id,
        reason: `Uploaded document queued for durable 10-stage forensic pipeline (${isAsyncRequested ? "ASYNC_DURABLE" : "SYNC_BOUNDED"}).`,
        afterState: {
          documentId: doc.id,
          jobId: job.id,
          storageKey,
          sha256Checksum: storageResult.checksum,
          mimeType: validation.detectedMimeType,
        },
      });

      return { doc, job };
    });

    createdDoc = registration.doc;
    createdJob = registration.job;
  } catch (dbWriteErr: unknown) {
    const classification = classifyPrismaWriteFailure(dbWriteErr, "COMMIT");
    if (classification === "AMBIGUOUS_WRITE_OUTCOME") {
      return NextResponse.json(
        {
          error: "PERSISTENCE_UNCERTAIN",
          code: "PERSISTENCE_UNKNOWN",
          message: "Transaction commit acknowledgement timed out. Document persistence outcome is uncertain.",
        },
        { status: 503 }
      );
    }
    markDatabaseUnreachable();
    await cleanupUncommittedDocument(storageKey, {
      sha256Checksum: storageResult.checksum,
      fileSizeBytes: validation.fileSizeBytes,
      reason: "TRANSACTION_ABORTED_OR_DATABASE_ERROR",
      category: storageCategory,
    });
    return NextResponse.json(
      {
        error: "DATABASE_UNAVAILABLE",
        code: "DATABASE_UNAVAILABLE",
        message: "Failed to durably commit document record to database. Storage rolled back.",
      },
      { status: 503 }
    );
  }

  // ASYNC_DURABLE mode: return 202 Accepted immediately and execute job in detached bounded worker
  if (isAsyncRequested) {
    enqueueDetachedForensicJobExecution(createdJob.id, buffer);
    invalidateSyncCache();
    return NextResponse.json(
      {
        success: true,
        async: true,
        source: "database",
        jobId: createdJob.id,
        status: createdJob.status,
        statusUrl: `/api/fdr/${fdrId}/documents/${createdDoc.id}/pipeline`,
        message: "Document stored privately and queued for background 10-stage forensic processing.",
        data: {
          ...createdDoc,
          job: createdJob,
        },
      },
      { status: 202 }
    );
  }

  // SYNC_BOUNDED mode: execute the exact same durable job with bounded concurrency & timeouts
  try {
    await recoverStaleForensicJobs().catch(() => undefined);
    const outcome = await executeForensicJobById(createdJob.id, {
      preloadedBuffer: buffer,
    });
    invalidateSyncCache();

    return NextResponse.json(
      {
        success: true,
        source: "database",
        jobId: outcome.jobId,
        jobStatus: outcome.jobStatus,
        processingStatus: outcome.processingStatus,
        statusUrl: `/api/fdr/${fdrId}/documents/${createdDoc.id}/pipeline`,
        message:
          outcome.jobStatus === "COMPLETE"
            ? "Document successfully ingested and completed all required forensic pipeline stages."
            : `Document ingested cleanly; forensic pipeline finished with status '${outcome.jobStatus}' (see stage diagnostics).`,
        data: {
          ...createdDoc,
          processingStatus: outcome.processingStatus,
          jobId: outcome.jobId,
          jobStatus: outcome.jobStatus,
          stages: outcome.stages,
          metadata: outcome.metadata,
          barcodes: outcome.barcodes,
          extractedData: outcome.extractedData,
          elaResult: outcome.elaResult,
          layoutFindings: outcome.layoutFindings,
          visualRegions: outcome.visualRegions,
          dualStreamResult: outcome.dualStreamResult,
          pdfStructuralResult: outcome.pdfStructuralResult,
          malwareScanResult: outcome.malwareScanResult,
          findings: outcome.findings,
          compositeRisk: outcome.compositeRisk,
          aiEfficiency: outcome.aiEfficiency,
        },
      },
      { status: 201 }
    );
  } catch (pipelineErr: unknown) {
    // Preserve committed private document and QUEUED/retryable job rather than deleting evidence on transient timeout/memory pressure
    if (pipelineErr instanceof WorkerMemoryPressureError) {
      enqueueDetachedForensicJobExecution(createdJob.id);
      return NextResponse.json(
        {
          success: true,
          async: true,
          source: "database",
          jobId: createdJob.id,
          status: "QUEUED",
          statusUrl: `/api/fdr/${fdrId}/documents/${createdDoc.id}/pipeline`,
          message: pipelineErr.message,
          data: {
            ...createdDoc,
            processingStatus: "PENDING",
            jobId: createdJob.id,
          },
        },
        { status: 202 }
      );
    }

    console.error("[Documents Route] Orchestrated forensic job failed:", pipelineErr);
    return NextResponse.json(
      {
        success: false,
        error: "PIPELINE_DEGRADED",
        jobId: createdJob.id,
        statusUrl: `/api/fdr/${fdrId}/documents/${createdDoc.id}/pipeline`,
        message:
          sanitizeDiagnosticMessage(pipelineErr) ||
          "Forensic pipeline execution failed; uploaded evidence and job record preserved for retry.",
        data: {
          ...createdDoc,
          processingStatus: "PARTIAL",
          jobId: createdJob.id,
        },
      },
      { status: 202 }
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

  const authResult = await requireApiAuth(req, "Authentication required.");
  if (!authResult.ok) return authResult.response;
  const auth = authResult.auth;

  try {
    const instrument = await prisma.fdrInstrument.findUnique({
      where: { id: fdrId },
      include: { institution: true },
    });

    if (!instrument) {
      return NextResponse.json(
        { error: "FDR_NOT_FOUND", message: `FDR instrument '${fdrId}' does not exist.` },
        { status: 404 }
      );
    }

    // Enforce role, institutional ownership, jurisdiction, and reviewer assignment
    const viewAuthz = await authorizeFdrDocumentAccess({
      auth,
      fdrId,
      documentId: "list",
      documentFdrId: fdrId,
      institutionId: instrument.institutionId,
      institution: instrument.institution,
      createdByUserId: instrument.createdByUserId,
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
