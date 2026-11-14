/**
 * FDR Guardian AI — OCR Structural Representation & Hierarchy Builder
 * Problem Statement: SIH 2026 — SIH26265
 * Stage C: Complete Word-Level OCR and Structural Extraction
 *
 * Capabilities:
 * - Deterministic transformation of raw Tesseract.js WASM recognition data and
 *   native PDF word tokens into the canonical Stage B hierarchy:
 *     OcrDocumentResult -> OcrPage[] -> OcrBlock[] -> OcrLine[] -> OcrWord[]
 * - Zero fabrication: Missing bounding boxes or confidence values remain strictly undefined/null.
 * - Exact text preservation with separate whitespace/Unicode normalization.
 * - Deterministic, collision-free ID generation for pages, blocks, lines, and words.
 * - Explicit structural inference provenance tracking.
 * - Strict error classification and safe failure construction (no placeholder text, no fake 85.0 confidence).
 */

import {
  type OcrDocumentResult,
  type OcrPage,
  type OcrBlock,
  type OcrLine,
  type OcrWord,
  type OcrBoundingBox,
  type OcrNormalizedBoundingBox,
  type OcrBlockType,
  type OcrStructuralInference,
  type OcrQualityWarning,
  type OcrEngineError,
  type OcrErrorCode,
  type OcrProcessingMetadata,
  type OcrStandardFields,
  type OcrFieldCandidate,
  type OcrCoordinateSpace,
  normalizeBoundingBox,
  validateOcrBoundingBox,
  validateOcrNormalizedBoundingBox,
  isFiniteNumber,
} from "./types.ts";

/**
 * Deterministically constructs a stable, reproducible word ID.
 * Example: page 1, word 42 -> "p1_w0042"
 */
export function buildWordId(pageNumber: number, wordIndex: number): string {
  return `p${pageNumber}_w${wordIndex.toString().padStart(4, "0")}`;
}

/**
 * Deterministically constructs a stable line ID.
 * Example: page 1, line 5 -> "p1_l0005"
 */
export function buildLineId(pageNumber: number, lineIndex: number): string {
  return `p${pageNumber}_l${lineIndex.toString().padStart(4, "0")}`;
}

/**
 * Deterministically constructs a stable block ID.
 * Example: page 1, block 2 -> "p1_b0002"
 */
export function buildBlockId(pageNumber: number, blockIndex: number): string {
  return `p${pageNumber}_b${blockIndex.toString().padStart(4, "0")}`;
}

/**
 * Normalizes raw text separately without mutating the original recognized text:
 * - Replaces CRLF with LF
 * - Trims leading/trailing whitespace
 * - Collapses consecutive horizontal whitespace to single space
 */
export function normalizeRawText(rawText: string): string {
  if (!rawText) return "";
  return rawText
    .replace(/\r\n/g, "\n")
    .replace(/[ \t]+/g, " ")
    .trim();
}

/**
 * Maps Tesseract blocktype strings to the canonical OcrBlockType enum.
 * When uncertain, defaults strictly to "UNKNOWN" to avoid false claims of semantic structure.
 */
export function mapTesseractBlockType(tessType?: string): OcrBlockType {
  if (!tessType || typeof tessType !== "string") return "UNKNOWN";
  const upper = tessType.toUpperCase().trim();
  if (upper.includes("HEADING")) return "HEADING";
  if (upper.includes("TABLE")) return "TABLE";
  if (upper.includes("FLOWING") || upper.includes("PARAGRAPH") || upper === "PARA") return "PARAGRAPH";
  if (upper.includes("HEADER")) return "HEADER";
  if (upper.includes("FOOTER") || upper.includes("CAPTION")) return "FOOTER";
  return "UNKNOWN";
}

/**
 * Safely constructs an OcrBoundingBox and its normalized equivalent if dimensions
 * and source coordinates are finite and non-negative.
 * If coordinates are unavailable, returns undefined (NEVER fabricates zero coordinates).
 */
export function createSafeBoundingBoxes(
  rawBox: { x0?: number; y0?: number; x1?: number; y1?: number } | undefined | null,
  sourceWidth: number,
  sourceHeight: number,
  coordinateSpace: OcrCoordinateSpace
): { bbox?: OcrBoundingBox; bboxNorm?: OcrNormalizedBoundingBox } {
  if (!rawBox) return {};
  const { x0, y0, x1, y1 } = rawBox;
  if (!isFiniteNumber(x0) || !isFiniteNumber(y0) || !isFiniteNumber(x1) || !isFiniteNumber(y1)) {
    return {};
  }
  if (x1 < x0 || y1 < y0 || sourceWidth <= 0 || sourceHeight <= 0) {
    return {};
  }

  const bbox: OcrBoundingBox = {
    x0: Math.round(x0),
    y0: Math.round(y0),
    x1: Math.round(x1),
    y1: Math.round(y1),
    coordinateSpace,
    sourceWidth,
    sourceHeight,
  };

  const validation = validateOcrBoundingBox(bbox);
  if (!validation.isValid) return {};

  const bboxNorm = normalizeBoundingBox(bbox);
  return { bbox, bboxNorm };
}

