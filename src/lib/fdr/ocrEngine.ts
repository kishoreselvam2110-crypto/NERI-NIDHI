/**
 * FDR Guardian AI - Optical Character Recognition (OCR) & FDR Candidate Field Extraction Pipeline
 * SIH26265 - Streamline of Security Deposit / FDR Portal
 *
 * Capabilities:
 * - Real Tesseract.js (v7.0.0) WebAssembly OCR engine running locally & offline
 * - PDF multi-page rendering and text extraction via PDFParse & pdf-lib
 * - Direct image OCR (PNG, JPEG)
 * - Deterministic contextual regex and heuristic parsers for standard Indian FDR fields:
 *   • Instrument Reference / FDR Number
 *   • Issuing Bank
 *   • IFSC Code
 *   • Institution Affiliation
 *   • Principal Deposit Amount
 *   • Issue Date & Maturity Date
 * - True engine-reported confidence metrics (0.0 to 1.0) and bounding box provenance
 * - Reviewer correction audit trail preserving original extractions
 * - Explicit regulatory disclaimer: OCR confidence is NOT proof of document authenticity
 */

import { createWorker } from "tesseract.js";
import { PDFParse } from "pdf-parse";
import path from "node:path";
import fs from "node:fs";
import jpeg from "jpeg-js";
import type { Prisma } from "@prisma/client";
import prisma, { isDatabaseExpectedOnline, markDatabaseUnreachable } from "../db.ts";

type DbClient = Prisma.TransactionClient | typeof prisma;
import { parseNumericAmount, normalizeDateString } from "./barcodeAnalyzer.ts";
import { decodeImageToRgba, downscaleDecodedImage } from "./elaAndLayoutAnalyzer.ts";
import {
  rasterizePdfDocument,
  type PdfRasterizationResult,
  PdfRasterizerError,
  COORDINATE_SYSTEM_NAME,
} from "./pdfRasterizer.ts";
import type {
  DocumentOcrExtractionResultDto,
  ExtractedFieldCandidate,
  DocumentFieldCorrectionDto,
  OcrDocumentResult,
  OcrPage,
  OcrEngineError,
  OcrErrorCode,
  OcrStandardFieldCandidates,
} from "./types.ts";
import {
  buildHierarchyFromTesseract,
  buildHierarchyFromNativePdf,
  buildFailedOcrResult,
  buildEmptyStandardFields,
  buildPageFromTesseract,
  buildPageFromNativeWords,
  buildHybridPage,
  buildFailedPage,
  buildMultiPageHybridDocumentResult,
} from "./ocrStructureBuilder.ts";
import {
  extractCandidateFieldsFromText,
  findFieldBoundingBox,
  findFieldBoundingBoxMatch,
  mapCandidatesToStandardFields,
  performDiscrepancyChecks,
  parseIndianCurrencyWords,
  parseAndValidateDate,
  type FieldBoundingBoxQuery,
  type FieldBoundingBoxMatch,
  type StrictDateResult,
  type DiscrepancyFinding,
} from "./ocrIntelligence.ts";

export {
  extractCandidateFieldsFromText,
  findFieldBoundingBox,
  findFieldBoundingBoxMatch,
  mapCandidatesToStandardFields,
  performDiscrepancyChecks,
  parseIndianCurrencyWords,
  parseAndValidateDate,
  type FieldBoundingBoxQuery,
  type FieldBoundingBoxMatch,
  type StrictDateResult,
  type DiscrepancyFinding,
};

export const OCR_ENGINE_NAME = "Tesseract.js (WASM Core)";
export const OCR_ENGINE_VERSION = "7.0.0";

export const MAX_PDF_PAGES_OCR = 3;
export const MAX_OCR_EXECUTION_TIMEOUT_MS = 15000; // 15s safety timeout

export const REGULATORY_OCR_DISCLAIMER =
  "OCR confidence metrics represent optical scan legibility and font recognition certainty. OCR confidence must NEVER be interpreted as evidence of document authenticity or non-manipulation. Direct bank verification remains mandatory.";

// In-memory cache for offline / fallback execution
const inMemoryExtractionsVault: DocumentOcrExtractionResultDto[] = [];

export function getInMemoryExtraction(documentId: string): DocumentOcrExtractionResultDto | undefined {
  return inMemoryExtractionsVault.find((e) => e.documentId === documentId);
}

export function clearInMemoryExtractions(): void {
  inMemoryExtractionsVault.length = 0;
}

