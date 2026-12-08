import { NextResponse } from "next/server";
import prisma, { markDatabaseUnreachable } from "@/lib/db";
import { resolveAuthContextAsync } from "@/lib/fdr/auth";
import {
  authorizeFdrDocumentAccess,
  authorizationFailureResponse,
} from "@/lib/fdr/documentAuthorization";
import {
  InvalidStorageKeyError,
  resolveCategoryForDocumentType,
  retrieveDocument,
  StorageUnavailableError,
} from "@/lib/storage/fdrStorage";
import {
  processDocumentOcr,
  persistDocumentExtraction,
  getInMemoryExtraction,
  REGULATORY_OCR_DISCLAIMER,
  OCR_ENGINE_NAME,
  OCR_ENGINE_VERSION,
} from "@/lib/fdr/ocrEngine";
import { findInMemoryDocument } from "@/lib/storage/documentRegistry";
import {
  resolveOcrConfidencePair,
  type DocumentOcrExtractionResultDto,
  type OcrConfidenceStatus,
} from "@/lib/fdr/types";

/**
 * GET /api/fdr/[fdrId]/documents/[documentId]/ocr
 * Retrieves true engine-extracted text, candidate FDR fields, and provenance.
 */
export async function GET(
  req: Request,
  context: { params: Promise<{ fdrId: string; documentId: string }> }
) {
  const { fdrId, documentId } = await context.params;

  // 1. Authenticate user
  const auth = await resolveAuthContextAsync(req);
  if (!auth) {
    return NextResponse.json(
      { error: "Unauthorized", message: "Valid authentication is required to inspect OCR extractions." },
      { status: 401 }
    );
  }

  // 2. Query document and extraction
  let institutionId: string | null = null;
  let documentType: string = "FDR_CERTIFICATE_SCAN";
  let storageKey: string | null = null;
  let mimeType: string = "application/pdf";

  try {
    const dbDoc = await prisma.fdrDocument.findUnique({
      where: { id: documentId },
      include: {
        fdr: true,
        extractions: {
          include: { corrections: true },
        },
      },
    });

    if (dbDoc) {
      institutionId = dbDoc.fdr.institutionId;
      documentType = dbDoc.documentType;
      storageKey = dbDoc.storageKey;
      mimeType = dbDoc.mimeType;

      const getAuthz = await authorizeFdrDocumentAccess({
        auth,
        fdrId,
        documentId,
        documentFdrId: dbDoc.fdrId,
        institutionId,
        operation: "forensic",
      });
      if (!getAuthz.allowed) {
        return authorizationFailureResponse(getAuthz);
      }

      if (dbDoc.extractions && dbDoc.extractions.length > 0) {
        const ext = dbDoc.extractions[0];
        const candidates = ext.provenanceJson ? JSON.parse(ext.provenanceJson) : {};
        const corrections = ext.corrections.map((c) => ({
          id: c.id,
          extractionId: c.extractionId,
          fieldName: c.fieldName,
          originalValue: c.originalValue,
          correctedValue: c.correctedValue,
          correctedByUserId: c.correctedByUserId,
          correctedByUserName: c.correctedByUserName,
          correctedByUserRole: c.correctedByUserRole,
          justification: c.justification,
          createdAt: c.createdAt.toISOString(),
        }));

        let rawJson: Record<string, unknown> | null = null;
        try {
          rawJson = ext.rawExtractionJson ? JSON.parse(ext.rawExtractionJson) : null;
        } catch {
          rawJson = null;
        }

        // Canonical confidence status and score resolution with observable diagnostics
        const { confidenceStatus, confidenceScore, diagnostic, diagnosticMessage } =
          resolveOcrConfidencePair(ext.confidenceStatus, ext.confidenceScore, {
            documentId: ext.documentId,
          });

        const resultDto: DocumentOcrExtractionResultDto = {
          id: ext.id,
          documentId: ext.documentId,
          extractedFdrNumber: ext.extractedFdrNumber,
          extractedAmount: ext.extractedAmount ? Number(ext.extractedAmount) : null,
          extractedBankName: ext.extractedBankName,
          extractedIfsc: ext.extractedIfsc,
          extractedIssueDate: ext.extractedIssueDate?.toISOString() || null,
          extractedMaturityDate: ext.extractedMaturityDate?.toISOString() || null,
          extractedInstitutionName: ext.extractedInstitutionName,
          confidenceScore,
          confidenceStatus,
          diagnostic,
          ...(diagnosticMessage ? { diagnosticMessage } : {}),
          ocrEngine: ext.ocrEngine || OCR_ENGINE_NAME,
          ocrVersion: ext.ocrVersion || OCR_ENGINE_VERSION,
          processingDurationMs: ext.processingDurationMs || 0,
          extractedText: rawJson && typeof rawJson.text === "string" ? rawJson.text : "",
          pageCount: rawJson && typeof rawJson.pageCount === "number" ? rawJson.pageCount : 1,
          status: ext.status as "COMPLETED" | "PARTIAL" | "FAILED",
          candidates,
          corrections,
          words: rawJson && Array.isArray(rawJson.words) ? (rawJson.words as DocumentOcrExtractionResultDto["words"]) : [],
          pipelineMode: rawJson?.pipelineMode as DocumentOcrExtractionResultDto["pipelineMode"],
          nativeText: typeof rawJson?.nativeText === "string" ? rawJson.nativeText : undefined,
          ocrText: typeof rawJson?.ocrText === "string" ? rawJson.ocrText : undefined,
          pageDetails: Array.isArray(rawJson?.pageDetails) ? (rawJson.pageDetails as DocumentOcrExtractionResultDto["pageDetails"]) : undefined,
          documentResult: (rawJson?.documentResult || rawJson?.hierarchy) as DocumentOcrExtractionResultDto["documentResult"],
          hierarchy: (rawJson?.hierarchy || rawJson?.documentResult) as DocumentOcrExtractionResultDto["hierarchy"],
          pages: Array.isArray(rawJson?.pages) ? (rawJson.pages as DocumentOcrExtractionResultDto["pages"]) : undefined,
          createdAt: ext.createdAt.toISOString(),
        };

        return NextResponse.json({
          success: true,
          source: "database",
          persistenceStatus: "PERSISTED",
          documentId,
          fdrId,
          data: resultDto,
          regulatoryNotice: REGULATORY_OCR_DISCLAIMER,
        });
      }
    }
  } catch {
    markDatabaseUnreachable();
    return NextResponse.json(
      {
        error: "Service Unavailable",
        code: "DATABASE_UNAVAILABLE",
        message: "Database connection unavailable. Cannot retrieve authentic OCR records.",
      },
      { status: 503 }
    );
  }

  // In-memory fallback
  const inMemDoc = findInMemoryDocument(documentId);
  if (inMemDoc && inMemDoc.fdrId === fdrId) {
    storageKey = inMemDoc.storageKey;
    mimeType = inMemDoc.mimeType;
  }

  if (!institutionId && !inMemDoc) {
    return NextResponse.json(
      { error: "Not Found", code: "DOCUMENT_NOT_FOUND", message: `Document '${documentId}' or associated FDR was not found.` },
      { status: 404 }
    );
  }

  const cached = getInMemoryExtraction(documentId);
  if (cached) {
    return NextResponse.json({
      success: true,
      source: "memory_cache",
      persistenceStatus: cached.persistenceProvenance || "OFFLINE_CACHED",
      documentId,
      fdrId,
      data: cached,
      regulatoryNotice: REGULATORY_OCR_DISCLAIMER,
    });
  }

  // On-the-fly execution if file in vault
  if (storageKey) {
    try {
      const fileData = await retrieveDocument(storageKey, {
        category: resolveCategoryForDocumentType(documentType),
        mimeType,
      });
      if (fileData) {
        const ocrResult = await processDocumentOcr(documentId, fileData.buffer, mimeType);
        const persistenceOutcome = await persistDocumentExtraction(documentId, ocrResult);

        return NextResponse.json({
          success: true,
          source: persistenceOutcome.status === "PERSISTED" ? "on_the_fly_vault_ocr" : "on_the_fly_vault_ocr_offline_cached",
          persistenceStatus: persistenceOutcome.status,
          documentId,
          fdrId,
          data: ocrResult,
          regulatoryNotice: REGULATORY_OCR_DISCLAIMER,
        });
      }
    } catch {
      // Storage error
    }
  }

  return NextResponse.json(
    { error: "Not Found", message: `No OCR extractions found for document '${documentId}'.` },
    { status: 404 }
  );
}

