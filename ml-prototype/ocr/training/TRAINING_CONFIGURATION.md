# FDR Guardian AI — Tesseract LSTM Fine-Tuning Configuration Specification
## Phase 3B: Controlled Research Training Parameters & Invariants

- **Project:** FDR Guardian AI
- **Problem Statement:** SIH26265 — Streamline of Security Deposit / FDR Portal
- **Phase:** OCR ML Phase 3B (Controlled Tesseract LSTM Fine-Tuning)
- **Branch:** `feature/fdr-ocr-ml`
- **Date:** 2026-11-04

---

## 1. System & Resource Boundaries

| Parameter | Specification | Verification & Justification |
| :--- | :--- | :--- |
| **Container Engine** | Docker Engine 29.8.0 / Ubuntu 22.04 LTS | Isolated container execution; prevents host toolchain contamination |
| **OCR Framework** | Tesseract OCR 5.3.4 (with training tools) | Official, pinned upstream version with Leptonica 1.84.1 |
| **Host Total RAM** | 15.69 GB | Audited via host OS system telemetry |
| **Host Available RAM** | **3.98 GB** (at audit time) | **Constraint:** Docker VM memory allocation MUST be bounded to $\le 2.5\,\text{GB}$ |
| **Host Disk Space** | 293.07 GB Total / **69.98 GB Free** | Well in excess of the 10 GB requirement for models and checkpoints |
| **Worker Concurrency**| Single-worker (`-j1`) | Prevents CPU/RAM thrashing under constrained host memory |
| **Data Root** | `$FDR_OCR_DATA_ROOT` $\rightarrow$ `/data` | Mounted volume outside Git (`C:\Users\...\Temp\fdr_ocr_research_data`) |

---

## 2. Model Lineage & Integrity Specification

```
[MODEL PROVENANCE & ISOLATION MATRIX]
------------------------------------------------------------------------------------------------------------------------
Model Entity                  File Location                                    SHA-256 Checksum                      Role
------------------------------------------------------------------------------------------------------------------------
Production App Model (Root)   ./eng.traineddata                                5dc5d8d640a212c9d618...b400d747       READ-ONLY INFERENCE
                              Size: 5,199,098 bytes (int8 quantized)                                                 STRICTLY UNTOUCHED
------------------------------------------------------------------------------------------------------------------------
Target Starting Seed Model    /opt/models/tessdata_best/eng.traineddata        8280aed0782fe27257a6...bcb66ba       TRAINING SEED
                              Size: 15,400,601 bytes (float32 neural weights)                                        COMMIT: 9ddc24e
------------------------------------------------------------------------------------------------------------------------
Candidate Research Output     /data/models/phase-3b/fdr_eng_float32.traineddata Computed post-training              RESEARCH ARTIFACT
                              Stored strictly outside Git                                                            NEVER MERGED IN 3B
------------------------------------------------------------------------------------------------------------------------
```

> [!CAUTION] Production Model Protection Invariant
> The production root file `./eng.traineddata` MUST NEVER be overwritten or passed as `--continue_from`. Attempting to train on `./eng.traineddata` fails immediately because it is an integerized `tessdata_fast` model (`lstmtrainer.cpp` throws `Cannot train on integerized model!`).

---

## 3. Dataset Splitting & Boundary Invariants

Upstream `tesstrain` uses a default pseudo-random 90/10 split across all line images. **This behavior is strictly prohibited** because it breaks source-group boundaries and causes data leakage between perturbed variants of the same synthetic source document.

### Explicit Partition Invariants:
1. **Training Partition:** Exactly **240 samples** spanning **24 independent source groups**.
2. **Validation Partition:** Exactly **50 samples** spanning **5 independent source groups**.
3. **Test Partition:** Exactly **60 samples** spanning **6 independent source groups**.
4. **Group Isolation Proof:**
   $$\mathcal{G}_{\text{train}} \cap \mathcal{G}_{\text{val}} = \emptyset, \quad \mathcal{G}_{\text{train}} \cap \mathcal{G}_{\text{test}} = \emptyset, \quad \mathcal{G}_{\text{val}} \cap \mathcal{G}_{\text{test}} = \emptyset$$
5. **Test Set Exclusion:** All 60 test samples are strictly excluded from listfiles, training commands, and checkpoint validation.