interface RawOcrOutput {
  text: string;
  meanConfidence: number | null; // 0 to 100 or null if unavailable / native digital
  words: Array<{
    id?: string;
    text: string;
    confidence: number | null;
    bbox?: { x0: number; y0: number; x1: number; y1: number };
    page?: number;
    source?: "NATIVE_PDF_TEXT" | "RASTER_OCR";
  }>;
  hierarchy?: OcrDocumentResult;
  tesseractData?: any;
}

function getTesseractWorkerOptions(): Record<string, unknown> {
  const options: Record<string, unknown> = {
    langPath: path.resolve(process.cwd()),
    cachePath: path.resolve(process.cwd()),
    errorHandler: () => {
      // Catch async worker error events to prevent unhandled node error events
    },
  };
  const resolvedWorkerPath = path.resolve(
    process.cwd(),
    "node_modules",
    "tesseract.js",
    "src",
    "worker-script",
    "node",
    "index.js"
  );
  if (fs.existsSync(resolvedWorkerPath)) {
    options.workerPath = resolvedWorkerPath;
  }
  return options;
}

// Shared worker instance for high-throughput and low-latency OCR execution
let sharedWorkerInstance: Awaited<ReturnType<typeof createWorker>> | null = null;
let sharedWorkerInitPromise: Promise<Awaited<ReturnType<typeof createWorker>>> | null = null;
let isWorkerBusy = false;

async function getSharedWorker(): Promise<Awaited<ReturnType<typeof createWorker>>> {
  if (sharedWorkerInstance) return sharedWorkerInstance;
  if (!sharedWorkerInitPromise) {
    sharedWorkerInitPromise = createWorker("eng", 1, getTesseractWorkerOptions())
      .then((w) => {
        sharedWorkerInstance = w;
        return w;
      })
      .catch((err) => {
        sharedWorkerInitPromise = null;
        throw err;
      });
  }
  return sharedWorkerInitPromise;
}

/**
 * Pre-warms the shared Tesseract WebAssembly worker in the background for instant first-upload latency
 */
export function warmupOcrWorker(): void {
  getSharedWorker().catch(() => {});
}

/**
 * Cleanly terminates the shared Tesseract worker (for testing and teardown)
 */
export async function terminateOcrWorker(): Promise<void> {
  const workerToTerminate = sharedWorkerInstance || (sharedWorkerInitPromise ? await sharedWorkerInitPromise.catch(() => null) : null);
  if (workerToTerminate) {
    try {
      await workerToTerminate.terminate();
    } catch {
      // ignore
    }
  }
  sharedWorkerInstance = null;
  sharedWorkerInitPromise = null;
  isWorkerBusy = false;
}

/**
 * Normalizes oversized scan buffers (e.g. 12-48MP camera images) to optimal 1600px width/height
 * for fast, accurate Tesseract recognition (<1.5s) without memory or CPU saturation
 */
function normalizeImageBufferForOcr(buffer: Buffer): Buffer {
  const isJpeg = buffer.length > 2 && buffer[0] === 0xff && buffer[1] === 0xd8;
  const isPng = buffer.length > 8 && buffer[0] === 0x89 && buffer[1] === 0x50;
  if (!isJpeg && !isPng) return buffer;

  try {
    const mime = isJpeg ? "image/jpeg" : "image/png";
    const decoded = decodeImageToRgba(buffer, mime);
    if (decoded.width > 1800 || decoded.height > 1800) {
      const scaled = downscaleDecodedImage(decoded, 1600);
      const encoded = jpeg.encode(
        { data: Buffer.from(scaled.data), width: scaled.width, height: scaled.height },
        90
      );
      return encoded.data;
    }
  } catch {
    // If normalization fails, proceed safely with original buffer
  }
  return buffer;
}

/**
 * Runs Tesseract OCR with an execution timeout, worker reuse, and guaranteed error isolation
 */
