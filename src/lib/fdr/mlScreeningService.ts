/**
 * FDR GUARDIAN AI — PHASE 06 CONTROLLED ML SCREENING SERVICE
 *
 * Enforces strict governance gates before invoking any experimental ML screening model:
 * 1. Artifact must exist on disk (no silent fallbacks to fabricated scores)
 * 2. Model loads cleanly inside a bounded Python worker subprocess
 * 3. Input feature schema & finite numeric bounds validated before scoring
 * 4. Reproducible self-test verification passes (`mode: "verify"`)
 * 5. License & regulatory restrictions enforced (CC-BY-NC-4.0 models blocked from
 *    production pipeline unless explicitly opted into non-commercial research mode)
 *
 * CRITICAL ISOLATION INVARIANT:
 * - Output is strictly an EXPERIMENTAL ADVISORY SCREENING SIGNAL.
 * - NEVER feeds calculateCompositeFdrRisk() or evaluateVerifiedRegisterEligibility().
 * - CANNOT prove authenticity, declare legal forgery, reject/approve FDRs, or override bank checks.
 */

import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

export type MlModelLifecycleStatus =
  | "INTEGRATED_ADVISORY_ONLY"
  | "TRAINED_EVALUATED_RESEARCH_ONLY"
  | "NOT_TRAINED"
  | "NOT_CONFIGURED";

export type MlScreeningResponseStatus =
  | "OK"
  | "NOT_CONFIGURED"
  | "UNAVAILABLE"
  | "TIMEOUT"
  | "BLOCKED_BY_LICENSE"
  | "INVALID_INPUT_SCHEMA";

export interface MlModelGovernanceEntry {
  modelKey: string;
  version: string;
  architecture: string;
  trainingDataset: string;
  license: string;
  lifecycleStatus: MlModelLifecycleStatus;
  connectedToLivePipeline: boolean;
  artifactRelativePath: string | null;
  limitations: string[];
}

export const ML_MODEL_GOVERNANCE_CATALOG: readonly MlModelGovernanceEntry[] = [
  {
    modelKey: "fdr_review_prioritizer",
    version: "1.0.0-experimental",
    architecture: "RandomForestClassifier (n_estimators=100, max_depth=6)",
    trainingDataset: "ml-prototype/synthetic_fdr_features.csv (1,200 synthetic tabular rows)",
    license: "PROJECT_INTERNAL_SYNTHETIC",
    lifecycleStatus: "INTEGRATED_ADVISORY_ONLY",
    connectedToLivePipeline: true,
    artifactRelativePath: "ml-prototype/fdr_review_prioritizer.joblib",
    limitations: [
      "Trained exclusively on synthetic 9-feature vectors with heuristic label rules.",
      "Advisory review-queue prioritization only; synthetic precision/recall cannot be presented as real FDR fraud accuracy.",
    ],
  },
  {
    modelKey: "kriyam_img_tamper_screener",
    version: "1.0.0-research",
    architecture: "Calibrated Forensic Feature Classifier (24 ELA/SRM/FFT features)",
    trainingDataset: "Kriyam TamperFlow (300 source docs, 900 C0/C2/C4 images)",
    license: "CC-BY-NC-4.0",
    lifecycleStatus: "TRAINED_EVALUATED_RESEARCH_ONLY",
    connectedToLivePipeline: false,
    artifactRelativePath: "ml-prototype/outputs/image_tamper_v1/model.joblib",
    limitations: [
      "CC BY-NC 4.0 license prohibits commercial production use without separate licensing.",
      "Dataset contains Indian IDs/invoices/medical bills, NOT real bank FDR certificates; extreme class imbalance (25 authentic vs 275 tampered docs).",
    ],
  },
  {
    modelKey: "kriyam_text_tamper_screener",
    version: "1.0.0-research",
    architecture: "Calibrated Region Text-Replacement Classifier (18 interior-vs-ring features)",
    trainingDataset: "Kriyam TamperFlow verified text_replace vs authentic text crops",
    license: "CC-BY-NC-4.0",
    lifecycleStatus: "TRAINED_EVALUATED_RESEARCH_ONLY",
    connectedToLivePipeline: false,
    artifactRelativePath: "ml-prototype/outputs/text_tamper_v1/model.joblib",
    limitations: [
      "CC BY-NC 4.0 non-commercial academic use only.",
      "DocTamper dataset unavailable locally; authentic negative crops sampled via gradient heuristics across 25 authentic Kriyam documents.",
    ],
  },
  {
    modelKey: "kriyam_resnet18_image_screening",
    version: "untrained-stub",
    architecture: "ResNet-18 PyTorch trainer stub (ml-prototype/image-model/train_image_model.py)",
    trainingDataset: "None executed (JSON schema mismatch + uncached ImageNet weights)",
    license: "CC-BY-NC-4.0",
    lifecycleStatus: "NOT_TRAINED",
    connectedToLivePipeline: false,
    artifactRelativePath: null,
    limitations: [
      "No model.pt weight artifact exists on disk; trainer expects incompatible annotation keys.",
    ],
  },
  {
    modelKey: "doctamper_text_screener",
    version: "not-configured",
    architecture: "N/A",
    trainingDataset: "DocTamper (not present on disk)",
    license: "UNKNOWN_EXTERNAL",
    lifecycleStatus: "NOT_CONFIGURED",
    connectedToLivePipeline: false,
    artifactRelativePath: null,
    limitations: [
      "DocTamper dataset is not available in this workspace environment.",
    ],
  },
];

