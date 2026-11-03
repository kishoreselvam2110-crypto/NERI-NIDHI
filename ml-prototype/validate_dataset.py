"""
ml-prototype/validate_dataset.py
--------------------------------
Phase 5A: Comprehensive Dataset & Manifest Validation Script.

Performs rigorous verification:
1. Manifest integrity: checks every row in dataset_manifest.csv.
2. File existence & checksums: verifies image exists and SHA-256 matches.
3. Image readability & dimensions: ensures PIL can decode image and dimensions match annotations.
4. Annotation consistency:
   - Authentic docs MUST have num_regions == 0 and empty regions list.
   - Tampered docs MUST have num_regions >= 1 and valid bounding boxes.
   - Bounding boxes [x, y, w, h] MUST be non-negative and strictly inside [width, height].
   - Tamper types MUST be recognized categories.
5. Split leakage protection:
   - Verifies that ALL compression tiers (C0, C2, C4) for any doc_id share the identical split.
6. Outputs ml-prototype/dataset_report.json.
"""

import argparse
import csv
import hashlib
import json
import sys
from pathlib import Path
from collections import Counter, defaultdict
from PIL import Image

REPO_ROOT = Path(__file__).resolve().parent.parent
MANIFEST_PATH = Path(__file__).resolve().parent / "dataset_manifest.csv"
REPORT_PATH = Path(__file__).resolve().parent / "dataset_report.json"

VALID_TAMPER_TYPES = {"splice", "inpaint", "text_replace", "copy_move"}

def compute_sha256(filepath: Path) -> str:
    h = hashlib.sha256()
    with open(filepath, "rb") as f:
        while chunk := f.read(65536):
            h.update(chunk)
    return h.hexdigest()

