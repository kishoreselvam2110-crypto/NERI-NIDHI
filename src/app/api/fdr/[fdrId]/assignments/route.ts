import { NextResponse } from "next/server";
import prisma, {
  isDatabaseExpectedOnline,
  markDatabaseUnreachable,
} from "@/lib/db";
import { isAuthDatabaseConnectivityError } from "@/lib/auth/dbConnectivityError";
import { requireApiAuth } from "@/lib/fdr/auth";
import {
  authorizeFdrAccess,
  resolveVerifiedIdentity,
} from "@/lib/fdr/capabilities";
import { recordSecurityAuditEvent } from "@/lib/auth/securityAudit";
import { invalidateSyncCache } from "@/lib/fdr/syncCache";
import {
  assignReviewerToInstrument,
  getAssignmentsForInstrument,
  DatabaseUnavailableError,
  DocumentNotFoundError,
  AssignmentConflictError,
  isActiveAssignmentConflict,
} from "@/lib/fdr/lifecycleService";

export async function GET(
  req: Request,
  { params }: { params: Promise<{ fdrId: string }> }
) {
  const authResult = await requireApiAuth(req, "Authentication required.");
  if (!authResult.ok) return authResult.response;
  const auth = authResult.auth;

  const { fdrId } = await params;
  if (!isDatabaseExpectedOnline()) {
    return NextResponse.json(
      { error: "DATABASE_UNAVAILABLE", message: "Database connection unavailable." },
      { status: 503 }
    );
  }

  try {
    const instrument = await prisma.fdrInstrument.findUnique({
      where: { id: fdrId },
      select: {
        id: true,
        institutionId: true,
        createdByUserId: true,
        institution: {
          select: { id: true, regionCode: true, state: true, district: true, verificationStatus: true },
        },
      },
    });

    if (!instrument) {
      return NextResponse.json(
        { error: "FDR_NOT_FOUND", message: `FDR instrument '${fdrId}' does not exist in database.` },
        { status: 404 }
      );
    }

    const access = authorizeFdrAccess(
      auth,
      {
        id: instrument.id,
        institutionId: instrument.institutionId,
        createdByUserId: instrument.createdByUserId,
        institution: instrument.institution,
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
            : "CROSS_TENANT_DENIED",
        severity: access.code === "SOD_VIOLATION" ? "CRITICAL" : "WARNING",
        userId: auth.userId,
        actorRole: auth.userRole,
        targetResource: `fdr:${fdrId}:assignments`,
        details: { denialCode: access.code, reason: access.reason },
      });
      return NextResponse.json(
        { error: "Forbidden", code: access.code, message: access.reason || "Access denied." },
        { status: 403 }
      );
    }

    const { currentAssignment, history } = await getAssignmentsForInstrument(fdrId);

    return NextResponse.json({
      success: true,
      data: {
        fdrId,
        currentAssignment,
        history,
      },
    });
  } catch (err: unknown) {
    if (err instanceof DocumentNotFoundError || (err as Error).message?.includes("does not exist")) {
      return NextResponse.json(
        { error: "FDR_NOT_FOUND", message: `FDR instrument '${fdrId}' does not exist in database.` },
        { status: 404 }
      );
    }
    return NextResponse.json(
      { error: "DATABASE_UNAVAILABLE", message: "Database query failed while retrieving assignments." },
      { status: 503 }
    );
  }
}

