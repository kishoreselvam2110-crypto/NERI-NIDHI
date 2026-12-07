/**
 * Unit Tests - FDR Real OCR Pipeline & Candidate Field Extraction Engine
 * SIH26265 - Streamline of Security Deposit / FDR Portal
 *
 * All fixtures used are strictly SYNTHETIC_FIXTURE test data.
 */

import { describe, it } from "node:test";
import assert from "node:assert";
import { PDFDocument } from "pdf-lib";
import {
  processDocumentOcr,
  persistDocumentExtraction,
  recordFieldCorrection,
  extractCandidateFieldsFromText,
  findFieldBoundingBox,
  getInMemoryExtraction,
  clearInMemoryExtractions,
  REGULATORY_OCR_DISCLAIMER,
  OCR_ENGINE_NAME,
} from "../ocrEngine.ts";
import { analyzeTextLayoutConsistency } from "../elaAndLayoutAnalyzer.ts";
import { detectSealAndSignatureRegions } from "../sealAndSignatureDetector.ts";

describe("FDR OCR Engine - Candidate Field Regex & Heuristic Parsing", () => {
  it("should parse standard Indian banking fields from synthetic text [SYNTHETIC_FIXTURE]", () => {
    const syntheticText = `
      STATE BANK OF INDIA
      COMMERCIAL BRANCH, NEW DELHI
      FIXED DEPOSIT RECEIPT
      FDR No: FDR-2026-SBI-88210
      Name of Institution: Apex Institute of Technology
      Deposit Amount: Rs. 25,00,000.00
      Date of Issue: 15/01/2026
      Maturity Date: 15/01/2031
      IFSC Code: SBIN0004132
      Tenure: 60 Months
    `;

    const candidates = extractCandidateFieldsFromText(syntheticText, 95, 1);

    assert.strictEqual(candidates.fdrNumber.value, "FDR-2026-SBI-88210");
    assert.strictEqual(candidates.fdrNumber.validationStatus, "CANDIDATE");
    assert.match(candidates.fdrNumber.supportingTextSnippet || "", /FDR No:/i);

    assert.strictEqual(candidates.bankName.value, "State Bank of India");
    assert.strictEqual(candidates.amount.value, 2500000);
    assert.strictEqual(candidates.issueDate.value, "2026-01-15");
    assert.strictEqual(candidates.maturityDate.value, "2031-01-15");
    assert.strictEqual(candidates.ifsc.value, "SBIN0004132");
    assert.match(candidates.institutionName.value || "", /Apex Institute of Technology/i);
  });

  it("should safely handle documents with missing or omitted fields without inventing values [SYNTHETIC_FIXTURE]", () => {
    const sparseText = `
      HDFC BANK LTD
      ACKNOWLEDGED RECEIPT OF PLEDGE
      This is to certify receipt of documents from the institute.
    `;

    const candidates = extractCandidateFieldsFromText(sparseText, 90, 1);

    assert.strictEqual(candidates.bankName.value, "HDFC Bank Ltd");
    assert.strictEqual(candidates.fdrNumber.value, null);
    assert.strictEqual(candidates.fdrNumber.validationStatus, "NOT_FOUND");
    assert.strictEqual(candidates.amount.value, null);
    assert.strictEqual(candidates.amount.validationStatus, "NOT_FOUND");
    assert.strictEqual(candidates.maturityDate.value, null);
    assert.strictEqual(candidates.maturityDate.validationStatus, "NOT_FOUND");
  });

  it("should normalize dates across diverse Indian bank formats [SYNTHETIC_FIXTURE]", () => {
    const textDmy = "Deposit Date: 31/03/2026\nMaturity Date: 31/03/2031";
    const candidates = extractCandidateFieldsFromText(textDmy, 90, 1);

    assert.strictEqual(candidates.issueDate.value, "2026-03-31");
    assert.strictEqual(candidates.maturityDate.value, "2031-03-31");
  });
});

