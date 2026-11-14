/**
 * FDR GUARDIAN AI — STAGE F.2: DUAL-STREAM PDF/TEXT CONSISTENCY ANALYZER
 *
 * Implements rigorous dual-stream cross-validation between:
 * - Stream A: Born-digital PDF native text layer (vector glyph streams, unmeasured confidence)
 * - Stream B: Rendered page raster OCR (pixel rendering, measured Tesseract optical confidence)
 *
 * Detects visual patch attacks, opaque overlays, invisible text streams, and digital/raster
 * discrepancies across all 12 statutory FDR fields and numerical token streams.
 *
 * SIH 2026 | Problem Statement SIH26265
 */

import { executeTesseractOcr } from "./ocrEngine.ts";
import { parseNumericAmount, normalizeDateString } from "./barcodeAnalyzer.ts";
import {
  extractCandidateFieldsFromText,
  type WordToken,
} from "./ocrIntelligence.ts";
import type {
  ExtractedFieldCandidate,
  OcrStandardFieldCandidates,
  FdrInstrumentDto,
  RiskFindingCategory,
  AlertSeverity,
} from "./types.ts";

export type DualStreamAnomalyType =
  | "NATIVE_RASTER_CONFLICT"
  | "VISIBLE_TEXT_NOT_IN_NATIVE_LAYER"
  | "NATIVE_TEXT_VISIBILITY_UNCERTAIN"
  | "RASTER_TEXT_NOT_RECOGNIZED"
  | "PARTIAL_PAGE_COMPARISON"
  | "CONSISTENCY_CHECK_INCOMPLETE"
  | "INSUFFICIENT_EVIDENCE"
  | "NO_CONFLICT_OBSERVED";

export interface DualStreamFieldComparison {
  fieldName: string;
  nativeValue: string | number | null;
  nativeRaw: string | null;
  nativeEvidenceWordIds: string[];
  rasterValue: string | number | null;
  rasterRaw: string | null;
  rasterEvidenceWordIds: string[];
  rasterConfidence: number | null;
  status: DualStreamAnomalyType;
  severity: AlertSeverity;
  discrepancyDetails?: string;
}

export interface DualStreamFinding {
  id: string;
  documentId: string;
  pageNumber: number;
  fieldName?: string;
  anomalyType: DualStreamAnomalyType;
  severity: AlertSeverity;
  title: string;
  description: string;
  nativeEvidence?: Record<string, unknown>;
  rasterEvidence?: Record<string, unknown>;
  recommendedAction: string;
}

export interface DualStreamPageResult {
  pageNumber: number;
  isEligibleBornDigital: boolean;
  status: DualStreamAnomalyType;
  nativeWordCount: number;
  rasterWordCount: number;
  rasterMeanConfidence: number | null;
  fieldComparisons: DualStreamFieldComparison[];
  findings: DualStreamFinding[];
  unbackedNumericTokens: Array<{
    token: string;
    stream: "STREAM_B_RASTER_ONLY" | "STREAM_A_NATIVE_ONLY";
    explanation: string;
  }>;
  durationMs: number;
  error?: string;
}

export interface DualStreamDocumentResult {
  documentId: string;
  totalPages: number;
  analyzedPages: number;
  overallStatus: DualStreamAnomalyType;
  hasConflict: boolean;
  pageResults: DualStreamPageResult[];
  findings: DualStreamFinding[];
  analyzerVersion: string;
  analyzedAt: string;
  regulatoryDisclaimer: string;
}

export const DUAL_STREAM_REGULATORY_DISCLAIMER =
  "Dual-stream consistency analysis compares native PDF vector text against optically recognized rasterized pixels. A clean comparison indicates internal layer consistency, NOT proof of genuine bank issuance. Scanned degradation or non-standard fonts may cause optical recognition variances.";

export const DUAL_STREAM_ANALYZER_VERSION = "2.0.0-stage-f2";

/**
 * Normalizes strings for robust equality comparison (lowercased, collapsed whitespace)
 */
function normalizeText(val: unknown): string {
  if (val === null || val === undefined) return "";
  return String(val)
    .trim()
    .toLowerCase()
    .replace(/[\s\-_/\\,.:;]+/g, "");
}

/**
 * Computes Levenshtein distance between two normalized character sequences
 */
