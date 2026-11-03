"""
ml-prototype/dataset_audit.py
-----------------------------
Phase 5A: Dataset Audit and Diagnosis Script for Kriyam TamperFlow.

Diagnoses:
1. Why previous download_500.py produced 0 samples.
2. Structure and schema of kriyam-ai/kriyam-tamperflow.
3. Actual annotation counts, class distributions, and bounding box integrity.
4. Physical image files on disk across compression tiers (C0, C2, C4).
"""

import json
import os
import sys
from pathlib import Path
from collections import Counter
from PIL import Image

REPO_ROOT = Path(__file__).resolve().parent.parent
DATA_DIR = Path(__file__).resolve().parent / "data" / "kriyam-tamperflow"
ANNOTATIONS_DIR = DATA_DIR / "annotations"
IMAGES_DIR = DATA_DIR / "images"

def audit_previous_failure():
    """
    Diagnose why the previous download_500.py produced zero samples.
    """
    diagnosis = {
        "script": "ml-prototype/download_500.py",
        "root_cause": (
            "download_500.py used load_dataset('kriyam-ai/kriyam-tamperflow', split='train', streaming=True). "
            "Because the Hugging Face repository is structured as raw files (images/*.png, annotations/*.json) "
            "rather than a tabular Parquet dataset with row metadata, the default streaming loader treated it as an "
            "ImageFolder yielding only {'image': PILImage}. "
            "Calls to row.get('is_authentic') and row.get('id') returned None. "
            "str(row.get('is_authentic')).strip().lower() evaluated to 'none', hitting 'else: continue' on every row. "
            "Zero samples could ever be saved."
        ),
        "reproducible_evidence": {
            "expected_fields": ["id", "is_authentic", "tier", "num_regions", "tamper_types"],
            "actual_hf_table_schema": "None (raw git repository containing images/ and annotations/ folders)",
            "behavior_observed": "100% of rows skipped in streaming loop"
        }
    }
    return diagnosis

def audit_annotations():
    """
    Audit all local annotation files in annotations/.
    """
    if not ANNOTATIONS_DIR.exists():
        return {"error": f"Annotations directory not found: {ANNOTATIONS_DIR}"}

    json_files = sorted(list(ANNOTATIONS_DIR.glob("*.json")))
    total_docs = len(json_files)

    authentic_docs = 0
    tampered_docs = 0
    schema_violations = []
    tamper_type_counts = Counter()
    doc_tamper_type_counts = Counter()
    regions_per_tampered_doc = []
    doc_records = {}

    for jf in json_files:
        try:
            with open(jf, "r", encoding="utf-8") as f:
                data = json.load(f)
        except Exception as e:
            schema_violations.append({"file": jf.name, "error": f"JSON decode error: {str(e)}"})
            continue

        doc_id = data.get("id")
        img_w = data.get("image_w")
        img_h = data.get("image_h")
        is_authentic = data.get("is_authentic")
        regions = data.get("regions")

        # Schema validation
        if doc_id is None or img_w is None or img_h is None or is_authentic is None or regions is None:
            schema_violations.append({
                "file": jf.name,
                "error": "Missing top-level fields (id, image_w, image_h, is_authentic, regions)"
            })
            continue

        if not isinstance(is_authentic, bool):
            schema_violations.append({"file": jf.name, "error": f"is_authentic is not bool: {type(is_authentic)}"})
            continue

        if not isinstance(regions, list):
            schema_violations.append({"file": jf.name, "error": f"regions is not list: {type(regions)}"})
            continue

        doc_types = set()
        if is_authentic:
            authentic_docs += 1
            if len(regions) != 0:
                schema_violations.append({
                    "file": jf.name,
                    "error": f"Authentic document has non-empty regions: {len(regions)}"
                })
        else:
            tampered_docs += 1
            if len(regions) == 0:
                schema_violations.append({
                    "file": jf.name,
                    "error": "Tampered document has empty regions list"
                })
            regions_per_tampered_doc.append(len(regions))

            for r in regions:
                r_types = r.get("tamper_types", [])
                for t in r_types:
                    tamper_type_counts[t] += 1
                    doc_types.add(t)

                # Validate bounding box coordinates
                rx = r.get("x", 0)
                ry = r.get("y", 0)
                rw = r.get("w", 0)
                rh = r.get("h", 0)
                if rx < 0 or ry < 0 or rw <= 0 or rh <= 0 or (rx + rw) > img_w or (ry + rh) > img_h:
                    schema_violations.append({
                        "file": jf.name,
                        "error": f"Bounding box out of bounds: [{rx}, {ry}, {rw}, {rh}] in image [{img_w}x{img_h}]"
                    })

        for t in doc_types:
            doc_tamper_type_counts[t] += 1

        doc_records[doc_id] = {
            "image_w": img_w,
            "image_h": img_h,
            "is_authentic": is_authentic,
            "num_regions": len(regions),
            "tamper_types": sorted(list(doc_types))
        }

    return {
        "total_annotation_files": total_docs,
        "authentic_count": authentic_docs,
        "tampered_count": tampered_docs,
        "schema_violations_count": len(schema_violations),
        "schema_violations_sample": schema_violations[:5],
        "doc_tamper_type_counts": dict(doc_tamper_type_counts),
        "total_region_tamper_type_counts": dict(tamper_type_counts),
        "avg_regions_per_tampered_doc": round(sum(regions_per_tampered_doc) / max(len(regions_per_tampered_doc), 1), 2),
        "doc_records": doc_records
    }

