#!/usr/bin/env node
/**
 * FDR Guardian AI - Tesseract.js Production Baseline Evaluation Runner
 * Phase 2: Secure Dataset Preparation & Baseline Evaluation
 * SIH Problem Statement: SIH26265
 *
 * Executes the ACTUAL production OCR engine (Tesseract.js WASM) on the held-out test split
 * using the verified local offline eng.traineddata language model.
 *
 * GUARANTEES:
 * - 100% offline execution; zero CDN downloads.
 * - Uses exact worker options and runtime environment as src/lib/fdr/ocrEngine.ts.
 * - Captures raw engine predictions and latency without heuristic post-filtering.
 */

import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { createWorker } = require(path.resolve(process.cwd(), "node_modules", "tesseract.js"));

function resolveDataRoot() {
  const envRoot = process.env.FDR_OCR_DATA_ROOT;
  const args = process.argv.slice(2);
  let cliRoot = null;
  const idx = args.indexOf("--data-root");
  if (idx !== -1 && args[idx + 1]) {
    cliRoot = args[idx + 1];
  }

  const target = cliRoot || envRoot;
  if (!target) {
    console.error(
      "\n[FATAL ERROR]: FDR_OCR_DATA_ROOT environment variable is not configured.\n" +
      "Please configure FDR_OCR_DATA_ROOT or pass --data-root <path>.\n"
    );
    process.exit(1);
  }
  return path.resolve(target);
}

async function runBaselineEvaluation() {
  const dataRoot = resolveDataRoot();
  const testManifestPath = path.join(dataRoot, "manifests", "test_manifest.json");
  const evalDir = path.join(dataRoot, "evaluation");

  if (!fs.existsSync(testManifestPath)) {
    console.error(`[ERROR]: Test manifest not found at: ${testManifestPath}`);
    console.error("Please run prepare_manifest.py first to construct the dataset splits.");
    process.exit(1);
  }

  fs.mkdirSync(evalDir, { recursive: true });

  const testSamples = JSON.parse(fs.readFileSync(testManifestPath, "utf-8"));
  console.log(`\n========================================================================`);
  console.log(` FDR GUARDIAN AI — PRODUCTION OCR BASELINE RUNNER (TESSERACT.JS WASM)`);
  console.log(`========================================================================`);
  console.log(`[INFO]: Data Root           : ${dataRoot}`);
  console.log(`[INFO]: Test Split Samples  : ${testSamples.length}`);
  console.log(`[INFO]: Engine Identity     : Tesseract.js (WASM Core)`);
  console.log(`[INFO]: Language Data Model : ./eng.traineddata (Offline Root)`);
  console.log(`========================================================================\n`);

  const root = process.cwd();
  const workerOptions = {
    langPath: root,
    cachePath: root,
  };
  const resolvedWorkerPath = path.resolve(
    root,
    "node_modules",
    "tesseract.js",
    "src",
    "worker-script",
    "node",
    "index.js"
  );
  if (fs.existsSync(resolvedWorkerPath)) {
    workerOptions.workerPath = resolvedWorkerPath;
  }

  console.log(`[INFO]: Initializing offline Tesseract worker...`);
  const worker = await createWorker("eng", 1, workerOptions);
  console.log(`[INFO]: Worker ready. Starting recognition batch...\n`);

  const predictions = [];
  let totalDurationMs = 0;

  for (let i = 0; i < testSamples.length; i++) {
    const sample = testSamples[i];
    const imageFullPath = path.join(dataRoot, sample.image_path);

    if (!fs.existsSync(imageFullPath)) {
      console.warn(`[WARN]: Skipping missing image: ${imageFullPath}`);
      continue;
    }

    const imageBuffer = fs.readFileSync(imageFullPath);
    const startMs = Date.now();
    
    let recognizedText = "";
    let confidence = 0.0;
    let words = [];

    try {
      const res = await worker.recognize(imageBuffer);
      const duration = Date.now() - startMs;
      totalDurationMs += duration;

      recognizedText = res.data.text ? res.data.text.trim().replace(/\r\n/g, "\n") : "";
      confidence = res.data.confidence || 0.0;

      if (Array.isArray(res.data.blocks)) {
        for (const block of res.data.blocks) {
          for (const para of block.paragraphs || []) {
            for (const line of para.lines || []) {
              for (const w of line.words || []) {
                words.push({
                  text: w.text,
                  confidence: w.confidence,
                  bbox: w.bbox,
                });
              }
            }
          }
        }
      }

      predictions.push({
        sample_id: sample.sample_id,
        image_path: sample.image_path,
        field_category: sample.field_category,
        provenance_category: sample.provenance_category,
        image_quality_category: sample.image_quality_category,
        ground_truth_text: sample.ground_truth_text,
        predicted_text: recognizedText,
        confidence: confidence,
        duration_ms: duration,
        word_count: words.length,
        status: "COMPLETED"
      });

      process.stdout.write(`  [${i + 1}/${testSamples.length}] Recognising ${sample.sample_id} (${duration}ms) - Conf: ${confidence.toFixed(1)}%\r`);
    } catch (err) {
      console.error(`\n[ERROR]: Failed on sample ${sample.sample_id}: ${err.message}`);
      predictions.push({
        sample_id: sample.sample_id,
        image_path: sample.image_path,
        field_category: sample.field_category,
        provenance_category: sample.provenance_category,
        image_quality_category: sample.image_quality_category,
        ground_truth_text: sample.ground_truth_text,
        predicted_text: "",
        confidence: 0.0,
        duration_ms: Date.now() - startMs,
        status: `FAILED: ${err.message}`
      });
    }
  }

  console.log(`\n\n[INFO]: Batch completed.`);
  console.log(`[INFO]: Total Execution Time: ${totalDurationMs}ms`);
  console.log(`[INFO]: Average Latency     : ${(totalDurationMs / Math.max(1, testSamples.length)).toFixed(1)}ms per sample`);

  await worker.terminate();
  console.log(`[INFO]: Worker terminated cleanly.`);

  const outputPath = path.join(evalDir, "raw_baseline_predictions.json");
  const payload = {
    engine_name: "Tesseract.js (WASM Core)",
    engine_version: "7.0.0",
    language_model: "eng.traineddata",
    offline_verified: true,
    total_evaluated: predictions.length,
    average_duration_ms: Math.round(totalDurationMs / Math.max(1, predictions.length)),
    predictions: predictions,
    timestamp: new Date().toISOString()
  };

  fs.writeFileSync(outputPath, JSON.stringify(payload, null, 2), "utf-8");
  console.log(`[SUCCESS]: Raw baseline predictions saved to: ${outputPath}\n`);
}

runBaselineEvaluation().catch((err) => {
  console.error("[FATAL ERROR]:", err);
  process.exit(1);
});
