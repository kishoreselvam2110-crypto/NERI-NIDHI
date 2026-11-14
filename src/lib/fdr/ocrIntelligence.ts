/**
 * FDR Guardian AI — Statutory OCR & Financial Field Intelligence Module
 *
 * Implements candidate field extraction, evidence word resolution, normalized geometry,
 * strict date parsing, Indian currency words parsing, and non-destructive discrepancy validation.
 *
 * SIH 2026 | Problem Statement SIH26265
 */

import type {
  ExtractedFieldCandidate,
  OcrStandardFieldCandidates,
  OcrFieldCandidate,
  OcrStandardFields,
  OcrFieldStatus,
  OcrConfidenceStatus,
  OcrNormalizedBoundingBox,
  OcrFieldValidationMessage,
  ExtractedFieldValidationStatus,
} from "./types.ts";
import { parseNumericAmount } from "./barcodeAnalyzer.ts";

export interface WordToken {
  id?: string;
  text: string;
  confidence?: number | null;
  bbox?: { x0: number; y0: number; x1: number; y1: number };
  page?: number;
  source?: "NATIVE_PDF_TEXT" | "RASTER_OCR";
}

export interface FieldBoundingBoxQuery {
  field: string;
  targetValue?: string | number | null;
  rawValue?: string | null;
  supportingLine?: string | null;
  words?: WordToken[];
  pageDimensions?: { width: number; height: number };
}

export interface FieldBoundingBoxMatch {
  boundingBox: { x0: number; y0: number; x1: number; y1: number };
  normalizedBoundingBox?: OcrNormalizedBoundingBox;
  evidenceWordIds: string[];
  pageNumber: number;
}

// ============================================================================
// 1. INDIAN CURRENCY NUMBER-IN-WORDS PARSER
// ============================================================================

const NUMBER_WORDS: Record<string, number> = {
  zero: 0,
  one: 1,
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
  seven: 7,
  eight: 8,
  nine: 9,
  ten: 10,
  eleven: 11,
  twelve: 12,
  thirteen: 13,
  fourteen: 14,
  fifteen: 15,
  sixteen: 16,
  seventeen: 17,
  eighteen: 18,
  nineteen: 19,
  twenty: 20,
  thirty: 30,
  forty: 40,
  fifty: 50,
  sixty: 60,
  seventy: 70,
  eighty: 80,
  ninety: 90,
};

const SCALE_WORDS: Record<string, number> = {
  hundred: 100,
  thousand: 1000,
  lakh: 100000,
  lakhs: 100000,
  lac: 100000,
  lacs: 100000,
  crore: 10000000,
  crores: 10000000,
  arab: 1000000000,
};

/**
 * Parses English words describing an Indian Rupee currency amount into its numeric equivalent.
 * Supports Lakhs, Crores, Thousands, Hundreds, compound phrases, and numeric digit hybrids (e.g. "35 Lakh").
 * Returns null if the text cannot be reasonably parsed as a currency amount.
 */
export function parseIndianCurrencyWords(text: string | null | undefined): number | null {
  if (!text || typeof text !== "string") return null;

  // Clean and tokenize
  const cleaned = text
    .toUpperCase()
    .replace(/\b(?:RUPEES|RUPEE|RS\.?|INR|₹|ONLY|AND|PAISE|PAISA)\b/g, " ")
    .replace(/[^A-Z0-9\s]/g, " ")
    .trim()
    .toLowerCase();

  if (!cleaned) return null;

  const tokens = cleaned.split(/\s+/).filter(Boolean);
  if (tokens.length === 0) return null;

  let total = 0;
  let currentGroup = 0;
  let foundAnyNumber = false;

  for (let i = 0; i < tokens.length; i++) {
    const token = tokens[i];

    // Check if token is digits (e.g. "35" in "35 lakh")
    if (/^\d+$/.test(token)) {
      currentGroup += parseInt(token, 10);
      foundAnyNumber = true;
      continue;
    }

    if (NUMBER_WORDS[token] !== undefined) {
      currentGroup += NUMBER_WORDS[token];
      foundAnyNumber = true;
      continue;
    }

    if (SCALE_WORDS[token] !== undefined) {
      const scale = SCALE_WORDS[token];
      if (currentGroup === 0) currentGroup = 1;
      if (scale >= 1000) {
        total += currentGroup * scale;
        currentGroup = 0;
      } else {
        currentGroup *= scale;
      }
      foundAnyNumber = true;
      continue;
    }
  }

  total += currentGroup;
  return foundAnyNumber && total > 0 ? total : null;
}

// ============================================================================
// 2. STRICT DATE PARSER & AMBIGUITY DETECTOR
// ============================================================================

export interface StrictDateResult {
  isoDate: string | null;
  status: "VALID" | "AMBIGUOUS" | "INVALID_FORMAT";
  isAmbiguous: boolean;
  competingInterpretations?: string[];
  message?: string;
}

const MONTH_NAMES: Record<string, number> = {
  jan: 1, january: 1,
  feb: 2, february: 2,
  mar: 3, march: 3,
  apr: 4, april: 4,
  may: 5,
  jun: 6, june: 6,
  jul: 7, july: 7,
  aug: 8, august: 8,
  sep: 9, september: 9,
  oct: 10, october: 10,
  nov: 11, november: 11,
  dec: 12, december: 12,
};

function isLeapYear(year: number): boolean {
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
}

function getDaysInMonth(year: number, month: number): number {
  if (month === 2) return isLeapYear(year) ? 29 : 28;
  if ([4, 6, 9, 11].includes(month)) return 30;
  return 31;
}

/**
 * Strict date parsing without permissive JavaScript runtime guessing.
 * Detects calendar invalidity, leap year validity, and DD/MM vs MM/DD ambiguity.
 */
