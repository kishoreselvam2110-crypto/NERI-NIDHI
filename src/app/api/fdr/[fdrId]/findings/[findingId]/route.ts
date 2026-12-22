import { NextResponse } from "next/server";
import prisma, { markDatabaseUnreachable } from "@/lib/db";
import { requireApiAuth } from "@/lib/fdr/auth";
import { authorizeForensicAccess } from "@/lib/fdr/capabilities";
import { recordSecurityAuditEvent } from "@/lib/auth/securityAudit";
import { invalidateSyncCache } from "@/lib/fdr/syncCache";
import { resolveRiskFinding, calculateCompositeFdrRisk } from "@/lib/fdr/riskEngine";
import type { RiskFindingDto, RiskFindingCategory, RiskFindingSourceAnalysis, RiskFindingResolutionState } from "@/lib/fdr/types";

/**
 * PATCH /api/fdr/[fdrId]/findings/[findingId]
 * Allows authorized scrutiny/audit/liaison officers within jurisdiction to resolve a risk finding with mandatory justification.
 */
export async function PATCH(
  req: Request,
  context: { params: Promise<{ fdrId: string; findingId: string }> }
) {
  const { fdrId, findingId } = await context.params;

  const authResult = await requireApiAuth(
    req,
    "Authentication required to resolve risk findings."
  );
  if (!authResult.ok) return authResult.response;
  const auth = authResult.auth;

  // 2. Query finding and FDR for boundary, SoD, and cross-FDR IDOR check
  let findingDb = null;
  try {
    findingDb = await prisma.fdrRiskFinding.findUnique({
      where: { id: findingId },
      include: {
        fdr: {
          include: { institution: true },
        },
      },
    });
  } catch {
    markDatabaseUnreachable();
    return NextResponse.json(
      {
        error: "Service Unavailable",
        code: "DATABASE_UNAVAILABLE",
        message: "Database connection unavailable. Cannot update risk finding.",
      },
      { status: 503 }
    );
  }

  if (!findingDb || findingDb.fdrId !== fdrId) {
    return NextResponse.json(
      { error: "Not Found", code: "FINDING_NOT_FOUND", message: `Risk finding '${findingId}' or associated FDR was not found.` },
      { status: 404 }
    );
  }

  const decisionAuth = authorizeForensicAccess(
    auth,
    {
      id: fdrId,
      institutionId: findingDb.fdr.institutionId,
      createdByUserId: findingDb.fdr.createdByUserId,
      institution: findingDb.fdr.institution,
    },
    "RESOLVE_FINDING",
    { findingRiskCode: findingDb.riskCode }
  );
  if (!decisionAuth.allowed) {
    await recordSecurityAuditEvent({
      eventType:
        decisionAuth.code === "SOD_VIOLATION"
          ? "SOD_VIOLATION"
          : decisionAuth.code === "JURISDICTION_DENIED"
          ? "JURISDICTION_DENIED"
          : "PRIVILEGE_ESCALATION_DENIED",
      severity: decisionAuth.code === "SOD_VIOLATION" ? "CRITICAL" : "WARNING",
      userId: auth.userId,
      actorRole: auth.userRole,
      targetResource: `fdr:${fdrId}:finding:${findingId}`,
      details: { denialCode: decisionAuth.code, reason: decisionAuth.reason },
    });
    return NextResponse.json(
      { error: "Forbidden", code: decisionAuth.code, message: decisionAuth.reason },
      { status: 403 }
    );
  }

  // 3. Parse and validate resolution body
  let body: {
    decision?: "ACCEPTED_RISK" | "FALSE_POSITIVE" | "BANK_CONFIRMED" | "REJECTED_INSTRUMENT";
    justification?: string;
  };

  try {
    body = await req.json();
  } catch {
    return NextResponse.json(
      { error: "Bad Request", message: "Invalid JSON request body." },
      { status: 400 }
    );
  }

  const validDecisions = ["ACCEPTED_RISK", "FALSE_POSITIVE", "BANK_CONFIRMED", "REJECTED_INSTRUMENT"];
  if (!body.decision || !validDecisions.includes(body.decision)) {
    return NextResponse.json(
      {
        error: "Bad Request",
        message: `Field 'decision' must be one of: ${validDecisions.join(", ")}`,
      },
      { status: 400 }
    );
  }

  if (!body.justification || body.justification.trim().length < 10) {
    return NextResponse.json(
      {
        error: "Bad Request",
        message: "Mandatory justification must be at least 10 characters explaining regulatory basis for resolution.",
      },
      { status: 400 }
    );
  }

  // 4. Execute resolution through risk engine
  const result = await resolveRiskFinding({
    findingId,
    fdrId,
    decision: body.decision,
    justification: body.justification.trim(),
    officerId: auth.userId,
    officerName: auth.userName,
    officerRole: auth.userRole,
    actor: auth,
    institutionId: findingDb.fdr.institutionId,
    institution: findingDb.fdr.institution,
    fdrCreatedByUserId: findingDb.fdr.createdByUserId,
    findingRiskCode: findingDb.riskCode,
  });

  if (!result.success) {
    const status =
      result.error?.includes("authorized") ||
      result.error?.includes("Separation of Duties") ||
      result.error?.includes("Jurisdiction")
        ? 403
        : 400;
    return NextResponse.json(
      { error: "Resolution Failed", message: result.error },
      { status }
    );
  }

  invalidateSyncCache();

  // 5. Query updated findings list to compute updated composite risk score
  let updatedScore;
  try {
    const allDbFindings = await prisma.fdrRiskFinding.findMany({
      where: { fdrId },
      include: { fdr: { include: { institution: true } } },
    });

    const mappedFindings: RiskFindingDto[] = allDbFindings.map((rf) => ({
      id: rf.id,
      fdrId: rf.fdrId,
      fdrNumber: rf.fdr.fdrNumber,
      institutionName: rf.fdr.institution.name,
      documentId: rf.documentId,
      riskCode: rf.riskCode,
      category: rf.category as RiskFindingCategory,
      sourceAnalysis: rf.sourceAnalysis as RiskFindingSourceAnalysis,
      severity: rf.severity,
      description: rf.description,
      resolutionState: rf.resolutionState as RiskFindingResolutionState,
      isResolved: rf.isResolved,
      createdAt: rf.createdAt.toISOString(),
    }));

    updatedScore = calculateCompositeFdrRisk(fdrId, mappedFindings);
  } catch {
    updatedScore = calculateCompositeFdrRisk(fdrId, result.finding ? [result.finding] : []);
  }

  return NextResponse.json({
    success: true,
    message: `Risk finding successfully marked as ${result.finding?.resolutionState}. Reviewer decision and audit event recorded.`,
    data: {
      finding: result.finding,
      updatedCompositeRisk: updatedScore,
    },
  });
}