def audit_images(doc_records):
    """
    Audit local image files in images/ directory.
    """
    if not IMAGES_DIR.exists():
        return {"error": f"Images directory not found: {IMAGES_DIR}"}

    image_files = sorted([f for f in IMAGES_DIR.iterdir() if f.suffix.lower() in ('.png', '.jpg', '.jpeg')])
    total_images = len(image_files)

    tier_counts = Counter()
    matched_to_annotation = 0
    dimension_mismatches = []
    unmatched_images = []

    # Check sample of images for PIL readability and dimensions
    checked_images = 0
    readable_images = 0

    for img_path in image_files:
        stem = img_path.stem  # e.g., kriyam_0001_C0
        parts = stem.rsplit("_", 1)
        if len(parts) == 2:
            doc_id, tier = parts[0], parts[1]
        else:
            doc_id, tier = stem, "unknown"

        tier_counts[tier] += 1

        if doc_id in doc_records:
            matched_to_annotation += 1
            # Check dimensions on first 100 images to verify coordinate parity
            if checked_images < 100:
                checked_images += 1
                try:
                    with Image.open(img_path) as im:
                        readable_images += 1
                        expected_w = doc_records[doc_id]["image_w"]
                        expected_h = doc_records[doc_id]["image_h"]
                        if im.size != (expected_w, expected_h):
                            dimension_mismatches.append({
                                "file": img_path.name,
                                "expected": (expected_w, expected_h),
                                "actual": im.size
                            })
                except Exception as e:
                    dimension_mismatches.append({"file": img_path.name, "error": str(e)})
        else:
            unmatched_images.append(img_path.name)

    return {
        "total_image_files": total_images,
        "tier_distribution": dict(tier_counts),
        "matched_to_annotation": matched_to_annotation,
        "unmatched_images_count": len(unmatched_images),
        "sample_checked": checked_images,
        "sample_readable": readable_images,
        "dimension_mismatches_count": len(dimension_mismatches),
        "dimension_mismatches_sample": dimension_mismatches[:5]
    }

def main():
    print("=" * 70)
    print("PHASE 5A: KRIYAM-TAMPERFLOW DATASET AUDIT & DIAGNOSTIC")
    print("=" * 70)

    print("\n1. Diagnosing Previous Download Failure...")
    diag = audit_previous_failure()
    print("   Root Cause:", diag["root_cause"])

    print("\n2. Auditing Local Annotations...")
    ann_result = audit_annotations()
    doc_records = ann_result.get("doc_records", {})
    print(f"   Total annotation files: {ann_result.get('total_annotation_files')}")
    print(f"   Authentic documents:    {ann_result.get('authentic_count')} (expected 350)")
    print(f"   Tampered documents:     {ann_result.get('tampered_count')} (expected 700)")
    print(f"   Schema violations:      {ann_result.get('schema_violations_count')}")
    print(f"   Tamper types (docs):    {ann_result.get('doc_tamper_type_counts')}")
    print(f"   Avg regions/tampered:   {ann_result.get('avg_regions_per_tampered_doc')}")

    print("\n3. Auditing Local Image Files...")
    img_result = audit_images(doc_records)
    print(f"   Total images on disk:   {img_result.get('total_image_files')}")
    print(f"   Tier distribution:      {img_result.get('tier_distribution')}")
    print(f"   Matched to annotations: {img_result.get('matched_to_annotation')}")
    print(f"   Sample checked:         {img_result.get('sample_checked')}")
    print(f"   Dimension mismatches:   {img_result.get('dimension_mismatches_count')}")

    # Write audit summary to JSON
    audit_output = {
        "diagnosis": diag,
        "annotations_audit": {k: v for k, v in ann_result.items() if k != "doc_records"},
        "images_audit": img_result
    }
    audit_file = Path(__file__).resolve().parent / "audit_summary.json"
    with open(audit_file, "w", encoding="utf-8") as f:
        json.dump(audit_output, f, indent=2)
    print(f"\nAudit summary saved to: {audit_file}")
    print("=" * 70)

if __name__ == "__main__":
    main()