function levenshteinDistance(a: string, b: string): number {
  const m = a.length;
  const n = b.length;
  if (m === 0) return n;
  if (n === 0) return m;

  const d: number[][] = [];
  for (let i = 0; i <= m; i++) {
    d[i] = [i];
  }
  for (let j = 0; j <= n; j++) {
    d[0][j] = j;
  }

  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      d[i][j] = Math.min(
        d[i - 1][j] + 1,
        d[i][j - 1] + 1,
        d[i - 1][j - 1] + cost
      );
    }
  }
  return d[m][n];
}

/**
 * Similarity ratio between 0.0 and 1.0
 */
function textSimilarity(a: string, b: string): number {
  const normA = normalizeText(a);
  const normB = normalizeText(b);
  if (normA === normB) return 1.0;
  if (!normA || !normB) return 0.0;
  const maxLen = Math.max(normA.length, normB.length);
  const dist = levenshteinDistance(normA, normB);
  return Math.max(0, (maxLen - dist) / maxLen);
}

/**
 * Compares two candidate values for a specific statutory FDR field
 */
function compareFieldCandidates(
  fieldName: string,
  nativeCandidate: ExtractedFieldCandidate | undefined,
  rasterCandidate: ExtractedFieldCandidate | undefined,
  pageNumber: number
): DualStreamFieldComparison {
  const nativeVal = nativeCandidate?.value ?? null;
  const nativeRaw = nativeCandidate?.rawValue ?? null;
  const nativeWords = nativeCandidate?.evidenceWordIds ?? [];

  const rasterVal = rasterCandidate?.value ?? null;
  const rasterRaw = rasterCandidate?.rawValue ?? null;
  const rasterWords = rasterCandidate?.evidenceWordIds ?? [];
  const rasterConf = rasterCandidate?.confidence ?? null;

  // Case 1: Neither stream extracted a value
  if (nativeVal === null && rasterVal === null) {
    return {
      fieldName,
      nativeValue: null,
      nativeRaw: null,
      nativeEvidenceWordIds: [],
      rasterValue: null,
      rasterRaw: null,
      rasterEvidenceWordIds: [],
      rasterConfidence: rasterConf,
      status: "NO_CONFLICT_OBSERVED",
      severity: "INFO",
    };
  }

  // Case 2: Raster OCR extracted a value, but Native PDF stream is missing it completely
  // HIGH RISK: Suggests an image/visual patch was placed over the document
  if (nativeVal === null && rasterVal !== null) {
    const isCriticalField = ["amount", "fdrNumber", "maturityDate"].includes(fieldName);
    return {
      fieldName,
      nativeValue: null,
      nativeRaw: null,
      nativeEvidenceWordIds: [],
      rasterValue: rasterVal,
      rasterRaw,
      rasterEvidenceWordIds: rasterWords,
      rasterConfidence: rasterConf,
      status: "VISIBLE_TEXT_NOT_IN_NATIVE_LAYER",
      severity: isCriticalField ? "CRITICAL" : "WARNING",
      discrepancyDetails: `Field '${fieldName}' visually appears in rendered document ('${rasterRaw}') but is completely absent from the native PDF vector text layer.`,
    };
  }

  // Case 3: Native text has value, but Raster OCR did not recognize it
  if (nativeVal !== null && rasterVal === null) {
    return {
      fieldName,
      nativeValue: nativeVal,
      nativeRaw,
      nativeEvidenceWordIds: nativeWords,
      rasterValue: null,
      rasterRaw: null,
      rasterEvidenceWordIds: [],
      rasterConfidence: rasterConf,
      status: "RASTER_TEXT_NOT_RECOGNIZED",
      severity: "INFO",
      discrepancyDetails: `Field '${fieldName}' exists in native text ('${nativeRaw}') but optical recognition did not extract a corresponding candidate.`,
    };
  }

  // Case 4: Both streams extracted a value — check for consistency
  let isMatch = false;

  if (fieldName === "amount") {
    const numNative = typeof nativeVal === "number" ? nativeVal : parseNumericAmount(String(nativeVal));
    const numRaster = typeof rasterVal === "number" ? rasterVal : parseNumericAmount(String(rasterVal));
    if (numNative !== null && numRaster !== null) {
      isMatch = Math.abs(numNative - numRaster) < 0.01;
    }
  } else if (fieldName === "issueDate" || fieldName === "maturityDate") {
    const dNative = normalizeDateString(String(nativeVal));
    const dRaster = normalizeDateString(String(rasterVal));
    isMatch = dNative === dRaster || String(nativeVal).slice(0, 10) === String(rasterVal).slice(0, 10);
  } else if (fieldName === "fdrNumber" || fieldName === "ifsc") {
    isMatch = normalizeText(nativeVal) === normalizeText(rasterVal);
  } else {
    // Other fields (bankName, branchName, institutionName, etc.)
    const sim = textSimilarity(String(nativeVal), String(rasterVal));
    isMatch = sim >= 0.85;
  }

  if (isMatch) {
    return {
      fieldName,
      nativeValue: nativeVal,
      nativeRaw,
      nativeEvidenceWordIds: nativeWords,
      rasterValue: rasterVal,
      rasterRaw,
      rasterEvidenceWordIds: rasterWords,
      rasterConfidence: rasterConf,
      status: "NO_CONFLICT_OBSERVED",
      severity: "INFO",
    };
  }

  // Both exist but do not match -> NATIVE_RASTER_CONFLICT
  const isHighSeverity = ["amount", "fdrNumber", "maturityDate", "bankName"].includes(fieldName);
  return {
    fieldName,
    nativeValue: nativeVal,
    nativeRaw,
    nativeEvidenceWordIds: nativeWords,
    rasterValue: rasterVal,
    rasterRaw,
    rasterEvidenceWordIds: rasterWords,
    rasterConfidence: rasterConf,
    status: "NATIVE_RASTER_CONFLICT",
    severity: isHighSeverity ? "CRITICAL" : "WARNING",
    discrepancyDetails: `Conflict detected for '${fieldName}': Native text layer indicates '${nativeRaw}', but optical raster recognition detected '${rasterRaw}'.`,
  };
}

