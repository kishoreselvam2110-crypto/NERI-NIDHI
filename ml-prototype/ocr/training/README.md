# FDR Guardian AI — OCR Training Environment Specification
**SIH 2026 Problem Statement**: SIH26265 — Streamline of Security Deposit / FDR Portal  
**Track**: Dedicated Domain-Specialized OCR Model Development  
**Phase**: Phase 3B — Final Model Source Correction & Container Verification  
**Status**: DOCKER BUILD & TOOLCHAIN VERIFICATION COMPLETED SUCCESSFULLY

---

## 1. Overview & Verification Status

In this final Phase 3B update, the training container definition ([`Dockerfile.tesstrain`](file:///c:/Users/Kishore/OneDrive/Desktop/SIH%202026/ml-prototype/ocr/training/Dockerfile.tesstrain)) was corrected, rebuilt, and verified against verified upstream sources:

1. **Upstream Starting Model Verified & Tested:**
   - **Repository:** `https://github.com/tesseract-ocr/tessdata_best`
   - **Verified Commit:** `9ddc24e750eec0994223a9edc3fcb434a2244f3b` (*"Initial import (on behalf of Ray)"*)
   - **Download URL:** `https://raw.githubusercontent.com/tesseract-ocr/tessdata_best/9ddc24e750eec0994223a9edc3fcb434a2244f3b/eng.traineddata`
   - **Verified File Size:** **15,400,601 bytes**
   - **Verified SHA-256 Checksum:** `8280aed0782fe27257a68ea10fe7ef324ca0f8d85bd2fd145d1c2b560bcb66ba`
   - **SHA-256 Validation:** Passed inside Docker container (`eng.traineddata: OK`).
2. **Immutable `tesstrain` Pinning:**
   - **Repository:** `https://github.com/tesseract-ocr/tesstrain.git`
   - **Pinned Commit:** `405346a3a67d8e4e049341d1da6a4b752e0b8351`
   - **Detached HEAD Verification:** Checked and confirmed (`git rev-parse HEAD` returns `405346a...`).
3. **Docker Build Result:**
   - **Command:** `docker build --progress=plain -t fdr-ocr-training:5.3.4 -f ml-prototype/ocr/training/Dockerfile.tesstrain .`
   - **Outcome:** **SUCCESS (Exit Code 0)**. Successfully exported and unpacked as `docker.io/library/fdr-ocr-training:5.3.4`.
4. **Training Toolchain Verification Inside Container:**
   - Executed: `docker run --rm --entrypoint bash fdr-ocr-training:5.3.4 -lc 'tesseract --version && command -v lstmtraining && command -v combine_tessdata && command -v unicharset_extractor && command -v merge_unicharsets && command -v combine_lang_model'`
   - **Tesseract Version:** `tesseract 5.3.4` (compiled with Leptonica 1.84.1, libjpeg, libpng, libtiff, zlib, AVX2, FMA, SSE4.1, OpenMP).
   - **Training Utilities:**
     - `/usr/local/bin/lstmtraining` (VERIFIED)
     - `/usr/local/bin/combine_tessdata` (VERIFIED)
     - `/usr/local/bin/unicharset_extractor` (VERIFIED)
     - `/usr/local/bin/merge_unicharsets` (VERIFIED)
     - `/usr/local/bin/combine_lang_model` (VERIFIED)

---

## 2. Directory Contents

```
ml-prototype/ocr/training/
├── Dockerfile.tesstrain          # Pinned Ubuntu container (Tesseract 5.3.4, Leptonica 1.84.1, tesstrain)
├── environment-audit.md         # Host hardware, Docker, WSL2, and memory audit report
├── model-compatibility-report.md# Deep binary audit of eng.traineddata vs tessdata_best
├── CHARACTER_SET_REPORT.md      # Comprehensive 67-unichar inventory, OOV analysis, recoder surgery
├── TRAINING_CONFIGURATION.md    # Exact hyperparameter specification, listfile flags, invariants
├── README.md                    # This developer & operations specification
└── scripts/
    ├── verify_character_set.py   # Manifest character audit and OOV verification script
    ├── prepare_training_lists.py # Generates .gt.txt files, train_listfile.txt, and eval_listfile.txt
    └── run_container_training.sh # End-to-end containerized execution script
```

---

## 3. Host System Telemetry & Resource Budget

```
[HOST SYSTEM TELEMETRY (POST-BUILD)]
------------------------------------------------------------------------------------------------------------------------
Total Host Physical RAM      : 15.69 GB
Available Host Free RAM      : 1.59 GB (WSL2 / Docker Desktop active)
Available Host Disk Space    : 68.23 GB Free (Drive C:)
Docker Engine Version        : Docker Desktop 4.92.0 / Engine 29.8.0 Linux/amd64
Container Image Tag          : fdr-ocr-training:5.3.4 (Built & Verified)
Training Memory Allocation   : 1.2 GB - 1.5 GB (-m 1.5g) recommended to protect host memory stability
Worker Concurrency           : Single-worker (-j1) mandatory under current host RAM
------------------------------------------------------------------------------------------------------------------------
```

---

## 4. Operational Instructions: Future Phase 4 Training Execution

When authorized to initiate Phase 4 (neural backpropagation):

```powershell
# Execute containerized training mounting external dataset volume outside Git
docker run --rm `
  -m 1.5g `
  -v "C:\Users\Kishore\AppData\Local\Temp\fdr_ocr_research_data:/data" `
  -v "${PWD}/ml-prototype/ocr/training/scripts:/scripts:ro" `
  fdr-ocr-training:5.3.4 `
  bash /scripts/run_container_training.sh
```

---

## 5. Regulatory & Application Isolation Notice

> [!IMPORTANT] Production Model Isolation
> All changes are restricted strictly to container build definitions and research reports. Root [`eng.traineddata`](file:///c:/Users/Kishore/OneDrive/Desktop/SIH%202026/eng.traineddata) (SHA-256: `5dc5d8d6...`), production OCR engine source files, Next.js API routes, and Prisma schemas remain **100% untouched**. All 13 production OCR unit tests pass.
