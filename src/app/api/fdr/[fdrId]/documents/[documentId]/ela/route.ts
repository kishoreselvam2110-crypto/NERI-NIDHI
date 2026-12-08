import { NextResponse } from "next/server";
import prisma, { isDatabaseExpectedOnline, markDatabaseUnreachable } from "@/lib/db";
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
  performErrorLevelAnalysis,
  persistDocumentElaResult,
  getInMemoryElaResult,
  ELA_ANALYZER_VERSION,
} from "@/lib/fdr/elaAndLayoutAnalyzer";
import { findInMemoryDocument } from "@/lib/storage/documentRegistry";
import { ELA_REGULATORY_DISCLAIMER } from "@/lib/fdr/types";
import type { DocumentElaResultDto } from "@/lib/fdr/types";

/**
 * GET /api/fdr/[fdrId]/documents/[documentId]/ela
 * Returns Error Level Analysis (ELA) metrics, recompression settings, and explainable findings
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
      { error: "Unauthorized", message: "Valid authentication is required to view ELA diagnostics." },
      { status: 401 }
    );
  }

  // 2. Query document and ELA result
  let docRecord: {
    id: string;
    fdrId: string;
    documentType: string;
    fileName: string;
    mimeType: string;
    storageKey: string | null;
    fdr?: { institutionId: string; fdrNumber: string };
    elaResult?: DocumentElaResultDto | null;
  } | null = null;

  try {
    const dbDoc = await prisma.fdrDocument.findUnique({
      where: { id: documentId },
      include: { fdr: true, elaResult: true },
    });

    if (dbDoc) {
      docRecord = {
        id: dbDoc.id,
        fdrId: dbDoc.fdrId,
        documentType: dbDoc.documentType,
        fileName: dbDoc.fileName,
        mimeType: dbDoc.mimeType,
        storageKey: dbDoc.storageKey,
        fdr: {
          institutionId: dbDoc.fdr.institutionId,
          fdrNumber: dbDoc.fdr.fdrNumber,
        },
        elaResult: dbDoc.elaResult
          ? {
              id: dbDoc.elaResult.id,
              documentId: dbDoc.elaResult.documentId,
              recompressionQuality: dbDoc.elaResult.recompressionQuality,
              averageErrorLevel: dbDoc.elaResult.averageErrorLevel,
              peakError: dbDoc.elaResult.peakError,
              highDiscrepancyRatio: dbDoc.elaResult.highDiscrepancyRatio,
              diagnosticStorageKey: dbDoc.elaResult.diagnosticStorageKey,
              diagnosticImageUrl: dbDoc.elaResult.diagnosticStorageKey
                ? `/api/fdr/${fdrId}/documents/${documentId}/ela/image`
                : null,
              formatType: dbDoc.elaResult.formatType as DocumentElaResultDto["formatType"],
              status: dbDoc.elaResult.status as DocumentElaResultDto["status"],
              findings: dbDoc.elaResult.findingsJson
                ? JSON.parse(dbDoc.elaResult.findingsJson)
                : [],
              analyzerVersion: dbDoc.elaResult.analyzerVersion,
              analyzedAt: dbDoc.elaResult.analyzedAt.toISOString(),
            }
          : null,
      };
    }
  } catch {
    markDatabaseUnreachable();
    return NextResponse.json(
      { error: "DATABASE_UNAVAILABLE", code: "DATABASE_UNAVAILABLE", message: "Database connection failed. Cannot retrieve ELA analysis while database is offline." },
      { status: 503 }
    );
  }

  if (!isDatabaseExpectedOnline()) {
    return NextResponse.json(
      { error: "DATABASE_UNAVAILABLE", code: "DATABASE_UNAVAILABLE", message: "Database connection failed. Cannot retrieve ELA analysis while database is offline." },
      { status: 503 }
    );
  }

  if (!docRecord) {
    return NextResponse.json(
      { error: "DOCUMENT_NOT_FOUND", code: "DOCUMENT_NOT_FOUND", message: `Document '${documentId}' does not exist.` },
      { status: 404 }
    );
  }

  // 3. Enforce FDR association, user role, institutional ownership, and reviewer assignment
  const institutionId = docRecord.fdr?.institutionId || "UNKNOWN";
  const authz = await authorizeFdrDocumentAccess({
    auth,
    fdrId,
    documentId,
    documentFdrId: docRecord.fdrId,
    institutionId,
    operation: "forensic",
  });
  if (!authz.allowed) {
    return authorizationFailureResponse(authz);
  }

  // 4. Return cached ELA result if already analyzed
  if (docRecord.elaResult) {
    return NextResponse.json({
      success: true,
      source: "cache",
      disclaimer: ELA_REGULATORY_DISCLAIMER,
      data: docRecord.elaResult,
    });
  }

  // 5. On-demand ELA analysis if not yet performed
  if (!docRecord.storageKey) {
    return NextResponse.json(
      { error: "Bad Request", message: "Document lacks private storage key to read original image." },
      { status: 400 }
    );
  }

  let stored;
  try {
    stored = await retrieveDocument(docRecord.storageKey, {
      category: resolveCategoryForDocumentType(docRecord.documentType),
      mimeType: docRecord.mimeType,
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
  if (!stored) {
    return NextResponse.json(
      { error: "Not Found", message: "Document file not found in private storage vault." },
      { status: 404 }
    );
  }

  const result = await performErrorLevelAnalysis(
    documentId,
    stored.buffer,
    docRecord.mimeType,
    { fdrId }
  );

  await persistDocumentElaResult(documentId, fdrId, result);

  return NextResponse.json({
    success: true,
    source: "analysis",
    disclaimer: ELA_REGULATORY_DISCLAIMER,
    data: result,
  });
}
