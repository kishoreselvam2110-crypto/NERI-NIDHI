import { describe, it } from "node:test";
import assert from "node:assert";
import {
  extractCandidateFieldsFromText,
  OCR_ENGINE_NAME,
} from "../ocrEngine.ts";

describe("FDR Guardian AI — Phase 2.8: Statutory OCR & Financial Intelligence Suite", () => {
  const sampleOcrText = `
    STATE BANK OF INDIA
    INDUSTRIAL FINANCE BRANCH, BENGALURU
    IFSC: SBIN0004132
    FIXED DEPOSIT RECEIPT NO: FDR/2026/SBI/88210
    NAME OF INSTITUTION: Apex Institute of Technology
    DEPOSIT AMOUNT: Rs. 35,00,000.00
    RUPEES THIRTY FIVE LAKH ONLY
    DATE OF ISSUE: 15/01/2021
    DATE OF MATURITY: 15/01/2026
    FOR A PERIOD OF: 60 MONTHS
    RATE OF INTEREST: 7.10%
    SECURITY DEPOSIT IN FAVOUR OF: Member Secretary AICTE New Delhi
  `;

  const candidates = extractCandidateFieldsFromText(sampleOcrText, 95.0, 1, []);

  it("2.8.1: Field 1 (fdrNumber) — Independently extracts FDR/instrument reference number", () => {
    assert.strictEqual(candidates.fdrNumber.value, "FDR/2026/SBI/88210");
    assert.strictEqual(candidates.fdrNumber.validationStatus, "CANDIDATE");
    assert.ok(candidates.fdrNumber.confidence !== null && candidates.fdrNumber.confidence > 0.5);
  });

  it("2.8.2: Field 2 (bankName) — Independently extracts canonical issuing bank name", () => {
    assert.strictEqual(candidates.bankName.value, "State Bank of India");
    assert.strictEqual(candidates.bankName.validationStatus, "CANDIDATE");
  });

  it("2.8.3: Field 3 (branchName) — Independently extracts issuing branch name and locality", () => {
    assert.ok(candidates.branchName?.value?.includes("BENGALURU"));
    assert.strictEqual(candidates.branchName?.validationStatus, "CANDIDATE");
  });

  it("2.8.4: Field 4 (ifsc) — Independently extracts valid 11-character RBI IFSC code", () => {
    assert.strictEqual(candidates.ifsc.value, "SBIN0004132");
    assert.strictEqual(candidates.ifsc.validationStatus, "CANDIDATE");
    assert.match(candidates.ifsc.value!, /^[A-Z]{4}0[A-Z0-9]{6}$/);
  });

  it("2.8.5: Field 5 (amount) — Independently extracts numeric deposit amount in figures", () => {
    assert.strictEqual(candidates.amount.value, 3500000);
    assert.strictEqual(candidates.amount.validationStatus, "CANDIDATE");
  });

  it("2.8.6: Field 6 (amountInWords) — Independently extracts deposit amount written in words", () => {
    assert.ok(candidates.amountInWords?.value?.includes("THIRTY FIVE LAKH"));
    assert.strictEqual(candidates.amountInWords?.validationStatus, "CANDIDATE");
  });

  it("2.8.7: Field 7 (issueDate) — Independently extracts and normalizes issue date to ISO-8601", () => {
    assert.strictEqual(candidates.issueDate.value, "2021-01-15");
    assert.strictEqual(candidates.issueDate.validationStatus, "CANDIDATE");
  });

  it("2.8.8: Field 8 (maturityDate) — Independently extracts and normalizes maturity date to ISO-8601", () => {
    assert.strictEqual(candidates.maturityDate.value, "2026-01-15");
    assert.strictEqual(candidates.maturityDate.validationStatus, "CANDIDATE");
  });

  it("2.8.9: Field 9 (institutionName) — Independently extracts applicant educational institution name", () => {
    assert.ok(candidates.institutionName.value?.includes("Apex Institute of Technology"));
    assert.strictEqual(candidates.institutionName.validationStatus, "CANDIDATE");
  });

  it("2.8.10: Field 10 (tenureText) — Independently extracts deposit duration/tenure clause", () => {
    assert.ok(candidates.tenureText?.value?.includes("60 MONTHS"));
    assert.strictEqual(candidates.tenureText?.validationStatus, "CANDIDATE");
  });

  it("2.8.11: Field 11 (interestRate) — Independently extracts contracted annual interest rate", () => {
    assert.strictEqual(candidates.interestRate?.value, 7.1);
    assert.strictEqual(candidates.interestRate?.validationStatus, "CANDIDATE");
  });

  it("2.8.12: Field 12 (lienEndorsementText) — Independently extracts statutory AICTE lien endorsement", () => {
    assert.ok(candidates.lienEndorsementText?.value?.includes("Member Secretary AICTE"));
    assert.strictEqual(candidates.lienEndorsementText?.validationStatus, "CANDIDATE");
  });

  it("2.8.13: Cross-Check 1 — Amount figures vs words semantic equivalence verification", () => {
    const numericAmount = candidates.amount.value;
    const wordsText = candidates.amountInWords?.value?.toUpperCase() || "";

    assert.strictEqual(numericAmount, 3500000);
    assert.ok(
      wordsText.includes("35") || wordsText.includes("THIRTY FIVE"),
      "Words representation must match numeric magnitude"
    );
  });

  it("2.8.14: Cross-Check 2 — Chronological date validity (Maturity Date > Issue Date)", () => {
    const issueTime = new Date(candidates.issueDate.value!).getTime();
    const maturityTime = new Date(candidates.maturityDate.value!).getTime();

    assert.ok(
      maturityTime > issueTime,
      `Maturity date (${candidates.maturityDate.value}) must succeed issue date (${candidates.issueDate.value})`
    );
  });

  it("2.8.15: Cross-Check 3 — Issuing bank identity matches IFSC code prefix (SBIN -> State Bank of India)", () => {
    const bankName = candidates.bankName.value;
    const ifsc = candidates.ifsc.value;

    assert.ok(bankName?.toLowerCase().includes("state bank"));
    assert.ok(ifsc?.startsWith("SBIN"), "IFSC prefix for State Bank of India must be SBIN");
  });

  it("2.8.16: Integrity Guarantee — Sparse documents leave omitted fields as NOT_FOUND without inventing values", () => {
    const sparseText = `
      FIXED DEPOSIT RECEIPT NO: FD-99120
      STATE BANK OF INDIA
    `;

    const sparseCandidates = extractCandidateFieldsFromText(sparseText, 90.0, 1, []);

    assert.strictEqual(sparseCandidates.fdrNumber.value, "FD-99120");
    assert.strictEqual(sparseCandidates.bankName.value, "State Bank of India");
    assert.strictEqual(sparseCandidates.amount.value, null);
    assert.strictEqual(sparseCandidates.amount.validationStatus, "NOT_FOUND");
    assert.strictEqual(sparseCandidates.amountInWords?.value, null);
    assert.strictEqual(sparseCandidates.ifsc.value, null);
    assert.strictEqual(sparseCandidates.issueDate.value, null);
    assert.strictEqual(sparseCandidates.maturityDate.value, null);
    assert.strictEqual(sparseCandidates.interestRate?.value, null);
  });
});
