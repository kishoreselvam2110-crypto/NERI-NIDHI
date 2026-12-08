import { NextResponse } from "next/server";
import prisma, { isDatabaseExpectedOnline } from "@/lib/db";
import {
  authorizeInstitutionAccess,
  authorizeRegulatoryPrivilege,
  CENTRAL_REGULATORY_ROLES,
  resolveAuthContextAsync,
} from "@/lib/fdr/auth";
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
  const auth = await resolveAuthContextAsync(req);
  if (!auth) {
    return NextResponse.json(
      { error: "Unauthorized", message: "Authentication required." },
      { status: 401 }
    );
  }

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
      select: { id: true, institutionId: true },
    });

    if (!instrument) {
      return NextResponse.json(
        { error: "FDR_NOT_FOUND", message: `FDR instrument '${fdrId}' does not exist in database.` },
        { status: 404 }
      );
    }

    // Enforce object-level tenancy authorization (BOLA defense)
    const access = await authorizeInstitutionAccess(
      auth,
      instrument.institutionId,
      `fdr:${fdrId}:assignments`
    );
    if (!access.allowed) {
      return NextResponse.json(
        { error: "Forbidden", message: access.reason || "Access denied." },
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
  const auth = await resolveAuthContextAsync(req);
  if (!auth) {
    return NextResponse.json(
      { error: "Unauthorized", message: "Authentication required." },
      { status: 401 }
    );
  }

  const { fdrId } = await params;

  const privCheck = await authorizeRegulatoryPrivilege(
    auth,
    CENTRAL_REGULATORY_ROLES,
    `fdr:${fdrId}:assignments`
  );
  if (!privCheck.allowed) {
    return NextResponse.json(
      { error: "Forbidden", message: privCheck.reason },
      { status: 403 }
    );
  }

  if (!isDatabaseExpectedOnline()) {
    return NextResponse.json(
      { error: "DATABASE_UNAVAILABLE", message: "Database connection failed. Cannot assign reviewer while database is offline." },
      { status: 503 }
    );
  }

  try {
    const body = await req.json();
    const { officerId, officerName, officerRole, notes } = body;

    if (!officerId || !officerName || !officerRole) {
      return NextResponse.json(
        { error: "Bad Request", message: "Missing required officer identification fields." },
        { status: 400 }
      );
    }

    const res = await assignReviewerToInstrument({
      fdrId,
      officerId,
      officerName,
      officerRole,
      notes,
      actor: auth,
    });

    return NextResponse.json(res, { status: 201 });
  } catch (err: unknown) {
    const error = err as Error;

    const errorCode = typeof err === "object" && err !== null && "code" in err ? String((err as { code: unknown }).code) : undefined;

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
      !isDatabaseExpectedOnline()
    ) {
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
      error.message.includes("Unauthorized") || error.message.includes("Permission Denied");

    return NextResponse.json(
      { error: isUnauthorized ? "Forbidden" : "Internal Server Error", message: error.message },
      { status: isUnauthorized ? 403 : 500 }
    );
  }
}
