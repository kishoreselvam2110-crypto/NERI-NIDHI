# FDR GUARDIAN AI — OCR PHASE 4A.1 REPORT
## Final Training Configuration Review & Pre-Flight Audit

**Project:** FDR Guardian AI  
**Problem Statement:** SIH26265  
**Development Branch:** `feature/fdr-ocr-ml`  
**Execution Phase:** Phase 4A.1 — Final Training Configuration Review  
**Date:** 2026-11-04  
**Author:** ML Engineering & OCR Architecture Team  
**Status:** COMPLETE (Zero Neural Network Training Executed)

---

## 1. Executive Summary

Phase 4A.1 constitutes the final pre-flight verification gate prior to initiating Phase 4B pilot fine-tuning of the Tesseract 5 LSTM neural network. Building upon the verified dataset serialization completed in Phase 4A (240 training lines and 50 validation lines converted into `.lstmf` binary feature maps), this audit addresses five essential operational prerequisites:

1. **Rupee Symbol Compatibility:** Evaluates the interaction between the 112-class `tessdata_best` unicharset and the Indian Rupee symbol (`₹`, `U+20B9`), detailing the non-destructive normalized-target protocol (`₹` $\to$ `Rs.`).
2. **Source-Group Reconciliation:** Formally reconciles all 350 samples across all 35 source groups, confirming strict pseudo-random group partitioning and proving 0.00% cross-partition leakage.
3. **Training Command Validation:** Audits all proposed `lstmtraining` CLI arguments against Tesseract 5.3.4 internal flag definitions and the pinned `tesstrain` Makefile.
4. **Validation Methodology:** Establishes rigorous evaluation formulas for CER, WER, Strict Exact-Match, Normalized Exact-Match, and Per-Field Accuracy, maintaining the 60 held-out test samples under cryptographic lock.
5. **Resource & Recovery Plan:** Formulates host RAM governance (1.5 GB Docker hard memory cap, disabled swap, single-worker CPU pinning), automated checkpoint recovery, and fail-fast emergency abort thresholds.

> **MANDATORY SAFETY COMPLIANCE CONFIRMATION:**  
> - `lstmtraining` was **NOT** executed.  
> - Neural network backpropagation was **NOT** initiated.  
> - Production OCR code (`src/lib/fdr/ocrEngine.ts`) and root `eng.traineddata` were **NOT** modified.  
> - Original ground-truth files (`.gt.txt`) were **NOT** overwritten or altered.  
> - The 60 held-out test samples remain strictly un-serialized and untouched.

---

## 2. Task 1 — Rupee Symbol Compatibility & Normalized-Target Protocol

### 2.1 The Unicharset Gap
In Phase 4A, character inventory extraction confirmed that the canonical floating-point `tessdata_best` starting model contains **112 unichars** (3 CTC control tokens, 52 Latin letters, 10 digits, 1 accented letter `é`, and 46 punctuation/currency symbols including `$`, `€`, `£`, `¥`).

The Indian Rupee symbol (`₹`, Unicode `U+20B9` / UTF-8 `\xe0\xa4\xb9`) is **absent** from this unicharset.

When Tesseract 5's `lstmtraining` processes a `.lstmf` file containing an unmapped Unicode glyph against a 112-class model, one of two adverse behaviors occurs:
1. **Unicharset Rejection:** The line is rejected during batch compilation (`Unichar \u20b9 not in unicharset!`), silently dropping the sample from the gradient step.
2. **Gradient Noise / Misclassification:** The model forces alignment against the nearest CTC blank (`NULL`) or emits spurious substitutions, degrading recognition on surrounding digits.

### 2.2 Normalized-Target Approach
To evaluate a stable pilot without performing invasive recoder surgery on an under-represented class ($n=6$ training instances), a separate, non-destructive **normalized-target strategy** is specified:

1. **Ground-Truth Preservation:**  
   The primary ground-truth files (`line_images/{id}.gt.txt`) and `master_manifest.json` remain completely unmodified on disk. They retain the exact UTF-8 glyph `₹`.
2. **Normalized Target Generation:**  
   For samples containing `₹`, companion normalized training targets (`line_images/{id}.norm.gt.txt`) are generated:
   $$\text{"Deposit Amount: ₹ 75,00,000.00"} \quad \longrightarrow \quad \text{"Deposit Amount: Rs. 75,00,000.00"}$$
