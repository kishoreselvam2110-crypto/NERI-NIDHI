#!/usr/bin/env python3
"""
FDR Guardian AI - Master Manifest Builder & Leakage-Free Dataset Splitter
Phase 2: Secure Dataset Preparation & Baseline Evaluation
SIH Problem Statement: SIH26265

Validates all image crops and ground-truth transcriptions, enforces strict
provenance and duplicate checks, and partitions samples into Train (70%),
Validation (15%), and Test (15%) splits strictly at the source-document group level.
"""

import os
import sys
import json
import csv
import hashlib
import random
import shutil
import argparse
from pathlib import Path
from PIL import Image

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

def compute_sha256(filepath: Path) -> str:
    h = hashlib.sha256()
    with open(filepath, "rb") as f:
        while chunk := f.read(65536):
            h.update(chunk)
    return h.hexdigest()

def prepare_and_split_dataset(data_root: Path, seed: int = 42):
    line_images_dir = data_root / "line_images"
    annotations_dir = data_root / "annotations"
    manifests_dir = data_root / "manifests"
    manifests_dir.mkdir(parents=True, exist_ok=True)

    if not line_images_dir.exists():
        sys.stderr.write(f"[ERROR]: Line images directory does not exist: {line_images_dir}\n")
        sys.exit(1)

    print(f"\n[INFO]: Scanning line crops and annotations in: {line_images_dir}")

    valid_samples = []
    rejected_samples = []
    seen_sample_ids = set()
    seen_hashes = {}

    # Gather all image files
    image_files = sorted(list(line_images_dir.glob("*.png")) + list(line_images_dir.glob("*.jpg")) + list(line_images_dir.glob("*.jpeg")))
    print(f"[INFO]: Found {len(image_files)} raw image files to validate.")

    for img_path in image_files:
        stem = img_path.stem
        meta_path = line_images_dir / f"{stem}.meta.json"
        gt_path = line_images_dir / f"{stem}.gt.txt"

        # Check manual annotation override in annotations/
        manual_annot_path = annotations_dir / f"{stem}.json"
        if manual_annot_path.exists():
            meta_path = manual_annot_path

        # Validation Rule 1: Ground truth file must exist
        gt_text = ""
        if gt_path.exists():
            try:
                with open(gt_path, "r", encoding="utf-8") as f:
                    gt_text = f.read().strip()
            except Exception as e:
                rejected_samples.append({
                    "sample_id": stem,
                    "file": str(img_path),
                    "reason": f"Ground-truth file not readable UTF-8: {e}"
                })
                continue
        elif meta_path.exists():
            try:
                with open(meta_path, "r", encoding="utf-8") as f:
                    m = json.load(f)
                    gt_text = m.get("ground_truth_text", "").strip()
            except Exception:
                pass

        if not gt_text:
            rejected_samples.append({
                "sample_id": stem,
                "file": str(img_path),
                "reason": "Missing or empty ground-truth text (.gt.txt)."
            })
            continue

        # Validation Rule 2: Image readable and valid format
        try:
            with Image.open(img_path) as im:
                im_w, im_h = im.size
                im_format = im.format
        except Exception as e:
            rejected_samples.append({
                "sample_id": stem,
                "file": str(img_path),
                "reason": f"Image file corrupted or invalid format: {e}"
            })
            continue

        if im_format not in ["PNG", "JPEG"]:
            rejected_samples.append({
                "sample_id": stem,
                "file": str(img_path),
                "reason": f"Unsupported image format ({im_format}). Only PNG and JPEG allowed."
            })
            continue

        # Load or reconstruct metadata
        metadata = {}
        if meta_path.exists():
            try:
                with open(meta_path, "r", encoding="utf-8") as f:
                    metadata = json.load(f)
            except Exception as e:
                rejected_samples.append({
                    "sample_id": stem,
                    "file": str(img_path),
                    "reason": f"Corrupt sidecar metadata JSON: {e}"
                })
                continue

        sample_id = metadata.get("sample_id", stem)
        doc_id = metadata.get("document_id", f"doc_{stem.split('_')[0]}")
        source_group_id = metadata.get("source_group_id", doc_id)
        field_category = metadata.get("field_category", "GENERAL_TEXT")
        provenance = metadata.get("provenance_category", "SYNTHETIC_GENERATED")
        quality = metadata.get("image_quality_category", "CLEAN_SCAN_300DPI")
        status = metadata.get("validation_status", "VERIFIED_SYNTHETIC")
        script = metadata.get("script", "LATIN_ENGLISH")

        # Validation Rule 3: Provenance category must be valid
        allowed_provenances = ["GENUINE_AUTHORIZED", "REDACTED_RESEARCH", "SYNTHETIC_GENERATED"]
        if provenance not in allowed_provenances:
            rejected_samples.append({
                "sample_id": sample_id,
                "file": str(img_path),
                "reason": f"Unknown provenance category: '{provenance}'"
            })
            continue

        # Validation Rule 4: Real documents must have human validation
        if provenance in ["GENUINE_AUTHORIZED", "REDACTED_RESEARCH"] and status not in ["HUMAN_VERIFIED", "GOLD_STANDARD"]:
            rejected_samples.append({
                "sample_id": sample_id,
                "file": str(img_path),
                "reason": f"Non-synthetic sample has unverified annotation status: '{status}'"
            })
            continue

        # Validation Rule 5: Duplicate Sample ID detection
        if sample_id in seen_sample_ids:
            rejected_samples.append({
                "sample_id": sample_id,
                "file": str(img_path),
                "reason": f"Duplicate sample ID detected: '{sample_id}'"
            })
            continue
        seen_sample_ids.add(sample_id)

        # Validation Rule 6: Duplicate Image Detection via SHA-256
        file_hash = compute_sha256(img_path)
        if file_hash in seen_hashes:
            rejected_samples.append({
                "sample_id": sample_id,
                "file": str(img_path),
                "reason": f"Exact duplicate image content (matches {seen_hashes[file_hash]})"
            })
            continue
        seen_hashes[file_hash] = sample_id

        # Passed all validation checks
        record = {
            "sample_id": sample_id,
            "image_filename": img_path.name,
            "image_path": str(img_path.relative_to(data_root)).replace("\\", "/"),
            "ground_truth_text": gt_text,
            "document_id": doc_id,
            "source_group_id": source_group_id,
            "page_number": metadata.get("page_number", 1),
            "crop_coordinates": metadata.get("crop_coordinates", {"x0": 0, "y0": 0, "x1": im_w, "y1": im_h}),
            "image_dimensions": {"width": im_w, "height": im_h, "channels": 3},
            "field_category": field_category,
            "provenance_category": provenance,
            "image_quality_category": quality,
            "script": script,
            "annotation_status": status,
            "file_sha256": file_hash
        }
        valid_samples.append(record)

    print(f"[INFO]: Validation complete.")
    print(f"[INFO]: Valid Samples   : {len(valid_samples)}")
    print(f"[INFO]: Rejected Samples: {len(rejected_samples)}")

    # Leakage-Free Dataset Splitting at source_group_id level
    group_map = {}
    for s in valid_samples:
        gid = s["source_group_id"]
        group_map.setdefault(gid, []).append(s)

    unique_groups = sorted(list(group_map.keys()))
    rng = random.Random(seed)
    rng.shuffle(unique_groups)

    n_groups = len(unique_groups)
    n_train = max(1, int(round(n_groups * 0.70)))
    n_val = max(1, int(round(n_groups * 0.15)))
    # Remainder goes to test
    train_groups = set(unique_groups[:n_train])
    val_groups = set(unique_groups[n_train:n_train + n_val])
    test_groups = set(unique_groups[n_train + n_val:])

    # Guarantee zero overlap
    assert not (train_groups & val_groups), "Data leakage between Train and Val!"
    assert not (train_groups & test_groups), "Data leakage between Train and Test!"
    assert not (val_groups & test_groups), "Data leakage between Val and Test!"

    train_samples = []
    val_samples = []
    test_samples = []

    for s in valid_samples:
        gid = s["source_group_id"]
        if gid in train_groups:
            s["split"] = "train"
            train_samples.append(s)
        elif gid in val_groups:
            s["split"] = "validation"
            val_samples.append(s)
        else:
            s["split"] = "test"
            test_samples.append(s)

    print(f"\n[INFO]: Dataset Partitioning Summary (Group-Level):")
    print(f"[INFO]: Total Source Groups : {n_groups}")
    print(f"[INFO]: Train Groups        : {len(train_groups)} -> {len(train_samples)} samples ({len(train_samples)/len(valid_samples)*100:.1f}%)")
    print(f"[INFO]: Validation Groups   : {len(val_groups)} -> {len(val_samples)} samples ({len(val_samples)/len(valid_samples)*100:.1f}%)")
    print(f"[INFO]: Test Groups         : {len(test_groups)} -> {len(test_samples)} samples ({len(test_samples)/len(valid_samples)*100:.1f}%)\n")

    # Populate split directories with copies/symlinks for downstream training pipelines
    for split_name, split_list in [("train", train_samples), ("validation", val_samples), ("test", test_samples)]:
        split_dir = data_root / split_name
        split_dir.mkdir(parents=True, exist_ok=True)
        for s in split_list:
            src_img = data_root / s["image_path"]
            dst_img = split_dir / s["image_filename"]
            dst_gt = split_dir / f"{Path(s['image_filename']).stem}.gt.txt"
            if src_img.exists() and not dst_img.exists():
                shutil.copy2(src_img, dst_img)
            with open(dst_gt, "w", encoding="utf-8") as f:
                f.write(s["ground_truth_text"])

    # Write Manifests
    def write_manifest_files(samples, base_name):
        json_path = manifests_dir / f"{base_name}.json"
        csv_path = manifests_dir / f"{base_name}.csv"

        with open(json_path, "w", encoding="utf-8") as f:
            json.dump(samples, f, indent=2)

        if samples:
            keys = [
                "sample_id", "split", "field_category", "ground_truth_text",
                "source_group_id", "document_id", "provenance_category",
                "image_quality_category", "image_path", "file_sha256"
            ]
            with open(csv_path, "w", encoding="utf-8", newline="") as f:
                writer = csv.DictWriter(f, fieldnames=keys, extrasaction="ignore")
                writer.writeheader()
                writer.writerows(samples)

    write_manifest_files(valid_samples, "master_manifest")
    write_manifest_files(train_samples, "train_manifest")
    write_manifest_files(val_samples, "val_manifest")
    write_manifest_files(test_samples, "test_manifest")

    # Write Rejection Report
    with open(manifests_dir / "rejection_report.json", "w", encoding="utf-8") as f:
        json.dump(rejected_samples, f, indent=2)

    # Write Summary Telemetry JSON
    summary = {
        "total_raw_scanned": len(image_files),
        "total_valid_samples": len(valid_samples),
        "total_rejected_samples": len(rejected_samples),
        "source_groups_count": n_groups,
        "splits": {
            "train": {"groups": len(train_groups), "samples": len(train_samples)},
            "validation": {"groups": len(val_groups), "samples": len(val_samples)},
            "test": {"groups": len(test_groups), "samples": len(test_samples)}
        },
        "provenance_distribution": {
            "GENUINE_AUTHORIZED": sum(1 for s in valid_samples if s["provenance_category"] == "GENUINE_AUTHORIZED"),
            "REDACTED_RESEARCH": sum(1 for s in valid_samples if s["provenance_category"] == "REDACTED_RESEARCH"),
            "SYNTHETIC_GENERATED": sum(1 for s in valid_samples if s["provenance_category"] == "SYNTHETIC_GENERATED")
        },
        "quality_distribution": {
            "PRISTINE_DIGITAL": sum(1 for s in valid_samples if s["image_quality_category"] == "PRISTINE_DIGITAL"),
            "CLEAN_SCAN_300DPI": sum(1 for s in valid_samples if s["image_quality_category"] == "CLEAN_SCAN_300DPI"),
            "MODERATE_NOISE_200DPI": sum(1 for s in valid_samples if s["image_quality_category"] == "MODERATE_NOISE_200DPI"),
            "DEGRADED_SCAN": sum(1 for s in valid_samples if s["image_quality_category"] == "DEGRADED_SCAN")
        },
        "random_seed": seed
    }

    with open(manifests_dir / "dataset_summary.json", "w", encoding="utf-8") as f:
        json.dump(summary, f, indent=2)

    print(f"[SUCCESS]: Master manifests and summary written to: {manifests_dir}")
    return summary

def main():
    parser = argparse.ArgumentParser(description="Build and validate FDR OCR master manifest with leakage-free splits.")
    parser.add_argument("--data-root", type=str, default=None, help="Path to FDR_OCR_DATA_ROOT")
    parser.add_argument("--seed", type=int, default=42, help="Fixed random seed for splitting")
    args = parser.parse_args()

    data_root = resolve_data_root(args.data_root)
    prepare_and_split_dataset(data_root, seed=args.seed)

if __name__ == "__main__":
    main()
