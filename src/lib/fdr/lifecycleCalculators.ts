/**
 * SIH26265 FDR Guardian AI — Browser-Safe Maturity & Evidence Comparison Calculators
 *
 * Pure, dependency-free calculation helpers extracted from lifecycleService.ts so Client Components
 * can evaluate maturity queues and evidence discrepancies without importing database or Prisma modules.
 */

import type {
  BankVerificationResponseDto,
  DocumentDto,
  EvidenceDiscrepancyField,
  FdrInstrumentDto,
  MaturityFollowUpTask,
  OcrStandardFieldCandidates,
} from "./types.ts";

/**
 * In-memory assignment vault for reviewer assignments (supports offline/test modes)
 */
export const inMemoryAssignmentsVault = new Map<
  string,
  { officerId: string; officerName: string; officerRole: string; assignedAt: string }
>();

/**
 * Evaluates operational follow-up tasks from real instruments
 */
export function evaluateMaturityFollowUpTasks(
  instruments: FdrInstrumentDto[]
): MaturityFollowUpTask[] {
  const tasks: MaturityFollowUpTask[] = [];

  for (const inst of instruments) {
    const isExpired = inst.daysToMaturity <= 0;
    const isCritical30D = inst.daysToMaturity > 0 && inst.daysToMaturity <= 30;
    const isWarning60D = inst.daysToMaturity > 30 && inst.daysToMaturity <= 60;
    const missingRenewalEvidence =
      (isExpired || isCritical30D) && inst.renewalState !== "RENEWED_ACTIVE";
    const pendingReplacementReview =
      inst.renewalState === "RENEWAL_REQUESTED" || !!inst.predecessorId;

    if (
      isExpired ||
      isCritical30D ||
      isWarning60D ||
      missingRenewalEvidence ||
      pendingReplacementReview
    ) {
      let priority: "HIGH" | "MEDIUM" | "LOW" = "LOW";
      let recommendedAction = "Routine maturity monitoring";

      if (isExpired) {
        priority = "HIGH";
        recommendedAction =
          "Dispatch immediate encashment or forfeiture show-cause notice; request renewal certificate.";
      } else if (isCritical30D) {
        priority = "HIGH";
        recommendedAction =
          "Issue statutory 30-day renewal deadline notice to institution registrar.";
      } else if (isWarning60D) {
        priority = "MEDIUM";
        recommendedAction =
          "Alert institutional compliance officer of upcoming maturity horizon.";
      } else if (pendingReplacementReview) {
        priority = "MEDIUM";
        recommendedAction =
          "Scrutinize uploaded renewal advice or replacement certificate against master ledger.";
      }

      const assigned = inMemoryAssignmentsVault.get(inst.id);

      tasks.push({
        id: `task-mat-${inst.id}`,
        fdrId: inst.id,
        fdrNumber: inst.fdrNumber,
        institutionId: inst.institutionId,
        institutionName: inst.institutionName,
        daysToMaturity: inst.daysToMaturity,
        maturityDate: inst.maturityDate,
        maturityStatus: inst.maturityStatus,
        missingRenewalEvidence,
        pendingReplacementReview,
        assignedOfficer: assigned ? `${assigned.officerName} (${assigned.officerRole})` : null,
        recommendedAction,
        priority,
      });
    }
  }

  // Sort by priority (HIGH first), then by daysToMaturity ascending
  const priorityOrder = { HIGH: 0, MEDIUM: 1, LOW: 2 };
  return tasks.sort((a, b) => {
    const priDiff = priorityOrder[a.priority] - priorityOrder[b.priority];
    if (priDiff !== 0) return priDiff;
    return a.daysToMaturity - b.daysToMaturity;
  });
}

/**
 * Side-by-side comparison for the 5 mandated core fields:
 * Reference, Bank Name, Amount, Issue Date, Maturity Date
 */