/**
 * Computes the minimal enclosing bounding box covering an array of constituent boxes.
 * Strictly adheres to the enclosing-rectangle rule using actual source coordinates:
 * - left (x0)   = minimum child left coordinate
 * - top (y0)    = minimum child top coordinate
 * - right (x1)  = maximum child right coordinate
 * - bottom (y1) = maximum child bottom coordinate
 *
 * Enforces coordinate-space consistency (e.g. RASTER_PIXEL vs PDF_POINT).
 * Rejects invalid, inverted, or incompatible boxes. Never invents missing coordinates.
 */
export function computeEnclosingBoundingBox(
  boxes: Array<OcrBoundingBox | undefined>,
  sourceWidth: number,
  sourceHeight: number,
  coordinateSpace: OcrCoordinateSpace
): { bbox?: OcrBoundingBox; bboxNorm?: OcrNormalizedBoundingBox } {
  if (sourceWidth <= 0 || sourceHeight <= 0) return {};

  const valid = boxes.filter((b): b is OcrBoundingBox => {
    if (!b) return false;
    // Strictly reject coordinate-space mismatches
    if (b.coordinateSpace !== coordinateSpace) return false;
    // Strictly validate geometry (non-inverted, finite numbers, positive source dims)
    const v = validateOcrBoundingBox(b);
    return v.isValid;
  });
  if (valid.length === 0) return {};

  const x0 = Math.min(...valid.map((b) => b.x0));
  const y0 = Math.min(...valid.map((b) => b.y0));
  const x1 = Math.max(...valid.map((b) => b.x1));
  const y1 = Math.max(...valid.map((b) => b.y1));

  return createSafeBoundingBoxes({ x0, y0, x1, y1 }, sourceWidth, sourceHeight, coordinateSpace);
}

/**
 * Initializes the 12 statutory FDR field candidates in the default NOT_FOUND status.
 * Prevents inventing values, defaults, or premature candidate assignments.
 */
export function buildEmptyStandardFields(pageNumber = 1): OcrStandardFields {
  const emptyCandidate = <T>(field: string): OcrFieldCandidate<T> => ({
    field,
    value: null as unknown as T,
    rawValue: null,
    confidence: null,
    status: "NOT_FOUND",
    pageNumber,
    evidenceText: null,
    evidenceWordIds: [],
    extractionMethod: "NONE",
    validationMessages: [],
  });

  return {
    fdrNumber: emptyCandidate("fdrNumber"),
    bankName: emptyCandidate("bankName"),
    branchName: emptyCandidate("branchName"),
    ifsc: emptyCandidate("ifsc"),
    amount: emptyCandidate("amount"),
    amountInWords: emptyCandidate("amountInWords"),
    issueDate: emptyCandidate("issueDate"),
    maturityDate: emptyCandidate("maturityDate"),
    institutionName: emptyCandidate("institutionName"),
    tenureText: emptyCandidate("tenureText"),
    interestRate: emptyCandidate("interestRate"),
    lienEndorsementText: emptyCandidate("lienEndorsementText"),
  };
}

/**
 * Parameters for building an OcrPage from Tesseract recognition output.
 */
export interface BuildPageFromTesseractParams {
  pageNumber?: number;
  pageWidth: number;
  pageHeight: number;
  rotation?: number;
  tesseractData: BuildTesseractHierarchyParams["tesseractData"];
  language?: string;
  fallbackReason?: string;
}

/**
 * Builds an OcrPage from Tesseract.js WASM recognition data.
 */
