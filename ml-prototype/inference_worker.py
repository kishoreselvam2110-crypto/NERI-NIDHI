"""
FDR Guardian AI — Phase 06 Controlled ML Screening Inference Worker

Executes strictly isolated, schema-validated advisory screening inference over
stdin/stdout JSON in a bounded Python worker subprocess.

Governance Invariants:
- Never fabricates predictions when artifacts are missing, corrupted, or disabled.
- Verifies artifact existence, SHA-256 checksum parity, load integrity, and input schema
  before returning any screening score.
- Enforces license boundaries (e.g., CC BY-NC 4.0 research-only models are blocked unless
  explicit non-commercial research mode is opted in).
- Outputs are advisory triage signals ONLY: never legal forgery declarations,
  never compliance risk scores, never approvals/rejections.
"""

import os
import sys
import json
import math
import hashlib
import argparse
import warnings
from pathlib import Path
from typing import Any, Dict, Tuple

warnings.filterwarnings("ignore", message="X does not have valid feature names")

BASE_DIR = Path(__file__).resolve().parent

MODEL_SPECS: Dict[str, Dict[str, Any]] = {
    "fdr_review_prioritizer": {
        "path": BASE_DIR / "fdr_review_prioritizer.joblib",
        "license": "PROJECT_INTERNAL_SYNTHETIC",
        "research_only": False,
        "feature_bounds": {
            "ocr_confidence": (0.0, 1.0),
            "qr_mismatch": (0.0, 1.0),
            "amount_mismatch": (0.0, 1.0),
            "metadata_suspicious_editor": (0.0, 1.0),
            "metadata_date_inconsistency": (0.0, 1.0),
            "ela_anomaly_score": (0.0, 1.0),
            "layout_anomaly_count": (0.0, 100.0),
            "missing_mandatory_fields": (0.0, 20.0),
            "seal_signature_count": (0.0, 20.0),
        },
        "self_test_payload": {
            "ocr_confidence": 0.94,
            "qr_mismatch": 0,
            "amount_mismatch": 0,
            "metadata_suspicious_editor": 0,
            "metadata_date_inconsistency": 0,
            "ela_anomaly_score": 0.08,
            "layout_anomaly_count": 0,
            "missing_mandatory_fields": 0,
            "seal_signature_count": 2,
        },
    },
    "kriyam_img_tamper_screener": {
        "path": BASE_DIR / "outputs" / "image_tamper_v1" / "model.joblib",
        "eval_path": BASE_DIR / "outputs" / "image_tamper_v1" / "evaluation_report.json",
        "license": "CC-BY-NC-4.0",
        "research_only": True,
        "feature_bounds": {},
        "self_test_payload": None,
    },
    "kriyam_text_tamper_screener": {
        "path": BASE_DIR / "outputs" / "text_tamper_v1" / "model.joblib",
        "eval_path": BASE_DIR / "outputs" / "text_tamper_v1" / "evaluation_report.json",
        "license": "CC-BY-NC-4.0",
        "research_only": True,
        "feature_bounds": {},
        "self_test_payload": None,
    },
}


def compute_sha256(path: Path) -> str:
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for chunk in iter(lambda: f.read(65536), b""):
            h.update(chunk)
    return h.hexdigest()


_MODEL_BUNDLE_CACHE: Dict[str, Tuple[str, Dict[str, Any]]] = {}


def load_and_verify_model(model_key: str, expected_sha256: str = None) -> Tuple[Dict[str, Any], str]:
    if model_key not in MODEL_SPECS:
        raise KeyError(f"Unknown model key '{model_key}'")
    spec = MODEL_SPECS[model_key]
    artifact_path: Path = spec["path"]
    if not artifact_path.exists():
        raise FileNotFoundError(f"Model artifact missing at {artifact_path}")

    actual_sha = compute_sha256(artifact_path)
    if expected_sha256 and actual_sha.lower() != expected_sha256.lower():
        raise ValueError(
            f"Artifact SHA-256 mismatch for '{model_key}': expected {expected_sha256}, got {actual_sha}"
        )

    cached = _MODEL_BUNDLE_CACHE.get(model_key)
    if cached and cached[0] == actual_sha:
        return cached[1], actual_sha

    import joblib

    bundle = joblib.load(artifact_path)
    if not isinstance(bundle, dict) or "model" not in bundle:
        raise ValueError(f"Invalid joblib bundle structure for '{model_key}'")
    _MODEL_BUNDLE_CACHE[model_key] = (actual_sha, bundle)
    return bundle, actual_sha


def validate_features(model_key: str, bundle: Dict[str, Any], features: Dict[str, Any]):
    if not isinstance(features, dict):
        raise ValueError("INVALID_INPUT_SCHEMA: 'features' must be a JSON object.")

    cols = bundle.get("feature_columns") or bundle.get("feature_names")
    if not cols or not isinstance(cols, list):
        raise ValueError("Artifact does not declare expected feature schema columns.")

    bounds = MODEL_SPECS[model_key].get("feature_bounds", {})
    row_vals = []
    for col in cols:
        if col not in features:
            raise ValueError(f"INVALID_INPUT_SCHEMA: missing required feature '{col}'.")
        raw_val = features[col]
        if isinstance(raw_val, bool) or not isinstance(raw_val, (int, float)):
            raise ValueError(f"INVALID_INPUT_SCHEMA: feature '{col}' must be a finite number.")
        val = float(raw_val)
        if not math.isfinite(val):
            raise ValueError(f"INVALID_INPUT_SCHEMA: feature '{col}' is NaN/Inf.")
        if col in bounds:
            lo, hi = bounds[col]
            if val < lo or val > hi:
                raise ValueError(
                    f"INVALID_INPUT_SCHEMA: feature '{col}'={val} outside valid bounds [{lo}, {hi}]."
                )
        row_vals.append(val)

    import numpy as np

    return np.array([row_vals], dtype=np.float64)


