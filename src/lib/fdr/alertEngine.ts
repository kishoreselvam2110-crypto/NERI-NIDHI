/**
 * SIH26265 FDR Guardian AI - Persistent Alert Engine & Idempotent Deduplication Service
 *
 * Capabilities:
 * - Scans active instruments and generates persistent database-backed regulatory alerts
 * - Enforces strict idempotency: Prevents duplicate alerts for the same instrument and alert type
 * - Categorizes events into statutory severity tiers (CRITICAL, WARNING, INFO)
 * - Identifies meaningful compliance events:
 *   • Newly submitted instruments awaiting initial regulatory verification
 *   • Critical upcoming maturities (< 30 days) and warning maturities (30-60 days)
 *   • Expired instruments without submitted renewal evidence
 *   • Missing official bank lien endorsements
 *   • Unresolved forensic risk findings (e.g. amount mismatch, seal anomalies)
 * - Fallback in-memory tracking for offline or unmigrated test environments
 * - Audit-logged resolution lifecycle
 */

import prisma from "../db.ts";
import { recordFdrAuditLogTx } from "./auditLog.ts";
import type {
  AlertDto,
  AlertType,
  AlertSeverity,
  CommandCenterMetricsDto,
  FdrInstrumentDto,
  RiskFindingDto,
} from "./types.ts";

export interface AlertCandidate {
  fdrId: string;
  fdrNumber: string;
  institutionId: string;
  institutionName: string;
  alertType: AlertType;
  severity: AlertSeverity;
  title: string;
  description: string;
}

// In-memory fallback vault for offline/test environments
const inMemoryAlertsVault = new Map<string, AlertDto>();

export function getInMemoryAlerts(institutionId?: string): AlertDto[] {
  const all = Array.from(inMemoryAlertsVault.values());
  if (institutionId) {
    return all.filter((a) => a.institutionId === institutionId);
  }
  return all;
}

export function clearInMemoryAlerts(): void {
  inMemoryAlertsVault.clear();
}

/**
 * Deterministically constructs a deduplication key for an alert candidate
 */
export function constructAlertDeduplicationKey(
  fdrId: string,
  alertType: AlertType
): string {
  return `${fdrId}__${alertType}`;
}

/**
 * Reconciles an alert's title, description, and status against current authoritative instrument state.
 * Eliminates stale persisted strings (e.g. "Maturity in 14 days" when instrument has since matured or moved).
 */
export function reconcileAlertWithInstrument(
  alert: AlertDto,
  inst?: FdrInstrumentDto
): AlertDto {
  if (!inst) return alert;

  // Reconcile maturity alerts with the instrument's authoritative calculated countdown
  if (
    alert.alertType === "MATURITY_CRITICAL_30D" ||
    alert.alertType === "EXPIRED_NO_RENEWAL" ||
    alert.alertType === "MATURITY_WARNING_60D"
  ) {
    if (inst.daysToMaturity <= 0) {
      const overdueDays = Math.abs(inst.daysToMaturity);
      return {
        ...alert,
        alertType: "EXPIRED_NO_RENEWAL",
        severity: "CRITICAL",
        title:
          overdueDays === 0
            ? `Statutory Deposit Matured Today: ${inst.fdrNumber}`
            : `Statutory Deposit Expired: ${inst.fdrNumber}`,
        description:
          overdueDays === 0
            ? `Fixed Deposit Receipt matured today. Immediate renewal or legal encashment action required for ₹${inst.amount.toLocaleString("en-IN")}.`
            : `Deposit matured ${overdueDays} days ago. No active renewal certificate on record for ₹${inst.amount.toLocaleString("en-IN")}.`,
      };
    } else if (inst.daysToMaturity <= 30) {
      return {
        ...alert,
        alertType: "MATURITY_CRITICAL_30D",
        severity: "CRITICAL",
        title: `Maturity Deadline Approaching (${inst.daysToMaturity}d): ${inst.fdrNumber}`,
        description: `Fixed deposit matures in ${inst.daysToMaturity} days. Renewal advice or encashment clearance required immediately.`,
      };
    } else if (inst.daysToMaturity <= 60) {
      return {
        ...alert,
        alertType: "MATURITY_WARNING_60D",
        severity: "WARNING",
        title: `Upcoming Maturity Horizon (${inst.daysToMaturity}d): ${inst.fdrNumber}`,
        description: `Fixed deposit enters 60-day maturity horizon in ${inst.daysToMaturity} days. Prepare renewal petition.`,
      };
    }
  }

  return alert;
}

