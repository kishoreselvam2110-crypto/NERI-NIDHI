import { NextResponse } from "next/server";
import { requireApiAuth } from "@/lib/fdr/auth";
import { authorizeReleaseAction, type ReleaseAction } from "@/lib/fdr/capabilities";
import { recordSecurityAuditEvent } from "@/lib/auth/securityAudit";
import {
  ConcurrencyConflictError,
  transitionReleaseRequest,
  evaluateReleaseReadiness,
} from "@/lib/fdr/lifecycleService";
import { calculateDaysDifference } from "@/lib/fdr/calculations";
import { invalidateSyncCache } from "@/lib/fdr/syncCache";
import prisma from "@/lib/db";
import type {
  ReleaseRequestStatus,
  ReleaseRequestDto,
  FdrInstrumentDto,
  RiskFindingDto,
  RiskFindingCategory,
  RiskFindingSourceAnalysis,
  RiskFindingResolutionState,
} from "@/lib/fdr/types";

export async function GET(
  req: Request,
  { params }: { params: Promise<{ requestId: string }> }
) {
  const authResult = await requireApiAuth(req, "Authentication required.");
  if (!authResult.ok) return authResult.response;
  const auth = authResult.auth;

  const { requestId } = await params;

  let dbReq;
  try {
    dbReq = await prisma.fdrReleaseRequest.findUnique({
      where: { id: requestId },
      include: {
        fdr: {
          include: {
            institution: true,
            riskFindings: true,
            documents: true,
            alerts: true,
          },
        },
        institution: true,
      },
    });
  } catch (dbErr) {
    console.error("[Release Detail API] Database unavailable:", dbErr);
    return NextResponse.json(
      { error: "DATABASE_UNAVAILABLE", message: "Database is unavailable." },
      { status: 503 }
    );
  }

  if (!dbReq) {
    return NextResponse.json(
      { error: "Not Found", message: `Release request #${requestId} not found.` },
      { status: 404 }
    );
  }

  const readAuthz = authorizeReleaseAction(
    auth,
    {
      id: dbReq.id,
      fdrId: dbReq.fdrId,
      institutionId: dbReq.institutionId,
      status: dbReq.status,
      governanceVersion: dbReq.governanceVersion,
      submittedByUserId: dbReq.submittedByUserId,
      scrutinizedByUserId: dbReq.scrutinizedByUserId,
      approvedByUserId: dbReq.approvedByUserId,
      rejectedByUserId: dbReq.rejectedByUserId,
      disbursedByUserId: dbReq.disbursedByUserId,
    },
    {
      id: dbReq.fdrId,
      institutionId: dbReq.institutionId,
      createdByUserId: dbReq.fdr.createdByUserId,
      institution: dbReq.institution,
    },
    "READ"
  );
  if (!readAuthz.allowed) {
    await recordSecurityAuditEvent({
      eventType:
        readAuthz.code === "SOD_VIOLATION"
          ? "SOD_VIOLATION"
          : readAuthz.code === "JURISDICTION_DENIED"
          ? "JURISDICTION_DENIED"
          : readAuthz.code === "ASSIGNMENT_SCOPE_DENIED"
          ? "ASSIGNMENT_SCOPE_DENIED"
          : "CROSS_TENANT_DENIED",
      severity: readAuthz.code === "SOD_VIOLATION" ? "CRITICAL" : "WARNING",
      userId: auth.userId,
      actorRole: auth.userRole,
      targetResource: `release_request:${requestId}`,
      details: { denialCode: readAuthz.code, reason: readAuthz.reason },
    });
    return NextResponse.json(
      { error: "Forbidden", code: readAuthz.code, message: readAuthz.reason || "Access denied." },
      { status: 403 }
    );
  }

  const currentReq: ReleaseRequestDto = {
    id: dbReq.id,
    fdrId: dbReq.fdrId,
    fdrNumber: dbReq.fdr.fdrNumber,
    institutionId: dbReq.institutionId,
    institutionName: dbReq.institution.name,
    requestedAmount: Number(dbReq.requestedAmount),
    statutoryTenureCompleted: dbReq.statutoryTenureCompleted,
    nocIssued: dbReq.nocIssued,
    status: dbReq.status,
    governanceVersion: dbReq.governanceVersion,
    submittedByUserId: dbReq.submittedByUserId,
    scrutinizedByUserId: dbReq.scrutinizedByUserId,
    scrutinizedAt: dbReq.scrutinizedAt?.toISOString() || null,
    approvedByUserId: dbReq.approvedByUserId,
    approvedAt: dbReq.approvedAt?.toISOString() || null,
    rejectedByUserId: dbReq.rejectedByUserId,
    rejectedAt: dbReq.rejectedAt?.toISOString() || null,
    disbursedByUserId: dbReq.disbursedByUserId,
    disbursedAt: dbReq.disbursedAt?.toISOString() || null,
    submissionDate: dbReq.submissionDate.toISOString(),
    committeeDecisionDate: dbReq.committeeDecisionDate?.toISOString() || null,
    committeeRemarks: dbReq.committeeRemarks,
  };

  const daysToMaturity = calculateDaysDifference(dbReq.fdr.maturityDate, new Date());
  let maturityStatus: FdrInstrumentDto["maturityStatus"] = "NORMAL";
  if (daysToMaturity <= 0) maturityStatus = "EXPIRED";
  else if (daysToMaturity <= 30) maturityStatus = "CRITICAL_30D";
  else if (daysToMaturity <= 60) maturityStatus = "WARNING_60D";

  const instDto: FdrInstrumentDto = {
    id: dbReq.fdr.id,
    institutionId: dbReq.fdr.institutionId,
    institutionName: dbReq.fdr.institution?.name || dbReq.institution.name,
    fdrNumber: dbReq.fdr.fdrNumber,
    bankName: dbReq.fdr.bankName,
    branchName: dbReq.fdr.branchName,
    ifscCode: dbReq.fdr.ifscCode,
    amount: Number(dbReq.fdr.amount),
    issueDate: dbReq.fdr.issueDate.toISOString(),
    maturityDate: dbReq.fdr.maturityDate.toISOString(),
    tenureMonths: dbReq.fdr.tenureMonths,
    interestRate: Number(dbReq.fdr.interestRate),
    jointHolderName: dbReq.fdr.jointHolderName,
    isLienMarked: dbReq.fdr.isLienMarked,
    lienConfirmedAt: dbReq.fdr.lienConfirmedAt?.toISOString() || null,
    verificationState: dbReq.fdr.verificationState,
    administrativeState: dbReq.fdr.administrativeState,
    renewalState: dbReq.fdr.renewalState,
    predecessorId: dbReq.fdr.predecessorId || null,
    daysToMaturity,
    maturityStatus,
    documentsCount: dbReq.fdr.documents?.length || 0,
    alertsCount: dbReq.fdr.alerts?.length || 0,
    createdAt: dbReq.fdr.createdAt.toISOString(),
    updatedAt: dbReq.fdr.updatedAt.toISOString(),
  };

  const findingsDto: RiskFindingDto[] = (dbReq.fdr.riskFindings || []).map((f) => ({
    id: f.id,
    fdrId: f.fdrId,
    documentId: f.documentId || undefined,
    riskCode: f.riskCode,
    category: f.category as RiskFindingCategory,
    sourceAnalysis: f.sourceAnalysis as RiskFindingSourceAnalysis,
    severity: f.severity,
    description: f.description,
    isResolved: f.isResolved,
    resolutionState: f.resolutionState as RiskFindingResolutionState,
    resolutionNotes: undefined,
    resolvedByUserId: f.resolvedByUserId || undefined,
    resolvedAt: f.resolvedAt?.toISOString() || undefined,
    createdAt: f.createdAt.toISOString(),
    updatedAt: f.updatedAt.toISOString(),
  }));

  const evaluation = evaluateReleaseReadiness(currentReq, instDto, findingsDto);

  return NextResponse.json({
    success: true,
    data: evaluation,
  });
}

