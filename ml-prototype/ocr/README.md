# FDR Guardian AI — OCR Machine Learning Prototype
**SIH 2026 Problem Statement**: SIH26265 — Streamline of Security Deposit / FDR Portal  
**Track**: Dedicated Domain-Specialized OCR Model Development  
**Phase**: Phase 3B — Controlled Tesseract LSTM Fine-Tuning Experiment  
**Status**: PHASE 3B SPECIFICATION & AUDIT COMPLETE

---

## 1. Overview & Objectives

The **FDR Guardian AI OCR ML Track** develops a domain-specialized, offline-capable machine learning model (`fdr_eng.traineddata`) fine-tuned on verified Fixed Deposit Receipt (FDR) typography, banking codes, and Indian currency notations.

### Progress Summary Across Phases:
- **Phase 1 (Complete):** Comprehensive codebase audit of production OCR pipeline (`ocrEngine.ts`, `pdfRasterizer.ts`, `elaAndLayoutAnalyzer.ts`). Evaluated Tesseract LSTM fine-tuning vs. PaddleOCR. Delivered `docs/ml/ocr-phase-1-audit.md`.
- **Phase 2 (Complete):** Privacy-first research dataset preparation in external storage `$FDR_OCR_DATA_ROOT` (350 synthetic line crops across 35 independent source groups: 240 train, 50 val, 60 test). Evaluated production Tesseract.js baseline (CER $0.54\%$, WER $2.81\%$, Exact Match $90.00\%$). Delivered `docs/ml/ocr-phase-2-pilot-evaluation.md`.
- **Phase 3A (Complete):** Host virtualization audit, deep binary analysis of production `./eng.traineddata` (identified as `tessdata_fast` integerized int8 model, unsuitable for training), pinned floating-point `tessdata_best` starting model, and designed `Dockerfile.tesstrain`. Delivered `docs/ml/ocr-phase-3a-report.md`.
- **Phase 3B (Complete):** Gate 0 system check (Docker daemon stopped; host RAM $3.98\,\text{GB}$ available), character set audit ($67$ unichars, $0$ OOV characters, `₹` `U+20B9` mapping), split preservation (explicit listfiles with zero group leakage), and reproducible pipeline automation (`run_container_training.sh`). Delivered `docs/ml/ocr-phase-3b-training-report.md`.

---

## 2. Directory Architecture & Execution Workflow

```
ml-prototype/ocr/
├── README.md                      # Master OCR ML prototype documentation
├── requirements.txt               # Pinned Python dependencies (Pillow, opencv-python, numpy)
├── scripts/                       # Dataset & baseline evaluation scripts
│   ├── generate_synthetic_crops.py# Programmatic generator for realistic banking line crops
│   ├── prepare_manifest.py        # Manifest builder with group-level 70/15/15 splitting
│   ├── run_baseline_tesseractjs.mjs# Production Tesseract.js WASM offline evaluation runner
│   └── evaluate_model.py          # CER, WER, and exact-match metric evaluator
└── training/                      # Phase 3 containerized training infrastructure
    ├── Dockerfile.tesstrain       # Pinned Ubuntu container (Tesseract 5.3.4, Leptonica 1.84.1, tesstrain)
    ├── environment-audit.md      # Host hardware, Docker, WSL2, and memory audit report
    ├── model-compatibility-report.md # Deep binary audit of eng.traineddata vs tessdata_best
    ├── CHARACTER_SET_REPORT.md   # 67-unichar inventory, OOV analysis, and recoder surgery
    ├── TRAINING_CONFIGURATION.md # Exact hyperparameter specification, listfile flags, invariants
    ├── README.md                 # Training developer & operations guide
    └── scripts/
        ├── verify_character_set.py   # Manifest character audit and OOV verification script
        ├── prepare_training_lists.py # Generates .gt.txt files, train_listfile.txt, and eval_listfile.txt
        └── run_container_training.sh # End-to-end containerized execution script
```

---

## 3. External Data Directory (`$env:FDR_OCR_DATA_ROOT`)

To maintain complete isolation from the Git repository, all image files, crops, manifests, and predictions reside strictly outside the repository in external storage:

