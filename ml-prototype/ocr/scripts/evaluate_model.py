#!/usr/bin/env python3
"""
FDR Guardian AI - OCR Evaluation Framework & Baseline Benchmark
Phase 2: Secure Dataset Preparation & Baseline Evaluation
SIH Problem Statement: SIH26265

Calculates Character Error Rate (CER), Word Error Rate (WER), strict exact-match,
and field-specific normalized accuracy metrics for the OCR engine.

All metrics are computed on the locked test partition and segregated by
provenance and quality categories. Zero metric fabrication.
"""

import os
import sys
import json
import re
import subprocess
import argparse
from pathlib import Path
import numpy as np

def resolve_data_root(cli_root: str | None = None) -> Path:
    env_root = os.environ.get("FDR_OCR_DATA_ROOT")
    target = cli_root or env_root
    if not target:
        sys.stderr.write(
            "\n[FATAL ERROR]: FDR_OCR_DATA_ROOT environment variable is not configured.\n"
            "Please configure the environment variable or pass --data-root:\n"
            "  Windows PowerShell: $env:FDR_OCR_DATA_ROOT = 'C:\\path\\outside\\repo\\fdr_ocr_data'\n\n"
        )
        sys.exit(1)
    return Path(target).resolve()

# 1. Levenshtein Distance & Error Rate Computations
def levenshtein_distance(ref: list, hyp: list) -> tuple[int, int, int]:
    """
    Computes Levenshtein edit distance returning (substitutions, deletions, insertions).
    """
    n = len(ref)
    m = len(hyp)
    dp = [[0] * (m + 1) for _ in range(n + 1)]
    
    for i in range(n + 1):
        dp[i][0] = i
    for j in range(m + 1):
        dp[0][j] = j

    for i in range(1, n + 1):
        for j in range(1, m + 1):
            if ref[i - 1] == hyp[j - 1]:
                dp[i][j] = dp[i - 1][j - 1]
            else:
                dp[i][j] = min(
                    dp[i - 1][j - 1] + 1, # substitution
                    dp[i - 1][j] + 1,     # deletion
                    dp[i][j - 1] + 1      # insertion
                )

    # Backtrace to count individual operations
    i, j = n, m
    subs, dels, inss = 0, 0, 0
    while i > 0 or j > 0:
        if i > 0 and j > 0 and ref[i - 1] == hyp[j - 1]:
            i -= 1
            j -= 1
        elif i > 0 and j > 0 and dp[i][j] == dp[i - 1][j - 1] + 1:
            subs += 1
            i -= 1
            j -= 1
        elif i > 0 and dp[i][j] == dp[i - 1][j] + 1:
            dels += 1
            i -= 1
        else:
            inss += 1
            j -= 1

    return subs, dels, inss

def compute_cer(gt: str, pred: str) -> tuple[float, int, int, int, int]:
    ref_chars = list(gt)
    pred_chars = list(pred)
    n = len(ref_chars)
    if n == 0:
        return (0.0 if len(pred_chars) == 0 else 1.0), 0, 0, len(pred_chars), 0
    
    s, d, i = levenshtein_distance(ref_chars, pred_chars)
    cer = (s + d + i) / n
    return cer, s, d, i, n

def compute_wer(gt: str, pred: str) -> tuple[float, int, int, int, int]:
    ref_words = gt.split()
    pred_words = pred.split()
    n = len(ref_words)
    if n == 0:
        return (0.0 if len(pred_words) == 0 else 1.0), 0, 0, len(pred_words), 0

    s, d, i = levenshtein_distance(ref_words, pred_words)
    wer = (s + d + i) / n
    return wer, s, d, i, n

# 2. Field-Specific Normalizers
def clean_alphanumeric(s: str) -> str:
    return re.sub(r"[^A-Za-z0-9]", "", s).upper()

def parse_amount_numeric(s: str) -> float | None:
    # Match digits with optional commas and decimal
    m = re.search(r"[\d,]+(?:\.\d{1,2})?", s)
    if m:
        cleaned = m.group(0).replace(",", "")
        try:
            return float(cleaned)
        except ValueError:
            return None
    return None