export interface AdvisoryPrioritizerFeatures {
  ocr_confidence: number;
  qr_mismatch: number;
  amount_mismatch: number;
  metadata_suspicious_editor: number;
  metadata_date_inconsistency: number;
  ela_anomaly_score: number;
  layout_anomaly_count: number;
  missing_mandatory_fields: number;
  seal_signature_count: number;
}

export interface MlScreeningResult {
  status: MlScreeningResponseStatus;
  modelKey: string;
  modelVersion?: string;
  license?: string;
  artifactSha256?: string;
  schemaValidated?: boolean;
  inferencePassed?: boolean;
  durationMs: number;
  advisorySignal: {
    predictedClass: number;
    probability: number;
    thresholdApplied: number;
    label: string;
    isAdvisoryOnly: true;
    canProveAuthenticity: false;
    canDeclareLegalForgery: false;
    canApproveOrRejectFdr: false;
    canOverrideBankVerification: false;
  } | null;
  error?: string;
  disclaimer: string;
}

export const ML_SCREENING_DISCLAIMER =
  "EXPERIMENTAL ADVISORY SCREENING SIGNAL ONLY: ML outputs assist scrutiny triage and NEVER prove authenticity, declare forgery, authorize approvals/releases, reject FDRs, or override independent bank verification.";

export function validateAdvisoryFeatures(
  raw: Record<string, unknown>
): { valid: true; features: AdvisoryPrioritizerFeatures } | { valid: false; error: string } {
  const bounds: Record<keyof AdvisoryPrioritizerFeatures, [number, number]> = {
    ocr_confidence: [0, 1],
    qr_mismatch: [0, 1],
    amount_mismatch: [0, 1],
    metadata_suspicious_editor: [0, 1],
    metadata_date_inconsistency: [0, 1],
    ela_anomaly_score: [0, 1],
    layout_anomaly_count: [0, 100],
    missing_mandatory_fields: [0, 20],
    seal_signature_count: [0, 20],
  };

  const clean = {} as AdvisoryPrioritizerFeatures;
  for (const [key, [lo, hi]] of Object.entries(bounds) as Array<
    [keyof AdvisoryPrioritizerFeatures, [number, number]]
  >) {
    if (!(key in raw)) {
      return { valid: false, error: `Missing required ML feature '${key}'.` };
    }
    const val = raw[key];
    if (typeof val !== "number" || !Number.isFinite(val)) {
      return { valid: false, error: `ML feature '${key}' must be a finite number.` };
    }
    if (val < lo || val > hi) {
      return {
        valid: false,
        error: `ML feature '${key}'=${val} is outside allowed bounds [${lo}, ${hi}].`,
      };
    }
    clean[key] = val;
  }
  return { valid: true, features: clean };
}