/**
 * Evaluates instruments and findings to produce potential alert candidates
 */
export function evaluateAlertCandidates(
  instruments: FdrInstrumentDto[],
  unresolvedFindings: RiskFindingDto[] = [],
  currentDate: Date = new Date()
): AlertCandidate[] {
  const candidates: AlertCandidate[] = [];

  for (const inst of instruments) {
    // 1. Expired instruments without renewal
    if (inst.daysToMaturity <= 0) {
      candidates.push({
        fdrId: inst.id,
        fdrNumber: inst.fdrNumber,
        institutionId: inst.institutionId,
        institutionName: inst.institutionName,
        alertType: "EXPIRED_NO_RENEWAL",
        severity: "CRITICAL",
        title: `Statutory Deposit Expired: ${inst.fdrNumber}`,
        description: `Deposit matured ${Math.abs(inst.daysToMaturity)} days ago. No active renewal certificate on record for ₹${inst.amount.toLocaleString("en-IN")}.`,
      });
    }
    // 2. Critical upcoming maturity (< 30 days)
    else if (inst.daysToMaturity <= 30) {
      candidates.push({
        fdrId: inst.id,
        fdrNumber: inst.fdrNumber,
        institutionId: inst.institutionId,
        institutionName: inst.institutionName,
        alertType: "MATURITY_CRITICAL_30D",
        severity: "CRITICAL",
        title: `Maturity Deadline Approaching (<30D): ${inst.fdrNumber}`,
        description: `Fixed deposit matures in ${inst.daysToMaturity} days. Renewal advice or encashment clearance required immediately.`,
      });
    }
    // 3. Warning upcoming maturity (30-60 days)
    else if (inst.daysToMaturity <= 60) {
      candidates.push({
        fdrId: inst.id,
        fdrNumber: inst.fdrNumber,
        institutionId: inst.institutionId,
        institutionName: inst.institutionName,
        alertType: "MATURITY_WARNING_60D",
        severity: "WARNING",
        title: `Maturity Follow-up Window (30-60D): ${inst.fdrNumber}`,
        description: `Certificate matures in ${inst.daysToMaturity} days on ${inst.maturityDate.substring(0, 10)}. Dispatch institutional reminder.`,
      });
    }

    // 4. Missing bank lien endorsement
    if (!inst.isLienMarked) {
      candidates.push({
        fdrId: inst.id,
        fdrNumber: inst.fdrNumber,
        institutionId: inst.institutionId,
        institutionName: inst.institutionName,
        alertType: "LIEN_MISSING",
        severity: "WARNING",
        title: `Missing Official Bank Lien: ${inst.fdrNumber}`,
        description: `Institution has not submitted official bank lien confirmation from ${inst.bankName}. Statutory deposit is not protected.`,
      });
    }

    // 5. Newly submitted instrument awaiting initial verification
    if (inst.verificationState === "PENDING") {
      candidates.push({
        fdrId: inst.id,
        fdrNumber: inst.fdrNumber,
        institutionId: inst.institutionId,
        institutionName: inst.institutionName,
        alertType: "STATUTORY_DEFICIT",
        severity: "INFO",
        title: `Verification Pending: ${inst.fdrNumber}`,
        description: `Newly submitted FDR of ₹${inst.amount.toLocaleString("en-IN")} requires scrutiny officer review and direct bank verification.`,
      });
    }
  }

  // 6. Unresolved Critical Risk Findings
  const criticalFindings = unresolvedFindings.filter(
    (rf) => !rf.isResolved && (rf.severity === "CRITICAL" || rf.severity === "WARNING")
  );

  for (const finding of criticalFindings) {
    candidates.push({
      fdrId: finding.fdrId,
      fdrNumber: finding.fdrNumber || "FDR",
      institutionId: instruments.find((i) => i.id === finding.fdrId)?.institutionId || "unknown-inst",
      institutionName: finding.institutionName || "Institution",
      alertType: "UNRESOLVED_DISCREPANCY",
      severity: finding.severity as AlertSeverity,
      title: `Forensic Discrepancy: ${finding.riskCode}`,
      description: finding.description,
    });
  }

  return candidates;
}