describe("FDR OCR Pipeline - End-to-End Extraction on Synthetic PDF", () => {
  it("should extract text and candidates from an actual generated PDF document [SYNTHETIC_FIXTURE]", async () => {
    const pdfDoc = await PDFDocument.create();
    const page = pdfDoc.addPage([600, 400]);
    page.drawText(
      "PUNJAB NATIONAL BANK\nFIXED DEPOSIT RECEIPT\nFDR No: PNB-2026-FD-99410\nDeposit Amount: Rs. 15,00,000.00\nIssue Date: 10/02/2026\nMaturity Date: 10/02/2031\nIFSC: PUNB0014200",
      { x: 50, y: 320, size: 14 }
    );
    const pdfBytes = await pdfDoc.save();
    const buffer = Buffer.from(pdfBytes);

    const result = await processDocumentOcr("doc-test-ocr-pdf", buffer, "application/pdf");

    assert.strictEqual(result.status, "COMPLETED");
    assert.strictEqual(result.ocrEngine, OCR_ENGINE_NAME);
    assert.ok(result.confidenceScore === null || result.confidenceScore >= 0.7, `Expected confidence to be null or >= 0.7, got ${result.confidenceScore}`);
    assert.strictEqual(result.extractedFdrNumber, "PNB-2026-FD-99410");
    assert.strictEqual(result.extractedAmount, 1500000);
    assert.strictEqual(result.extractedBankName, "Punjab National Bank");
    assert.strictEqual(result.extractedIfsc, "PUNB0014200");
    assert.strictEqual(result.extractedIssueDate, "2026-02-10");
    assert.strictEqual(result.extractedMaturityDate, "2031-02-10");
  });

  it("should handle corrupt or invalid file buffers gracefully with useful error status [SYNTHETIC_FIXTURE]", async () => {
    const corruptBuffer = Buffer.from("THIS_IS_NOT_A_VALID_PDF_OR_IMAGE_BUFFER");

    const result = await processDocumentOcr("doc-test-corrupt", corruptBuffer, "application/pdf");

    // Recovers safely without crashing with explicit FAILED status
    assert.strictEqual(result.status, "FAILED");
    assert.strictEqual(result.confidenceScore, null, "Failed recognition must have null confidenceScore");
    assert.strictEqual(result.candidates, null, "Failed recognition must not generate placeholder legacy candidates");
    assert.strictEqual(result.extractedFdrNumber, null);
    assert.strictEqual(result.extractedAmount, null);
    assert.strictEqual(result.extractedText, "");
    assert.strictEqual(result.words?.length, 0);
  });

  it("should guarantee that unsuccessful recognition produces strictly null confidence and zero candidate placeholders", async () => {
    const invalidImageBuffer = Buffer.from("NOT_AN_IMAGE");
    const result = await processDocumentOcr("doc-test-img-fail", invalidImageBuffer, "image/png");

    assert.strictEqual(result.status, "FAILED");
    assert.strictEqual(result.confidenceScore, null, "Confidence must be null, never 0.0 or a fabricated number");
    assert.strictEqual(result.candidates, null, "Candidates must be null, never placeholder candidates");
    assert.strictEqual(result.extractedText, "");
    assert.ok(result.documentResult?.error, "Must attach typed OcrEngineError");
  });
});

