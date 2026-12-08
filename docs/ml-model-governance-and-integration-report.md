# PHASE 06 — ML MODEL GOVERNANCE, EVALUATION AND CONTROLLED INTEGRATION REPORT

**Project:** FDR Guardian AI — SIH 2026 (`SIH26265`)  
**Workspace:** `C:\Users\Kishore\OneDrive\Desktop\SIH 2026`  
**Phase Status:** **COMPLETED & VERIFIED** — Honest dataset/artifact inventory, two document-level trained & evaluated research screening models (Track A image manipulation & Track B text-tampering), controlled schema-gated Python worker integration with license & fail-closed safeguards, and verified separation from compliance adjudication.

---

## 1. Model, Dataset & Environment Inventory (Verified On Disk)

### 1.1 Python Runtime & Packages
- **Interpreter:** `Python 3.11.9` (`C:\Users\Kishore\AppData\Local\Programs\Python\Python311\python.exe`)
- **Workspace `.venv`:** Minimal base environment (`pip 24.0`, `setuptools 65.5.0`; ML libraries live in the system Python 3.11.9 environment).
- **Verified Installed Packages:** `scikit-learn 1.5.0`, `xgboost 3.2.0`, `torch 2.12.1`, `torchvision 0.17.0`, `opencv-python 5.0.0.93`, `pillow 10.3.0`, `numpy 1.26.4`, `pandas 2.1.4`, `scipy 1.15.3`, `joblib 1.4.2`, `pymupdf 1.28.0`.
- **External Weight Caches:** PyTorch Hub cache (`~/.cache/torch/hub`) is empty (`exists: False`); offline environment prevents uncached ImageNet weight downloads.

### 1.2 Dataset Inventory

| Dataset / Resource | Type | License | On-Disk Scope Verified | Planned Use / Boundary |
| :--- | :--- | :--- | :--- | :--- |
| **`ml-prototype/synthetic_fdr_features.csv`** | **Synthetic demonstration** | Project-internal | 1,200 tabular 9-feature rows (formula-generated + 3% Bernoulli noise) | Advisory review-queue prioritization only (`fdr_review_prioritizer`); zero real FDR PII. |
| **Kriyam TamperFlow** (`ml-prototype/data/kriyam-tamperflow/`) | **Real research benchmark** (Indian IDs, invoices, medical bills — **NOT bank FDRs**) | **CC BY-NC 4.0** (Non-Commercial Academic Only) | 1,050 annotation JSONs (`350` authentic, `700` tampered); **907** local images (`304` unique docs; **300 complete C0/C2/C4 triplets** = `25` authentic + `275` tampered = `900` images; `53` complete docs carry `935` `text_replace` regions) | Academic research screening models only (**Track A** & **Track B**). Forbidden for commercial production fraud decisions without separate license. |
| **Kriyam 500 subset** (`ml-prototype/data/kriyam-500/`) | Partial pilot slice | CC BY-NC 4.0 | `metadata.jsonl` + 7 sample PNG images | Superseded by full `kriyam-tamperflow/` triplet directory. |
| **Synthetic OCR Line Crops** (`$TEMP/fdr_ocr_research_data/`) | **Synthetic demonstration** | Project-internal | Generated `.png` / `.gt.txt` OCR training crops | Offline OCR LSTM research scripts (`ml-prototype/ocr/`); untouched `./eng.traineddata` remains in production. |
| **DocTamper** | External text-tamper benchmark | External academic terms | **NOT AVAILABLE ON DISK** | Missing locally; no synthetic substitute fabricated or falsely labeled as DocTamper. |

### 1.3 Complete Model Lifecycle Status Matrix

