import { NextResponse } from "next/server";
import prisma, { markDatabaseUnreachable } from "@/lib/db";
import { requireApiAuth } from "@/lib/fdr/auth";
import { authorizeFdrAccess } from "@/lib/fdr/capabilities";
import { recordSecurityAuditEvent } from "@/lib/auth/securityAudit";
import { calculateCompositeFdrRisk } from "@/lib/fdr/riskEngine";
import type { RiskFindingDto, RiskFindingCategory, RiskFindingSourceAnalysis, RiskFindingResolutionState } from "@/lib/fdr/types";

/**
 * GET /api/fdr/[fdrId]/findings
 * Returns explainable forensic findings and deterministic composite risk score for an FDR instrument.
 */
export async function GET(
  req: Request,
  context: { params: Promise<{ fdrId: string }> }
) {
  const { fdrId } = await context.params;

  const authResult = await requireApiAuth(
    req,
    "Authentication required to view FDR risk findings."
  );
  if (!authResult.ok) return authResult.response;
  const auth = authResult.auth;

  // 2. Query FDR for institution/jurisdiction/assignment boundary check
  let fdrDb = null;
  let fdrInstrument: { id: string; fdrNumber: string; amount: number; bankName: string } | null = null;

  try {
    fdrDb = await prisma.fdrInstrument.findUnique({
      where: { id: fdrId },
      include: { institution: true },
    });
    if (fdrDb) {
      fdrInstrument = {
        id: fdrDb.id,
        fdrNumber: fdrDb.fdrNumber,
        amount: Number(fdrDb.amount),
        bankName: fdrDb.bankName,
      };
    }
  } catch {
    markDatabaseUnreachable();
    return NextResponse.json(
      {
        error: "Service Unavailable",
        code: "DATABASE_UNAVAILABLE",
        message: "Database connection unavailable. Cannot retrieve authentic findings.",
      },
      { status: 503 }
    );
  }

  if (!fdrDb || !fdrInstrument) {
    return NextResponse.json(
      { error: "Not Found", code: "FDR_NOT_FOUND", message: `FDR instrument '${fdrId}' does not exist.` },
      { status: 404 }
    );
  }

  const decision = authorizeFdrAccess(
    auth,
    {
      id: fdrDb.id,
      institutionId: fdrDb.institutionId,
      createdByUserId: fdrDb.createdByUserId,
      institution: fdrDb.institution,
    },
    "READ"
  );
  if (!decision.allowed) {
    await recordSecurityAuditEvent({
      eventType:
        decision.code === "SOD_VIOLATION"
          ? "SOD_VIOLATION"
          : decision.code === "JURISDICTION_DENIED"
          ? "JURISDICTION_DENIED"
          : decision.code === "ASSIGNMENT_SCOPE_DENIED"
          ? "ASSIGNMENT_SCOPE_DENIED"
          : "CROSS_TENANT_DENIED",
      severity: decision.code === "SOD_VIOLATION" ? "CRITICAL" : "WARNING",
      userId: auth.userId,
      actorRole: auth.userRole,
      targetResource: `fdr:${fdrId}:findings`,
      details: { denialCode: decision.code, reason: decision.reason },
    });
    return NextResponse.json(
      { error: "Forbidden", code: decision.code, message: decision.reason },
      { status: 403 }
    );
  }

  // 3. Query query parameters for filtering
  const url = new URL(req.url);
  const categoryFilter = url.searchParams.get("category");
  const resolutionFilter = url.searchParams.get("resolutionState");

  try {
    const dbFindings = await prisma.fdrRiskFinding.findMany({
      where: {
        fdrId,
        ...(categoryFilter ? { category: categoryFilter } : {}),
        ...(resolutionFilter ? { resolutionState: resolutionFilter } : {}),
      },
      include: { fdr: { include: { institution: true } } },
      orderBy: { createdAt: "desc" },
    });

    const findings: RiskFindingDto[] = (dbFindings || []).map((rf) => ({
      id: rf.id,
      fdrId: rf.fdrId,
      fdrNumber: rf.fdr.fdrNumber,
      institutionName: rf.fdr.institution.name,
      documentId: rf.documentId,
      riskCode: rf.riskCode,
      category: rf.category as RiskFindingCategory,
      sourceAnalysis: rf.sourceAnalysis as RiskFindingSourceAnalysis,
      evidenceJson: rf.evidenceJson,
      evidence: rf.evidenceJson ? JSON.parse(rf.evidenceJson) : null,
      ruleKey: rf.ruleKey || undefined,
      ruleVersion: rf.ruleVersion,
      severity: rf.severity,
      description: rf.description,
      recommendedAction: rf.recommendedAction,
      resolutionState: rf.resolutionState as RiskFindingResolutionState,
      isResolved: rf.isResolved,
      reviewerDecision: rf.reviewerDecision,
      reviewerJustification: rf.reviewerJustification,
      resolvedByUserId: rf.resolvedByUserId,
      resolvedAt: rf.resolvedAt?.toISOString() || null,
      createdAt: rf.createdAt.toISOString(),
      updatedAt: rf.updatedAt.toISOString(),
    }));

    const compositeRisk = calculateCompositeFdrRisk(fdrId, findings);

    return NextResponse.json({
      success: true,
      source: "database",
      fdr: fdrInstrument,
      compositeRisk,
      findings,
    });
  } catch {
    markDatabaseUnreachable();
    return NextResponse.json(
      {
        error: "Service Unavailable",
        code: "DATABASE_UNAVAILABLE",
        message: "Database connection unavailable. Cannot retrieve risk findings.",
      },
      { status: 503 }
    );
  }
}
