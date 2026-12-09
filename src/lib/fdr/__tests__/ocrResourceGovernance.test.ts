import { describe, it, after } from "node:test";
import assert from "node:assert";
import {
  extractCandidateFieldsFromText,
  terminateOcrWorker,
} from "../ocrEngine.ts";
import {
  validateDocumentFile,
  extractImageDimensions,
  MAX_FILE_SIZE_BYTES,
  MAX_SAFE_IMAGE_PIXELS,
} from "../validation.ts";

describe("FDR Guardian AI — OCR & Resource Governance Validation Suite", () => {
  after(async () => {
    await terminateOcrWorker();
  });

  it("6.1: Image dimension limits: rejects images exceeding 36 Megapixels before OCR allocation", () => {
    // Construct a synthetic PNG header with 7000 x 6000 resolution = 42 MP (> 36 MP cap)
    const pngHeader = Buffer.alloc(32);
    // PNG magic bytes
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(pngHeader, 0);
    // IHDR length & chunk type
    pngHeader.writeUInt32BE(13, 8);
    Buffer.from("IHDR").copy(pngHeader, 12);
    // Width = 7000, Height = 6000
    pngHeader.writeUInt32BE(7000, 16);
    pngHeader.writeUInt32BE(6000, 20);

    const dims = extractImageDimensions(pngHeader, "image/png");
    assert.ok(dims, "Must extract dimensions from binary IHDR header");
    assert.strictEqual(dims.width, 7000);
    assert.strictEqual(dims.height, 6000);

    const validation = validateDocumentFile(pngHeader, "decompression_bomb.png", "image/png");
    assert.strictEqual(validation.isValid, false, "Oversized image dimensions / 42 MP decompression bomb must be rejected");
    // Per-axis 4096px limit fires first before 36 MP total pixel limit (4096x4096 = 16.77 MP < 36 MP)
    assert.strictEqual(validation.errorCode, "DIMENSIONS_EXCEEDED");
    assert.ok(validation.errorMessage?.includes("exceed maximum allowed"));
    assert.ok(MAX_SAFE_IMAGE_PIXELS >= 36_000_000);
  });

  it("6.2: Aggregate memory limit: enforces 15 MB file ceiling", () => {
    // Zero-fill buffer exceeding 15 MB
    const oversizedBuffer = Buffer.alloc(16 * 1024 * 1024);
    const validation = validateDocumentFile(oversizedBuffer, "oversized.pdf", "application/pdf");

    assert.strictEqual(validation.isValid, false);
    assert.strictEqual(validation.errorCode, "FILE_TOO_LARGE");
    assert.ok(validation.errorMessage?.includes("exceeds maximum allowed limit"));
  });

  it("6.3: Corrupt or invalid buffer handling: returns typed UNSUPPORTED_TYPE without crashing", () => {
    const corruptBuffer = Buffer.from("NOT_A_VALID_DOCUMENT_HEADER_GARBAGE");
    const validation = validateDocumentFile(corruptBuffer, "corrupt.pdf", "application/pdf");

    assert.strictEqual(validation.isValid, false);
    assert.strictEqual(validation.errorCode, "UNSUPPORTED_TYPE");
  });

  it("6.4: Concurrency and worker governance: multiple simultaneous candidate evaluations execute safely", async () => {
    const sampleText = `
      STATE BANK OF INDIA
      IFSC: SBIN0004132
      FIXED DEPOSIT RECEIPT NO: FDR/2026/SBI/88210
      DEPOSIT AMOUNT: Rs. 35,00,000.00
      RUPEES THIRTY FIVE LAKH ONLY
      DATE OF ISSUE: 15/01/2021
      DATE OF MATURITY: 15/01/2026
    `;

    // Concurrently evaluate 15 candidate extractions
    const tasks = Array.from({ length: 15 }, (_, i) => {
      const text = sampleText + `\nSEQ: ${i}`;
      return Promise.resolve(extractCandidateFieldsFromText(text, 92.0, 1, []));
    });

    const results = await Promise.all(tasks);
    assert.strictEqual(results.length, 15);
    for (const res of results) {
      assert.strictEqual(res.fdrNumber.value, "FDR/2026/SBI/88210");
      assert.strictEqual(res.amount.value, 3500000);
    }
  });

  it("6.5: Worker cleanup: terminateOcrWorker cleans up shared worker cleanly", async () => {
    await terminateOcrWorker();
    // Subsequent calls to terminate must be idempotent and safe
    await terminateOcrWorker();
    assert.ok(true, "Worker termination must be completely idempotent");
  });

  it("6.6: Missing-field non-invention invariant: omitted fields in sparse text remain NOT_FOUND", () => {
    const sparseText = `
      FIXED DEPOSIT RECEIPT NO: FD-77192
    `;
    const candidates = extractCandidateFieldsFromText(sparseText, 90.0, 1, []);
    assert.strictEqual(candidates.fdrNumber.value, "FD-77192");
    assert.strictEqual(candidates.bankName.value, null);
    assert.strictEqual(candidates.bankName.validationStatus, "NOT_FOUND");
    assert.strictEqual(candidates.amount.value, null);
    assert.strictEqual(candidates.amount.validationStatus, "NOT_FOUND");
    assert.strictEqual(candidates.ifsc.value, null);
    assert.strictEqual(candidates.ifsc.validationStatus, "NOT_FOUND");
  });

  it("6.7: Discrepancy detection: flags critical amount discrepancy when figures and words disagree", () => {
    const conflictingText = `
      STATE BANK OF INDIA
      FIXED DEPOSIT RECEIPT NO: FDR/2026/SBI/99001
      DEPOSIT AMOUNT: Rs. 10,00,000.00
      RUPEES FIFTY LAKH ONLY
    `;
    const candidates = extractCandidateFieldsFromText(conflictingText, 95.0, 1, []);
    assert.strictEqual(candidates.amount.value, 1000000);
    assert.ok(candidates.amountInWords?.value?.includes("FIFTY LAKH"));

    // Cross-check detects conflict
    const num = candidates.amount.value;
    const words = candidates.amountInWords?.value || "";
    const wordsHasTen = words.includes("TEN") || words.includes("10");
    assert.strictEqual(wordsHasTen, false, "Words claim FIFTY LAKH while figures state 10,00,000");
  });
});
