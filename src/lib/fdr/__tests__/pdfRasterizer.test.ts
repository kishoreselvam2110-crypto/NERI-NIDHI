import { describe, it } from "node:test";
import assert from "node:assert";
import { PDFDocument, rgb, degrees } from "pdf-lib";
import { PNG } from "pngjs";
import {
  rasterizePdfDocument,
  isPdfBuffer,
  PdfRasterizerError,
  COORDINATE_SYSTEM_NAME,
  DEFAULT_RASTERIZER_CONFIG,
} from "../pdfRasterizer.ts";
import {
  extractPdfTextAndOcr,
  processDocumentOcr,
} from "../ocrEngine.ts";
import {
  executeBankVerificationRequest,
  getBankVerificationProvider,
  SandboxBankVerificationProvider,
  UnconfiguredProductionBankProvider,
} from "../bankVerificationProvider.ts";
import fs from "node:fs";

// Helper to generate a small 1x1 or 10x10 PNG buffer for embedding
function createSolidPngBuffer(width = 10, height = 10, r = 200, g = 50, b = 50): Buffer {
  const png = new PNG({ width, height });
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const idx = (y * width + x) * 4;
      png.data[idx] = r;
      png.data[idx + 1] = g;
      png.data[idx + 2] = b;
      png.data[idx + 3] = 255;
    }
  }
  return PNG.sync.write(png);
}

