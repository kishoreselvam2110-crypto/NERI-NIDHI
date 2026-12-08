"""
FDR Guardian AI — Phase 06 Research Track B: Document Text-Tampering Screening Model
Dataset: Kriyam TamperFlow verified `text_replace` region subset (CC BY-NC 4.0)
Note: External DocTamper dataset is NOT locally available on disk and was NOT fabricated.

Label Hygiene & Anti-Leakage Design:
- Positive class (label = 1): Strictly verified ground-truth bounding boxes carrying
  `"text_replace"` in `tamper_types` across C0/C2/C4 variants (53 unique source docs).
  Generic `splice`/`inpaint` non-text regions are excluded to avoid incompatible labels.
- Negative class (label = 0): Text-bearing sliding crops sampled strictly from `is_authentic == true`
  Kriyam documents (25 unique source docs) containing real printed/scanned glyphs.
- Document-level 70/15/15 split by `doc_id`: All tiers & regions of the same source document
  remain strictly in the same partition (zero document leakage).
"""

import os
import json
import glob
import hashlib
import random
from pathlib import Path
from collections import defaultdict
from datetime import datetime, timezone

import cv2
import joblib
import numpy as np
import pandas as pd
from scipy.stats import kurtosis
from sklearn.ensemble import RandomForestClassifier, GradientBoostingClassifier
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import (
    accuracy_score,
    confusion_matrix,
    f1_score,
    precision_score,
    recall_score,
    roc_auc_score,
)
from sklearn.model_selection import train_test_split
from sklearn.pipeline import Pipeline
from sklearn.preprocessing import StandardScaler

SEED = 42
MODEL_NAME = "kriyam_text_tamper_screener"
MODEL_VERSION = "1.0.0-research"
LICENSE_SPDX = "CC-BY-NC-4.0"

TEXT_FEATURE_NAMES = [
    "ela_interior_mean",
    "ela_border_mean",
    "ela_interior_border_ratio",
    "ela_interior_p95",
    "noise_interior_std",
    "noise_border_std",
    "noise_interior_border_ratio",
    "noise_interior_kurtosis",
    "laplacian_interior_var",
    "laplacian_border_var",
    "laplacian_sharpness_ratio",
    "sobel_interior_p95",
    "ink_pixel_ratio",
    "row_projection_cv",
    "col_projection_cv",
    "bg_luma_gap_p85",
    "chroma_cr_gap",
]


def set_deterministic(seed: int = SEED) -> None:
    random.seed(seed)
    np.random.seed(seed)


def compute_sha256(file_path: str) -> str:
    h = hashlib.sha256()
    with open(file_path, "rb") as f:
        for chunk in iter(lambda: f.read(65536), b""):
            h.update(chunk)
    return h.hexdigest()


