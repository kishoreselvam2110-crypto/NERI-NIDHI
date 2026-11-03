"""
ml-prototype/download_dataset.py
--------------------------------
Phase 5A: Robust, Resume-Capable Ingestion Script for kriyam-ai/kriyam-tamperflow.

Features:
- Downloads individual file triplets (C0, C2, C4) from Hugging Face for each document.
- Resumes interrupted downloads: skips existing files with non-zero size.
- Groups all 3 tiers per source document to avoid split leakage.
- Implements exponential backoff retry for transient network hiccups.
- Generates a structured JSON log of downloaded, skipped, and failed files.
"""

import argparse
import json
import os
import sys
import time
from pathlib import Path

# Paths
REPO_ID = "kriyam-ai/kriyam-tamperflow"
BASE_DIR = Path(__file__).resolve().parent / "data" / "kriyam-tamperflow"
IMAGES_DIR = BASE_DIR / "images"
ANNOTATIONS_DIR = BASE_DIR / "annotations"
LOGS_DIR = Path(__file__).resolve().parent / "logs"

TIERS = ["C0", "C2", "C4"]

def parse_args():
    parser = argparse.ArgumentParser(description="Download Kriyam TamperFlow dataset with resume support.")
    parser.add_argument("--max-docs", type=int, default=100, help="Maximum number of complete source documents to ensure present.")
    parser.add_argument("--start-idx", type=int, default=1, help="Starting document index (1 to 1050).")
    parser.add_argument("--dry-run", action="store_true", help="Report planned downloads without fetching.")
    parser.add_argument("--verify-only", action="store_true", help="Only verify existing local files.")
    return parser.parse_args()

def check_local_file(path: Path) -> bool:
    """Check if file exists and has size > 0."""
    return path.exists() and path.stat().st_size > 0

def download_file_hf(filename: str, local_path: Path, max_retries: int = 3):
    """
    Download a file from Hugging Face hub with retry logic.
    """
    import urllib.request
    import urllib.error

    url = f"https://huggingface.co/datasets/{REPO_ID}/resolve/main/{filename}"
    local_path.parent.mkdir(parents=True, exist_ok=True)

    for attempt in range(1, max_retries + 1):
        try:
            req = urllib.request.Request(
                url,
                headers={"User-Agent": "FDR-Guardian-Dataset-Loader/1.0"}
            )
            with urllib.request.urlopen(req, timeout=30) as response, open(local_path, "wb") as out_file:
                chunk_size = 64 * 1024
                while True:
                    chunk = response.read(chunk_size)
                    if not chunk:
                        break
                    out_file.write(chunk)
            return True, None
        except Exception as e:
            if attempt == max_retries:
                return False, str(e)
            time.sleep(2 ** attempt)
    return False, "Max retries exceeded"

def main():
    args = parse_args()
    IMAGES_DIR.mkdir(parents=True, exist_ok=True)
    ANNOTATIONS_DIR.mkdir(parents=True, exist_ok=True)
    LOGS_DIR.mkdir(parents=True, exist_ok=True)

    print("=" * 70)
    print("PHASE 5A: KRIYAM TAMPERFLOW VERIFIED INGESTION")
    print(f"Target Documents: {args.max_docs} (Starting from index {args.start_idx:04d})")
    print(f"Destination:      {BASE_DIR}")
    print("=" * 70)

    stats = {
        "requested_docs": args.max_docs,
        "complete_docs_found": 0,
        "images_present": 0,
        "images_downloaded": 0,
        "images_failed": 0,
        "annotations_present": 0,
        "annotations_downloaded": 0,
        "annotations_failed": 0,
        "failed_files": []
    }

    doc_ids = [f"kriyam_{i:04d}" for i in range(args.start_idx, min(args.start_idx + args.max_docs, 1051))]

    for doc_id in doc_ids:
        # Check annotation
        ann_file = f"annotations/{doc_id}.json"
        ann_local = ANNOTATIONS_DIR / f"{doc_id}.json"

        if check_local_file(ann_local):
            stats["annotations_present"] += 1
        else:
            if args.dry_run or args.verify_only:
                stats["annotations_failed"] += 1
                stats["failed_files"].append(ann_file)
            else:
                success, err = download_file_hf(ann_file, ann_local)
                if success:
                    stats["annotations_downloaded"] += 1
                else:
                    stats["annotations_failed"] += 1
                    stats["failed_files"].append({"file": ann_file, "error": err})

        # Check all 3 image tiers for this document
        doc_complete = True
        for tier in TIERS:
            # Check local file with any common extension
            found_local = None
            for ext in [".png", ".jpg", ".jpeg"]:
                candidate = IMAGES_DIR / f"{doc_id}_{tier}{ext}"
                if check_local_file(candidate):
                    found_local = candidate
                    break

            if found_local:
                stats["images_present"] += 1
            else:
                doc_complete = False
                if args.dry_run or args.verify_only:
                    stats["images_failed"] += 1
                    stats["failed_files"].append(f"images/{doc_id}_{tier}.[png|jpg|jpeg]")
                else:
                    downloaded = False
                    # Try possible extensions on HF
                    for ext in [".png", ".jpg", ".jpeg"]:
                        img_rel = f"images/{doc_id}_{tier}{ext}"
                        img_local = IMAGES_DIR / f"{doc_id}_{tier}{ext}"
                        print(f"Trying download {img_rel}...")
                        success, err = download_file_hf(img_rel, img_local)
                        if success:
                            stats["images_downloaded"] += 1
                            downloaded = True
                            break
                    if not downloaded:
                        stats["images_failed"] += 1
                        stats["failed_files"].append({"file": f"images/{doc_id}_{tier}", "error": err})

        # Verify if all 3 tiers are present on disk
        doc_complete = all(
            any(check_local_file(IMAGES_DIR / f"{doc_id}_{tier}{ext}") for ext in [".png", ".jpg", ".jpeg"])
            for tier in TIERS
        )
        if doc_complete:
            stats["complete_docs_found"] += 1

    print("\nIngestion Summary:")
    print(f"  Complete Documents (C0, C2, C4 all present): {stats['complete_docs_found']} / {len(doc_ids)}")
    print(f"  Images Already Present:                      {stats['images_present']}")
    print(f"  Images Downloaded This Run:                  {stats['images_downloaded']}")
    print(f"  Images Failed/Missing:                       {stats['images_failed']}")
    print(f"  Annotations Present:                         {stats['annotations_present']}")
    print(f"  Annotations Downloaded:                      {stats['annotations_downloaded']}")
    print(f"  Annotations Failed/Missing:                  {stats['annotations_failed']}")

    # Save run log
    log_file = LOGS_DIR / f"ingestion_run_{int(time.time())}.json"
    with open(log_file, "w", encoding="utf-8") as f:
        json.dump(stats, f, indent=2)
    print(f"\nRun log saved to: {log_file}")
    print("=" * 70)

if __name__ == "__main__":
    main()
