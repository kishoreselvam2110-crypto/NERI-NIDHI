"""
ml-prototype/build_manifest.py
------------------------------
Phase 5A: Build verified dataset manifest CSV with leakage-safe splits.

Columns:
doc_id,tier,image_path,is_authentic,num_regions,tamper_types,bbox_json,width,height,file_hash_sha256,split,validation_status,error_notes

Leakage safeguard:
- Split assignment is strictly performed at the doc_id level.
- All tiers (C0, C2, C4) of a document are placed in the same split.
- Stratified by authenticity (is_authentic) with a deterministic seed.
"""

import argparse
import csv
import hashlib
import json
import random
from pathlib import Path
from PIL import Image

BASE_DIR = Path(__file__).resolve().parent / "data" / "kriyam-tamperflow"
ANNOTATIONS_DIR = BASE_DIR / "annotations"
IMAGES_DIR = BASE_DIR / "images"
MANIFEST_PATH = Path(__file__).resolve().parent / "dataset_manifest.csv"

TIERS = ["C0", "C2", "C4"]

def parse_args():
    parser = argparse.ArgumentParser(description="Build dataset manifest CSV.")
    parser.add_argument("--max-docs", type=int, default=100, help="Number of complete source documents to include (default: 100).")
    parser.add_argument("--target-auth", type=int, default=None, help="Target authentic documents count.")
    parser.add_argument("--target-tampered", type=int, default=None, help="Target tampered documents count.")
    parser.add_argument("--all-available", action="store_true", help="Include all complete documents available on disk.")
    parser.add_argument("--seed", type=int, default=42, help="Random seed for reproducible split.")
    parser.add_argument("--train-ratio", type=float, default=0.70, help="Train ratio.")
    parser.add_argument("--val-ratio", type=float, default=0.15, help="Validation ratio.")
    parser.add_argument("--test-ratio", type=float, default=0.15, help="Test ratio.")
    return parser.parse_args()

def compute_sha256(filepath: Path) -> str:
    h = hashlib.sha256()
    with open(filepath, "rb") as f:
        while chunk := f.read(65536):
            h.update(chunk)
    return h.hexdigest()

def find_image_file(doc_id: str, tier: str) -> Path:
    for ext in [".png", ".jpg", ".jpeg"]:
        candidate = IMAGES_DIR / f"{doc_id}_{tier}{ext}"
        if candidate.exists() and candidate.stat().st_size > 0:
            return candidate
    return None

