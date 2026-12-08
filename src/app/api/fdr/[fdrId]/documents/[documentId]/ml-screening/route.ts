import { NextResponse } from "next/server";
import prisma, { markDatabaseUnreachable } from "@/lib/db";
import { resolveAuthContextAsync } from "@/lib/fdr/auth";
import {
  authorizeFdrDocumentAccess,
  authorizationFailureResponse,
} from "@/lib/fdr/documentAuthorization";
import {
  buildAdvisoryFeaturesFromDocument,
  invokeControlledMlWorker,
  ML_MODEL_GOVERNANCE_CATALOG,
  ML_SCREENING_DISCLAIMER,
} from "@/lib/fdr/mlScreeningService";

/**
 * GET /api/fdr/[fdrId]/documents/[documentId]/ml-screening
 * Runs controlled, read-only advisory ML triage screening on persisted document features.
 * Completely isolated from the deterministic riskEngine and verified register gates.
 */
export async function GET(
  req: Request,
  context: { params: Promise<{ fdrId: string; documentId: string }> }
) {
  const { fdrId, documentId } = await context.params;
  const auth = await resolveAuthContextAsync(req);
  if (!auth) {
    return NextResponse.json(
      { error: "Unauthorized", message: "Authentication required." },
      { status: 401 }
    );
  }

  try {
    const dbDoc = await prisma.fdrDocument.findUnique({
      where: { id: documentId },
      include: {
        fdr: true,
        extractions: { orderBy: { createdAt: "desc" }, take: 1 },
        metadata: true,
        barcodes: true,
        elaResult: true,
        layoutFindings: true,
        visualRegions: true,
      },
    });

    if (!dbDoc) {
      return NextResponse.json(
        { error: "DOCUMENT_NOT_FOUND", message: `Document '${documentId}' not found.` },
        { status: 404 }
      );
    }

    const authz = await authorizeFdrDocumentAccess({
      auth,
      fdrId,
      documentId,
      documentFdrId: dbDoc.fdrId,
      institutionId: dbDoc.fdr.institutionId,
      operation: "forensic",
    });
    if (!authz.allowed) {
      return authorizationFailureResponse(authz);
    }

    const url = new URL(req.url);
    const requestedModel = url.searchParams.get("model") || "fdr_review_prioritizer";
    const latestExt = dbDoc.extractions[0] || null;

    const features = buildAdvisoryFeaturesFromDocument({
      ocrConfidenceScore: latestExt?.confidenceScore ?? null,
      barcodes: dbDoc.barcodes,
      metadata: dbDoc.metadata,
      elaResult: dbDoc.elaResult,
      layoutFindings: dbDoc.layoutFindings,
      extraction: latestExt,
      expectedAmount: Number(dbDoc.fdr.amount),
      visualRegions: dbDoc.visualRegions,
    });

    const screening = await invokeControlledMlWorker({
      modelKey: requestedModel,
      mode: "predict",
      features: features as unknown as Record<string, unknown>,
      allowNonCommercialResearch: false,
    });

    return NextResponse.json({
      success: screening.status === "OK",
      documentId: dbDoc.id,
      fdrId: dbDoc.fdrId,
      featuresEvaluated: features,
      screening,
      governanceCatalog: ML_MODEL_GOVERNANCE_CATALOG,
      regulatoryNotice: ML_SCREENING_DISCLAIMER,
    });
  } catch {
    markDatabaseUnreachable();
    return NextResponse.json(
      {
        error: "DATABASE_UNAVAILABLE",
        message: "Database connection unavailable.",
      },
      { status: 503 }
    );
  }
}
