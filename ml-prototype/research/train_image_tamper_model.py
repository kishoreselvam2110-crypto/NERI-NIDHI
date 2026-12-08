"""
FDR Guardian AI — Phase 06 Research Track A: Image Manipulation Screening Model
Dataset: Kriyam TamperFlow (CC BY-NC 4.0 — Academic / Non-Commercial Research Only)

Methodology:
- Strict document-level stratified split (70% train / 15% val / 15% test) by doc_id.
  All 3 compression tiers (C0, C2, C4) of each source document are kept in the same split
  to guarantee zero cross-tier leakage.
- Extracts 24 interpretable spatial, frequency (FFT/DCT), noise-residual (SRM-like high-pass),
  and multi-quality Error Level Analysis (ELA) features on CPU without external weight downloads.
- Saves gitignored model artifact, dataset manifest, feature configuration, model card, and
  per-condition evaluation metrics under ml-prototype/outputs/image_tamper_v1/.
"""

import os
import sys
import json
import glob
import hashlib
import random
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from collections import defaultdict
from datetime import datetime, timezone

import cv2
import joblib
import numpy as np
import pandas as pd
from scipy.stats import kurtosis, skew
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
MODEL_NAME = "kriyam_img_tamper_screener"
MODEL_VERSION = "1.0.0-research"
LICENSE_SPDX = "CC-BY-NC-4.0"