export async function invokeControlledMlWorker(params: {
  modelKey?: string;
  mode?: "predict" | "verify";
  features?: Record<string, unknown>;
  allowNonCommercialResearch?: boolean;
  expectedSha256?: string;
  timeoutMs?: number;
  pythonBin?: string;
  workerPath?: string;
}): Promise<MlScreeningResult> {
  const startedAt = Date.now();
  const modelKey = params.modelKey || "fdr_review_prioritizer";
  const timeoutMs = params.timeoutMs ?? 15_000;

  if (process.env.ML_SCREENING_ENABLED === "false") {
    return {
      status: "NOT_CONFIGURED",
      modelKey,
      durationMs: Date.now() - startedAt,
      advisorySignal: null,
      error: "ML screening disabled via ML_SCREENING_ENABLED=false.",
      disclaimer: ML_SCREENING_DISCLAIMER,
    };
  }

  const workerPath =
    params.workerPath ||
    path.resolve(process.cwd(), "ml-prototype", "inference_worker.py");
  if (!fs.existsSync(workerPath)) {
    return {
      status: "NOT_CONFIGURED",
      modelKey,
      durationMs: Date.now() - startedAt,
      advisorySignal: null,
      error: `Controlled ML worker script missing at ${workerPath}.`,
      disclaimer: ML_SCREENING_DISCLAIMER,
    };
  }

  const mode = params.mode || "predict";
  if (mode === "predict" && modelKey === "fdr_review_prioritizer") {
    const check = validateAdvisoryFeatures(params.features || {});
    if (!check.valid) {
      return {
        status: "INVALID_INPUT_SCHEMA",
        modelKey,
        durationMs: Date.now() - startedAt,
        advisorySignal: null,
        error: check.error,
        disclaimer: ML_SCREENING_DISCLAIMER,
      };
    }
  }

  const payload = JSON.stringify({
    modelKey,
    mode,
    features: params.features,
    allowNonCommercialResearch: Boolean(params.allowNonCommercialResearch),
    expectedSha256: params.expectedSha256,
  });

  const pythonBin = params.pythonBin || process.env.ML_PYTHON_BIN || "python";

  return new Promise<MlScreeningResult>((resolve) => {
    let stdout = "";
    let stderr = "";
    let settled = false;
    const MAX_OUTPUT_BYTES = 256 * 1024;

    let child;
    try {
      child = spawn(pythonBin, [workerPath], {
        stdio: ["pipe", "pipe", "pipe"],
        windowsHide: true,
      });
    } catch (spawnErr: unknown) {
      resolve({
        status: "UNAVAILABLE",
        modelKey,
        durationMs: Date.now() - startedAt,
        advisorySignal: null,
        error:
          spawnErr instanceof Error
            ? `Failed to start Python worker: ${spawnErr.message}`
            : "Failed to start Python worker.",
        disclaimer: ML_SCREENING_DISCLAIMER,
      });
      return;
    }

    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      try {
        child.kill("SIGKILL");
      } catch {
        // ignore kill error
      }
      resolve({
        status: "TIMEOUT",
        modelKey,
        durationMs: Date.now() - startedAt,
        advisorySignal: null,
        error: `ML inference worker exceeded ${timeoutMs}ms timeout budget.`,
        disclaimer: ML_SCREENING_DISCLAIMER,
      });
    }, timeoutMs);

    child.stdout?.on("data", (chunk: Buffer) => {
      if (stdout.length + chunk.length <= MAX_OUTPUT_BYTES) {
        stdout += chunk.toString("utf-8");
      }
    });

    child.stderr?.on("data", (chunk: Buffer) => {
      if (stderr.length + chunk.length <= 16 * 1024) {
        stderr += chunk.toString("utf-8");
      }
    });

    child.on("error", (err: Error) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve({
        status: "UNAVAILABLE",
        modelKey,
        durationMs: Date.now() - startedAt,
        advisorySignal: null,
        error: `Python worker unavailable: ${err.message}`,
        disclaimer: ML_SCREENING_DISCLAIMER,
      });
    });

    child.on("close", (code: number | null) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);

      if (code !== 0 || !stdout.trim()) {
        resolve({
          status: "UNAVAILABLE",
          modelKey,
          durationMs: Date.now() - startedAt,
          advisorySignal: null,
          error: stderr.trim() || `Python worker exited with code ${code}.`,
          disclaimer: ML_SCREENING_DISCLAIMER,
        });
        return;
      }

      try {
        const parsed = JSON.parse(stdout.trim()) as MlScreeningResult;
        resolve({
          ...parsed,
          durationMs: Date.now() - startedAt,
          disclaimer: parsed.disclaimer || ML_SCREENING_DISCLAIMER,
        });
      } catch {
        resolve({
          status: "UNAVAILABLE",
          modelKey,
          durationMs: Date.now() - startedAt,
          advisorySignal: null,
          error: "Malformed JSON returned by Python inference worker.",
          disclaimer: ML_SCREENING_DISCLAIMER,
        });
      }
    });

    child.stdin?.write(payload);
    child.stdin?.end();
  });
}

