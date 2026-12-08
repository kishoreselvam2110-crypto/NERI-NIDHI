import { compileMetricsPayload } from "./calculations.ts";
import {
  getSyntheticAlerts,
  getSyntheticAuditLogs,
  getSyntheticFdrInstruments,
  getSyntheticReleaseRequests,
  getSyntheticRiskFindings,
} from "./seedData.ts";
import type { CommandCenterMetricsDto } from "./types.ts";

/**
 * Synthetic demonstration data is strictly disabled in production and default runtime.
 * It can only be activated explicitly via ENABLE_SYNTHETIC_DEMO_MODE=true.
 */
export function isSyntheticDemoModeEnabled(): boolean {
  return process.env.ENABLE_SYNTHETIC_DEMO_MODE === "true";
}

export const SYNTHETIC_DEMO_PROVENANCE_NOTICE =
  "EXPLICIT DEMONSTRATION MODE ACTIVE (ENABLE_SYNTHETIC_DEMO_MODE=true): Portfolio balances and alerts shown below are non-production synthetic fixtures isolated from live institutional records.";

/**
 * Compiles an explicitly labeled synthetic demonstration snapshot scoped to the caller's
 * authorized institution boundaries. Never called during database outages or when demo mode is off.
 */
export function buildSyntheticDemoCommandCenterData(
  institutionId?: string | string[],
  actorRole?: string
): CommandCenterMetricsDto {
  if (!isSyntheticDemoModeEnabled()) {
    throw new Error(
      "Synthetic demonstration payload requested while ENABLE_SYNTHETIC_DEMO_MODE is disabled."
    );
  }

  const allowedSet = institutionId
    ? new Set(Array.isArray(institutionId) ? institutionId : [institutionId])
    : null;

  const filterByInst = <T extends { institutionId?: string | null }>(items: T[]): T[] => {
    if (!allowedSet) return items;
    return items.filter((item) => item.institutionId && allowedSet.has(item.institutionId));
  };

  const instruments = filterByInst(getSyntheticFdrInstruments(new Date()));
  const allowedFdrIds = new Set(instruments.map((i) => i.id));
  const releaseRequests = filterByInst(getSyntheticReleaseRequests());
  const alerts = filterByInst(getSyntheticAlerts());
  const riskFindings = getSyntheticRiskFindings().filter((rf) => allowedFdrIds.has(rf.fdrId));
  const auditLogs = filterByInst(getSyntheticAuditLogs());

  return compileMetricsPayload(
    instruments,
    releaseRequests,
    alerts,
    riskFindings,
    auditLogs,
    "synthetic_seed",
    Array.isArray(institutionId) ? institutionId[0] : institutionId,
    actorRole
  );
}