export function buildPageFromTesseract(params: BuildPageFromTesseractParams): OcrPage {
  const {
    pageNumber = 1,
    pageWidth,
    pageHeight,
    rotation = 0,
    tesseractData,
    language = "eng",
    fallbackReason,
  } = params;

  const rawFullText = tesseractData.text || "";
  const pageWords: OcrWord[] = [];
  const pageLines: OcrLine[] = [];
  const pageBlocks: OcrBlock[] = [];
  const warnings: OcrQualityWarning[] = [];

  let globalWordIndex = 0;
  let globalLineIndex = 0;
  let globalBlockIndex = 0;

  const rawBlocks = Array.isArray(tesseractData.blocks) ? tesseractData.blocks : [];

  for (const rawBlock of rawBlocks) {
    globalBlockIndex++;
    const blockId = buildBlockId(pageNumber, globalBlockIndex);
    const blockType = mapTesseractBlockType(rawBlock.blocktype);
    const blockLines: OcrLine[] = [];

    const rawParagraphs = Array.isArray(rawBlock.paragraphs) ? rawBlock.paragraphs : [];
    for (const rawPara of rawParagraphs) {
      const rawLines = Array.isArray(rawPara.lines) ? rawPara.lines : [];
      for (const rawLine of rawLines) {
        globalLineIndex++;
        const lineId = buildLineId(pageNumber, globalLineIndex);
        const lineWords: OcrWord[] = [];

        const rawWords = Array.isArray(rawLine.words) ? rawLine.words : [];
        for (const rawWord of rawWords) {
          const rawWordText = rawWord.text || "";
          if (rawWordText.length === 0) continue;

          globalWordIndex++;
          const wordId = buildWordId(pageNumber, globalWordIndex);

          // Confidence: nullable if engine supplies NaN, non-finite, or null
          const rawConf = rawWord.confidence;
          const wordConfidence =
            isFiniteNumber(rawConf) && !isNaN(rawConf) ? Math.round(rawConf * 100) / 100 : null;

          const { bbox: wordBbox, bboxNorm: wordBboxNorm } = createSafeBoundingBoxes(
            rawWord.bbox,
            pageWidth,
            pageHeight,
            "RASTER_PIXEL"
          );

          const word: OcrWord = {
            id: wordId,
            text: rawWordText,
            normalizedText: normalizeRawText(rawWordText),
            pageNumber,
            readingOrder: globalWordIndex - 1,
            bbox: wordBbox,
            bboxNorm: wordBboxNorm,
            confidence: wordConfidence,
            lineId,
            blockId,
            recognitionSource: "RASTER_OCR",
            language,
          };

          lineWords.push(word);
          pageWords.push(word);
        }

        // Line-level confidence: mean of constituent words with valid confidence
        const wordsWithConf = lineWords.filter((w) => w.confidence !== null);
        const lineConfidence =
          wordsWithConf.length > 0
            ? Math.round(
                (wordsWithConf.reduce((acc, w) => acc + (w.confidence as number), 0) / wordsWithConf.length) * 100
              ) / 100
            : null;

        const { bbox: lineBbox, bboxNorm: lineBboxNorm } =
          createSafeBoundingBoxes(rawLine.bbox, pageWidth, pageHeight, "RASTER_PIXEL").bbox
            ? createSafeBoundingBoxes(rawLine.bbox, pageWidth, pageHeight, "RASTER_PIXEL")
            : computeEnclosingBoundingBox(
                lineWords.map((w) => w.bbox),
                pageWidth,
                pageHeight,
                "RASTER_PIXEL"
              );

        const line: OcrLine = {
          id: lineId,
          pageNumber,
          blockId,
          readingOrder: globalLineIndex - 1,
          text: rawLine.text ? rawLine.text.trim() : lineWords.map((w) => w.text).join(" "),
          words: lineWords,
          bbox: lineBbox,
          bboxNorm: lineBboxNorm,
          confidence: lineConfidence,
        };

        blockLines.push(line);
        pageLines.push(line);
      }
    }

    // Block-level confidence: mean across lines
    const linesWithConf = blockLines.filter((l) => l.confidence !== null);
    const blockConfidence =
      linesWithConf.length > 0
        ? Math.round(
            (linesWithConf.reduce((acc, l) => acc + (l.confidence as number), 0) / linesWithConf.length) * 100
          ) / 100
        : null;

    const { bbox: blockBbox, bboxNorm: blockBboxNorm } =
      createSafeBoundingBoxes(rawBlock.bbox, pageWidth, pageHeight, "RASTER_PIXEL").bbox
        ? createSafeBoundingBoxes(rawBlock.bbox, pageWidth, pageHeight, "RASTER_PIXEL")
        : computeEnclosingBoundingBox(
            blockLines.map((l) => l.bbox),
            pageWidth,
            pageHeight,
            "RASTER_PIXEL"
          );

    const structuralInference: OcrStructuralInference = {
      inferredBy: "TESSERACT_WASM_LAYOUT",
      confidence: blockConfidence !== null ? blockConfidence / 100 : null,
      isEstimated: blockType === "UNKNOWN",
      details: `Mapped from engine blocktype '${rawBlock.blocktype || "undefined"}'`,
    };

    const block: OcrBlock = {
      id: blockId,
      pageNumber,
      blockType,
      readingOrder: globalBlockIndex - 1,
      text: rawBlock.text ? rawBlock.text.trim() : blockLines.map((l) => l.text).join("\n"),
      lines: blockLines,
      bbox: blockBbox,
      bboxNorm: blockBboxNorm,
      confidence: blockConfidence,
      structuralInference,
    };

    pageBlocks.push(block);
  }

  // Scan quality warning checks
  if (pageWords.length < 5 && rawFullText.trim().length > 0) {
    warnings.push({
      code: "SPARSE_TEXT",
      message: `Sparse word yield: recognized only ${pageWords.length} words on page ${pageNumber}.`,
      severity: "WARNING",
      pageNumber,
    });
  }

  const wordsWithConfAll = pageWords.filter((w) => w.confidence !== null);
  const meanWordConfidence =
    wordsWithConfAll.length > 0
      ? wordsWithConfAll.reduce((acc, w) => acc + (w.confidence as number), 0) / wordsWithConfAll.length
      : 0;

  if (wordsWithConfAll.length > 0 && meanWordConfidence < 60) {
    warnings.push({
      code: "LOW_MEAN_CONFIDENCE",
      message: `Mean OCR recognition confidence (${meanWordConfidence.toFixed(1)}%) is below statutory threshold (60%).`,
      severity: "WARNING",
      pageNumber,
    });
  }

  return {
    pageIndex: pageNumber - 1,
    pageNumber,
    width: pageWidth,
    height: pageHeight,
    coordinateSpace: "RASTER_PIXEL",
    rotation,
    isDigital: false,
    hasRasterOcr: true,
    fullText: rawFullText,
    readingOrder: pageNumber - 1,
    blocks: pageBlocks,
    lines: pageLines,
    words: pageWords,
    qualityWarnings: warnings,
    fallbackReason,
    status: "COMPLETED",
  };
}

/**
 * Parameters for building an OcrDocumentResult from Tesseract recognition output.
 */