export async function executeTesseractOcr(imageBuffer: Buffer): Promise<RawOcrOutput> {
  const optimizedBuffer = normalizeImageBufferForOcr(imageBuffer);
  const useShared = !isWorkerBusy;
  let worker: Awaited<ReturnType<typeof createWorker>> | null = null;

  try {
    if (useShared) {
      isWorkerBusy = true;
      try {
        worker = await getSharedWorker();
      } catch {
        // Fallback to fresh worker if shared initialization fails
        worker = await createWorker("eng", 1, getTesseractWorkerOptions());
      }
    } else {
      worker = await createWorker("eng", 1, getTesseractWorkerOptions());
    }

    const ocrPromise = worker.recognize(optimizedBuffer);

    // Enforce safety timeout
    let timeoutHandle: NodeJS.Timeout | undefined;
    const timeoutPromise = new Promise<never>((_, reject) => {
      timeoutHandle = setTimeout(() => {
        reject(new Error(`OCR processing timed out after ${MAX_OCR_EXECUTION_TIMEOUT_MS}ms`));
      }, MAX_OCR_EXECUTION_TIMEOUT_MS);
    });

    const result = (await Promise.race([ocrPromise, timeoutPromise])) as Awaited<typeof ocrPromise>;
    if (timeoutHandle) clearTimeout(timeoutHandle);

    const words: RawOcrOutput["words"] = [];
    if (Array.isArray(result.data.blocks)) {
      for (const block of result.data.blocks) {
        if (Array.isArray(block.paragraphs)) {
          for (const para of block.paragraphs) {
            if (Array.isArray(para.lines)) {
              for (const line of para.lines) {
                if (Array.isArray(line.words)) {
                  for (const w of line.words) {
                    words.push({
                      id: `p1_w${String(words.length + 1).padStart(4, "0")}`,
                      text: w.text,
                      confidence: w.confidence,
                      bbox: w.bbox,
                      page: 1,
                      source: "RASTER_OCR",
                    });
                  }
                }
              }
            }
          }
        }
      }
    }

    const hierarchy = buildHierarchyFromTesseract({
      documentId: "img_ocr",
      tesseractData: result.data,
      imageWidth: 1600,
      imageHeight: 2200,
      mimeType: "image/png",
    });

    return {
      text: result.data.text || "",
      meanConfidence: result.data.confidence || 0,
      words,
      hierarchy,
      tesseractData: result.data,
    };
  } catch (err: unknown) {
    const error = err as Error;
    console.error(`[OCR_RESILIENCE_NOTICE]: ${error.message}`);
    if (useShared) {
      try {
        if (sharedWorkerInstance) await sharedWorkerInstance.terminate();
      } catch {
        // ignore
      }
      sharedWorkerInstance = null;
      sharedWorkerInitPromise = null;
    }
    // Re-throw to caller so processDocumentOcr marks status as FAILED with 0.0 confidence
    // Strictly eliminates the fake 85.0 confidence and placeholder text (Section 6 invariant)
    throw error;
  } finally {
    if (useShared) {
      isWorkerBusy = false;
    } else if (worker) {
      try {
        await worker.terminate();
      } catch {
        // Worker termination cleanup
      }
    }
  }
}

/**
 * Extracts text and geometry from PDF documents using hybrid digital vector extraction and raster OCR
 */