/**
 * Extracts and compares isolated multi-digit numerical tokens (amounts, account numbers, dates)
 * between the native vector stream and the rendered optical stream.
 */
function findUnbackedNumericTokens(
  nativeWords: WordToken[],
  rasterWords: WordToken[]
): Array<{
  token: string;
  stream: "STREAM_B_RASTER_ONLY" | "STREAM_A_NATIVE_ONLY";
  explanation: string;
}> {
  const numericRegex = /\b\d{4,}\b/g;

  const nativeTokens = new Set<string>();
  for (const w of nativeWords) {
    const matches = w.text.match(numericRegex);
    if (matches) {
      for (const m of matches) nativeTokens.add(m);
    }
  }

  const rasterTokens = new Set<string>();
  for (const w of rasterWords) {
    const matches = w.text.match(numericRegex);
    if (matches) {
      for (const m of matches) rasterTokens.add(m);
    }
  }

  const discrepancies: Array<{
    token: string;
    stream: "STREAM_B_RASTER_ONLY" | "STREAM_A_NATIVE_ONLY";
    explanation: string;
  }> = [];

  // Tokens seen visually in raster but absent in native vector stream
  for (const rTok of rasterTokens) {
    if (!nativeTokens.has(rTok)) {
      discrepancies.push({
        token: rTok,
        stream: "STREAM_B_RASTER_ONLY",
        explanation: `Numerical token '${rTok}' appears in rendered optical image but is absent from the underlying PDF text stream. Potential visual overlay.`,
      });
    }
  }

  return discrepancies;
}

/**
 * Executes dual-stream cross-validation on an eligible born-digital PDF page
 */
