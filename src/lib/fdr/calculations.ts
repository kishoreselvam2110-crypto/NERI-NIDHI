import { assertInrCurrency, sumInrAmounts } from "./money.ts";
import type {
  CommandCenterMetricsDto,
  FdrInstrumentDto,
  ReleaseRequestDto,
  AlertDto,
  RiskFindingDto,
  AuditLogDto,
} from "./types.ts";

const IST_DATE_FORMATTER = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Asia/Kolkata",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

/**
 * Normalizes a Date to canonical calendar day number in Asia/Kolkata (IST, +05:30)
 * so maturity countdowns (D=0, D=30, D=60, D=90) never drift by time-of-day or DST.
 */
export function toIstCalendarDayEpoch(date: Date): number {
  const parts = IST_DATE_FORMATTER.format(date).split("-"); // YYYY-MM-DD
  const year = Number(parts[0]);
  const month = Number(parts[1]) - 1;
  const day = Number(parts[2]);
  return Math.floor(Date.UTC(year, month, day) / (1000 * 60 * 60 * 24));
}

export function calculateDaysDifference(targetDate: Date, baseDate: Date = new Date()): number {
  return toIstCalendarDayEpoch(targetDate) - toIstCalendarDayEpoch(baseDate);
}

/**
 * Pure calculation helper to compile metric summaries from raw lists.
 * Excludes superseded historical and released instruments to prevent double-counting capital,
 * while computing exact monetary sums in INR paise without binary floating-point drift.
 */
export function compileMetricsPayload(
  instruments: FdrInstrumentDto[],
  releaseRequests: ReleaseRequestDto[],
  alerts: AlertDto[],
  riskFindings: RiskFindingDto[],
  auditLogs: AuditLogDto[],
  source: "database" | "synthetic_seed",
  institutionId?: string,
  role: string = "Regulatory Scrutiny Officer"
): CommandCenterMetricsDto {
  // Enforce INR currency boundary when optional currency field is present
  for (const inst of instruments) {
    const maybeCurrency = (inst as FdrInstrumentDto & { currency?: string }).currency;
    if (maybeCurrency !== undefined) {
      assertInrCurrency(maybeCurrency);
    }
  }

  // Exclude superseded historical and discharged/released instruments from active pledged capital
  const activeInstruments = instruments.filter(
    (i) => i.renewalState !== "REPLACED_SUPERSEDED" && i.administrativeState !== "RELEASED"
  );

  const capitalSum = sumInrAmounts(activeInstruments.map((i) => i.amount));
  const totalPledgedCapital = capitalSum.numberValue;

  const upcomingMaturities30D = activeInstruments.filter(
    (i) => i.daysToMaturity > 0 && i.daysToMaturity <= 30
  );
  const upcomingMaturities60D = activeInstruments.filter(
    (i) => i.daysToMaturity > 30 && i.daysToMaturity <= 60
  );
  const upcomingMaturities90D = activeInstruments.filter(
    (i) => i.daysToMaturity > 60 && i.daysToMaturity <= 90
  );

  const maturedPendingFollowup = activeInstruments.filter((i) => i.daysToMaturity <= 0);

  const pendingVerification = activeInstruments.filter((i) => i.verificationState === "PENDING");

  const missingRenewalEvidence = activeInstruments.filter(
    (i) => (i.daysToMaturity <= 30 || i.daysToMaturity <= 0) && i.renewalState === "ORIGINAL"
  );

  const openReleaseRequests = releaseRequests.filter(
    (r) => r.status === "SUBMITTED" || r.status === "UNDER_SCRUTINY" || r.status === "COMMITTEE_REVIEW"
  );

  const unresolvedDiscrepancies = riskFindings.filter((rf) => !rf.isResolved);

  const lienMarkedCount = activeInstruments.filter((i) => i.isLienMarked).length;
  const lienConfirmationRate =
    activeInstruments.length > 0
      ? Math.round((lienMarkedCount / activeInstruments.length) * 100)
      : 0;

  return {
    source,
    timestamp: new Date().toISOString(),
    scope: {
      institutionId,
      institutionName: institutionId
        ? instruments[0]?.institutionName || "Selected Institution"
        : "All Institutions (Central Authority Scope)",
      role,
    },
    overview: {
      totalPledgedCapital,
      activeInstrumentCount: activeInstruments.length,
      pendingVerificationCount: pendingVerification.length,
      maturedPendingFollowupCount: maturedPendingFollowup.length,
      upcomingMaturitiesCount30D: upcomingMaturities30D.length,
      upcomingMaturitiesCount60D: upcomingMaturities60D.length,
      upcomingMaturitiesCount90D: upcomingMaturities90D.length,
      missingRenewalEvidenceCount: missingRenewalEvidence.length,
      openReleaseRequestsCount: openReleaseRequests.length,
      unresolvedDiscrepanciesCount: unresolvedDiscrepancies.length,
      lienConfirmationRate,
    },
    instruments: activeInstruments,
    upcomingMaturities: [...upcomingMaturities30D, ...upcomingMaturities60D],
    pendingVerifications: pendingVerification,
    maturedPendingFollowup,
    missingRenewalEvidence,
    openReleaseRequests,
    unresolvedDiscrepancies,
    recentAuditEvents: auditLogs,
    criticalAlerts: alerts.filter((a) => a.severity === "CRITICAL"),
  };
}
