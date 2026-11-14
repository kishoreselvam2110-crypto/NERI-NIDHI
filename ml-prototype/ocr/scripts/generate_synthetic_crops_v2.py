#!/usr/bin/env python3
"""
FDR Guardian AI - Synthetic FDR OCR Line Crop Generator
Phase 2: Secure Dataset Preparation & Baseline Evaluation
SIH Problem Statement: SIH26265

Generates ~350 reproducible synthetic line crops on neutral backgrounds across
10 critical banking field categories.

IMPORTANT PRIVACY & INTEGRITY NOTICE:
- All generated samples are programmatically synthesized isolated text lines on neutral backgrounds.
- No official bank logos, seals, signatures, QR codes, or complete counterfeit templates are generated.
- Every generated sample is explicitly flagged with provenance_category = 'SYNTHETIC_GENERATED'.
- Data is written strictly to FDR_OCR_DATA_ROOT outside the Git repository.
"""

import os
import sys
import json
import random
import re
import argparse
from pathlib import Path
import numpy as np
from PIL import Image, ImageDraw, ImageFont, ImageFilter

# 1. Environment & Path Resolution
def resolve_data_root(cli_root: str | None = None) -> Path:
    env_root = os.environ.get("FDR_OCR_DATA_ROOT")
    target = cli_root or env_root
    if not target:
        sys.stderr.write(
            "\n[FATAL ERROR]: FDR_OCR_DATA_ROOT environment variable is not configured.\n"
            "All research datasets, crops, and annotations must reside outside the Git repository.\n"
            "Please configure the environment variable or pass --data-root:\n"
            "  Windows PowerShell: $env:FDR_OCR_DATA_ROOT = 'C:\\path\\outside\\repo\\fdr_ocr_data'\n"
            "  Linux/macOS:        export FDR_OCR_DATA_ROOT='/path/outside/repo/fdr_ocr_data'\n\n"
        )
        sys.exit(1)
    
    root_path = Path(target).resolve()
    # Secondary safety: ensure data root is not inside repository root
    try:
        repo_root = Path(__file__).resolve().parents[3]
        if root_path == repo_root or repo_root in root_path.parents:
            sys.stderr.write(
                f"\n[SAFETY VIOLATION]: FDR_OCR_DATA_ROOT ({root_path}) cannot be inside the project repository ({repo_root}).\n"
                "Please choose an external directory (e.g. Temp or dedicated external data partition).\n\n"
            )
            sys.exit(1)
    except Exception:
        pass

    return root_path

def ensure_directory_structure(data_root: Path):
    subdirs = [
        "raw",
        "line_images",
        "annotations",
        "train",
        "validation",
        "test",
        "manifests",
        "evaluation"
    ]
    for d in subdirs:
        (data_root / d).mkdir(parents=True, exist_ok=True)

# 2. Font Discovery
def get_available_font_paths() -> list[str]:
    candidates = []
    # Windows standard font directory
    win_fonts = Path("C:/Windows/Fonts")
    preferred = [
        "arial.ttf", "calibri.ttf", "times.ttf", "cour.ttf",
        "consola.ttf", "tahoma.ttf", "verdana.ttf", "georgia.ttf",
        "arialbd.ttf", "calibrib.ttf", "timesbd.ttf"
    ]
    if win_fonts.exists():
        for font_name in preferred:
            fp = win_fonts / font_name
            if fp.exists():
                candidates.append(str(fp))
        # If not enough, grab other TTFs
        if len(candidates) < 3:
            for fp in win_fonts.glob("*.ttf"):
                candidates.append(str(fp))
                if len(candidates) >= 12:
                    break
    
    # Unix / Linux standard font directories
    linux_dirs = [Path("/usr/share/fonts"), Path("/usr/local/share/fonts"), Path("~/.fonts").expanduser()]
    for ldir in linux_dirs:
        if ldir.exists():
            for fp in ldir.rglob("*.ttf"):
                candidates.append(str(fp))
                if len(candidates) >= 12:
                    break

    return candidates