describe("FDR OCR Reviewer Corrections & Audit Trail", () => {
  it("should record reviewer correction, preserve original value, and log justification [SYNTHETIC_FIXTURE]", async () => {
    clearInMemoryExtractions();

    const mockExtraction = {
      id: "ocr_doc_corr_test",
      documentId: "doc_corr_test",
      extractedFdrNumber: "FDR-2026-SBI-88210-TYPO",
      extractedAmount: 2500000,
      extractedBankName: "State Bank of India",
      extractedIfsc: "SBIN0004132",
      extractedIssueDate: "2026-01-15",
      extractedMaturityDate: "2031-01-15",
      extractedInstitutionName: null,
      confidenceScore: 0.94,
      confidenceStatus: "MEASURED" as const,
      ocrEngine: OCR_ENGINE_NAME,
      ocrVersion: "7.0.0",
      processingDurationMs: 450,
      extractedText: "Sample extracted text",
      pageCount: 1,
      status: "COMPLETED" as const,
      candidates: {
        fdrNumber: {
          field: "fdrNumber",
          value: "FDR-2026-SBI-88210-TYPO",
          rawValue: "FDR-2026-SBI-88210-TYPO",
          confidence: 0.94,
          sourcePage: 1,
          supportingTextSnippet: "FDR No: FDR-2026-SBI-88210-TYPO",
          validationStatus: "CANDIDATE" as const,
        },
        bankName: {
          field: "bankName",
          value: "State Bank of India",
          rawValue: "State Bank of India",
          confidence: 0.95,
          sourcePage: 1,
          supportingTextSnippet: "State Bank of India",
          validationStatus: "CANDIDATE" as const,
        },
        institutionName: { field: "institutionName", value: null, rawValue: null, confidence: 0, sourcePage: 1, supportingTextSnippet: null, validationStatus: "NOT_FOUND" as const },
        amount: { field: "amount", value: 2500000, rawValue: "2500000", confidence: 0.94, sourcePage: 1, supportingTextSnippet: "2500000", validationStatus: "CANDIDATE" as const },
        issueDate: { field: "issueDate", value: "2026-01-15", rawValue: "2026-01-15", confidence: 0.94, sourcePage: 1, supportingTextSnippet: "2026-01-15", validationStatus: "CANDIDATE" as const },
        maturityDate: { field: "maturityDate", value: "2031-01-15", rawValue: "2031-01-15", confidence: 0.94, sourcePage: 1, supportingTextSnippet: "2031-01-15", validationStatus: "CANDIDATE" as const },
        ifsc: { field: "ifsc", value: "SBIN0004132", rawValue: "SBIN0004132", confidence: 0.94, sourcePage: 1, supportingTextSnippet: "SBIN0004132", validationStatus: "CANDIDATE" as const },
      },
      corrections: [],
      createdAt: new Date().toISOString(),
    };

    await persistDocumentExtraction("doc_corr_test", mockExtraction);

    const correction = await recordFieldCorrection(
      "ocr_doc_corr_test",
      "fdr-synth-101",
      "inst-synth-001",
      "fdrNumber",
      "FDR-2026-SBI-88210",
      {
        userId: "usr-officer-44",
        userName: "Rajesh Kumar (Scrutiny Officer)",
        userRole: "Regulatory Scrutiny Officer",
      },
      "Corrected OCR suffix artifact '-TYPO' after inspecting high-resolution bank seal."
    );

    assert.strictEqual(correction.originalValue, "FDR-2026-SBI-88210-TYPO");
    assert.strictEqual(correction.correctedValue, "FDR-2026-SBI-88210");
    assert.strictEqual(correction.correctedByUserId, "usr-officer-44");
    assert.match(correction.justification, /after inspecting high-resolution bank seal/i);

    // Verify in-memory updated value reflects correction while preserving original in correction record
    const updated = getInMemoryExtraction("doc_corr_test");
    assert.strictEqual(updated?.extractedFdrNumber, "FDR-2026-SBI-88210");
  });

  it("should include regulatory disclaimer that OCR confidence is not proof of bank authenticity", () => {
    assert.match(REGULATORY_OCR_DISCLAIMER, /must NEVER be interpreted as evidence of document authenticity/i);
  });
});