export interface BuildTesseractHierarchyParams {
  documentId: string;
  tesseractData: {
    text?: string;
    confidence?: number;
    blocks?: Array<{
      text?: string;
      confidence?: number;
      bbox?: { x0: number; y0: number; x1: number; y1: number };
      blocktype?: string;
      paragraphs?: Array<{
        text?: string;
        confidence?: number;
        bbox?: { x0: number; y0: number; x1: number; y1: number };
        lines?: Array<{
          text?: string;
          confidence?: number;
          bbox?: { x0: number; y0: number; x1: number; y1: number };
          words?: Array<{
            text?: string;
            confidence?: number;
            bbox?: { x0: number; y0: number; x1: number; y1: number };
            font_name?: string;
          }>;
        }>;
      }>;
    }> | null;
  };
  pageNumber?: number;
  imageWidth: number;
  imageHeight: number;
  mimeType?: string;
  fileSha256?: string;
  engineName?: string;
  engineVersion?: string;
  durationMs?: number;
  language?: string;
}

/**
 * Transforms raw Tesseract.js WASM recognition data into the canonical OcrDocumentResult hierarchy.
 */
export function buildHierarchyFromTesseract(params: BuildTesseractHierarchyParams): OcrDocumentResult {
  const {
    documentId,
    tesseractData,
    pageNumber = 1,
    imageWidth,
    imageHeight,
    mimeType = "image/png",
    fileSha256,
    engineName = "Tesseract.js (WASM Core)",
    engineVersion = "7.0.0",
    durationMs = 0,
    language = "eng",
  } = params;

  const page = buildPageFromTesseract({
    pageNumber,
    pageWidth: imageWidth,
    pageHeight: imageHeight,
    rotation: 0,
    tesseractData,
    language,
  });

  return buildMultiPageHybridDocumentResult({
    documentId,
    pageCount: 1,
    pages: [page],
    mimeType,
    fileSha256,
    durationMs,
    engineName,
    engineVersion,
    languageConfig: language,
  });
}

/**
 * Parameters for building an OcrPage from native PDF word tokens.
 */
export interface BuildPageFromNativeWordsParams {
  pageNumber?: number;
  pageWidth: number;
  pageHeight: number;
  rotation?: number;
  nativeWords: Array<{
    text: string;
    bbox: { x0: number; y0: number; x1: number; y1: number };
    page?: number;
    source?: "NATIVE_PDF_TEXT";
  }>;
  coordinateSpace?: OcrCoordinateSpace;
}

/**
 * Builds an OcrPage from native PDF vector word tokens.
 * Supports horizontal clustering (0° / 180°) and vertical column clustering (90° / 270°).
 */
