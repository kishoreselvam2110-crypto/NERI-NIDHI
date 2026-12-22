import { NextResponse } from "next/server";
import prisma, { markDatabaseUnreachable } from "@/lib/db";
import { requireApiAuth } from "@/lib/fdr/auth";
import { invalidateSyncCache } from "@/lib/fdr/syncCache";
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
  extractAndValidateBarcodes,
  persistDocumentBarcodes,
  getInMemoryBarcodes,
  REGULATORY_AUTHENTICITY_DISCLAIMER,
  ANALYZER_VERSION,
} from "@/lib/fdr/barcodeAnalyzer";
import type { DocumentBarcodeDto, FdrInstrumentDto } from "@/lib/fdr/types";

/**
 * GET /api/fdr/[fdrId]/documents/[documentId]/barcodes
 * Retrieves decoded 2D QR codes and 1D barcodes with deterministic cross-validation records.
 */
export async function GET(
  req: Request,
  context: { params: Promise<{ fdrId: string; documentId: string }> }
) {
  const { fdrId, documentId } = await context.params;

  // 1. Authenticate user
  const authResult = await requireApiAuth(
    req,
    "Valid authentication is required to inspect barcode cross-validation data."
  );
  if (!authResult.ok) return authResult.response;
  const auth = authResult.auth;

  // 2. Query document and FDR context
  let institutionId: string | null = null;
  let fdrContext: Partial<FdrInstrumentDto> | null = null;
  let storageKey: string | null = null;
  let mimeType: string = "application/pdf";

  let dbDoc;
  try {
    dbDoc = await prisma.fdrDocument.findUnique({
      where: { id: documentId },
      include: { fdr: true, barcodes: true },
    });
  } catch (dbErr) {
    return NextResponse.json(
      { error: "DATABASE_UNAVAILABLE", message: "Database is unavailable." },
      { status: 503 }
    );
  }

  if (!dbDoc) {
    return NextResponse.json(
      { error: "DOCUMENT_NOT_FOUND", message: `Document '${documentId}' not found.` },
      { status: 404 }
    );
  }

  institutionId = dbDoc.fdr.institutionId;
  storageKey = dbDoc.storageKey;
  mimeType = dbDoc.mimeType;
  const documentType = dbDoc.documentType;
  fdrContext = {
    id: dbDoc.fdr.id,
    fdrNumber: dbDoc.fdr.fdrNumber,
    bankName: dbDoc.fdr.bankName,
    amount: Number(dbDoc.fdr.amount),
    issueDate: dbDoc.fdr.issueDate.toISOString(),
    maturityDate: dbDoc.fdr.maturityDate.toISOString(),
  };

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

  if (dbDoc.barcodes && dbDoc.barcodes.length > 0) {
    const barcodesDto: DocumentBarcodeDto[] = dbDoc.barcodes.map((b) => ({
      id: b.id,
      documentId: b.documentId,
      fdrId: b.fdrId,
      barcodeType: b.barcodeType,
      rawPayload: b.rawPayload,
      pageNumber: b.pageNumber,
      schemaType: b.schemaType,
      extractedFdrNumber: b.extractedFdrNumber,
      extractedAmount: b.extractedAmount ? Number(b.extractedAmount) : null,
      extractedBankName: b.extractedBankName,
      extractedIssueDate: b.extractedIssueDate?.toISOString() || null,
      extractedMaturityDate: b.extractedMaturityDate?.toISOString() || null,
      parsedFields: b.parsedFieldsJson ? JSON.parse(b.parsedFieldsJson) : {},
      comparisons: b.comparisonsJson ? JSON.parse(b.comparisonsJson) : [],
      validationStatus: b.validationStatus as DocumentBarcodeDto["validationStatus"],
      hasMismatch: b.hasMismatch,
      analyzerVersion: b.analyzerVersion,
      analyzedAt: b.analyzedAt.toISOString(),
    }));

    return NextResponse.json({
      success: true,
      source: "database",
      documentId,
      fdrId,
      count: barcodesDto.length,
      data: barcodesDto,
      authenticityNotice: REGULATORY_AUTHENTICITY_DISCLAIMER,
    });
  }

  const cachedBarcodes = getInMemoryBarcodes(documentId);
  if (cachedBarcodes.length > 0) {
    return NextResponse.json({
      success: true,
      source: "memory_cache",
      documentId,
      fdrId,
      count: cachedBarcodes.length,
      data: cachedBarcodes,
      authenticityNotice: REGULATORY_AUTHENTICITY_DISCLAIMER,
    });
  }

  // On-the-fly extraction if vault storage file exists
  if (storageKey) {
    try {
      const fileData = await retrieveDocument(storageKey, {
        category: resolveCategoryForDocumentType(documentType),
        mimeType,
      });
      if (fileData) {
        const barcodes = await extractAndValidateBarcodes(
          documentId,
          fdrId,
          fileData.buffer,
          mimeType,
          fdrContext
        );
        await persistDocumentBarcodes(documentId, fdrId, barcodes);

        return NextResponse.json({
          success: true,
          source: "on_the_fly_vault_analysis",
          documentId,
          fdrId,
          count: barcodes.length,
          data: barcodes,
          authenticityNotice: REGULATORY_AUTHENTICITY_DISCLAIMER,
        });
      }
    } catch {
      // Storage retrieval error
    }
  }

  return NextResponse.json(
    {
      error: "Not Found",
      message: `No barcode cross-validation data found for document '${documentId}'.`,
    },
    { status: 404 }
  );
}

