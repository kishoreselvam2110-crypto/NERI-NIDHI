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
  detectSealAndSignatureRegions,
  persistDocumentVisualRegions,
  getInMemoryVisualRegions,
  VISUAL_ANALYSIS_VERSION,
} from "@/lib/fdr/sealAndSignatureDetector";
import { getInMemoryExtraction } from "@/lib/fdr/ocrEngine";
import { findInMemoryDocument } from "@/lib/storage/documentRegistry";
import { SEAL_SIGNATURE_REGULATORY_DISCLAIMER } from "@/lib/fdr/types";
import type { DocumentVisualRegionDto } from "@/lib/fdr/types";

/**
 * GET /api/fdr/[fdrId]/documents/[documentId]/visual-regions
 * Returns candidate bank seal and signature regions detected via experimental layout/ink heuristics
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
      { error: "Unauthorized", message: "Valid authentication is required to view visual regions." },
      { status: 401 }
    );
  }

  // 2. Query document and visual regions
  let docRecord: {
    id: string;
    fdrId: string;
    documentType: string;
    fileName: string;
    mimeType: string;
    storageKey: string | null;
    fdr?: { institutionId: string; fdrNumber: string };
    visualRegions?: DocumentVisualRegionDto[] | null;
  } | null = null;

  try {
    const dbDoc = await prisma.fdrDocument.findUnique({
      where: { id: documentId },
      include: { fdr: true, visualRegions: true },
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
        visualRegions:
          dbDoc.visualRegions && dbDoc.visualRegions.length > 0
            ? dbDoc.visualRegions.map((vr) => ({
                id: vr.id,
                documentId: vr.documentId,
                candidateClass: vr.candidateClass as DocumentVisualRegionDto["candidateClass"],
                detectionMethod: vr.detectionMethod as DocumentVisualRegionDto["detectionMethod"],
                detectionStatus: vr.detectionStatus as DocumentVisualRegionDto["detectionStatus"],
                pageNumber: vr.pageNumber,
                confidenceScore: vr.confidenceScore,
                boundingBox: vr.boundingBoxJson ? JSON.parse(vr.boundingBoxJson) : null,
                anchorText: vr.anchorText,
                inkCharacteristics: vr.inkCharacteristics,
                limitations: vr.limitations || "",
                isVerifiedByReviewer: vr.isVerifiedByReviewer,
                reviewerRemarks: vr.reviewerRemarks,
                reviewedByUserId: vr.reviewedByUserId,
                reviewedAt: vr.reviewedAt?.toISOString() || null,
                analyzerVersion: vr.analyzerVersion,
                analyzedAt: vr.analyzedAt.toISOString(),
              }))
            : null,
      };
    }
  } catch {
    markDatabaseUnreachable();
    return NextResponse.json(
      {
        error: "Service Unavailable",
        code: "DATABASE_UNAVAILABLE",
        message: "Database connection unavailable. Cannot retrieve authentic visual regions.",
      },
      { status: 503 }
    );
  }

  // Fallback: check in-memory uploaded documents
  if (!docRecord) {
    const inMemDoc = findInMemoryDocument(documentId);
    if (inMemDoc && inMemDoc.fdrId === fdrId) {
      const inMemRegions = getInMemoryVisualRegions(documentId);
      docRecord = {
        id: inMemDoc.id,
        fdrId: inMemDoc.fdrId,
        documentType: inMemDoc.documentType || "FDR_CERTIFICATE_SCAN",
        fileName: inMemDoc.fileName,
        mimeType: inMemDoc.mimeType,
        storageKey: inMemDoc.storageKey,
        visualRegions: inMemRegions || null,
      };
    }
  }

  if (!docRecord) {
    return NextResponse.json(
      { error: "Not Found", code: "DOCUMENT_NOT_FOUND", message: `Document '${documentId}' does not exist.` },
      { status: 404 }
    );
  }

  // 3. Enforce FDR association, user role, institutional authorization, and reviewer assignment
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

  // 4. Return cached regions if already present
  if (docRecord.visualRegions && docRecord.visualRegions.length > 0) {
    return NextResponse.json({
      success: true,
      source: "cache",
      disclaimer: SEAL_SIGNATURE_REGULATORY_DISCLAIMER,
      totalRegions: docRecord.visualRegions.length,
      detectedCount: docRecord.visualRegions.filter((r) => r.detectionStatus === "CANDIDATE_DETECTED").length,
      data: docRecord.visualRegions,
    });
  }

  // 5. On-demand detection from stored file and OCR words
  if (!docRecord.storageKey) {
    return NextResponse.json(
      { error: "Bad Request", message: "Document lacks storage key to read original document." },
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
      { error: "Not Found", message: "Document file not found in storage vault." },
      { status: 404 }
    );
  }

  // Retrieve OCR candidate words if available
  const ocrWords: Array<{ text: string; confidence: number; bbox?: { x0: number; y0: number; x1: number; y1: number } }> = [];
  const inMemExtraction = getInMemoryExtraction(documentId);
  if (inMemExtraction && inMemExtraction.candidates) {
    for (const c of Object.values(inMemExtraction.candidates)) {
      if (c.rawValue && c.boundingBox) {
        ocrWords.push({
          text: c.rawValue,
          confidence: c.confidence ?? 0,
          bbox: c.boundingBox,
        });
      }
    }
  }

  const detected = await detectSealAndSignatureRegions(
    documentId,
    stored.buffer,
    docRecord.mimeType,
    ocrWords
  );

  await persistDocumentVisualRegions(documentId, fdrId, detected);

  return NextResponse.json({
    success: true,
    source: "analysis",
    disclaimer: SEAL_SIGNATURE_REGULATORY_DISCLAIMER,
    totalRegions: detected.length,
    detectedCount: detected.filter((r) => r.detectionStatus === "CANDIDATE_DETECTED").length,
    data: detected,
  });
}