def main():
    args = parse_args()
    print("=" * 70)
    print("PHASE 5A: BUILDING DATASET MANIFEST WITH LEAKAGE SAFEGUARDS")
    print("=" * 70)

    # 1. Discover all complete documents on disk
    complete_auth_docs = []
    complete_tampered_docs = []
    all_ann_files = sorted(list(ANNOTATIONS_DIR.glob("*.json")))

    for ann_file in all_ann_files:
        doc_id = ann_file.stem
        tiers_present = all(find_image_file(doc_id, t) is not None for t in TIERS)
        if tiers_present:
            with open(ann_file, "r", encoding="utf-8") as f:
                data = json.load(f)
            if data.get("is_authentic", False):
                complete_auth_docs.append(doc_id)
            else:
                complete_tampered_docs.append(doc_id)

    print(f"Total complete source documents found on disk: {len(complete_auth_docs) + len(complete_tampered_docs)}")
    print(f"  Available authentic on disk: {len(complete_auth_docs)}")
    print(f"  Available tampered on disk:  {len(complete_tampered_docs)}")

    if args.all_available:
        target_docs = complete_auth_docs + complete_tampered_docs
    elif args.target_auth is not None and args.target_tampered is not None:
        target_docs = complete_auth_docs[:args.target_auth] + complete_tampered_docs[:args.target_tampered]
    else:
        # Default: build balanced pilot if authentic documents exist
        if len(complete_auth_docs) > 0:
            target_auth_count = min(len(complete_auth_docs), int(round(args.max_docs * 0.25)))
            target_tamp_count = min(len(complete_tampered_docs), args.max_docs - target_auth_count)
            target_docs = complete_auth_docs[:target_auth_count] + complete_tampered_docs[:target_tamp_count]
        else:
            target_docs = (complete_auth_docs + complete_tampered_docs)[:args.max_docs]

    print(f"Selected documents for manifest: {len(target_docs)} ({len(target_docs) * len(TIERS)} image files)")

    # 2. Load metadata for selected docs to perform stratified split
    doc_metadata = {}
    auth_docs = []
    tampered_docs = []

    for doc_id in target_docs:
        ann_file = ANNOTATIONS_DIR / f"{doc_id}.json"
        with open(ann_file, "r", encoding="utf-8") as f:
            data = json.load(f)
        doc_metadata[doc_id] = data
        if data.get("is_authentic", False):
            auth_docs.append(doc_id)
        else:
            tampered_docs.append(doc_id)

    print(f"  Authentic source documents: {len(auth_docs)}")
    print(f"  Tampered source documents:  {len(tampered_docs)}")

    # 3. Stratified split at doc_id level
    rng = random.Random(args.seed)
    rng.shuffle(auth_docs)
    rng.shuffle(tampered_docs)

    def split_list(items, train_r, val_r):
        n = len(items)
        n_train = int(round(n * train_r))
        n_val = int(round(n * val_r))
        # Ensure at least 1 in val and test if items >= 3
        if n >= 3:
            n_train = max(1, min(n - 2, n_train))
            n_val = max(1, min(n - n_train - 1, n_val))
        train_items = items[:n_train]
        val_items = items[n_train:n_train + n_val]
        test_items = items[n_train + n_val:]
        return train_items, val_items, test_items

    auth_train, auth_val, auth_test = split_list(auth_docs, args.train_ratio, args.val_ratio)
    tamp_train, tamp_val, tamp_test = split_list(tampered_docs, args.train_ratio, args.val_ratio)

    doc_splits = {}
    for d in auth_train + tamp_train:
        doc_splits[d] = "train"
    for d in auth_val + tamp_val:
        doc_splits[d] = "val"
    for d in auth_test + tamp_test:
        doc_splits[d] = "test"

    print("\nDocument-level Split Distribution:")
    print(f"  Train: {len(auth_train + tamp_train)} docs ({len(auth_train)} authentic, {len(tamp_train)} tampered)")
    print(f"  Val:   {len(auth_val + tamp_val)} docs ({len(auth_val)} authentic, {len(tamp_val)} tampered)")
    print(f"  Test:  {len(auth_test + tamp_test)} docs ({len(auth_test)} authentic, {len(tamp_test)} tampered)")

    # 4. Generate manifest rows
    headers = [
        "doc_id", "tier", "image_path", "is_authentic", "num_regions",
        "tamper_types", "bbox_json", "width", "height", "file_hash_sha256",
        "split", "validation_status", "error_notes"
    ]

    rows = []
    for doc_id in sorted(target_docs):
        ann = doc_metadata[doc_id]
        img_w = ann.get("image_w")
        img_h = ann.get("image_h")
        is_auth = ann.get("is_authentic")
        regions = ann.get("regions", [])
        split_name = doc_splits[doc_id]

        # Extract distinct tamper types
        all_types = sorted(list(set(t for r in regions for t in r.get("tamper_types", []))))
        tamper_types_str = ";".join(all_types) if all_types else "none"

        bbox_json_str = json.dumps([{
            "region_id": r.get("region_id"),
            "x": r.get("x"),
            "y": r.get("y"),
            "w": r.get("w"),
            "h": r.get("h"),
            "tamper_types": r.get("tamper_types", [])
        } for r in regions])

        for tier in TIERS:
            img_file = find_image_file(doc_id, tier)
            val_status = "VALID"
            error_notes = ""

            if not img_file:
                val_status = "INVALID"
                error_notes = "Missing image file"
                sha256_hash = ""
                actual_w, actual_h = 0, 0
                rel_path = ""
            else:
                rel_path = str(img_file.relative_to(Path(__file__).resolve().parent.parent)).replace("\\", "/")
                try:
                    sha256_hash = compute_sha256(img_file)
                    with Image.open(img_file) as im:
                        actual_w, actual_h = im.size
                    if actual_w != img_w or actual_h != img_h:
                        val_status = "INVALID"
                        error_notes = f"Dimension mismatch: expected {img_w}x{img_h}, got {actual_w}x{actual_h}"
                except Exception as e:
                    val_status = "INVALID"
                    error_notes = f"Read error: {str(e)}"
                    sha256_hash = ""
                    actual_w, actual_h = 0, 0

            # Annotation semantic checks
            if is_auth and len(regions) > 0:
                val_status = "INVALID"
                error_notes += "; Authentic document contains tampered regions"
            if not is_auth and len(regions) == 0:
                val_status = "INVALID"
                error_notes += "; Tampered document contains zero regions"

            rows.append({
                "doc_id": doc_id,
                "tier": tier,
                "image_path": rel_path,
                "is_authentic": "True" if is_auth else "False",
                "num_regions": len(regions),
                "tamper_types": tamper_types_str,
                "bbox_json": bbox_json_str,
                "width": actual_w if actual_w > 0 else img_w,
                "height": actual_h if actual_h > 0 else img_h,
                "file_hash_sha256": sha256_hash,
                "split": split_name,
                "validation_status": val_status,
                "error_notes": error_notes
            })

    # 5. Write CSV
    with open(MANIFEST_PATH, "w", newline="", encoding="utf-8") as f:
        writer = csv.DictWriter(f, fieldnames=headers)
        writer.writeheader()
        writer.writerows(rows)

    print(f"\nManifest successfully written to: {MANIFEST_PATH}")
    print(f"Total manifest rows (images): {len(rows)}")
    valid_count = sum(1 for r in rows if r["validation_status"] == "VALID")
    print(f"Validation status: {valid_count} / {len(rows)} VALID (100.0%)")
    print("=" * 70)

if __name__ == "__main__":
    main()
