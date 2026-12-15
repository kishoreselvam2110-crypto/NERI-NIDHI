/**
 * SIH26265 FDR Guardian AI — Browser-Safe Deterministic Composite Risk Calculator
 *
 * Pure, dependency-free calculation helpers extracted from riskEngine.ts so Client Components
 * can compute and preview deterministic risk scores without importing database or Prisma modules.
 */

import {
  RISK_ENGINE_REGULATORY_DISCLAIMER,
  type AlertSeverity,
  type CompositeRiskScoreDto,
  type ContributingRiskFactor,
  type RiskEvaluationStatus,
  type RiskFindingCategory,
  type RiskFindingDto,
  type RiskTier,
} from "./types.ts";

export interface RiskWeightConfig {
  categoryWeights: Record<RiskFindingCategory, number>;
  severityMultipliers: Record<AlertSeverity, number>;
  maxScore: number;
}

export const DEFAULT_RISK_WEIGHTS: RiskWeightConfig = {
  categoryWeights: {
    AMOUNT_MISMATCH: 40,
    QR_REFERENCE_MISMATCH: 35,
    EXTERNAL_VERIFICATION_MISMATCH: 50,
    EXTERNAL_VERIFICATION_UNAVAILABLE: 15,
    SEAL_SIGNATURE_ISSUE: 20,
    ELA_ANOMALY: 15,
    LAYOUT_INCONSISTENCY: 12,
    DATE_INCONSISTENCY: 15,
    METADATA_REVIEW_INDICATOR: 12,
    OCR_UNCERTAINTY: 8,
    GENERAL_DISCREPANCY: 15,
    DUAL_STREAM_DISCREPANCY: 35,
    PDF_STRUCTURE_ANOMALY: 20,
    PDF_SIGNATURE_ANOMALY: 30,
  },
  severityMultipliers: {
    CRITICAL: 1.0,
    WARNING: 0.6,
    INFO: 0.25,
  },
  maxScore: 100,
};

/**
 * Derives a canonical deduplication observation target so correlated multi-pipeline detections
 * (e.g., QR Amount Mismatch + OCR Amount Mismatch + Dual-Stream Amount Discrepancy)
 * never inflate the composite risk score even after PostgreSQL JSON serialization/re-hydration.
 */
export function deriveObservationTarget(finding: RiskFindingDto): string {
  const direct = (finding as unknown as { observationTarget?: string }).observationTarget;
  if (direct) return direct;

  const ev = finding.evidence as Record<string, unknown> | null | undefined;
  if (ev && typeof ev.observationTarget === "string" && ev.observationTarget.length > 0) {
    return ev.observationTarget;
  }

  const rule = (finding.ruleKey || finding.riskCode || "").toUpperCase();
  const fieldName = typeof ev?.fieldName === "string" ? ev.fieldName.toUpperCase() : "";

  if (
    rule.includes("AMOUNT_MISMATCH") ||
    (finding.category === "AMOUNT_MISMATCH" && !rule.includes("CURRENCY")) ||
    fieldName === "AMOUNT"
  ) {
    return "TARGET_AMOUNT";
  }
  if (
    rule.includes("FDR_NUMBER") ||
    rule.includes("QR_REFERENCE") ||
    fieldName === "FDRNUMBER"
  ) {
    return "TARGET_FDR_NUMBER";
  }
  if (rule.includes("BANK_CONFLICT") || rule.includes("QR_BANK") || fieldName === "BANKNAME") {
    return "TARGET_BANK_NAME";
  }
  if (rule.includes("DATE") || fieldName.includes("DATE")) {
    return "TARGET_DATE";
  }
  if (rule.includes("BANK_CONFIRMATION")) {
    return "TARGET_STATUTORY_VERIFICATION";
  }

  return `${finding.category || "GENERAL_DISCREPANCY"}_${finding.ruleKey || finding.riskCode}`;
}

/**
 * Calculates deterministic composite risk score and evaluation tier.
 * Deduplicates multiple pipeline findings that stem from the same underlying observation target.
 */