export function parseAndValidateDate(rawDateStr: string | null | undefined): StrictDateResult {
  if (!rawDateStr || typeof rawDateStr !== "string") {
    return { isoDate: null, status: "INVALID_FORMAT", isAmbiguous: false, message: "Missing date value" };
  }

  const str = rawDateStr.trim();

  // Pattern 1: ISO Format YYYY-MM-DD
  const isoMatch = str.match(/^(\d{4})[-\/\.](\d{1,2})[-\/\.](\d{1,2})$/);
  if (isoMatch) {
    const year = parseInt(isoMatch[1], 10);
    const month = parseInt(isoMatch[2], 10);
    const day = parseInt(isoMatch[3], 10);
    if (month < 1 || month > 12 || day < 1 || day > getDaysInMonth(year, month)) {
      return { isoDate: null, status: "INVALID_FORMAT", isAmbiguous: false, message: `Invalid calendar date: ${str}` };
    }
    const iso = `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
    return { isoDate: iso, status: "VALID", isAmbiguous: false };
  }

  // Pattern 2: Alphanumeric Month (e.g. 15-Jan-2026, 27 September 2024)
  const alphaMatch = str.match(/^(\d{1,2})[-\/\.\s]+([A-Za-z]{3,9})[-\/\.\s,]+(\d{2,4})$/);
  if (alphaMatch) {
    const day = parseInt(alphaMatch[1], 10);
    const mStr = alphaMatch[2].toLowerCase().substring(0, 3);
    let year = parseInt(alphaMatch[3], 10);
    if (year < 100) year += year < 50 ? 2000 : 1900;
    const month = MONTH_NAMES[mStr];
    if (!month) {
      return { isoDate: null, status: "INVALID_FORMAT", isAmbiguous: false, message: `Unrecognized month name: ${alphaMatch[2]}` };
    }
    if (day < 1 || day > getDaysInMonth(year, month)) {
      return { isoDate: null, status: "INVALID_FORMAT", isAmbiguous: false, message: `Invalid day for month ${mStr}: ${day}` };
    }
    const iso = `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
    return { isoDate: iso, status: "VALID", isAmbiguous: false };
  }

  // Pattern 3: Numeric Delimited (DD/MM/YYYY or MM/DD/YYYY)
  const numMatch = str.match(/^(\d{1,2})[-\/\.](\d{1,2})[-\/\.](\d{2,4})$/);
  if (numMatch) {
    const p1 = parseInt(numMatch[1], 10);
    const p2 = parseInt(numMatch[2], 10);
    let year = parseInt(numMatch[3], 10);
    if (year < 100) year += year < 50 ? 2000 : 1900;

    // Case 3a: p1 > 12 and p2 <= 12 -> Unambiguously DD/MM/YYYY
    if (p1 > 12 && p2 >= 1 && p2 <= 12) {
      const day = p1;
      const month = p2;
      if (day > getDaysInMonth(year, month)) {
        return { isoDate: null, status: "INVALID_FORMAT", isAmbiguous: false, message: `Impossible day in month ${month}: ${day}` };
      }
      return {
        isoDate: `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`,
        status: "VALID",
        isAmbiguous: false,
      };
    }

    // Case 3b: p1 <= 12 and p2 > 12 -> Unambiguously MM/DD/YYYY
    if (p1 >= 1 && p1 <= 12 && p2 > 12) {
      const month = p1;
      const day = p2;
      if (day > getDaysInMonth(year, month)) {
        return { isoDate: null, status: "INVALID_FORMAT", isAmbiguous: false, message: `Impossible day in month ${month}: ${day}` };
      }
      return {
        isoDate: `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`,
        status: "VALID",
        isAmbiguous: false,
      };
    }

    // Case 3c: p1 === p2 (e.g. 05/05/2026) -> Day and Month are identical; unambiguous
    if (p1 >= 1 && p1 <= 12 && p1 === p2) {
      const month = p1;
      const day = p2;
      return {
        isoDate: `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`,
        status: "VALID",
        isAmbiguous: false,
      };
    }

    // Case 3d: p1 <= 12 and p2 <= 12 and p1 !== p2 -> AMBIGUOUS between DD/MM and MM/DD
    if (p1 >= 1 && p1 <= 12 && p2 >= 1 && p2 <= 12) {
      // In Indian statutory documents, DD/MM/YYYY is standard, but without format provenance it is ambiguous
      const dmyIso = `${year}-${String(p2).padStart(2, "0")}-${String(p1).padStart(2, "0")}`;
      const mdyIso = `${year}-${String(p1).padStart(2, "0")}-${String(p2).padStart(2, "0")}`;
      return {
        isoDate: dmyIso,
        status: "AMBIGUOUS",
        isAmbiguous: true,
        competingInterpretations: [dmyIso, mdyIso],
        message: `Date '${str}' is ambiguous between DD/MM/YYYY and MM/DD/YYYY without format provenance. Defaulting to Indian standard DD/MM/YYYY for candidate.`,
      };
    }

    return { isoDate: null, status: "INVALID_FORMAT", isAmbiguous: false, message: `Invalid numeric date components: ${str}` };
  }

  return { isoDate: null, status: "INVALID_FORMAT", isAmbiguous: false, message: `Unrecognized date format: ${str}` };
}

// ============================================================================
// 3. SPATIAL BOUNDING BOX & EVIDENCE WORD RESOLUTION
// ============================================================================

const clean = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");

/**
 * Maps candidate field text to corresponding word bounding boxes and word IDs.
 * Computes both pixel bounding box and normalized bounding box (if pageDimensions provided).
 */