export function buildPageFromNativeWords(params: BuildPageFromNativeWordsParams): OcrPage {
  const {
    pageNumber = 1,
    pageWidth,
    pageHeight,
    rotation = 0,
    nativeWords,
    coordinateSpace = "RASTER_PIXEL",
  } = params;

  const canonicalPageWords: OcrWord[] = [];
  const warnings: OcrQualityWarning[] = [];

  // Filter words that belong to this page
  const pWords = nativeWords.filter((w) => !w.page || w.page === pageNumber);

  pWords.forEach((pw, idx) => {
    const wordId = buildWordId(pageNumber, idx + 1);
    const { bbox, bboxNorm } = createSafeBoundingBoxes(
      pw.bbox,
      pageWidth,
      pageHeight,
      coordinateSpace
    );

    const word: OcrWord = {
      id: wordId,
      text: pw.text,
      normalizedText: normalizeRawText(pw.text),
      pageNumber,
      readingOrder: idx,
      bbox,
      bboxNorm,
      confidence: null, // Strictly null: unmeasured optical confidence for born-digital font glyphs
      recognitionSource: "NATIVE_PDF_TEXT",
    };

    canonicalPageWords.push(word);
  });

  const lines: OcrLine[] = [];
  const isVertical = rotation === 90 || rotation === 270;

  if (canonicalPageWords.length > 0) {
    // Sort words: for 90/270 rotated viewports, sort by X first then Y; otherwise by Y first then X
    const sorted = [...canonicalPageWords].sort((a, b) => {
      if (isVertical) {
        const aX = a.bbox?.x0 ?? 0;
        const bX = b.bbox?.x0 ?? 0;
        if (Math.abs(aX - bX) > 8) return aX - bX;
        return (a.bbox?.y0 ?? 0) - (b.bbox?.y0 ?? 0);
      } else {
        const aY = a.bbox?.y0 ?? 0;
        const bY = b.bbox?.y0 ?? 0;
        if (Math.abs(aY - bY) > 8) return aY - bY;
        return (a.bbox?.x0 ?? 0) - (b.bbox?.x0 ?? 0);
      }
    });

    let currentLineWords: OcrWord[] = [];
    let currentLineMajorCoord: number | null = null;
    let lineIdx = 0;

    for (const w of sorted) {
      const wMajorCoord = isVertical ? (w.bbox?.x0 ?? 0) : (w.bbox?.y0 ?? 0);
      if (currentLineMajorCoord === null || Math.abs(wMajorCoord - currentLineMajorCoord) <= 8) {
        currentLineWords.push(w);
        currentLineMajorCoord = currentLineMajorCoord === null ? wMajorCoord : currentLineMajorCoord;
      } else {
        lineIdx++;
        const lineId = buildLineId(pageNumber, lineIdx);
        const { bbox: lBbox, bboxNorm: lBboxNorm } = computeEnclosingBoundingBox(
          currentLineWords.map((cw) => cw.bbox),
          pageWidth,
          pageHeight,
          coordinateSpace
        );
        currentLineWords.forEach((cw) => (cw.lineId = lineId));

        lines.push({
          id: lineId,
          pageNumber,
          readingOrder: lineIdx - 1,
          text: currentLineWords.map((cw) => cw.text).join(" "),
          words: currentLineWords,
          bbox: lBbox,
          bboxNorm: lBboxNorm,
          confidence: null, // Strictly null: born-digital font runs have unmeasured optical confidence
        });

        currentLineWords = [w];
        currentLineMajorCoord = wMajorCoord;
      }
    }

    if (currentLineWords.length > 0) {
      lineIdx++;
      const lineId = buildLineId(pageNumber, lineIdx);
      const { bbox: lBbox, bboxNorm: lBboxNorm } = computeEnclosingBoundingBox(
        currentLineWords.map((cw) => cw.bbox),
        pageWidth,
        pageHeight,
        coordinateSpace
      );
      currentLineWords.forEach((cw) => (cw.lineId = lineId));

      lines.push({
        id: lineId,
        pageNumber,
        readingOrder: lineIdx - 1,
        text: currentLineWords.map((cw) => cw.text).join(" "),
        words: currentLineWords,
        bbox: lBbox,
        bboxNorm: lBboxNorm,
        confidence: null, // Strictly null: born-digital font runs have unmeasured optical confidence
      });
    }
  }

  const blocks: OcrBlock[] = [];
  if (lines.length > 0) {
    const blockId = buildBlockId(pageNumber, 1);
    lines.forEach((l) => (l.blockId = blockId));
    canonicalPageWords.forEach((w) => (w.blockId = blockId));

    const { bbox: bBbox, bboxNorm: bBboxNorm } = computeEnclosingBoundingBox(
      lines.map((l) => l.bbox),
      pageWidth,
      pageHeight,
      coordinateSpace
    );

    blocks.push({
      id: blockId,
      pageNumber,
      blockType: "PARAGRAPH",
      readingOrder: 0,
      text: lines.map((l) => l.text).join("\n"),
      lines,
      bbox: bBbox,
      bboxNorm: bBboxNorm,
      confidence: null, // Strictly null: born-digital text blocks have unmeasured optical confidence
      structuralInference: {
        inferredBy: "NATIVE_PDF_LINE_CLUSTERING",
        confidence: null,
        isEstimated: true,
        details: isVertical
          ? "Geometric vertical column clustering for rotated 90/270 page"
          : "Geometric horizontal clustering from digital PDF font glyph runs",
      },
    });
  }

  if (rotation !== 0) {
    warnings.push({
      code: "ROTATED_CONTENT",
      message: `Page ${pageNumber} has rotation of ${rotation} degrees.`,
      severity: "INFO",
      pageNumber,
    });
  }

  return {
    pageIndex: pageNumber - 1,
    pageNumber,
    width: pageWidth,
    height: pageHeight,
    coordinateSpace,
    rotation,
    isDigital: true,
    hasRasterOcr: false,
    fullText: lines.map((l) => l.text).join("\n"),
    readingOrder: pageNumber - 1,
    blocks,
    lines,
    words: canonicalPageWords,
    qualityWarnings: warnings,
    status: "COMPLETED",
  };
}

/**
 * Parameters for building a hybrid OcrPage combining native text tokens with raster OCR.
 */
export interface BuildHybridPageParams {
  pageNumber?: number;
  pageWidth: number;
  pageHeight: number;
  rotation?: number;
  nativeWords: Array<{
    text: string;
    bbox: { x0: number; y0: number; x1: number; y1: number };
    page?: number;
    source?: "NATIVE_PDF_TEXT";
  }>;
  tesseractData: BuildTesseractHierarchyParams["tesseractData"];
  language?: string;
  fallbackReason?: string;
}

/**
 * Computes Levenshtein edit distance between two strings.
 */
function computeLevenshteinDistance(a: string, b: string): number {
  if (a === b) return 0;
  if (!a) return b.length;
  if (!b) return a.length;
  if (Math.abs(a.length - b.length) > 2) return Math.abs(a.length - b.length);

  const m = a.length;
  const n = b.length;
  const prevRow = new Array(n + 1);
  const currRow = new Array(n + 1);

  for (let j = 0; j <= n; j++) prevRow[j] = j;

  for (let i = 1; i <= m; i++) {
    currRow[0] = i;
    const aChar = a[i - 1];
    for (let j = 1; j <= n; j++) {
      const cost = aChar === b[j - 1] ? 0 : 1;
      currRow[j] = Math.min(
        prevRow[j] + 1,       // deletion
        currRow[j - 1] + 1,   // insertion
        prevRow[j - 1] + cost // substitution
      );
    }
    for (let j = 0; j <= n; j++) prevRow[j] = currRow[j];
  }

  return prevRow[n];
}

/**
 * Computes Intersection over Union (IoU) of two bounding boxes.
 */
function computeBoxIoU(
  b1: { x0: number; y0: number; x1: number; y1: number },
  b2: { x0: number; y0: number; x1: number; y1: number }
): number {
  const xOverlap = Math.max(0, Math.min(b1.x1, b2.x1) - Math.max(b1.x0, b2.x0));
  const yOverlap = Math.max(0, Math.min(b1.y1, b2.y1) - Math.max(b1.y0, b2.y0));
  const intersection = xOverlap * yOverlap;
  if (intersection <= 0) return 0;

  const area1 = Math.max(0, b1.x1 - b1.x0) * Math.max(0, b1.y1 - b1.y0);
  const area2 = Math.max(0, b2.x1 - b2.x0) * Math.max(0, b2.y1 - b2.y0);
  const union = area1 + area2 - intersection;
  return union > 0 ? intersection / union : 0;
}

