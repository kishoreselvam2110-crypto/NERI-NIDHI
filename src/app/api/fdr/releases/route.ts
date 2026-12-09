import { NextResponse } from "next/server";
import {
  authorizeInstitutionAccess,
  resolveAuthContextAsync,
} from "@/lib/fdr/auth";
import { evaluateReleaseReadiness } from "@/lib/fdr/lifecycleService";
import { calculateDaysDifference } from "@/lib/fdr/calculations";
import prisma from "@/lib/db";
import type {
  ReleaseRequestDto,
  ReleaseReadinessEvaluationDto,
  FdrInstrumentDto,
  RiskFindingDto,
  RiskFindingCategory,
  RiskFindingSourceAnalysis,
  RiskFindingResolutionState,
} from "@/lib/fdr/types";

export async function GET(req: Request) {
  const auth = await resolveAuthContextAsync(req);
  if (!auth) {
    return NextResponse.json(
      { error: "Unauthorized", message: "Authentication required." },
      { status: 401 }
    );
  }

  const { searchParams } = new URL(req.url);
  const requestedInstitutionId = searchParams.get("institutionId");

  // Multi-tenant boundary: Non-regulatory users CANNOT query other institutions
  let whereInstitution: { institutionId?: string | { in: string[] } } | undefined;
  if (!auth.isRegulatoryOfficer) {
    const ownedIds =
      auth.institutionIds && auth.institutionIds.length > 0
        ? auth.institutionIds
        : auth.institutionId
        ? [auth.institutionId]
        : [];
    if (ownedIds.length === 0) {
      return NextResponse.json(
        { error: "Forbidden", message: "User account lacks institutional affiliation." },
        { status: 403 }
      );
    }
    if (requestedInstitutionId) {
      const check = await authorizeInstitutionAccess(
        auth,
        requestedInstitutionId,
        `/api/fdr/releases?institutionId=${requestedInstitutionId}`
      );
      if (!check.allowed) {
        return NextResponse.json(
          { error: "Forbidden", message: check.reason || "Cross-institution access denied." },
          { status: 403 }
        );
      }
      whereInstitution = { institutionId: requestedInstitutionId };
    } else {
      whereInstitution = { institutionId: { in: ownedIds } };
    }
  } else if (requestedInstitutionId) {
    whereInstitution = { institutionId: requestedInstitutionId };
  }

  try {
    let dbRequests;
    try {
      dbRequests = await prisma.fdrReleaseRequest.findMany({
        where: whereInstitution,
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
        orderBy: { submissionDate: "desc" },
      });
    } catch (dbErr) {
      console.error("[Releases API] Database unavailable:", dbErr);
      return NextResponse.json(
        {
          error: "DATABASE_UNAVAILABLE",
          message: "Database connection failed. Cannot retrieve genuine release requests without database.",
        },
        { status: 503 }
      );
    }

    if (!dbRequests || dbRequests.length === 0) {
      return NextResponse.json({
        success: true,
        data: [],
        count: 0,
      });
    }

    const currentDate = new Date();
    const evaluations: ReleaseReadinessEvaluationDto[] = dbRequests.map((r) => {
      const requestDto: ReleaseRequestDto = {
        id: r.id,
        fdrId: r.fdrId,
        fdrNumber: r.fdr.fdrNumber,
        institutionId: r.institutionId,
        institutionName: r.institution.name,
        requestedAmount: Number(r.requestedAmount),
        statutoryTenureCompleted: r.statutoryTenureCompleted,
        nocIssued: r.nocIssued,
        status: r.status,
        submissionDate: r.submissionDate.toISOString(),
        committeeDecisionDate: r.committeeDecisionDate?.toISOString() || null,
        committeeRemarks: r.committeeRemarks,
      };

      const daysToMaturity = calculateDaysDifference(r.fdr.maturityDate, currentDate);
      let maturityStatus: FdrInstrumentDto["maturityStatus"] = "NORMAL";
      if (daysToMaturity <= 0) maturityStatus = "EXPIRED";
      else if (daysToMaturity <= 30) maturityStatus = "CRITICAL_30D";
      else if (daysToMaturity <= 60) maturityStatus = "WARNING_60D";

      const instDto: FdrInstrumentDto = {
        id: r.fdr.id,
        institutionId: r.fdr.institutionId,
        institutionName: r.fdr.institution?.name || r.institution.name,
        fdrNumber: r.fdr.fdrNumber,
        bankName: r.fdr.bankName,
        branchName: r.fdr.branchName,
        ifscCode: r.fdr.ifscCode,
        amount: Number(r.fdr.amount),
        issueDate: r.fdr.issueDate.toISOString(),
        maturityDate: r.fdr.maturityDate.toISOString(),
        tenureMonths: r.fdr.tenureMonths,
        interestRate: Number(r.fdr.interestRate),
        jointHolderName: r.fdr.jointHolderName,
        isLienMarked: r.fdr.isLienMarked,
        lienConfirmedAt: r.fdr.lienConfirmedAt?.toISOString() || null,
        verificationState: r.fdr.verificationState,
        administrativeState: r.fdr.administrativeState,
        renewalState: r.fdr.renewalState,
        predecessorId: r.fdr.predecessorId || null,
        daysToMaturity,
        maturityStatus,
        documentsCount: r.fdr.documents?.length || 0,
        alertsCount: r.fdr.alerts?.length || 0,
        createdAt: r.fdr.createdAt.toISOString(),
        updatedAt: r.fdr.updatedAt.toISOString(),
      };

      const findingsDto: RiskFindingDto[] = (r.fdr.riskFindings || []).map((f) => ({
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

      return evaluateReleaseReadiness(requestDto, instDto, findingsDto);
    });

    return NextResponse.json({
      success: true,
      data: evaluations,
      count: evaluations.length,
    });
  } catch (err: unknown) {
    const error = err as Error;
    return NextResponse.json(
      { error: "Internal Server Error", message: error.message },
      { status: 500 }
    );
  }
}