/**
 * Verifies model readiness (artifact presence + load + schema + self-test inference) before trusting screening output.
 */
export async function verifyModelReadiness(
  modelKey: string = "fdr_review_prioritizer",
  options?: { allowNonCommercialResearch?: boolean; timeoutMs?: number }
): Promise<MlScreeningResult> {
  return invokeControlledMlWorker({
    modelKey,
    mode: "verify",
    allowNonCommercialResearch: options?.allowNonCommercialResearch,
    timeoutMs: options?.timeoutMs,
  });
}

/**
 * Extracts normalized 9-feature vector from persisted FDR document analysis records cleanly.
 */
export function buildAdvisoryFeaturesFromDocument(doc: {
  ocrConfidenceScore?: number | null;
  barcodes?: Array<{ validationStatus: string; comparisonsJson?: string | null }>;
  metadata?: { software?: string | null; creationDate?: Date | null; modificationDate?: Date | null; findingsJson?: string | null } | null;
  elaResult?: { highDiscrepancyRatio?: number | null } | null;
  layoutFindings?: Array<unknown>;
  extraction?: {
    extractedAmount?: unknown;
    extractedIfsc?: string | null;
    extractedBankName?: string | null;
    extractedIssueDate?: Date | null;
    extractedMaturityDate?: Date | null;
  } | null;
  expectedAmount?: number | null;
  visualRegions?: Array<{ detectionStatus: string }>;
}): AdvisoryPrioritizerFeatures {
  const ocrConf =
    typeof doc.ocrConfidenceScore === "number" && Number.isFinite(doc.ocrConfidenceScore)
      ? Math.max(0, Math.min(1, doc.ocrConfidenceScore))
      : 0.5;

  const qrMismatch = (doc.barcodes || []).some((b) => b.validationStatus === "MISMATCH") ? 1 : 0;

  let amountMismatch = 0;
  if (
    doc.extraction?.extractedAmount !== null &&
    doc.extraction?.extractedAmount !== undefined &&
    typeof doc.expectedAmount === "number" &&
    doc.expectedAmount > 0 &&
    Math.abs(Number(doc.extraction.extractedAmount) - doc.expectedAmount) > 1
  ) {
    amountMismatch = 1;
  }

  let suspiciousEditor = 0;
  let dateInconsistency = 0;
  if (doc.metadata?.findingsJson) {
    try {
      const fList = JSON.parse(doc.metadata.findingsJson) as Array<{ ruleKey?: string }>;
      suspiciousEditor = fList.some(
        (f) => f.ruleKey?.includes("EDITOR") || f.ruleKey?.includes("SOFTWARE")
      )
        ? 1
        : 0;
      dateInconsistency = fList.some(
        (f) => f.ruleKey?.includes("TIMELINE") || f.ruleKey?.includes("FUTURE_DATED")
      )
        ? 1
        : 0;
    } catch {
      // ignore malformed JSON
    }
  }

  const elaScore = Math.max(
    0,
    Math.min(1, Number(doc.elaResult?.highDiscrepancyRatio || 0))
  );
  const layoutCount = Math.min(100, (doc.layoutFindings || []).length);

  let missingMandatory = 0;
  if (!doc.extraction?.extractedIfsc) missingMandatory++;
  if (!doc.extraction?.extractedBankName) missingMandatory++;
  if (doc.extraction?.extractedAmount === null || doc.extraction?.extractedAmount === undefined) {
    missingMandatory++;
  }
  if (!doc.extraction?.extractedMaturityDate) missingMandatory++;

  const sealCount = Math.min(
    20,
    (doc.visualRegions || []).filter((r) => r.detectionStatus === "CANDIDATE_DETECTED").length
  );

  return {
    ocr_confidence: ocrConf,
    qr_mismatch: qrMismatch,
    amount_mismatch: amountMismatch,
    metadata_suspicious_editor: suspiciousEditor,
    metadata_date_inconsistency: dateInconsistency,
    ela_anomaly_score: elaScore,
    layout_anomaly_count: layoutCount,
    missing_mandatory_fields: missingMandatory,
    seal_signature_count: sealCount,
  };
}