/**
 * Scale-invariant proximity check between OCR word bounding box and native word bounding box.
 * Tolerates font rendering shifts across DPIs while strictly prohibiting merging of distinct adjacent words.
 */
function areBoxesSpatiallyCoincident(
  bOcr: { x0: number; y0: number; x1: number; y1: number },
  bNat: { x0: number; y0: number; x1: number; y1: number },
  pageWidth: number,
  pageHeight: number
): boolean {
  const iou = computeBoxIoU(bOcr, bNat);
  if (iou >= 0.15) return true;

  // Normalized coordinate distance:
  // Tolerance is scale-invariant relative to page dimensions
  const cOcrX = (bOcr.x0 + bOcr.x1) / 2;
  const cOcrY = (bOcr.y0 + bOcr.y1) / 2;
  const cNatX = (bNat.x0 + bNat.x1) / 2;
  const cNatY = (bNat.y0 + bNat.y1) / 2;

  const normDx = Math.abs(cOcrX - cNatX) / Math.max(1, pageWidth);
  const normDy = Math.abs(cOcrY - cNatY) / Math.max(1, pageHeight);

  // Line height tolerance is tight: <= 2.5% of page height
  // Word center tolerance is <= 4.0% of page width
  return normDx <= 0.04 && normDy <= 0.025;
}

/**
 * Builds a hybrid OcrPage by combining native digital text tokens with raster OCR results,
 * strictly deduplicating overlapping words to prevent double counting.
 */
export function buildHybridPage(params: BuildHybridPageParams): OcrPage {
  const {
    pageNumber = 1,
    pageWidth,
    pageHeight,
    rotation = 0,
    nativeWords,
    tesseractData,
    language = "eng",
    fallbackReason = "Sparse native text supplemented by raster OCR",
  } = params;

  // First generate base OCR page from Tesseract
  const ocrPage = buildPageFromTesseract({
    pageNumber,
    pageWidth,
    pageHeight,
    rotation,
    tesseractData,
    language,
    fallbackReason,
  });

  const pNativeWords = nativeWords.filter((w) => !w.page || w.page === pageNumber);
  const matchedNativeIndices = new Set<number>();

  // Deduplication: Match OCR words with native words by normalized text and scale-invariant spatial proximity
  for (const ocrWord of ocrPage.words) {
    const ocrNorm = normalizeRawText(ocrWord.text).toLowerCase();
    if (!ocrNorm) continue;

    for (let i = 0; i < pNativeWords.length; i++) {
      if (matchedNativeIndices.has(i)) continue;
      const nw = pNativeWords[i];
      const nwNorm = normalizeRawText(nw.text).toLowerCase();

      // Strict text matching:
      // 1. Exact match (case and punctuation normalized)
      // 2. Single-character edit distance for substantive tokens (>= 4 characters)
      // CRITICAL: NEVER use substring 'includes()' which erroneously merges distinct words
      // like 'BANK' vs 'BANKING', 'IN' vs 'INDIA', or 'NO' vs 'NOT'.
      let textMatches = nwNorm === ocrNorm;
      if (!textMatches && nwNorm.length >= 4 && ocrNorm.length >= 4 && Math.abs(nwNorm.length - ocrNorm.length) <= 1) {
        textMatches = computeLevenshteinDistance(nwNorm, ocrNorm) <= 1;
      }
      if (!textMatches) continue;

      let spatiallyCoincident = false;
      if (ocrWord.bbox && nw.bbox) {
        spatiallyCoincident = areBoxesSpatiallyCoincident(ocrWord.bbox, nw.bbox, pageWidth, pageHeight);
      } else {
        spatiallyCoincident = nwNorm === ocrNorm;
      }

      if (spatiallyCoincident) {
        // Upgrade OCR word in-place with native digital text while recording native provenance
        ocrWord.text = nw.text;
        ocrWord.normalizedText = normalizeRawText(nw.text);
        ocrWord.confidence = null; // Unmeasured: digital vector glyphs have no optical recognition certainty
        ocrWord.recognitionSource = "NATIVE_PDF_TEXT";
        matchedNativeIndices.add(i);
        break;
      }
    }
  }

  // Any unmatched native words (missed by OCR or uncertain match) are appended safely with native provenance
  const unmatchedNative = pNativeWords.filter((_, idx) => !matchedNativeIndices.has(idx));
  if (unmatchedNative.length > 0) {
    let wordIdx = ocrPage.words.length;
    for (const nw of unmatchedNative) {
      wordIdx++;
      const wordId = buildWordId(pageNumber, wordIdx);
      const { bbox, bboxNorm } = createSafeBoundingBoxes(
        nw.bbox,
        pageWidth,
        pageHeight,
        "RASTER_PIXEL"
      );
      const newWord: OcrWord = {
        id: wordId,
        text: nw.text,
        normalizedText: normalizeRawText(nw.text),
        pageNumber,
        readingOrder: wordIdx - 1,
        bbox,
        bboxNorm,
        confidence: null, // Strictly null: unmeasured optical confidence
        recognitionSource: "NATIVE_PDF_TEXT",
      };
      ocrPage.words.push(newWord);
    }
  }

  ocrPage.isDigital = true;
  ocrPage.hasRasterOcr = true;

  if (!ocrPage.qualityWarnings) {
    ocrPage.qualityWarnings = [];
  }
  ocrPage.qualityWarnings.push({
    code: "SPARSE_TEXT",
    message: `Page ${pageNumber} contained sparse native text (${pNativeWords.length} tokens); supplemented by raster OCR.`,
    severity: "INFO",
    pageNumber,
  });

  return ocrPage;
}