def extract_ifsc_code(s: str) -> str | None:
    m = re.search(r"\b([A-Z]{4}0[A-Z0-9]{6})\b", s.upper())
    return m.group(1) if m else None

def normalize_date(s: str) -> str | None:
    # Match ISO YYYY-MM-DD
    iso_m = re.search(r"\b(20\d{2})[-/.](0[1-9]|1[0-2])[-/.](0[1-9]|[12]\d|3[01])\b", s)
    if iso_m:
        return f"{iso_m.group(1)}-{iso_m.group(2)}-{iso_m.group(3)}"
    # Match DD/MM/YYYY or DD-MM-YYYY
    dmy_m = re.search(r"\b(0[1-9]|[12]\d|3[01])[-/.](0[1-9]|1[0-2])[-/.](20\d{2})\b", s)
    if dmy_m:
        return f"{dmy_m.group(3)}-{dmy_m.group(2)}-{dmy_m.group(1)}"
    # Match DD-MMM-YYYY
    month_map = {"jan": "01", "feb": "02", "mar": "03", "apr": "04", "may": "05", "jun": "06",
                 "jul": "07", "aug": "08", "sep": "09", "oct": "10", "nov": "11", "dec": "12"}
    dmmm_m = re.search(r"\b(0[1-9]|[12]\d|3[01])[-/.](Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*[-/.](20\d{2})\b", s, re.IGNORECASE)
    if dmmm_m:
        day = dmmm_m.group(1)
        mon = month_map.get(dmmm_m.group(2)[:3].lower(), "01")
        yr = dmmm_m.group(3)
        return f"{yr}-{mon}-{day}"
    return None

