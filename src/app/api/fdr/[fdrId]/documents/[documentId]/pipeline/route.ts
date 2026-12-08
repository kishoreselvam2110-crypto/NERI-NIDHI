import { NextResponse } from "next/server";
import prisma, { markDatabaseUnreachable } from "@/lib/db";
import { resolveAuthContextAsync } from "@/lib/fdr/auth";
import {
  authorizeFdrDocumentAccess,
  authorizationFailureResponse,
} from "@/lib/fdr/documentAuthorization";
import {
  createOrReplayForensicJobTx,
  enqueueDetachedForensicJobExecution,
  executeForensicJobById,
  FORENSIC_PIPELINE_VERSION,
  PIPELINE_RESOURCE_LIMITS,
  recoverStaleForensicJobs,
} from "@/lib/fdr/forensicPipelineOrchestrator";
import { sanitizeDiagnosticMessage } from "@/lib/fdr/ocrEngine";

/**
 * GET /api/fdr/[fdrId]/documents/[documentId]/pipeline
 * Retrieves durable forensic processing job history and per-stage execution status (10 stages).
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
    await recoverStaleForensicJobs().catch(() => undefined);

    const dbDoc = await prisma.fdrDocument.findUnique({
      where: { id: documentId },
      include: {
        fdr: { select: { id: true, institutionId: true } },
        forensicJobs: {
          orderBy: { createdAt: "desc" },
          take: 5,
          include: { stages: { orderBy: { stageOrder: "asc" } } },
        },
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

    return NextResponse.json({
      success: true,
      documentId: dbDoc.id,
      fdrId: dbDoc.fdrId,
      processingStatus: dbDoc.processingStatus,
      pipelineVersion: FORENSIC_PIPELINE_VERSION,
      resourceLimits: PIPELINE_RESOURCE_LIMITS,
      latestJob: dbDoc.forensicJobs[0] || null,
      jobs: dbDoc.forensicJobs,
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

/**
 * POST /api/fdr/[fdrId]/documents/[documentId]/pipeline
 * Triggers idempotent full-pipeline reprocessing (async durable or bounded sync).
 */
export async function POST(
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

  let body: { mode?: string; idempotencyKey?: string } = {};
  try {
    body = await req.json();
  } catch {
    // Empty body allowed
  }

  try {
    await recoverStaleForensicJobs().catch(() => undefined);

    const dbDoc = await prisma.fdrDocument.findUnique({
      where: { id: documentId },
      include: { fdr: { select: { id: true, institutionId: true } } },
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

    if (!dbDoc.storageKey || !dbDoc.sha256Checksum) {
      return NextResponse.json(
        {
          error: "PRECONDITION_FAILED",
          message: "Private storage artifact or SHA-256 checksum missing for document.",
        },
        { status: 412 }
      );
    }

    const isAsync = body.mode?.toLowerCase() === "async";
    const idempotencyKey =
      body.idempotencyKey ||
      `reprocess_${dbDoc.id}_${dbDoc.sha256Checksum}_${FORENSIC_PIPELINE_VERSION}`;

    const { job, idempotentReplay } = await createOrReplayForensicJobTx(prisma, {
      documentId: dbDoc.id,
      fdrId: dbDoc.fdrId,
      institutionId: dbDoc.fdr.institutionId,
      mimeType: dbDoc.mimeType,
      documentChecksum: dbDoc.sha256Checksum,
      requestedByUserId: auth.userId,
      requestedByUserRole: auth.userRole,
      executionMode: isAsync ? "ASYNC_DURABLE" : "SYNC_BOUNDED",
      idempotencyKey,
    });

    if (idempotentReplay && job.status !== "QUEUED") {
      return NextResponse.json({
        success: true,
        idempotentReplay: true,
        jobId: job.id,
        jobStatus: job.status,
        stages: job.stages,
      });
    }

    if (isAsync) {
      enqueueDetachedForensicJobExecution(job.id);
      return NextResponse.json(
        {
          success: true,
          async: true,
          idempotentReplay,
          jobId: job.id,
          jobStatus: job.status,
          statusUrl: `/api/fdr/${fdrId}/documents/${documentId}/pipeline`,
        },
        { status: 202 }
      );
    }

    const outcome = await executeForensicJobById(job.id);
    return NextResponse.json({
      success: true,
      idempotentReplay,
      jobId: outcome.jobId,
      jobStatus: outcome.jobStatus,
      processingStatus: outcome.processingStatus,
      stages: outcome.stages,
      findingsCount: outcome.findings?.length ?? 0,
      compositeRisk: outcome.compositeRisk,
    });
  } catch (err: unknown) {
    return NextResponse.json(
      {
        error: "PIPELINE_ERROR",
        message: sanitizeDiagnosticMessage(err) || "Pipeline execution error.",
      },
      { status: 500 }
    );
  }
}