export function findFieldBoundingBoxMatch(query: FieldBoundingBoxQuery): FieldBoundingBoxMatch | undefined {
  const { field, targetValue, rawValue, words, pageDimensions } = query;
  if (!words || words.length === 0) return undefined;

  const validWords = words.filter(
    (w): w is WordToken & { bbox: { x0: number; y0: number; x1: number; y1: number } } =>
      Boolean(
        w &&
        w.bbox &&
        typeof w.bbox.x0 === "number" &&
        typeof w.bbox.y0 === "number" &&
        typeof w.bbox.x1 === "number" &&
        typeof w.bbox.y1 === "number" &&
        w.bbox.x1 >= w.bbox.x0 &&
        w.bbox.y1 >= w.bbox.y0
      )
  );
  if (validWords.length === 0) return undefined;

  function buildMatch(matchedWords: typeof validWords): FieldBoundingBoxMatch {
    const pageNum = matchedWords[0].page || 1;
    const samePageWords = matchedWords.filter((w) => (w.page || 1) === pageNum);
    const wordsToUse = samePageWords.length > 0 ? samePageWords : matchedWords;

    const x0 = Math.min(...wordsToUse.map((w) => w.bbox.x0));
    const y0 = Math.min(...wordsToUse.map((w) => w.bbox.y0));
    const x1 = Math.max(...wordsToUse.map((w) => w.bbox.x1));
    const y1 = Math.max(...wordsToUse.map((w) => w.bbox.y1));

    const evidenceWordIds = wordsToUse
      .map((w) => w.id)
      .filter((id): id is string => typeof id === "string" && id.length > 0);

    let normalizedBoundingBox: OcrNormalizedBoundingBox | undefined;
    if (pageDimensions && pageDimensions.width > 0 && pageDimensions.height > 0) {
      const x0N = Math.max(0, Math.min(1, x0 / pageDimensions.width));
      const y0N = Math.max(0, Math.min(1, y0 / pageDimensions.height));
      const x1N = Math.max(0, Math.min(1, x1 / pageDimensions.width));
      const y1N = Math.max(0, Math.min(1, y1 / pageDimensions.height));
      normalizedBoundingBox = {
        x0Norm: Math.min(x0N, x1N),
        y0Norm: Math.min(y0N, y1N),
        x1Norm: Math.max(x0N, x1N),
        y1Norm: Math.max(y0N, y1N),
      };
    }

    return {
      boundingBox: { x0, y0, x1, y1 },
      normalizedBoundingBox,
      evidenceWordIds,
      pageNumber: pageNum,
    };
  }

  // 1. Amount matching
  if (field === "amount" && typeof targetValue === "number" && targetValue > 0) {
    for (const w of validWords) {
      const parsed = parseNumericAmount(w.text);
      if (parsed === targetValue) {
        return buildMatch([w]);
      }
    }
    const targetDigits = String(Math.round(targetValue));
    for (const w of validWords) {
      const wDigits = w.text.replace(/[^0-9]/g, "");
      if (wDigits === targetDigits || wDigits === targetDigits + "00") {
        return buildMatch([w]);
      }
    }
    for (let i = 0; i < validWords.length; i++) {
      let accumDigits = "";
      for (let j = i; j < Math.min(validWords.length, i + 5); j++) {
        accumDigits += validWords[j].text.replace(/[^0-9]/g, "");
        if (accumDigits === targetDigits || accumDigits === targetDigits + "00") {
          const matched = validWords.slice(i, j + 1).filter((w) => w.text.replace(/[^0-9]/g, "").length > 0);
          if (matched.length > 0) return buildMatch(matched);
        }
      }
    }
  }

  // 2. Date matching
  if ((field === "issueDate" || field === "maturityDate") && typeof targetValue === "string") {
    for (const w of validWords) {
      const res = parseAndValidateDate(w.text);
      if (res.isoDate === targetValue) {
        return buildMatch([w]);
      }
    }
    for (let i = 0; i <= validWords.length - 3; i++) {
      const combined = `${validWords[i].text} ${validWords[i + 1].text} ${validWords[i + 2].text}`;
      const res = parseAndValidateDate(combined);
      if (res.isoDate === targetValue) {
        return buildMatch(validWords.slice(i, i + 3));
      }
    }
  }

  // 3. Multi-word phrase matching (bankName, institutionName, branchName)
  const targetStr = (
    targetValue !== undefined && targetValue !== null ? String(targetValue) : (rawValue || "")
  ).trim();
  if (!targetStr) return undefined;

  const targetTokens = targetStr.split(/\s+/).map(clean).filter((t) => t.length > 0);

  if (targetTokens.length > 1) {
    let bestMatch: { startIndex: number; count: number; score: number } | null = null;
    for (let i = 0; i <= validWords.length - targetTokens.length; i++) {
      let matchedCount = 0;
      for (let j = 0; j < targetTokens.length; j++) {
        const wClean = clean(validWords[i + j].text);
        if (wClean === targetTokens[j] || wClean.includes(targetTokens[j]) || targetTokens[j].includes(wClean)) {
          matchedCount++;
        }
      }
      if (matchedCount === targetTokens.length) {
        return buildMatch(validWords.slice(i, i + targetTokens.length));
      } else if (matchedCount >= Math.max(2, Math.floor(targetTokens.length * 0.7))) {
        if (!bestMatch || matchedCount > bestMatch.count) {
          bestMatch = { startIndex: i, count: matchedCount, score: matchedCount / targetTokens.length };
        }
      }
    }
    if (bestMatch && bestMatch.score >= 0.7) {
      return buildMatch(validWords.slice(bestMatch.startIndex, bestMatch.startIndex + targetTokens.length));
    }
  }

  // 4. Single-token exact or substring match (e.g. fdrNumber, ifsc)
  const cleanTarget = clean(targetStr);
  if (cleanTarget.length >= 3) {
    for (const w of validWords) {
      if (clean(w.text) === cleanTarget) {
        return buildMatch([w]);
      }
    }
    for (const w of validWords) {
      const wClean = clean(w.text);
      if (wClean.includes(cleanTarget) && cleanTarget.length >= 5) {
        return buildMatch([w]);
      }
    }
    for (let i = 0; i < validWords.length; i++) {
      let accumulated = "";
      for (let j = i; j < Math.min(validWords.length, i + 6); j++) {
        accumulated += clean(validWords[j].text);
        if (accumulated === cleanTarget) {
          return buildMatch(validWords.slice(i, j + 1));
        }
      }
    }
  }

  return undefined;
}

/**
 * Backward-compatible helper returning pixel bounding box rectangle.
 */
export function findFieldBoundingBox(
  query: FieldBoundingBoxQuery
): { x0: number; y0: number; x1: number; y1: number } | undefined {
  return findFieldBoundingBoxMatch(query)?.boundingBox;
}

// ============================================================================
// 4. FIELD CANDIDATE EXTRACTION (MULTIPLE COMPETING CANDIDATES)
// ============================================================================

export const SCHEDULED_BANKS = [
  { pattern: /STATE\s+BANK\s+OF\s+INDIA|SBI\b/i, name: "State Bank of India" },
  { pattern: /HDFC\s+BANK|HDFC\b/i, name: "HDFC Bank Ltd" },
  { pattern: /ICICI\s+BANK|ICICI\b/i, name: "ICICI Bank Ltd" },
  { pattern: /PUNJAB\s+NATIONAL\s+BANK|PNB\b/i, name: "Punjab National Bank" },
  { pattern: /CANARA\s+BANK/i, name: "Canara Bank" },
  { pattern: /BANK\s+OF\s+BARODA|BOB\b/i, name: "Bank of Baroda" },
  { pattern: /AXIS\s+BANK/i, name: "Axis Bank Ltd" },
  { pattern: /UNION\s+BANK\s+OF\s+INDIA|UBI\b/i, name: "Union Bank of India" },
  { pattern: /KOTAK\s+MAHINDRA\s+BANK/i, name: "Kotak Mahindra Bank" },
  { pattern: /INDIAN\s+BANK/i, name: "Indian Bank" },
  { pattern: /CENTRAL\s+BANK\s+OF\s+INDIA/i, name: "Central Bank of India" },
  { pattern: /BANK\s+OF\s+INDIA|BOI\b/i, name: "Bank of India" },
  { pattern: /INDUSIND\s+BANK/i, name: "IndusInd Bank" },
  { pattern: /YES\s+BANK/i, name: "Yes Bank" },
  { pattern: /FEDERAL\s+BANK/i, name: "Federal Bank" },
  { pattern: /IDBI\s+BANK/i, name: "IDBI Bank" },
];