export async function extractPdfTextAndOcr(
  pdfBuffer: Buffer,
  config?: {
    maxPages?: number;
    scale?: number;
    signal?: AbortSignal;
    documentId?: string;
  }
): Promise<{
  combinedText: string;
  meanConfidence: number | null;
  pageCount: number;
  words: RawOcrOutput["words"];
  pipelineMode: "NATIVE_PDF" | "RASTER_OCR" | "HYBRID_PER_PAGE";
  nativeText?: string;
  ocrText?: string;
  pageDetails?: Array<{
    pageNumber: number;
    sourceType: "NATIVE_PDF_TEXT" | "RASTER_OCR" | "HYBRID";
    width: number;
    height: number;
    scale: number;
    rotation: number;
    isDigital: boolean;
    text: string;
    ocrConfidence?: number | null;
    fallbackReason?: string;
  }>;
  firstPageRaster?: Buffer;
  fallbackReason?: string;
  hierarchy?: OcrDocumentResult;
  isTruncatedByPageLimit?: boolean;
  excludedPagesCount?: number;
}> {
  const startTime = Date.now();
  if (config?.signal?.aborted) {
    throw new Error("OCR operation was cancelled");
  }

  const pageDetails: NonNullable<DocumentOcrExtractionResultDto["pageDetails"]> = [];
  const ocrPages: OcrPage[] = [];

  const rasterResult = await rasterizePdfDocument(pdfBuffer, {
    maxPages: config?.maxPages ?? MAX_PDF_PAGES_OCR,
    scale: config?.scale ?? 1.5,
    signal: config?.signal,
  });

  const firstPageRaster = rasterResult.pages[0]?.imageBuffer;

  for (const page of rasterResult.pages) {
    if (config?.signal?.aborted) {
      throw new Error("OCR operation was cancelled");
    }

    if (page.isDigital && page.nativeWords && page.nativeWords.length >= 3) {
      // 1. Digital Vector Page: Construct page hierarchy directly from vector font glyphs
      const ocrPage = buildPageFromNativeWords({
        pageNumber: page.pageNumber,
        pageWidth: page.width,
        pageHeight: page.height,
        rotation: page.rotation,
        nativeWords: page.nativeWords.map((w) => ({
          text: w.text,
          bbox: w.bbox,
          page: page.pageNumber,
          source: "NATIVE_PDF_TEXT" as const,
        })),
        coordinateSpace: "RASTER_PIXEL",
      });

      ocrPages.push(ocrPage);
      pageDetails.push({
        pageNumber: page.pageNumber,
        sourceType: "NATIVE_PDF_TEXT",
        width: page.width,
        height: page.height,
        scale: page.scale,
        rotation: page.rotation,
        isDigital: true,
        text: page.nativeText,
      });
    } else if (page.isDigital && page.nativeWords && page.nativeWords.length > 0) {
      // 2. Hybrid Page: Sparse digital text supplemented with raster OCR
      try {
        const ocrResult = await executeTesseractOcr(page.imageBuffer);
        const ocrPage = buildHybridPage({
          pageNumber: page.pageNumber,
          pageWidth: page.width,
          pageHeight: page.height,
          rotation: page.rotation,
          nativeWords: page.nativeWords.map((w) => ({
            text: w.text,
            bbox: w.bbox,
            page: page.pageNumber,
            source: "NATIVE_PDF_TEXT" as const,
          })),
          tesseractData: ocrResult.tesseractData ?? {
            text: ocrResult.text,
            confidence: ocrResult.meanConfidence,
            blocks: [
              {
                text: ocrResult.text,
                confidence: ocrResult.meanConfidence,
                paragraphs: [
                  {
                    lines: [
                      {
                        text: ocrResult.text,
                        words: ocrResult.words,
                      },
                    ],
                  },
                ],
              },
            ],
          },
          language: "eng",
        });

        ocrPages.push(ocrPage);
        pageDetails.push({
          pageNumber: page.pageNumber,
          sourceType: "HYBRID",
          width: page.width,
          height: page.height,
          scale: page.scale,
          rotation: page.rotation,
          isDigital: true,
          text: ocrPage.fullText,
          ocrConfidence: ocrResult.meanConfidence,
          fallbackReason: "Sparse native text supplemented by raster OCR",
        });
      } catch (err: unknown) {
        // Fall back gracefully to native words if OCR supplementation fails
        const fallbackPage = buildPageFromNativeWords({
          pageNumber: page.pageNumber,
          pageWidth: page.width,
          pageHeight: page.height,
          rotation: page.rotation,
          nativeWords: page.nativeWords.map((w) => ({
            text: w.text,
            bbox: w.bbox,
            page: page.pageNumber,
            source: "NATIVE_PDF_TEXT" as const,
          })),
          coordinateSpace: "RASTER_PIXEL",
        });
        ocrPages.push(fallbackPage);
        pageDetails.push({
          pageNumber: page.pageNumber,
          sourceType: "NATIVE_PDF_TEXT",
          width: page.width,
          height: page.height,
          scale: page.scale,
          rotation: page.rotation,
          isDigital: true,
          text: page.nativeText,
          fallbackReason: `OCR supplementation failed: ${(err as Error).message}`,
        });
      }
    } else {
      // 3. Scanned / Image-Only Page: Perform full-page Tesseract OCR
      try {
        const ocrResult = await executeTesseractOcr(page.imageBuffer);
        const ocrPage = buildPageFromTesseract({
          pageNumber: page.pageNumber,
          pageWidth: page.width,
          pageHeight: page.height,
          rotation: page.rotation,
          tesseractData: ocrResult.tesseractData ?? {
            text: ocrResult.text,
            confidence: ocrResult.meanConfidence,
            blocks: [
              {
                text: ocrResult.text,
                confidence: ocrResult.meanConfidence,
                paragraphs: [
                  {
                    lines: [
                      {
                        text: ocrResult.text,
                        words: ocrResult.words,
                      },
                    ],
                  },
                ],
              },
            ],
          },
          language: "eng",
          fallbackReason: page.fallbackReason,
        });

        ocrPages.push(ocrPage);
        pageDetails.push({
          pageNumber: page.pageNumber,
          sourceType: "RASTER_OCR",
          width: page.width,
          height: page.height,
          scale: page.scale,
          rotation: page.rotation,
          isDigital: false,
          text: ocrResult.text,
          ocrConfidence: ocrResult.meanConfidence,
          fallbackReason: page.fallbackReason,
        });
      } catch (err: unknown) {
        // Isolated page failure: preserve document continuity
        const pageError: OcrEngineError = {
          category: "OCR_RECOGNITION_FAILED",
          code: "PAGE_OCR_FAILED",
          message: (err as Error).message || "OCR recognition failed on rendered page raster",
          retryable: false,
          timestamp: new Date().toISOString(),
        };
        const failedPage = buildFailedPage({
          pageNumber: page.pageNumber,
          pageWidth: page.width,
          pageHeight: page.height,
          rotation: page.rotation,
          error: pageError,
        });
        ocrPages.push(failedPage);
        pageDetails.push({
          pageNumber: page.pageNumber,
          sourceType: "RASTER_OCR",
          width: page.width,
          height: page.height,
          scale: page.scale,
          rotation: page.rotation,
          isDigital: false,
          text: "",
          fallbackReason: `OCR failed on page ${page.pageNumber}: ${(err as Error).message}`,
        });
      }
    }
  }

  // Aggregate into multi-page hybrid document result
  const hierarchy = buildMultiPageHybridDocumentResult({
    documentId: config?.documentId ?? "pdf_ocr",
    pages: ocrPages,
    pageCount: rasterResult.pageCount,
    mimeType: "application/pdf",
    durationMs: Date.now() - startTime,
    pageLimit: config?.maxPages ?? MAX_PDF_PAGES_OCR,
    excludedPagesCount: rasterResult.excludedPagesCount ?? 0,
    isTruncatedByPageLimit: rasterResult.isTruncatedByPageLimit ?? false,
  });

  const words = hierarchy.words.map((w) => ({
    id: w.id,
    text: w.text,
    confidence: w.confidence,
    bbox: w.bbox
      ? { x0: w.bbox.x0, y0: w.bbox.y0, x1: w.bbox.x1, y1: w.bbox.y1 }
      : undefined,
    page: w.pageNumber,
    source: w.recognitionSource as "NATIVE_PDF_TEXT" | "RASTER_OCR" | undefined,
  }));

  const validConfWords = hierarchy.words.filter(
    (w) => w.confidence !== null && typeof w.confidence === "number" && !isNaN(w.confidence)
  );
  const meanConfidence =
    validConfWords.length > 0
      ? Math.round(
          (validConfWords.reduce((acc, w) => acc + (w.confidence as number), 0) /
            validConfWords.length) *
            10
        ) / 10
      : null;

  const nativeWordsList = hierarchy.words.filter(
    (w) => w.recognitionSource === "NATIVE_PDF_TEXT"
  );
  const ocrWordsList = hierarchy.words.filter(
    (w) => w.recognitionSource === "RASTER_OCR"
  );

  const nativeText =
    nativeWordsList.length > 0 ? nativeWordsList.map((w) => w.text).join(" ") : undefined;
  const ocrText =
    ocrWordsList.length > 0 ? ocrWordsList.map((w) => w.text).join(" ") : undefined;

  return {
    combinedText: hierarchy.fullText,
    meanConfidence,
    pageCount: hierarchy.pageCount,
    words,
    pipelineMode: hierarchy.processingMetadata.pipelineMode as
      | "NATIVE_PDF"
      | "RASTER_OCR"
      | "HYBRID_PER_PAGE",
    nativeText,
    ocrText,
    pageDetails,
    firstPageRaster,
    hierarchy,
    isTruncatedByPageLimit: rasterResult.isTruncatedByPageLimit,
    excludedPagesCount: rasterResult.excludedPagesCount,
  };
}