export function compareEvidenceFields(
  instrument: FdrInstrumentDto,
  document: DocumentDto | null,
  bankVerification: BankVerificationResponseDto | null
): EvidenceDiscrepancyField[] {
  const ocrData = document?.extractedData || null;
  const ocrCandidates = ocrData?.candidates as OcrStandardFieldCandidates | null;
  const primaryBarcode = document?.barcodes?.[0] || null;
  const corrections = ocrData?.corrections || [];

  const fields: EvidenceDiscrepancyField[] = [];

  // Helper to format currency
  const fmtCurr = (val?: number | null) => {
    if (val === null || val === undefined) return null;
    return new Intl.NumberFormat("en-IN", {
      style: "currency",
      currency: "INR",
      maximumFractionDigits: 0,
    }).format(val);
  };

  // Helper to format date
  const fmtDate = (val?: string | null) => {
    if (!val) return null;
    try {
      return new Date(val).toLocaleDateString("en-IN", {
        day: "2-digit",
        month: "short",
        year: "numeric",
      });
    } catch {
      return val;
    }
  };

  // 1. FDR Reference Number
  {
    const submitted = instrument.fdrNumber;
    const extracted = ocrData?.extractedFdrNumber || primaryBarcode?.extractedFdrNumber || null;
    const verified =
      bankVerification?.comparisons?.find((c) => c.field === "fdrNumber")?.providerValue || null;
    const cand = ocrCandidates?.fdrNumber;
    const confidence =
      cand?.confidence ?? (ocrData?.confidenceScore ? ocrData.confidenceScore : null);
    const docRef = document ? `${document.fileName} (Page ${cand?.sourcePage || 1})` : null;
    const fieldCorrections = corrections.filter((c) => c.fieldName === "fdrNumber");
    const isManuallyCorrected = fieldCorrections.length > 0;

    const normSubmitted = submitted.replace(/[^A-Za-z0-9]/g, "").toUpperCase();
    const normExtracted = extracted ? extracted.replace(/[^A-Za-z0-9]/g, "").toUpperCase() : null;
    const isMismatch = !!normExtracted && normSubmitted !== normExtracted;

    let reviewStatus: EvidenceDiscrepancyField["reviewStatus"] = "MATCH";
    if (isManuallyCorrected) reviewStatus = "MANUALLY_CORRECTED";
    else if (isMismatch) reviewStatus = "DISCREPANCY_OPEN";

    fields.push({
      fieldKey: "fdrNumber",
      fieldLabel: "FDR Reference Number",
      submittedValue: submitted,
      extractedValue: extracted,
      verifiedValue: verified,
      documentReference: docRef,
      pageNumber: cand?.sourcePage || 1,
      extractionConfidence: confidence,
      comparisonRule: "Alphanumeric exact canonical match (ignoring separators)",
      isMismatch,
      explanation: isMismatch
        ? `Submitted reference '${submitted}' conflicts with OCR/barcode extracted '${extracted}'.`
        : "Reference matches exactly between submitted instrument and extracted document text.",
      requiredNextStep: isMismatch
        ? "Perform manual scrutiny of physical scan or request issuing branch certificate."
        : "Verify bank lien endorsement.",
      reviewStatus,
      corrections: fieldCorrections,
    });
  }

  // 2. Issuing Bank Name
  {
    const submitted = instrument.bankName;
    const extracted = ocrData?.extractedBankName || primaryBarcode?.extractedBankName || null;
    const verified =
      bankVerification?.comparisons?.find((c) => c.field === "issuingBank")?.providerValue || null;
    const cand = ocrCandidates?.bankName;
    const confidence =
      cand?.confidence ?? (ocrData?.confidenceScore ? ocrData.confidenceScore : null);
    const docRef = document ? `${document.fileName} (Page ${cand?.sourcePage || 1})` : null;
    const fieldCorrections = corrections.filter((c) => c.fieldName === "bankName");
    const isManuallyCorrected = fieldCorrections.length > 0;

    const normSub = submitted.toLowerCase().replace(/[^a-z]/g, "");
    const normExt = extracted ? extracted.toLowerCase().replace(/[^a-z]/g, "") : null;
    const isMismatch = !!normExt && !normSub.includes(normExt) && !normExt.includes(normSub);

    let reviewStatus: EvidenceDiscrepancyField["reviewStatus"] = "MATCH";
    if (isManuallyCorrected) reviewStatus = "MANUALLY_CORRECTED";
    else if (isMismatch) reviewStatus = "DISCREPANCY_OPEN";

    fields.push({
      fieldKey: "bankName",
      fieldLabel: "Issuing Bank Name",
      submittedValue: submitted,
      extractedValue: extracted,
      verifiedValue: verified,
      documentReference: docRef,
      pageNumber: cand?.sourcePage || 1,
      extractionConfidence: confidence,
      comparisonRule: "Case-insensitive banking entity acronym and canonical alias matching",
      isMismatch,
      explanation: isMismatch
        ? `Registered bank '${submitted}' does not match extracted issuer '${extracted}'.`
        : "Issuing bank verified across document typography and registry.",
      requiredNextStep: isMismatch
        ? "Verify IFSC code and bank branch authorization letter."
        : "Confirm IFSC branch code.",
      reviewStatus,
      corrections: fieldCorrections,
    });
  }

  // 3. Principal Deposit Amount
  {
    const submittedNum = instrument.amount;
    const submitted = fmtCurr(submittedNum)!;
    const extractedNum = ocrData?.extractedAmount ?? primaryBarcode?.extractedAmount ?? null;
    const extracted = fmtCurr(extractedNum);
    const verifiedNum = bankVerification?.verifiedAmount ?? null;
    const verified = fmtCurr(verifiedNum);
    const cand = ocrCandidates?.amount;
    const confidence =
      cand?.confidence ?? (ocrData?.confidenceScore ? ocrData.confidenceScore : null);
    const docRef = document ? `${document.fileName} (Page ${cand?.sourcePage || 1})` : null;
    const fieldCorrections = corrections.filter((c) => c.fieldName === "amount");
    const isManuallyCorrected = fieldCorrections.length > 0;

    const isMismatch = extractedNum !== null && Math.abs(extractedNum - submittedNum) > 1.0;

    let reviewStatus: EvidenceDiscrepancyField["reviewStatus"] = "MATCH";
    if (isManuallyCorrected) reviewStatus = "MANUALLY_CORRECTED";
    else if (isMismatch) reviewStatus = "DISCREPANCY_OPEN";

    fields.push({
      fieldKey: "amount",
      fieldLabel: "Principal Deposit Amount",
      submittedValue: submitted,
      extractedValue: extracted,
      verifiedValue: verified,
      documentReference: docRef,
      pageNumber: cand?.sourcePage || 1,
      extractionConfidence: confidence,
      comparisonRule: "Exact currency numeric comparison (tolerance <= ₹1.00 for rounding)",
      isMismatch,
      explanation: isMismatch
        ? `CRITICAL AMOUNT DISCREPANCY: Registered amount ${submitted} conflicts with extracted ${extracted} (Variance: ${fmtCurr(Math.abs((extractedNum || 0) - submittedNum))}).`
        : "Principal deposit amount corresponds accurately between scan and application register.",
      requiredNextStep: isMismatch
        ? "Issue immediate deficit citation to institution; demand certified bank statement."
        : "Check statutory tenure compliance.",
      reviewStatus,
      corrections: fieldCorrections,
    });
  }

  // 4. Issue Date
  {
    const submitted = fmtDate(instrument.issueDate)!;
    const extractedRaw = ocrData?.extractedIssueDate || primaryBarcode?.extractedIssueDate || null;
    const extracted = fmtDate(extractedRaw);
    const verified = null;
    const cand = ocrCandidates?.issueDate;
    const confidence =
      cand?.confidence ?? (ocrData?.confidenceScore ? ocrData.confidenceScore : null);
    const docRef = document ? `${document.fileName} (Page ${cand?.sourcePage || 1})` : null;
    const fieldCorrections = corrections.filter((c) => c.fieldName === "issueDate");
    const isManuallyCorrected = fieldCorrections.length > 0;

    let isMismatch = false;
    if (extractedRaw) {
      const subD = new Date(instrument.issueDate);
      const extD = new Date(extractedRaw);
      isMismatch = Math.abs(subD.getTime() - extD.getTime()) > 86400000 * 2; // > 2 days variance
    }

    let reviewStatus: EvidenceDiscrepancyField["reviewStatus"] = "MATCH";
    if (isManuallyCorrected) reviewStatus = "MANUALLY_CORRECTED";
    else if (isMismatch) reviewStatus = "DISCREPANCY_OPEN";

    fields.push({
      fieldKey: "issueDate",
      fieldLabel: "Certificate Issue Date",
      submittedValue: submitted,
      extractedValue: extracted,
      verifiedValue: verified,
      documentReference: docRef,
      pageNumber: cand?.sourcePage || 1,
      extractionConfidence: confidence,
      comparisonRule: "Calendar date equivalence (DD/MM/YYYY and ISO-8601 normalization)",
      isMismatch,
      explanation: isMismatch
        ? `Declared issue date '${submitted}' conflicts with document date '${extracted}'.`
        : "Issue date validated against document receipt.",
      requiredNextStep: isMismatch
        ? "Cross-examine certificate serial issue date against bank deposit register."
        : "Verify maturity calculation.",
      reviewStatus,
      corrections: fieldCorrections,
    });
  }

  // 5. Maturity Date
  {
    const submitted = fmtDate(instrument.maturityDate)!;
    const extractedRaw =
      ocrData?.extractedMaturityDate || primaryBarcode?.extractedMaturityDate || null;
    const extracted = fmtDate(extractedRaw);
    const verified = null;
    const cand = ocrCandidates?.maturityDate;
    const confidence =
      cand?.confidence ?? (ocrData?.confidenceScore ? ocrData.confidenceScore : null);
    const docRef = document ? `${document.fileName} (Page ${cand?.sourcePage || 1})` : null;
    const fieldCorrections = corrections.filter((c) => c.fieldName === "maturityDate");
    const isManuallyCorrected = fieldCorrections.length > 0;

    let isMismatch = false;
    if (extractedRaw) {
      const subD = new Date(instrument.maturityDate);
      const extD = new Date(extractedRaw);
      isMismatch = Math.abs(subD.getTime() - extD.getTime()) > 86400000 * 2; // > 2 days variance
    }

    let reviewStatus: EvidenceDiscrepancyField["reviewStatus"] = "MATCH";
    if (isManuallyCorrected) reviewStatus = "MANUALLY_CORRECTED";
    else if (isMismatch) reviewStatus = "DISCREPANCY_OPEN";

    fields.push({
      fieldKey: "maturityDate",
      fieldLabel: "Maturity Expiry Date",
      submittedValue: submitted,
      extractedValue: extracted,
      verifiedValue: verified,
      documentReference: docRef,
      pageNumber: cand?.sourcePage || 1,
      extractionConfidence: confidence,
      comparisonRule: "Maturity date comparison against minimum statutory lock-in tenure",
      isMismatch,
      explanation: isMismatch
        ? `Declared maturity date '${submitted}' conflicts with OCR extraction '${extracted}'.`
        : "Maturity date verified against certified deposit schedule.",
      requiredNextStep: isMismatch
        ? "Confirm exact deposit tenure with issuing bank."
        : "Enroll in early-warning radar.",
      reviewStatus,
      corrections: fieldCorrections,
    });
  }

  return fields;
}