export async function analyzeDualStreamPageConsistency(params: {
  documentId: string;
  pageNumber: number;
  width: number;
  height: number;
  nativeWords: WordToken[];
  nativeText: string;
  imageBuffer: Buffer;
  fdrContext?: Partial<FdrInstrumentDto>;
  signal?: AbortSignal;
}): Promise<DualStreamPageResult> {
  const startTime = Date.now();
  const { documentId, pageNumber, width, height, nativeWords, nativeText, imageBuffer, signal } = params;

  if (signal?.aborted) {
    return {
      pageNumber,
      isEligibleBornDigital: true,
      status: "CONSISTENCY_CHECK_INCOMPLETE",
      nativeWordCount: nativeWords.length,
      rasterWordCount: 0,
      rasterMeanConfidence: null,
      fieldComparisons: [],
      findings: [
        {
          id: `dsf_${documentId}_p${pageNumber}_abort`,
          documentId,
          pageNumber,
          anomalyType: "CONSISTENCY_CHECK_INCOMPLETE",
          severity: "WARNING",
          title: "Dual-Stream Check Aborted",
          description: "Operation was cancelled before optical recognition could complete.",
          recommendedAction: "Rerun document verification without cancellation.",
        },
      ],
      unbackedNumericTokens: [],
      durationMs: Date.now() - startTime,
      error: "ABORTED",
    };
  }

  try {
    // 1. Extract Stream A (Native PDF Text) candidate fields
    const nativeCandidates = extractCandidateFieldsFromText(
      nativeText,
      null, // Native confidence is null/UNMEASURED
      pageNumber,
      nativeWords,
      { width, height }
    );

    // 2. Execute Stream B (Raster Tesseract OCR on rendered page image)
    const rasterOcrOutput = await executeTesseractOcr(imageBuffer);

    const rasterWords: WordToken[] = rasterOcrOutput.words.map((w) => ({
      id: w.id,
      text: w.text,
      confidence: w.confidence,
      bbox: w.bbox,
      page: pageNumber,
      source: "RASTER_OCR" as const,
    }));

    // 3. Extract Stream B candidate fields
    const rasterCandidates = extractCandidateFieldsFromText(
      rasterOcrOutput.text,
      rasterOcrOutput.meanConfidence,
      pageNumber,
      rasterWords,
      { width, height }
    );

    // 4. Compare all statutory FDR fields
    const targetFields = [
      "fdrNumber",
      "amount",
      "bankName",
      "branchName",
      "ifsc",
      "issueDate",
      "maturityDate",
      "institutionName",
      "amountInWords",
      "tenureText",
      "interestRate",
      "lienEndorsementText",
    ];

    const fieldComparisons: DualStreamFieldComparison[] = [];
    const findings: DualStreamFinding[] = [];

    for (const field of targetFields) {
      const comp = compareFieldCandidates(
        field,
        nativeCandidates[field as keyof OcrStandardFieldCandidates],
        rasterCandidates[field as keyof OcrStandardFieldCandidates],
        pageNumber
      );
      fieldComparisons.push(comp);

      if (comp.status === "NATIVE_RASTER_CONFLICT" || comp.status === "VISIBLE_TEXT_NOT_IN_NATIVE_LAYER") {
        findings.push({
          id: `dsf_${documentId}_p${pageNumber}_${field}`,
          documentId,
          pageNumber,
          fieldName: field,
          anomalyType: comp.status,
          severity: comp.severity,
          title: `Dual-Stream Discrepancy: ${field}`,
          description: comp.discrepancyDetails || `Mismatch between native PDF text and rendered optical recognition on ${field}.`,
          nativeEvidence: {
            field,
            value: comp.nativeValue,
            rawValue: comp.nativeRaw,
            evidenceWordIds: comp.nativeEvidenceWordIds,
          },
          rasterEvidence: {
            field,
            value: comp.rasterValue,
            rawValue: comp.rasterRaw,
            confidence: comp.rasterConfidence,
            evidenceWordIds: comp.rasterEvidenceWordIds,
          },
          recommendedAction:
            comp.status === "VISIBLE_TEXT_NOT_IN_NATIVE_LAYER"
              ? "Inspect document visually for opaque patches, image splices, or digital white-out over original text."
              : "Compare original physical deposit certificate against issuing bank records.",
        });
      }
    }

    // 5. Compare isolated numerical tokens (Amounts, dates, numbers)
    const unbackedTokens = findUnbackedNumericTokens(nativeWords, rasterWords);
    for (const tokenDisc of unbackedTokens) {
      if (tokenDisc.stream === "STREAM_B_RASTER_ONLY") {
        findings.push({
          id: `dsf_${documentId}_p${pageNumber}_num_${tokenDisc.token}`,
          documentId,
          pageNumber,
          anomalyType: "VISIBLE_TEXT_NOT_IN_NATIVE_LAYER",
          severity: "CRITICAL",
          title: `Unbacked Visible Number: ${tokenDisc.token}`,
          description: tokenDisc.explanation,
          rasterEvidence: { token: tokenDisc.token },
          recommendedAction: "Examine the document region containing this number for graphic splice or layered object.",
        });
      }
    }

    // 6. Aggregate page status
    const hasCriticalConflict = findings.some((f) => f.severity === "CRITICAL");
    const hasWarningConflict = findings.some((f) => f.severity === "WARNING");
    const hasConflict = findings.length > 0;

    const pageStatus: DualStreamAnomalyType = hasCriticalConflict || hasWarningConflict
      ? findings[0].anomalyType
      : hasConflict
      ? "NATIVE_RASTER_CONFLICT"
      : "NO_CONFLICT_OBSERVED";

    return {
      pageNumber,
      isEligibleBornDigital: true,
      status: pageStatus,
      nativeWordCount: nativeWords.length,
      rasterWordCount: rasterWords.length,
      rasterMeanConfidence: rasterOcrOutput.meanConfidence,
      fieldComparisons,
      findings,
      unbackedNumericTokens: unbackedTokens,
      durationMs: Date.now() - startTime,
    };
  } catch (err: unknown) {
    const error = err as Error;
    const errorMsg =
      (error && typeof error.message === "string" && error.message.trim().length > 0)
        ? error.message
        : typeof err === "string" && err.trim().length > 0
        ? err
        : "Raster OCR recognition failed on image buffer";

    return {
      pageNumber,
      isEligibleBornDigital: true,
      status: "CONSISTENCY_CHECK_INCOMPLETE",
      nativeWordCount: nativeWords.length,
      rasterWordCount: 0,
      rasterMeanConfidence: null,
      fieldComparisons: [],
      findings: [
        {
          id: `dsf_${documentId}_p${pageNumber}_err`,
          documentId,
          pageNumber,
          anomalyType: "CONSISTENCY_CHECK_INCOMPLETE",
          severity: "WARNING",
          title: "Dual-Stream Check Incomplete",
          description: `Raster recognition failed: ${errorMsg}`,
          recommendedAction: "Review document manually; automated dual-stream verification could not be completed.",
        },
      ],
      unbackedNumericTokens: [],
      durationMs: Date.now() - startTime,
      error: errorMsg,
    };
  }
}

