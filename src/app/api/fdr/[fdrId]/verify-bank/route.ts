import { NextResponse } from "next/server";
import prisma, { markDatabaseUnreachable } from "@/lib/db";
import {
  authorizeInstitutionAccess,
  authorizeRegulatoryPrivilege,
  CENTRAL_REGULATORY_ROLES,
  resolveAuthContextAsync,
} from "@/lib/fdr/auth";
import {
  executeBankVerificationRequest,
  getBankVerificationsForFdr,
  getBankVerificationProvider,
} from "@/lib/fdr/bankVerificationProvider";
import type { BankVerificationMode } from "@/lib/fdr/types";

/**
 * POST /api/fdr/[fdrId]/verify-bank
 * Initiates an independent bank verification inquiry through the Bank Verification Provider.
 * Enforces role authorization and records an immutable audit trail.
 */
export async function POST(
  req: Request,
  context: { params: Promise<{ fdrId: string }> }
) {
  const { fdrId } = await context.params;

  // 1. Authenticate user (multi-instance DB session + revocation verified)
  const auth = await resolveAuthContextAsync(req);
  if (!auth) {
    return NextResponse.json(
      { error: "Unauthorized", message: "Authentication required to initiate bank verification." },
      { status: 401 }
    );
  }

  // 2. Query FDR instrument to verify institutional boundary
  let fdrInstitutionId: string | null = null;
  let fdrInstrument: {
    id: string;
    fdrNumber: string;
    amount: number;
    bankName: string;
    ifscCode: string;
  } | null = null;

  try {
    const dbFdr = await prisma.fdrInstrument.findUnique({
      where: { id: fdrId },
      include: { institution: true },
    });
    if (dbFdr) {
      fdrInstitutionId = dbFdr.institutionId;
      fdrInstrument = {
        id: dbFdr.id,
        fdrNumber: dbFdr.fdrNumber,
        amount: Number(dbFdr.amount),
        bankName: dbFdr.bankName,
        ifscCode: dbFdr.ifscCode,
      };
    }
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

  if (!fdrInstitutionId || !fdrInstrument) {
    return NextResponse.json(
      { error: "Not Found", code: "FDR_NOT_FOUND", message: `FDR instrument '${fdrId}' does not exist.` },
      { status: 404 }
    );
  }

  const authCheck = await authorizeInstitutionAccess(
    auth,
    fdrInstitutionId,
    `fdr:${fdrId}:verify-bank`
  );
  if (!authCheck.allowed) {
    return NextResponse.json(
      { error: "Forbidden", message: authCheck.reason },
      { status: 403 }
    );
  }

  const privCheck = await authorizeRegulatoryPrivilege(
    auth,
    CENTRAL_REGULATORY_ROLES,
    `fdr:${fdrId}:verify-bank`
  );
  if (!privCheck.allowed) {
    return NextResponse.json(
      { error: "Forbidden", message: privCheck.reason },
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
        fdrId: fdrInstrument.id,
        fdrNumber: fdrInstrument.fdrNumber,
        amount: fdrInstrument.amount,
        bankName: fdrInstrument.bankName,
        ifscCode: fdrInstrument.ifscCode,
        officerUserId: auth.userId,
        officerName: auth.userName,
        officerRole: auth.userRole,
        simulationScenario: body.simulationScenario,
      },
      provider
    );

    return NextResponse.json({
      success: true,
      data: result,
    });
  } catch (err: unknown) {
    const error = err as Error;
    const isAuthError = error.message.includes("authorized");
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

  const auth = await resolveAuthContextAsync(req);
  if (!auth) {
    return NextResponse.json(
      { error: "Unauthorized", message: "Authentication required." },
      { status: 401 }
    );
  }

  try {
    const dbFdr = await prisma.fdrInstrument.findUnique({
      where: { id: fdrId },
      select: { id: true, institutionId: true },
    });

    if (!dbFdr) {
      return NextResponse.json(
        { error: "Not Found", code: "FDR_NOT_FOUND", message: `FDR instrument '${fdrId}' does not exist.` },
        { status: 404 }
      );
    }

    const access = await authorizeInstitutionAccess(
      auth,
      dbFdr.institutionId,
      `fdr:${fdrId}:verify-bank`
    );
    if (!access.allowed) {
      return NextResponse.json(
        { error: "Forbidden", message: access.reason },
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
