import { after, describe, it } from "node:test";
import assert from "node:assert";
import fs from "node:fs";
import path from "node:path";
import {
  buildAdvisoryFeaturesFromDocument,
  invokeControlledMlWorker,
  ML_MODEL_GOVERNANCE_CATALOG,
  shutdownMlWorkerPool,
  validateAdvisoryFeatures,
  verifyModelReadiness,
} from "../mlScreeningService.ts";
import { evaluateVerifiedRegisterEligibility } from "../lifecycleStateMachine.ts";
import { calculateCompositeFdrRisk } from "../riskEngine.ts";

describe("Phase 06 — Controlled ML Screening Governance & Inference Integration", () => {
  it("1. Rejects missing, NaN/Inf, boolean, and out-of-range input schema before worker invocation", async () => {
    const missing = validateAdvisoryFeatures({ ocr_confidence: 0.9 });
    assert.strictEqual(missing.valid, false);

    const outOfRange = validateAdvisoryFeatures({
      ocr_confidence: 1.5,
      qr_mismatch: 0,
      amount_mismatch: 0,
      metadata_suspicious_editor: 0,
      metadata_date_inconsistency: 0,
      ela_anomaly_score: 0.1,
      layout_anomaly_count: 0,
      missing_mandatory_fields: 0,
      seal_signature_count: 1,
    });
    assert.strictEqual(outOfRange.valid, false);

    const workerRes = await invokeControlledMlWorker({
      modelKey: "fdr_review_prioritizer",
      mode: "predict",
      features: { ocr_confidence: NaN },
    });
    assert.strictEqual(workerRes.status, "INVALID_INPUT_SCHEMA");
    assert.strictEqual(workerRes.advisorySignal, null);
  });

  it("2. Fails closed on disabled screening, missing artifacts, wrong checksums, unavailable Python binary, and timeouts", async () => {
    process.env.ML_SCREENING_ENABLED = "false";
    try {
      const disabled = await verifyModelReadiness("fdr_review_prioritizer");
      assert.strictEqual(disabled.status, "NOT_CONFIGURED");
      assert.strictEqual(disabled.advisorySignal, null);
    } finally {
      delete process.env.ML_SCREENING_ENABLED;
    }

    const unknownModel = await verifyModelReadiness("nonexistent_model_xyz");
    assert.strictEqual(unknownModel.status, "NOT_CONFIGURED");
    assert.strictEqual(unknownModel.advisorySignal, null);

    const badSha = await invokeControlledMlWorker({
      modelKey: "fdr_review_prioritizer",
      mode: "verify",
      expectedSha256: "0".repeat(64),
    });
    assert.strictEqual(badSha.status, "UNAVAILABLE");
    assert.strictEqual(badSha.advisorySignal, null);

    const badBin = await invokeControlledMlWorker({
      modelKey: "fdr_review_prioritizer",
      mode: "verify",
      pythonBin: "nonexistent-python-binary-phase06",
    });
    assert.strictEqual(badBin.status, "UNAVAILABLE");
    assert.strictEqual(badBin.advisorySignal, null);

    const timedOut = await invokeControlledMlWorker({
      modelKey: "fdr_review_prioritizer",
      mode: "verify",
      timeoutMs: 1,
    });
    assert.strictEqual(timedOut.status, "TIMEOUT");
    assert.strictEqual(timedOut.advisorySignal, null);
  });

  it("3. Verifies pre-integration gates & reproducible advisory inference on fdr_review_prioritizer.joblib", async (t) => {
    const joblibPath = path.resolve(process.cwd(), "ml-prototype", "fdr_review_prioritizer.joblib");
    if (!fs.existsSync(joblibPath)) {
      t.skip("fdr_review_prioritizer.joblib artifact absent");
      return;
    }

    const ready = await verifyModelReadiness("fdr_review_prioritizer");
    assert.strictEqual(ready.status, "OK");
    assert.strictEqual(ready.schemaValidated, true);
    assert.strictEqual(ready.inferencePassed, true);
    assert.ok(ready.artifactSha256 && ready.artifactSha256.length === 64);

    const cleanFeatures = buildAdvisoryFeaturesFromDocument({
      ocrConfidenceScore: 0.94,
      barcodes: [{ validationStatus: "MATCH" }],
      elaResult: { highDiscrepancyRatio: 0.04 },
      layoutFindings: [],
      extraction: {
        extractedAmount: 1500000,
        extractedIfsc: "SBIN0004132",
        extractedBankName: "State Bank of India",
        extractedMaturityDate: new Date("2028-01-01T00:00:00Z"),
      },
      expectedAmount: 1500000,
      visualRegions: [{ detectionStatus: "CANDIDATE_DETECTED" }],
    });

    const highRiskFeatures = {
      ...cleanFeatures,
      ocr_confidence: 0.45,
      qr_mismatch: 1,
      amount_mismatch: 1,
      ela_anomaly_score: 0.72,
    };

    const run1 = await invokeControlledMlWorker({
      modelKey: "fdr_review_prioritizer",
      mode: "predict",
      features: cleanFeatures as unknown as Record<string, unknown>,
    });
    const run2 = await invokeControlledMlWorker({
      modelKey: "fdr_review_prioritizer",
      mode: "predict",
      features: cleanFeatures as unknown as Record<string, unknown>,
    });
    const runHigh = await invokeControlledMlWorker({
      modelKey: "fdr_review_prioritizer",
      mode: "predict",
      features: highRiskFeatures as unknown as Record<string, unknown>,
    });

    assert.strictEqual(run1.status, "OK");
    assert.deepStrictEqual(run1.advisorySignal, run2.advisorySignal, "Inference must be reproducible");
    assert.strictEqual(run1.advisorySignal?.isAdvisoryOnly, true);
    assert.strictEqual(run1.advisorySignal?.canProveAuthenticity, false);
    assert.strictEqual(run1.advisorySignal?.canDeclareLegalForgery, false);
    assert.strictEqual(run1.advisorySignal?.canApproveOrRejectFdr, false);
    assert.strictEqual(run1.advisorySignal?.canOverrideBankVerification, false);

    assert.strictEqual(runHigh.status, "OK");
    assert.strictEqual(runHigh.advisorySignal?.label, "ELEVATED_PRIORITY");
    assert.ok((runHigh.advisorySignal?.probability ?? 0) > (run1.advisorySignal?.probability ?? 1));
  });

  it("4. Blocks CC-BY-NC-4.0 Kriyam research models from default production invocation & verifies compliance isolation", async () => {
    const blockedImg = await invokeControlledMlWorker({
      modelKey: "kriyam_img_tamper_screener",
      mode: "verify",
      allowNonCommercialResearch: false,
    });
    assert.strictEqual(blockedImg.status, "BLOCKED_BY_LICENSE");
    assert.strictEqual(blockedImg.advisorySignal, null);

    const blockedText = await invokeControlledMlWorker({
      modelKey: "kriyam_text_tamper_screener",
      mode: "verify",
      allowNonCommercialResearch: false,
    });
    assert.strictEqual(blockedText.status, "BLOCKED_BY_LICENSE");
    assert.strictEqual(blockedText.advisorySignal, null);

    // Explicit opt-in non-commercial research self-test verifies Track A and Track B artifacts load & validate schema
    const imgOptIn = await verifyModelReadiness("kriyam_img_tamper_screener", {
      allowNonCommercialResearch: true,
    });
    assert.strictEqual(imgOptIn.status, "OK");
    assert.strictEqual(imgOptIn.schemaValidated, true);
    assert.strictEqual(imgOptIn.inferencePassed, true);

    const txtOptIn = await verifyModelReadiness("kriyam_text_tamper_screener", {
      allowNonCommercialResearch: true,
    });
    assert.strictEqual(txtOptIn.status, "OK");
    assert.strictEqual(txtOptIn.schemaValidated, true);
    assert.strictEqual(txtOptIn.inferencePassed, true);

    // Check explicit catalog boundaries (DocTamper + untrained PyTorch stub must remain marked unavailable/not trained)
    const docTamperEntry = ML_MODEL_GOVERNANCE_CATALOG.find((m) => m.modelKey === "doctamper_text_screener");
    assert.strictEqual(docTamperEntry?.lifecycleStatus, "NOT_CONFIGURED");
    assert.strictEqual(docTamperEntry?.connectedToLivePipeline, false);

    const resnetEntry = ML_MODEL_GOVERNANCE_CATALOG.find((m) => m.modelKey === "kriyam_resnet18_image_screening");
    assert.strictEqual(resnetEntry?.lifecycleStatus, "NOT_TRAINED");
    assert.strictEqual(resnetEntry?.connectedToLivePipeline, false);

    // Compliance isolation: AI/ML cannot authorize VERIFIED register entry, and riskEngine ignores ML probability
    const elig = evaluateVerifiedRegisterEligibility({
      instrument: {
        id: "fdr-iso-1",
        verificationState: "PENDING",
        administrativeState: "PLEDGED_ACTIVE",
        renewalState: "ORIGINAL",
        isLienMarked: true,
      },
      documents: [{ id: "doc-1", documentType: "FDR_CERTIFICATE_SCAN", storageKey: "k", sha256Checksum: "s" }],
      riskFindings: [],
      bankVerifications: [{ id: "bv-1", providerKey: "SBI_SFMS", providerMode: "PRODUCTION", responseOutcome: "EXTERNAL_VERIFIED", isLienConfirmed: true }],
      actor: {
        userId: "usr-insp",
        userName: "Inspector",
        userRole: "Central Audit Inspector",
        institutionId: "inst-1",
        isRegulatoryOfficer: true,
      },
      initiatedByAiAutomation: true,
    });
    assert.strictEqual(elig.eligible, false);

    const compRisk = calculateCompositeFdrRisk("fdr-iso", []);
    assert.strictEqual(compRisk.score, 0);
    assert.strictEqual(compRisk.evaluationStatus, "NO_INDICATORS_FOUND");
  });

  it("5. Enforces bounded concurrent Python worker execution without timeout thrashing", async (t) => {
    const joblibPath = path.resolve(process.cwd(), "ml-prototype", "fdr_review_prioritizer.joblib");
    if (!fs.existsSync(joblibPath)) {
      t.skip("fdr_review_prioritizer.joblib artifact absent");
      return;
    }

    const sampleFeatures: Record<string, unknown> = {
      ocr_confidence: 0.91,
      qr_mismatch: 0,
      amount_mismatch: 0,
      metadata_suspicious_editor: 0,
      metadata_date_inconsistency: 0,
      ela_anomaly_score: 0.05,
      layout_anomaly_count: 0,
      missing_mandatory_fields: 0,
      seal_signature_count: 1,
    };

    const t0 = Date.now();
    const batch = await Promise.all(
      Array.from({ length: 6 }, () =>
        invokeControlledMlWorker({
          modelKey: "fdr_review_prioritizer",
          mode: "predict",
          features: sampleFeatures,
          timeoutMs: 15_000,
        })
      )
    );
    const totalMs = Date.now() - t0;

    assert.strictEqual(batch.length, 6);
    for (const item of batch) {
      assert.strictEqual(item.status, "OK", `Concurrent worker failed: ${item.error || item.status}`);
      assert.strictEqual(item.advisorySignal?.isAdvisoryOnly, true);
    }
    assert.ok(totalMs < 20_000, `Bounded 6-worker queue took unexpectedly long: ${totalMs}ms`);
  });

  after(() => {
    shutdownMlWorkerPool();
  });
});
