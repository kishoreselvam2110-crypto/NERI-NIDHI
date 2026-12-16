import { NextResponse } from "next/server";
import prisma, { isDatabaseExpectedOnline } from "@/lib/db";
import {
  authorizeInstitutionAccess,
  INSTITUTIONAL_USER_ROLES,
  REGULATORY_SCRUTINY_WRITE_ROLES,
  resolveAuthContextAsync,
} from "@/lib/fdr/auth";
import { recordSecurityAuditEvent } from "@/lib/auth/securityAudit";
import { getCommandCenterData } from "@/lib/fdr/service";
import { DatabaseUnavailableError } from "@/lib/fdr/errors";
import { syncPersistentAlerts, resolveAlert, resolveAllAlerts } from "@/lib/fdr/alertEngine";
import {
  getCachedSyncResponse,
  setCachedSyncResponse,
  invalidateSyncCache,
} from "@/lib/fdr/syncCache";
import type { FdrSyncResponseDto } from "@/lib/fdr/types";

export const dynamic = "force-dynamic";

/**
 * GET /api/fdr/sync
 * Protected Next.js Route Handler for live controlled polling (default 30s interval).
 * Reuses server-side authentication and institutional authorization scoping.
 */
export async function GET(req: Request) {
  // 1. Authenticate actor (multi-instance DB session & revocation checked)
  const auth = await resolveAuthContextAsync(req);
  if (!auth) {
    return NextResponse.json(
      { error: "Unauthorized", message: "Authentication required to query live FDR operations." },
      { status: 401 }
    );
  }

  // 2. Extract and authorize query scope (never trust user-supplied institutionId alone)
  const { searchParams } = new URL(req.url);
  const requestedInstitutionId = searchParams.get("institutionId") || undefined;
  let effectiveScope: string | string[] | undefined = requestedInstitutionId;

  if (!auth.isRegulatoryOfficer) {
    const ownedIds =
      auth.institutionIds && auth.institutionIds.length > 0
        ? auth.institutionIds
        : auth.institutionId
        ? [auth.institutionId]
        : [];
    if (ownedIds.length === 0) {
      return NextResponse.json(
        { error: "Forbidden", message: "User account lacks institutional affiliation." },
        { status: 403 }
      );
    }
    if (requestedInstitutionId) {
      const check = await authorizeInstitutionAccess(
        auth,
        requestedInstitutionId,
        `/api/fdr/sync?institutionId=${requestedInstitutionId}`
      );
      if (!check.allowed) {
        return NextResponse.json(
          { error: "Forbidden", message: check.reason || "Cross-institution access denied." },
          { status: 403 }
        );
      }
      effectiveScope = requestedInstitutionId;
    } else {
      effectiveScope = ownedIds.length === 1 ? ownedIds[0] : ownedIds;
    }
  } else if (requestedInstitutionId) {
    const access = await authorizeInstitutionAccess(
      auth,
      requestedInstitutionId,
      `/api/fdr/sync?institutionId=${requestedInstitutionId}`
    );
    if (!access.allowed) {
      return NextResponse.json(
        { error: "Forbidden", message: access.reason || "Access denied." },
        { status: 403 }
      );
    }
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

  // Check high-speed micro-cache for rapid repeated queries (e.g. tab switches, concurrent tabs)
  const cacheKey = Array.isArray(effectiveScope)
    ? effectiveScope.slice().sort().join(",")
    : effectiveScope || "__ALL__";
  const cachedPayload = getCachedSyncResponse(cacheKey);
  if (cachedPayload) {
    const refreshedPayload = {
      ...cachedPayload,
      serverTimestamp: new Date().toISOString(),
    };
    return NextResponse.json(refreshedPayload, {
      headers: {
        "Cache-Control": "no-store, no-cache, must-revalidate, proxy-revalidate",
        "X-Sync-Interval": "30",
        "X-Cache": "HIT",
        "X-Server-Time": refreshedPayload.serverTimestamp,
      },
    });
  }

  try {
    // 3. Fetch latest metrics snapshot
    const metrics = await getCommandCenterData(effectiveScope, auth.userRole);

    // 4. Synchronize persistent database-backed alerts with idempotent deduplication
    const alertSync = await syncPersistentAlerts(
      metrics.instruments,
      metrics.unresolvedDiscrepancies,
      effectiveScope
    );

    const activeAlerts = alertSync.activeAlerts;
    const criticalAlertsCount = activeAlerts.filter((a) => a.severity === "CRITICAL").length;

    // Use server's exact timestamp, not client animation timing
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

    // Store in micro-cache with 3-second TTL
    setCachedSyncResponse(cacheKey, responsePayload, 3000);

    return NextResponse.json(responsePayload, {
      headers: {
        "Cache-Control": "no-store, no-cache, must-revalidate, proxy-revalidate",
        "X-Sync-Interval": "30",
        "X-Cache": "MISS",
        "X-Server-Time": serverTimestamp,
      },
    });
  } catch (err: unknown) {
    const error = err as Error;
    const errorCode = typeof err === "object" && err !== null && "code" in err ? String((err as { code: unknown }).code) : undefined;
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
 * Performs live state actions (e.g. resolve alert, dismiss notice).
 */
export async function POST(req: Request) {
  const auth = await resolveAuthContextAsync(req);
  if (!auth) {
    return NextResponse.json(
      { error: "Unauthorized", message: "Authentication required." },
      { status: 401 }
    );
  }

  if (
    !REGULATORY_SCRUTINY_WRITE_ROLES.has(auth.userRole) &&
    !INSTITUTIONAL_USER_ROLES.has(auth.userRole)
  ) {
    await recordSecurityAuditEvent({
      eventType: "PRIVILEGE_ESCALATION_DENIED",
      severity: "WARNING",
      userId: auth.userId,
      actorRole: auth.userRole,
      targetResource: "/api/fdr/sync",
    });
    return NextResponse.json(
      { error: "Forbidden", message: `Role '${auth.userRole}' is not authorized to mutate alerts.` },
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
        select: { id: true, institutionId: true, fdrId: true, title: true, severity: true },
      });

      if (!existingAlert) {
        return NextResponse.json(
          { error: "Not Found", message: "Alert not found." },
          { status: 404 }
        );
      }

      const access = await authorizeInstitutionAccess(
        auth,
        existingAlert.institutionId,
        `alert:notice:${alertId}`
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
        reason: typeof note === "string" && note.trim() ? note.trim() : `Formal escalation notice dispatched for '${existingAlert.title}'.`,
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
        select: { id: true, institutionId: true },
      });

      if (!existingAlert) {
        return NextResponse.json(
          { error: "Not Found", message: "Alert not found." },
          { status: 404 }
        );
      }

      const access = await authorizeInstitutionAccess(
        auth,
        existingAlert.institutionId,
        `alert:${alertId}`
      );
      if (!access.allowed) {
        return NextResponse.json(
          { error: "Forbidden", message: access.reason || "Cross-institution alert mutation denied." },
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
      let targetScope: string | string[] | undefined = institutionId;
      if (!auth.isRegulatoryOfficer) {
        const ownedIds =
          auth.institutionIds && auth.institutionIds.length > 0
            ? auth.institutionIds
            : auth.institutionId
            ? [auth.institutionId]
            : [];
        if (ownedIds.length === 0) {
          return NextResponse.json(
            { error: "Forbidden", message: "User account lacks institutional affiliation." },
            { status: 403 }
          );
        }
        if (institutionId) {
          const access = await authorizeInstitutionAccess(
            auth,
            institutionId,
            `alerts:resolve-all:${institutionId}`
          );
          if (!access.allowed) {
            return NextResponse.json(
              { error: "Forbidden", message: access.reason || "Cross-institution alert mutation denied." },
              { status: 403 }
            );
          }
          targetScope = institutionId;
        } else {
          targetScope = ownedIds.length === 1 ? ownedIds[0] : ownedIds;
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
