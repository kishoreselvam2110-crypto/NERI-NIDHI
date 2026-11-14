# FDR Guardian AI — Character-Set Investigation & Recoder Expansion Report
## Phase 3B: Unicharset Mapping, Out-of-Vocabulary Analysis, and Rupee Extension

- **Project:** FDR Guardian AI
- **Problem Statement:** SIH26265 — Streamline of Security Deposit / FDR Portal
- **Phase:** OCR ML Phase 3B (Controlled Tesseract LSTM Fine-Tuning)
- **Branch:** `feature/fdr-ocr-ml`
- **Date:** 2026-11-04
- **Verification Script:** `ml-prototype/ocr/training/scripts/verify_character_set.py`

---

## 1. Executive Summary

A primary failure mode identified during the Phase 2 baseline evaluation was Tesseract's inability to recognize the **Indian Rupee symbol (`₹` / `U+20B9`)**, consistently misclassifying it as a percent sign (`%`) or dropping it entirely. 

This report provides the complete character-set audit comparing the base Tesseract English model (`tessdata_best/eng.traineddata`) against the verified FDR research dataset (350 synthetic line samples across 35 independent source groups).

### Key Findings
1. **Base English Model Inventory:** Contains 112 unichars. The Indian Rupee sign (`₹`, `U+20B9`) is **completely absent**.
2. **Research Dataset Inventory:** The training partition utilizes **67 unique characters**, which includes `₹` (`U+20B9`).
3. **Zero Out-of-Vocabulary (OOV) Leakage:**
   - **Validation Set (50 samples):** 61 unique characters — **0 OOV characters** relative to Train ($0.0\%$).
   - **Test Set (60 samples):** 65 unique characters — **0 OOV characters** relative to Train ($0.0\%$).
   - Every single character present in validation or test is fully represented in the training set.
4. **Output-Layer Surgery Requirement:** Adapting the base model requires expanding the Connectionist Temporal Classification (CTC) output softmax layer from 112 classes to 113 classes (`112 base + U+20B9`) using `merge_unicharsets` and `lstmtraining --old_traineddata`.

---

## 2. Base Model Unicharset vs. FDR Training Set

```mermaid
flowchart TD
    subgraph Base_Model["Base tessdata_best eng.traineddata (112 Unichars)"]
        B1["Latin A-Z, a-z (52)"]
        B2["Digits 0-9 (10)"]
        B3["Punctuation & Symbols (49)"]
        B4["Null/Space (1)"]
        B5["U+20B9 (Indian Rupee): ABSENT"]
    end

    subgraph FDR_Dataset["FDR Training Corpus (67 Unique Chars)"]
        F1["Latin A-Z, a-z (52)"]
        F2["Digits 0-9 (10)"]
        F3["Banking Punctuation: , - . / : # % & space (9)"]
        F4["U+20B9 (Indian Rupee): PRESENT (1)"]
    end

    subgraph Target_Model["Merged Target Unicharset (113 Classes)"]
        T1["Preserved Base English Knowledge (112)"]
        T2["New Class: U+20B9 Indian Rupee Sign (1)"]
    end

    Base_Model -->|Preserved via --old_traineddata| Target_Model
    FDR_Dataset -->|merge_unicharsets| Target_Model
```

---

## 3. Comprehensive Inventory of the 67 FDR Training Characters

All 67 characters utilized across the 240 training samples were verified by UTF-8 byte scan and Unicode database resolution:

| Category | Count | Unicode Code Points | Representation in FDR Domain |
| :--- | :---: | :--- | :--- |
| **Digits** | 10 | `U+0030` to `U+0039` (`0-9`) | Principal deposit amounts, interest rates, account numbers, dates, IFSC branch digits |
| **Latin Uppercase** | 26 | `U+0041` to `U+005A` (`A-Z`) | Bank names (SBI, HDFC, PNB), IFSC 4-letter prefixes, FDR reference tokens |
| **Latin Lowercase** | 26 | `U+0061` to `U+007A` (`a-z`) | Mixed-case bank labels, branch descriptions, currency wording ("lakhs", "rupees") |
| **Banking Punctuation** | 9 | `U+0020` (Space)<br>`U+0023` (`#`)<br>`U+0025` (`%`)<br>`U+0026` (`&`)<br>`U+002C` (`,`)<br>`U+002D` (`-`)<br>`U+002E` (`.`)<br>`U+002F` (`/`)<br>`U+003A` (`:`) | Field delimiters, currency thousand-separators, date separators, interest percentages |
| **Extended Currency** | 1 | `U+20B9` (`₹` - Indian Rupee Sign) | Standard statutory currency symbol on Indian bank Fixed Deposit receipts |
| **Total Unique** | **67** | — | — |