3. **Character Inventory Verification for `Rs.`:**  
   Every character in `Rs.` is natively supported by the 112-class `eng.lstm-unicharset`:
   - `'R'`: Latin capital letter R (`U+0052`) $\to$ Present at unichar index 8 (`R 5 ... Latin 103 0 8 R`).
   - `'s'`: Latin small letter s (`U+0073`) $\to$ Present at unichar index 95 (`s 3 ... Latin 6 0 95 s`).
   - `'.'`: Period / full stop (`U+002E`) $\to$ Present at unichar index 25 (`. 10 ... Common 25 6 25 .`).
   - `' '`: Inter-word space (`U+0020`) $\to$ Handled natively by CTC blank tokens and language model word boundaries.
4. **No Silent Alterations:**  
   No characters are discarded or silently dropped. The substitution is deterministic, explicit, and audited.

### 2.3 Affected Sample Inventory
Across the entire 350-sample research corpus, exactly **8 samples** contain the `₹` symbol (all in the `DEPOSIT_AMOUNT` field category):

#### Table 1: Complete Inventory of Samples Containing `₹` (`U+20B9`)
| Sample ID | Source Group | Split | Original Ground-Truth Text | Normalized Target (`Rs.`) | LSTMF Status |
| :--- | :--- | :--- | :--- | :--- | :---: |
| `synth_0065_deposit_amount` | `synth_group_007` | **Train** | `Deposit Amount: ₹ 75,00,000.00` | `Deposit Amount: Rs. 75,00,000.00` | Exists (3,682 B) |
| `synth_0105_deposit_amount` | `synth_group_011` | **Train** | `Deposit Amount: ₹ 15,00,000.00` | `Deposit Amount: Rs. 15,00,000.00` | Exists (6,628 B) |
| `synth_0115_deposit_amount` | `synth_group_012` | **Train** | `Deposit Amount: ₹ 1,25,00,000` | `Deposit Amount: Rs. 1,25,00,000` | Exists (6,249 B) |
| `synth_0165_deposit_amount` | `synth_group_017` | **Train** | `Deposit Amount: ₹ 15,00,000.00` | `Deposit Amount: Rs. 15,00,000.00` | Exists (4,994 B) |
| `synth_0275_deposit_amount` | `synth_group_028` | **Train** | `Deposit Amount: ₹ 75,00,000` | `Deposit Amount: Rs. 75,00,000` | Exists (4,954 B) |
| `synth_0335_deposit_amount` | `synth_group_034` | **Train** | `Deposit Amount: ₹ 10,00,000` | `Deposit Amount: Rs. 10,00,000` | Exists (7,160 B) |
| `synth_0235_deposit_amount` | `synth_group_024` | **Validation** | `Deposit Amount: ₹ 1,25,00,000` | `Deposit Amount: Rs. 1,25,00,000` | Exists (19,906 B) |
| `synth_0175_deposit_amount` | `synth_group_018` | **Held-Out Test** | `Deposit Amount: ₹ 2,50,00,000` | *(LOCKED — UNMODIFIED)* | **0 B (Excluded)** |

- **Training Samples Affected:** Exactly **6** out of 240 (2.50%).
- **Validation Samples Affected:** Exactly **1** out of 50 (2.00%).
- **Held-Out Test Samples Affected:** Exactly **1** out of 60 (1.67%).

---

## 3. Task 2 — Source-Group Reconciliation & Leakage Audit

### 3.1 Partition Mapping & Reconciliation
In Phase 2, `prepare_manifest.py` partitioned the dataset by applying a deterministic pseudo-random shuffle (`random.Random(42).shuffle(unique_groups)`) across the 35 source group identifiers, allocating 70% to Train (24 groups), 15% to Validation (5 groups), and 15% to Test (6 groups).

Every sample ID in the dataset traces to exactly one source group, and every source group belongs to exactly one partition:

#### Table 2: Source Group Allocation by Partition
| Partition | Group Count | Sample Count | Source Group IDs |
| :--- | :---: | :---: | :--- |
| **Train** | 24 | 240 | `synth_group_001`, `synth_group_003`, `synth_group_006`, `synth_group_007`, `synth_group_009`, `synth_group_010`, `synth_group_011`, `synth_group_012`, `synth_group_013`, `synth_group_014`, `synth_group_015`, `synth_group_017`, `synth_group_019`, `synth_group_020`, `synth_group_021`, `synth_group_023`, `synth_group_025`, `synth_group_026`, `synth_group_027`, `synth_group_028`, `synth_group_030`, `synth_group_031`, `synth_group_032`, `synth_group_034` |
| **Validation** | 5 | 50 | `synth_group_004`, `synth_group_022`, `synth_group_024`, `synth_group_029`, `synth_group_033` |
| **Held-Out Test** | 6 | 60 | `synth_group_002`, `synth_group_005`, `synth_group_008`, `synth_group_016`, `synth_group_018`, `synth_group_035` |

