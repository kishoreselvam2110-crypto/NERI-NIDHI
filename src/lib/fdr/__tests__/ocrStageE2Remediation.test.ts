import { describe, it } from "node:test";
import assert from "node:assert";
import {
  parseIndianCurrencyWords,
  parseAndValidateDate,
  performDiscrepancyChecks,
  findFieldBoundingBoxMatch,
  mapCandidatesToStandardFields,
  extractCandidateFieldsFromText,
} from "../ocrIntelligence.ts";
import type { WordToken } from "../ocrIntelligence.ts";
import {
  validateOcrNormalizedBoundingBox,
  validateOcrWord,
  validateOcrDocumentResult,
} from "../types.ts";
import type {
  DocumentOcrExtractionResultDto,
  ExtractedFieldCandidate,
  OcrWord,
  OcrNormalizedBoundingBox,
} from "../types.ts";

describe("Stage E.2 Remediation: Comprehensive Verification & Adversarial Suite", () => {
  // ==========================================================================
  // Workstream E2-B: Null Confidence Integrity & Confidence Status
  // ==========================================================================
  describe("Workstream E2-B: Null Confidence Integrity & Explicit Status", () => {
    it("preserves null confidence for native PDF text with UNMEASURED status", () => {
      const candidates = extractCandidateFieldsFromText(
        "FIXED DEPOSIT RECEIPT NO: FDR/2026/001\nSTATE BANK OF INDIA\nAMOUNT: Rs. 5,00,000",
        null, // Native text: null confidence
        1,
        []
      );

      assert.strictEqual(candidates.fdrNumber.confidence, null);
      assert.strictEqual(candidates.fdrNumber.confidenceStatus, "UNMEASURED");
      assert.strictEqual(candidates.bankName.confidenceStatus, "UNMEASURED");
      assert.strictEqual(candidates.amount.confidenceStatus, "UNMEASURED");
    });

    it("records MEASURED status for raster OCR with measured confidence score", () => {
      const words: OcrWord[] = [
        {
          id: "w-1",
          pageNumber: 1,
          readingOrder: 0,
          text: "FDR/2026/002",
          confidence: 0.94,
          recognitionSource: "RASTER_OCR",
          bboxNorm: { x0Norm: 0.1, y0Norm: 0.1, x1Norm: 0.3, y1Norm: 0.15 },
        },
      ];

      const candidates = extractCandidateFieldsFromText(
        "FIXED DEPOSIT RECEIPT NO: FDR/2026/002\nSTATE BANK OF INDIA",
        94.0, // Raster OCR: 94% confidence
        1,
        words
      );

      assert.strictEqual(candidates.fdrNumber.confidence, 0.94);
      assert.strictEqual(candidates.fdrNumber.confidenceStatus, "MEASURED");
    });

    it("records FAILED status for omitted fields without inventing confidence", () => {
      const candidates = extractCandidateFieldsFromText(
        "FIXED DEPOSIT RECEIPT NO: FDR/2026/003",
        85.0,
        1,
        []
      );

      assert.strictEqual(candidates.amount.value, null);
      assert.strictEqual(candidates.amount.confidence, null);
      assert.strictEqual(candidates.amount.confidenceStatus, "FAILED");
      assert.strictEqual(candidates.amount.validationStatus, "NOT_FOUND");
    });
  });

  // ==========================================================================
  // Workstream E2-C & E2-F: Word IDs Preservation & Normalized Bounding Boxes
  // ==========================================================================
  describe("Workstream E2-C & E2-F: Word IDs & Spatial Geometry Normalization", () => {
    it("preserves unique word IDs and links them to evidenceWordIds on candidate match", () => {
      const match = findFieldBoundingBoxMatch({
        field: "bankName",
        targetValue: "Punjab National Bank",
        words: [
          { id: "page-1-word-1", text: "PUNJAB", confidence: 0.95, bbox: { x0: 100, y0: 200, x1: 250, y1: 250 }, page: 1 },
          { id: "page-1-word-2", text: "NATIONAL", confidence: 0.95, bbox: { x0: 260, y0: 200, x1: 450, y1: 250 }, page: 1 },
          { id: "page-1-word-3", text: "BANK", confidence: 0.95, bbox: { x0: 460, y0: 200, x1: 580, y1: 250 }, page: 1 },
        ],
        pageDimensions: { width: 1000, height: 1000 },
      });
      assert.ok(match);
      assert.strictEqual(match.evidenceWordIds.length, 3);
      assert.deepStrictEqual(match.evidenceWordIds, [
        "page-1-word-1",
        "page-1-word-2",
        "page-1-word-3",
      ]);

      // Verify enclosing normalized bounding box encompasses all tokens
      assert.ok(match.normalizedBoundingBox);
      assert.strictEqual(match.normalizedBoundingBox.x0Norm, 0.1);
      assert.strictEqual(match.normalizedBoundingBox.x1Norm, 0.58);
      assert.strictEqual(match.normalizedBoundingBox.y0Norm, 0.2);
      assert.strictEqual(match.normalizedBoundingBox.y1Norm, 0.25);
    });

    it("enforces normalized bounding box coordinates within [0.0, 1.0]", () => {
      const validBox: OcrNormalizedBoundingBox = { x0Norm: 0.0, y0Norm: 0.0, x1Norm: 1.0, y1Norm: 1.0 };
      assert.strictEqual(validateOcrNormalizedBoundingBox(validBox).isValid, true);

      const invertedBox: OcrNormalizedBoundingBox = { x0Norm: 0.8, y0Norm: 0.2, x1Norm: 0.5, y1Norm: 0.4 };
      assert.strictEqual(validateOcrNormalizedBoundingBox(invertedBox).isValid, false);

      const outOfRangeBox: OcrNormalizedBoundingBox = { x0Norm: -0.1, y0Norm: 0.0, x1Norm: 0.9, y1Norm: 1.1 };
      assert.strictEqual(validateOcrNormalizedBoundingBox(outOfRangeBox).isValid, false);
    });

    it("leaves geometry undefined when no tokens match without fabricating zero coordinates", () => {
      const match = findFieldBoundingBoxMatch({
        field: "fdrNumber",
        targetValue: "FDR/99999",
        words: [
          {
            id: "w-other",
            text: "UNRELATED",
            confidence: 0.9,
            bbox: { x0: 100, y0: 100, x1: 300, y1: 150 },
            page: 1,
          },
        ],
      });
      assert.strictEqual(match, undefined);
    });
  });

  // ==========================================================================
  // Workstream E2-D: Synchronized Hierarchy & Field Candidates
  // ==========================================================================
  describe("Workstream E2-D: Synchronized Hierarchy Field Candidates", () => {
    it("maps all 12 statutory FDR fields from candidates to standard hierarchy fields", () => {
      const candidates = extractCandidateFieldsFromText(
        `STATE BANK OF INDIA
        BRANCH: INDIRANAGAR BANGALORE
        IFSC: SBIN0004132
        FIXED DEPOSIT RECEIPT NO: FDR/2026/998877
        NAME OF INSTITUTION: Oxford Institute of Science
        AMOUNT: Rs. 25,00,000.00
        RUPEES TWENTY FIVE LAKH ONLY
        DATE OF ISSUE: 01/04/2023
        DATE OF MATURITY: 01/04/2028
        PERIOD: 60 MONTHS
        RATE OF INTEREST: 6.8%
        SECURITY DEPOSIT IN FAVOUR OF: AICTE NEW DELHI`,
        92.0,
        1,
        []
      );

      const standardFields = mapCandidatesToStandardFields(candidates);

      assert.strictEqual(standardFields.fdrNumber.value, "FDR/2026/998877");
      assert.strictEqual(standardFields.bankName.value, "State Bank of India");
      assert.strictEqual(standardFields.branchName.value, "INDIRANAGAR BANGALORE");
      assert.strictEqual(standardFields.ifsc.value, "SBIN0004132");
      assert.strictEqual(standardFields.amount.value, 2500000);
      assert.strictEqual(standardFields.amountInWords.value, "TWENTY FIVE LAKH ONLY");
      assert.strictEqual(standardFields.issueDate.value, "2023-04-01");
      assert.strictEqual(standardFields.maturityDate.value, "2028-04-01");
      assert.strictEqual(standardFields.institutionName.value, "Oxford Institute of Science");
      assert.strictEqual(standardFields.tenureText.value, "60 MONTHS");
      assert.strictEqual(standardFields.interestRate.value, 6.8);
      assert.strictEqual(standardFields.lienEndorsementText.value, "AICTE NEW DELHI");

      // Verify all statuses
      assert.strictEqual(candidates.fdrNumber.validationStatus, "CANDIDATE");
      assert.strictEqual(standardFields.fdrNumber.status, "FOUND");
      assert.strictEqual(standardFields.amount.status, "FOUND");
    });
  });

  // ==========================================================================
  // Workstream E2-G: Indian Currency Words Parser & Algorithmic Scalability
  // ==========================================================================
  describe("Workstream E2-G: Algorithmic Indian Currency Words Parser", () => {
    it("accurately converts single-word amounts (Lakh, Crore, Thousand)", () => {
      assert.strictEqual(parseIndianCurrencyWords("Rupees One Lakh Only"), 100000);
      assert.strictEqual(parseIndianCurrencyWords("Rupees Five Lakh Only"), 500000);
      assert.strictEqual(parseIndianCurrencyWords("Rupees Ten Lakh Only"), 1000000);
      assert.strictEqual(parseIndianCurrencyWords("Rupees One Crore Only"), 10000000);
      assert.strictEqual(parseIndianCurrencyWords("Rupees Fifty Thousand Only"), 50000);
    });

    it("accurately converts complex multi-scale amounts without hardcoding", () => {
      assert.strictEqual(
        parseIndianCurrencyWords("Rupees Thirty Five Lakh Only"),
        3500000
      );
      assert.strictEqual(
        parseIndianCurrencyWords("Rupees Twenty Five Lakh Fifty Thousand Only"),
        2550000
      );
      assert.strictEqual(
        parseIndianCurrencyWords("Rupees Two Crore Forty Seven Lakh Eighty Five Thousand Four Hundred Twelve Only"),
        24785412
      );
      assert.strictEqual(
        parseIndianCurrencyWords("Rupees Ninety Nine Lakh Ninety Nine Thousand Nine Hundred Ninety Nine"),
        9999999
      );
    });

    it("returns null on unrecognizable non-monetary text", () => {
      assert.strictEqual(parseIndianCurrencyWords("Hello World Test"), null);
      assert.strictEqual(parseIndianCurrencyWords(""), null);
    });

    it("verifies non-destructive discrepancy checks for amount figures vs words", () => {
      const candidates = extractCandidateFieldsFromText(
        `AMOUNT: Rs. 15,00,000.00\nRUPEES FIFTEEN LAKH ONLY\nDATE OF ISSUE: 10/01/2022\nDATE OF MATURITY: 10/01/2027\nSTATE BANK OF INDIA\nIFSC: SBIN0001234`,
        90.0,
        1,
        []
      );

      const discrepancies = performDiscrepancyChecks(candidates);
      assert.strictEqual(discrepancies.length, 0);
    });

    it("flags non-destructive discrepancy when figures and words disagree", () => {
      const candidates = extractCandidateFieldsFromText(
        `AMOUNT: Rs. 15,00,000.00\nRUPEES TWENTY LAKH ONLY\nDATE OF ISSUE: 10/01/2022\nDATE OF MATURITY: 10/01/2027\nSTATE BANK OF INDIA\nIFSC: SBIN0001234`,
        90.0,
        1,
        []
      );

      const discrepancies = performDiscrepancyChecks(candidates);
      assert.strictEqual(discrepancies.length > 0, true);
      const amountDisc = discrepancies.find((d) => d.field === "amount");
      assert.ok(amountDisc);
      assert.strictEqual(amountDisc.severity, "CRITICAL");
    });
  });

  // ==========================================================================
  // Workstream E2-H: Strict Date Parsing & Ambiguity Detection
  // ==========================================================================
  describe("Workstream E2-H: Strict Date Parsing & Ambiguity Detection", () => {
    it("accepts valid leap year date 29/02/2024", () => {
      const leap = parseAndValidateDate("29/02/2024");
      assert.strictEqual(leap.status, "VALID");
      assert.strictEqual(leap.isoDate, "2024-02-29");
    });

    it("rejects non-leap year date 29/02/2023 as INVALID_FORMAT", () => {
      const nonLeap = parseAndValidateDate("29/02/2023");
      assert.strictEqual(nonLeap.status, "INVALID_FORMAT");
      assert.strictEqual(nonLeap.isoDate, null);
    });

    it("rejects non-existent calendar date 31/04/2023 (April has 30 days)", () => {
      const invalid = parseAndValidateDate("31/04/2023");
      assert.strictEqual(invalid.status, "INVALID_FORMAT");
    });

    it("marks ambiguous date 05/06/2023 as AMBIGUOUS with candidate interpretations", () => {
      const ambiguous = parseAndValidateDate("05/06/2023");
      assert.strictEqual(ambiguous.status, "AMBIGUOUS");
      assert.strictEqual(ambiguous.isoDate, "2023-06-05"); // Default DD/MM
      assert.ok(ambiguous.competingInterpretations);
      assert.strictEqual(ambiguous.competingInterpretations.length, 2);
      assert.strictEqual(ambiguous.competingInterpretations[0], "2023-06-05"); // DD/MM/YYYY
      assert.strictEqual(ambiguous.competingInterpretations[1], "2023-05-06"); // MM/DD/YYYY
    });

    it("marks unambiguous date 25/06/2023 as VALID (day > 12 can only be DD/MM)", () => {
      const unambiguous = parseAndValidateDate("25/06/2023");
      assert.strictEqual(unambiguous.status, "VALID");
      assert.strictEqual(unambiguous.isoDate, "2023-06-25");
      assert.strictEqual(unambiguous.competingInterpretations, undefined);
    });
  });

  // ==========================================================================
  // Workstream E2-I: Multiple Competing Candidates Preservation
  // ==========================================================================
  describe("Workstream E2-I: Competing Candidates Preservation", () => {
    it("preserves multiple competing dates instead of silently dropping alternatives", () => {
      const multiDateText = `
        FIXED DEPOSIT RECEIPT NO: FD-1234
        STATE BANK OF INDIA
        DATE OF ISSUE: 15/01/2021
        RE-ISSUE DATE: 20/01/2021
        DATE OF MATURITY: 15/01/2026
      `;

      const candidates = extractCandidateFieldsFromText(multiDateText, 90.0, 1, []);
      assert.strictEqual(candidates.issueDate.value, "2021-01-15");
      assert.ok(candidates.issueDate.competingCandidates);
      assert.strictEqual(candidates.issueDate.competingCandidates.length, 1);
      assert.strictEqual(candidates.issueDate.competingCandidates[0].value, "2021-01-20");
    });

    it("preserves multiple competing amounts instead of silently dropping alternatives", () => {
      const multiAmountText = `
        FIXED DEPOSIT RECEIPT NO: FD-5566
        CANARA BANK
        PRINCIPAL AMOUNT: Rs. 10,00,000.00
        MATURITY VALUE: Rs. 14,50,000.00
      `;

      const candidates = extractCandidateFieldsFromText(multiAmountText, 90.0, 1, []);
      assert.strictEqual(candidates.amount.value, 1000000);
      assert.ok(candidates.amount.competingCandidates);
      assert.strictEqual(candidates.amount.competingCandidates.length, 1);
      assert.strictEqual(candidates.amount.competingCandidates[0].value, 1450000);
    });
  });

  // ==========================================================================
  // Workstream E2-K: Regulatory Risk Boundaries & Non-Authenticity Disclaimers
  // ==========================================================================
  describe("Workstream E2-K: Risk Boundaries & Non-Authenticity Guarantees", () => {
    it("ensures OCR confidence is never misrepresented as bank authenticity proof", () => {
      const candidates = extractCandidateFieldsFromText(
        "FIXED DEPOSIT RECEIPT NO: FDR/2026/TEST\nPUNJAB NATIONAL BANK",
        99.9, // High OCR confidence
        1,
        []
      );

      // OCR confidence is measured recognition quality, not legal authenticity
      assert.strictEqual(candidates.fdrNumber.confidence, 0.999);
      assert.strictEqual(candidates.fdrNumber.confidenceStatus, "MEASURED");
      // Candidates validationStatus remains CANDIDATE until bank verification
      assert.strictEqual(candidates.fdrNumber.validationStatus, "CANDIDATE");
      assert.strictEqual(candidates.bankName.validationStatus, "CANDIDATE");
    });
  });
});