describe("FDR OCR Geometry & Bounding Box Mapping (Phase 2)", () => {
  const sampleOcrWords = [
    { text: "STATE", confidence: 99, bbox: { x0: 50, y0: 40, x1: 95, y1: 55 }, page: 1 },
    { text: "BANK", confidence: 98, bbox: { x0: 100, y0: 40, x1: 140, y1: 55 }, page: 1 },
    { text: "OF", confidence: 99, bbox: { x0: 145, y0: 40, x1: 165, y1: 55 }, page: 1 },
    { text: "INDIA", confidence: 99, bbox: { x0: 170, y0: 40, x1: 215, y1: 55 }, page: 1 },
    { text: "FIXED", confidence: 96, bbox: { x0: 50, y0: 70, x1: 95, y1: 85 }, page: 1 },
    { text: "DEPOSIT", confidence: 97, bbox: { x0: 100, y0: 70, x1: 160, y1: 85 }, page: 1 },
    { text: "RECEIPT", confidence: 96, bbox: { x0: 165, y0: 70, x1: 225, y1: 85 }, page: 1 },
    { text: "FDR", confidence: 97, bbox: { x0: 50, y0: 100, x1: 80, y1: 115 }, page: 1 },
    { text: "No:", confidence: 95, bbox: { x0: 85, y0: 100, x1: 105, y1: 115 }, page: 1 },
    { text: "FDR-2026-SBI-88210", confidence: 96, bbox: { x0: 110, y0: 100, x1: 260, y1: 115 }, page: 1 },
    { text: "Name", confidence: 96, bbox: { x0: 50, y0: 130, x1: 85, y1: 145 }, page: 1 },
    { text: "of", confidence: 98, bbox: { x0: 90, y0: 130, x1: 105, y1: 145 }, page: 1 },
    { text: "Institution:", confidence: 96, bbox: { x0: 110, y0: 130, x1: 180, y1: 145 }, page: 1 },
    { text: "Apex", confidence: 97, bbox: { x0: 185, y0: 130, x1: 220, y1: 145 }, page: 1 },
    { text: "Institute", confidence: 97, bbox: { x0: 225, y0: 130, x1: 280, y1: 145 }, page: 1 },
    { text: "of", confidence: 98, bbox: { x0: 285, y0: 130, x1: 300, y1: 145 }, page: 1 },
    { text: "Technology", confidence: 97, bbox: { x0: 305, y0: 130, x1: 380, y1: 145 }, page: 1 },
    { text: "Deposit", confidence: 96, bbox: { x0: 50, y0: 160, x1: 100, y1: 175 }, page: 1 },
    { text: "Amount:", confidence: 96, bbox: { x0: 105, y0: 160, x1: 160, y1: 175 }, page: 1 },
    { text: "Rs.", confidence: 95, bbox: { x0: 165, y0: 160, x1: 185, y1: 175 }, page: 1 },
    { text: "25,00,000.00", confidence: 95, bbox: { x0: 190, y0: 160, x1: 275, y1: 175 }, page: 1 },
    { text: "Date", confidence: 97, bbox: { x0: 50, y0: 190, x1: 80, y1: 205 }, page: 1 },
    { text: "of", confidence: 98, bbox: { x0: 85, y0: 190, x1: 100, y1: 205 }, page: 1 },
    { text: "Issue:", confidence: 97, bbox: { x0: 105, y0: 190, x1: 145, y1: 205 }, page: 1 },
    { text: "15/01/2026", confidence: 96, bbox: { x0: 150, y0: 190, x1: 220, y1: 205 }, page: 1 },
    { text: "Maturity", confidence: 97, bbox: { x0: 50, y0: 220, x1: 105, y1: 235 }, page: 1 },
    { text: "Date:", confidence: 97, bbox: { x0: 110, y0: 220, x1: 145, y1: 235 }, page: 1 },
    { text: "15/01/2031", confidence: 96, bbox: { x0: 150, y0: 220, x1: 220, y1: 235 }, page: 1 },
    { text: "IFSC", confidence: 98, bbox: { x0: 50, y0: 250, x1: 80, y1: 265 }, page: 1 },
    { text: "Code:", confidence: 97, bbox: { x0: 85, y0: 250, x1: 120, y1: 265 }, page: 1 },
    { text: "SBIN0004132", confidence: 98, bbox: { x0: 125, y0: 250, x1: 215, y1: 265 }, page: 1 },
    { text: "Branch", confidence: 98, bbox: { x0: 50, y0: 320, x1: 95, y1: 335 }, page: 1 },
    { text: "Manager", confidence: 97, bbox: { x0: 100, y0: 320, x1: 150, y1: 335 }, page: 1 },
    { text: "Official", confidence: 98, bbox: { x0: 250, y0: 320, x1: 290, y1: 335 }, page: 1 },
    { text: "Seal", confidence: 98, bbox: { x0: 295, y0: 320, x1: 325, y1: 335 }, page: 1 },
  ];

  it("should extract candidate fields and populate exact bounding boxes on matched tokens", () => {
    const text = `
      STATE BANK OF INDIA
      FIXED DEPOSIT RECEIPT
      FDR No: FDR-2026-SBI-88210
      Name of Institution: Apex Institute of Technology
      Deposit Amount: Rs. 25,00,000.00
      Date of Issue: 15/01/2026
      Maturity Date: 15/01/2031
      IFSC Code: SBIN0004132
      Branch Manager
      Official Seal
    `;

    const candidates = extractCandidateFieldsFromText(text, 96, 1, sampleOcrWords);

    // 1. Single word field: FDR Number
    assert.strictEqual(candidates.fdrNumber.value, "FDR-2026-SBI-88210");
    assert.deepStrictEqual(candidates.fdrNumber.boundingBox, {
      x0: 110,
      y0: 100,
      x1: 260,
      y1: 115,
    });

    // 2. Single word field: IFSC
    assert.strictEqual(candidates.ifsc.value, "SBIN0004132");
    assert.deepStrictEqual(candidates.ifsc.boundingBox, {
      x0: 125,
      y0: 250,
      x1: 215,
      y1: 265,
    });

    // 3. Amount field
    assert.strictEqual(candidates.amount.value, 2500000);
    assert.deepStrictEqual(candidates.amount.boundingBox, {
      x0: 190,
      y0: 160,
      x1: 275,
      y1: 175,
    });

    // 4. Dates
    assert.strictEqual(candidates.issueDate.value, "2026-01-15");
    assert.deepStrictEqual(candidates.issueDate.boundingBox, {
      x0: 150,
      y0: 190,
      x1: 220,
      y1: 205,
    });
    assert.strictEqual(candidates.maturityDate.value, "2031-01-15");
    assert.deepStrictEqual(candidates.maturityDate.boundingBox, {
      x0: 150,
      y0: 220,
      x1: 220,
      y1: 235,
    });

    // 5. Multi-word field: Bank Name ("STATE BANK OF INDIA" spanning across 4 tokens)
    assert.strictEqual(candidates.bankName.value, "State Bank of India");
    assert.deepStrictEqual(candidates.bankName.boundingBox, {
      x0: 50,  // min(50, 100, 145, 170)
      y0: 40,  // min(40, 40, 40, 40)
      x1: 215, // max(95, 140, 165, 215)
      y1: 55,  // max(55, 55, 55, 55)
    });

    // 6. Multi-word field: Institution Name ("Apex Institute of Technology" spanning 4 tokens)
    assert.strictEqual(candidates.institutionName.value, "Apex Institute of Technology");
    assert.deepStrictEqual(candidates.institutionName.boundingBox, {
      x0: 185, // min(185, 225, 285, 305)
      y0: 130, // min(130, 130, 130, 130)
      x1: 380, // max(220, 280, 300, 380)
      y1: 145, // max(145, 145, 145, 145)
    });
  });

  it("should compute enclosing bounding box for multi-word fields correctly", () => {
    const multiTokens = [
      { text: "PUNJAB", confidence: 97, bbox: { x0: 30, y0: 50, x1: 90, y1: 70 } },
      { text: "NATIONAL", confidence: 98, bbox: { x0: 95, y0: 52, x1: 170, y1: 72 } },
      { text: "BANK", confidence: 97, bbox: { x0: 175, y0: 50, x1: 220, y1: 70 } },
    ];

    const box = findFieldBoundingBox({
      field: "bankName",
      targetValue: "Punjab National Bank",
      words: multiTokens,
    });

    assert.deepStrictEqual(box, {
      x0: 30,
      y0: 50,
      x1: 220,
      y1: 72,
    });
  });

  it("should leave boundingBox undefined when field cannot be matched to OCR tokens without inventing coordinates", () => {
    const sparseTokens = [
      { text: "CANARA", confidence: 97, bbox: { x0: 20, y0: 40, x1: 80, y1: 55 } },
      { text: "BANK", confidence: 97, bbox: { x0: 85, y0: 40, x1: 130, y1: 55 } },
    ];

    const unfindable = findFieldBoundingBox({
      field: "fdrNumber",
      targetValue: "FDR-UNKNOWN-99999",
      words: sparseTokens,
    });

    assert.strictEqual(unfindable, undefined, "Must strictly not invent false coordinates");
  });

  it("should handle empty or missing words array gracefully without crashing", () => {
    const text = "STATE BANK OF INDIA\nFDR No: FDR-2026-SBI-88210";
    const candidates = extractCandidateFieldsFromText(text, 90, 1, []);

    assert.strictEqual(candidates.fdrNumber.value, "FDR-2026-SBI-88210");
    assert.strictEqual(candidates.fdrNumber.boundingBox, undefined);
    assert.strictEqual(candidates.bankName.value, "State Bank of India");
    assert.strictEqual(candidates.bankName.boundingBox, undefined);
  });

  it("should pass full OCR word tokens to downstream layout and seal/signature analyzers", async () => {
    // 1. Verify that full OCR words reach layout analysis and produce line clusters
    const layoutFindings = await analyzeTextLayoutConsistency(
      "doc-test-geometry-flow",
      sampleOcrWords,
      "image/jpeg"
    );
    assert.ok(Array.isArray(layoutFindings), "Layout analysis should execute and return an array");

    // 2. Verify that full OCR words reach seal and signature detection and locate anchors
    const emptyImageBuf = Buffer.alloc(300 * 200 * 4);
    const visualFindings = await detectSealAndSignatureRegions(
      "doc-test-anchor-flow",
      emptyImageBuf,
      "image/jpeg",
      sampleOcrWords
    );

    // Anchor rules look for "branch manager" and "official seal" in word tokens
    const branchManagerCandidate = visualFindings.find(
      (v) => v.candidateClass === "BRANCH_MANAGER_SIGNATURE"
    );
    assert.ok(
      branchManagerCandidate,
      "Should identify Branch Manager anchor from full OCR word tokens"
    );

    const bankSealCandidate = visualFindings.find(
      (v) => v.candidateClass === "BANK_SEAL"
    );
    assert.ok(
      bankSealCandidate,
      "Should identify Bank Seal anchor from full OCR word tokens"
    );
  });

  it("should attach words array with bounding boxes to DocumentOcrExtractionResultDto", async () => {
    const pdfDoc = await PDFDocument.create();
    const page = pdfDoc.addPage([600, 400]);
    page.drawText("STATE BANK OF INDIA\nFDR No: SBI-99999\nAmount: Rs. 50,000", { x: 50, y: 300, size: 12 });
    const pdfBytes = await pdfDoc.save();
    const buffer = Buffer.from(pdfBytes);
    const result = await processDocumentOcr("doc-test-words-prop", buffer, "application/pdf");
    assert.ok(Array.isArray(result.words), "DocumentOcrExtractionResultDto must include words array property");
  });
});