### Explicit Listfile Flags:
Instead of relying on Makefile splitting, `lstmtraining` is invoked with explicit, pre-verified lists:
- `--train_listfile /data/training/train_listfile.txt` (240 `.lstmf` lines)
- `--eval_listfile /data/training/eval_listfile.txt` (50 `.lstmf` lines)

---

## 4. Exact Hyperparameter Configuration

The fine-tuning run uses conservative, bounded hyperparameters calibrated for transfer learning on a small domain-specific dataset (240 training lines) to prevent catastrophic forgetting:

```bash
lstmtraining \
  --model_output /data/models/phase-3b/checkpoints/fdr_eng \
  --continue_from /data/models/phase-3b/extracted/eng.lstm \
  --old_traineddata /opt/models/tessdata_best/eng.traineddata \
  --traineddata /data/models/phase-3b/starter/eng/eng.traineddata \
  --train_listfile /data/training/train_listfile.txt \
  --eval_listfile /data/training/eval_listfile.txt \
  --learning_rate 0.0005 \
  --max_iterations 5000 \
  --target_error_rate 0.01 \
  --debug_interval 0
```

### Detailed Parameter Rationale:

| Parameter | Value | Rationale |
| :--- | :--- | :--- |
| `--learning_rate` | `0.0005` ($5 \times 10^{-4}$) | Low learning rate for fine-tuning. Prevents disrupting existing English LSTM weights while training the new `U+20B9` output class. |
| `--max_iterations` | `5000` | Bounded iteration ceiling. For 240 samples, 5000 iterations represents $\approx 20.8$ effective epochs, providing sufficient steps for convergence without excessive overfitting. |
| `--target_error_rate` | `0.01` ($1.0\%$) | Documented optional early stopping threshold (not a guaranteed accuracy target). |
| `--debug_interval` | `0` | Displays standard baseline training and evaluation metrics per validation iteration without excessive raw character dumps. |
| `--old_traineddata` | `/opt/.../eng.traineddata` | Supplies the base model with the 112-class unicharset, triggering Tesseract's recoder expansion surgery for the 113-class merged model. |
| `--traineddata` | `/data/.../eng.traineddata` | The starter model containing the expanded unicharset (with `₹` `U+20B9`). |
| `--model_output` | `/data/models/phase-3b/...` | Prefix path for saving intermediate checkpoints (`fdr_eng_checkpoint`). |

---

## 5. Artifact Directory Layout Outside Git

All artifacts are persisted to the external storage volume (`/data` $\rightarrow$ `$FDR_OCR_DATA_ROOT`), preventing large binary blobs from polluting the Git repository:

```
$FDR_OCR_DATA_ROOT/
├── line_images/                    # 350 line crops (.png) + ground-truth text (.gt.txt)
├── manifests/                      # master_manifest.json, provenance logs
├── training/                       # Phase 3B training preparation artifacts
│   ├── train_listfile.txt          # 240 paths to training .lstmf files
│   ├── eval_listfile.txt           # 50 paths to validation .lstmf files
│   └── train_transcriptions.txt    # 240 ground-truth text lines
└── models/phase-3b/                # Phase 3B model artifacts
    ├── extracted/                  # Extracted base LSTM components
    │   ├── eng.lstm
    │   ├── eng.lstm-unicharset
    │   └── eng.lstm-recoder
    ├── starter/                    # Intermediate starter traineddata with merged unicharset
    │   └── eng/eng.traineddata
    ├── checkpoints/                # Periodic training checkpoints
    │   └── fdr_eng_checkpoint
    ├── fdr_eng_float32.traineddata # Exported candidate research model
    ├── fdr_eng_float32.sha256      # SHA-256 verification hash
    └── training.log                # Complete stdout/stderr training telemetry
```

---

## 6. Execution Command Flow

When Docker Desktop is active on the host, the complete fine-tuning workflow executes in one command:

```powershell
# 1. Build the pinned training container
docker build -t fdr-ocr-training:5.3.4 -f ml-prototype/ocr/training/Dockerfile.tesstrain .

# 2. Execute training pipeline mounting the external dataset volume
docker run --rm `
  -v "C:\Users\Kishore\AppData\Local\Temp\fdr_ocr_research_data:/data" `
  -v "${PWD}/ml-prototype/ocr/training/scripts:/scripts:ro" `
  fdr-ocr-training:5.3.4 `
  bash /scripts/run_container_training.sh
```