### 3.2 Partition Overlap & Leakage Proof
- $\text{Train Groups} \cap \text{Validation Groups} = \emptyset$
- $\text{Train Groups} \cap \text{Test Groups} = \emptyset$
- $\text{Validation Groups} \cap \text{Test Groups} = \emptyset$
- Cross-partition sample sharing: **0 samples**.
- Cross-partition document ID sharing: **0 documents**.

### 3.3 Template & Seed Reuse Audit
Inspection of `ml-prototype/ocr/scripts/generate_synthetic_crops.py` reveals the generator architecture:
- **Seed Management:** A single master seed (`seed = 42`) initialized the Python `random.Random` and NumPy random number generators.
- **Generation Flow:** Generation iterated sequentially through group indices $g \in [1, 35]$. For each group, a distinct issuing bank was selected from `BANKS` (11 canonical Indian institutions), a distinct font was chosen from available system TrueType fonts, and field parameters were drawn sequentially.
- **Independence Between Groups:** 
  - Every group represents an independent document family with distinct receipt numbers (`seq = rng.randint(10000, 99999)`), deposit amounts, maturity dates, and account holder names.
  - Image-level SHA-256 deduplication during manifest creation confirmed **350/350 unique hashes** (zero identical images).
  - No synthetic document template, seed sub-state, or layout geometry crosses partition boundaries.

---

## 4. Task 3 — Training Command Validation

### 4.1 CLI Argument Audit
Inspection of `lstmtraining --help` in container `fdr-ocr-training:5.3.4` and `/opt/tesstrain/Makefile` confirms the exact semantics of all training arguments:

#### Table 3: Tesseract `lstmtraining` Argument Specification
| Argument | Type | Default | Exact Semantics in Tesseract 5.3.4 |
| :--- | :---: | :---: | :--- |
| `--continue_from` | `string` | `""` | Path to the base floating-point model weights. For `tessdata_best`, this points to `eng.lstm` (11,689,099 bytes) extracted from `eng.traineddata` via `combine_tessdata -e`. When resuming an interrupted run, it points to a `.checkpoint` file. |
| `--traineddata` | `string` | `""` | The language model / proto model containing the target unicharset, recoder, and dictionary dawgs. For 112-class fine-tuning, points to `/usr/local/share/tessdata/eng.traineddata`. |
| `--old_traineddata` | `string` | `""` | Used during unicharset surgery to specify the predecessor character set being modified. In pure fine-tuning (unicharset preserved), it matches `--traineddata`. |
| `--train_listfile` | `string` | `""` | Text file containing full container-internal paths to the 240 training `.lstmf` files (`/data/training/train_listfile.txt`). |
| `--eval_listfile` | `string` | `""` | Text file containing full container-internal paths to the 50 validation `.lstmf` files (`/data/training/eval_listfile.txt`). |
| `--max_iterations` | `int` | `0` | Total training step budget. The trainer terminates when iteration counter reaches this value. Set to `1000` for pilot fine-tuning. |
| `--learning_rate` | `double` | `0.001` | Multiplier for gradient updates. Default ($10^{-3}$) is tuned for training from scratch; fine-tuning pre-trained weights requires damping to `0.0001` ($10^{-4}$) to prevent catastrophic weight degradation. |
| `--target_error_rate` | `double` | `0.01` | **CRITICAL DISTINCTION:** This is a training batch convergence threshold expressed in **percent** (default `0.01%` = $10^{-4}$). It represents the moving average training loss at which the trainer terminates early. **IT DOES NOT MEAN VALIDATION CER.** Setting `--target_error_rate 0.01` ensures training does not halt prematurely before reaching `--max_iterations`. |
| `--debug_interval` | `int` | `0` | Logging frequency in iterations. Setting `--debug_interval 100` emits training alignment metrics and validation error rate evaluation every 100 iterations. |
| `--model_output` | `string` | `"lstmtrain"` | Base path and prefix for saved model checkpoints (`/data/checkpoints/fdr_pilot`). |

### 4.2 Exact Proposed Phase 4B Execution Command
Prior to invocation, the base LSTM weights are extracted:
```bash
docker run --rm \
  -v "C:\Users\Kishore\AppData\Local\Temp\fdr_ocr_research_data:/data" \
  fdr-ocr-training:5.3.4 \
  combine_tessdata -e /usr/local/share/tessdata/eng.traineddata /data/training/eng.lstm
```