```
$FDR_OCR_DATA_ROOT/
├── line_images/                   # 350 generated line crops (.png, .gt.txt, .meta.json)
├── manifests/
│   ├── master_manifest.json (.csv)# Complete dataset ledger (350 samples, 35 groups)
│   ├── train_manifest.json (.csv) # 24 groups (240 samples)
│   ├── val_manifest.json (.csv)   # 5 groups (50 samples)
│   └── test_manifest.json (.csv)  # 6 groups (60 samples)
├── training/
│   ├── train_listfile.txt         # Explicit 240 container paths to .lstmf files
│   ├── eval_listfile.txt          # Explicit 50 container paths to .lstmf files
│   └── train_transcriptions.txt   # 240 UTF-8 ground-truth text lines
├── evaluation/
│   ├── raw_baseline_predictions.json # Raw Tesseract.js WASM predictions
│   └── baseline_metrics.json         # CER, WER, and exact-match baseline results
└── models/phase-3b/               # Phase 3B model artifacts (outside Git)
    ├── extracted/                 # Extracted base float32 LSTM components
    ├── starter/                   # Starter traineddata with merged unicharset (113 classes)
    ├── checkpoints/               # Intermediate training checkpoints
    └── fdr_eng_float32.traineddata# Final candidate fine-tuned research model
```

---

## 4. Operational Reproduction Instructions

### Step 1: Environment Setup
Ensure `FDR_OCR_DATA_ROOT` points to external storage:
```powershell
$env:FDR_OCR_DATA_ROOT = "C:\Users\Kishore\AppData\Local\Temp\fdr_ocr_research_data"
```

### Step 2: Prepare Training Listfiles & Transcriptions
Generates container-mapped file lists and ground-truth text while verifying zero group leakage:
```bash
python ml-prototype/ocr/training/scripts/prepare_training_lists.py
```

### Step 3: Verify Character Inventory & OOV Status
Verifies all 67 training characters and confirms zero out-of-vocabulary characters in validation and test:
```bash
python ml-prototype/ocr/training/scripts/verify_character_set.py
```

### Step 4: Container Training Execution (When Docker Desktop is Active)
```powershell
# 1. Build the training container image
docker build -t fdr-ocr-training:5.3.4 -f ml-prototype/ocr/training/Dockerfile.tesstrain .

# 2. Run containerized training (constrained to 2.5 GB RAM to protect host memory)
docker run --rm `
  -m 2.5g `
  -v "${env:FDR_OCR_DATA_ROOT}:/data" `
  -v "${PWD}/ml-prototype/ocr/training/scripts:/scripts:ro" `
  fdr-ocr-training:5.3.4 `
  bash /scripts/run_container_training.sh
```

---

## 5. Model Provenance & Checksum Ledger

| Model Entity | Upstream Origin / Path | SHA-256 Checksum | Precision | Status |
| :--- | :--- | :--- | :--- | :--- |
| **Production Model** | `./eng.traineddata` (Root) | `5dc5d8d640a212c9d6184921ba103b186f50e0fed9ee716c53e6b312b400d747` | Integerized (`int8`) | **Untouched** |
| **Base Training Seed**| `tessdata_best` (Commit `4aed930`) | `525287f39446d5c6436ba33b37a344cae9754751ab2f2ea412ff3e7dd388048f` | Floating-point (`float32`) | **Verified** |
| **Candidate Output** | `/data/models/phase-3b/fdr_eng_float32.traineddata` | To be computed post-run | Floating-point (`float32`) | **Research Artifact** |

---

## 6. Known Limitations & Regulatory Disclaimers

> [!WARNING] Synthetic Data Boundary
> All research data in Phase 2 and Phase 3B consists strictly of `SYNTHETIC_GENERATED` samples. Performance on synthetic line crops **MUST NOT** be represented as real-world accuracy on actual institutional Fixed Deposit receipts. Real bank certificates exhibit physical paper degradation, low-DPI scan artifacts, non-standard fonts, skew, and complex stamp overlaps.

> [!CAUTION] Production Model Isolation
> The candidate research model is stored strictly outside Git and is **NOT** integrated into the Next.js application runtime or production OCR engine. Production verification remains governed by statutory multi-pipeline cross-checks (barcode verification, bank sandbox gateway, ELA forensics).
