import { NextResponse } from "next/server";
import prisma, { isDatabaseExpectedOnline } from "@/lib/db";
import {
  requireApiAuth,
  resolveAuthorizedCommandCenterScope,
} from "@/lib/fdr/auth";
import { resolveVerifiedIdentity } from "@/lib/fdr/capabilities";
import { recordSecurityAuditEvent } from "@/lib/auth/securityAudit";
import { recordFdrAuditLogTx } from "@/lib/fdr/auditLog";
import { DatabaseUnavailableError, getCommandCenterData } from "@/lib/fdr/service";
import {
  buildFdrReportCsv,
  buildFdrReportPdfBuffer,
  type ReportExportFormat,
  type ReportExportType,
} from "@/lib/fdr/reportExport";

export const dynamic = "force-dynamic";

/**
 * GET /api/fdr/reports/export?type=portfolio_digest|maturity_schedule&format=csv|pdf&institutionId=...
 * Generates bounded, institution/jurisdiction/assignment-scoped, formula-injection-safe CSV/PDF exports.
 */
export async function GET(req: Request) {
  const authResult = await requireApiAuth(
    req,
    "Authentication required to export regulatory reports."
  );
  if (!authResult.ok) return authResult.response;
  const auth = authResult.auth;

  const identity = resolveVerifiedIdentity(auth);
  if (!identity.valid || !identity.role || identity.designation === "SYSTEM_ADMIN") {
    const isSysAdmin = identity.designation === "SYSTEM_ADMIN";
    await recordSecurityAuditEvent({
      eventType: isSysAdmin ? "SOD_VIOLATION" : "PRIVILEGE_ESCALATION_DENIED",
      severity: "WARNING",
      userId: auth.userId,
      actorRole: auth.userRole,
      targetResource: "/api/fdr/reports/export",
      details: {
        code: isSysAdmin ? "SOD_VIOLATION" : identity.code,
        designation: identity.designation ?? null,
        reason: isSysAdmin
          ? "SYSTEM_ADMIN cannot export institutional FDR financial reports."
          : identity.reason,
      },
    });
    return NextResponse.json(
      {
        error: "Forbidden",
        code: isSysAdmin ? "SOD_VIOLATION" : identity.code ?? "CAPABILITY_DENIED",
        message: isSysAdmin
          ? "Separation of Duties violation: SYSTEM_ADMIN is isolated from institutional financial portfolios and report exports."
          : identity.reason || `Role '${auth.userRole}' is not authorized to export FDR reports.`,
      },
      { status: 403 }
    );
  }

  const url = new URL(req.url);
  const rawType = url.searchParams.get("type") || "portfolio_digest";
  const rawFormat = url.searchParams.get("format") || "csv";
  const requestedInstitutionId = url.searchParams.get("institutionId");

  if (rawType !== "portfolio_digest" && rawType !== "maturity_schedule") {
    return NextResponse.json(
      {
        error: "Bad Request",
        message: `Unsupported report type '${rawType}'. Allowed: portfolio_digest, maturity_schedule.`,
      },
      { status: 400 }
    );
  }

  if (rawFormat !== "csv" && rawFormat !== "pdf") {
    return NextResponse.json(
      {
        error: "Bad Request",
        message: `Unsupported export format '${rawFormat}'. Allowed: csv, pdf.`,
      },
      { status: 400 }
    );
  }

  const reportType: ReportExportType = rawType;
  const format: ReportExportFormat = rawFormat;

  const scope = await resolveAuthorizedCommandCenterScope(
    auth,
    requestedInstitutionId,
    `report:export:${reportType}`
  );
  if (!scope.allowed) {
    return NextResponse.json(
      { error: scope.error, code: scope.code, message: scope.message },
      { status: scope.status }
    );
  }

  if (!isDatabaseExpectedOnline() && process.env.ENABLE_SYNTHETIC_DEMO_MODE !== "true") {
    return NextResponse.json(
      {
        error: "DATABASE_UNAVAILABLE",
        code: "DATABASE_UNAVAILABLE",
        message: "Database connection failed. Regulatory report export is unavailable while database is offline.",
      },
      { status: 503 }
    );
  }

  try {
    const payload = await getCommandCenterData(
      scope.institutionFilter,
      auth.userRole,
      {
        mode: scope.mode,
        institutionFilter: scope.institutionFilter,
        assignedFdrIds: scope.assignedFdrIds,
        institutionWhereClause: scope.institutionWhereClause,
      }
    );
    const now = new Date();
    const dateStamp = now.toISOString().slice(0, 10);
    const baseFilename =
      reportType === "maturity_schedule"
        ? `fdr-maturity-escalation-${dateStamp}`
        : `fdr-portfolio-digest-${dateStamp}`;

    if (format === "csv") {
      const exported = buildFdrReportCsv({
        reportType,
        payload,
        exportedBy: auth.userName,
        exportedRole: auth.userRole,
        generatedAt: now,
      });

      if (payload.source === "database" && isDatabaseExpectedOnline()) {
        try {
          await recordFdrAuditLogTx(prisma, {
            fdrId: null,
            institutionId: scope.auditInstitutionId,
            actorId: auth.userId,
            actorName: auth.userName,
            actorRole: auth.userRole,
            action: "REPORT_EXPORTED",
            entityType: "REPORT_EXPORT",
            entityId: `${reportType}:csv`,
            details: {
              reportType,
              format: "csv",
              rowCount: exported.rowCount,
              totalMatched: exported.totalMatched,
              truncated: exported.truncated,
              dataSource: payload.source,
            },
          });
        } catch {
          // Audit logging must not discard an already-compiled authorized read export
        }
      }

      return new NextResponse(exported.csv, {
        status: 200,
        headers: {
          "Content-Type": "text/csv; charset=utf-8",
          "Content-Disposition": `attachment; filename="${baseFilename}.csv"`,
          "Cache-Control": "no-store, no-cache, must-revalidate",
          "X-Content-Type-Options": "nosniff",
          "X-Export-Row-Count": String(exported.rowCount),
          "X-Export-Data-Source": payload.source,
        },
      });
    }

    const exportedPdf = buildFdrReportPdfBuffer({
      reportType,
      payload,
      exportedBy: auth.userName,
      exportedRole: auth.userRole,
      generatedAt: now,
    });

    if (payload.source === "database" && isDatabaseExpectedOnline()) {
      try {
        await recordFdrAuditLogTx(prisma, {
          fdrId: null,
          institutionId: scope.auditInstitutionId,
          actorId: auth.userId,
          actorName: auth.userName,
          actorRole: auth.userRole,
          action: "REPORT_EXPORTED",
          entityType: "REPORT_EXPORT",
          entityId: `${reportType}:pdf`,
          details: {
            reportType,
            format: "pdf",
            rowCount: exportedPdf.rowCount,
            pageCount: exportedPdf.pageCount,
            totalMatched: exportedPdf.totalMatched,
            truncated: exportedPdf.truncated,
            dataSource: payload.source,
          },
        });
      } catch {
        // Non-blocking for authorized read export
      }
    }

    return new NextResponse(new Uint8Array(exportedPdf.buffer), {
      status: 200,
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": `attachment; filename="${baseFilename}.pdf"`,
        "Cache-Control": "no-store, no-cache, must-revalidate",
        "X-Content-Type-Options": "nosniff",
        "X-Export-Row-Count": String(exportedPdf.rowCount),
        "X-Export-Page-Count": String(exportedPdf.pageCount),
        "X-Export-Data-Source": payload.source,
      },
    });
  } catch (err: unknown) {
    const error = err as Error;
    const errorCode =
      typeof err === "object" && err !== null && "code" in err
        ? String((err as { code: unknown }).code)
        : undefined;

    if (
      error instanceof DatabaseUnavailableError ||
      errorCode === "DATABASE_UNAVAILABLE" ||
      !isDatabaseExpectedOnline()
    ) {
      return NextResponse.json(
        {
          error: "DATABASE_UNAVAILABLE",
          code: "DATABASE_UNAVAILABLE",
          message: "Database connection failed. Report export unavailable while database is offline.",
        },
        { status: 503 }
      );
    }

    return NextResponse.json(
      {
        error: "Internal Server Error",
        message: `Failed to generate ${format.toUpperCase()} report: ${error.message}`,
      },
      { status: 500 }
    );
  }
}