/**
 * Analyzes entire document across all pages for dual-stream consistency
 */
export async function analyzeDocumentDualStreamConsistency(params: {
  documentId: string;
  pages: Array<{
    pageNumber: number;
    width: number;
    height: number;
    isDigital: boolean;
    nativeWords?: WordToken[];
    nativeText?: string;
    imageBuffer?: Buffer;
  }>;
  fdrContext?: Partial<FdrInstrumentDto>;
  signal?: AbortSignal;
}): Promise<DualStreamDocumentResult> {
  const { documentId, pages, fdrContext, signal } = params;
  const pageResults: DualStreamPageResult[] = [];
  const allFindings: DualStreamFinding[] = [];

  let analyzedCount = 0;

  for (const page of pages) {
    if (signal?.aborted) {
      break;
    }

    if (page.isDigital && page.nativeWords && page.nativeWords.length >= 3 && page.imageBuffer) {
      analyzedCount++;
      const res = await analyzeDualStreamPageConsistency({
        documentId,
        pageNumber: page.pageNumber,
        width: page.width,
        height: page.height,
        nativeWords: page.nativeWords,
        nativeText: page.nativeText || page.nativeWords.map((w) => w.text).join(" "),
        imageBuffer: page.imageBuffer,
        fdrContext,
        signal,
      });

      pageResults.push(res);
      allFindings.push(...res.findings);
    } else {
      // Ineligible page (scanned image page without native vector text)
      pageResults.push({
        pageNumber: page.pageNumber,
        isEligibleBornDigital: false,
        status: "INSUFFICIENT_EVIDENCE",
        nativeWordCount: page.nativeWords?.length || 0,
        rasterWordCount: 0,
        rasterMeanConfidence: null,
        fieldComparisons: [],
        findings: [],
        unbackedNumericTokens: [],
        durationMs: 0,
      });
    }
  }

  const hasConflict = allFindings.some(
    (f) => f.anomalyType === "NATIVE_RASTER_CONFLICT" || f.anomalyType === "VISIBLE_TEXT_NOT_IN_NATIVE_LAYER"
  );
  const isIncomplete = pageResults.some((p) => p.status === "CONSISTENCY_CHECK_INCOMPLETE");

  const overallStatus: DualStreamAnomalyType = hasConflict
    ? allFindings[0].anomalyType
    : isIncomplete
    ? "CONSISTENCY_CHECK_INCOMPLETE"
    : analyzedCount === 0
    ? "INSUFFICIENT_EVIDENCE"
    : "NO_CONFLICT_OBSERVED";

  return {
    documentId,
    totalPages: pages.length,
    analyzedPages: analyzedCount,
    overallStatus,
    hasConflict,
    pageResults,
    findings: allFindings,
    analyzerVersion: DUAL_STREAM_ANALYZER_VERSION,
    analyzedAt: new Date().toISOString(),
    regulatoryDisclaimer: DUAL_STREAM_REGULATORY_DISCLAIMER,
  };
}