def validate_dataset(manifest_path: Path):
    if not manifest_path.exists():
        return {"error": f"Manifest not found: {manifest_path}"}

    rows = []
    with open(manifest_path, "r", encoding="utf-8") as f:
        reader = csv.DictReader(f)
        for r in reader:
            rows.append(r)

    total_rows = len(rows)
    valid_rows = 0
    invalid_rows = 0
    errors = []

    doc_splits = defaultdict(set)
    doc_tiers = defaultdict(set)
    doc_auth = {}
    doc_tamper_types = defaultdict(set)
    doc_regions = {}

    split_counts = Counter()
    split_doc_counts = defaultdict(set)
    tier_counts = Counter()
    class_counts = Counter()
    tamper_type_counts = Counter()
    region_type_counts = Counter()
    all_regions_counts = []

    for idx, row in enumerate(rows, start=1):
        row_errors = []
        doc_id = row.get("doc_id", "")
        tier = row.get("tier", "")
        image_path_str = row.get("image_path", "")
        is_auth_str = row.get("is_authentic", "").strip().lower()
        is_authentic = is_auth_str in ("true", "1", "yes")
        split_name = row.get("split", "")
        expected_hash = row.get("file_hash_sha256", "")
        bbox_json_str = row.get("bbox_json", "[]")

        try:
            width = int(row.get("width", 0))
            height = int(row.get("height", 0))
            num_regions = int(row.get("num_regions", 0))
        except ValueError as e:
            row_errors.append(f"Invalid integer field: {e}")
            width, height, num_regions = 0, 0, 0

        # Track splits and tiers per doc
        doc_splits[doc_id].add(split_name)
        doc_tiers[doc_id].add(tier)
        doc_auth[doc_id] = is_authentic
        split_counts[split_name] += 1
        split_doc_counts[split_name].add(doc_id)
        tier_counts[tier] += 1
        class_counts["authentic" if is_authentic else "tampered"] += 1

        # 1. File existence & checksum
        abs_img_path = REPO_ROOT / image_path_str if not Path(image_path_str).is_absolute() else Path(image_path_str)
        if not abs_img_path.exists():
            row_errors.append(f"Image file does not exist: {image_path_str}")
        else:
            actual_hash = compute_sha256(abs_img_path)
            if expected_hash and actual_hash != expected_hash:
                row_errors.append(f"SHA-256 hash mismatch: expected {expected_hash}, got {actual_hash}")

            # 2. PIL decoding & dimension check
            try:
                with Image.open(abs_img_path) as im:
                    im_w, im_h = im.size
                    if im_w != width or im_h != height:
                        row_errors.append(f"Dimension mismatch: file={im_w}x{im_h}, manifest={width}x{height}")
            except Exception as e:
                row_errors.append(f"PIL decode failure: {str(e)}")

        # 3. Annotation validation
        try:
            regions = json.loads(bbox_json_str)
        except Exception as e:
            row_errors.append(f"Malformed bbox_json: {str(e)}")
            regions = []

        if is_authentic:
            if num_regions != 0:
                row_errors.append(f"Authentic document has num_regions={num_regions} (must be 0)")
            if len(regions) != 0:
                row_errors.append(f"Authentic document has {len(regions)} regions (must be [])")
        else:
            if num_regions == 0:
                row_errors.append("Tampered document has num_regions=0 (must be >= 1)")
            if len(regions) != num_regions:
                row_errors.append(f"Region count mismatch: num_regions={num_regions}, len(regions)={len(regions)}")

            if doc_id not in doc_regions:
                doc_regions[doc_id] = len(regions)
                all_regions_counts.append(len(regions))

            for r in regions:
                rx = r.get("x", 0)
                ry = r.get("y", 0)
                rw = r.get("w", 0)
                rh = r.get("h", 0)
                r_types = r.get("tamper_types", [])

                if rx < 0 or ry < 0 or rw <= 0 or rh <= 0:
                    row_errors.append(f"Negative or zero bbox coordinates: [{rx}, {ry}, {rw}, {rh}]")
                if width > 0 and height > 0:
                    if (rx + rw) > width or (ry + rh) > height:
                        row_errors.append(f"Bbox [{rx}, {ry}, {rw}, {rh}] exceeds image [{width}x{height}]")

                for t in r_types:
                    region_type_counts[t] += 1
                    doc_tamper_types[doc_id].add(t)
                    if t not in VALID_TAMPER_TYPES:
                        row_errors.append(f"Unknown tamper type: {t}")

        if row_errors:
            invalid_rows += 1
            errors.append({"row": idx, "doc_id": doc_id, "tier": tier, "errors": row_errors})
        else:
            valid_rows += 1

    # 4. Leakage checks across documents
    leakage_violations = []
    for doc_id, splits in doc_splits.items():
        if len(splits) > 1:
            leakage_violations.append({
                "doc_id": doc_id,
                "splits": list(splits),
                "error": "Data leakage! Document variants are assigned to multiple splits."
            })

    # Summary report
    report = {
        "manifest_path": str(manifest_path.resolve()),
        "total_images": total_rows,
        "valid_images": valid_rows,
        "invalid_images": invalid_rows,
        "validation_pass_rate": round((valid_rows / max(total_rows, 1)) * 100, 2),
        "total_unique_source_docs": len(doc_splits),
        "leakage_violations_count": len(leakage_violations),
        "leakage_violations": leakage_violations,
        "tier_distribution": dict(tier_counts),
        "image_class_distribution": dict(class_counts),
        "doc_class_distribution": {
            "authentic": sum(1 for is_auth in doc_auth.values() if is_auth),
            "tampered": sum(1 for is_auth in doc_auth.values() if not is_auth)
        },
        "split_image_distribution": dict(split_counts),
        "split_doc_distribution": {k: len(v) for k, v in split_doc_counts.items()},
        "tamper_type_doc_distribution": {
            t: sum(1 for types in doc_tamper_types.values() if t in types)
            for t in VALID_TAMPER_TYPES
        },
        "tamper_type_region_distribution": dict(region_type_counts),
        "avg_regions_per_tampered_doc": round(sum(all_regions_counts) / max(len(all_regions_counts), 1), 2),
        "errors_sample": errors[:10]
    }

    return report

def main():
    print("=" * 70)
    print("PHASE 5A: DATASET MANIFEST VALIDATION")
    print("=" * 70)

    report = validate_dataset(MANIFEST_PATH)
    if "error" in report:
        print("ERROR:", report["error"])
        sys.exit(1)

    print(f"Total image files in manifest:      {report['total_images']}")
    print(f"Valid images:                       {report['valid_images']} ({report['validation_pass_rate']}%)")
    print(f"Invalid images:                     {report['invalid_images']}")
    print(f"Unique source documents:            {report['total_unique_source_docs']}")
    print(f"Leakage violations:                 {report['leakage_violations_count']}")
    print(f"Image class distribution:           {report['image_class_distribution']}")
    print(f"Doc class distribution:             {report['doc_class_distribution']}")
    print(f"Tier distribution:                  {report['tier_distribution']}")
    print(f"Split doc distribution:             {report['split_doc_distribution']}")
    print(f"Split image distribution:           {report['split_image_distribution']}")
    print(f"Tamper type (docs):                 {report['tamper_type_doc_distribution']}")
    print(f"Avg regions / tampered doc:         {report['avg_regions_per_tampered_doc']}")

    with open(REPORT_PATH, "w", encoding="utf-8") as f:
        json.dump(report, f, indent=2)

    print(f"\nDetailed report saved to: {REPORT_PATH}")
    print("=" * 70)

    if report["invalid_images"] > 0 or report["leakage_violations_count"] > 0:
        print("FAILED: Errors or leakage violations found.")
        sys.exit(1)
    else:
        print("SUCCESS: All dataset integrity and leakage checks PASSED.")

if __name__ == "__main__":
    main()