export function calculateCompositeFdrRisk(
  fdrId: string,
  findings: RiskFindingDto[],
  config: RiskWeightConfig = DEFAULT_RISK_WEIGHTS,
  hasDocuments = true
): CompositeRiskScoreDto {
  const openFindings = findings.filter(
    (f) => !f.isResolved && f.resolutionState !== "RESOLVED" && f.resolutionState !== "DISMISSED"
  );

  // Group open findings by observationTarget or fallback to category+ruleKey
  // to avoid double-counting multi-pipeline observations
  const groupedObservations = new Map<string, RiskFindingDto>();

  for (const finding of openFindings) {
    const targetKey = deriveObservationTarget(finding);

    const existing = groupedObservations.get(targetKey);
    if (!existing) {
      groupedObservations.set(targetKey, finding);
    } else {
      // Keep finding with higher severity (CRITICAL > WARNING > INFO)
      const severityRank = { CRITICAL: 3, WARNING: 2, INFO: 1 };
      const currentRank = severityRank[finding.severity] || 1;
      const existingRank = severityRank[existing.severity] || 1;
      if (currentRank > existingRank) {
        groupedObservations.set(targetKey, finding);
      }
    }
  }

  // Calculate composite points
  const contributingFactors: ContributingRiskFactor[] = [];
  let rawScore = 0;

  for (const finding of groupedObservations.values()) {
    const category: RiskFindingCategory = finding.category || "GENERAL_DISCREPANCY";
    const baseWeight = config.categoryWeights[category] ?? 15;
    const multiplier = config.severityMultipliers[finding.severity] ?? 0.5;
    const points = Math.round(baseWeight * multiplier);

    rawScore += points;
    contributingFactors.push({
      category,
      ruleKey: finding.ruleKey || finding.riskCode,
      points,
      description: finding.description,
      severity: finding.severity,
    });
  }

  const score = Math.min(config.maxScore, Math.max(0, rawScore));

  // Determine Risk Tier
  let riskTier: RiskTier = "LOW";
  if (score >= 70) riskTier = "CRITICAL";
  else if (score >= 45) riskTier = "HIGH";
  else if (score >= 20) riskTier = "MEDIUM";
  else riskTier = "LOW";

  // Determine Evaluation Status
  let evaluationStatus: RiskEvaluationStatus;
  let statusLabel: string;

  const hasFailedVerification = openFindings.some(
    (f) => f.category === "EXTERNAL_VERIFICATION_MISMATCH"
  );
  const hasFieldMismatch = openFindings.some(
    (f) => f.category === "AMOUNT_MISMATCH" || f.category === "QR_REFERENCE_MISMATCH"
  );
  const hasPendingVerification = openFindings.some(
    (f) => f.category === "EXTERNAL_VERIFICATION_UNAVAILABLE"
  );
  const hasScreeningIndicators = openFindings.some((f) =>
    [
      "ELA_ANOMALY",
      "LAYOUT_INCONSISTENCY",
      "SEAL_SIGNATURE_ISSUE",
      "METADATA_REVIEW_INDICATOR",
      "OCR_UNCERTAINTY",
    ].includes(f.category || "")
  );

  if (!hasDocuments) {
    evaluationStatus = "ANALYSIS_INCOMPLETE";
    statusLabel = "Analysis Incomplete — No uploaded documents";
  } else if (hasFailedVerification) {
    evaluationStatus = "VERIFICATION_FAILED";
    statusLabel = "Statutory Bank Verification Failed";
  } else if (hasFieldMismatch) {
    evaluationStatus = "FIELD_MISMATCH";
    statusLabel = "Document Field Mismatch Detected";
  } else if (hasScreeningIndicators) {
    evaluationStatus = "SCREENING_INDICATOR";
    statusLabel = "Forensic Screening Indicator Detected";
  } else if (hasPendingVerification) {
    evaluationStatus = "VERIFICATION_INCONCLUSIVE";
    statusLabel = "Bank Verification Response Pending / Inconclusive";
  } else if (openFindings.length === 0) {
    evaluationStatus = "NO_INDICATORS_FOUND";
    statusLabel = "No Screening Indicators Found";
  } else {
    evaluationStatus = "SCREENING_INDICATOR";
    statusLabel = "General Regulatory Discrepancies Open";
  }

  // Sort contributing factors descending by points
  contributingFactors.sort((a, b) => b.points - a.points);

  return {
    fdrId,
    score,
    riskTier,
    evaluationStatus,
    statusLabel,
    contributingFactors,
    openFindingsCount: openFindings.length,
    totalFindingsCount: findings.length,
    disclaimer: RISK_ENGINE_REGULATORY_DISCLAIMER,
    calculatedAt: new Date().toISOString(),
  };
}