/**
 * POST /api/fdr/[fdrId]/documents/[documentId]/ocr
 * Triggers on-demand re-OCR from stored vault file with audit logging.
 */
export async function POST(
  req: Request,
  context: { params: Promise<{ fdrId: string; documentId: string }> }
) {
  const { fdrId, documentId } = await context.params;

  // 1. Authenticate user
  const auth = await resolveAuthContextAsync(req);
  if (!auth) {
    return NextResponse.json(
      { error: "Unauthorized", message: "Valid authentication is required to trigger OCR reprocessing." },
      { status: 401 }
    );
  }

  let institutionId: string | null = null;
  let documentFdrId = fdrId;
  let documentType = "FDR_CERTIFICATE_SCAN";
  let storageKey: string | null = null;
  let mimeType: string = "application/pdf";
  let fdrNumber = fdrId;

  try {
    const dbDoc = await prisma.fdrDocument.findUnique({
      where: { id: documentId },
      include: { fdr: true },
    });

    if (dbDoc) {
      institutionId = dbDoc.fdr.institutionId;
      documentFdrId = dbDoc.fdrId;
      documentType = dbDoc.documentType;
      storageKey = dbDoc.storageKey;
      mimeType = dbDoc.mimeType;
      fdrNumber = dbDoc.fdr.fdrNumber;
    }
  } catch {
    markDatabaseUnreachable();
    return NextResponse.json(
      {
        error: "Service Unavailable",
        code: "DATABASE_UNAVAILABLE",
        message: "Database connection unavailable. Cannot execute OCR extraction.",
      },
      { status: 503 }
    );
  }

  if (!institutionId) {
    const inMemDoc = findInMemoryDocument(documentId);
    if (inMemDoc && inMemDoc.fdrId === fdrId) {
      storageKey = inMemDoc.storageKey;
      mimeType = inMemDoc.mimeType;
    }
  }

  if (!institutionId) {
    return NextResponse.json(
      { error: "Not Found", code: "DOCUMENT_NOT_FOUND", message: `Document '${documentId}' or associated FDR was not found.` },
      { status: 404 }
    );
  }

  const postAuthz = await authorizeFdrDocumentAccess({
    auth,
    fdrId,
    documentId,
    documentFdrId,
    institutionId,
    operation: "forensic",
  });
  if (!postAuthz.allowed) {
    return authorizationFailureResponse(postAuthz);
  }

  if (!storageKey) {
    return NextResponse.json(
      { error: "Precondition Failed", message: "Physical file is not stored in vault storage." },
      { status: 412 }
    );
  }

  let fileData;
  try {
    fileData = await retrieveDocument(storageKey, {
      category: resolveCategoryForDocumentType(documentType),
      mimeType,
    });
  } catch (err: unknown) {
    if (err instanceof InvalidStorageKeyError) {
      return NextResponse.json({ error: "Invalid Storage Key", message: err.message }, { status: 400 });
    }
    if (err instanceof StorageUnavailableError) {
      return NextResponse.json(
        { error: "STORAGE_UNAVAILABLE", message: "Private document storage provider is unavailable." },
        { status: 503 }
      );
    }
    throw err;
  }
  if (!fileData) {
    return NextResponse.json(
      { error: "File Missing", message: "Document could not be retrieved from private vault." },
      { status: 404 }
    );
  }

  const ocrResult = await processDocumentOcr(documentId, fileData.buffer, mimeType);
  const persistenceOutcome = await persistDocumentExtraction(documentId, ocrResult);

  try {
    await prisma.fdrAuditLog.create({
      data: {
        fdrId,
        institutionId,
        actorId: auth.userId,
        actorName: auth.userName,
        actorRole: auth.userRole,
        action: "DOCUMENT_OCR_REPROCESSED",
        entityType: "FDR_DOCUMENT",
        entityId: documentId,
        detailsJson: JSON.stringify({
          fdrNumber,
          ocrEngine: ocrResult.ocrEngine,
          confidenceScore: ocrResult.confidenceScore,
          durationMs: ocrResult.processingDurationMs,
          persistenceStatus: persistenceOutcome.status,
        }),
      },
    });
  } catch {
    // Fail log gracefully
  }

  return NextResponse.json({
    success: true,
    reprocessed: true,
    persistenceStatus: persistenceOutcome.status,
    documentId,
    fdrId,
    data: ocrResult,
    regulatoryNotice: REGULATORY_OCR_DISCLAIMER,
  });
}