export const BANK_IFSC_PREFIXES: Record<string, string[]> = {
  "STATE BANK OF INDIA": ["SBIN"],
  "HDFC BANK LTD": ["HDFC"],
  "ICICI BANK LTD": ["ICIC"],
  "PUNJAB NATIONAL BANK": ["PUNB"],
  "BANK OF BARODA": ["BARB"],
  "CANARA BANK": ["CNRB"],
  "UNION BANK OF INDIA": ["UBIN"],
  "AXIS BANK LTD": ["UTIB"],
  "KOTAK MAHINDRA BANK": ["KKBK"],
  "INDIAN BANK": ["IDIB"],
  "CENTRAL BANK OF INDIA": ["CBIN"],
  "BANK OF INDIA": ["BKID"],
  "INDUSIND BANK": ["INDB"],
  "YES BANK": ["YESB"],
  "FEDERAL BANK": ["FDRL"],
  "IDBI BANK": ["IBKL"],
};

/**
 * Extracts structured candidate fields from raw document text, attaching actual word IDs
 * and normalized bounding boxes. Preserves multiple competing candidates without early loop break.
 */
export function extractCandidateFieldsFromText(
  text: string,
  baseConfidence: number | null,
  pageNumber = 1,
  words: WordToken[] = [],
  pageDimensions?: { width: number; height: number }
): OcrStandardFieldCandidates {
  const normalizedText = text.replace(/\r\n/g, "\n");
  const lines = normalizedText.split("\n").map((l) => l.trim()).filter(Boolean);

  function getWordConfidence(str: string): number | null {
    if (!str || words.length === 0) {
      if (baseConfidence === null) return null;
      const normalizedBase = baseConfidence > 1.0 ? baseConfidence / 100 : baseConfidence;
      return Math.min(1.0, Math.max(0, Math.round(normalizedBase * 1000) / 1000));
    }
    const target = str.toLowerCase();
    const matchingWords = words.filter((w) => target.includes(w.text.toLowerCase()));
    if (matchingWords.length > 0) {
      const confValues = matchingWords
        .map((w) => w.confidence)
        .filter((c): c is number => c !== null && typeof c === "number" && !isNaN(c));
      if (confValues.length > 0) {
        const avg = confValues.reduce((sum, c) => sum + c, 0) / confValues.length;
        const normalized = avg > 1.0 ? avg / 100 : avg;
        return Math.min(1.0, Math.max(0, Math.round(normalized * 1000) / 1000));
      }
      return null;
    }
    if (baseConfidence === null) return null;
    const normalizedBase = baseConfidence > 1.0 ? baseConfidence / 100 : baseConfidence;
    return Math.min(1.0, Math.max(0, Math.round(normalizedBase * 1000) / 1000));
  }

  function resolveGeometry(field: string, targetValue?: unknown, rawValue?: string | null, line?: string) {
    const match = findFieldBoundingBoxMatch({
      field,
      targetValue: targetValue as string | number | null | undefined,
      rawValue,
      supportingLine: line,
      words,
      pageDimensions,
    });
    return {
      boundingBox: match?.boundingBox,
      normalizedBoundingBox: match?.normalizedBoundingBox,
      evidenceWordIds: match?.evidenceWordIds || [],
      sourcePage: match?.pageNumber || pageNumber,
    };
  }

  // 1. FDR Number Candidates
  const fdrCandidates: ExtractedFieldCandidate<string | null>[] = [];
  const fdrRegex =
    /(?:FDR|FD|FIXED\s+DEPOSIT|DEPOSIT|RECEIPT|CERTIFICATE|TERM\s+DEPOSIT|A\/C|ACCOUNT)\s*(?:NO\.?|NUMBER|REF|#)\s*[:.\s\-]*([A-Z0-9\-\/]{5,35})|(?:FDR|FD)\s*[:.\-]\s*([A-Z0-9\-\/]{5,35})/i;

  const FDR_STOPWORDS = new Set([
    "RECEIPT", "DEPOSIT", "CERTIFICATE", "ACCOUNT", "STATEMENT", "CUSTOMER",
    "BRANCH", "SCHEME", "PERIOD", "TENURE", "MONTHS",
  ]);

  for (const line of lines) {
    const match = line.match(fdrRegex);
    const rawMatch = match ? match[1] || match[2] : null;
    if (rawMatch) {
      const candidateVal = rawMatch.trim();
      const upper = candidateVal.toUpperCase();
      if (!FDR_STOPWORDS.has(upper) && /[0-9]/.test(candidateVal) && candidateVal.length >= 5) {
        const geom = resolveGeometry("fdrNumber", candidateVal, line, line);
        fdrCandidates.push({
          field: "fdrNumber",
          value: candidateVal,
          rawValue: line,
          confidence: getWordConfidence(candidateVal),
          confidenceStatus: baseConfidence === null ? "UNMEASURED" : "MEASURED",
          sourcePage: geom.sourcePage,
          supportingTextSnippet: line,
          boundingBox: geom.boundingBox,
          normalizedBoundingBox: geom.normalizedBoundingBox,
          evidenceWordIds: geom.evidenceWordIds,
          extractionMethod: "EXACT_REGEX",
          validationStatus: "CANDIDATE",
        });
      }
    }
  }

  const fdrNumberCandidate: ExtractedFieldCandidate<string | null> =
    fdrCandidates.length > 0
      ? {
          ...fdrCandidates[0],
          validationStatus: fdrCandidates.length > 1 ? "AMBIGUOUS" : "CANDIDATE",
          competingCandidates: fdrCandidates.length > 1 ? fdrCandidates.slice(1) : undefined,
        }
      : {
          field: "fdrNumber",
          value: null,
          rawValue: null,
          confidence: null,
          confidenceStatus: baseConfidence === null ? "UNMEASURED" : "FAILED",
          sourcePage: pageNumber,
          supportingTextSnippet: null,
          validationStatus: "NOT_FOUND",
          evidenceWordIds: [],
        };

  // 2. Bank Name Candidates
  const bankCandidates: ExtractedFieldCandidate<string | null>[] = [];
  for (const line of lines) {
    for (const b of SCHEDULED_BANKS) {
      if (b.pattern.test(line)) {
        const geom = resolveGeometry("bankName", b.name, line, line);
        bankCandidates.push({
          field: "bankName",
          value: b.name,
          rawValue: line,
          confidence: getWordConfidence(b.name),
          confidenceStatus: baseConfidence === null ? "UNMEASURED" : "MEASURED",
          sourcePage: geom.sourcePage,
          supportingTextSnippet: line,
          boundingBox: geom.boundingBox,
          normalizedBoundingBox: geom.normalizedBoundingBox,
          evidenceWordIds: geom.evidenceWordIds,
          extractionMethod: "CONTEXTUAL_LABEL",
          validationStatus: "CANDIDATE",
        });
        break; // Match at most one bank per line
      }
    }
  }

  // Deduplicate bank candidates by value
  const uniqueBankCandidates = bankCandidates.filter(
    (c, idx, arr) => arr.findIndex((x) => x.value === c.value) === idx
  );

  const bankNameCandidate: ExtractedFieldCandidate<string | null> =
    uniqueBankCandidates.length > 0
      ? {
          ...uniqueBankCandidates[0],
          validationStatus: uniqueBankCandidates.length > 1 ? "AMBIGUOUS" : "CANDIDATE",
          competingCandidates: uniqueBankCandidates.length > 1 ? uniqueBankCandidates.slice(1) : undefined,
        }
      : {
          field: "bankName",
          value: null,
          rawValue: null,
          confidence: null,
          confidenceStatus: baseConfidence === null ? "UNMEASURED" : "FAILED",
          sourcePage: pageNumber,
          supportingTextSnippet: null,
          validationStatus: "NOT_FOUND",
          evidenceWordIds: [],
        };

  // 3. Amount Candidates
  const amountCandidates: ExtractedFieldCandidate<number | null>[] = [];
  const amountRegex =
    /(?:RS\.?|INR|₹|AMOUNT|SUM\s+OF|RUPEES|DEPOSIT\s+AMOUNT|PRINCIPAL)[:.\s\-]*(?:RS\.?|INR|₹)?\s*([\d,]+(?:\.\d{2})?)/i;

  for (const line of lines) {
    const match = line.match(amountRegex);
    if (match && match[1]) {
      const parsedAmount = parseNumericAmount(match[1]);
      if (parsedAmount && parsedAmount > 0) {
        const geom = resolveGeometry("amount", parsedAmount, match[1], line);
        amountCandidates.push({
          field: "amount",
          value: parsedAmount,
          rawValue: match[1],
          confidence: getWordConfidence(match[1]),
          confidenceStatus: baseConfidence === null ? "UNMEASURED" : "MEASURED",
          sourcePage: geom.sourcePage,
          supportingTextSnippet: line,
          boundingBox: geom.boundingBox,
          normalizedBoundingBox: geom.normalizedBoundingBox,
          evidenceWordIds: geom.evidenceWordIds,
          extractionMethod: "EXACT_REGEX",
          validationStatus: "CANDIDATE",
        });
      }
    }
  }

  const amountCandidate: ExtractedFieldCandidate<number | null> =
    amountCandidates.length > 0
      ? {
          ...amountCandidates[0],
          validationStatus: amountCandidates.length > 1 ? "AMBIGUOUS" : "CANDIDATE",
          competingCandidates: amountCandidates.length > 1 ? amountCandidates.slice(1) : undefined,
        }
      : {
          field: "amount",
          value: null,
          rawValue: null,
          confidence: null,
          confidenceStatus: baseConfidence === null ? "UNMEASURED" : "FAILED",
          sourcePage: pageNumber,
          supportingTextSnippet: null,
          validationStatus: "NOT_FOUND",
          evidenceWordIds: [],
        };

  // Common date regex
  const datePattern =
    "(?:\\d{1,2}[\\/\\-\\.\\s]+(?:Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:tember)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)[\\/\\-\\.\\s,]+\\d{2,4}|\\d{1,2}[\\/\\-\\.]\\d{1,2}[\\/\\-\\.]\\d{2,4}|\\d{4}[\\/\\-\\.]\\d{1,2}[\\/\\-\\.]\\d{1,2})";

  // 4. Issue Date Candidates
  const issueDateCandidates: ExtractedFieldCandidate<string | null>[] = [];
  const issueDateRegex = new RegExp(
    `(?:ISSUE\\s+DATE|DATE\\s+OF\\s+ISSUE|VALUE\\s+DATE|BOOKING\\s+DATE|DEPOSIT\\s+DATE|OPENING\\s+DATE)[:.\\s\\-]*(${datePattern})`,
    "i"
  );

  for (const line of lines) {
    const match = line.match(issueDateRegex);
    if (match && match[1]) {
      const parsed = parseAndValidateDate(match[1]);
      if (parsed.status !== "INVALID_FORMAT") {
        const geom = resolveGeometry("issueDate", parsed.isoDate, match[1], line);
        issueDateCandidates.push({
          field: "issueDate",
          value: parsed.isoDate,
          rawValue: match[1],
          confidence: getWordConfidence(match[1]),
          confidenceStatus: baseConfidence === null ? "UNMEASURED" : "MEASURED",
          sourcePage: geom.sourcePage,
          supportingTextSnippet: line,
          boundingBox: geom.boundingBox,
          normalizedBoundingBox: geom.normalizedBoundingBox,
          evidenceWordIds: geom.evidenceWordIds,
          extractionMethod: "EXACT_REGEX",
          validationStatus: parsed.status === "AMBIGUOUS" ? "AMBIGUOUS" : "CANDIDATE",
        });
      }
    }
  }

  const issueDateCandidate: ExtractedFieldCandidate<string | null> =
    issueDateCandidates.length > 0
      ? {
          ...issueDateCandidates[0],
          competingCandidates: issueDateCandidates.length > 1 ? issueDateCandidates.slice(1) : undefined,
        }
      : {
          field: "issueDate",
          value: null,
          rawValue: null,
          confidence: null,
          confidenceStatus: baseConfidence === null ? "UNMEASURED" : "FAILED",
          sourcePage: pageNumber,
          supportingTextSnippet: null,
          validationStatus: "NOT_FOUND",
          evidenceWordIds: [],
        };

  // 5. Maturity Date Candidates
  const maturityDateCandidates: ExtractedFieldCandidate<string | null>[] = [];
  const maturityDateRegex = new RegExp(
    `(?:MATURITY\\s+DATE|DATE\\s+OF\\s+MATURITY|DUE\\s+DATE|EXPIRY\\s+DATE)[:.\\s\\-]*(${datePattern})`,
    "i"
  );

  for (const line of lines) {
    const match = line.match(maturityDateRegex);
    if (match && match[1]) {
      const parsed = parseAndValidateDate(match[1]);
      if (parsed.status !== "INVALID_FORMAT") {
        const geom = resolveGeometry("maturityDate", parsed.isoDate, match[1], line);
        maturityDateCandidates.push({
          field: "maturityDate",
          value: parsed.isoDate,
          rawValue: match[1],
          confidence: getWordConfidence(match[1]),
          confidenceStatus: baseConfidence === null ? "UNMEASURED" : "MEASURED",
          sourcePage: geom.sourcePage,
          supportingTextSnippet: line,
          boundingBox: geom.boundingBox,
          normalizedBoundingBox: geom.normalizedBoundingBox,
          evidenceWordIds: geom.evidenceWordIds,
          extractionMethod: "EXACT_REGEX",
          validationStatus: parsed.status === "AMBIGUOUS" ? "AMBIGUOUS" : "CANDIDATE",
        });
      }
    }
  }

  const maturityDateCandidate: ExtractedFieldCandidate<string | null> =
    maturityDateCandidates.length > 0
      ? {
          ...maturityDateCandidates[0],
          competingCandidates: maturityDateCandidates.length > 1 ? maturityDateCandidates.slice(1) : undefined,
        }
      : {
          field: "maturityDate",
          value: null,
          rawValue: null,
          confidence: null,
          confidenceStatus: baseConfidence === null ? "UNMEASURED" : "FAILED",
          sourcePage: pageNumber,
          supportingTextSnippet: null,
          validationStatus: "NOT_FOUND",
          evidenceWordIds: [],
        };

  // 6. Bank IFSC Code
  const ifscCandidates: ExtractedFieldCandidate<string | null>[] = [];
  const ifscRegex = /\b([A-Z]{4}0[A-Z0-9]{6})\b/i;

  for (const line of lines) {
    const match = line.match(ifscRegex);
    if (match && match[1]) {
      const ifscUpper = match[1].toUpperCase();
      const geom = resolveGeometry("ifsc", ifscUpper, line, line);
      ifscCandidates.push({
        field: "ifsc",
        value: ifscUpper,
        rawValue: match[1],
        confidence: getWordConfidence(match[1]),
        confidenceStatus: baseConfidence === null ? "UNMEASURED" : "MEASURED",
        sourcePage: geom.sourcePage,
        supportingTextSnippet: line,
        boundingBox: geom.boundingBox,
        normalizedBoundingBox: geom.normalizedBoundingBox,
        evidenceWordIds: geom.evidenceWordIds,
        extractionMethod: "EXACT_REGEX",
        validationStatus: "CANDIDATE",
      });
    }
  }

  const ifscCandidate: ExtractedFieldCandidate<string | null> =
    ifscCandidates.length > 0
      ? {
          ...ifscCandidates[0],
          validationStatus: ifscCandidates.length > 1 ? "AMBIGUOUS" : "CANDIDATE",
          competingCandidates: ifscCandidates.length > 1 ? ifscCandidates.slice(1) : undefined,
        }
      : {
          field: "ifsc",
          value: null,
          rawValue: null,
          confidence: null,
          confidenceStatus: baseConfidence === null ? "UNMEASURED" : "FAILED",
          sourcePage: pageNumber,
          supportingTextSnippet: null,
          validationStatus: "NOT_FOUND",
          evidenceWordIds: [],
        };

  // 7. Branch Name
  let branchNameCandidate: ExtractedFieldCandidate<string | null> = {
    field: "branchName",
    value: null,
    rawValue: null,
    confidence: null,
    confidenceStatus: baseConfidence === null ? "UNMEASURED" : "FAILED",
    sourcePage: pageNumber,
    supportingTextSnippet: null,
    validationStatus: "NOT_FOUND",
    evidenceWordIds: [],
  };
  const branchRegex = /(?:BRANCH|BR\.)\s*[:.\s\-]*([A-Za-z0-9\s,.-]{3,45}?)(?:IFSC|PIN|TEL|PHONE|\n|$)/i;

  for (const line of lines) {
    const match = line.match(branchRegex);
    if (match && match[1] && match[1].trim().length >= 3) {
      const val = match[1].trim().replace(/[,.-]+$/, "");
      const geom = resolveGeometry("branchName", val, line, line);
      branchNameCandidate = {
        field: "branchName",
        value: val,
        rawValue: match[1],
        confidence: getWordConfidence(val),
        confidenceStatus: baseConfidence === null ? "UNMEASURED" : "MEASURED",
        sourcePage: geom.sourcePage,
        supportingTextSnippet: line,
        boundingBox: geom.boundingBox,
        normalizedBoundingBox: geom.normalizedBoundingBox,
        evidenceWordIds: geom.evidenceWordIds,
        extractionMethod: "EXACT_REGEX",
        validationStatus: "CANDIDATE",
      };
      break;
    }
  }

  // 8. Amount in Words
  let amountInWordsCandidate: ExtractedFieldCandidate<string | null> = {
    field: "amountInWords",
    value: null,
    rawValue: null,
    confidence: null,
    confidenceStatus: baseConfidence === null ? "UNMEASURED" : "FAILED",
    sourcePage: pageNumber,
    supportingTextSnippet: null,
    validationStatus: "NOT_FOUND",
    evidenceWordIds: [],
  };
  const wordsRegex = /(?:RUPEES|WORDS)\s*[:.\s\-]*([A-Za-z\s]+(?:ONLY|LAKH|CRORE|THOUSAND|HUNDRED))/i;

  for (const line of lines) {
    const match = line.match(wordsRegex);
    if (match && match[1] && match[1].trim().length >= 5) {
      const val = match[1].trim();
      const geom = resolveGeometry("amountInWords", val, line, line);
      amountInWordsCandidate = {
        field: "amountInWords",
        value: val,
        rawValue: match[1],
        confidence: getWordConfidence(val),
        confidenceStatus: baseConfidence === null ? "UNMEASURED" : "MEASURED",
        sourcePage: geom.sourcePage,
        supportingTextSnippet: line,
        boundingBox: geom.boundingBox,
        normalizedBoundingBox: geom.normalizedBoundingBox,
        evidenceWordIds: geom.evidenceWordIds,
        extractionMethod: "EXACT_REGEX",
        validationStatus: "CANDIDATE",
      };
      break;
    }
  }

  // 9. Institution / Beneficiary Name
  let institutionNameCandidate: ExtractedFieldCandidate<string | null> = {
    field: "institutionName",
    value: null,
    rawValue: null,
    confidence: null,
    confidenceStatus: baseConfidence === null ? "UNMEASURED" : "FAILED",
    sourcePage: pageNumber,
    supportingTextSnippet: null,
    validationStatus: "NOT_FOUND",
    evidenceWordIds: [],
  };

  const instRegex = /(?:NAME\s+OF\s+INSTITUTION|INSTITUTION|COLLEGE|APPLICANT|DEPOSITOR|IN\s+THE\s+NAME\s+OF)[:.\s\-]*([A-Za-z0-9\s.,&'()-]{4,60})/i;
  for (const line of lines) {
    const match = line.match(instRegex);
    if (match && match[1] && match[1].trim().length >= 4) {
      const val = match[1].trim();
      const geom = resolveGeometry("institutionName", val, line, line);
      institutionNameCandidate = {
        field: "institutionName",
        value: val,
        rawValue: match[1],
        confidence: getWordConfidence(val),
        confidenceStatus: baseConfidence === null ? "UNMEASURED" : "MEASURED",
        sourcePage: geom.sourcePage,
        supportingTextSnippet: line,
        boundingBox: geom.boundingBox,
        normalizedBoundingBox: geom.normalizedBoundingBox,
        evidenceWordIds: geom.evidenceWordIds,
        extractionMethod: "EXACT_REGEX",
        validationStatus: "CANDIDATE",
      };
      break;
    }
  }

  // 10. Tenure
  let tenureCandidate: ExtractedFieldCandidate<string | null> = {
    field: "tenureText",
    value: null,
    rawValue: null,
    confidence: null,
    confidenceStatus: baseConfidence === null ? "UNMEASURED" : "FAILED",
    sourcePage: pageNumber,
    supportingTextSnippet: null,
    validationStatus: "NOT_FOUND",
    evidenceWordIds: [],
  };
  const tenureRegex = /(?:PERIOD|TENURE|FOR\s+A\s+PERIOD\s+OF|TERM)\s*[:.\s\-]*([\d]+\s*(?:MONTHS?|YEARS?|DAYS?))/i;
  for (const line of lines) {
    const match = line.match(tenureRegex);
    if (match && match[1]) {
      const val = match[1].trim();
      const geom = resolveGeometry("tenureText", val, line, line);
      tenureCandidate = {
        field: "tenureText",
        value: val,
        rawValue: match[1],
        confidence: getWordConfidence(val),
        confidenceStatus: baseConfidence === null ? "UNMEASURED" : "MEASURED",
        sourcePage: geom.sourcePage,
        supportingTextSnippet: line,
        boundingBox: geom.boundingBox,
        normalizedBoundingBox: geom.normalizedBoundingBox,
        evidenceWordIds: geom.evidenceWordIds,
        extractionMethod: "EXACT_REGEX",
        validationStatus: "CANDIDATE",
      };
      break;
    }
  }

  // 11. Interest Rate
  let interestRateCandidate: ExtractedFieldCandidate<number | null> = {
    field: "interestRate",
    value: null,
    rawValue: null,
    confidence: null,
    confidenceStatus: baseConfidence === null ? "UNMEASURED" : "FAILED",
    sourcePage: pageNumber,
    supportingTextSnippet: null,
    validationStatus: "NOT_FOUND",
    evidenceWordIds: [],
  };
  const roiRegex = /(?:RATE|INTEREST|ROI|@)\s*[:.\s\-]*([\d]+(?:\.[\d]+)?)\s*%/i;
  for (const line of lines) {
    const match = line.match(roiRegex);
    if (match && match[1]) {
      const parsedRate = parseFloat(match[1]);
      if (!isNaN(parsedRate) && parsedRate > 0 && parsedRate <= 20) {
        const geom = resolveGeometry("interestRate", parsedRate, match[1], line);
        interestRateCandidate = {
          field: "interestRate",
          value: parsedRate,
          rawValue: match[1],
          confidence: getWordConfidence(match[1]),
          confidenceStatus: baseConfidence === null ? "UNMEASURED" : "MEASURED",
          sourcePage: geom.sourcePage,
          supportingTextSnippet: line,
          boundingBox: geom.boundingBox,
          normalizedBoundingBox: geom.normalizedBoundingBox,
          evidenceWordIds: geom.evidenceWordIds,
          extractionMethod: "EXACT_REGEX",
          validationStatus: "CANDIDATE",
        };
        break;
      }
    }
  }

  // 12. Lien Endorsement Text
  let lienCandidate: ExtractedFieldCandidate<string | null> = {
    field: "lienEndorsementText",
    value: null,
    rawValue: null,
    confidence: null,
    confidenceStatus: baseConfidence === null ? "UNMEASURED" : "FAILED",
    sourcePage: pageNumber,
    supportingTextSnippet: null,
    validationStatus: "NOT_FOUND",
    evidenceWordIds: [],
  };
  const lienRegex = /(?:SECURITY\s+DEPOSIT\s+IN\s+FAVOUR\s+OF|IN\s+FAVOUR\s+OF|LIEN|HYPOTHECATED|PLEDGED\s+TO)\s*[:.\s\-]*([A-Za-z0-9\s.,&'()-]{4,80})/i;
  for (const line of lines) {
    const match = line.match(lienRegex);
    if (match && match[1] && match[1].trim().length >= 4) {
      const val = match[1].trim();
      const geom = resolveGeometry("lienEndorsementText", val, line, line);
      lienCandidate = {
        field: "lienEndorsementText",
        value: val,
        rawValue: match[1],
        confidence: getWordConfidence(val),
        confidenceStatus: baseConfidence === null ? "UNMEASURED" : "MEASURED",
        sourcePage: geom.sourcePage,
        supportingTextSnippet: line,
        boundingBox: geom.boundingBox,
        normalizedBoundingBox: geom.normalizedBoundingBox,
        evidenceWordIds: geom.evidenceWordIds,
        extractionMethod: "EXACT_REGEX",
        validationStatus: "CANDIDATE",
      };
      break;
    }
  }

  return {
    fdrNumber: fdrNumberCandidate,
    bankName: bankNameCandidate,
    institutionName: institutionNameCandidate,
    amount: amountCandidate,
    issueDate: issueDateCandidate,
    maturityDate: maturityDateCandidate,
    ifsc: ifscCandidate,
    branchName: branchNameCandidate,
    amountInWords: amountInWordsCandidate,
    tenureText: tenureCandidate,
    interestRate: interestRateCandidate,
    lienEndorsementText: lienCandidate,
  };
}

// ============================================================================
// 5. HIERARCHY SYNCHRONIZATION
// ============================================================================

function mapCandidateToOcrField<T>(
  cand: ExtractedFieldCandidate<T> | undefined,
  fieldName: string,
  defaultPage: number
): OcrFieldCandidate<T> {
  if (!cand || cand.value === null || cand.value === undefined) {
    return {
      field: fieldName,
      value: (cand?.value ?? null) as T,
      rawValue: cand?.rawValue || null,
      confidence: cand?.confidence ?? null,
      confidenceStatus: cand?.confidenceStatus || "UNMEASURED",
      status: (cand?.validationStatus as OcrFieldStatus) || "NOT_FOUND",
      pageNumber: cand?.sourcePage || defaultPage,
      boundingBox: cand?.boundingBox ? { ...cand.boundingBox, coordinateSpace: "RASTER_PIXEL", sourceWidth: 1000, sourceHeight: 1400 } : null,
      normalizedBoundingBox: cand?.normalizedBoundingBox || null,
      evidenceText: cand?.supportingTextSnippet || null,
      evidenceWordIds: cand?.evidenceWordIds || [],
      extractionMethod: cand?.extractionMethod || "REGEX_PATTERN_MATCH",
      validationMessages: cand?.validationMessages || [],
    };
  }

  let mappedStatus: OcrFieldStatus = "FOUND";
  if (cand.validationStatus === "AMBIGUOUS") mappedStatus = "AMBIGUOUS";
  else if (cand.validationStatus === "CONFLICT") mappedStatus = "CONFLICT";
  else if (cand.validationStatus === "INVALID_FORMAT") mappedStatus = "INVALID_FORMAT";
  else if (cand.confidence !== null && cand.confidence < 0.6) mappedStatus = "LOW_CONFIDENCE";

  return {
    field: fieldName,
    value: cand.value,
    rawValue: cand.rawValue,
    normalizedValue: cand.normalizedValue ?? cand.value,
    confidence: cand.confidence,
    confidenceStatus: cand.confidenceStatus || (cand.confidence !== null ? "MEASURED" : "UNMEASURED"),
    status: mappedStatus,
    pageNumber: cand.sourcePage || defaultPage,
    boundingBox: cand.boundingBox ? { ...cand.boundingBox, coordinateSpace: "RASTER_PIXEL", sourceWidth: 1000, sourceHeight: 1400 } : null,
    normalizedBoundingBox: cand.normalizedBoundingBox || null,
    evidenceText: cand.supportingTextSnippet,
    evidenceWordIds: cand.evidenceWordIds || [],
    extractionMethod: cand.extractionMethod || "REGEX_PATTERN_MATCH",
    validationMessages: cand.validationMessages || [],
    competingCandidates: cand.competingCandidates
      ? cand.competingCandidates.map((cc) => mapCandidateToOcrField(cc, fieldName, defaultPage))
      : undefined,
  };
}

/**
 * Synchronizes extracted candidates dictionary into canonical OcrStandardFields hierarchy.
 */
export function mapCandidatesToStandardFields(
  candidates: OcrStandardFieldCandidates,
  defaultPageNumber = 1
): OcrStandardFields {
  return {
    fdrNumber: mapCandidateToOcrField(candidates.fdrNumber, "fdrNumber", defaultPageNumber),
    bankName: mapCandidateToOcrField(candidates.bankName, "bankName", defaultPageNumber),
    branchName: mapCandidateToOcrField(candidates.branchName, "branchName", defaultPageNumber),
    ifsc: mapCandidateToOcrField(candidates.ifsc, "ifsc", defaultPageNumber),
    amount: mapCandidateToOcrField(candidates.amount, "amount", defaultPageNumber),
    amountInWords: mapCandidateToOcrField(candidates.amountInWords, "amountInWords", defaultPageNumber),
    issueDate: mapCandidateToOcrField(candidates.issueDate, "issueDate", defaultPageNumber),
    maturityDate: mapCandidateToOcrField(candidates.maturityDate, "maturityDate", defaultPageNumber),
    institutionName: mapCandidateToOcrField(candidates.institutionName, "institutionName", defaultPageNumber),
    tenureText: mapCandidateToOcrField(candidates.tenureText, "tenureText", defaultPageNumber),
    interestRate: mapCandidateToOcrField(candidates.interestRate, "interestRate", defaultPageNumber),
    lienEndorsementText: mapCandidateToOcrField(candidates.lienEndorsementText, "lienEndorsementText", defaultPageNumber),
  };
}

// ============================================================================
// 6. NON-DESTRUCTIVE DISCREPANCY VALIDATION
// ============================================================================

export interface DiscrepancyFinding {
  field: string;
  description: string;
  severity: "CRITICAL" | "HIGH" | "MEDIUM" | "LOW";
}

/**
 * Performs cross-field discrepancy checks without hardcoding arbitrary amounts or restricting to 3 banks.
 */
export function performDiscrepancyChecks(
  candidates: OcrStandardFieldCandidates
): DiscrepancyFinding[] {
  const discrepancies: DiscrepancyFinding[] = [];

  // Check 1: Chronological date validity
  if (candidates.issueDate.value && candidates.maturityDate.value) {
    const issueDateParsed = parseAndValidateDate(candidates.issueDate.value);
    const maturityDateParsed = parseAndValidateDate(candidates.maturityDate.value);

    if (
      issueDateParsed.status === "VALID" &&
      maturityDateParsed.status === "VALID" &&
      issueDateParsed.isoDate &&
      maturityDateParsed.isoDate
    ) {
      if (issueDateParsed.isoDate >= maturityDateParsed.isoDate) {
        discrepancies.push({
          field: "dates",
          description: `Chronological Inconsistency: Issue date (${issueDateParsed.isoDate}) is on or after maturity date (${maturityDateParsed.isoDate}).`,
          severity: "HIGH",
        });
      }
    } else if (issueDateParsed.status === "AMBIGUOUS" || maturityDateParsed.status === "AMBIGUOUS") {
      discrepancies.push({
        field: "dates",
        description: `Date Ambiguity: Extracted dates (${candidates.issueDate.value} / ${candidates.maturityDate.value}) contain month/day ambiguity requiring scrutiny officer verification.`,
        severity: "LOW",
      });
    }
  }

  // Check 2: Bank name vs IFSC prefix agreement
  if (candidates.bankName.value && candidates.ifsc.value) {
    const ifscPrefix = candidates.ifsc.value.slice(0, 4).toUpperCase();
    const bankUpper = candidates.bankName.value.toUpperCase();

    let expectedPrefixes: string[] | undefined;
    for (const [knownBank, prefixes] of Object.entries(BANK_IFSC_PREFIXES)) {
      if (bankUpper.includes(knownBank) || knownBank.includes(bankUpper)) {
        expectedPrefixes = prefixes;
        break;
      }
    }

    if (expectedPrefixes && !expectedPrefixes.includes(ifscPrefix)) {
      discrepancies.push({
        field: "ifsc",
        description: `Bank Mismatch: Bank identified as '${candidates.bankName.value}' expects IFSC prefix [${expectedPrefixes.join(", ")}] but extracted IFSC is '${candidates.ifsc.value}' (${ifscPrefix}).`,
        severity: "HIGH",
      });
    }
  }

  // Check 3: Figures vs Words independent discrepancy detection
  if (candidates.amount.value && candidates.amountInWords?.value) {
    const parsedAmountFromWords = parseIndianCurrencyWords(candidates.amountInWords.value);
    const amountVal = candidates.amount.value;

    if (parsedAmountFromWords !== null && parsedAmountFromWords > 0) {
      if (Math.abs(parsedAmountFromWords - amountVal) > 1) {
        discrepancies.push({
          field: "amount",
          description: `Discrepancy: Amount in figures (₹${amountVal.toLocaleString("en-IN")}) differs from amount in words ('${candidates.amountInWords.value}', parsed as ₹${parsedAmountFromWords.toLocaleString("en-IN")}).`,
          severity: "CRITICAL",
        });
      }
    }
  }

  return discrepancies;
}
