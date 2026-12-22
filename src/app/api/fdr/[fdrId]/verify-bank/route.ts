import { NextResponse } from "next/server";
import prisma, { markDatabaseUnreachable } from "@/lib/db";
import { requireApiAuth } from "@/lib/fdr/auth";
import { authorizeFdrAccess, authorizeVerificationAction, type InstitutionTarget } from "@/lib/fdr/capabilities";
import { recordSecurityAuditEvent } from "@/lib/auth/securityAudit";
import { invalidateSyncCache } from "@/lib/fdr/syncCache";
import {
  executeBankVerificationRequest,
  getBankVerificationsForFdr,
  getBankVerificationProvider,
} from "@/lib/fdr/bankVerificationProvider";
import type { BankVerificationMode } from "@/lib/fdr/types";

/**
 * POST /api/fdr/[fdrId]/verify-bank
 * Initiates an independent bank verification inquiry through the Bank Verification Provider.
 * Enforces jurisdiction, role capability, SoD, and records an immutable audit trail.
 */
export async function POST(
  req: Request,
  context: { params: Promise<{ fdrId: string }> }
) {
  const { fdrId } = await context.params;

  const authResult = await requireApiAuth(
    req,
    "Authentication required to initiate bank verification."
  );
  if (!authResult.ok) return authResult.response;
  const auth = authResult.auth;

  let dbFdr: {
    id: string;
    institutionId: string;
    createdByUserId: string | null;
    fdrNumber: string;
    amount: unknown;
    bankName: string;
    ifscCode: string;
    institution: Partial<InstitutionTarget>;
  } | null = null;

  try {
    dbFdr = await prisma.fdrInstrument.findUnique({
      where: { id: fdrId },
      include: { institution: true },
    });
  } catch {
    markDatabaseUnreachable();
    return NextResponse.json(
      {
        error: "Service Unavailable",
        code: "DATABASE_UNAVAILABLE",
        message: "Database connection unavailable. Cannot initiate bank verification.",
      },
      { status: 503 }
    );
  }

  if (!dbFdr) {
    return NextResponse.json(
      { error: "Not Found", code: "FDR_NOT_FOUND", message: `FDR instrument '${fdrId}' does not exist.` },
      { status: 404 }
    );
  }

  const verifyAuthz = authorizeVerificationAction(
    auth,
    {
      id: dbFdr.id,
      institutionId: dbFdr.institutionId,
      createdByUserId: dbFdr.createdByUserId,
      institution: dbFdr.institution,
    },
    "BANK_VERIFY"
  );
  if (!verifyAuthz.allowed) {
    await recordSecurityAuditEvent({
      eventType:
        verifyAuthz.code === "SOD_VIOLATION"
          ? "SOD_VIOLATION"
          : verifyAuthz.code === "JURISDICTION_DENIED"
          ? "JURISDICTION_DENIED"
          : "PRIVILEGE_ESCALATION_DENIED",
      severity: verifyAuthz.code === "SOD_VIOLATION" ? "CRITICAL" : "WARNING",
      userId: auth.userId,
      actorRole: auth.userRole,
      targetResource: `fdr:${fdrId}:verify-bank`,
      details: { denialCode: verifyAuthz.code, reason: verifyAuthz.reason },
    });
    return NextResponse.json(
      { error: "Forbidden", code: verifyAuthz.code, message: verifyAuthz.reason },
      { status: 403 }
    );
  }

  // 3. Parse optional simulation scenario or provider mode
  let body: {
    simulationScenario?: "MATCH" | "AMOUNT_MISMATCH" | "NOT_FOUND" | "INCONCLUSIVE" | "UNAVAILABLE" | "TIMEOUT";
    preferMode?: BankVerificationMode;
  } = {};

  try {
    const text = await req.text();
    if (text) {
      body = JSON.parse(text);
    }
  } catch {
    return NextResponse.json(
      { error: "Bad Request", message: "Invalid JSON in request body." },
      { status: 400 }
    );
  }

  // 4. Execute verification through provider gateway (defaults to PRODUCTION_LIVE)
  try {
    const provider = getBankVerificationProvider(body.preferMode || "PRODUCTION_LIVE");
    const result = await executeBankVerificationRequest(
      {
        fdrId: dbFdr.id,
        fdrNumber: dbFdr.fdrNumber,
        amount: Number(dbFdr.amount),
        bankName: dbFdr.bankName,
        ifscCode: dbFdr.ifscCode,
        officerUserId: auth.userId,
        officerName: auth.userName,
        officerRole: auth.userRole,
        simulationScenario: body.simulationScenario,
        actor: auth,
        institutionId: dbFdr.institutionId,
        institution: dbFdr.institution,
        createdByUserId: dbFdr.createdByUserId,
      },
      provider
    );

    invalidateSyncCache();
    return NextResponse.json({
      success: true,
      data: result,
    });
  } catch (err: unknown) {
    const error = err as Error;
    const isAuthError = error.message.includes("authorized") || error.message.includes("Separation of Duties");
    return NextResponse.json(
      {
        error: isAuthError ? "Forbidden" : "Verification Request Failed",
        message: error.message,
      },
      { status: isAuthError ? 403 : 400 }
    );
  }
}

/**
 * GET /api/fdr/[fdrId]/verify-bank
 * Returns provider gateway status and historical verification requests for an FDR instrument.
 */
export async function GET(
  req: Request,
  context: { params: Promise<{ fdrId: string }> }
) {
  const { fdrId } = await context.params;

  const authResult = await requireApiAuth(req, "Authentication required.");
  if (!authResult.ok) return authResult.response;
  const auth = authResult.auth;

  try {
    const dbFdr = await prisma.fdrInstrument.findUnique({
      where: { id: fdrId },
      include: { institution: true },
    });

    if (!dbFdr) {
      return NextResponse.json(
        { error: "Not Found", code: "FDR_NOT_FOUND", message: `FDR instrument '${fdrId}' does not exist.` },
        { status: 404 }
      );
    }

    const access = authorizeFdrAccess(
      auth,
      {
        id: dbFdr.id,
        institutionId: dbFdr.institutionId,
        createdByUserId: dbFdr.createdByUserId,
        institution: dbFdr.institution,
      },
      "READ"
    );
    if (!access.allowed) {
      await recordSecurityAuditEvent({
        eventType:
          access.code === "JURISDICTION_DENIED"
            ? "JURISDICTION_DENIED"
            : access.code === "ASSIGNMENT_SCOPE_DENIED"
            ? "ASSIGNMENT_SCOPE_DENIED"
            : "CROSS_TENANT_DENIED",
        severity: "WARNING",
        userId: auth.userId,
        actorRole: auth.userRole,
        targetResource: `fdr:${fdrId}:verify-bank`,
        details: { denialCode: access.code, reason: access.reason },
      });
      return NextResponse.json(
        { error: "Forbidden", code: access.code, message: access.reason },
        { status: 403 }
      );
    }
  } catch {
    markDatabaseUnreachable();
    return NextResponse.json(
      {
        error: "Service Unavailable",
        code: "DATABASE_UNAVAILABLE",
        message: "Database connection unavailable. Cannot verify FDR access.",
      },
      { status: 503 }
    );
  }

  const provider = getBankVerificationProvider("PRODUCTION_LIVE");
  const providerStatus = await provider.getStatus();
  const history = await getBankVerificationsForFdr(fdrId);

  return NextResponse.json({
    success: true,
    provider: providerStatus,
    history,
  });
}
