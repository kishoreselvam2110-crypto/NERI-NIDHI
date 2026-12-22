import { NextResponse } from "next/server";
import prisma, { isDatabaseExpectedOnline } from "@/lib/db";
import {
  authorizeInstitutionAccess,
  requireApiAuth,
  resolveAuthorizedCommandCenterScope,
} from "@/lib/fdr/auth";
import { authorizeForensicAccess, resolveVerifiedIdentity } from "@/lib/fdr/capabilities";
import { recordSecurityAuditEvent } from "@/lib/auth/securityAudit";
import { getCommandCenterData } from "@/lib/fdr/service";
import { DatabaseUnavailableError } from "@/lib/fdr/errors";
import { syncPersistentAlerts, resolveAlert, resolveAllAlerts } from "@/lib/fdr/alertEngine";
import { invalidateSyncCache } from "@/lib/fdr/syncCache";
import type { FdrSyncResponseDto } from "@/lib/fdr/types";

export const dynamic = "force-dynamic";

const NOTICE_OR_ALERT_DESIGNATIONS = new Set([
  "SCRUTINY_OFFICER",
  "REGIONAL_DIRECTOR",
  "CENTRAL_AUDIT_INSPECTOR",
  "FINANCE_BANK_LIAISON",
]);

/**
 * GET /api/fdr/sync
 * Protected Next.js Route Handler for live controlled polling (default 30s interval).
 * Shared sync micro-cache is disabled to guarantee zero cross-principal payload leakage.
 */
