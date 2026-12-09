import { NextResponse } from "next/server";
import {
  authorizeInstitutionAccess,
  resolveAuthContextAsync,
} from "@/lib/fdr/auth";
import { recordSecurityAuditEvent } from "@/lib/auth/securityAudit";
import {
  ConcurrencyConflictError,
  transitionReleaseRequest,
  evaluateReleaseReadiness,
} from "@/lib/fdr/lifecycleService";
import { calculateDaysDifference } from "@/lib/fdr/calculations";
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
  const auth = await resolveAuthContextAsync(req);
  if (!auth) {
    return NextResponse.json(
      { error: "Unauthorized", message: "Authentication required." },
      { status: 401 }
    );
  }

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

  const access = await authorizeInstitutionAccess(
    auth,
    dbReq.institutionId,
    `release_request:${requestId}`
  );
  if (!access.allowed) {
    return NextResponse.json(
      { error: "Forbidden", message: access.reason || "Access denied." },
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
  const auth = await resolveAuthContextAsync(req);
  if (!auth) {
    return NextResponse.json(
      { error: "Unauthorized", message: "Authentication required." },
      { status: 401 }
    );
  }

  const { requestId } = await params;

  try {
    const dbReq = await prisma.fdrReleaseRequest.findUnique({
      where: { id: requestId },
      select: { id: true, institutionId: true },
    });

    if (!dbReq) {
      return NextResponse.json(
        { error: "Not Found", message: `Release request #${requestId} not found.` },
        { status: 404 }
      );
    }

    const access = await authorizeInstitutionAccess(
      auth,
      dbReq.institutionId,
      `release_request:${requestId}`
    );
    if (!access.allowed) {
      return NextResponse.json(
        { error: "Forbidden", message: access.reason || "Access denied." },
        { status: 403 }
      );
    }

    const body = await req.json();
    const { newStatus, remarks } = body;

    if (!newStatus) {
      return NextResponse.json(
        { error: "Bad Request", message: "Missing required field: newStatus" },
        { status: 400 }
      );
    }

    const result = await transitionReleaseRequest({
      requestId,
      newStatus: newStatus as ReleaseRequestStatus,
      actor: auth,
      remarks: remarks || "",
    });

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
    const isPermissionDenied = error.message.includes("Permission Denied");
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
