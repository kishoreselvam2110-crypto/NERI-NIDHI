import { NextResponse } from "next/server";
import { requireApiAuth } from "@/lib/fdr/auth";
import { authorizeFdrAccess, resolveVerifiedIdentity } from "@/lib/fdr/capabilities";
import { recordSecurityAuditEvent } from "@/lib/auth/securityAudit";
import { getInstrumentLifecycleDetail, DatabaseUnavailableError, DocumentNotFoundError } from "@/lib/fdr/lifecycleService";
import prisma, { isDatabaseExpectedOnline } from "@/lib/db";

export async function GET(
  req: Request,
  { params }: { params: Promise<{ fdrId: string }> }
) {
  const authResult = await requireApiAuth(
    req,
    "Authentication required to access instrument lifecycle."
  );
  if (!authResult.ok) return authResult.response;
  const auth = authResult.auth;

  const { fdrId } = await params;
  if (!fdrId) {
    return NextResponse.json(
      { error: "Bad Request", message: "Missing required route parameter: fdrId" },
      { status: 400 }
    );
  }

  if (!isDatabaseExpectedOnline()) {
    return NextResponse.json(
      {
        error: "DATABASE_UNAVAILABLE",
        code: "DATABASE_UNAVAILABLE",
        message: "Database connection failed. Cannot retrieve instrument lifecycle while database is offline.",
      },
      { status: 503 }
    );
  }

  try {
    const actorIdentity = resolveVerifiedIdentity(auth);
    if (actorIdentity.designation === "SYSTEM_ADMIN") {
      await recordSecurityAuditEvent({
        eventType: "SOD_VIOLATION",
        severity: "WARNING",
        userId: auth.userId,
        actorRole: auth.userRole,
        targetResource: `fdr:${fdrId}:lifecycle`,
        details: {
          denialCode: "SOD_VIOLATION",
          reason: "SYSTEM_ADMIN cannot read or query FDR lifecycle dossiers.",
        },
      });
      return NextResponse.json(
        {
          error: "Forbidden",
          code: "SOD_VIOLATION",
          message: "Separation of Duties violation: SYSTEM_ADMIN cannot read FDR instrument lifecycles.",
        },
        { status: 403 }
      );
    }

    const dbFdr = await prisma.fdrInstrument.findUnique({
      where: { id: fdrId },
      select: {
        id: true,
        institutionId: true,
        createdByUserId: true,
        institution: {
          select: {
            id: true,
            regionCode: true,
            state: true,
            district: true,
            verificationStatus: true,
          },
        },
      },
    });

    if (!dbFdr) {
      return NextResponse.json(
        {
          error: "FDR_NOT_FOUND",
          code: "FDR_NOT_FOUND",
          message: `FDR instrument '${fdrId}' does not exist in database.`,
        },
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
          access.code === "SOD_VIOLATION"
            ? "SOD_VIOLATION"
            : access.code === "JURISDICTION_DENIED"
            ? "JURISDICTION_DENIED"
            : access.code === "ASSIGNMENT_SCOPE_DENIED"
            ? "ASSIGNMENT_SCOPE_DENIED"
            : "CROSS_TENANT_DENIED",
        severity: access.code === "SOD_VIOLATION" ? "CRITICAL" : "WARNING",
        userId: auth.userId,
        actorRole: auth.userRole,
        targetResource: `fdr:${fdrId}:lifecycle`,
        details: { denialCode: access.code, reason: access.reason },
      });
      return NextResponse.json(
        { error: "Forbidden", code: access.code, message: access.reason || "Access denied to this FDR record." },
        { status: 403 }
      );
    }

    const detail = await getInstrumentLifecycleDetail(fdrId);

    return NextResponse.json({
      success: true,
      data: detail,
    });
  } catch (err: unknown) {
    const error = err as Error;
    const errorCode = typeof err === "object" && err !== null && "code" in err ? String((err as { code: unknown }).code) : undefined;

    if (
      error instanceof DatabaseUnavailableError ||
      errorCode === "DATABASE_UNAVAILABLE" ||
      !isDatabaseExpectedOnline()
    ) {
      return NextResponse.json(
        {
          error: "DATABASE_UNAVAILABLE",
          code: "DATABASE_UNAVAILABLE",
          message: error.message || "Database connection failed. Cannot retrieve instrument lifecycle while database is offline.",
        },
        { status: 503 }
      );
    }

    if (
      error instanceof DocumentNotFoundError ||
      errorCode === "DOCUMENT_NOT_FOUND" ||
      error.message?.includes("not found")
    ) {
      return NextResponse.json(
        {
          error: "FDR_NOT_FOUND",
          code: "FDR_NOT_FOUND",
          message: error.message || `FDR instrument '${fdrId}' does not exist in database.`,
        },
        { status: 404 }
      );
    }

    return NextResponse.json(
      { error: "Internal Server Error", message: error.message },
      { status: 500 }
    );
  }
}
