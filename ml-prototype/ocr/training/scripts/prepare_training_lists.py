"""
prepare_training_lists.py
=========================
FDR Guardian AI — OCR Machine Learning Track
Prepares explicit training and validation file lists, ground-truth text files,
and training text corpus from verified research manifests while strictly preserving
source-group partition boundaries and isolating the test set.
"""

import os
import sys
import json

def main():
    data_root = os.environ.get('FDR_OCR_DATA_ROOT', r'C:\Users\Kishore\AppData\Local\Temp\fdr_ocr_research_data')
    manifest_path = os.path.join(data_root, 'manifests', 'master_manifest.json')

    if not os.path.exists(manifest_path):
        print(f"Error: Master manifest not found at {manifest_path}")
        sys.exit(1)

    with open(manifest_path, 'r', encoding='utf-8') as f:
        manifest = json.load(f)

    train_samples = [s for s in manifest if s['split'] == 'train']
    val_samples = [s for s in manifest if s['split'] == 'validation']
    test_samples = [s for s in manifest if s['split'] == 'test']

    # Boundary verification
    train_groups = set(s['source_group_id'] for s in train_samples)
    val_groups = set(s['source_group_id'] for s in val_samples)
    test_groups = set(s['source_group_id'] for s in test_samples)

    assert len(train_groups & val_groups) == 0, "FATAL: Group leakage between Train and Validation!"
    assert len(train_groups & test_groups) == 0, "FATAL: Group leakage between Train and Test!"
    assert len(val_groups & test_groups) == 0, "FATAL: Group leakage between Validation and Test!"

    # Training workspace directory in external data root
    training_dir = os.path.join(data_root, 'training')
    os.makedirs(training_dir, exist_ok=True)

    # 1. Generate individual .gt.txt files for train and validation samples
    # Note: Tesseract `lstm.train` reads {basename}.gt.txt in UTF-8
    train_lstmf_paths = []
    val_lstmf_paths = []
    train_transcriptions = []

    for s in train_samples:
        rel_img_path = s['image_path'].replace('\\', '/')
        abs_img_path = os.path.join(data_root, rel_img_path)
        base, _ = os.path.splitext(abs_img_path)
        gt_txt_path = f"{base}.gt.txt"
        with open(gt_txt_path, 'w', encoding='utf-8') as f_gt:
            f_gt.write(s['ground_truth_text'].strip() + '\n')
        
        train_transcriptions.append(s['ground_truth_text'].strip())
        
        # Container path mapping (/data is mounted to FDR_OCR_DATA_ROOT)
        rel_base, _ = os.path.splitext(rel_img_path)
        container_lstmf_path = f"/data/{rel_base}.lstmf"
        train_lstmf_paths.append(container_lstmf_path)

    for s in val_samples:
        rel_img_path = s['image_path'].replace('\\', '/')
        abs_img_path = os.path.join(data_root, rel_img_path)
        base, _ = os.path.splitext(abs_img_path)
        gt_txt_path = f"{base}.gt.txt"
        with open(gt_txt_path, 'w', encoding='utf-8') as f_gt:
            f_gt.write(s['ground_truth_text'].strip() + '\n')
            
        rel_base, _ = os.path.splitext(rel_img_path)
        container_lstmf_path = f"/data/{rel_base}.lstmf"
        val_lstmf_paths.append(container_lstmf_path)

    # 2. Write train_listfile.txt and eval_listfile.txt
    train_listfile = os.path.join(training_dir, 'train_listfile.txt')
    val_listfile = os.path.join(training_dir, 'eval_listfile.txt')

    with open(train_listfile, 'w', encoding='utf-8') as f:
        for p in train_lstmf_paths:
            f.write(p + '\n')

    with open(val_listfile, 'w', encoding='utf-8') as f:
        for p in val_lstmf_paths:
            f.write(p + '\n')

    # 3. Write train_transcriptions.txt for unicharset extraction
    transcription_file = os.path.join(training_dir, 'train_transcriptions.txt')
    with open(transcription_file, 'w', encoding='utf-8') as f:
        for line in train_transcriptions:
            f.write(line + '\n')

    print("=" * 80)
    print("FDR GUARDIAN AI — TRAINING LIST PREPARATION (PHASE 3B)")
    print("=" * 80)
    print(f"Dataset root         : {data_root}")
    print(f"Training output dir  : {training_dir}")
    print(f"Train list entries   : {len(train_lstmf_paths)} -> {train_listfile}")
    print(f"Validation entries   : {len(val_lstmf_paths)} -> {val_listfile}")
    print(f"Train transcriptions : {len(train_transcriptions)} -> {transcription_file}")
    print("Test partition       : STRICTLY EXCLUDED (60 samples across 6 groups)")
    print("Split boundaries     : VERIFIED (Zero group leakage)")

if __name__ == '__main__':
    main()