| Model Identifier | Version | Dataset Provenance & License | Trained? | Evaluated? | Connected to Live Pipeline? | Governance Classification |
| :--- | :--- | :--- | :---: | :---: | :---: | :--- |
| **`fdr_review_prioritizer`** | `1.0.0-experimental` | Synthetic CSV (`1,200` rows), Internal | Yes | Yes (synthetic) | **Yes — Advisory Only** via `mlScreeningService.ts` | **Integrated Advisory Screening Only** (queue triage; never compliance/approval) |
| **`kriyam_img_tamper_screener`** (Track A) | `1.0.0-research` | Kriyam TamperFlow (`300` triplets / `900` imgs), **CC BY-NC 4.0** | Yes | Yes (doc-level split) | **No** (blocked by license gate unless `allowNonCommercialResearch=true`) | **Trained & Evaluated Research Model (Unintegrated)** |
| **`kriyam_text_tamper_screener`** (Track B) | `1.0.0-research` | Kriyam `text_replace` vs authentic (`78` docs / `1,407` crops), **CC BY-NC 4.0** | Yes | Yes (doc-level split) | **No** (blocked by license gate unless `allowNonCommercialResearch=true`) | **Trained & Evaluated Research Model (Unintegrated)** |
| **`kriyam_resnet18_image_screening`** (`image-model/train_image_model.py`) | `untrained-stub` | N/A | **No** | **No** | **No** | **Not Trained** (expects mismatched JSON keys `doc_id`/`variant`/`label`; no `.pt` on disk) |
| **`fdr_eng` OCR Fine-Tune** (`ml-prototype/ocr/training/`) | `research-candidate` | Synthetic crops | External container setup | Baseline CER checked in docs | **No** (`eng.traineddata` int8 in prod) | **Unintegrated Research Track** |
| **`doctamper_text_screener`** | `N/A` | DocTamper (unavailable) | **No** | **No** | **No** | **Not Configured / Unavailable** |

---

## 2. Research Model Development & Anti-Leakage Methodology

Both Track A and Track B were developed as **separate, versioned experimental models** (`seed=42`) using **strict document-level stratified splitting (`70% train / 15% val / 15% test` grouped by `doc_id`)** so all compression variants (`C0`, `C2`, `C4`) and multiple regions belonging to the same source document never straddle partitions (**zero cross-tier leakage verified by assertion**).

### Track A — Image Manipulation Screening (`ml-prototype/research/train_image_tamper_model.py`)
- **Task:** Binary screening (`is_tampered`) across **300** complete Kriyam source documents (`25` authentic = `75` images, `275` tampered = `825` images; `900` total images).
- **Split:** `210` train docs (`630` images) / `45` val docs (`135` images) / `45` test docs (`135` images = `123` tampered + `12` authentic across `4` authentic test docs).
- **Feature Engineering (24 deterministic forensic features):** Multi-quality ELA (`Q=90`, `Q=75`) means/std/percentiles/high-ratio, `8x8` tile ELA spatial disparity, SRM `5x5` high-pass residual std/kurtosis/skew/tile-CV, `8x8` JPEG block-boundary discontinuity ratio, `256x256` Radix-2 FFT mid/high-frequency energy ratios, Laplacian variance, Sobel p95/density, and YCrCb chroma spread.
- **Model Selection & Artifact:** Selected `RandomForestClassifier(n_estimators=200, max_depth=8, class_weight="balanced_subsample", random_state=42)` on validation ROC-AUC (`0.9932`), threshold calibrated on validation F1 (`0.625`). Artifact SHA-256: `39e8b06a392b9d4f65a5a91d5bcce13c0767e5066db0fc93e0e3336e4672961e` (stored gitignored in `ml-prototype/outputs/image_tamper_v1/`).

### Track B — Document Text-Tampering Screening (`ml-prototype/research/train_text_tamper_model.py`)
- **Label Hygiene:** Positive regions (`label=1`) come **strictly** from verified `"text_replace"` bounding boxes (`53` complete Kriyam docs, capped at `8` regions/doc = `807` region crops across C0/C2/C4); generic `splice`/`inpaint` non-text boxes are excluded. Negative regions (`label=0`) come strictly from ink/edge-bearing sliding windows on the `25` authentic documents (`600` region crops across C0/C2/C4).
- **Anti-Shortcut Engineering:** Initial feature importance inspection detected `region_aspect_ratio` contributing `11.83%` importance as a LabelMe box-shape proxy. Removing `region_aspect_ratio` and diversifying authentic window sizes yielded a **17-feature interior-vs-16px-border-ring** forensic representation (local ELA ratio, SRM noise interior/border contrast, Laplacian sharpness ratio, Otsu ink ratio, horizontal/vertical stroke projection CV, background luminance gap, and Cr chrominance gap).
- **Split:** `54` train docs / `12` val docs / `12` test docs (`78` unique source docs, `1,407` total crops; test split = `210` crops: `114` `text_replace` positive, `96` authentic negative).
- **Model Selection & Artifact:** Selected `RandomForestClassifier(n_estimators=200, max_depth=8, class_weight="balanced_subsample", random_state=42)`, validation threshold calibrated at `0.70`. Artifact SHA-256: `794f9671d909700d58650c13cb18323b037748f4fbf70860b9a6733c8e77f862` (stored gitignored in `ml-prototype/outputs/text_tamper_v1/`).