describe("FDR PDF Rasterization Engine - Resource Bounds & Geometry", () => {
  it("should identify valid PDF buffer magic bytes '%PDF-'", () => {
    assert.strictEqual(isPdfBuffer(Buffer.from("%PDF-1.7 header")), true);
    assert.strictEqual(isPdfBuffer(Buffer.from("NOT_A_PDF")), false);
    assert.strictEqual(isPdfBuffer(Buffer.alloc(0)), false);
  });

  it("should reject empty or zero-byte PDF buffer with typed EMPTY_PDF error", async () => {
    await assert.rejects(
      async () => {
        await rasterizePdfDocument(Buffer.alloc(0));
      },
      (err: unknown) => {
        assert.ok(err instanceof PdfRasterizerError);
        assert.strictEqual(err.code, "EMPTY_PDF");
        return true;
      }
    );
  });

  it("should reject non-PDF or corrupt header with typed INVALID_PDF error", async () => {
    await assert.rejects(
      async () => {
        await rasterizePdfDocument(Buffer.from("CORRUPT_NOT_A_PDF_STREAM"));
      },
      (err: unknown) => {
        assert.ok(err instanceof PdfRasterizerError);
        assert.strictEqual(err.code, "INVALID_PDF");
        return true;
      }
    );
  });

  it("should rasterize a valid born-digital PDF and extract viewport-mapped native words", async () => {
    const doc = await PDFDocument.create();
    const page = doc.addPage([500, 300]);
    page.drawText("PUNJAB NATIONAL BANK FIXED DEPOSIT RECEIPT", {
      x: 50,
      y: 240,
      size: 14,
    });
    page.drawText("FDR No: PNB-2026-FD-99410  Amount: Rs. 15,00,000", {
      x: 50,
      y: 190,
      size: 12,
    });
    const bytes = await doc.save();
    const pdfBuffer = Buffer.from(bytes);

    const result = await rasterizePdfDocument(pdfBuffer, { scale: 1.5 });

    assert.strictEqual(result.pageCount, 1);
    assert.strictEqual(result.renderedPageCount, 1);
    assert.strictEqual(result.hasDigitalContent, true);
    assert.strictEqual(result.isMixed, false);

    const p1 = result.pages[0];
    assert.strictEqual(p1.pageNumber, 1);
    assert.strictEqual(p1.width, 750); // 500 * 1.5
    assert.strictEqual(p1.height, 450); // 300 * 1.5
    assert.strictEqual(p1.scale, 1.5);
    assert.strictEqual(p1.rotation, 0);
    assert.strictEqual(p1.coordinateSystem, COORDINATE_SYSTEM_NAME);
    assert.strictEqual(p1.isDigital, true);
    assert.ok(p1.imageBuffer.length > 0, "Rendered imageBuffer must not be empty");
    assert.ok(p1.dataUrl.startsWith("data:image/png;base64,"), "dataUrl must be a PNG data URI");

    // Verify native word coordinates lie strictly within page viewport
    assert.ok(p1.nativeWords.length >= 8, `Expected >= 8 words, got ${p1.nativeWords.length}`);
    for (const w of p1.nativeWords) {
      assert.strictEqual(w.page, 1);
      assert.ok(w.bbox.x0 >= 0, `x0 (${w.bbox.x0}) must be >= 0`);
      assert.ok(w.bbox.y0 >= 0, `y0 (${w.bbox.y0}) must be >= 0`);
      assert.ok(w.bbox.x1 <= p1.width, `x1 (${w.bbox.x1}) must be <= page width (${p1.width})`);
      assert.ok(w.bbox.y1 <= p1.height, `y1 (${w.bbox.y1}) must be <= page height (${p1.height})`);
      assert.ok(w.bbox.x1 >= w.bbox.x0, "x1 must be >= x0");
      assert.ok(w.bbox.y1 >= w.bbox.y0, "y1 must be >= y0");
    }
  });

  it("should rasterize a scanned/image-only PDF and correctly designate it as non-digital", async () => {
    const doc = await PDFDocument.create();
    const page = doc.addPage([400, 400]);
    const imageBytes = createSolidPngBuffer(60, 60, 40, 40, 180);
    const embeddedImage = await doc.embedPng(imageBytes);
    page.drawImage(embeddedImage, { x: 50, y: 50, width: 200, height: 200 });
    const bytes = await doc.save();
    const pdfBuffer = Buffer.from(bytes);

    const result = await rasterizePdfDocument(pdfBuffer, { scale: 1.0 });

    assert.strictEqual(result.pageCount, 1);
    assert.strictEqual(result.hasDigitalContent, false);
    assert.strictEqual(result.hasScannedContent, true);
    assert.strictEqual(result.pages[0].isDigital, false);
    assert.ok(
      result.pages[0].fallbackReason?.includes("Scanned raster OCR required"),
      "Should record raster OCR fallback reason for scanned PDF"
    );
    assert.ok(result.pages[0].imageBuffer.length > 0, "Must render scanned page image");
  });

  it("should handle multi-page PDFs and respect maxPages configuration limit", async () => {
    const doc = await PDFDocument.create();
    doc.addPage([300, 200]);
    doc.addPage([300, 200]);
    doc.addPage([300, 200]);
    const bytes = await doc.save();
    const pdfBuffer = Buffer.from(bytes);

    const result = await rasterizePdfDocument(pdfBuffer, { maxPages: 2 });

    assert.strictEqual(result.pageCount, 3, "Total document pages is 3");
    assert.strictEqual(result.renderedPageCount, 2, "Only maxPages (2) rendered");
    assert.strictEqual(result.pages.length, 2);
    assert.strictEqual(result.pages[0].pageNumber, 1);
    assert.strictEqual(result.pages[1].pageNumber, 2);
  });

  it("should classify a mixed PDF with both digital and scanned pages as isMixed = true", async () => {
    const doc = await PDFDocument.create();
    // Page 1: Digital text
    const p1 = doc.addPage([400, 300]);
    p1.drawText("Digital Covering Letter: State Bank of India Term Deposit Receipt Verification", {
      x: 30,
      y: 200,
      size: 12,
    });
    // Page 2: Image scan only (no text)
    const p2 = doc.addPage([400, 300]);
    const imgBytes = createSolidPngBuffer(50, 50, 10, 10, 10);
    const embeddedImg = await doc.embedPng(imgBytes);
    p2.drawImage(embeddedImg, { x: 50, y: 50, width: 250, height: 200 });

    const bytes = await doc.save();
    const pdfBuffer = Buffer.from(bytes);

    const result = await rasterizePdfDocument(pdfBuffer, { maxPages: 2 });

    assert.strictEqual(result.isMixed, true, "Should identify mixed digital and scanned PDF");
    assert.strictEqual(result.pages[0].isDigital, true);
    assert.strictEqual(result.pages[1].isDigital, false);
  });

  it("should accurately handle rotated pages (90 degrees) and swap viewport dimensions", async () => {
    const doc = await PDFDocument.create();
    const page = doc.addPage([400, 250]); // width: 400, height: 250
    page.setRotation(degrees(90));
    page.drawText("Rotated Deposit Slip Verification", { x: 30, y: 150, size: 12 });
    const bytes = await doc.save();
    const pdfBuffer = Buffer.from(bytes);

    const result = await rasterizePdfDocument(pdfBuffer, { scale: 1.0 });

    const p = result.pages[0];
    assert.strictEqual(p.rotation, 90);
    // At 90 degrees rotation, width and height swap: width becomes 250, height becomes 400
    assert.strictEqual(p.width, 250);
    assert.strictEqual(p.height, 400);
  });

  it("should enforce DIMENSION_LIMIT_EXCEEDED when rendered page exceeds maxPageDimensionPx", async () => {
    const doc = await PDFDocument.create();
    doc.addPage([500, 500]); // at scale 1.0, 500px
    const bytes = await doc.save();
    const pdfBuffer = Buffer.from(bytes);

    await assert.rejects(
      async () => {
        await rasterizePdfDocument(pdfBuffer, {
          scale: 1.0,
          maxPageDimensionPx: 300, // Limit to 300px
        });
      },
      (err: unknown) => {
        assert.ok(err instanceof PdfRasterizerError);
        assert.strictEqual(err.code, "DIMENSION_LIMIT_EXCEEDED");
        return true;
      }
    );
  });

  it("should enforce TOTAL_PIXELS_EXCEEDED when cumulative memory allocation is exceeded", async () => {
    const doc = await PDFDocument.create();
    doc.addPage([300, 300]); // 90,000 pixels
    const bytes = await doc.save();
    const pdfBuffer = Buffer.from(bytes);

    await assert.rejects(
      async () => {
        await rasterizePdfDocument(pdfBuffer, {
          scale: 1.0,
          maxTotalPixels: 50_000, // Limit to 50k pixels
        });
      },
      (err: unknown) => {
        assert.ok(err instanceof PdfRasterizerError);
        assert.strictEqual(err.code, "TOTAL_PIXELS_EXCEEDED");
        return true;
      }
    );
  });
});