/**
 * Parameters for building a failed OcrPage structure with isolated error representation.
 */
export interface BuildFailedPageParams {
  pageNumber: number;
  pageWidth?: number;
  pageHeight?: number;
  rotation?: number;
  coordinateSpace?: OcrCoordinateSpace;
  error: OcrEngineError;
}

/**
 * Builds an OcrPage representing an isolated per-page failure.
 * Strictly guarantees zero fabricated text and zero fabricated confidence.
 */
export function buildFailedPage(params: BuildFailedPageParams): OcrPage {
  const {
    pageNumber,
    pageWidth = 595,
    pageHeight = 842,
    rotation = 0,
    coordinateSpace = "RASTER_PIXEL",
    error,
  } = params;

  return {
    pageIndex: pageNumber - 1,
    pageNumber,
    width: pageWidth,
    height: pageHeight,
    coordinateSpace,
    rotation,
    isDigital: false,
    hasRasterOcr: false,
    fullText: "", // Strictly empty on failure; NEVER placeholder text
    readingOrder: pageNumber - 1,
    blocks: [],
    lines: [],
    words: [],
    qualityWarnings: [
      {
        code: "PAGE_OCR_FAILED",
        message: `Page ${pageNumber} OCR failed: ${error.message}`,
        severity: "WARNING",
        pageNumber,
      },
    ],
    status: "FAILED",
    error,
  };
}

/**
 * Parameters for building a multi-page hybrid OcrDocumentResult.
 */
export interface BuildMultiPageHybridDocumentResultParams {
  documentId: string;
  pages: OcrPage[];
  pageCount?: number;
  mimeType?: string;
  fileSha256?: string;
  durationMs?: number;
  engineName?: string;
  engineVersion?: string;
  languageConfig?: string;
  pageLimit?: number;
  excludedPagesCount?: number;
  isTruncatedByPageLimit?: boolean;
}

/**
 * Aggregates multi-page results into the canonical top-level OcrDocumentResult.
 * Handles deterministic page ordering, hierarchy flattening, reading order assignment,
 * hybrid classification, and status determination (COMPLETED, PARTIAL, FAILED).
 */
export function buildMultiPageHybridDocumentResult(
  params: BuildMultiPageHybridDocumentResultParams
): OcrDocumentResult {
  const {
    documentId,
    pages,
    pageCount = pages.length,
    mimeType = "application/pdf",
    fileSha256,
    durationMs = 0,
    engineName = "Tesseract.js / PDFParse Hybrid Pipeline",
    engineVersion = "7.0.0",
    languageConfig = "eng",
    pageLimit,
    excludedPagesCount = 0,
    isTruncatedByPageLimit = false,
  } = params;

  // Sort pages strictly by pageNumber ascending
  const sortedPages = [...pages].sort((a, b) => a.pageNumber - b.pageNumber);
  sortedPages.forEach((p, idx) => {
    p.readingOrder = idx;
  });

  const allWords: OcrWord[] = [];
  const allLines: OcrLine[] = [];
  const allBlocks: OcrBlock[] = [];
  const allWarnings: OcrQualityWarning[] = [];

  let hasDigital = false;
  let hasRaster = false;
  let allPagesCompleted = true;
  let allPagesFailed = sortedPages.length > 0;

  for (const page of sortedPages) {
    allWords.push(...page.words);
    allLines.push(...page.lines);
    allBlocks.push(...page.blocks);
    if (page.qualityWarnings) {
      allWarnings.push(...page.qualityWarnings);
    }

    if (page.isDigital) hasDigital = true;
    if (page.hasRasterOcr) hasRaster = true;

    if (page.status === "FAILED") {
      allPagesCompleted = false;
    } else {
      allPagesFailed = false;
      if (page.status === "PARTIAL") {
        allPagesCompleted = false;
      }
    }
  }

  // Derive document-level isMixed
  const isMixed =
    (hasDigital && hasRaster) ||
    sortedPages.some((p) => p.isDigital && p.hasRasterOcr) ||
    (sortedPages.some((p) => p.isDigital) && sortedPages.some((p) => !p.isDigital));

  // Determine pipelineMode
  let pipelineMode: "NATIVE_PDF" | "RASTER_OCR" | "HYBRID_PER_PAGE" | "IMAGE_OCR" = "RASTER_OCR";
  if (mimeType.startsWith("image/")) {
    pipelineMode = "IMAGE_OCR";
  } else if (isMixed) {
    pipelineMode = "HYBRID_PER_PAGE";
  } else if (hasDigital && !hasRaster) {
    pipelineMode = "NATIVE_PDF";
  } else {
    pipelineMode = "RASTER_OCR";
  }

  // Determine status: "COMPLETED" | "PARTIAL" | "FAILED"
  let docStatus: "COMPLETED" | "PARTIAL" | "FAILED" = "COMPLETED";
  if (sortedPages.length === 0 || allPagesFailed) {
    docStatus = "FAILED";
  } else if (!allPagesCompleted || isTruncatedByPageLimit) {
    docStatus = "PARTIAL";
  }

  // Truncation warning
  if (isTruncatedByPageLimit && excludedPagesCount > 0) {
    allWarnings.push({
      code: "PAGE_LIMIT_TRUNCATED",
      message: `Document processing limit reached: processed ${sortedPages.length} pages, excluded ${excludedPagesCount} pages exceeding limit of ${pageLimit}.`,
      severity: "WARNING",
    });
  }

  if (docStatus === "PARTIAL" && !allPagesCompleted && !isTruncatedByPageLimit) {
    allWarnings.push({
      code: "PARTIAL_OCR_RESULT",
      message: "Document processing partially succeeded: one or more pages encountered isolated failures.",
      severity: "WARNING",
    });
  }

  // Concatenate full text across pages
  const fullText = sortedPages
    .map((p) => p.fullText)
    .filter((t) => t && t.trim().length > 0)
    .join("\n\n");

  const nativeTextLength = allWords
    .filter((w) => w.recognitionSource === "NATIVE_PDF_TEXT")
    .reduce((sum, w) => sum + w.text.length, 0);
  const ocrTextLength = allWords
    .filter((w) => w.recognitionSource === "RASTER_OCR")
    .reduce((sum, w) => sum + w.text.length, 0);

  const metadata: OcrProcessingMetadata = {
    engineName,
    engineVersion,
    pipelineMode,
    languageConfig,
    startedAt: new Date(Date.now() - durationMs).toISOString(),
    completedAt: new Date().toISOString(),
    durationMs,
    pageCount: sortedPages.length,
    nativeTextLength,
    ocrTextLength,
    processedPagesCount: sortedPages.length,
    excludedPagesCount,
    pageLimit,
    isMixed,
  };

  const fieldCandidates = docStatus === "FAILED" ? null : buildEmptyStandardFields(1);

  return {
    documentId,
    fileSha256,
    mimeType,
    pageCount,
    fullText,
    pages: sortedPages,
    words: allWords,
    lines: allLines,
    blocks: allBlocks,
    fieldCandidates,
    status: docStatus,
    isMixed,
    processingMetadata: metadata,
    warnings: allWarnings,
  };
}

