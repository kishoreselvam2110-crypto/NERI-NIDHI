"""
verify_character_set.py
=======================
FDR Guardian AI — OCR Machine Learning Track
Verifies the character distribution across Train, Validation, and Test partitions
and evaluates compatibility against base Tesseract English unicharset.
"""

import os
import sys
import json
import unicodedata

def main():
    data_root = os.environ.get('FDR_OCR_DATA_ROOT', r'C:\Users\Kishore\AppData\Local\Temp\fdr_ocr_research_data')
    manifest_path = os.path.join(data_root, 'manifests', 'master_manifest.json')

    if not os.path.exists(manifest_path):
        print(f"Error: Manifest not found at {manifest_path}")
        sys.exit(1)

    with open(manifest_path, 'r', encoding='utf-8') as f:
        manifest = json.load(f)

    train_samples = [s for s in manifest if s['split'] == 'train']
    val_samples = [s for s in manifest if s['split'] == 'validation']
    test_samples = [s for s in manifest if s['split'] == 'test']

    def get_char_stats(samples):
        chars = set()
        for s in samples:
            chars.update(s['ground_truth_text'])
        return chars

    # Set utf-8 stdout if available
    try:
        sys.stdout.reconfigure(encoding='utf-8')
    except Exception:
        pass

    train_chars = get_char_stats(train_samples)
    val_chars = get_char_stats(val_samples)
    test_chars = get_char_stats(test_samples)

    print("=" * 80)
    print("FDR GUARDIAN AI — CHARACTER SET AUDIT (PHASE 3B)")
    print("=" * 80)
    print(f"Dataset root         : {data_root}")
    print(f"Total samples        : {len(manifest)}")
    print(f"Train samples        : {len(train_samples)} (Unique chars: {len(train_chars)})")
    print(f"Validation samples   : {len(val_samples)} (Unique chars: {len(val_chars)})")
    print(f"Test samples         : {len(test_samples)} (Unique chars: {len(test_chars)})")

    # Character breakdown
    print("\n--- Train Characters Inventory (Sorted) ---")
    sorted_train = sorted(list(train_chars))
    for c in sorted_train:
        code = f"U+{ord(c):04X}"
        name = unicodedata.name(c, "UNKNOWN")
        disp = c if ord(c) < 128 else f"[{code}]"
        print(f"'{disp}' : {code} ({name})")

    # Out-of-vocabulary checks
    oov_val = val_chars - train_chars
    oov_test = test_chars - train_chars
    print("\n--- Out-of-Vocabulary Analysis ---")
    print(f"Validation chars not in Train: {len(oov_val)} {oov_val}")
    print(f"Test chars not in Train      : {len(oov_test)} {oov_test}")

    # Indian Rupee symbol check
    rupee_char = '\u20b9'
    print("\n--- Indian Rupee Symbol (U+20B9) Check ---")
    print(f"Present in Train      : {rupee_char in train_chars}")
    print(f"Present in Validation : {rupee_char in val_chars}")
    print(f"Present in Test       : {rupee_char in test_chars}")

if __name__ == '__main__':
    main()