export async function GET(req: Request) {
  const authResult = await requireApiAuth(
    req,
    "Authentication required to query live FDR operations."
  );
  if (!authResult.ok) return authResult.response;
  const auth = authResult.auth;

  const { searchParams } = new URL(req.url);
  const requestedInstitutionId = searchParams.get("institutionId") || undefined;

  const scope = await resolveAuthorizedCommandCenterScope(
    auth,
    requestedInstitutionId,
    `/api/fdr/sync${requestedInstitutionId ? `?institutionId=${requestedInstitutionId}` : ""}`
  );
  if (!scope.allowed) {
    return NextResponse.json(
      { error: scope.error, code: scope.code, message: scope.message },
      { status: scope.status }
    );
  }

  // Check database availability before performing live synchronization
  if (!isDatabaseExpectedOnline()) {
    return NextResponse.json(
      {
        success: false,
        error: "DATABASE_UNAVAILABLE",
        code: "DATABASE_UNAVAILABLE",
        message: "Database connection failed. Live synchronization unavailable while database is offline.",
      },
      { status: 503 }
    );
  }

  try {
    // 3. Fetch latest metrics snapshot strictly scoped to active memberships / assignments / jurisdiction
    const metrics = await getCommandCenterData(
      scope.institutionFilter,
      auth.userRole,
      {
        mode: scope.mode,
        institutionFilter: scope.institutionFilter,
        assignedFdrIds: scope.assignedFdrIds,
        institutionWhereClause: scope.institutionWhereClause,
      }
    );

    // 4. Synchronize persistent database-backed alerts with idempotent deduplication
    const alertSync = await syncPersistentAlerts(
      metrics.instruments,
      metrics.unresolvedDiscrepancies,
      scope.institutionFilter
    );

    const activeAlerts = alertSync.activeAlerts;
    const criticalAlertsCount = activeAlerts.filter((a) => a.severity === "CRITICAL").length;
    const serverTimestamp = new Date().toISOString();

    const responsePayload: FdrSyncResponseDto = {
      success: true,
      serverTimestamp,
      intervalSeconds: 30,
      syncMode: "CONTROLLED_POLLING",
      databaseVerified: metrics.source === "database",
      metrics: {
        ...metrics,
        timestamp: serverTimestamp,
        criticalAlerts: activeAlerts.filter((a) => a.severity === "CRITICAL"),
      },
      alerts: activeAlerts,
      activeAlertsCount: activeAlerts.length,
      criticalAlertsCount,
      recentAuditEvents: metrics.recentAuditEvents,
    };

    return NextResponse.json(responsePayload, {
      headers: {
        "Cache-Control": "no-store, no-cache, must-revalidate, proxy-revalidate",
        "X-Sync-Interval": "30",
        "X-Cache": "DISABLED",
        "X-Server-Time": serverTimestamp,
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
      !isDatabaseExpectedOnline() ||
      error.message?.includes("database") ||
      error.message?.includes("Prisma")
    ) {
      return NextResponse.json(
        {
          success: false,
          error: "DATABASE_UNAVAILABLE",
          code: "DATABASE_UNAVAILABLE",
          message: "Database connection failed. Live synchronization unavailable while database is offline.",
        },
        { status: 503 }
      );
    }
    return NextResponse.json(
      {
        success: false,
        error: "Internal Server Error",
        message: `Failed to synchronize FDR Command Center: ${error.message}`,
      },
      { status: 500 }
    );
  }
}

/**
 * POST /api/fdr/sync
 * Performs authorized state actions (notice issuance, alert resolution) with strict jurisdiction & SoD enforcement.
 */
export async function POST(req: Request) {
  const authResult = await requireApiAuth(req, "Authentication required.");
  if (!authResult.ok) return authResult.response;
  const auth = authResult.auth;

  const identity = resolveVerifiedIdentity(auth);
  if (!identity.valid || !identity.role) {
    return NextResponse.json(
      { error: "Forbidden", message: identity.reason || "Invalid principal authority." },
      { status: 403 }
    );
  }

  if (
    identity.role === "applicant" ||
    !identity.designation ||
    !NOTICE_OR_ALERT_DESIGNATIONS.has(identity.designation)
  ) {
    await recordSecurityAuditEvent({
      eventType:
        identity.designation === "SYSTEM_ADMIN"
          ? "SOD_VIOLATION"
          : "PRIVILEGE_ESCALATION_DENIED",
      severity: "WARNING",
      userId: auth.userId,
      actorRole: auth.userRole,
      targetResource: "/api/fdr/sync",
      details: { designation: identity.designation },
    });
    return NextResponse.json(
      {
        error: "Forbidden",
        message: `Role '${auth.userRole}' (${identity.designation ?? "institutional"}) is not authorized to mutate alerts or issue statutory notices.`,
      },
      { status: 403 }
    );
  }

  try {
    const body = await req.json();
    const { action, alertId, institutionId, note } = body;

    if (action === "ISSUE_ALERT_NOTICE") {
      if (!alertId) {
        return NextResponse.json(
          { error: "Bad Request", message: "Missing required parameter: alertId" },
          { status: 400 }
        );
      }

      const existingAlert = await prisma.fdrAlert.findUnique({
        where: { id: alertId },
        include: {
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

      if (!existingAlert) {
        return NextResponse.json(
          { error: "Not Found", message: "Alert not found." },
          { status: 404 }
        );
      }

      const access = await authorizeInstitutionAccess(
        auth,
        existingAlert.institution,
        `alert:notice:${alertId}`,
        "READ"
      );
      if (!access.allowed) {
        return NextResponse.json(
          { error: "Forbidden", message: access.reason || "Cross-institution notice dispatch denied." },
          { status: 403 }
        );
      }

      const { recordFdrAuditLogTx } = await import("@/lib/fdr/auditLog");
      await recordFdrAuditLogTx(prisma, {
        fdrId: existingAlert.fdrId ?? null,
        institutionId: existingAlert.institutionId,
        actorId: auth.userId,
        actorName: auth.userName,
        actorRole: auth.userRole,
        action: "STATUTORY_NOTICE_ISSUED",
        entityType: "FDR_ALERT",
        entityId: existingAlert.id,
        reason:
          typeof note === "string" && note.trim()
            ? note.trim()
            : `Formal escalation notice dispatched for '${existingAlert.title}'.`,
        details: {
          alertId: existingAlert.id,
          alertTitle: existingAlert.title,
          severity: existingAlert.severity,
        },
      });

      invalidateSyncCache();
      return NextResponse.json({
        success: true,
        message: `Formal regulatory notice recorded in immutable audit ledger for alert '${existingAlert.title}'.`,
      });
    }

    if (action === "RESOLVE_ALERT") {
      if (!alertId) {
        return NextResponse.json(
          { error: "Bad Request", message: "Missing required parameter: alertId" },
          { status: 400 }
        );
      }

      const existingAlert = await prisma.fdrAlert.findUnique({
        where: { id: alertId },
        include: {
          fdr: {
            select: { id: true, institutionId: true, createdByUserId: true },
          },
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

      if (!existingAlert) {
        return NextResponse.json(
          { error: "Not Found", message: "Alert not found." },
          { status: 404 }
        );
      }

      const decision = authorizeForensicAccess(
        auth,
        {
          id: existingAlert.fdrId || existingAlert.id,
          institutionId: existingAlert.institutionId,
          createdByUserId: existingAlert.fdr?.createdByUserId,
          institution: existingAlert.institution,
        },
        "RESOLVE_FINDING",
        { findingRiskCode: existingAlert.alertType }
      );
      if (!decision.allowed) {
        return NextResponse.json(
          { error: "Forbidden", message: decision.reason || "Jurisdiction or SoD check failed." },
          { status: 403 }
        );
      }

      const res = await resolveAlert(alertId, auth.userId, auth.userName, auth.userRole);
      if (!res.success) {
        return NextResponse.json(
          { error: "Not Found", message: res.error || "Alert not found." },
          { status: 404 }
        );
      }

      invalidateSyncCache();
      return NextResponse.json({
        success: true,
        message: "Alert marked as resolved.",
        alert: res.alert,
      });
    }

    if (action === "RESOLVE_ALL_ALERTS") {
      if (
        identity.designation !== "SCRUTINY_OFFICER" &&
        identity.designation !== "REGIONAL_DIRECTOR" &&
        identity.designation !== "CENTRAL_AUDIT_INSPECTOR"
      ) {
        return NextResponse.json(
          {
            error: "Forbidden",
            message: `Designation '${identity.designation}' lacks batch alert resolution authority.`,
          },
          { status: 403 }
        );
      }

      const scope = await resolveAuthorizedCommandCenterScope(
        auth,
        institutionId,
        `alerts:resolve-all:${institutionId || "scoped"}`
      );
      if (!scope.allowed) {
        return NextResponse.json(
          { error: scope.error, message: scope.message },
          { status: scope.status }
        );
      }

      let targetScope: string | string[] | undefined = scope.institutionFilter;
      if (scope.mode === "JURISDICTION") {
        const scopedInsts = await prisma.institution.findMany({
          where: scope.institutionWhereClause,
          select: { id: true },
        });
        targetScope = scopedInsts.map((i) => i.id);
        if (targetScope.length === 0) {
          return NextResponse.json({
            success: true,
            message: "Resolved 0 alerts in scope.",
            resolvedCount: 0,
          });
        }
      }

      const res = await resolveAllAlerts(targetScope);
      invalidateSyncCache();
      return NextResponse.json({
        success: true,
        message: `Resolved ${res.resolvedCount} alerts in scope.`,
        resolvedCount: res.resolvedCount,
      });
    }

    return NextResponse.json(
      { error: "Bad Request", message: `Unsupported action: ${action}` },
      { status: 400 }
    );
  } catch (err: unknown) {
    const error = err as Error;
    return NextResponse.json(
      { error: "Internal Server Error", message: error.message },
      { status: 500 }
    );
  }
}