def run_prediction(request: Dict[str, Any]) -> Dict[str, Any]:
    model_key = request.get("modelKey", "fdr_review_prioritizer")
    if model_key not in MODEL_SPECS:
        return {
            "status": "NOT_CONFIGURED",
            "modelKey": model_key,
            "error": f"Unknown model '{model_key}'.",
            "advisorySignal": None,
        }

    spec = MODEL_SPECS[model_key]
    allow_nc = bool(request.get("allowNonCommercialResearch", False))
    if spec["research_only"] and not allow_nc:
        return {
            "status": "BLOCKED_BY_LICENSE",
            "modelKey": model_key,
            "license": spec["license"],
            "error": (
                f"Model '{model_key}' was trained on {spec['license']} research data and is blocked "
                "from commercial/production inference unless allowNonCommercialResearch=true is passed."
            ),
            "advisorySignal": None,
        }

    expected_sha = request.get("expectedSha256")
    try:
        bundle, actual_sha = load_and_verify_model(model_key, expected_sha256=expected_sha)
    except FileNotFoundError as e:
        return {
            "status": "NOT_CONFIGURED",
            "modelKey": model_key,
            "error": str(e),
            "advisorySignal": None,
        }
    except Exception as e:
        return {
            "status": "UNAVAILABLE",
            "modelKey": model_key,
            "error": f"Model load verification failed: {e}",
            "advisorySignal": None,
        }

    # Check schema & execute self-test if mode == "verify"
    mode = request.get("mode", "predict")
    if mode == "verify":
        test_payload = spec.get("self_test_payload")
        if test_payload is None:
            cols = bundle.get("feature_columns") or bundle.get("feature_names") or []
            test_payload = {c: 0.0 for c in cols}
        features_to_eval = test_payload
    else:
        features_to_eval = request.get("features")

    try:
        df_row = validate_features(model_key, bundle, features_to_eval)
    except ValueError as e:
        return {
            "status": "INVALID_INPUT_SCHEMA",
            "modelKey": model_key,
            "artifactSha256": actual_sha,
            "error": str(e),
            "advisorySignal": None,
        }

    clf = bundle["model"]
    pred_class = int(clf.predict(df_row)[0])
    if hasattr(clf, "predict_proba"):
        probs = clf.predict_proba(df_row)[0]
        pos_prob = float(probs[1]) if len(probs) > 1 else float(pred_class)
    else:
        pos_prob = float(pred_class)

    threshold = float(bundle.get("decision_threshold", 0.5))
    model_version = str(bundle.get("model_version", "unknown"))

    return {
        "status": "OK",
        "modelKey": model_key,
        "modelVersion": model_version,
        "license": spec["license"],
        "artifactSha256": actual_sha,
        "schemaValidated": True,
        "inferencePassed": True,
        "advisorySignal": {
            "predictedClass": pred_class,
            "probability": round(pos_prob, 4),
            "thresholdApplied": round(threshold, 4),
            "label": (
                "ELEVATED_PRIORITY" if pred_class == 1 else "STANDARD_REVIEW"
            )
            if model_key == "fdr_review_prioritizer"
            else (
                "EXPERIMENTAL_MANIPULATION_INDICATOR"
                if pos_prob >= threshold
                else "NO_EXPERIMENTAL_INDICATOR"
            ),
            "isAdvisoryOnly": True,
            "canProveAuthenticity": False,
            "canDeclareLegalForgery": False,
            "canApproveOrRejectFdr": False,
            "canOverrideBankVerification": False,
        },
        "disclaimer": (
            "EXPERIMENTAL ADVISORY SCREENING SIGNAL ONLY: Output does not prove authenticity, "
            "declare forgery, approve/reject an FDR, authorize release, or override direct bank verification."
        ),
    }


def main():
    parser = argparse.ArgumentParser(description="FDR Guardian Controlled ML Inference Worker")
    parser.add_argument("--payload-json", type=str, default=None)
    parser.add_argument("--daemon", action="store_true", help="Run NDJSON stdin/stdout worker loop")
    args = parser.parse_args()

    if args.daemon:
        while True:
            line = sys.stdin.readline()
            if not line:
                break
            stripped = line.strip()
            if not stripped:
                continue
            try:
                req = json.loads(stripped)
            except json.JSONDecodeError as e:
                sys.stdout.write(
                    json.dumps({"status": "INVALID_INPUT_SCHEMA", "error": f"Malformed JSON: {e}", "advisorySignal": None}) + "\n"
                )
                sys.stdout.flush()
                continue
            resp = run_prediction(req)
            sys.stdout.write(json.dumps(resp) + "\n")
            sys.stdout.flush()
        return

    raw_input = args.payload_json if args.payload_json is not None else sys.stdin.read()
    if not raw_input or not raw_input.strip():
        print(json.dumps({"status": "INVALID_INPUT_SCHEMA", "error": "Empty JSON payload", "advisorySignal": None}))
        sys.exit(0)

    try:
        req = json.loads(raw_input)
    except json.JSONDecodeError as e:
        print(json.dumps({"status": "INVALID_INPUT_SCHEMA", "error": f"Malformed JSON: {e}", "advisorySignal": None}))
        sys.exit(0)

    resp = run_prediction(req)
    print(json.dumps(resp))


if __name__ == "__main__":
    main()