---

## 3. Held-Out Test Evaluation Results

> **Mandatory Disclosure:** Metrics below reflect controlled evaluation on **synthetic features (`fdr_review_prioritizer`)** and **CC BY-NC 4.0 Kriyam TamperFlow documents (`Track A` & `Track B`)**. None of these metrics represent real-world multi-bank Fixed Deposit Receipt fraud accuracy.

### 3.1 Summary Metrics Comparison (Test Splits)

| Model | Dataset / Test Size | Precision | Recall | F1-Score | FPR | FNR | ROC-AUC | Confusion Matrix (`TN / FP / FN / TP`) |
| :--- | :--- | :---: | :---: | :---: | :---: | :---: | :---: | :---: |
| **`fdr_review_prioritizer`** | Synthetic (`240` rows) | `0.7386` | `0.7471` | `0.7429` | `0.1503` | `0.2529` | `0.8845` | `130 / 23 / 22 / 65` |
| **`kriyam_img_tamper_screener`** | Kriyam (`135` imgs / `45` docs) | `0.9435` | `0.9512` | `0.9474` | **`0.5833`** | `0.0488` | `0.8963` | `5 / 7 / 6 / 117` |
| **`kriyam_text_tamper_screener`** | Kriyam `text_replace` (`210` crops / `12` docs) | `0.9732` | `0.9561` | `0.9646` | `0.0312` | `0.0439` | `0.9896` | `93 / 3 / 5 / 109` |

### 3.2 Per-Condition Breakdown (Compression Tiers & Tamper Types)

#### Track A (`kriyam_img_tamper_screener`, threshold `0.625`):
- **Compression Degradation:**
  - `C0` (Pristine): `ROC-AUC = 0.9207`, `F1 = 0.9512`, `FPR = 0.5000`, `CM = (2 TN, 2 FP, 2 FN, 39 TP)`
  - `C2` (Double-pass JPEG): `ROC-AUC = 0.8841`, `F1 = 0.9512`, `FPR = 0.5000`, `CM = (2 TN, 2 FP, 2 FN, 39 TP)`
  - `C4` (Photocopy sim): `ROC-AUC = 0.8537`, `F1 = 0.9398`, `FPR = 0.7500`, `CM = (1 TN, 3 FP, 2 FN, 39 TP)`
  - **Compression Robustness (`CR`):** `0.9272`
- **Per-Tamper-Type Test Recall:** `inpaint`: `1.0000` (`75` imgs), `splice`: `1.0000` (`36` imgs), `copy_move`: `1.0000` (`24` imgs), `text_replace`: `0.7500` (`24` imgs).
- **Critical Observation:** The **high false-positive rate (`58.33%`)** highlights the impact of severe `11:1` class imbalance (`25` authentic vs `275` tampered docs, leaving only `4` authentic test docs = `12` test images) and threshold optimization on unbalanced `F1`. Whole-image `text_replace` recall drops to `0.75` — validating why localized Track B text screening is necessary as a separate track.

#### Track B (`kriyam_text_tamper_screener`, threshold `0.70`, 17 forensic features):
- **Per-Tier Test Results (`70` regions per tier):**
  - `C0`: `AUC = 0.9967`, `Precision = 0.9737`, `Recall = 0.9737`, `F1 = 0.9737`, `FPR = 0.0312` (`31 / 1 / 1 / 37`)
  - `C2`: `AUC = 0.9901`, `Precision = 0.9737`, `Recall = 0.9737`, `F1 = 0.9737`, `FPR = 0.0312` (`31 / 1 / 1 / 37`)
  - `C4`: `AUC = 0.9827`, `Precision = 0.9722`, `Recall = 0.9211`, `F1 = 0.9459`, `FPR = 0.0312` (`31 / 1 / 3 / 35`)
- **Critical Observation:** Even after eliminating `region_aspect_ratio`, negative authentic crops come from a deterministic sliding-window heuristic on `25` authentic docs while positive crops reflect human LabelMe tight text bounding boxes — cross-dataset validation (e.g., if `DocTamper` and real bank FDR datasets are later licensed) remains essential before claiming real-world generalization.

---

## 4. Artifact Management & Controlled Integration