describe("FDR OCR Pipeline - Hybrid PDF Ingestion & Coordinate Contract", () => {
  it("should process born-digital PDF through hybrid pipeline and populate NATIVE_PDF mode", async () => {
    const doc = await PDFDocument.create();
    const page = doc.addPage([600, 400]);
    page.drawText(
      "CANARA BANK\nFIXED DEPOSIT RECEIPT\nFDR No: CAN-2026-FD-11029\nAmount: Rs. 25,00,000.00\nIssue Date: 15/01/2026\nMaturity Date: 15/01/2031\nIFSC: CNRB0001294",
      { x: 50, y: 320, size: 13 }
    );
    const bytes = await doc.save();
    const pdfBuffer = Buffer.from(bytes);

    const result = await processDocumentOcr("doc-hybrid-digital-test", pdfBuffer, "application/pdf");

    assert.strictEqual(result.status, "COMPLETED");
    assert.strictEqual(result.pipelineMode, "NATIVE_PDF");
    assert.ok(result.pageDetails && result.pageDetails.length > 0);
    assert.strictEqual(result.pageDetails[0].sourceType, "NATIVE_PDF_TEXT");
    assert.strictEqual(result.extractedFdrNumber, "CAN-2026-FD-11029");
    assert.strictEqual(result.extractedAmount, 2500000);
    assert.strictEqual(result.extractedBankName, "Canara Bank");
    assert.strictEqual(result.extractedIfsc, "CNRB0001294");

    // Candidate bounding boxes must be populated and non-negative
    const fdrCandidate = result.candidates!.fdrNumber;
    assert.ok(fdrCandidate.boundingBox, "FDR Number candidate must possess bounding box");
    assert.ok(fdrCandidate.boundingBox.x0 >= 0);
    assert.ok(fdrCandidate.boundingBox.y0 >= 0);
    assert.ok(fdrCandidate.boundingBox.x1 > fdrCandidate.boundingBox.x0);
    assert.ok(fdrCandidate.boundingBox.y1 > fdrCandidate.boundingBox.y0);

    const bankCandidate = result.candidates!.bankName;
    assert.ok(bankCandidate.boundingBox, "Bank name candidate must possess multi-word bounding box");
    assert.ok(bankCandidate.boundingBox.x1 > bankCandidate.boundingBox.x0);
  });

  it("should safely handle malformed or truncated PDF buffers without throwing unhandled exceptions", async () => {
    const corruptBuffer = Buffer.from("%PDF-1.4 [TRUNCATED_CORRUPT_BYTES");
    const result = await processDocumentOcr("doc-corrupt-pdf-test", corruptBuffer, "application/pdf");

    // Recovers gracefully with safe error state
    assert.ok(result.status === "COMPLETED" || result.status === "FAILED");
    assert.strictEqual(result.extractedFdrNumber, null);
    assert.strictEqual(result.extractedAmount, null);
  });
});