export async function POST(
  req: Request,
  { params }: { params: Promise<{ requestId: string }> }
) {
  const authResult = await requireApiAuth(req, "Authentication required.");
  if (!authResult.ok) return authResult.response;
  const auth = authResult.auth;

  const { requestId } = await params;

  try {
    const dbReq = await prisma.fdrReleaseRequest.findUnique({
      where: { id: requestId },
      include: {
        institution: true,
        fdr: { select: { id: true, institutionId: true, createdByUserId: true } },
      },
    });

    if (!dbReq) {
      return NextResponse.json(
        { error: "Not Found", message: `Release request #${requestId} not found.` },
        { status: 404 }
      );
    }

    const body = await req.json();
    const {
      newStatus,
      remarks,
      committeeException,
      committeeExceptionJustification,
      committeeReference,
      committeeQuorumIds,
    } = body;

    if (!newStatus) {
      return NextResponse.json(
        { error: "Bad Request", message: "Missing required field: newStatus" },
        { status: 400 }
      );
    }

    const actionDecision = authorizeReleaseAction(
      auth,
      {
        id: dbReq.id,
        fdrId: dbReq.fdrId,
        institutionId: dbReq.institutionId,
        status: dbReq.status,
        governanceVersion: dbReq.governanceVersion,
        submittedByUserId: dbReq.submittedByUserId,
        scrutinizedByUserId: dbReq.scrutinizedByUserId,
        approvedByUserId: dbReq.approvedByUserId,
        rejectedByUserId: dbReq.rejectedByUserId,
        disbursedByUserId: dbReq.disbursedByUserId,
      },
      {
        id: dbReq.fdrId,
        institutionId: dbReq.institutionId,
        createdByUserId: dbReq.fdr.createdByUserId,
        institution: dbReq.institution,
      },
      newStatus === "SUBMITTED" ? "SUBMIT" : (newStatus as ReleaseAction),
      {
        committeeException: committeeException === true,
        committeeExceptionJustification,
        committeeReference,
        committeeQuorumIds,
        remarks,
      }
    );

    if (!actionDecision.allowed) {
      await recordSecurityAuditEvent({
        eventType:
          actionDecision.code === "SOD_VIOLATION" ||
          actionDecision.code === "COMMITTEE_EXCEPTION_INVALID"
            ? "SOD_VIOLATION"
            : actionDecision.code === "JURISDICTION_DENIED"
            ? "JURISDICTION_DENIED"
            : "UNAUTHORIZED_RELEASE_DECISION",
        severity: "CRITICAL",
        userId: auth.userId,
        actorRole: auth.userRole,
        targetResource: `release_request:${requestId}`,
        details: {
          newStatus,
          denialCode: actionDecision.code,
          reason: actionDecision.reason,
        },
      });
      return NextResponse.json(
        {
          error: "Forbidden",
          code: actionDecision.code,
          message: actionDecision.reason || "Access denied.",
        },
        { status: 403 }
      );
    }

    const result = await transitionReleaseRequest({
      requestId,
      newStatus: newStatus as ReleaseRequestStatus,
      actor: auth,
      remarks: remarks || "",
      committeeException: committeeException === true,
      committeeExceptionJustification,
      committeeReference,
      committeeQuorumIds,
    });

    invalidateSyncCache();
    return NextResponse.json({
      success: true,
      data: result.evaluation,
      message: result.message,
    });
  } catch (err: unknown) {
    if (err instanceof ConcurrencyConflictError) {
      return NextResponse.json(
        { error: "Concurrency Conflict", code: "CONCURRENCY_CONFLICT", message: err.message },
        { status: 409 }
      );
    }
    const error = err as Error;
    const isPermissionDenied =
      error.message.includes("Permission Denied") ||
      error.message.includes("Separation of Duties") ||
      error.message.includes("Jurisdiction Denied") ||
      error.message.includes("Committee Exception") ||
      error.message.includes("Committee governance exception") ||
      error.message.includes("lacks statutory authority") ||
      error.message.includes("lacks authority");

    if (isPermissionDenied) {
      await recordSecurityAuditEvent({
        eventType: "UNAUTHORIZED_RELEASE_DECISION",
        severity: "CRITICAL",
        userId: auth.userId,
        actorRole: auth.userRole,
        targetResource: `release_request:${requestId}`,
        details: { reason: error.message },
      });
      return NextResponse.json(
        { error: "Forbidden", message: error.message },
        { status: 403 }
      );
    }

    const isProhibited =
      error.message.includes("Prohibited Workflow Transition") ||
      error.message.includes("Approval Blocked") ||
      error.message.includes("Mandatory Justification");

    return NextResponse.json(
      {
        error: isProhibited ? "Prohibited Action" : "Internal Server Error",
        message: error.message,
      },
      { status: isProhibited ? 422 : 500 }
    );
  }
}