FEATURE_NAMES = [
    "ela90_mean",
    "ela90_std",
    "ela90_p95",
    "ela90_p99",
    "ela90_max",
    "ela90_high_ratio",
    "ela75_mean",
    "ela75_std",
    "ela90_tile_mean_std",
    "ela90_tile_max_min_gap",
    "ela90_tile_p95_med_ratio",
    "noise_hp_std",
    "noise_hp_kurtosis",
    "noise_hp_skew",
    "noise_tile_cv",
    "jpeg_block_boundary_ratio",
    "fft_high_freq_ratio",
    "fft_mid_freq_ratio",
    "laplacian_var",
    "sobel_p95",
    "chroma_cb_std",
    "chroma_cr_std",
    "aspect_ratio",
    "edge_density",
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


def discover_kriyam_triplets(dataset_root: Path):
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
        label = 0 if is_authentic else 1
        regions = anno.get("regions", [])
        tamper_types = sorted(
            {t for r in regions for t in r.get("tamper_types", [])}
        )
        primary_tamper = tamper_types[0] if tamper_types else "none"
        for tier in ("C0", "C2", "C4"):
            records.append(
                {
                    "doc_id": doc_id,
                    "tier": tier,
                    "image_path": tiers[tier],
                    "label": label,
                    "is_authentic": is_authentic,
                    "num_regions": len(regions),
                    "tamper_types": ",".join(tamper_types) if tamper_types else "none",
                    "primary_tamper": primary_tamper,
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
    split_map = {}
    for d in train_ids:
        split_map[d] = "train"
    for d in val_ids:
        split_map[d] = "val"
    for d in test_ids:
        split_map[d] = "test"
    out = df.copy()
    out["split"] = out["doc_id"].map(split_map)
    return out


def extract_image_forensic_features(image_path: str, max_dim: int = 512) -> np.ndarray:
    img_bgr = cv2.imread(image_path, cv2.IMREAD_COLOR)
    if img_bgr is None:
        raise ValueError(f"Unable to decode image: {image_path}")

    orig_h, orig_w = img_bgr.shape[:2]
    aspect_ratio = float(orig_w) / float(max(orig_h, 1))

    # Deterministic downscale preserving aspect ratio so CPU runtime stays bounded
    scale = min(1.0, float(max_dim) / float(max(orig_h, orig_w)))
    if scale < 1.0:
        new_w = max(64, int(round(orig_w * scale)))
        new_h = max(64, int(round(orig_h * scale)))
        img_bgr = cv2.resize(img_bgr, (new_w, new_h), interpolation=cv2.INTER_AREA)

    h, w = img_bgr.shape[:2]
    gray = cv2.cvtColor(img_bgr, cv2.COLOR_BGR2GRAY).astype(np.float32)

    # 1. Dual-quality Error Level Analysis (Q=90 and Q=75)
    ok90, enc90 = cv2.imencode(".jpg", img_bgr, [int(cv2.IMWRITE_JPEG_QUALITY), 90])
    ok75, enc75 = cv2.imencode(".jpg", img_bgr, [int(cv2.IMWRITE_JPEG_QUALITY), 75])
    if not ok90 or not ok75:
        raise RuntimeError(f"JPEG recompression failed for {image_path}")
    dec90 = cv2.imdecode(enc90, cv2.IMREAD_COLOR).astype(np.float32)
    dec75 = cv2.imdecode(enc75, cv2.IMREAD_COLOR).astype(np.float32)
    orig_f = img_bgr.astype(np.float32)

    diff90 = np.mean(np.abs(orig_f - dec90), axis=2)
    diff75 = np.mean(np.abs(orig_f - dec75), axis=2)

    ela90_mean = float(np.mean(diff90))
    ela90_std = float(np.std(diff90))
    ela90_p95 = float(np.percentile(diff90, 95))
    ela90_p99 = float(np.percentile(diff90, 99))
    ela90_max = float(np.max(diff90))
    ela90_high_ratio = float(np.mean(diff90 > max(4.0, ela90_mean + 2.0 * ela90_std)))

    ela75_mean = float(np.mean(diff75))
    ela75_std = float(np.std(diff75))

    # 2. Spatial 8x8 tile ELA disparity (captures localized manipulation vs global re-save)
    tile_means = []
    th, tw = max(8, h // 8), max(8, w // 8)
    for r in range(8):
        for c in range(8):
            y0, y1 = r * th, min(h, (r + 1) * th)
            x0, x1 = c * tw, min(w, (c + 1) * tw)
            if y1 > y0 and x1 > x0:
                tile_means.append(float(np.mean(diff90[y0:y1, x0:x1])))
    tile_arr = np.array(tile_means, dtype=np.float32) if tile_means else np.array([0.0], dtype=np.float32)
    ela90_tile_mean_std = float(np.std(tile_arr))
    ela90_tile_max_min_gap = float(np.max(tile_arr) - np.min(tile_arr))
    med_tile = float(np.median(tile_arr))
    ela90_tile_p95_med_ratio = float(np.percentile(tile_arr, 95) / (med_tile + 1e-4))

    # 3. SRM-like high-pass residual noise statistics across tiles
    hp_kernel = np.array(
        [
            [-1, 2, -2, 2, -1],
            [2, -6, 8, -6, 2],
            [-2, 8, -12, 8, -2],
            [2, -6, 8, -6, 2],
            [-1, 2, -2, 2, -1],
        ],
        dtype=np.float32,
    ) / 12.0
    noise_res = cv2.filter2D(gray, -1, hp_kernel)
    noise_flat = noise_res.ravel()
    noise_mean = float(np.mean(noise_flat))
    noise_centered = noise_flat - noise_mean
    noise_hp_std = float(np.std(noise_flat))
    if noise_hp_std > 1e-6:
        norm_res = noise_centered / noise_hp_std
        noise_hp_kurtosis = float(np.clip(np.mean(norm_res ** 4) - 3.0, -10.0, 200.0))
        noise_hp_skew = float(np.clip(np.mean(norm_res ** 3), -10.0, 10.0))
    else:
        noise_hp_kurtosis = 0.0
        noise_hp_skew = 0.0

    noise_tile_stds = []
    for r in range(8):
        for c in range(8):
            y0, y1 = r * th, min(h, (r + 1) * th)
            x0, x1 = c * tw, min(w, (c + 1) * tw)
            if y1 > y0 and x1 > x0:
                noise_tile_stds.append(float(np.std(noise_res[y0:y1, x0:x1])))
    nt_arr = np.array(noise_tile_stds, dtype=np.float32)
    noise_tile_cv = float(np.std(nt_arr) / (np.mean(nt_arr) + 1e-4))

    # 4. 8x8 JPEG block-boundary discontinuity ratio
    h_diff = np.abs(gray[:, 1:] - gray[:, :-1])
    v_diff = np.abs(gray[1:, :] - gray[:-1, :])
    bx = np.arange(1, w) % 8 == 0
    by = np.arange(1, h) % 8 == 0
    b_energy = (float(np.mean(h_diff[:, bx])) if np.any(bx) else 0.0) + (float(np.mean(v_diff[by, :])) if np.any(by) else 0.0)
    nb_energy = (float(np.mean(h_diff[:, ~bx])) if np.any(~bx) else 1e-4) + (float(np.mean(v_diff[~by, :])) if np.any(~by) else 1e-4)
    jpeg_block_boundary_ratio = float(b_energy / (nb_energy + 1e-4))

    # 5. Radial FFT spectral energy bands on fixed power-of-two 256x256 grid (fast Radix-2 FFT)
    gray_fft = cv2.resize(gray, (256, 256), interpolation=cv2.INTER_AREA)
    fh, fw = 256, 256
    fft_shift = np.fft.fftshift(np.fft.fft2(gray_fft - np.mean(gray_fft)))
    mag = np.log1p(np.abs(fft_shift))
    cy, cx = fh // 2, fw // 2
    yy, xx = np.ogrid[:fh, :fw]
    radius = np.sqrt((yy - cy) ** 2 + (xx - cx) ** 2) / max(1.0, np.hypot(cy, cx))
    total_mag = float(np.sum(mag) + 1e-6)
    fft_high_freq_ratio = float(np.sum(mag[radius >= 0.55]) / total_mag)
    fft_mid_freq_ratio = float(np.sum(mag[(radius >= 0.20) & (radius < 0.55)]) / total_mag)

    # 6. Edge / sharpness / chrominance features
    lap = cv2.Laplacian(gray, cv2.CV_32F)
    laplacian_var = float(np.var(lap))
    gx = cv2.Sobel(gray, cv2.CV_32F, 1, 0, ksize=3)
    gy = cv2.Sobel(gray, cv2.CV_32F, 0, 1, ksize=3)
    gmag = np.sqrt(gx * gx + gy * gy)
    sobel_p95 = float(np.percentile(gmag, 95))
    edge_density = float(np.mean(gmag > 25.0))

    ycrcb = cv2.cvtColor(img_bgr, cv2.COLOR_BGR2YCrCb).astype(np.float32)
    chroma_cr_std = float(np.std(ycrcb[:, :, 1]))
    chroma_cb_std = float(np.std(ycrcb[:, :, 2]))

    vec = np.array(
        [
            ela90_mean,
            ela90_std,
            ela90_p95,
            ela90_p99,
            ela90_max,
            ela90_high_ratio,
            ela75_mean,
            ela75_std,
            ela90_tile_mean_std,
            ela90_tile_max_min_gap,
            ela90_tile_p95_med_ratio,
            noise_hp_std,
            noise_hp_kurtosis,
            noise_hp_skew,
            noise_tile_cv,
            jpeg_block_boundary_ratio,
            fft_high_freq_ratio,
            fft_mid_freq_ratio,
            laplacian_var,
            sobel_p95,
            chroma_cb_std,
            chroma_cr_std,
            aspect_ratio,
            edge_density,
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
        "n_samples": int(len(y_true)),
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
    output_dir = repo_root / "ml-prototype" / "outputs" / "image_tamper_v1"
    output_dir.mkdir(parents=True, exist_ok=True)

    print(f"[Track A] Scanning Kriyam TamperFlow dataset at {dataset_root} ...")
    df = discover_kriyam_triplets(dataset_root)
    if df.empty:
        raise RuntimeError("No complete Kriyam TamperFlow triplets found on disk.")

    df = assign_document_splits(df, seed=SEED)

    # Verify zero document-level leakage
    train_docs = set(df[df["split"] == "train"]["doc_id"])
    val_docs = set(df[df["split"] == "val"]["doc_id"])
    test_docs = set(df[df["split"] == "test"]["doc_id"])
    assert len(train_docs & val_docs) == 0
    assert len(train_docs & test_docs) == 0
    assert len(val_docs & test_docs) == 0

    print(
        f"[Track A] Total images={len(df)} (unique docs={df['doc_id'].nunique()}): "
        f"train={len(train_docs)} docs, val={len(val_docs)} docs, test={len(test_docs)} docs"
    )
    print("[Track A] Extracting 24 spatial/ELA/SRM/FFT forensic features...")

    paths = df["image_path"].tolist()
    total_imgs = len(paths)
    feats = [None] * total_imgs
    with ThreadPoolExecutor(max_workers=4) as pool:
        for i, vec in enumerate(pool.map(extract_image_forensic_features, paths), 1):
            feats[i - 1] = vec
            if i % 150 == 0 or i == total_imgs:
                print(f"  [Track A] Feature extraction progress: {i}/{total_imgs}", flush=True)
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

    # Select threshold on validation split maximizing F1 cleanly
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

    # Per-compression-tier evaluation on held-out test set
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

    auc_c0 = per_tier["C0"]["roc_auc"] or 0.0
    auc_c4 = per_tier["C4"]["roc_auc"] or 0.0
    compression_robustness = round(1.0 - (auc_c0 - auc_c4) / auc_c0, 4) if auc_c0 > 0 else None

    # Per-tamper-type detection recall on tampered test documents
    per_tamper_recall = {}
    for ttype in ("inpaint", "splice", "text_replace", "copy_move"):
        sub = test_df[(test_df["label"] == 1) & (test_df["tamper_types"].str.contains(ttype))]
        if len(sub) > 0:
            preds = (sub["prob"].values >= best_thresh).astype(int)
            per_tamper_recall[ttype] = {
                "n_images": int(len(sub)),
                "recall": round(float(np.mean(preds == 1)), 4),
            }

    model_bundle = {
        "model": best_model,
        "model_name": MODEL_NAME,
        "model_version": MODEL_VERSION,
        "selected_architecture": best_name,
        "feature_names": FEATURE_NAMES,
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
        "dataset": "kriyam-ai/kriyam-tamperflow",
        "license": LICENSE_SPDX,
        "total_complete_source_docs": int(df["doc_id"].nunique()),
        "total_images": int(len(df)),
        "class_balance_docs": {
            "authentic": int(df[["doc_id", "is_authentic"]].drop_duplicates()["is_authentic"].sum()),
            "tampered": int((~df[["doc_id", "is_authentic"]].drop_duplicates()["is_authentic"]).sum()),
        },
        "splits_docs": {
            "train": len(train_docs),
            "val": len(val_docs),
            "test": len(test_docs),
        },
        "split_methodology": "Stratified group split by doc_id (70/15/15); C0/C2/C4 variants kept together (0 leakage).",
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
        "compression_robustness_score": compression_robustness,
        "test_per_tamper_type_recall": per_tamper_recall,
        "non_production_disclaimer": (
            "Trained on CC BY-NC 4.0 Kriyam TamperFlow (general Indian documents, NOT Fixed Deposit Receipts). "
            "Metrics measure academic benchmark screening only; forbidden for commercial fraud adjudication."
        ),
    }

    feature_config = {
        "feature_names": FEATURE_NAMES,
        "num_features": len(FEATURE_NAMES),
        "max_image_dim_px": 512,
        "ela_qualities": [90, 75],
    }

    model_card = {
        "model_name": MODEL_NAME,
        "model_version": MODEL_VERSION,
        "license": LICENSE_SPDX,
        "status": "TRAINED_EVALUATED_RESEARCH_ONLY_UNINTEGRATED",
        "intended_use": "Non-commercial research benchmarking for pixel/compression manipulation screening.",
        "prohibited_uses": [
            "Commercial production deployment (CC BY-NC 4.0 prohibits commercial use without separate license)",
            "Automated FDR rejection, approval, release authorization, or legal forgery declaration",
        ],
        "known_limitations": [
            "Class imbalance in local Kriyam subset (25 authentic vs 275 tampered source documents -> only 3 authentic test docs = 9 authentic test images)",
            "Source dataset covers Indian IDs/invoices/medical bills, NOT authentic bank Fixed Deposit Receipts",
            "Trained without external pretrained ImageNet weights",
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

    print(f"[Track A] Saved artifacts to {output_dir} (sha256={model_sha256[:12]}...)")
    print(f"[Track A] Test Results ({best_name}): {json.dumps(test_overall)}")
    print(f"[Track A] Per-Tier Test AUC/F1: C0={per_tier['C0']['roc_auc']}/{per_tier['C0']['f1_score']}, C2={per_tier['C2']['roc_auc']}/{per_tier['C2']['f1_score']}, C4={per_tier['C4']['roc_auc']}/{per_tier['C4']['f1_score']}")


if __name__ == "__main__":
    main()