export async function POST(
  req: Request,
  { params }: { params: Promise<{ fdrId: string }> }
) {
  const authResult = await requireApiAuth(req, "Authentication required.");
  if (!authResult.ok) return authResult.response;
  const auth = authResult.auth;

  const { fdrId } = await params;

  const actorIdentity = resolveVerifiedIdentity(auth);
  if (
    !actorIdentity.valid ||
    actorIdentity.role === "applicant" ||
    (actorIdentity.designation !== "SCRUTINY_OFFICER" &&
      actorIdentity.designation !== "REGIONAL_DIRECTOR")
  ) {
    const isSysAdmin = actorIdentity.designation === "SYSTEM_ADMIN";
    const denialCode = isSysAdmin
      ? "SOD_VIOLATION"
      : actorIdentity.code ?? "CAPABILITY_DENIED";
    await recordSecurityAuditEvent({
      eventType: isSysAdmin ? "SOD_VIOLATION" : "PRIVILEGE_ESCALATION_DENIED",
      severity: "CRITICAL",
      userId: auth.userId,
      actorRole: auth.userRole,
      targetResource: `fdr:${fdrId}:assignments`,
      details: {
        denialCode,
        reason: isSysAdmin
          ? "Separation of Duties violation: SYSTEM_ADMIN cannot assign reviewers to FDR instruments."
          : actorIdentity.reason ||
            `Role '${auth.userRole}' (${actorIdentity.designation || "NO_DESIGNATION"}) cannot assign FDR reviewers.`,
      },
    });
    return NextResponse.json(
      {
        error: "Forbidden",
        code: denialCode,
        message: isSysAdmin
          ? "Separation of Duties violation: SYSTEM_ADMIN cannot access or assign reviewers to FDR instruments."
          : actorIdentity.reason ||
            "Only active SCRUTINY_OFFICER or REGIONAL_DIRECTOR accounts may assign reviewers.",
      },
      { status: 403 }
    );
  }

  let body: Record<string, unknown>;
  try {
    body = (await req.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json(
      { error: "Bad Request", message: "Invalid JSON payload." },
      { status: 400 }
    );
  }

  const officerId = typeof body.officerId === "string" ? body.officerId : undefined;
  const reviewerUserId =
    typeof body.reviewerUserId === "string" ? body.reviewerUserId : undefined;
  const officerName =
    typeof body.officerName === "string" ? body.officerName : undefined;
  const officerRole =
    typeof body.officerRole === "string" ? body.officerRole : undefined;
  const notes = typeof body.notes === "string" ? body.notes : undefined;
  const targetReviewerId = reviewerUserId || officerId;

  if (!targetReviewerId || !officerName || !officerRole) {
    return NextResponse.json(
      { error: "Bad Request", message: "Missing required officer identification fields." },
      { status: 400 }
    );
  }

  if (!isDatabaseExpectedOnline()) {
    return NextResponse.json(
      { error: "DATABASE_UNAVAILABLE", message: "Database connection failed. Cannot assign reviewer while database is offline." },
      { status: 503 }
    );
  }

  try {
    const instrument = await prisma.fdrInstrument.findUnique({
      where: { id: fdrId },
      select: {
        id: true,
        institutionId: true,
        createdByUserId: true,
        institution: {
          select: { id: true, regionCode: true, state: true, district: true, verificationStatus: true },
        },
      },
    });

    if (!instrument) {
      return NextResponse.json(
        {
          error: "FDR_NOT_FOUND",
          code: "FDR_NOT_FOUND",
          message: `FDR instrument '${fdrId}' does not exist.`,
        },
        { status: 404 }
      );
    }

    const assignDecision = authorizeFdrAccess(
      auth,
      {
        id: instrument.id,
        institutionId: instrument.institutionId,
        createdByUserId: instrument.createdByUserId,
        institution: instrument.institution,
      },
      "ASSIGN_REVIEWER"
    );
    if (!assignDecision.allowed) {
      await recordSecurityAuditEvent({
        eventType:
          assignDecision.code === "SOD_VIOLATION"
            ? "SOD_VIOLATION"
            : assignDecision.code === "JURISDICTION_DENIED"
            ? "JURISDICTION_DENIED"
            : "PRIVILEGE_ESCALATION_DENIED",
        severity: "CRITICAL",
        userId: auth.userId,
        actorRole: auth.userRole,
        targetResource: `fdr:${fdrId}:assignments`,
        details: { denialCode: assignDecision.code, reason: assignDecision.reason },
      });
      return NextResponse.json(
        { error: "Forbidden", code: assignDecision.code, message: assignDecision.reason },
        { status: 403 }
      );
    }

    const res = await assignReviewerToInstrument({
      fdrId,
      officerId: targetReviewerId,
      reviewerUserId: targetReviewerId,
      officerName,
      officerRole,
      notes,
      actor: auth,
    });

    invalidateSyncCache();
    return NextResponse.json(res, { status: 201 });
  } catch (err: unknown) {
    const error = err as Error;

    const errorCode =
      typeof err === "object" && err !== null && "code" in err
        ? String((err as { code: unknown }).code)
        : undefined;

    if (
      error instanceof AssignmentConflictError ||
      errorCode === "ASSIGNMENT_CONFLICT" ||
      isActiveAssignmentConflict(err)
    ) {
      return NextResponse.json(
        {
          error: "ASSIGNMENT_CONFLICT",
          code: "ASSIGNMENT_CONFLICT",
          message: error.message || "An active reviewer assignment already exists for this instrument or was updated concurrently.",
        },
        { status: 409 }
      );
    }

    if (
      error instanceof DatabaseUnavailableError ||
      errorCode === "DATABASE_UNAVAILABLE" ||
      isAuthDatabaseConnectivityError(err) ||
      !isDatabaseExpectedOnline()
    ) {
      markDatabaseUnreachable();
      return NextResponse.json(
        {
          error: "DATABASE_UNAVAILABLE",
          code: "DATABASE_UNAVAILABLE",
          message: error.message || "Database connection unavailable. Assignment could not be durably committed.",
        },
        { status: 503 }
      );
    }

    if (
      error instanceof DocumentNotFoundError ||
      errorCode === "DOCUMENT_NOT_FOUND" ||
      error.message?.includes("does not exist")
    ) {
      return NextResponse.json(
        {
          error: "FDR_NOT_FOUND",
          code: "FDR_NOT_FOUND",
          message: error.message || `FDR instrument '${fdrId}' does not exist.`,
        },
        { status: 404 }
      );
    }

    const isUnauthorized =
      error.message.includes("Unauthorized") ||
      error.message.includes("Permission Denied") ||
      error.message.includes("Conflict of interest") ||
      error.message.includes("Separation of Duties") ||
      error.message.includes("Jurisdiction Denied");

    return NextResponse.json(
      { error: isUnauthorized ? "Forbidden" : "Internal Server Error", message: error.message },
      { status: isUnauthorized ? 403 : 400 }
    );
  }
}