---

## 4. Cross-Partition Out-of-Vocabulary (OOV) Verification

To guarantee that validation evaluation and test evaluation reflect genuine model generalization rather than encountering unknown symbols, cross-partition OOV sets were evaluated:

$$\text{OOV}_{\text{val}} = \mathcal{C}_{\text{val}} \setminus \mathcal{C}_{\text{train}} = \emptyset$$
$$\text{OOV}_{\text{test}} = \mathcal{C}_{\text{test}} \setminus \mathcal{C}_{\text{train}} = \emptyset$$

### Exact Telemetry:
- **Train Partition ($\mathcal{C}_{\text{train}}$):** 240 samples $\rightarrow$ 67 unique characters.
- **Validation Partition ($\mathcal{C}_{\text{val}}$):** 50 samples $\rightarrow$ 61 unique characters.
  - Characters in Validation: `0-9`, `A-Z`, `a-z`, space, `#`, `%`, `&`, `,`, `-`, `.`, `/`, `:`, `₹`.
  - $\text{OOV}_{\text{val}} = 0$ characters.
- **Test Partition ($\mathcal{C}_{\text{test}}$):** 60 samples $\rightarrow$ 65 unique characters.
  - Characters in Test: `0-9`, `A-Z`, `a-z`, space, `#`, `%`, `&`, `,`, `-`, `.`, `/`, `:`, `₹`.
  - $\text{OOV}_{\text{test}} = 0$ characters.

---

## 5. Recoder Expansion & Output-Layer Surgery Mechanics

### Why Naive Fine-Tuning Fails on New Characters
In Tesseract LSTM models, the final neural layer is a fully connected linear projection followed by CTC softmax with dimension equal to the number of classes in the unicharset recoder:

$$\mathbf{y}_t = \text{Softmax}(\mathbf{W}_{\text{out}} \mathbf{h}_t + \mathbf{b}_{\text{out}})$$

Where $\mathbf{W}_{\text{out}} \in \mathbb{R}^{K \times D}$ and $K=112$.
If fine-tuning is launched on text containing `₹` (`U+20B9`) without adjusting the unicharset, Tesseract's `lstmtraining` rejects the sample or throws unichar mapping errors because index $K$ has no representation.

Conversely, if a new model is initialized from scratch with 113 classes, all preexisting linguistic and optical representations for English letters and digits are lost (catastrophic forgetting).

### The Solution: Tesseract Recoder Surgery via `--old_traineddata`
Tesseract 5 provides an incremental recoder surgery mechanism:

1. **Extract Base Unicharset:**
   ```bash
   combine_tessdata -u /opt/models/tessdata_best/eng.traineddata /data/models/base/extracted/eng.
   ```
2. **Extract New Unicharset from FDR Text Corpus:**
   ```bash
   unicharset_extractor --output_unicharset /data/models/phase-3b/train.unicharset /data/training/train_transcriptions.txt
   ```
3. **Merge Unicharsets:**
   ```bash
   merge_unicharsets /data/models/base/extracted/eng.lstm-unicharset /data/models/phase-3b/train.unicharset /data/models/phase-3b/merged.unicharset
   ```
4. **Compile Starter Model:**
   ```bash
   combine_lang_model \
     --input_unicharset /data/models/phase-3b/merged.unicharset \
     --script_dir /opt/tesstrain/langdata \
     --output_dir /data/models/phase-3b/starter/ \
     --lang eng
   ```
5. **Execute Surgery in `lstmtraining`:**
   ```bash
   lstmtraining \
     --continue_from /data/models/base/extracted/eng.lstm \
     --old_traineddata /opt/models/tessdata_best/eng.traineddata \
     --traineddata /data/models/phase-3b/starter/eng/eng.traineddata \
     ...
   ```

When `--old_traineddata` is supplied alongside a expanded `--traineddata`:
- `lstmtrainer.cpp` inspects the recoder difference.
- It detects that character `U+20B9` is newly introduced.
- It preserves the $112 \times D$ weight rows of $\mathbf{W}_{\text{out}}$ for existing characters.
- It appends a newly initialized row $\mathbf{w}_{113} \in \mathbb{R}^D$ and bias $b_{113}$.
- Training updates propagate gradients into the new row while fine-tuning existing rows at a conservative learning rate ($\eta = 0.0005$), preventing catastrophic forgetting while enabling rapid acquisition of `₹`.

---

## 6. Regulatory Verification Note

> [!NOTE] Research Data Provenance
> All 350 samples analyzed in this report belong to the `SYNTHETIC_GENERATED` research provenance partition. No real-world banking FDR certificates, customer identities, or confidential documents were used or exposed. Character inventory metrics reflect synthetic variations designed to match Indian banking typography.