/**
 * Transforms native PDF word tokens and extracted text into the canonical OcrDocumentResult hierarchy.
 */
export function buildHierarchyFromNativePdf(params: {
  documentId: string;
  nativeText: string;
  nativeWords: Array<{
    text: string;
    bbox: { x0: number; y0: number; x1: number; y1: number };
    page: number;
    source: "NATIVE_PDF_TEXT";
  }>;
  pageCount: number;
  pageWidth: number;
  pageHeight: number;
  mimeType?: string;
  fileSha256?: string;
  durationMs?: number;
}): OcrDocumentResult {
  const {
    documentId,
    nativeText,
    nativeWords,
    pageCount,
    pageWidth,
    pageHeight,
    mimeType = "application/pdf",
    fileSha256,
    durationMs = 0,
  } = params;

  const pages: OcrPage[] = [];

  for (let pNum = 1; pNum <= Math.max(1, pageCount); pNum++) {
    const page = buildPageFromNativeWords({
      pageNumber: pNum,
      pageWidth,
      pageHeight,
      rotation: 0,
      nativeWords: nativeWords.filter((w) => (w.page || 1) === pNum),
      coordinateSpace: "RASTER_PIXEL",
    });
    pages.push(page);
  }

  const result = buildMultiPageHybridDocumentResult({
    documentId,
    pages,
    pageCount,
    mimeType,
    fileSha256,
    durationMs,
    engineName: "PDFParse (Vector Font Extractor)",
    engineVersion: "2.4.5",
    languageConfig: "native",
  });

  if (nativeText && nativeText.trim().length > 0) {
    result.fullText = nativeText;
  }

  return result;
}

/**
 * Builds an explicit, typed failure result when OCR extraction fails or times out.
 * Strictly guarantees ZERO fabricated text and ZERO fabricated confidence (Section 6 invariant).
 */
export function buildFailedOcrResult(params: {
  documentId: string;
  mimeType: string;
  error: OcrEngineError;
  durationMs?: number;
  pageCount?: number;
  fileSha256?: string;
}): OcrDocumentResult {
  const {
    documentId,
    mimeType,
    error,
    durationMs = 0,
    pageCount = 1,
    fileSha256,
  } = params;

  const metadata: OcrProcessingMetadata = {
    engineName: "Tesseract.js (WASM Core)",
    engineVersion: "7.0.0",
    pipelineMode: "RASTER_OCR",
    languageConfig: "eng",
    startedAt: new Date(Date.now() - durationMs).toISOString(),
    completedAt: new Date().toISOString(),
    durationMs,
    pageCount,
    nativeTextLength: 0,
    ocrTextLength: 0,
  };

  return {
    documentId,
    fileSha256,
    mimeType,
    pageCount,
    fullText: "", // Strictly empty on failure; NEVER placeholder text
    pages: [],
    words: [], // Strictly empty words
    lines: [], // Strictly empty lines
    blocks: [], // Strictly empty blocks
    fieldCandidates: null, // Strictly null: no placeholder candidates for failed recognition
    status: "FAILED",
    processingMetadata: metadata,
    warnings: [],
    error,
  };
}
