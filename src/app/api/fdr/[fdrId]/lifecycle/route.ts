import { NextResponse } from "next/server";
import {
  authorizeInstitutionAccess,
  resolveAuthContextAsync,
} from "@/lib/fdr/auth";
import { getInstrumentLifecycleDetail, DatabaseUnavailableError, DocumentNotFoundError } from "@/lib/fdr/lifecycleService";
import { isDatabaseExpectedOnline } from "@/lib/db";

export async function GET(
  req: Request,
  { params }: { params: Promise<{ fdrId: string }> }
) {
  const auth = await resolveAuthContextAsync(req);
  if (!auth) {
    return NextResponse.json(
      { error: "Unauthorized", message: "Authentication required to access instrument lifecycle." },
      { status: 401 }
    );
  }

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
    const detail = await getInstrumentLifecycleDetail(fdrId);

    // Verify institutional access scope
    const access = await authorizeInstitutionAccess(
      auth,
      detail.instrument.institutionId,
      `fdr:${fdrId}:lifecycle`
    );
    if (!access.allowed) {
      return NextResponse.json(
        { error: "Forbidden", message: access.reason || "Access denied to this FDR record." },
        { status: 403 }
      );
    }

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