/**
 * POST /api/fdr/[fdrId]/documents/[documentId]/barcodes
 * Triggers on-demand re-extraction and cross-validation for an authorized document.
 */
export async function POST(
  req: Request,
  context: { params: Promise<{ fdrId: string; documentId: string }> }
) {
  const { fdrId, documentId } = await context.params;

  // 1. Authenticate user (fail-closed)
  const authResult = await requireApiAuth(
    req,
    "Valid authentication is required to trigger barcode re-analysis."
  );
  if (!authResult.ok) return authResult.response;
  const auth = authResult.auth;

  let institutionId: string | null = null;
  let documentFdrId = fdrId;
  let documentType = "FDR_CERTIFICATE_SCAN";
  let storageKey: string | null = null;
  let mimeType: string = "application/pdf";
  let fdrNumber = fdrId;
  let fdrContext: Partial<FdrInstrumentDto> | null = null;
  let createdByUserId: string | null = null;
  let institutionGeo: {
    id: string;
    regionCode?: string | null;
    state?: string | null;
    district?: string | null;
    verificationStatus?: string | null;
  } | undefined;

  try {
    const dbDoc = await prisma.fdrDocument.findUnique({
      where: { id: documentId },
      include: { fdr: { include: { institution: true } } },
    });

    if (dbDoc) {
      institutionId = dbDoc.fdr.institutionId;
      documentFdrId = dbDoc.fdrId;
      documentType = dbDoc.documentType;
      storageKey = dbDoc.storageKey;
      mimeType = dbDoc.mimeType;
      fdrNumber = dbDoc.fdr.fdrNumber;
      createdByUserId = dbDoc.fdr.createdByUserId ?? null;
      if (dbDoc.fdr.institution) {
        institutionGeo = {
          id: dbDoc.fdr.institution.id,
          regionCode: dbDoc.fdr.institution.regionCode,
          state: dbDoc.fdr.institution.state,
          district: dbDoc.fdr.institution.district,
          verificationStatus: dbDoc.fdr.institution.verificationStatus,
        };
      }
      fdrContext = {
        id: dbDoc.fdr.id,
        fdrNumber: dbDoc.fdr.fdrNumber,
        bankName: dbDoc.fdr.bankName,
        amount: Number(dbDoc.fdr.amount),
        issueDate: dbDoc.fdr.issueDate.toISOString(),
        maturityDate: dbDoc.fdr.maturityDate.toISOString(),
      };
    }
  } catch {
    markDatabaseUnreachable();
    return NextResponse.json(
      { error: "DATABASE_UNAVAILABLE", message: "Database is unavailable." },
      { status: 503 }
    );
  }

  if (!institutionId) {
    return NextResponse.json(
      { error: "DOCUMENT_NOT_FOUND", message: `Document '${documentId}' not found.` },
      { status: 404 }
    );
  }

  const postAuthz = await authorizeFdrDocumentAccess({
    auth,
    fdrId,
    documentId,
    documentFdrId,
    institutionId,
    institution: institutionGeo,
    createdByUserId,
    operation: "run_pipeline",
  });
  if (!postAuthz.allowed) {
    return authorizationFailureResponse(postAuthz);
  }
  invalidateSyncCache();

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

  const barcodes = await extractAndValidateBarcodes(
    documentId,
    fdrId,
    fileData.buffer,
    mimeType,
    fdrContext
  );

  await persistDocumentBarcodes(documentId, fdrId, barcodes);

  try {
    await prisma.fdrAuditLog.create({
      data: {
        fdrId,
        institutionId,
        actorId: auth.userId,
        actorName: auth.userName,
        actorRole: auth.userRole,
        action: "DOCUMENT_BARCODE_REANALYZED",
        entityType: "FDR_DOCUMENT",
        entityId: documentId,
        detailsJson: JSON.stringify({
          fdrNumber,
          analyzerVersion: ANALYZER_VERSION,
          barcodesDetectedCount: barcodes.filter((b) => b.barcodeType !== "NONE").length,
          validationStatus: barcodes[0]?.validationStatus || "NO_CODES",
          hasMismatch: barcodes.some((b) => b.hasMismatch),
        }),
      },
    });
  } catch {
    // Fail log gracefully
  }

  return NextResponse.json({
    success: true,
    reanalyzed: true,
    documentId,
    fdrId,
    count: barcodes.length,
    data: barcodes,
    authenticityNotice: REGULATORY_AUTHENTICITY_DISCLAIMER,
  });
}