- **Repository Segregation:** `.gitignore` excludes `ml-prototype/data/` and `ml-prototype/outputs/` so CC BY-NC 4.0 datasets and model binaries (`.joblib`) are **never committed or redistributed**. Non-restricted metadata/cards/evaluation indices are registered cleanly in [`ml-prototype/models/GOVERNANCE_REGISTRY.json`](file:///c:/Users/Kishore/OneDrive/Desktop/SIH%202026/ml-prototype/models/GOVERNANCE_REGISTRY.json).
- **Controlled Inference Architecture:**
  - **Worker ([`ml-prototype/inference_worker.py`](file:///c:/Users/Kishore/OneDrive/Desktop/SIH%202026/ml-prototype/inference_worker.py)):** Lazy-imports `joblib`/`numpy` only after verifying model key, non-commercial license restriction (`BLOCKED_BY_LICENSE`), file presence (`NOT_CONFIGURED`), optional SHA-256 verification, and strict finite numeric feature schema (`INVALID_INPUT_SCHEMA`).
  - **Node Adapter ([`src/lib/fdr/mlScreeningService.ts`](file:///c:/Users/Kishore/OneDrive/Desktop/SIH%202026/src/lib/fdr/mlScreeningService.ts)) & API ([`ml-screening/route.ts`](file:///c:/Users/Kishore/OneDrive/Desktop/SIH%202026/src/app/api/fdr/%5BfdrId%5D/documents/%5BdocumentId%5D/ml-screening/route.ts)):** Enforces pre-integration readiness (`verifyModelReadiness`), subprocess timeout bounds (`15,000 ms` covering Windows Python cold-start), output byte caps (`256 KB`), and fail-closed `UNAVAILABLE` / `TIMEOUT` / `NOT_CONFIGURED` responses (zero fabricated predictions).
  - **Compliance Isolation:** `ML` responses carry `{ isAdvisoryOnly: true, canProveAuthenticity: false, canDeclareLegalForgery: false, canApproveOrRejectFdr: false, canOverrideBankVerification: false }`. Neither `calculateCompositeFdrRisk()` (`riskEngine.ts`) nor `evaluateVerifiedRegisterEligibility()` (`lifecycleStateMachine.ts`) consumes ML outputs.

---

## 5. Production Readiness & Runtime Profile

| Concern | Current Production Posture & Recommendations |
| :--- | :--- |
| **Python Worker Runtime** | Spawns bounded headless `python` (`3.11.9`) subprocess via stdin/stdout JSON; **observed Windows cold-start import (`joblib` + `scikit-learn`) takes ~4–12s** under CPU load (measured in integration testing). For high-throughput production, deploy an internal persistent FastAPI/Uvicorn worker pool so `joblib.load()` happens once at boot (<10ms per request). |
| **CPU / GPU Requirements** | All current models (`RandomForestClassifier` + NumPy/OpenCV feature extraction) execute on CPU (`<2s` per image, `<10ms` tabular inference); zero GPU required. |
| **Resource Limits & Timeouts** | `15,000 ms` worker timeout, `256 KB` stdout ceiling, finite range validation on every input feature, `512px` max image downscale during Track A research extraction. |
| **Monitoring & Failure Behavior** | Returns explicit `NOT_CONFIGURED`, `BLOCKED_BY_LICENSE`, `INVALID_INPUT_SCHEMA`, `TIMEOUT`, or `UNAVAILABLE` (`advisorySignal: null`); never emits fallback fake numbers. |

---

## 6. Verification Results

- **TypeScript (`npx tsc --noEmit`):** Passed (`exit code 0`).
- **Next.js Production Build (`npm run build`):** Passed (`exit code 0`, compiled `/api/fdr/[fdrId]/documents/[documentId]/ml-screening` and all app routes).
- **Automated Integration & Isolation Tests (`node --test`, `24 / 24` passed across `6` suites, `0` failed, `0` skipped):**
  - `src/lib/fdr/__tests__/mlScreeningIntegration.test.ts` (**4/4 passed**): Input schema validation rejection, fail-closed `NOT_CONFIGURED`/`UNAVAILABLE`/`TIMEOUT` checks, SHA-256 + reproducible advisory inference on `fdr_review_prioritizer.joblib`, default `BLOCKED_BY_LICENSE` enforcement on CC-BY-NC-4.0 Kriyam models + opt-in Track A & B artifact verification, and proof that `evaluateVerifiedRegisterEligibility` + `calculateCompositeFdrRisk` remain isolated from ML signals.
  - `src/lib/fdr/__tests__/riskEngine.test.ts` (**14/14 passed**) & `src/lib/fdr/__tests__/lifecycleIntegrityAndTransactions.test.ts` (**6/6 passed**, live Supabase PostgreSQL).