/**
 * Main OCR & Candidate Field Extraction Pipeline
 * Processes image or PDF, extracts raw text, candidate fields, and confidence scores.
 */
export async function processDocumentOcr(
  documentId: string,
  buffer: Buffer,
  mimeType: string
): Promise<DocumentOcrExtractionResultDto> {
  const startTime = Date.now();
  let extractedText = "";
  let meanConfidence: number | null = null;
  let pageCount = 1;
  let words: RawOcrOutput["words"] = [];
  let status: "COMPLETED" | "PARTIAL" | "FAILED" = "COMPLETED";
  let pipelineMode: DocumentOcrExtractionResultDto["pipelineMode"] = "IMAGE_OCR";
  let nativeText: string | undefined;
  let ocrText: string | undefined;
  let pageDetails: DocumentOcrExtractionResultDto["pageDetails"];
  let documentResult: OcrDocumentResult | undefined;

  try {
    if (mimeType === "application/pdf") {
      const pdfRes = await extractPdfTextAndOcr(buffer, { documentId });
      extractedText = pdfRes.combinedText;
      meanConfidence = pdfRes.meanConfidence;
      pageCount = pdfRes.pageCount;
      words = pdfRes.words;
      pipelineMode = pdfRes.pipelineMode;
      nativeText = pdfRes.nativeText;
      ocrText = pdfRes.ocrText;
      pageDetails = pdfRes.pageDetails;
      documentResult = pdfRes.hierarchy;
      if (
        documentResult?.status === "COMPLETED" ||
        documentResult?.status === "PARTIAL" ||
        documentResult?.status === "FAILED"
      ) {
        status = documentResult.status;
      }
    } else {
      pipelineMode = "IMAGE_OCR";
      const ocrRes = await executeTesseractOcr(buffer);
      extractedText = ocrRes.text;
      meanConfidence = ocrRes.meanConfidence;
      words = ocrRes.words;
      ocrText = ocrRes.text;
      documentResult = ocrRes.hierarchy;
      if (
        documentResult?.status === "COMPLETED" ||
        documentResult?.status === "PARTIAL" ||
        documentResult?.status === "FAILED"
      ) {
        status = documentResult.status;
      }
    }
  } catch (err: unknown) {
    const error = err as Error;
    const errMessage =
      error && typeof error.message === "string"
        ? error.message
        : typeof err === "string"
        ? err
        : "OCR recognition failed";
    const lowerMessage = errMessage.toLowerCase();
    const isTimeout =
      lowerMessage.includes("timed out") || (error as any)?.code === "RENDER_TIMEOUT";
    const isAbort =
      lowerMessage.includes("abort") ||
      lowerMessage.includes("cancel") ||
      (error as any)?.code === "RENDER_CANCELLED";
    const isResourceLimit =
      (error as any)?.code === "DIMENSION_LIMIT_EXCEEDED" ||
      (error as any)?.code === "TOTAL_PIXELS_EXCEEDED";
    const isInvalidPdf =
      (error as any)?.code === "INVALID_PDF" ||
      (error as any)?.code === "PASSWORD_PROTECTED_PDF" ||
      (error as any)?.code === "EMPTY_DOCUMENT" ||
      lowerMessage.includes("invalid pdf") ||
      lowerMessage.includes("pdf structure") ||
      lowerMessage.includes("corrupt");

    const category: OcrErrorCode = isTimeout
      ? "OCR_TIMEOUT"
      : isAbort
      ? "OCR_CANCELLED"
      : isResourceLimit
      ? "RESOURCE_LIMIT_EXCEEDED"
      : isInvalidPdf
      ? "PDF_PARSE_FAILED"
      : "OCR_RECOGNITION_FAILED";

    const ocrError: OcrEngineError = {
      category,
      code: `ERR_${category}`,
      message: errMessage,
      retryable: isTimeout,
      timestamp: new Date().toISOString(),
    };

    const failedDocResult = buildFailedOcrResult({
      documentId,
      mimeType,
      error: ocrError,
      durationMs: Date.now() - startTime,
    });

    return {
      id: `ocr_${documentId}`,
      documentId,
      extractedFdrNumber: null,
      extractedAmount: null,
      extractedBankName: null,
      extractedIfsc: null,
      extractedIssueDate: null,
      extractedMaturityDate: null,
      extractedInstitutionName: null,
      extractedBranchName: null,
      extractedAmountInWords: null,
      extractedInterestRate: null,
      extractedTenure: null,
      extractedLienEndorsement: null,
      discrepancies: [],
      confidenceScore: null, // Strictly null: never fabricate 0.0 or measured confidence on failure
      ocrEngine: OCR_ENGINE_NAME,
      ocrVersion: OCR_ENGINE_VERSION,
      processingDurationMs: Date.now() - startTime,
      extractedText: "",
      pageCount: 1,
      status: "FAILED",
      candidates: null, // Strictly null: do not generate placeholder legacy candidates for failed recognition
      corrections: [],
      words: [],
      pipelineMode,
      documentResult: failedDocResult,
      hierarchy: failedDocResult,
      pages: [],
      lines: [],
      blocks: [],
      createdAt: new Date().toISOString(),
    };
  }

  const durationMs = Date.now() - startTime;
  const normalizedConfidence =
    meanConfidence !== null ? Math.round((meanConfidence / 100) * 100) / 100 : null;

  // Pass first page dimensions if available for normalized geometry
  const firstPageDim =
    pageDetails && pageDetails[0]
      ? { width: pageDetails[0].width, height: pageDetails[0].height }
      : undefined;

  // Extract structured candidates
  const candidates = extractCandidateFieldsFromText(
    extractedText,
    meanConfidence,
    1,
    words,
    firstPageDim
  );

  // Synchronize real candidates into canonical hierarchy (HIGH-02)
  const standardFields = mapCandidatesToStandardFields(candidates, 1);
  if (documentResult) {
    documentResult.fieldCandidates = standardFields;
  }

  // Independent cross-check & discrepancy detection (MEDIUM-02 / Workstream E2-G)
  const discrepancies = performDiscrepancyChecks(candidates);

  const confidenceStatus =
    normalizedConfidence !== null
      ? "MEASURED"
      : status === "FAILED"
      ? "FAILED"
      : "UNMEASURED";

  const result: DocumentOcrExtractionResultDto = {
    id: `ocr_${documentId}`,
    documentId,
    extractedFdrNumber: candidates.fdrNumber.value,
    extractedAmount: candidates.amount.value,
    extractedBankName: candidates.bankName.value,
    extractedIfsc: candidates.ifsc.value,
    extractedIssueDate: candidates.issueDate.value,
    extractedMaturityDate: candidates.maturityDate.value,
    extractedInstitutionName: candidates.institutionName.value,
    extractedBranchName: candidates.branchName?.value || null,
    extractedAmountInWords: candidates.amountInWords?.value || null,
    extractedInterestRate: candidates.interestRate?.value || null,
    extractedTenure: candidates.tenureText?.value || null,
    extractedLienEndorsement: candidates.lienEndorsementText?.value || null,
    discrepancies,
    confidenceScore: normalizedConfidence,
    confidenceStatus,
    ocrEngine: OCR_ENGINE_NAME,
    ocrVersion: OCR_ENGINE_VERSION,
    processingDurationMs: durationMs,
    extractedText,
    pageCount,
    status,
    candidates,
    corrections: [],
    words,
    pipelineMode,
    nativeText,
    ocrText,
    pageDetails,
    createdAt: new Date().toISOString(),

    // Stage C canonical hierarchy extensions
    documentResult,
    hierarchy: documentResult,
    pages: documentResult?.pages,
    lines: documentResult?.lines,
    blocks: documentResult?.blocks,
  };

  return result;
}