describe("FDR Bank Verification - Legacy Cleanup & Invariant Verification", () => {
  it("should confirm the obsolete src/lib/fdr/bankVerification.ts is completely removed", () => {
    const legacyPath = "src/lib/fdr/bankVerification.ts";
    const exists = fs.existsSync(legacyPath);
    assert.strictEqual(
      exists,
      false,
      "src/lib/fdr/bankVerification.ts must NOT exist in the application source tree"
    );

    // Confirm non-executable documentation archive exists
    const archivePath = "docs/implementation/archive/bankVerification.legacy.ts.txt";
    assert.strictEqual(
      fs.existsSync(archivePath),
      true,
      "Legacy implementation must be preserved in documentation archive"
    );
  });

  it("CRITICAL: Authoritative Sandbox provider outcomes must NEVER be represented as EXTERNAL_VERIFIED", async () => {
    const provider = new SandboxBankVerificationProvider();
    const matchResponse = await provider.verifyInstrument({
      fdrId: "fdr-synth-101",
      fdrNumber: "FDR-2021-SBI-88210",
      amount: 3500000,
      bankName: "State Bank of India",
      ifscCode: "SBIN0004132",
      officerUserId: "usr-officer-01",
      officerName: "Officer",
      officerRole: "Regulatory Scrutiny Officer",
    });

    assert.strictEqual(matchResponse.outcome, "UNAVAILABLE");
    assert.strictEqual(matchResponse.status, "UNAVAILABLE");
    assert.strictEqual(matchResponse.verificationMode, "SANDBOX_SIMULATED");
    assert.strictEqual(matchResponse.verifiedFields, null);
    assert.strictEqual(matchResponse.error?.code, "SANDBOX_DISABLED");
    assert.notStrictEqual(
      matchResponse.outcome,
      "EXTERNAL_VERIFIED",
      "Sandbox results must NEVER return or be labeled as EXTERNAL_VERIFIED"
    );
    assert.ok(
      matchResponse.disclaimer.includes("QUARANTINED") ||
      matchResponse.disclaimer.includes("Sandbox"),
      "Response must include explicit quarantine/sandbox disclaimer"
    );
  });

  it("Production provider adapter boundary strictly returns NOT_CONFIGURED when no live credentials exist", async () => {
    const prodProvider = new UnconfiguredProductionBankProvider();
    const statusDto = await prodProvider.getStatus();

    assert.strictEqual(statusDto.isConfigured, false);
    assert.strictEqual(statusDto.status, "NOT_CONFIGURED");

    const response = await prodProvider.verifyInstrument({
      fdrId: "fdr-synth-101",
      fdrNumber: "FDR-2021-SBI-88210",
      amount: 3500000,
      bankName: "State Bank of India",
      ifscCode: "SBIN0004132",
      officerUserId: "usr-officer-01",
      officerName: "Officer",
      officerRole: "Regulatory Scrutiny Officer",
    });

    assert.strictEqual(response.outcome, "NOT_CONFIGURED");
    assert.strictEqual(response.status, "FAILED");
    assert.strictEqual(response.verificationMode, "PRODUCTION_LIVE");
  });
});
