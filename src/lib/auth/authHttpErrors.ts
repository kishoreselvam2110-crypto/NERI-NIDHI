import { NextResponse } from "next/server.js";
import { markDatabaseUnreachable } from "../db.ts";
import { isAuthDatabaseConnectivityError } from "./dbConnectivityError.ts";

export { isAuthDatabaseConnectivityError };

/**
 * Builds a controlled, sanitized JSON error response for auth API endpoints so
 * database outages never fall through to Next.js HTML 500 error pages or leak secrets.
 */
export function buildAuthServiceErrorResponse(
  err: unknown,
  contextLabel: string,
  options?: { treatAllAsDatabaseUnavailable?: boolean }
): NextResponse {
  const isDbFailure =
    options?.treatAllAsDatabaseUnavailable || isAuthDatabaseConnectivityError(err);

  if (isDbFailure) {
    markDatabaseUnreachable();
    console.error(`[Auth API] ${contextLabel} database connectivity failure:`, err);
    return NextResponse.json(
      {
        error: "DATABASE_UNAVAILABLE",
        message: "Authentication service is temporarily unavailable. Please retry shortly.",
      },
      { status: 503, headers: { "Cache-Control": "no-store" } }
    );
  }

  console.error(`[Auth API] ${contextLabel} unexpected service error:`, err);
  return NextResponse.json(
    {
      error: "SERVICE_UNAVAILABLE",
      message: "Authentication request could not be completed. Please retry shortly.",
    },
    { status: 500, headers: { "Cache-Control": "no-store" } }
  );
}