# 3. Domain Text Synthesizers
BANKS = [
    ("State Bank of India", "SBI", "SBIN"),
    ("Punjab National Bank", "PNB", "PUNB"),
    ("Canara Bank", "CAN", "CNRB"),
    ("HDFC Bank Ltd", "HDFC", "HDFC"),
    ("ICICI Bank Ltd", "ICICI", "ICIC"),
    ("Bank of Baroda", "BOB", "BARB"),
    ("Union Bank of India", "UBI", "UBIN"),
    ("Axis Bank Ltd", "AXIS", "UTIB"),
    ("Kotak Mahindra Bank", "KOTAK", "KKBK"),
    ("Indian Bank", "INDB", "IDIB"),
    ("Central Bank of India", "CBI", "CBIN"),
]

BRANCHES = [
    "Commercial Branch, New Delhi", "Nariman Point Branch, Mumbai",
    "Indiranagar Branch, Bengaluru", "Ashok Nagar Branch, Chennai",
    "Civil Lines Branch, Jaipur", "Sector 17 Branch, Chandigarh",
    "Hazratganj Branch, Lucknow", "Banjara Hills Branch, Hyderabad",
    "Park Street Branch, Kolkata", "Main Market Branch, Pune"
]

INSTITUTIONS = [
    "Apex Institute of Technology", "National College of Engineering",
    "Vanguard Polytechnic College", "Kailash Memorial Public Trust",
    "Institute of Advanced Research & Sciences", "City Global Educational Academy",
    "State Technical University", "Deccan Institute of Management"
]

def format_inr(amount: int) -> str:
    s = str(amount)
    if len(s) <= 3:
        return s
    last_three = s[-3:]
    remaining = s[:-3]
    parts = []
    while remaining:
        parts.insert(0, remaining[-2:])
        remaining = remaining[:-2]
    return ",".join(parts) + "," + last_three