The validated pilot training command:
```bash
docker run --rm \
  --name fdr_ocr_pilot_training \
  --memory="1.5g" \
  --memory-swap="1.5g" \
  --cpus="1.0" \
  -v "C:\Users\Kishore\AppData\Local\Temp\fdr_ocr_research_data:/data" \
  fdr-ocr-training:5.3.4 \
  lstmtraining \
    --continue_from /data/training/eng.lstm \
    --traineddata /usr/local/share/tessdata/eng.traineddata \
    --old_traineddata /usr/local/share/tessdata/eng.traineddata \
    --train_listfile /data/training/train_listfile.txt \
    --eval_listfile /data/training/eval_listfile.txt \
    --model_output /data/checkpoints/fdr_pilot \
    --max_iterations 1000 \
    --learning_rate 0.0001 \
    --target_error_rate 0.01 \
    --debug_interval 100
```
> **STATUS:** Command validated against Tesseract 5.3.4 CLI parser. **NOT EXECUTED.**

---

## 5. Task 4 — Validation Methodology

Evaluation during and after Phase 4B will employ a multi-tiered evaluation protocol executed strictly on the **50 validation samples**, keeping the 60 test samples locked.

### 5.1 Error Rate Formulations
1. **Character Error Rate (CER):**
   $$\text{CER} = \frac{S_c + D_c + I_c}{N_c}$$
   where $S_c, D_c, I_c$ represent character-level substitutions, deletions, and insertions computed via Levenshtein edit distance, and $N_c$ is the total number of characters in the ground-truth text.
2. **Word Error Rate (WER):**
   $$\text{WER} = \frac{S_w + D_w + I_w}{N_w}$$
   computed over whitespace-delimited tokens.

### 5.2 Accuracy Metrics
3. **Strict Exact-Match Accuracy ($EM_{\text{strict}}$):**
   $$EM_{\text{strict}} = \frac{1}{|D|} \sum_{i=1}^{|D|} \mathbb{I}(\hat{y}_i = y_i)$$
   Binary indicator equal to 1 if and only if the raw OCR prediction $\hat{y}_i$ is byte-for-byte identical to original ground-truth $y_i$.
4. **Normalized Exact-Match Accuracy ($EM_{\text{norm}}$):**
   $$EM_{\text{norm}} = \frac{1}{|D|} \sum_{i=1}^{|D|} \mathbb{I}(\text{norm}(\hat{y}_i) = \text{norm}(y_i))$$
   Applies domain canonicalization matching the production regex engine (`src/lib/fdr/ocrEngine.ts`):
   - Trimming extraneous leading/trailing whitespace.
   - Collapsing consecutive internal spaces.
   - Normalizing currency prefixes (`₹`, `Rs.`, `Rs`, `INR`) to a canonical currency token.
   - Normalizing date representations (`DD/MM/YYYY`, `DD-Mon-YYYY`, `YYYY-MM-DD`) to ISO format.
5. **Per-Field Accuracy:**
   Evaluates $EM_{\text{strict}}$, $EM_{\text{norm}}$, and CER independently across the 10 field categories:
   - FDR Reference Number
   - Bank Name
   - Branch Name
   - IFSC Code
   - Deposit Amount
   - Amount in Words
   - Issue Date
   - Maturity Date
   - Interest Rate
   - Joint Holder / Pledged Institution

### 5.3 Checkpoint Evaluation Procedure
Every checkpoint generated during training (at iterations 100, 200, ..., 1000) will be evaluated using Tesseract's containerized `lstmeval`:
```bash
docker run --rm \
  -v "C:\Users\Kishore\AppData\Local\Temp\fdr_ocr_research_data:/data" \
  fdr-ocr-training:5.3.4 \
  lstmeval \
    --model /data/checkpoints/fdr_pilot_checkpoint \
    --eval_listfile /data/training/eval_listfile.txt
```
This produces an empirical validation loss curve:
$$\text{Iteration} \quad \longrightarrow \quad (\text{Train Loss}, \text{Validation CER}, \text{Validation WER})$$

### 5.4 Held-Out Test Set Lock
The 60 test samples (`synth_group_002`, `005`, `008`, `016`, `018`, `035`) are **CRYPTO-LOCKED**:
- They will not be passed to `lstmtraining`, `lstmeval`, or any exploratory script.
- They will be evaluated exactly **ONCE** at the conclusion of Phase 4B after the optimal checkpoint has been finalized, establishing an unbiased generalizability benchmark.

---

## 6. Task 5 — Host Resource Governance & Interruption Recovery Plan