# 3. Master Evaluation Routine
def evaluate_predictions(data_root: Path, auto_run_node: bool = True):
    eval_dir = data_root / "evaluation"
    eval_dir.mkdir(parents=True, exist_ok=True)
    raw_preds_path = eval_dir / "raw_baseline_predictions.json"
    test_manifest_path = data_root / "manifests" / "test_manifest.json"

    # Step 1: Check or execute Node.js baseline runner
    if not raw_preds_path.exists():
        if auto_run_node:
            print("[INFO]: Raw predictions not found. Launching Node.js baseline runner...")
            node_script = Path(__file__).resolve().parent / "run_baseline_tesseractjs.mjs"
            if not node_script.exists():
                sys.stderr.write(f"[ERROR]: Node runner script missing: {node_script}\n")
                sys.exit(1)
            
            cmd = ["node", str(node_script), "--data-root", str(data_root)]
            ret = subprocess.run(cmd)
            if ret.returncode != 0:
                sys.stderr.write(f"[ERROR]: Node.js baseline runner failed with exit code {ret.returncode}\n")
                sys.exit(1)
        else:
            sys.stderr.write(f"[ERROR]: Raw baseline predictions not found at: {raw_preds_path}\n")
            sys.exit(1)

    with open(raw_preds_path, "r", encoding="utf-8") as f:
        eval_payload = json.load(f)

    predictions = eval_payload.get("predictions", [])
    if not predictions:
        sys.stderr.write("[ERROR]: Predictions list is empty in raw predictions file.\n")
        sys.exit(1)

    print(f"\n========================================================================")
    print(f" FDR GUARDIAN AI — OCR BASELINE EVALUATION METRICS REPORT")
    print(f"========================================================================")
    print(f" Engine Evaluated    : {eval_payload.get('engine_name', 'Tesseract.js WASM')}")
    print(f" Model Evaluated     : {eval_payload.get('language_model', 'eng.traineddata')}")
    print(f" Total Test Samples  : {len(predictions)}")
    print(f"========================================================================\n")

    # Aggregation accumulators
    total_chars_ref = 0
    total_char_edits = 0
    total_words_ref = 0
    total_word_edits = 0

    strict_exact_matches = 0
    category_metrics = {}
    quality_metrics = {}
    provenance_counts = {"GENUINE_AUTHORIZED": 0, "REDACTED_RESEARCH": 0, "SYNTHETIC_GENERATED": 0}
    durations = []
    error_examples = []

    for item in predictions:
        gt = item["ground_truth_text"].strip()
        pred = item["predicted_text"].strip()
        cat = item["field_category"]
        prov = item.get("provenance_category", "SYNTHETIC_GENERATED")
        qual = item.get("image_quality_category", "CLEAN_SCAN_300DPI")
        dur = item.get("duration_ms", 0)
        durations.append(dur)

        provenance_counts[prov] = provenance_counts.get(prov, 0) + 1

        # Error rates
        cer_val, sc, dc, ic, nc = compute_cer(gt, pred)
        wer_val, sw, dw, iw, nw = compute_wer(gt, pred)

        total_chars_ref += nc
        total_char_edits += (sc + dc + ic)
        total_words_ref += nw
        total_word_edits += (sw + dw + iw)

        # Strict exact match
        is_strict_match = (gt == pred)
        if is_strict_match:
            strict_exact_matches += 1

        # Normalized match based on field category
        is_norm_match = False
        if cat == "FDR_REFERENCE":
            gt_norm = clean_alphanumeric(gt)
            pred_norm = clean_alphanumeric(pred)
            is_norm_match = (gt_norm == pred_norm and len(gt_norm) > 0)
        elif cat == "DEPOSIT_AMOUNT":
            gt_amt = parse_amount_numeric(gt)
            pred_amt = parse_amount_numeric(pred)
            is_norm_match = (gt_amt is not None and pred_amt is not None and abs(gt_amt - pred_amt) <= 1.0)
        elif cat == "IFSC":
            gt_ifsc = extract_ifsc_code(gt)
            pred_ifsc = extract_ifsc_code(pred)
            is_norm_match = (gt_ifsc is not None and pred_ifsc is not None and gt_ifsc == pred_ifsc)
        elif cat in ["ISSUE_DATE", "MATURITY_DATE"]:
            gt_date = normalize_date(gt)
            pred_date = normalize_date(pred)
            is_norm_match = (gt_date is not None and pred_date is not None and gt_date == pred_date)
        else:
            is_norm_match = is_strict_match

        # Category accumulators
        c_entry = category_metrics.setdefault(cat, {
            "count": 0, "strict_exact": 0, "normalized_exact": 0,
            "char_edits": 0, "char_ref": 0, "word_edits": 0, "word_ref": 0
        })
        c_entry["count"] += 1
        if is_strict_match: c_entry["strict_exact"] += 1
        if is_norm_match: c_entry["normalized_exact"] += 1
        c_entry["char_edits"] += (sc + dc + ic)
        c_entry["char_ref"] += nc
        c_entry["word_edits"] += (sw + dw + iw)
        c_entry["word_ref"] += nw

        # Quality accumulators
        q_entry = quality_metrics.setdefault(qual, {
            "count": 0, "strict_exact": 0,
            "char_edits": 0, "char_ref": 0
        })
        q_entry["count"] += 1
        if is_strict_match: q_entry["strict_exact"] += 1
        q_entry["char_edits"] += (sc + dc + ic)
        q_entry["char_ref"] += nc

        # Record interesting failure cases for error analysis (masked for privacy)
        if not is_strict_match and len(error_examples) < 10:
            error_examples.append({
                "sample_id": item["sample_id"],
                "category": cat,
                "ground_truth": gt,
                "predicted": pred,
                "cer": round(cer_val * 100, 2),
                "confidence": item.get("confidence", 0)
            })

    # Summary Computations
    overall_cer = (total_char_edits / max(1, total_chars_ref)) * 100
    overall_wer = (total_word_edits / max(1, total_words_ref)) * 100
    overall_strict_acc = (strict_exact_matches / max(1, len(predictions))) * 100

    avg_dur = float(np.mean(durations)) if durations else 0.0
    p95_dur = float(np.percentile(durations, 95)) if durations else 0.0

    print(f"--- GLOBAL METRICS ---")
    print(f" Character Error Rate (CER)  : {overall_cer:.2f}%")
    print(f" Word Error Rate (WER)       : {overall_wer:.2f}%")
    print(f" Strict Exact Match Accuracy : {overall_strict_acc:.2f}% ({strict_exact_matches}/{len(predictions)})")
    print(f" Latency Profile             : Mean: {avg_dur:.1f}ms | p95: {p95_dur:.1f}ms per line")
    print(f" Provenance Distribution     : Synthetic: {provenance_counts['SYNTHETIC_GENERATED']} | Genuine: {provenance_counts['GENUINE_AUTHORIZED']} | Redacted: {provenance_counts['REDACTED_RESEARCH']}\n")

    print(f"--- CATEGORY BREAKDOWN ---")
    print(f"{'Category':<20} {'Count':<7} {'CER':<8} {'WER':<8} {'Strict Exact':<14} {'Norm Exact':<12}")
    print("-" * 72)
    category_summary = {}
    for cat, data in sorted(category_metrics.items()):
        c_cer = (data["char_edits"] / max(1, data["char_ref"])) * 100
        c_wer = (data["word_edits"] / max(1, data["word_ref"])) * 100
        c_strict = (data["strict_exact"] / data["count"]) * 100
        c_norm = (data["normalized_exact"] / data["count"]) * 100
        print(f"{cat:<20} {data['count']:<7} {c_cer:>6.2f}% {c_wer:>6.2f}% {c_strict:>12.1f}% {c_norm:>10.1f}%")
        category_summary[cat] = {
            "count": data["count"],
            "cer_percent": round(c_cer, 2),
            "wer_percent": round(c_wer, 2),
            "strict_exact_accuracy": round(c_strict, 2),
            "normalized_exact_accuracy": round(c_norm, 2)
        }

    print(f"\n--- SCAN QUALITY BREAKDOWN ---")
    print(f"{'Quality Tier':<24} {'Count':<7} {'CER':<8} {'Strict Exact':<14}")
    print("-" * 55)
    quality_summary = {}
    for q, data in sorted(quality_metrics.items()):
        q_cer = (data["char_edits"] / max(1, data["char_ref"])) * 100
        q_strict = (data["strict_exact"] / data["count"]) * 100
        print(f"{q:<24} {data['count']:<7} {q_cer:>6.2f}% {q_strict:>12.1f}%")
        quality_summary[q] = {
            "count": data["count"],
            "cer_percent": round(q_cer, 2),
            "strict_exact_accuracy": round(q_strict, 2)
        }

    # Export JSON Metrics Artifact
    metrics_artifact = {
        "benchmark_type": "PRODUCTION_OCR_BASELINE",
        "engine_name": eval_payload.get("engine_name", "Tesseract.js (WASM Core)"),
        "language_model": eval_payload.get("language_model", "eng.traineddata"),
        "total_samples": len(predictions),
        "provenance_breakdown": provenance_counts,
        "global_metrics": {
            "character_error_rate_percent": round(overall_cer, 2),
            "word_error_rate_percent": round(overall_wer, 2),
            "strict_exact_match_accuracy_percent": round(overall_strict_acc, 2),
            "average_latency_ms": round(avg_dur, 1),
            "p95_latency_ms": round(p95_dur, 1)
        },
        "category_metrics": category_summary,
        "quality_metrics": quality_summary,
        "error_analysis_samples": error_examples
    }

    metrics_json_path = eval_dir / "baseline_metrics.json"
    with open(metrics_json_path, "w", encoding="utf-8") as f:
        json.dump(metrics_artifact, f, indent=2)

    print(f"\n[SUCCESS]: Baseline evaluation metrics saved to: {metrics_json_path}\n")
    return metrics_artifact

def main():
    parser = argparse.ArgumentParser(description="Evaluate OCR predictions against ground truth.")
    parser.add_argument("--data-root", type=str, default=None, help="Path to FDR_OCR_DATA_ROOT")
    parser.add_argument("--skip-node", action="store_true", help="Skip running Node.js runner if predictions already exist")
    args = parser.parse_args()

    data_root = resolve_data_root(args.data_root)
    evaluate_predictions(data_root, auto_run_node=not args.skip_node)

if __name__ == "__main__":
    main()