def number_to_words_inr(n: int) -> str:
    ones = ["", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine",
            "Ten", "Eleven", "Twelve", "Thirteen", "Fourteen", "Fifteen", "Sixteen",
            "Seventeen", "Eighteen", "Nineteen"]
    tens = ["", "", "Twenty", "Thirty", "Forty", "Fifty", "Sixty", "Seventy", "Eighty", "Ninety"]
    
    if n == 0:
        return "Zero"
    
    def two_digits(num):
        if num < 20:
            return ones[num]
        return tens[num // 10] + (" " + ones[num % 10] if num % 10 != 0 else "")

    def three_digits(num):
        if num >= 100:
            return ones[num // 100] + " Hundred" + (" and " + two_digits(num % 100) if num % 100 != 0 else "")
        return two_digits(num)

    crores = n // 10000000
    n %= 10000000
    lakhs = n // 100000
    n %= 100000
    thousands = n // 1000
    n %= 1000
    remainder = n

    parts = []
    if crores:
        parts.append(two_digits(crores) + " Crore")
    if lakhs:
        parts.append(two_digits(lakhs) + " Lakh")
    if thousands:
        parts.append(two_digits(thousands) + " Thousand")
    if remainder:
        parts.append(three_digits(remainder))

    return "Rupees " + " ".join(parts) + " Only"

def generate_field_text(field_cat: str, bank_tuple: tuple, group_idx: int, rng: random.Random) -> str:
    bank_name, bank_code, ifsc_prefix = bank_tuple
    
    if field_cat == "FDR_REFERENCE":
        year = rng.choice([2024, 2025, 2026])
        seq = rng.randint(10000, 99999)
        template = rng.choice([
            f"FDR No: FDR-{year}-{bank_code}-{seq}",
            f"Fixed Deposit Receipt No: FD/{year}/{seq}",
            f"FDR Ref: {bank_code}/TD/{year}/{seq}",
            f"Deposit Certificate Number: {seq}-{year}",
            f"Term Deposit Receipt #{bank_code}{seq}",
            f"FDR Number: {year}/{bank_code}/{seq}"
        ])
        return template

    elif field_cat == "BANK_NAME":
        prefix = rng.choice(["", "Issuing Bank: ", "Bank Name: "])
        return f"{prefix}{bank_name.upper() if rng.random() > 0.5 else bank_name}"

    elif field_cat == "BRANCH_NAME":
        branch = rng.choice(BRANCHES)
        prefix = rng.choice(["Branch: ", "Issuing Branch: ", "Branch Office: "])
        return f"{prefix}{branch}"

    elif field_cat == "IFSC":
        branch_code = f"{rng.randint(0, 999999):06d}"
        ifsc_code = f"{ifsc_prefix}0{branch_code}"
        if not re.fullmatch(r"[A-Z]{4}0[0-9]{6}", ifsc_code):
            raise ValueError(
                f"Generated malformed synthetic IFSC: {ifsc_code!r}"
            )
        prefix = rng.choice(["IFSC Code: ", "RTGS/NEFT IFSC: ", "IFSC: ", "Bank IFSC: "])
        return f"{prefix}{ifsc_code}"

    elif field_cat == "DEPOSIT_AMOUNT":
        amt = rng.choice([
            500000, 1000000, 1500000, 2000000, 2500000, 3000000,
            5000000, 7500000, 10000000, 12500000, 25000000
        ])
        formatted = format_inr(amt)
        prefix = rng.choice([
            "Deposit Amount: Rs. ", "Principal Amount: INR ", "Sum of Rs. ",
            "Deposit Amount: ₹ ", "Amount: Rs. ", "FDR Principal: Rs. "
        ])
        cents = ".00" if rng.random() > 0.3 else ""
        return f"{prefix}{formatted}{cents}"

    elif field_cat == "AMOUNT_IN_WORDS":
        amt = rng.choice([
            500000, 1000000, 1500000, 2000000, 2500000, 3000000,
            5000000, 7500000, 10000000
        ])
        return number_to_words_inr(amt)

    elif field_cat == "ISSUE_DATE":
        d = rng.randint(1, 28)
        m = rng.randint(1, 12)
        y = rng.choice([2024, 2025, 2026])
        month_names = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"]
        fmt = rng.choice([
            f"{d:02d}/{m:02d}/{y}",
            f"{d:02d}-{month_names[m-1]}-{y}",
            f"{d:02d}-{m:02d}-{y}",
            f"{y}-{m:02d}-{d:02d}"
        ])
        prefix = rng.choice(["Date of Issue: ", "Issue Date: ", "Value Date: ", "Deposit Date: "])
        return f"{prefix}{fmt}"

    elif field_cat == "MATURITY_DATE":
        d = rng.randint(1, 28)
        m = rng.randint(1, 12)
        y = rng.choice([2029, 2030, 2031, 2032])
        month_names = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"]
        fmt = rng.choice([
            f"{d:02d}/{m:02d}/{y}",
            f"{d:02d}-{month_names[m-1]}-{y}",
            f"{d:02d}-{m:02d}-{y}",
            f"{y}-{m:02d}-{d:02d}"
        ])
        prefix = rng.choice(["Date of Maturity: ", "Maturity Date: ", "Due Date: ", "Expiry Date: "])
        return f"{prefix}{fmt}"

    elif field_cat == "INTEREST_RATE":
        rate = rng.choice([6.75, 7.00, 7.10, 7.25, 7.50, 7.75, 8.00])
        prefix = rng.choice(["Rate of Interest: ", "Interest Rate: ", "ROI: ", "Interest: "])
        suffix = rng.choice(["% p.a.", "% per annum", "%"])
        return f"{prefix}{rate:.2f}{suffix}"

    elif field_cat == "JOINT_HOLDER":
        inst = rng.choice(INSTITUTIONS)
        prefix = rng.choice([
            "In the Name of: ", "Pledged In Favor of: ", "Account Holder: ",
            "Lien Marked To: ", "Favoring: "
        ])
        return f"{prefix}{inst}"

    return "STATE BANK OF INDIA - FIXED DEPOSIT"

# 4. Image Rendering & Augmentations
def render_text_line_image(
    text: str,
    font_path: str,
    font_size: int,
    quality_category: str,
    rng: random.Random
) -> tuple[Image.Image, dict]:
    try:
        font = ImageFont.truetype(font_path, font_size)
    except Exception:
        font = ImageFont.load_default()

    # Measure text bounding box
    dummy_img = Image.new("RGB", (10, 10))
    draw = ImageDraw.Draw(dummy_img)
    bbox = draw.textbbox((0, 0), text, font=font)
    text_w = bbox[2] - bbox[0]
    text_h = bbox[3] - bbox[1]

    # Add padding
    pad_x = rng.randint(20, 36)
    pad_y = rng.randint(12, 20)
    w = max(text_w + pad_x * 2, 120)
    h = max(text_h + pad_y * 2, 34)

    # Base background (neutral paper tones)
    bg_tone = rng.choice([
        (255, 255, 255), (252, 252, 250), (248, 248, 246),
        (245, 246, 242), (250, 249, 245)
    ])
    img = Image.new("RGB", (w, h), bg_tone)
    draw = ImageDraw.Draw(img)

    # Text ink color (black / dark charcoal / deep navy)
    ink_color = rng.choice([
        (15, 18, 22), (25, 28, 32), (10, 20, 40), (30, 30, 30)
    ])

    text_x = pad_x - bbox[0]
    text_y = pad_y - bbox[1]
    draw.text((text_x, text_y), text, fill=ink_color, font=font)

    transform_meta = {
        "base_width": w,
        "base_height": h,
        "pad_x": pad_x,
        "pad_y": pad_y,
        "bg_tone": bg_tone,
        "ink_color": ink_color,
        "font_size": font_size
    }

    # Quality-specific augmentations
    if quality_category == "PRISTINE_DIGITAL":
        # Sharp vector-like rendering
        transform_meta["noise"] = 0.0
        transform_meta["rotation"] = 0.0

    elif quality_category == "CLEAN_SCAN_300DPI":
        # Slight antialiasing softness
        if rng.random() > 0.5:
            img = img.filter(ImageFilter.GaussianBlur(radius=0.35))
        transform_meta["noise"] = 0.02
        transform_meta["rotation"] = 0.0

    elif quality_category == "MODERATE_NOISE_200DPI":
        # Mild Gaussian blur and sensor noise
        blur_rad = rng.uniform(0.4, 0.7)
        img = img.filter(ImageFilter.GaussianBlur(radius=blur_rad))
        
        # Add light Gaussian noise
        arr = np.array(img, dtype=np.float32)
        noise = rng.gauss(0, 4.0) * np.random.randn(*arr.shape)
        arr = np.clip(arr + noise, 0, 255).astype(np.uint8)
        img = Image.fromarray(arr)

        transform_meta["blur_radius"] = round(blur_rad, 2)
        transform_meta["noise_std"] = 4.0

    elif quality_category == "DEGRADED_SCAN":
        # Slight rotation, illumination gradient, and mild JPEG compression
        rot_angle = rng.uniform(-1.2, 1.2)
        img = img.rotate(rot_angle, resample=Image.Resampling.BILINEAR, fillcolor=bg_tone)

        # Uneven lighting gradient
        arr = np.array(img, dtype=np.float32)
        gradient = np.linspace(rng.uniform(0.92, 0.98), rng.uniform(1.0, 1.05), w)
        arr = arr * gradient[np.newaxis, :, np.newaxis]
        arr = np.clip(arr, 0, 255).astype(np.uint8)
        img = Image.fromarray(arr)

        transform_meta["rotation"] = round(rot_angle, 2)
        transform_meta["illumination_gradient"] = True

    return img, transform_meta

# 5. Master Generator Routine
def generate_synthetic_dataset(data_root: Path, target_samples: int = 350, seed: int = 42):
    rng = random.Random(seed)
    np.random.seed(seed)

    fonts = get_available_font_paths()
    if not fonts:
        sys.stderr.write("[ERROR]: No TrueType fonts detected in standard OS locations.\n")
        sys.exit(1)

    line_images_dir = data_root / "line_images"
    line_images_dir.mkdir(parents=True, exist_ok=True)

    categories = [
        "FDR_REFERENCE",
        "BANK_NAME",
        "BRANCH_NAME",
        "IFSC",
        "DEPOSIT_AMOUNT",
        "AMOUNT_IN_WORDS",
        "ISSUE_DATE",
        "MATURITY_DATE",
        "INTEREST_RATE",
        "JOINT_HOLDER"
    ]

    # 35 groups * 10 categories = 350 samples
    num_groups = max(1, target_samples // len(categories))
    
    qualities = [
        ("PRISTINE_DIGITAL", 0.25),
        ("CLEAN_SCAN_300DPI", 0.35),
        ("MODERATE_NOISE_200DPI", 0.25),
        ("DEGRADED_SCAN", 0.15)
    ]
    quality_choices = [q[0] for q in qualities]
    quality_weights = [q[1] for q in qualities]

    generated_count = 0
    generated_records = []

    print(f"\n[INFO]: Initializing FDR synthetic OCR crop generation...")
    print(f"[INFO]: Target Sample Count : {target_samples}")
    print(f"[INFO]: Number of Groups    : {num_groups} synthetic document families")
    print(f"[INFO]: Categories per Group: {len(categories)}")
    print(f"[INFO]: Destination Folder  : {line_images_dir}\n")

    for g_idx in range(1, num_groups + 1):
        group_id = f"synth_group_{g_idx:03d}"
        doc_id = f"doc_synth_fdr_{g_idx:03d}"
        bank = rng.choice(BANKS)
        group_font = rng.choice(fonts)

        for cat in categories:
            sample_idx = generated_count + 1
            sample_id = f"synth_{sample_idx:04d}_{cat.lower()}"

            text = generate_field_text(cat, bank, g_idx, rng)
            font_size = rng.choice([16, 18, 20, 22, 24])
            quality = rng.choices(quality_choices, weights=quality_weights, k=1)[0]

            img, transform_meta = render_text_line_image(
                text=text,
                font_path=group_font,
                font_size=font_size,
                quality_category=quality,
                rng=rng
            )

            # File paths
            img_filename = f"{sample_id}.png"
            img_path = line_images_dir / img_filename
            gt_path = line_images_dir / f"{sample_id}.gt.txt"
            meta_path = line_images_dir / f"{sample_id}.meta.json"

            # Save PNG
            img.save(img_path, format="PNG", optimize=True)

            # Save exact ground truth transcription
            with open(gt_path, "w", encoding="utf-8") as f:
                f.write(text.strip())

            # Save sidecar metadata
            meta_record = {
                "sample_id": sample_id,
                "image_filename": img_filename,
                "ground_truth_text": text.strip(),
                "document_id": doc_id,
                "source_group_id": group_id,
                "page_number": 1,
                "crop_coordinates": {"x0": 0, "y0": 0, "x1": img.width, "y1": img.height},
                "image_dimensions": {"width": img.width, "height": img.height, "channels": 3},
                "field_category": cat,
                "provenance_category": "SYNTHETIC_GENERATED",
                "image_quality_category": quality,
                "script": "LATIN_ENGLISH",
                "validation_status": "VERIFIED_SYNTHETIC",
                "font_name": Path(group_font).name,
                "font_size": font_size,
                "random_seed": seed,
                "transformation_parameters": transform_meta
            }

            with open(meta_path, "w", encoding="utf-8") as f:
                json.dump(meta_record, f, indent=2)

            generated_records.append(meta_record)
            generated_count += 1

    print(f"[SUCCESS]: Generated {generated_count} synthetic line crops across {num_groups} groups.")
    return generated_count

def main():
    parser = argparse.ArgumentParser(description="Generate synthetic FDR line crops for OCR training & evaluation.")
    parser.add_argument("--data-root", type=str, default=None, help="Path to FDR_OCR_DATA_ROOT")
    parser.add_argument("--count", type=int, default=350, help="Target number of samples (default: 350)")
    parser.add_argument("--seed", type=int, default=42, help="Fixed random seed for reproducibility")
    args = parser.parse_args()

    data_root = resolve_data_root(args.data_root)
    ensure_directory_structure(data_root)
    generate_synthetic_dataset(data_root, target_samples=args.count, seed=args.seed)

if __name__ == "__main__":
    main()