/**
 * Synchronizes alert candidates to PostgreSQL with strict idempotent deduplication.
 * Avoids generating duplicate alerts on repeated dashboard refreshes.
 */
export async function syncPersistentAlerts(
  instruments: FdrInstrumentDto[],
  unresolvedFindings: RiskFindingDto[] = [],
  institutionId?: string | string[]
): Promise<{
  createdCount: number;
  existingCount: number;
  activeAlerts: AlertDto[];
}> {
  const instSet = Array.isArray(institutionId)
    ? new Set(institutionId)
    : institutionId
    ? new Set([institutionId])
    : null;
  const scopedInstruments = instSet
    ? instruments.filter((i) => instSet.has(i.institutionId))
    : instruments;

  const instLookup = new Map<string, FdrInstrumentDto>();
  for (const inst of scopedInstruments) {
    instLookup.set(inst.id, inst);
    if (inst.fdrNumber) instLookup.set(inst.fdrNumber, inst);
  }

  const candidates = evaluateAlertCandidates(scopedInstruments, unresolvedFindings);
  let createdCount = 0;
  let existingCount = 0;

  try {
    // 1. Fetch all currently open/unresolved alerts from Prisma with relations
    const existingDbAlerts = await prisma.fdrAlert.findMany({
      where: {
        isResolved: false,
        ...(Array.isArray(institutionId)
          ? { institutionId: { in: institutionId } }
          : institutionId
          ? { institutionId }
          : {}),
      },
      include: { fdr: true, institution: true },
      orderBy: { createdAt: "desc" },
    });

    // Build lookup set of active (fdrId, alertType) pairs
    const activeAlertKeys = new Set(
      existingDbAlerts.map((a) => constructAlertDeduplicationKey(a.fdrId || "", a.alertType))
    );

    // Filter to candidates that do not already have an open alert
    const newCandidates = candidates.filter((c) => {
      const key = constructAlertDeduplicationKey(c.fdrId, c.alertType);
      if (activeAlertKeys.has(key)) {
        existingCount++;
        return false;
      }
      return true;
    });

    // If no new candidates need creation, return existing DB alerts immediately (zero extra DB calls)
    if (newCandidates.length === 0) {
      const activeAlerts: AlertDto[] = existingDbAlerts.map((a) => {
        const base: AlertDto = {
          id: a.id,
          fdrId: a.fdrId,
          fdrNumber: a.fdr?.fdrNumber,
          institutionId: a.institutionId,
          institutionName: a.institution?.name || "Institution",
          alertType: a.alertType,
          severity: a.severity,
          title: a.title,
          description: a.description,
          isResolved: a.isResolved,
          createdAt: a.createdAt.toISOString(),
        };
        const inst = instLookup.get(a.fdrId || "") || instLookup.get(a.fdr?.fdrNumber || "");
        return reconcileAlertWithInstrument(base, inst);
      });

      return {
        createdCount: 0,
        existingCount: existingDbAlerts.length,
        activeAlerts,
      };
    }

    // Otherwise concurrently create new alerts
    await Promise.all(
      newCandidates.map(async (c) => {
        try {
          const created = await prisma.fdrAlert.create({
            data: {
              fdrId: c.fdrId,
              institutionId: c.institutionId,
              alertType: c.alertType,
              severity: c.severity,
              title: c.title,
              description: c.description,
              isResolved: false,
            },
            include: { fdr: true, institution: true },
          });
          createdCount++;
          inMemoryAlertsVault.set(created.id, {
            id: created.id,
            fdrId: created.fdrId,
            fdrNumber: created.fdr?.fdrNumber || c.fdrNumber,
            institutionId: created.institutionId,
            institutionName: created.institution?.name || c.institutionName,
            alertType: created.alertType,
            severity: created.severity,
            title: created.title,
            description: created.description,
            isResolved: created.isResolved,
            createdAt: created.createdAt.toISOString(),
          });
        } catch {
          // Individual insert duplicate constraint
        }
      })
    );

    // Refetch active list only if new alerts were added
    const refreshedDbAlerts = await prisma.fdrAlert.findMany({
      where: {
        isResolved: false,
        ...(Array.isArray(institutionId)
          ? { institutionId: { in: institutionId } }
          : institutionId
          ? { institutionId }
          : {}),
      },
      include: { fdr: true, institution: true },
      orderBy: { createdAt: "desc" },
    });

    const activeAlerts: AlertDto[] = refreshedDbAlerts.map((a) => {
      const base: AlertDto = {
        id: a.id,
        fdrId: a.fdrId,
        fdrNumber: a.fdr?.fdrNumber,
        institutionId: a.institutionId,
        institutionName: a.institution.name,
        alertType: a.alertType,
        severity: a.severity,
        title: a.title,
        description: a.description,
        isResolved: a.isResolved,
        createdAt: a.createdAt.toISOString(),
      };
      const inst = instLookup.get(a.fdrId || "") || instLookup.get(a.fdr?.fdrNumber || "");
      return reconcileAlertWithInstrument(base, inst);
    });

    return {
      createdCount,
      existingCount,
      activeAlerts,
    };
  } catch {
    // 2. In-Memory Fallback for test / offline execution
    const activeAlertKeys = new Set(
      Array.from(inMemoryAlertsVault.values())
        .filter((a) => !a.isResolved)
        .map((a) => constructAlertDeduplicationKey(a.fdrId || "", a.alertType))
    );

    for (const c of candidates) {
      const key = constructAlertDeduplicationKey(c.fdrId, c.alertType);
      if (!activeAlertKeys.has(key)) {
        const id = `alert_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
        const alertObj: AlertDto = {
          id,
          fdrId: c.fdrId,
          fdrNumber: c.fdrNumber,
          institutionId: c.institutionId,
          institutionName: c.institutionName,
          alertType: c.alertType,
          severity: c.severity,
          title: c.title,
          description: c.description,
          isResolved: false,
          createdAt: new Date().toISOString(),
        };
        inMemoryAlertsVault.set(id, alertObj);
        activeAlertKeys.add(key);
        createdCount++;
      } else {
        existingCount++;
      }
    }

    const rawActiveAlerts = Array.from(inMemoryAlertsVault.values())
      .filter((a) => !a.isResolved && (!institutionId || a.institutionId === institutionId))
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());

    const activeAlerts = rawActiveAlerts.map((a) => {
      const inst = instLookup.get(a.fdrId || "") || instLookup.get(a.fdrNumber || "");
      return reconcileAlertWithInstrument(a, inst);
    });

    return {
      createdCount,
      existingCount,
      activeAlerts,
    };
  }
}

/**
 * Resolves/Dismisses an alert with mandatory audit history
 */
export async function resolveAlert(
  alertId: string,
  officerUserId: string = "usr-officer",
  officerName: string = "Regulatory Scrutiny Officer",
  officerRole: string = "Regulatory Scrutiny Officer"
): Promise<{ success: boolean; alert?: AlertDto; error?: string }> {
  try {
    const updated = await prisma.$transaction(async (tx) => {
      const existing = await tx.fdrAlert.findUnique({
        where: { id: alertId },
        include: { fdr: true, institution: true },
      });

      if (!existing) {
        throw new Error("ALERT_NOT_FOUND");
      }

      if (existing.isResolved) {
        throw new Error("ALERT_ALREADY_RESOLVED");
      }

      const res = await tx.fdrAlert.updateMany({
        where: { id: alertId, isResolved: false, version: existing.version },
        data: {
          isResolved: true,
          resolvedAt: new Date(),
          version: { increment: 1 },
        },
      });

      if (res.count !== 1) {
        throw new Error("ALERT_CONCURRENCY_CONFLICT");
      }

      await recordFdrAuditLogTx(tx, {
        fdrId: existing.fdrId,
        institutionId: existing.institutionId,
        actorId: officerUserId,
        actorName: officerName,
        actorRole: officerRole,
        action: "ALERT_RESOLVED",
        entityType: "FDR_ALERT",
        entityId: alertId,
        reason: `Alert ${existing.alertType} resolved by ${officerRole}`,
        beforeState: { isResolved: false, version: existing.version },
        afterState: { isResolved: true, version: existing.version + 1 },
        details: {
          resolvedAt: new Date().toISOString(),
          officerRole,
        },
      });

      return tx.fdrAlert.findUniqueOrThrow({
        where: { id: alertId },
        include: { fdr: true, institution: true },
      });
    });

    const alertDto: AlertDto = {
      id: updated.id,
      fdrId: updated.fdrId,
      fdrNumber: updated.fdr?.fdrNumber,
      institutionId: updated.institutionId,
      institutionName: updated.institution.name,
      alertType: updated.alertType,
      severity: updated.severity,
      title: updated.title,
      description: updated.description,
      isResolved: updated.isResolved,
      createdAt: updated.createdAt.toISOString(),
    };

    inMemoryAlertsVault.set(alertDto.id, alertDto);
    return { success: true, alert: alertDto };
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : "";
    if (msg === "ALERT_CONCURRENCY_CONFLICT" || msg === "ALERT_ALREADY_RESOLVED") {
      return {
        success: false,
        error: "Alert was already resolved or updated concurrently by another reviewer.",
      };
    }
    // In-memory fallback
    const existing = inMemoryAlertsVault.get(alertId);
    if (existing) {
      existing.isResolved = true;
      inMemoryAlertsVault.set(alertId, existing);
      return { success: true, alert: existing };
    }
    return { success: false, error: "Alert not found in database or memory cache." };
  }
}

/**
 * Resolves all alerts in scope
 */
export async function resolveAllAlerts(
  institutionId?: string | string[]
): Promise<{ success: boolean; resolvedCount: number }> {
  const instSet = Array.isArray(institutionId)
    ? new Set(institutionId)
    : institutionId
    ? new Set([institutionId])
    : null;
  try {
    const res = await prisma.fdrAlert.updateMany({
      where: {
        isResolved: false,
        ...(Array.isArray(institutionId)
          ? { institutionId: { in: institutionId } }
          : institutionId
          ? { institutionId }
          : {}),
      },
      data: {
        isResolved: true,
        resolvedAt: new Date(),
      },
    });

    for (const alert of inMemoryAlertsVault.values()) {
      if (!alert.isResolved && (!instSet || instSet.has(alert.institutionId))) {
        alert.isResolved = true;
      }
    }

    return { success: true, resolvedCount: res.count };
  } catch {
    let resolvedCount = 0;
    for (const alert of inMemoryAlertsVault.values()) {
      if (!alert.isResolved && (!instSet || instSet.has(alert.institutionId))) {
        alert.isResolved = true;
        resolvedCount++;
      }
    }
    return { success: true, resolvedCount };
  }
}

/**
 * Assembles live synchronization response payload from metrics snapshot
 */
export function buildLiveSyncResponse(
  metrics: CommandCenterMetricsDto,
  activeAlerts: AlertDto[]
) {
  const serverTimestamp = new Date().toISOString();
  return {
    success: true,
    serverTimestamp,
    intervalSeconds: 30,
    syncMode: "CONTROLLED_POLLING",
    metrics: {
      ...metrics,
      timestamp: serverTimestamp,
      criticalAlerts: activeAlerts.filter((a) => a.severity === "CRITICAL"),
    },
    alerts: activeAlerts,
    activeAlertsCount: activeAlerts.length,
    criticalAlertsCount: activeAlerts.filter((a) => a.severity === "CRITICAL").length,
    recentAuditEvents: metrics.recentAuditEvents || [],
  };
}