def sample_authentic_text_regions(img_gray: np.ndarray, max_regions: int = 8) -> list:
    """
    Deterministically locates ink-bearing candidate text blocks on verified authentic documents
    so negative crops reflect genuine document typography rather than blank page margins.
    """
    h, w = img_gray.shape[:2]
    edges = cv2.Sobel(img_gray, cv2.CV_32F, 1, 0, ksize=3)
    edge_mag = np.abs(edges)

    candidates = []
    window_sizes = [(140, 48), (220, 64), (300, 84)]
    for win_w, win_h in window_sizes:
        win_w = min(win_w, max(64, w // 2))
        win_h = min(win_h, max(32, h // 8))
        step_y = max(40, win_h)
        step_x = max(72, win_w // 2)
        for y in range(24, max(25, h - win_h - 24), step_y):
            for x in range(24, max(25, w - win_w - 24), step_x):
                patch = img_gray[y : y + win_h, x : x + win_w]
                epatch = edge_mag[y : y + win_h, x : x + win_w]
                ink_frac = float(np.mean(patch < 180))
                grad_mean = float(np.mean(epatch))
                if 0.03 <= ink_frac <= 0.45 and grad_mean >= 10.0:
                    candidates.append((grad_mean, x, y, win_w, win_h))

    candidates.sort(key=lambda item: item[0], reverse=True)
    selected = []
    for _, x, y, ww, hh in candidates:
        overlaps = any(
            abs(x - sx) < ww * 0.6 and abs(y - sy) < hh * 0.8
            for sx, sy, _, _ in selected
        )
        if not overlaps:
            selected.append((x, y, ww, hh))
        if len(selected) >= max_regions:
            break
    return selected


def build_text_region_dataset(dataset_root: Path) -> pd.DataFrame:
    images_dir = dataset_root / "images"
    annotations_dir = dataset_root / "annotations"

    by_doc = defaultdict(dict)
    for img_path in glob.glob(str(images_dir / "*.*")):
        stem = Path(img_path).stem
        parts = stem.rsplit("_", 1)
        if len(parts) == 2 and parts[1] in ("C0", "C2", "C4"):
            by_doc[parts[0]][parts[1]] = img_path

    records = []
    for doc_id in sorted(by_doc.keys()):
        tiers = by_doc[doc_id]
        if set(tiers.keys()) < {"C0", "C2", "C4"}:
            continue
        anno_path = annotations_dir / f"{doc_id}.json"
        if not anno_path.exists():
            continue
        with open(anno_path, "r", encoding="utf-8") as f:
            anno = json.load(f)

        is_authentic = bool(anno.get("is_authentic", False))
        regions = anno.get("regions", [])

        if is_authentic:
            # Sample authentic text crops deterministically from C0 coordinates and project cleanly to C2/C4
            c0_gray = cv2.imread(tiers["C0"], cv2.IMREAD_GRAYSCALE)
            if c0_gray is None:
                continue
            auth_boxes = sample_authentic_text_regions(c0_gray, max_regions=8)
            for idx_b, (x, y, w, h) in enumerate(auth_boxes):
                for tier in ("C0", "C2", "C4"):
                    records.append(
                        {
                            "doc_id": doc_id,
                            "tier": tier,
                            "image_path": tiers[tier],
                            "region_idx": idx_b + 1,
                            "x": int(x),
                            "y": int(y),
                            "w": int(w),
                            "h": int(h),
                            "label": 0,
                        }
                    )
        else:
            tr_boxes = [
                r
                for r in regions
                if "text_replace" in r.get("tamper_types", [])
                and int(r.get("w", 0)) >= 12
                and int(r.get("h", 0)) >= 10
            ]
            if not tr_boxes:
                continue
            # Cap regions per tampered doc to keep per-document representation balanced (max 8 per doc)
            for idx_r, r in enumerate(tr_boxes[:8]):
                for tier in ("C0", "C2", "C4"):
                    records.append(
                        {
                            "doc_id": doc_id,
                            "tier": tier,
                            "image_path": tiers[tier],
                            "region_idx": int(r.get("region_id", idx_r + 1)),
                            "x": int(r["x"]),
                            "y": int(r["y"]),
                            "w": int(r["w"]),
                            "h": int(r["h"]),
                            "label": 1,
                        }
                    )

    return pd.DataFrame(records)


def assign_document_splits(df: pd.DataFrame, seed: int = SEED) -> pd.DataFrame:
    doc_meta = df[["doc_id", "label"]].drop_duplicates().sort_values("doc_id")
    train_ids, temp_ids = train_test_split(
        doc_meta["doc_id"].values,
        test_size=0.30,
        random_state=seed,
        stratify=doc_meta["label"].values,
    )
    temp_meta = doc_meta[doc_meta["doc_id"].isin(temp_ids)]
    val_ids, test_ids = train_test_split(
        temp_meta["doc_id"].values,
        test_size=0.50,
        random_state=seed,
        stratify=temp_meta["label"].values,
    )
    split_map = {d: "train" for d in train_ids}
    split_map.update({d: "val" for d in val_ids})
    split_map.update({d: "test" for d in test_ids})
    out = df.copy()
    out["split"] = out["doc_id"].map(split_map)
    return out


def compute_image_forensic_maps(image_path: str) -> dict:
    img_bgr = cv2.imread(image_path, cv2.IMREAD_COLOR)
    if img_bgr is None:
        raise ValueError(f"Cannot decode {image_path}")
    ok90, enc90 = cv2.imencode(".jpg", img_bgr, [int(cv2.IMWRITE_JPEG_QUALITY), 90])
    dec90 = cv2.imdecode(enc90, cv2.IMREAD_COLOR).astype(np.float32)
    ela_map = np.mean(np.abs(img_bgr.astype(np.float32) - dec90), axis=2)

    gray = cv2.cvtColor(img_bgr, cv2.COLOR_BGR2GRAY).astype(np.float32)
    hp_kernel = np.array(
        [[-1, 2, -1], [2, -4, 2], [-1, 2, -1]], dtype=np.float32
    ) / 4.0
    noise_map = cv2.filter2D(gray, -1, hp_kernel)
    lap_map = cv2.Laplacian(gray, cv2.CV_32F)
    gx = cv2.Sobel(gray, cv2.CV_32F, 1, 0, ksize=3)
    gy = cv2.Sobel(gray, cv2.CV_32F, 0, 1, ksize=3)
    sobel_map = np.sqrt(gx * gx + gy * gy)
    ycrcb = cv2.cvtColor(img_bgr, cv2.COLOR_BGR2YCrCb).astype(np.float32)
    return {
        "gray": gray,
        "ela": ela_map,
        "noise": noise_map,
        "lap": lap_map,
        "sobel": sobel_map,
        "cr": ycrcb[:, :, 1],
    }


def extract_region_text_features(maps: dict, x: int, y: int, w: int, h: int) -> np.ndarray:
    img_h, img_w = maps["gray"].shape[:2]
    x0 = max(0, min(img_w - 4, x))
    y0 = max(0, min(img_h - 4, y))
    x1 = max(x0 + 4, min(img_w, x + w))
    y1 = max(y0 + 4, min(img_h, y + h))

    pad = 16
    bx0, by0 = max(0, x0 - pad), max(0, y0 - pad)
    bx1, by1 = min(img_w, x1 + pad), min(img_h, y1 + pad)

    mask = np.ones((by1 - by0, bx1 - bx0), dtype=bool)
    mask[y0 - by0 : y1 - by0, x0 - bx0 : x1 - bx0] = False

    def split_interior_border(arr):
        interior = arr[y0:y1, x0:x1]
        outer = arr[by0:by1, bx0:bx1]
        border = outer[mask] if np.any(mask) else interior.ravel()
        return interior, border

    ela_in, ela_bd = split_interior_border(maps["ela"])
    noise_in, noise_bd = split_interior_border(maps["noise"])
    lap_in, lap_bd = split_interior_border(maps["lap"])
    sobel_in, _ = split_interior_border(maps["sobel"])
    gray_in, gray_bd = split_interior_border(maps["gray"])
    cr_in, cr_bd = split_interior_border(maps["cr"])

    ela_in_m = float(np.mean(ela_in))
    ela_bd_m = float(np.mean(ela_bd))
    ela_ratio = float(ela_in_m / (ela_bd_m + 1e-4))
    ela_p95 = float(np.percentile(ela_in, 95))

    noise_in_s = float(np.std(noise_in))
    noise_bd_s = float(np.std(noise_bd))
    noise_ratio = float(noise_in_s / (noise_bd_s + 1e-4))
    if noise_in_s > 1e-6:
        n_norm = (noise_in - float(np.mean(noise_in))) / noise_in_s
        noise_kurt = float(np.clip(np.mean(n_norm ** 4) - 3.0, -10.0, 200.0))
    else:
        noise_kurt = 0.0

    lap_in_v = float(np.var(lap_in))
    lap_bd_v = float(np.var(lap_bd))
    lap_ratio = float(lap_in_v / (lap_bd_v + 1e-4))
    sobel_p95 = float(np.percentile(sobel_in, 95))

    # Ink ratio & row/col text baseline projection statistics
    ink_mask = gray_in < np.percentile(gray_in, 35)
    ink_ratio = float(np.mean(gray_in < 170))
    row_proj = np.mean(ink_mask, axis=1)
    col_proj = np.mean(ink_mask, axis=0)
    row_cv = float(np.std(row_proj) / (np.mean(row_proj) + 1e-4))
    col_cv = float(np.std(col_proj) / (np.mean(col_proj) + 1e-4))

    bg_gap = float(abs(np.percentile(gray_in, 85) - np.percentile(gray_bd, 85)))
    chroma_gap = float(abs(np.mean(cr_in) - np.mean(cr_bd)))

    vec = np.array(
        [
            ela_in_m,
            ela_bd_m,
            ela_ratio,
            ela_p95,
            noise_in_s,
            noise_bd_s,
            noise_ratio,
            noise_kurt,
            lap_in_v,
            lap_bd_v,
            lap_ratio,
            sobel_p95,
            ink_ratio,
            row_cv,
            col_cv,
            bg_gap,
            chroma_gap,
        ],
        dtype=np.float64,
    )
    return np.nan_to_num(vec, nan=0.0, posinf=0.0, neginf=0.0)


def compute_metrics_block(y_true: np.ndarray, y_prob: np.ndarray, threshold: float = 0.5) -> dict:
    y_pred = (y_prob >= threshold).astype(int)
    cm = confusion_matrix(y_true, y_pred, labels=[0, 1])
    tn, fp, fn, tp = [int(x) for x in cm.ravel()]
    fpr = float(fp / (fp + tn)) if (fp + tn) > 0 else 0.0
    fnr = float(fn / (fn + tp)) if (fn + tp) > 0 else 0.0
    auc = float(roc_auc_score(y_true, y_prob)) if len(np.unique(y_true)) == 2 else None
    return {
        "n_regions": int(len(y_true)),
        "positives": int(np.sum(y_true == 1)),
        "negatives": int(np.sum(y_true == 0)),
        "accuracy": round(float(accuracy_score(y_true, y_pred)), 4),
        "precision": round(float(precision_score(y_true, y_pred, zero_division=0)), 4),
        "recall": round(float(recall_score(y_true, y_pred, zero_division=0)), 4),
        "f1_score": round(float(f1_score(y_true, y_pred, zero_division=0)), 4),
        "fpr": round(fpr, 4),
        "fnr": round(fnr, 4),
        "roc_auc": round(auc, 4) if auc is not None else None,
        "confusion_matrix": {"tn": tn, "fp": fp, "fn": fn, "tp": tp},
        "threshold": round(float(threshold), 4),
    }


def main():
    set_deterministic(SEED)
    repo_root = Path(__file__).resolve().parents[2]
    dataset_root = repo_root / "ml-prototype" / "data" / "kriyam-tamperflow"
    output_dir = repo_root / "ml-prototype" / "outputs" / "text_tamper_v1"
    output_dir.mkdir(parents=True, exist_ok=True)

    print("[Track B] Building region-level text_replace vs authentic dataset...")
    df = build_text_region_dataset(dataset_root)
    if df.empty:
        raise RuntimeError("No text_replace or authentic text regions found.")

    df = assign_document_splits(df, seed=SEED)
    train_docs = set(df[df["split"] == "train"]["doc_id"])
    val_docs = set(df[df["split"] == "val"]["doc_id"])
    test_docs = set(df[df["split"] == "test"]["doc_id"])
    assert len(train_docs & val_docs) == 0
    assert len(train_docs & test_docs) == 0
    assert len(val_docs & test_docs) == 0

    print(
        f"[Track B] Total regions={len(df)} (unique source docs={df['doc_id'].nunique()}): "
        f"train={len(train_docs)} docs, val={len(val_docs)} docs, test={len(test_docs)} docs"
    )

    # Cache per-image forensic maps so each image is decoded only once
    map_cache = {}
    feats = []
    total_regions = len(df)
    for i, (_, row) in enumerate(df.iterrows(), 1):
        ipath = row["image_path"]
        if ipath not in map_cache:
            if len(map_cache) >= 6:
                map_cache.clear()
            map_cache[ipath] = compute_image_forensic_maps(ipath)
        feats.append(
            extract_region_text_features(
                map_cache[ipath], row["x"], row["y"], row["w"], row["h"]
            )
        )
        if i % 250 == 0 or i == total_regions:
            print(f"  [Track B] Region feature extraction progress: {i}/{total_regions}", flush=True)
    map_cache.clear()

    X_all = np.vstack(feats)
    y_all = df["label"].values.astype(int)

    train_mask = (df["split"] == "train").values
    val_mask = (df["split"] == "val").values
    test_mask = (df["split"] == "test").values

    X_train, y_train = X_all[train_mask], y_all[train_mask]
    X_val, y_val = X_all[val_mask], y_all[val_mask]
    X_test, y_test = X_all[test_mask], y_all[test_mask]

    candidates = {
        "random_forest_balanced": RandomForestClassifier(
            n_estimators=200,
            max_depth=8,
            min_samples_leaf=3,
            class_weight="balanced_subsample",
            random_state=SEED,
            n_jobs=2,
        ),
        "gradient_boosting": GradientBoostingClassifier(
            n_estimators=150,
            max_depth=3,
            learning_rate=0.05,
            random_state=SEED,
        ),
        "logistic_regression_balanced": Pipeline(
            [
                ("scaler", StandardScaler()),
                (
                    "clf",
                    LogisticRegression(
                        C=0.5,
                        class_weight="balanced",
                        max_iter=1000,
                        random_state=SEED,
                    ),
                ),
            ]
        ),
    }

    best_name = None
    best_model = None
    best_val_auc = -1.0
    val_leaderboard = {}

    for name, clf in candidates.items():
        clf.fit(X_train, y_train)
        val_probs = clf.predict_proba(X_val)[:, 1]
        val_metrics = compute_metrics_block(y_val, val_probs, threshold=0.5)
        val_leaderboard[name] = val_metrics
        auc = val_metrics["roc_auc"] or 0.0
        print(f"  [Val] {name}: AUC={auc:.4f}, F1={val_metrics['f1_score']:.4f}, FPR={val_metrics['fpr']:.4f}")
        if auc > best_val_auc:
            best_val_auc = auc
            best_name = name
            best_model = clf

    val_probs = best_model.predict_proba(X_val)[:, 1]
    best_thresh = 0.5
    best_val_f1 = -1.0
    for thr in np.linspace(0.25, 0.80, 23):
        score_f1 = f1_score(y_val, (val_probs >= thr).astype(int), zero_division=0)
        if score_f1 > best_val_f1:
            best_val_f1 = score_f1
            best_thresh = float(thr)

    test_probs = best_model.predict_proba(X_test)[:, 1]
    test_overall = compute_metrics_block(y_test, test_probs, threshold=best_thresh)

    test_df = df[test_mask].copy().reset_index(drop=True)
    test_df["prob"] = test_probs
    per_tier = {}
    for tier in ("C0", "C2", "C4"):
        sub = test_df[test_df["tier"] == tier]
        per_tier[tier] = compute_metrics_block(
            sub["label"].values.astype(int),
            sub["prob"].values,
            threshold=best_thresh,
        )

    model_bundle = {
        "model": best_model,
        "model_name": MODEL_NAME,
        "model_version": MODEL_VERSION,
        "selected_architecture": best_name,
        "feature_names": TEXT_FEATURE_NAMES,
        "decision_threshold": best_thresh,
        "license": LICENSE_SPDX,
        "usage_policy": "RESEARCH_ONLY_NON_COMMERCIAL",
        "trained_at_utc": datetime.now(timezone.utc).isoformat(),
        "seed": SEED,
    }
    model_path = output_dir / "model.joblib"
    joblib.dump(model_bundle, model_path)
    model_sha256 = compute_sha256(str(model_path))

    dataset_manifest = {
        "dataset": "kriyam-ai/kriyam-tamperflow (text_replace vs authentic region subset)",
        "license": LICENSE_SPDX,
        "doctamper_availability": "NOT_AVAILABLE_LOCALLY",
        "unique_source_docs": int(df["doc_id"].nunique()),
        "total_region_crops": int(len(df)),
        "class_balance_regions": {
            "authentic_text_crops": int((df["label"] == 0).sum()),
            "text_replace_tampered_crops": int((df["label"] == 1).sum()),
        },
        "splits_docs": {
            "train": len(train_docs),
            "val": len(val_docs),
            "test": len(test_docs),
        },
        "split_methodology": "Stratified group split by doc_id (70/15/15); all C0/C2/C4 variants and regions per source doc kept together.",
    }

    eval_report = {
        "model_name": MODEL_NAME,
        "model_version": MODEL_VERSION,
        "selected_architecture": best_name,
        "artifact_sha256": model_sha256,
        "dataset_license": LICENSE_SPDX,
        "seed": SEED,
        "validation_leaderboard": val_leaderboard,
        "test_overall": test_overall,
        "test_per_compression_tier": per_tier,
        "non_production_disclaimer": (
            "Trained on CC BY-NC 4.0 Kriyam TamperFlow text_replace vs authentic text crops. "
            "DocTamper is not locally available. Metrics reflect research crop screening only, NOT real FDR forgery detection."
        ),
    }

    feature_config = {
        "feature_names": TEXT_FEATURE_NAMES,
        "num_features": len(TEXT_FEATURE_NAMES),
        "border_ring_pad_px": 16,
    }

    model_card = {
        "model_name": MODEL_NAME,
        "model_version": MODEL_VERSION,
        "license": LICENSE_SPDX,
        "status": "TRAINED_EVALUATED_RESEARCH_ONLY_UNINTEGRATED",
        "intended_use": "Non-commercial research screening of suspicious localized text-replacement regions.",
        "known_limitations": [
            "Negative authentic crops are sampled via ink/gradient heuristics from 25 authentic Kriyam documents, whereas positive crops come from 53 text_replace documents — potential domain/crop-shape bias exists.",
            "DocTamper dataset is unavailable locally; cross-dataset generalization has not been tested.",
            "CC BY-NC 4.0 forbids commercial production deployment without separate licensing.",
        ],
    }

    with open(output_dir / "dataset_manifest.json", "w", encoding="utf-8") as f:
        json.dump(dataset_manifest, f, indent=2)
    with open(output_dir / "evaluation_report.json", "w", encoding="utf-8") as f:
        json.dump(eval_report, f, indent=2)
    with open(output_dir / "feature_config.json", "w", encoding="utf-8") as f:
        json.dump(feature_config, f, indent=2)
    with open(output_dir / "model_card.json", "w", encoding="utf-8") as f:
        json.dump(model_card, f, indent=2)

    print(f"[Track B] Saved artifacts to {output_dir} (sha256={model_sha256[:12]}...)")
    print(f"[Track B] Test Results ({best_name}): {json.dumps(test_overall)}")
    print(f"[Track B] Per-Tier Test AUC/F1: C0={per_tier['C0']['roc_auc']}/{per_tier['C0']['f1_score']}, C2={per_tier['C2']['roc_auc']}/{per_tier['C2']['f1_score']}, C4={per_tier['C4']['roc_auc']}/{per_tier['C4']['f1_score']}")


if __name__ == "__main__":
    main()
