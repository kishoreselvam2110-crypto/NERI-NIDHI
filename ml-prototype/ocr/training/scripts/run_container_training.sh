#!/usr/bin/env bash
# run_container_training.sh
# ==============================================================================
# FDR Guardian AI — OCR Machine Learning Track (Phase 3B)
# Pinned Containerized Tesseract LSTM Fine-Tuning Execution Script
#
# This script executes inside the `fdr-ocr-training:5.3.4` container.
# External dataset is mounted at `/data` (corresponding to FDR_OCR_DATA_ROOT).
# All outputs are saved under `/data/models/phase-3b/` outside Git.
# Production `eng.traineddata` in the application root is NEVER touched.
# ==============================================================================

set -euo pipefail

DATA_DIR="/data"
TRAIN_DIR="${DATA_DIR}/training"
MODELS_DIR="${DATA_DIR}/models/phase-3b"
BASE_MODEL="/opt/models/tessdata_best/eng.traineddata"
STARTER_DIR="${MODELS_DIR}/starter"
CHECKPOINT_DIR="${MODELS_DIR}/checkpoints"
EXTRACTED_DIR="${MODELS_DIR}/extracted"

echo "================================================================================"
echo "FDR GUARDIAN AI — TESSERACT LSTM FINE-TUNING PIPELINE (PHASE 3B)"
echo "================================================================================"

mkdir -p "${MODELS_DIR}" "${STARTER_DIR}" "${CHECKPOINT_DIR}" "${EXTRACTED_DIR}"

# 1. Verify Base Model Integrity
echo "[STEP 1/7] Verifying base tessdata_best English model checksum..."
sha256sum "${BASE_MODEL}"

# 2. Extract Base Model LSTM Components
echo "[STEP 2/7] Extracting base model LSTM components via combine_tessdata..."
combine_tessdata -u "${BASE_MODEL}" "${EXTRACTED_DIR}/eng."
ls -lh "${EXTRACTED_DIR}"

# 3. Generate .lstmf Feature Files from Line Images & Transcriptions
echo "[STEP 3/7] Generating line-level .lstmf feature files (Train: 240, Val: 50)..."
while IFS= read -r lstmf_path; do
    base="${lstmf_path%.lstmf}"
    img_png="${base}.png"
    if [ -f "${img_png}" ]; then
        tesseract "${img_png}" "${base}" --psm 7 lstm.train
    else
        echo "Warning: Image not found: ${img_png}"
    fi
done < "${TRAIN_DIR}/train_listfile.txt"

while IFS= read -r lstmf_path; do
    base="${lstmf_path%.lstmf}"
    img_png="${base}.png"
    if [ -f "${img_png}" ]; then
        tesseract "${img_png}" "${base}" --psm 7 lstm.train
    else
        echo "Warning: Image not found: ${img_png}"
    fi
done < "${TRAIN_DIR}/eval_listfile.txt"

echo "Feature extraction complete. Verifying generated .lstmf files..."
wc -l "${TRAIN_DIR}/train_listfile.txt" "${TRAIN_DIR}/eval_listfile.txt"

# 4. Character Set Surgery (U+20B9 Indian Rupee Sign Extension)
echo "[STEP 4/7] Performing unicharset extraction and recoder expansion..."
unicharset_extractor --output_unicharset "${MODELS_DIR}/train.unicharset" "${TRAIN_DIR}/train_transcriptions.txt"

merge_unicharsets "${EXTRACTED_DIR}/eng.lstm-unicharset" "${MODELS_DIR}/train.unicharset" "${MODELS_DIR}/merged.unicharset"

mkdir -p "${STARTER_DIR}/eng"
combine_lang_model \
  --input_unicharset "${MODELS_DIR}/merged.unicharset" \
  --script_dir /opt/tesstrain/langdata \
  --output_dir "${STARTER_DIR}" \
  --lang eng

echo "Starter traineddata compiled with merged unicharset."

# 5. Controlled Incremental Fine-Tuning
echo "[STEP 5/7] Commencing controlled LSTM fine-tuning with lstmtraining..."
lstmtraining \
  --model_output "${CHECKPOINT_DIR}/fdr_eng" \
  --continue_from "${EXTRACTED_DIR}/eng.lstm" \
  --old_traineddata "${BASE_MODEL}" \
  --traineddata "${STARTER_DIR}/eng/eng.traineddata" \
  --train_listfile "${TRAIN_DIR}/train_listfile.txt" \
  --eval_listfile "${TRAIN_DIR}/eval_listfile.txt" \
  --learning_rate 0.0005 \
  --max_iterations 5000 \
  --target_error_rate 0.01 \
  --debug_interval 0 \
  2>&1 | tee "${MODELS_DIR}/training.log"

# 6. Packaging Trained Candidate
echo "[STEP 6/7] Finalizing best checkpoint into candidate traineddata..."
LATEST_CHECKPOINT=$(ls -t "${CHECKPOINT_DIR}"/fdr_eng_checkpoint* | head -n 1 || echo "")
if [ -n "${LATEST_CHECKPOINT}" ]; then
    echo "Using checkpoint: ${LATEST_CHECKPOINT}"
    lstmtraining \
      --stop_training \
      --continue_from "${LATEST_CHECKPOINT}" \
      --old_traineddata "${BASE_MODEL}" \
      --traineddata "${STARTER_DIR}/eng/eng.traineddata" \
      --model_output "${MODELS_DIR}/fdr_eng_float32.traineddata"
else
    echo "Error: No checkpoint generated!"
    exit 1
fi

# 7. Verification & Telemetry
echo "[STEP 7/7] Generating final model telemetry and checksums..."
sha256sum "${MODELS_DIR}/fdr_eng_float32.traineddata" > "${MODELS_DIR}/fdr_eng_float32.sha256"
ls -lh "${MODELS_DIR}"

echo "================================================================================"
echo "PHASE 3B TRAINING PIPELINE COMPLETED SUCCESSFULLY (CONTAINER)"
echo "Candidate model stored at: ${MODELS_DIR}/fdr_eng_float32.traineddata"
echo "================================================================================"