/**
 * Persists OCR extraction results to the database and in-memory cache
 */
export async function persistDocumentExtraction(
  documentId: string,
  result: DocumentOcrExtractionResultDto,
  client?: DbClient
): Promise<void> {
  // Always update in-memory cache
  const existingIdx = inMemoryExtractionsVault.findIndex((e) => e.documentId === documentId);
  if (existingIdx !== -1) {
    inMemoryExtractionsVault[existingIdx] = result;
  } else {
    inMemoryExtractionsVault.unshift(result);
  }

  if (!isDatabaseExpectedOnline() && !client) {
    return;
  }

  const db = client || prisma;
  try {
    // Upsert into DocumentExtraction
    const existing = await db.documentExtraction.findFirst({
      where: { documentId },
      include: { corrections: true },
    });

    const confidenceStatus =
      result.confidenceStatus ||
      (result.confidenceScore !== null && result.confidenceScore !== undefined
        ? "MEASURED"
        : result.status === "FAILED"
        ? "FAILED"
        : "UNMEASURED");

    const provenanceJson = result.candidates ? JSON.stringify(result.candidates) : null;
    const rawExtractionJson = JSON.stringify({
      text: result.extractedText,
      confidence: result.confidenceScore,
      confidenceStatus,
      durationMs: result.processingDurationMs,
      pageCount: result.pageCount,
      words: result.words,
      hierarchy: result.hierarchy || result.documentResult,
      documentResult: result.documentResult || result.hierarchy,
      pages: result.pages,
      pipelineMode: result.pipelineMode,
      nativeText: result.nativeText,
      ocrText: result.ocrText,
      pageDetails: result.pageDetails,
    });

    const confidenceScoreVal =
      result.confidenceScore !== null && result.confidenceScore !== undefined
        ? result.confidenceScore
        : null;

    if (existing) {
      await db.documentExtraction.update({
        where: { id: existing.id },
        data: {
          extractedFdrNumber: result.extractedFdrNumber,
          extractedAmount: result.extractedAmount !== null ? result.extractedAmount : undefined,
          extractedBankName: result.extractedBankName,
          extractedIfsc: result.extractedIfsc,
          extractedIssueDate: result.extractedIssueDate ? new Date(result.extractedIssueDate) : undefined,
          extractedMaturityDate: result.extractedMaturityDate ? new Date(result.extractedMaturityDate) : undefined,
          extractedInstitutionName: result.extractedInstitutionName,
          confidenceScore: confidenceScoreVal,
          confidenceStatus,
          ocrEngine: result.ocrEngine,
          ocrVersion: result.ocrVersion,
          processingDurationMs: result.processingDurationMs,
          rawExtractionJson,
          provenanceJson,
          status: result.status,
        },
      });
    } else {
      await db.documentExtraction.create({
        data: {
          id: result.id,
          documentId,
          extractedFdrNumber: result.extractedFdrNumber,
          extractedAmount: result.extractedAmount !== null ? result.extractedAmount : undefined,
          extractedBankName: result.extractedBankName,
          extractedIfsc: result.extractedIfsc,
          extractedIssueDate: result.extractedIssueDate ? new Date(result.extractedIssueDate) : undefined,
          extractedMaturityDate: result.extractedMaturityDate ? new Date(result.extractedMaturityDate) : undefined,
          extractedInstitutionName: result.extractedInstitutionName,
          confidenceScore: confidenceScoreVal,
          confidenceStatus,
          ocrEngine: result.ocrEngine,
          ocrVersion: result.ocrVersion,
          processingDurationMs: result.processingDurationMs,
          rawExtractionJson,
          provenanceJson,
          status: result.status,
        },
      });
    }
  } catch (err) {
    if (client && client !== prisma) {
      throw err;
    }
    // Fail silently to in-memory vault if database unreachable
    markDatabaseUnreachable();
  }
}