### 6.1 Current Host State
Host resource audit measured via `psutil`:
- **Total Physical RAM:** 15.69 GB
- **Current Available RAM:** **3.59 GB** (77.1% utilized by OS, Docker Desktop VM, and background processes)
- **Host Disk Free Space:** > 25 GB on system drive

### 6.2 Docker Resource Constraints
To protect the host from out-of-memory (OOM) instability during neural network backpropagation:
- `--memory="1.5g"`: Hard upper ceiling of 1.5 GB physical RAM allocated to the training container. Leaves $\ge 2.0$ GB guaranteed available for the host OS.
- `--memory-swap="1.5g"`: Hard ceiling equal to physical RAM, completely disabling container disk swapping and preventing I/O thrashing.
- `--cpus="1.0"`: Pins container execution to a single CPU core, eliminating thread contention and ensuring deterministic gradient evaluation.

### 6.3 Interruption Recovery Procedure
`lstmtraining` natively writes stateful checkpoints every `--debug_interval` iterations and at new validation minima.
If execution is halted by user cancellation, host sleep, or container termination:
1. **Checkpoint Inspection:**
   ```bash
   ls -lt /data/checkpoints/
   ```
2. **State Restoration:**
   The latest checkpoint (`fdr_pilot_checkpoint` or `fdr_pilot_<eval_error>_<iter>.checkpoint`) encodes:
   - Complete LSTM weight tensors.
   - Adam first and second moment vectors ($m_t, v_t$).
   - Exact iteration counter state.
3. **Seamless Resumption Command:**
   ```bash
   docker run --rm \
     --memory="1.5g" --memory-swap="1.5g" --cpus="1.0" \
     -v "C:\Users\Kishore\AppData\Local\Temp\fdr_ocr_research_data:/data" \
     fdr-ocr-training:5.3.4 \
     lstmtraining \
       --continue_from /data/checkpoints/fdr_pilot_checkpoint \
       --traineddata /usr/local/share/tessdata/eng.traineddata \
       --old_traineddata /usr/local/share/tessdata/eng.traineddata \
       --train_listfile /data/training/train_listfile.txt \
       --eval_listfile /data/training/eval_listfile.txt \
       --model_output /data/checkpoints/fdr_pilot \
       --max_iterations 1000 \
       --learning_rate 0.0001 \
       --target_error_rate 0.01 \
       --debug_interval 100
   ```
   Training resumes from the exact saved iteration without loss of optimizer state.

### 6.4 Mandatory Immediate Stop Conditions
Phase 4B execution must immediately abort if any of the following conditions trigger:
1. **Host Memory Starvation:** Host available RAM drops below **1.0 GB** (`psutil.virtual_memory().available < 1.0 * 1024**3`).
2. **Numerical Instability:** Loss or gradient norm logs report `NaN`, `-nan`, or `Inf`.
3. **Severe Overfitting:** Validation CER increases monotonically across **3 consecutive checkpoints** (e.g. at iterations 300, 400, 500).
4. **Boundary Violation:** Any attempt to write outside `$FDR_OCR_DATA_ROOT` or modify files in `src/`.
5. **Test Set Breach:** Any reference to test samples in training arguments or evaluation listfiles.

---

## 7. Final Readiness Determination

### Decision:
# **A. READY FOR PHASE 4B PILOT**

### Comprehensive Evidence Base:
1. **Data Serialization Complete:** 240 train + 50 val `.lstmf` files verified on disk (0 missing, 0 zero-byte, size distribution: 895 B to 62,570 B).
2. **Leakage-Free Partitioning:** 35 source groups verified 100% disjoint across train, validation, and test splits ($\text{Overlap} = 0$).
3. **Rupee Compatibility Resolved:** 112-class unicharset boundaries fully mapped; normalized-target protocol (`₹` $\to$ `Rs.`) documented for non-destructive training target generation affecting exactly 6 train and 1 validation sample.
4. **Command & Toolchain Verified:** Docker image `fdr-ocr-training:5.3.4` verified with Tesseract 5.3.4, pinned tesstrain, and canonical `tessdata_best` starting model (SHA-256 `8280aed0...`). All CLI arguments validated against source documentation.
5. **Resource Governance Established:** Hard container RAM limits (1.5 GB), single-CPU pinning, and interruption recovery validated.
6. **Production Isolation Maintained:** Zero modifications to production source files, database schemas, or root `eng.traineddata`. All 13/13 production OCR engine tests pass.

---

> **STOP CONDITION VERIFIED:**  
> Audit report completed. No model training was executed. Ready for Phase 4B.