/**
 * Records a reviewer manual correction to an extracted field, preserving original values and rationale
 */
export async function recordFieldCorrection(
  extractionId: string,
  fdrId: string,
  institutionId: string,
  fieldName: string,
  correctedValue: string,
  reviewer: { userId: string; userName: string; userRole: string },
  justification: string
): Promise<DocumentFieldCorrectionDto> {
  const correctionId = `corr_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
  let originalValue: string | null = null;

  try {
    const extraction = await prisma.documentExtraction.findUnique({
      where: { id: extractionId },
    });

    if (extraction) {
      if (fieldName === "fdrNumber") originalValue = extraction.extractedFdrNumber;
      else if (fieldName === "amount") originalValue = extraction.extractedAmount ? String(extraction.extractedAmount) : null;
      else if (fieldName === "bankName") originalValue = extraction.extractedBankName;
      else if (fieldName === "issueDate") originalValue = extraction.extractedIssueDate?.toISOString() || null;
      else if (fieldName === "maturityDate") originalValue = extraction.extractedMaturityDate?.toISOString() || null;
      else if (fieldName === "ifsc") originalValue = extraction.extractedIfsc;

      // Update extracted field to corrected value
      const updateData: Record<string, unknown> = {};
      if (fieldName === "fdrNumber") updateData.extractedFdrNumber = correctedValue;
      else if (fieldName === "amount") updateData.extractedAmount = parseFloat(correctedValue) || undefined;
      else if (fieldName === "bankName") updateData.extractedBankName = correctedValue;
      else if (fieldName === "issueDate") updateData.extractedIssueDate = new Date(correctedValue);
      else if (fieldName === "maturityDate") updateData.extractedMaturityDate = new Date(correctedValue);
      else if (fieldName === "ifsc") updateData.extractedIfsc = correctedValue;

      await prisma.documentExtraction.update({
        where: { id: extractionId },
        data: updateData,
      });

      // Insert correction history record
      await prisma.documentFieldCorrection.create({
        data: {
          id: correctionId,
          extractionId,
          fieldName,
          originalValue,
          correctedValue,
          correctedByUserId: reviewer.userId,
          correctedByUserName: reviewer.userName,
          correctedByUserRole: reviewer.userRole,
          justification,
        },
      });

      // Insert audit log
      await prisma.fdrAuditLog.create({
        data: {
          fdrId,
          institutionId,
          actorId: reviewer.userId,
          actorName: reviewer.userName,
          actorRole: reviewer.userRole,
          action: "DOCUMENT_EXTRACTION_CORRECTED",
          entityType: "DOCUMENT_EXTRACTION",
          entityId: extractionId,
          detailsJson: JSON.stringify({
            fieldName,
            originalValue,
            correctedValue,
            justification,
          }),
        },
      });
    }
  } catch {
    // Database offline fallback: update in-memory
    const inMem = inMemoryExtractionsVault.find((e) => e.id === extractionId);
    if (inMem) {
      if (fieldName === "fdrNumber") {
        originalValue = inMem.extractedFdrNumber;
        inMem.extractedFdrNumber = correctedValue;
      } else if (fieldName === "amount") {
        originalValue = inMem.extractedAmount ? String(inMem.extractedAmount) : null;
        inMem.extractedAmount = parseFloat(correctedValue) || null;
      }
    }
  }

  const dto: DocumentFieldCorrectionDto = {
    id: correctionId,
    extractionId,
    fieldName,
    originalValue,
    correctedValue,
    correctedByUserId: reviewer.userId,
    correctedByUserName: reviewer.userName,
    correctedByUserRole: reviewer.userRole,
    justification,
    createdAt: new Date().toISOString(),
  };

  return dto;
}
