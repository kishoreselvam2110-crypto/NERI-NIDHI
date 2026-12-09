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
import { toInrDecimal } from "./money.ts";
import { recordFdrAuditLogTx } from "./auditLog.ts";
import { Prisma } from "@prisma/client";
import prisma, { isDatabaseExpectedOnline, markDatabaseUnreachable, markDatabaseReachable } from "../db.ts";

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
  PipelineDocumentOcrExtractionResultDto,
  ExtractionPersistenceOutcome,
  DatabaseWriteOutcome,
  CachePublicationOutcome,
  OcrPersistenceProvenance,
  StagedPublicationState,
  StagedExtractionPublication,
  OcrStagedReceipt,
  OcrStagingScope,
  ExtractedFieldCandidate,
  DocumentFieldCorrectionDto,
  OcrDocumentResult,
  OcrPage,
  OcrEngineError,
  OcrErrorCode,
  OcrStandardFieldCandidates,
  OcrConfidenceStatus,
  OcrPipelineConfidenceStatus,
} from "./types.ts";
import {
  isValidOcrConfidenceStatus,
  isPipelineOcrConfidenceStatus,
  resolveOcrConfidencePair,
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

export interface CachedVaultEntry {
  extraction: DocumentOcrExtractionResultDto;
  provenance: OcrPersistenceProvenance;
  updatedAt: number;
  generation: number;
  revisionToken: string;
  durableSnapshot?: DocumentOcrExtractionResultDto;
}

// In-memory cache for offline / fallback execution (Map-based for deterministic lookup & isolation)
const inMemoryExtractionsVault = new Map<string, CachedVaultEntry>();

// Monotonic generation and vault epoch tracking (Stage I.5.2.9 Phase B)
let globalVaultEpoch = 1;
const documentGenerationTracker = new Map<string, number>();

export function getVaultEpoch(): number {
  return globalVaultEpoch;
}

export function getCurrentDocumentGeneration(documentId: string): number {
  return documentGenerationTracker.get(documentId) || 0;
}

export function getNextDocumentGeneration(documentId: string): number {
  const current = documentGenerationTracker.get(documentId) || 0;
  const next = current + 1;
  documentGenerationTracker.set(documentId, next);
  return next;
}

export function generateRevisionToken(documentId: string, epoch: number): string {
  return `rev_${epoch}_${documentId}_${Date.now()}_${Math.random().toString(36).substring(2, 8)}`;
}

function findCachedExtraction(idOrDocumentId: string): CachedVaultEntry | undefined {
  const direct = inMemoryExtractionsVault.get(idOrDocumentId);
  if (direct) {
    return direct;
  }
  for (const item of inMemoryExtractionsVault.values()) {
    if (item.extraction.id === idOrDocumentId) {
      return item;
    }
  }
  return undefined;
}

/**
 * Evaluates whether an error represents a genuine database connectivity/transport failure
 * eligible for automatic offline fallback.
 *
 * Conservative classification rules:
 * 1. PrismaClientInitializationError with connectivity code (P1001, P1002, P1008, P1011, P1017)
 *    or connection timeout / reachability message.
 * 2. PrismaClientKnownRequestError with transport code (P1001, P1002, P1008, P1011, P1017).
 * 3. Standard Node.js network/socket error codes (ECONNREFUSED, ETIMEDOUT, ENOTFOUND, ECONNRESET, EHOSTUNREACH, EPIPE, EAI_AGAIN).
 * 4. Prisma message pattern explicitly indicating database server reachability failure ("Can't reach database server").
 *
 * FAILS CLOSED (returns false) for:
 * - PrismaClientValidationError (query argument or validation error).
 * - PrismaClientKnownRequestError query/constraint codes (P2002 unique constraint, P2003 foreign key, P2025 not found, etc.).
 * - PrismaClientRustPanicError (engine panic).
 * - PrismaClientUnknownRequestError (unknown error).
 * - Standard programming errors (TypeError, RangeError, SyntaxError, Error).
 */
export function isPrismaConnectivityError(err: unknown): boolean {
  if (!err || typeof err !== "object") {
    return false;
  }

  // 1. Explicit Prisma Client Validation Error (programming/argument error, never connectivity)
  if (err instanceof Prisma.PrismaClientValidationError) {
    return false;
  }

  // 2. Prisma Rust Panic (engine internal panic, never transport connectivity)
  if (err instanceof Prisma.PrismaClientRustPanicError) {
    return false;
  }

  // 3. Prisma Known Request Error
  if (err instanceof Prisma.PrismaClientKnownRequestError) {
    const transportCodes = new Set(["P1001", "P1002", "P1008", "P1011", "P1017"]);
    return transportCodes.has(err.code);
  }

  // 4. Prisma Initialization Error
  if (err instanceof Prisma.PrismaClientInitializationError) {
    if (err.errorCode && new Set(["P1001", "P1002", "P1008", "P1011", "P1017"]).has(err.errorCode)) {
      return true;
    }
    const msg = err.message.toLowerCase();
    if (
      msg.includes("can't reach database server") ||
      msg.includes("cannot reach database") ||
      msg.includes("connection refused") ||
      msg.includes("timed out")
    ) {
      return true;
    }
    return false;
  }

  // 5. Duck-typed Prisma error objects or wrapped network errors (for test mocks or Node socket errors)
  const code = (err as { code?: unknown; errorCode?: unknown }).code ?? (err as { errorCode?: unknown }).errorCode;
  if (typeof code === "string") {
    const networkCodes = new Set([
      "P1001",
      "P1002",
      "P1008",
      "P1011",
      "P1017",
      "ECONNREFUSED",
      "ETIMEDOUT",
      "ENOTFOUND",
      "ECONNRESET",
      "EHOSTUNREACH",
      "EPIPE",
      "EAI_AGAIN",
    ]);
    if (networkCodes.has(code)) {
      return true;
    }
  }

  // 6. Explicit standard Prisma error message for connection failure
  if (err instanceof Error) {
    const msg = err.message;
    if (
      msg.includes("Can't reach database server") ||
      msg.includes("connect ECONNREFUSED") ||
      msg.includes("connect ETIMEDOUT")
    ) {
      return true;
    }
  }

  // Fail closed on all other errors (unknown, constraint, validation, etc.)
  return false;
}

export type WriteOperationPhase = "LOOKUP" | "CREATE" | "UPDATE" | "COMMIT";

export type WriteFailureClassification =
  | "PRE_WRITE_CONNECTIVITY_FAILURE"
  | "AMBIGUOUS_WRITE_OUTCOME"
  | "NON_CONNECTIVITY_FAILURE";

/**
 * Classifies an error encountered during Prisma database persistence.
 * Distinguishes confirmed pre-write failures from ambiguous mid-stream timeouts and non-connectivity errors.
 */
export function classifyPrismaWriteFailure(
  err: unknown,
  phase: WriteOperationPhase
): WriteFailureClassification {
  if (!isPrismaConnectivityError(err)) {
    return "NON_CONNECTIVITY_FAILURE";
  }

  // During read-only LOOKUP, no mutation was dispatched.
  if (phase === "LOOKUP") {
    return "PRE_WRITE_CONNECTIVITY_FAILURE";
  }

  // Extract error code and message
  const errObj = err && typeof err === "object" ? (err as Record<string, unknown>) : {};
  const code =
    (typeof errObj.code === "string" ? errObj.code : "") ||
    (typeof errObj.errorCode === "string" ? errObj.errorCode : "");
  const msg = err instanceof Error ? err.message : String(err);
  const lowerMsg = msg.toLowerCase();

  // Explicit ambiguous codes during mutation phases (CREATE, UPDATE, COMMIT):
  // P1002 (timeout), P1008 (operations timeout), P1017 (server closed connection)
  // ECONNRESET, EPIPE, ETIMEDOUT
  const ambiguousCodes = new Set(["P1002", "P1008", "P1017", "ECONNRESET", "EPIPE", "ETIMEDOUT"]);
  if (ambiguousCodes.has(code)) {
    return "AMBIGUOUS_WRITE_OUTCOME";
  }

  if (
    lowerMsg.includes("timed out") ||
    lowerMsg.includes("timeout") ||
    lowerMsg.includes("econnreset") ||
    lowerMsg.includes("epipe")
  ) {
    return "AMBIGUOUS_WRITE_OUTCOME";
  }

  // If phase is COMMIT, any failure after write statements is ambiguous
  if (phase === "COMMIT") {
    return "AMBIGUOUS_WRITE_OUTCOME";
  }

  // Confirmed pre-connection failure before query dispatch (e.g. P1001, ECONNREFUSED, ENOTFOUND, EHOSTUNREACH)
  const preWriteCodes = new Set(["P1001", "ECONNREFUSED", "ENOTFOUND", "EHOSTUNREACH", "EAI_AGAIN"]);
  if (preWriteCodes.has(code)) {
    return "PRE_WRITE_CONNECTIVITY_FAILURE";
  }

  if (
    lowerMsg.includes("can't reach database server") ||
    lowerMsg.includes("cannot reach database") ||
    lowerMsg.includes("connect econnrefused")
  ) {
    return "PRE_WRITE_CONNECTIVITY_FAILURE";
  }

  // Default for write phases with transport errors: treat as ambiguous to prevent data loss or false offline claims
  return "AMBIGUOUS_WRITE_OUTCOME";
}

/**
 * Sanitizes diagnostic and error messages before internal logging or external serialization.
 * Strips database connection strings (e.g. postgresql://user:pass@host/db), plaintext passwords,
 * tokens, API keys, SQL query fragments, and sensitive credentials.
 */
export function sanitizeDiagnosticMessage(raw: unknown): string {
  if (raw === null || raw === undefined) return "";
  let str = typeof raw === "string" ? raw : (raw instanceof Error ? raw.message : String(raw));

  // 1. Strip connection strings: postgresql://... / postgres://... / mysql://...
  str = str.replace(/(?:postgresql|postgres|mysql|sqlite):\/\/[^\s"'<>]+/gi, "[REDACTED_DATABASE_URL]");

  // 2. Strip password / token key-value patterns (including Bearer tokens)
  str = str.replace(/\b(password|pwd|secret|apiKey|token)\s*=\s*(?:Bearer\s+)?[^\s;,]+/gi, "$1=[REDACTED]");
  str = str.replace(/\bBearer\s+[A-Za-z0-9_\-\.]+/gi, "Bearer [REDACTED]");

  // 3. Strip SQL statements / query fragments
  str = str.replace(/\b(?:SELECT|INSERT\s+INTO|UPDATE|DELETE\s+FROM|DROP\s+TABLE|ALTER\s+TABLE|CREATE\s+TABLE)\b[^;\n]*/gi, "[REDACTED_SQL_FRAGMENT]");

  // 4. Strip sensitive file system paths containing credentials or keys
  str = str.replace(/(?:[/\\][^\/\\]+)*[/\\](?:credentials|\.env|\.pgpass|id_rsa|private_key)[^\s"'<>]*/gi, "[REDACTED_PATH]");

  return str.trim();
}

export type {
  ExtractionPersistenceOutcome,
  DatabaseWriteOutcome,
  CachePublicationOutcome,
  OcrPersistenceProvenance,
  StagedPublicationState,
  StagedExtractionPublication,
  OcrStagedReceipt,
  OcrStagingScope,
};

/**
 * Safely deep-clones a DocumentOcrExtractionResultDto (or PipelineDocumentOcrExtractionResultDto),
 * guaranteeing complete reference isolation for all nested objects, arrays, candidates,
 * bounding boxes, hierarchy trees, and diagnostic structures.
 *
 * Supported values:
 * - Primitives: string, number (including 0.0, NaN, Infinity, -Infinity), boolean, null, undefined.
 * - Structural: plain objects, arrays, Date instances, RegExp instances.
 * - Function properties on objects: safely omitted from data clone.
 * - Frozen inputs: supported without throwing (returns unfrozen clone).
 *
 * Explicitly unsupported values (throws TypeError):
 * - Functions nested inside arrays.
 * - Unsupported non-plain object collections (Map, Set, WeakMap, WeakSet, Promise).
 */
export function cloneDocumentOcrExtraction<T extends DocumentOcrExtractionResultDto>(dto: T): T {
  return recursiveDeepClone(dto);
}

function recursiveDeepClone<T>(val: T, seen = new WeakMap<object, unknown>()): T {
  if (val === null || typeof val !== "object") {
    if (typeof val === "function") {
      throw new TypeError("[OCR_CLONE_UNSUPPORTED] Standalone functions are not supported in OCR DTO data.");
    }
    return val;
  }

  if (seen.has(val as object)) {
    return seen.get(val as object) as T;
  }

  if (val instanceof Date) {
    return new Date(val.getTime()) as unknown as T;
  }

  if (val instanceof RegExp) {
    return new RegExp(val.source, val.flags) as unknown as T;
  }

  if (
    val instanceof Map ||
    val instanceof Set ||
    val instanceof WeakMap ||
    val instanceof WeakSet ||
    val instanceof Promise
  ) {
    throw new TypeError(`[OCR_CLONE_UNSUPPORTED] Unsupported object type: ${(val as { constructor?: { name?: string } }).constructor?.name || "Unknown"}`);
  }

  if (Array.isArray(val)) {
    const copy: unknown[] = [];
    seen.set(val, copy);
    for (let i = 0; i < val.length; i++) {
      if (typeof val[i] === "function") {
        throw new TypeError(`[OCR_CLONE_UNSUPPORTED] Functions in array elements are not supported at index ${i}`);
      }
      copy[i] = recursiveDeepClone(val[i], seen);
    }
    return copy as unknown as T;
  }

  const copy: Record<string, unknown> = {};
  seen.set(val as object, copy);
  for (const key of Object.keys(val)) {
    const propVal = (val as Record<string, unknown>)[key];
    if (typeof propVal !== "function") {
      copy[key] = recursiveDeepClone(propVal, seen);
    }
  }
  return copy as T;
}

export function getInMemoryExtraction(documentId: string): DocumentOcrExtractionResultDto | undefined {
  const match = inMemoryExtractionsVault.get(documentId);
  if (!match) {
    return undefined;
  }
  const copy = cloneDocumentOcrExtraction(match.extraction);
  copy.persistenceProvenance = match.provenance;
  return copy;
}

export function getInMemoryExtractionProvenance(documentId: string): OcrPersistenceProvenance | undefined {
  const match = inMemoryExtractionsVault.get(documentId);
  return match?.provenance;
}

export function getInMemoryDurableSnapshot(documentId: string): DocumentOcrExtractionResultDto | undefined {
  const match = inMemoryExtractionsVault.get(documentId);
  return match?.durableSnapshot ? cloneDocumentOcrExtraction(match.durableSnapshot) : undefined;
}

export function getAllInMemoryExtractions(): DocumentOcrExtractionResultDto[] {
  return Array.from(inMemoryExtractionsVault.values()).map((item) => {
    const copy = cloneDocumentOcrExtraction(item.extraction);
    copy.persistenceProvenance = item.provenance;
    return copy;
  });
}

export function getInMemoryExtractionsCount(): number {
  return inMemoryExtractionsVault.size;
}

export function getInMemoryExtractionGeneration(documentId: string): number | undefined {
  const match = inMemoryExtractionsVault.get(documentId);
  return match?.generation;
}

export function getInMemoryExtractionRevision(documentId: string): string | undefined {
  const match = inMemoryExtractionsVault.get(documentId);
  return match?.revisionToken;
}

export function clearInMemoryExtractions(): void {
  inMemoryExtractionsVault.clear();
  documentGenerationTracker.clear();
  globalVaultEpoch++;
}

export const clearInMemoryExtractionsVault = clearInMemoryExtractions;

/**
 * Safely removes a document extraction from the in-memory vault.
 * Advances the document's monotonic generation tracker so any existing staged handle
 * cannot resurrect the deleted entry.
 */
export function removeInMemoryExtraction(documentId: string): boolean {
  const existed = inMemoryExtractionsVault.delete(documentId);
  // Advance generation so any pending handle staged prior to deletion is strictly rejected
  getNextDocumentGeneration(documentId);
  return existed;
}

/**
 * Prunes orphaned metadata from the generation tracker for documents no longer in the cache.
 * Keeps permanent memory footprint bounded for long-running processes while preserving safe generations.
 * Advances globalVaultEpoch so any pre-pruning staged handle is permanently invalidated.
 */
export function pruneOrphanedGenerationMetadata(documentIdsToKeep?: Iterable<string>): number {
  const activeKeys = new Set(documentIdsToKeep || inMemoryExtractionsVault.keys());
  let prunedCount = 0;
  for (const docId of Array.from(documentGenerationTracker.keys())) {
    if (!activeKeys.has(docId)) {
      documentGenerationTracker.delete(docId);
      prunedCount++;
    }
  }
  if (prunedCount > 0) {
    globalVaultEpoch++;
  }
  return prunedCount;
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
  tesseractData?: Parameters<typeof buildHybridPage>[0]["tesseractData"];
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
    prefetchedRaster?: PdfRasterizationResult;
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

  const rasterResult =
    config?.prefetchedRaster ??
    (await rasterizePdfDocument(pdfBuffer, {
      maxPages: config?.maxPages ?? MAX_PDF_PAGES_OCR,
      scale: config?.scale ?? 1.5,
      signal: config?.signal,
    }));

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
            confidence: ocrResult.meanConfidence ?? undefined,
            blocks: [
              {
                text: ocrResult.text,
                confidence: ocrResult.meanConfidence ?? undefined,
                paragraphs: [
                  {
                    lines: [
                      {
                        text: ocrResult.text,
                        words: ocrResult.words.map((w) => ({
                          ...w,
                          confidence: w.confidence ?? undefined,
                        })),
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
            confidence: ocrResult.meanConfidence ?? undefined,
            blocks: [
              {
                text: ocrResult.text,
                confidence: ocrResult.meanConfidence ?? undefined,
                paragraphs: [
                  {
                    lines: [
                      {
                        text: ocrResult.text,
                        words: ocrResult.words.map((w) => ({
                          ...w,
                          confidence: w.confidence ?? undefined,
                        })),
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
  mimeType: string,
  options?: {
    prefetchedRaster?: PdfRasterizationResult;
    signal?: AbortSignal;
  }
): Promise<PipelineDocumentOcrExtractionResultDto> {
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
      const pdfRes = await extractPdfTextAndOcr(buffer, {
        documentId,
        prefetchedRaster: options?.prefetchedRaster,
        signal: options?.signal,
      });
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
    const errWithCode = err as { code?: string };
    const isTimeout =
      lowerMessage.includes("timed out") || errWithCode?.code === "RENDER_TIMEOUT";
    const isAbort =
      lowerMessage.includes("abort") ||
      lowerMessage.includes("cancel") ||
      errWithCode?.code === "RENDER_CANCELLED";
    const isResourceLimit =
      errWithCode?.code === "DIMENSION_LIMIT_EXCEEDED" ||
      errWithCode?.code === "TOTAL_PIXELS_EXCEEDED";
    const isInvalidPdf =
      errWithCode?.code === "INVALID_PDF" ||
      errWithCode?.code === "PASSWORD_PROTECTED_PDF" ||
      errWithCode?.code === "EMPTY_DOCUMENT" ||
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
      confidenceStatus: "FAILED",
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

  const confidenceStatus: OcrPipelineConfidenceStatus =
    normalizedConfidence !== null
      ? "MEASURED"
      : status === "FAILED"
      ? "FAILED"
      : "UNMEASURED";

  const result: PipelineDocumentOcrExtractionResultDto = {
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
 * Persists OCR extraction results within an active Prisma transaction client without
 * leaking uncommitted records to the global in-memory vault.
 *
 * TRANSACTION-AWARE CACHE PUBLICATION (Stage I.5.2.7):
 * Returns a StagedExtractionPublication handle. The transaction coordinator calls
 * publication.commit() strictly AFTER the outer transaction successfully commits.
 * If the outer transaction rolls back or throws, the staged publication is aborted,
 * guaranteeing the cache never retains uncommitted extractions.
 */
export async function persistDocumentExtractionInTransaction(
  documentId: string,
  result: PipelineDocumentOcrExtractionResultDto,
  tx: DbClient
): Promise<StagedExtractionPublication> {
  // Step A: Pre-side-effect validation of confidenceStatus
  const rawStatus = (result as { confidenceStatus?: unknown }).confidenceStatus;
  if (!rawStatus || !isPipelineOcrConfidenceStatus(rawStatus)) {
    console.warn(
      `[OCR_PERSISTENCE_VALIDATION] Cannot persist document extraction for document '${documentId}': missing, invalid, or non-pipeline confidenceStatus '${String(rawStatus)}'. Persistence rejected.`
    );
    throw new Error(
      `[OCR_PERSISTENCE_VALIDATION] Extraction persistence rejected for document '${documentId}': explicit valid OcrPipelineConfidenceStatus is required (received '${String(rawStatus)}').`
    );
  }

  const confidenceStatus: OcrPipelineConfidenceStatus = rawStatus;

  // Step B: Normalize confidence score and resolve diagnostics via canonical resolver
  const {
    confidenceScore: validatedScore,
    diagnostic,
    diagnosticMessage,
  } = resolveOcrConfidencePair(confidenceStatus, result.confidenceScore, { documentId });

  // Step C: Construct non-mutating sanitized result copy
  const sanitizedResult: PipelineDocumentOcrExtractionResultDto = {
    ...result,
    confidenceStatus,
    confidenceScore: validatedScore,
    ...(diagnostic ? { diagnostic } : {}),
    ...(diagnosticMessage ? { diagnosticMessage } : {}),
  };

  // Step D: Precompute and validate cache candidate BEFORE database interaction (Phase C)
  // All clone operations occur strictly BEFORE the database mutation.
  const stagedEpoch = globalVaultEpoch;
  const expectedBaseGeneration = getCurrentDocumentGeneration(documentId);
  const stagedRevisionToken = generateRevisionToken(documentId, stagedEpoch);
  const stagedCreatedAt = Date.now();

  const precomputedVaultEntry: CachedVaultEntry = {
    extraction: cloneDocumentOcrExtraction(sanitizedResult),
    provenance: "PERSISTED",
    updatedAt: stagedCreatedAt,
    generation: expectedBaseGeneration,
    revisionToken: stagedRevisionToken,
  };
  const exposedCandidate = cloneDocumentOcrExtraction(sanitizedResult);

  // Step E: Persist to transactional database client
  const existing = await tx.documentExtraction.findFirst({
    where: { documentId },
    include: { corrections: true },
  });

  const provenanceJson = sanitizedResult.candidates ? JSON.stringify(sanitizedResult.candidates) : null;
  const rawExtractionJson = JSON.stringify({
    text: sanitizedResult.extractedText,
    confidence: validatedScore,
    confidenceStatus,
    durationMs: sanitizedResult.processingDurationMs,
    pageCount: sanitizedResult.pageCount,
    words: sanitizedResult.words,
    hierarchy: sanitizedResult.hierarchy || sanitizedResult.documentResult,
    documentResult: sanitizedResult.documentResult || sanitizedResult.hierarchy,
    pages: sanitizedResult.pages,
    pipelineMode: sanitizedResult.pipelineMode,
    nativeText: sanitizedResult.nativeText,
    ocrText: sanitizedResult.ocrText,
    pageDetails: sanitizedResult.pageDetails,
  });

  const confidenceScoreVal = validatedScore;

  if (existing) {
    await tx.documentExtraction.update({
      where: { id: existing.id },
      data: {
        extractedFdrNumber: sanitizedResult.extractedFdrNumber,
        extractedAmount: sanitizedResult.extractedAmount !== null ? sanitizedResult.extractedAmount : undefined,
        extractedBankName: sanitizedResult.extractedBankName,
        extractedIfsc: sanitizedResult.extractedIfsc,
        extractedIssueDate: sanitizedResult.extractedIssueDate ? new Date(sanitizedResult.extractedIssueDate) : undefined,
        extractedMaturityDate: sanitizedResult.extractedMaturityDate ? new Date(sanitizedResult.extractedMaturityDate) : undefined,
        extractedInstitutionName: sanitizedResult.extractedInstitutionName,
        confidenceScore: confidenceScoreVal,
        confidenceStatus,
        ocrEngine: sanitizedResult.ocrEngine,
        ocrVersion: sanitizedResult.ocrVersion,
        processingDurationMs: sanitizedResult.processingDurationMs,
        rawExtractionJson,
        provenanceJson,
        status: sanitizedResult.status,
      },
    });
  } else {
    await tx.documentExtraction.create({
      data: {
        id: sanitizedResult.id,
        documentId,
        extractedFdrNumber: sanitizedResult.extractedFdrNumber,
        extractedAmount: sanitizedResult.extractedAmount !== null ? sanitizedResult.extractedAmount : undefined,
        extractedBankName: sanitizedResult.extractedBankName,
        extractedIfsc: sanitizedResult.extractedIfsc,
        extractedIssueDate: sanitizedResult.extractedIssueDate ? new Date(sanitizedResult.extractedIssueDate) : undefined,
        extractedMaturityDate: sanitizedResult.extractedMaturityDate ? new Date(sanitizedResult.extractedMaturityDate) : undefined,
        extractedInstitutionName: sanitizedResult.extractedInstitutionName,
        confidenceScore: confidenceScoreVal,
        confidenceStatus,
        ocrEngine: sanitizedResult.ocrEngine,
        ocrVersion: sanitizedResult.ocrVersion,
        processingDurationMs: sanitizedResult.processingDurationMs,
        rawExtractionJson,
        provenanceJson,
        status: sanitizedResult.status,
      },
    });
  }

  // Phase A & D: Explicit Terminal State Machine (STAGED -> COMMITTED / ABORTED / REJECTED_STALE)
  let state: StagedPublicationState = "STAGED";
  let terminalOutcome: ExtractionPersistenceOutcome | null = null;

  return {
    documentId,
    candidate: exposedCandidate,
    get state(): StagedPublicationState {
      return state;
    },
    get generation(): number {
      return expectedBaseGeneration;
    },
    get revisionToken(): string {
      return stagedRevisionToken;
    },
    commit: (): ExtractionPersistenceOutcome => {
      if (state === "COMMITTED" && terminalOutcome) {
        return terminalOutcome;
      }
      if (state === "REJECTED_STALE" && terminalOutcome) {
        return terminalOutcome;
      }
      if (state === "ABORTED") {
        throw new Error(
          `[OCR_STAGED_PUBLICATION_ERROR] Cannot commit aborted staged publication for document '${documentId}': handle is permanently ABORTED.`
        );
      }

      // Check 1: Vault Epoch check (protects against cache clearing/recreation)
      if (stagedEpoch !== globalVaultEpoch) {
        state = "REJECTED_STALE";
        terminalOutcome = {
          status: "PERSISTED",
          documentId,
          provenance: "PERSISTED",
          databaseOutcome: "COMMITTED",
          cacheOutcome: "REJECTED_STALE",
          reason: `Stale cache publication rejected: vault epoch changed from ${stagedEpoch} to ${globalVaultEpoch} for document '${documentId}'. Database write committed.`,
        };
        return terminalOutcome;
      }

      // Check 2: Monotonic generation check (protects against newer writes/commits)
      const currentGen = getCurrentDocumentGeneration(documentId);
      const currentVaultEntry = inMemoryExtractionsVault.get(documentId);
      if (
        currentGen > expectedBaseGeneration ||
        (currentVaultEntry && currentVaultEntry.generation > expectedBaseGeneration)
      ) {
        state = "REJECTED_STALE";
        terminalOutcome = {
          status: "PERSISTED",
          documentId,
          provenance: "PERSISTED",
          databaseOutcome: "COMMITTED",
          cacheOutcome: "REJECTED_STALE",
          reason: `Stale cache publication rejected: newer cache entry exists for document '${documentId}' (cache generation advanced from ${expectedBaseGeneration} to ${Math.max(currentGen, currentVaultEntry?.generation || 0)}). Database write committed.`,
        };
        return terminalOutcome;
      }

      // Safe to publish: increment monotonic generation counter
      const nextGen = getNextDocumentGeneration(documentId);
      precomputedVaultEntry.generation = nextGen;
      precomputedVaultEntry.revisionToken = stagedRevisionToken;
      precomputedVaultEntry.updatedAt = Date.now();

      inMemoryExtractionsVault.set(documentId, precomputedVaultEntry);
      state = "COMMITTED";
      terminalOutcome = {
        status: "PERSISTED",
        documentId,
        provenance: "PERSISTED",
        databaseOutcome: "COMMITTED",
        cacheOutcome: "PUBLISHED",
      };
      return terminalOutcome;
    },
    abort: (): void => {
      if (state === "COMMITTED" || state === "REJECTED_STALE") {
        // Once committed or rejected stale, abort is a no-op and cannot undo or resurrect
        return;
      }
      if (state === "ABORTED") {
        // Idempotent
        return;
      }
      state = "ABORTED";
    },
  };
}

/**
 * Transaction Coordinator that owns the complete lifecycle of staged OCR extraction publications.
 * Enforces transaction-scoped staging, post-commit synchronous publication, and ambiguous failure handling.
 */
export class OcrTransactionCoordinator {
  private readonly stagedPublications: StagedExtractionPublication[] = [];
  private ambiguousFinalization = false;
  private finalizationError?: string;

  /**
   * Stages an extraction within the active transaction client.
   * Enforces pre-computation of isolated cache data BEFORE the database write.
   * Ensures staged candidates cannot be published globally inside the transaction callback.
   */
  async stage(
    documentId: string,
    result: PipelineDocumentOcrExtractionResultDto,
    tx: DbClient
  ): Promise<StagedExtractionPublication> {
    const pub = await persistDocumentExtractionInTransaction(documentId, result, tx);
    this.stagedPublications.push(pub);
    return pub;
  }

  /**
   * Returns a scoped interface for transaction callbacks that only permits staging.
   * Does not expose commit(), commitAll(), abort(), or global publication handles.
   */
  asStagingScope(): OcrStagingScope {
    return {
      stage: async (documentId, result, tx) => {
        const pub = await this.stage(documentId, result, tx as DbClient);
        // Phase E: Deep-clone candidate to guarantee complete runtime reference isolation
        const isolatedCandidate = cloneDocumentOcrExtraction(pub.candidate);
        const receipt: OcrStagedReceipt = {
          documentId: pub.documentId,
          candidate: isolatedCandidate,
          get state() {
            return pub.state;
          },
          get generation() {
            return pub.generation;
          },
        };
        return receipt;
      },
      getStagedCount: () => this.stagedPublications.length,
    };
  }

  /**
   * Synchronously publishes all staged entries to the global in-memory vault.
   * Must be called strictly AFTER the outer transaction promise has successfully resolved.
   */
  commitAll(): ExtractionPersistenceOutcome[] {
    return this.stagedPublications.map((pub) => pub.commit());
  }

  /**
   * Aborts all staged publications on confirmed transaction rollback.
   * Discards prepared candidates and ensures inMemoryExtractionsVault remains untouched.
   */
  abortAll(reason?: string): ExtractionPersistenceOutcome[] {
    const outcomes: ExtractionPersistenceOutcome[] = [];
    for (const pub of this.stagedPublications) {
      pub.abort();
      outcomes.push({
        status: "TRANSACTION_ABORTED",
        documentId: pub.documentId,
        databaseOutcome: "ROLLED_BACK",
        cacheOutcome: "NOT_APPLICABLE",
        reason: reason || "Transaction rolled back by database or application error.",
      });
    }
    return outcomes;
  }

  /**
   * Handles ambiguous transaction finalization (e.g. transport timeout during COMMIT).
   * Publishes staged entries under PERSISTENCE_UNKNOWN provenance.
   */
  markAllUnknown(errorMessage?: string): ExtractionPersistenceOutcome[] {
    this.ambiguousFinalization = true;
    this.finalizationError = errorMessage ? sanitizeDiagnosticMessage(errorMessage) : undefined;
    const outcomes: ExtractionPersistenceOutcome[] = [];
    for (const pub of this.stagedPublications) {
      pub.abort();
      const prepared = cloneDocumentOcrExtraction(pub.candidate);
      prepared.persistenceProvenance = "PERSISTENCE_UNKNOWN";
      const nextGen = getNextDocumentGeneration(pub.documentId);
      const token = generateRevisionToken(pub.documentId, globalVaultEpoch);
      inMemoryExtractionsVault.set(pub.documentId, {
        extraction: prepared,
        provenance: "PERSISTENCE_UNKNOWN",
        updatedAt: Date.now(),
        generation: nextGen,
        revisionToken: token,
      });
      outcomes.push({
        status: "PERSISTENCE_UNKNOWN",
        documentId: pub.documentId,
        provenance: "PERSISTENCE_UNKNOWN",
        databaseOutcome: "UNKNOWN",
        cacheOutcome: "PUBLISHED",
        ...(this.finalizationError ? { error: this.finalizationError } : {}),
      });
    }
    return outcomes;
  }

  isAmbiguous(): boolean {
    return this.ambiguousFinalization;
  }

  getStagedCount(): number {
    return this.stagedPublications.length;
  }

  getStagedPublications(): readonly StagedExtractionPublication[] {
    return this.stagedPublications;
  }
}

/**
 * High-level managed interactive transaction wrapper with integrated OCR transaction coordination.
 */
export async function executeInOcrTransaction<T>(
  action: (tx: Prisma.TransactionClient, scope: OcrStagingScope) => Promise<T>,
  client?: typeof prisma
): Promise<{ result: T; outcomes: ExtractionPersistenceOutcome[] }> {
  const db = client || prisma;
  const coordinator = new OcrTransactionCoordinator();
  let callbackSucceeded = false;

  try {
    const result = await db.$transaction(async (tx) => {
      const res = await action(tx, coordinator.asStagingScope());
      callbackSucceeded = true;
      return res;
    });

    // Outer transaction successfully resolved: commit all staged publications
    const outcomes = coordinator.commitAll();
    return { result, outcomes };
  } catch (err: unknown) {
    if (callbackSucceeded) {
      const classification = classifyPrismaWriteFailure(err, "COMMIT");
      if (classification === "AMBIGUOUS_WRITE_OUTCOME") {
        coordinator.markAllUnknown(sanitizeDiagnosticMessage(err));
      } else {
        coordinator.abortAll();
      }
    } else {
      coordinator.abortAll();
    }
    throw err;
  }
}

/**
 * Persists OCR extraction results to the database and in-memory cache.
 * Accepts only active pipeline extraction results (PipelineDocumentOcrExtractionResultDto)
 * with status restricted to MEASURED, UNMEASURED, or FAILED.
 *
 * PRE-SIDE-EFFECT VALIDATION & CACHE INTEGRITY INVARIANT (Stage I.5.2.3):
 * 1. Step A: Validates incoming confidenceStatus using canonical isPipelineOcrConfidenceStatus().
 *    Rejects invalid/uncontracted/legacy statuses immediately before any cache modification or Prisma call.
 * 2. Step B: Normalizes confidenceScore and resolves diagnostics via resolveOcrConfidencePair().
 * 3. Step C: Constructs a non-mutating sanitized result copy with validated status and normalized score.
 * 4. Step D: Pre-validates clone before database interaction.
 * 5. Step E: Database persistence (Prisma findFirst, update, create) receives the exact same sanitized values.
 * 6. Step F: Operation-aware error classification (Stage I.5.2.7) distinguishes confirmed pre-write failures
 *    from ambiguous timeouts and non-connectivity errors.
 */
export async function persistDocumentExtraction(
  documentId: string,
  result: PipelineDocumentOcrExtractionResultDto,
  client?: DbClient
): Promise<ExtractionPersistenceOutcome> {
  // Step A: Pre-side-effect validation of confidenceStatus
  // Structurally and at runtime rejects LEGACY_UNKNOWN, null, undefined, empty, or uncontracted statuses.
  // Must execute BEFORE any in-memory cache update or Prisma invocation (findFirst, create, update).
  const rawStatus = (result as { confidenceStatus?: unknown }).confidenceStatus;
  if (!rawStatus || !isPipelineOcrConfidenceStatus(rawStatus)) {
    console.warn(
      `[OCR_PERSISTENCE_VALIDATION] Cannot persist document extraction for document '${documentId}': missing, invalid, or non-pipeline confidenceStatus '${String(rawStatus)}'. Persistence rejected.`
    );
    throw new Error(
      `[OCR_PERSISTENCE_VALIDATION] Extraction persistence rejected for document '${documentId}': explicit valid OcrPipelineConfidenceStatus is required (received '${String(rawStatus)}').`
    );
  }

  const confidenceStatus: OcrPipelineConfidenceStatus = rawStatus;

  // Step B: Normalize confidence score and resolve diagnostics via canonical resolver
  const {
    confidenceScore: validatedScore,
    diagnostic,
    diagnosticMessage,
  } = resolveOcrConfidencePair(confidenceStatus, result.confidenceScore, { documentId });

  // Step C: Construct non-mutating sanitized result copy
  const sanitizedResult: PipelineDocumentOcrExtractionResultDto = {
    ...result,
    confidenceStatus,
    confidenceScore: validatedScore,
    ...(diagnostic ? { diagnostic } : {}),
    ...(diagnosticMessage ? { diagnosticMessage } : {}),
  };

  // Step D: Precompute and validate cache candidate BEFORE any database interaction.
  // Deep-clones the sanitized result immediately to confirm it satisfies the supported clone contract.
  // If cloning fails (e.g. contains unsupported types or functions in array), aborts BEFORE Prisma invocation.
  const preparedCacheCandidate = cloneDocumentOcrExtraction(sanitizedResult);

  // Step E: Intentional offline operation
  // When database is explicitly known/expected offline and no custom client was passed,
  // publish prepared candidate directly to in-memory vault and return truthful outcome.
  if (!isDatabaseExpectedOnline() && !client) {
    const nextGen = getNextDocumentGeneration(documentId);
    const token = generateRevisionToken(documentId, globalVaultEpoch);
    inMemoryExtractionsVault.set(documentId, {
      extraction: preparedCacheCandidate,
      provenance: "OFFLINE_CACHED",
      updatedAt: Date.now(),
      generation: nextGen,
      revisionToken: token,
    });
    return { status: "OFFLINE_CACHED", documentId };
  }

  // Step F: Database persistence execution (write-through)
  const db = client || prisma;
  let dbWriteSucceeded = false;
  let phase: WriteOperationPhase = "LOOKUP";

  try {
    // Upsert into DocumentExtraction
    const existing = await db.documentExtraction.findFirst({
      where: { documentId },
      include: { corrections: true },
    });

    const provenanceJson = sanitizedResult.candidates ? JSON.stringify(sanitizedResult.candidates) : null;
    const rawExtractionJson = JSON.stringify({
      text: sanitizedResult.extractedText,
      confidence: validatedScore,
      confidenceStatus,
      durationMs: sanitizedResult.processingDurationMs,
      pageCount: sanitizedResult.pageCount,
      words: sanitizedResult.words,
      hierarchy: sanitizedResult.hierarchy || sanitizedResult.documentResult,
      documentResult: sanitizedResult.documentResult || sanitizedResult.hierarchy,
      pages: sanitizedResult.pages,
      pipelineMode: sanitizedResult.pipelineMode,
      nativeText: sanitizedResult.nativeText,
      ocrText: sanitizedResult.ocrText,
      pageDetails: sanitizedResult.pageDetails,
    });

    const confidenceScoreVal = validatedScore;
    phase = existing ? "UPDATE" : "CREATE";

    if (existing) {
      await db.documentExtraction.update({
        where: { id: existing.id },
        data: {
          extractedFdrNumber: sanitizedResult.extractedFdrNumber,
          extractedAmount: sanitizedResult.extractedAmount !== null ? sanitizedResult.extractedAmount : undefined,
          extractedBankName: sanitizedResult.extractedBankName,
          extractedIfsc: sanitizedResult.extractedIfsc,
          extractedIssueDate: sanitizedResult.extractedIssueDate ? new Date(sanitizedResult.extractedIssueDate) : undefined,
          extractedMaturityDate: sanitizedResult.extractedMaturityDate ? new Date(sanitizedResult.extractedMaturityDate) : undefined,
          extractedInstitutionName: sanitizedResult.extractedInstitutionName,
          confidenceScore: confidenceScoreVal,
          confidenceStatus,
          ocrEngine: sanitizedResult.ocrEngine,
          ocrVersion: sanitizedResult.ocrVersion,
          processingDurationMs: sanitizedResult.processingDurationMs,
          rawExtractionJson,
          provenanceJson,
          status: sanitizedResult.status,
        },
      });
    } else {
      await db.documentExtraction.create({
        data: {
          id: sanitizedResult.id,
          documentId,
          extractedFdrNumber: sanitizedResult.extractedFdrNumber,
          extractedAmount: sanitizedResult.extractedAmount !== null ? sanitizedResult.extractedAmount : undefined,
          extractedBankName: sanitizedResult.extractedBankName,
          extractedIfsc: sanitizedResult.extractedIfsc,
          extractedIssueDate: sanitizedResult.extractedIssueDate ? new Date(sanitizedResult.extractedIssueDate) : undefined,
          extractedMaturityDate: sanitizedResult.extractedMaturityDate ? new Date(sanitizedResult.extractedMaturityDate) : undefined,
          extractedInstitutionName: sanitizedResult.extractedInstitutionName,
          confidenceScore: confidenceScoreVal,
          confidenceStatus,
          ocrEngine: sanitizedResult.ocrEngine,
          ocrVersion: sanitizedResult.ocrVersion,
          processingDurationMs: sanitizedResult.processingDurationMs,
          rawExtractionJson,
          provenanceJson,
          status: sanitizedResult.status,
        },
      });
    }

    dbWriteSucceeded = true;
  } catch (err: unknown) {
    if (client && client !== prisma) {
      // In transactional or client-provided persistence, errors are preserved and NOT suppressed.
      // Cache is NOT updated; existing cached entries remain completely unaltered.
      throw err;
    }

    const classification = classifyPrismaWriteFailure(err, phase);

    if (classification === "PRE_WRITE_CONNECTIVITY_FAILURE") {
      markDatabaseUnreachable();
      console.warn(
        `[OCR_RESILIENCE_NOTICE] Pre-write database connectivity failure detected for document '${documentId}'. Falling back to offline in-memory cache:`,
        sanitizeDiagnosticMessage(err)
      );
      const nextGen = getNextDocumentGeneration(documentId);
      const token = generateRevisionToken(documentId, globalVaultEpoch);
      inMemoryExtractionsVault.set(documentId, {
        extraction: preparedCacheCandidate,
        provenance: "OFFLINE_CACHED",
        updatedAt: Date.now(),
        generation: nextGen,
        revisionToken: token,
      });
      return { status: "OFFLINE_CACHED", documentId };
    }

    if (classification === "AMBIGUOUS_WRITE_OUTCOME") {
      console.warn(
        `[OCR_RESILIENCE_NOTICE] Ambiguous write outcome detected for document '${documentId}' in phase '${phase}'. Write may have succeeded in PostgreSQL:`,
        sanitizeDiagnosticMessage(err)
      );
      const nextGen = getNextDocumentGeneration(documentId);
      const token = generateRevisionToken(documentId, globalVaultEpoch);
      inMemoryExtractionsVault.set(documentId, {
        extraction: preparedCacheCandidate,
        provenance: "PERSISTENCE_UNKNOWN",
        updatedAt: Date.now(),
        generation: nextGen,
        revisionToken: token,
      });
      return {
        status: "PERSISTENCE_UNKNOWN",
        documentId,
        error: sanitizeDiagnosticMessage(err),
      };
    }

    // NON_CONNECTIVITY_FAILURE (validation, constraint, panic, unknown)
    // Fail closed: do NOT mark database unreachable, do NOT fall back to cache, re-throw original error.
    throw err;
  }

  // Step G: Database persistence succeeded! Commit to in-memory vault and mark reachable
  if (dbWriteSucceeded) {
    if (!client || client === prisma) {
      markDatabaseReachable();
    }
    const nextGen = getNextDocumentGeneration(documentId);
    const token = generateRevisionToken(documentId, globalVaultEpoch);
    inMemoryExtractionsVault.set(documentId, {
      extraction: preparedCacheCandidate,
      provenance: "PERSISTED",
      updatedAt: Date.now(),
      generation: nextGen,
      revisionToken: token,
    });
    return { status: "PERSISTED", documentId };
  }

  const nextGen = getNextDocumentGeneration(documentId);
  const token = generateRevisionToken(documentId, globalVaultEpoch);
  inMemoryExtractionsVault.set(documentId, {
    extraction: preparedCacheCandidate,
    provenance: "OFFLINE_CACHED",
    updatedAt: Date.now(),
    generation: nextGen,
    revisionToken: token,
  });
  return { status: "OFFLINE_CACHED", documentId };
}

/**
 * Controlled internal cache mutation helper for offline field corrections.
 * Encapsulates in-memory vault mutations, updates target fields and candidate provenance,
 * appends the correction audit entry, and maintains reference isolation without leaking mutable references.
 *
 * PROVENANCE TRANSITION INVARIANT (Stage I.5.2.8 Phase D):
 * - PERSISTED + offline correction transitions to LOCAL_MODIFIED and captures the last durable snapshot.
 * - OFFLINE_CACHED remains OFFLINE_CACHED.
 * - PERSISTENCE_UNKNOWN remains PERSISTENCE_UNKNOWN.
 * - LOCAL_MODIFIED remains LOCAL_MODIFIED.
 * - Unpersisted corrections NEVER retain a misleading PERSISTED status.
 */
export function applyOfflineFieldCorrection(
  extractionId: string,
  fieldName: string,
  correctedValue: string,
  correctionDto: DocumentFieldCorrectionDto
): string | null {
  const existingEntry = findCachedExtraction(extractionId);
  if (!existingEntry) {
    return null;
  }
  const existing = existingEntry.extraction;

  let originalValue: string | null = null;

  // Clone existing record to perform atomic isolated update
  const updated = cloneDocumentOcrExtraction(existing);

  if (fieldName === "fdrNumber") {
    originalValue = updated.extractedFdrNumber;
    updated.extractedFdrNumber = correctedValue;
    if (updated.candidates?.fdrNumber) {
      updated.candidates.fdrNumber.value = correctedValue;
      updated.candidates.fdrNumber.rawValue = correctedValue;
    }
  } else if (fieldName === "amount") {
    originalValue = updated.extractedAmount !== null ? String(updated.extractedAmount) : null;
    const parsed = parseFloat(correctedValue);
    updated.extractedAmount = Number.isFinite(parsed) ? parsed : null;
    if (updated.candidates?.amount) {
      updated.candidates.amount.value = updated.extractedAmount;
      updated.candidates.amount.rawValue = correctedValue;
    }
  } else if (fieldName === "bankName") {
    originalValue = updated.extractedBankName;
    updated.extractedBankName = correctedValue;
    if (updated.candidates?.bankName) {
      updated.candidates.bankName.value = correctedValue;
      updated.candidates.bankName.rawValue = correctedValue;
    }
  } else if (fieldName === "ifsc") {
    originalValue = updated.extractedIfsc;
    updated.extractedIfsc = correctedValue;
    if (updated.candidates?.ifsc) {
      updated.candidates.ifsc.value = correctedValue;
      updated.candidates.ifsc.rawValue = correctedValue;
    }
  } else if (fieldName === "issueDate") {
    originalValue = updated.extractedIssueDate;
    updated.extractedIssueDate = correctedValue;
    if (updated.candidates?.issueDate) {
      updated.candidates.issueDate.value = correctedValue;
      updated.candidates.issueDate.rawValue = correctedValue;
    }
  } else if (fieldName === "maturityDate") {
    originalValue = updated.extractedMaturityDate;
    updated.extractedMaturityDate = correctedValue;
    if (updated.candidates?.maturityDate) {
      updated.candidates.maturityDate.value = correctedValue;
      updated.candidates.maturityDate.rawValue = correctedValue;
    }
  }

  // Record correction in audit history within the vault
  if (!updated.corrections) {
    updated.corrections = [];
  }
  updated.corrections.push(recursiveDeepClone(correctionDto));

  // Determine transition provenance (Phase D)
  let newProvenance: OcrPersistenceProvenance = existingEntry.provenance;
  let durableSnapshot = existingEntry.durableSnapshot;

  if (existingEntry.provenance === "PERSISTED") {
    newProvenance = "LOCAL_MODIFIED";
    durableSnapshot = existingEntry.durableSnapshot || cloneDocumentOcrExtraction(existing);
  } else if (existingEntry.provenance === "OFFLINE_CACHED") {
    newProvenance = "OFFLINE_CACHED";
  } else if (existingEntry.provenance === "PERSISTENCE_UNKNOWN") {
    newProvenance = "PERSISTENCE_UNKNOWN";
  } else if (existingEntry.provenance === "LOCAL_MODIFIED") {
    newProvenance = "LOCAL_MODIFIED";
  }

  // Store isolated clone into vault using Map semantics
  const nextGen = getNextDocumentGeneration(existing.documentId);
  const token = generateRevisionToken(existing.documentId, globalVaultEpoch);
  inMemoryExtractionsVault.set(existing.documentId, {
    extraction: updated,
    provenance: newProvenance,
    updatedAt: Date.now(),
    generation: nextGen,
    revisionToken: token,
    durableSnapshot,
  });

  return originalValue;
}

/**
 * Updates an in-memory vault record after a successful durable database field correction.
 * Promotes provenance to PERSISTED and clears any temporary durableSnapshot delta.
 * If expectedGeneration is provided and the cache generation has already advanced beyond it,
 * rejects stale cache publication without mutating the newer cache entry, while truthfully
 * returning databaseOutcome: "COMMITTED" and cacheOutcome: "REJECTED_STALE".
 */
export function applyDurableFieldCorrection(
  documentId: string,
  fieldName: string,
  correctedValue: string,
  correctionDto: DocumentFieldCorrectionDto,
  expectedGeneration?: number
): { databaseOutcome: DatabaseWriteOutcome; cacheOutcome: CachePublicationOutcome } {
  const existingEntry = inMemoryExtractionsVault.get(documentId);
  if (!existingEntry) {
    return { databaseOutcome: "COMMITTED", cacheOutcome: "NOT_APPLICABLE" };
  }

  // If caller provided an expected base generation and cache has advanced past it:
  if (expectedGeneration !== undefined && existingEntry.generation > expectedGeneration) {
    // Preserve the newer cache entry, reject stale correction publication
    return { databaseOutcome: "COMMITTED", cacheOutcome: "REJECTED_STALE" };
  }

  const updated = cloneDocumentOcrExtraction(existingEntry.extraction);

  if (fieldName === "fdrNumber") {
    updated.extractedFdrNumber = correctedValue;
    if (updated.candidates?.fdrNumber) {
      updated.candidates.fdrNumber.value = correctedValue;
      updated.candidates.fdrNumber.rawValue = correctedValue;
    }
  } else if (fieldName === "amount") {
    const parsed = parseFloat(correctedValue);
    updated.extractedAmount = Number.isFinite(parsed) ? parsed : null;
    if (updated.candidates?.amount) {
      updated.candidates.amount.value = updated.extractedAmount;
      updated.candidates.amount.rawValue = correctedValue;
    }
  } else if (fieldName === "bankName") {
    updated.extractedBankName = correctedValue;
    if (updated.candidates?.bankName) {
      updated.candidates.bankName.value = correctedValue;
      updated.candidates.bankName.rawValue = correctedValue;
    }
  } else if (fieldName === "ifsc") {
    updated.extractedIfsc = correctedValue;
    if (updated.candidates?.ifsc) {
      updated.candidates.ifsc.value = correctedValue;
      updated.candidates.ifsc.rawValue = correctedValue;
    }
  } else if (fieldName === "issueDate") {
    updated.extractedIssueDate = correctedValue;
    if (updated.candidates?.issueDate) {
      updated.candidates.issueDate.value = correctedValue;
      updated.candidates.issueDate.rawValue = correctedValue;
    }
  } else if (fieldName === "maturityDate") {
    updated.extractedMaturityDate = correctedValue;
    if (updated.candidates?.maturityDate) {
      updated.candidates.maturityDate.value = correctedValue;
      updated.candidates.maturityDate.rawValue = correctedValue;
    }
  }

  if (!updated.corrections) {
    updated.corrections = [];
  }
  updated.corrections.push(recursiveDeepClone(correctionDto));

  const nextGen = getNextDocumentGeneration(documentId);
  const token = generateRevisionToken(documentId, globalVaultEpoch);
  inMemoryExtractionsVault.set(documentId, {
    extraction: updated,
    provenance: "PERSISTED",
    updatedAt: Date.now(),
    generation: nextGen,
    revisionToken: token,
    durableSnapshot: undefined,
  });

  return { databaseOutcome: "COMMITTED", cacheOutcome: "PUBLISHED" };
}

/**
 * Records a reviewer manual correction to an extracted field, preserving original values and rationale.
 * Guarantees atomic transaction execution and post-commit cache publication.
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

  if (!isDatabaseExpectedOnline()) {
    // Database known offline: execute offline field correction directly
    const existingEntry = findCachedExtraction(extractionId);
    if (existingEntry) {
      const existing = existingEntry.extraction;
      if (fieldName === "fdrNumber") originalValue = existing.extractedFdrNumber;
      else if (fieldName === "amount") originalValue = existing.extractedAmount ? String(existing.extractedAmount) : null;
      else if (fieldName === "bankName") originalValue = existing.extractedBankName;
      else if (fieldName === "issueDate") originalValue = existing.extractedIssueDate;
      else if (fieldName === "maturityDate") originalValue = existing.extractedMaturityDate;
      else if (fieldName === "ifsc") originalValue = existing.extractedIfsc;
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

    applyOfflineFieldCorrection(extractionId, fieldName, correctedValue, dto);
    return dto;
  }

  let phase: WriteOperationPhase = "LOOKUP";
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

      // Update extracted field to corrected value (exact Prisma Decimal for amount)
      const updateData: Record<string, unknown> = {};
      if (fieldName === "fdrNumber") updateData.extractedFdrNumber = correctedValue;
      else if (fieldName === "amount") updateData.extractedAmount = toInrDecimal(correctedValue);
      else if (fieldName === "bankName") updateData.extractedBankName = correctedValue;
      else if (fieldName === "issueDate") updateData.extractedIssueDate = new Date(correctedValue);
      else if (fieldName === "maturityDate") updateData.extractedMaturityDate = new Date(correctedValue);
      else if (fieldName === "ifsc") updateData.extractedIfsc = correctedValue;

      phase = "COMMIT";
      // Wrap in atomic interactive transaction: all database mutations + chained audit succeed or rollback together
      await prisma.$transaction(async (tx) => {
        await tx.documentExtraction.update({
          where: { id: extractionId },
          data: updateData,
        });

        await tx.documentFieldCorrection.create({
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

        await recordFdrAuditLogTx(tx, {
          fdrId,
          institutionId,
          actorId: reviewer.userId,
          actorName: reviewer.userName,
          actorRole: reviewer.userRole,
          action: "DOCUMENT_EXTRACTION_CORRECTED",
          entityType: "DOCUMENT_EXTRACTION",
          entityId: extractionId,
          correlationId: correctionId,
          reason: justification,
          beforeState: { [fieldName]: originalValue },
          afterState: { [fieldName]: correctedValue },
          details: {
            fieldName,
            originalValue,
            correctedValue,
            justification,
          },
        });
      });

      // Update in-memory cache strictly AFTER outer transaction resolves (Phase C)
      const existingEntry = findCachedExtraction(extractionId);
      if (existingEntry) {
        applyDurableFieldCorrection(
          existingEntry.extraction.documentId,
          fieldName,
          correctedValue,
          {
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
          },
          existingEntry.generation
        );
      }
    } else {
      // Extraction not in database: fallback to offline in-memory vault
      const existingEntry = findCachedExtraction(extractionId);
      if (existingEntry) {
        const existing = existingEntry.extraction;
        if (fieldName === "fdrNumber") originalValue = existing.extractedFdrNumber;
        else if (fieldName === "amount") originalValue = existing.extractedAmount ? String(existing.extractedAmount) : null;
        else if (fieldName === "bankName") originalValue = existing.extractedBankName;
        else if (fieldName === "issueDate") originalValue = existing.extractedIssueDate;
        else if (fieldName === "maturityDate") originalValue = existing.extractedMaturityDate;
        else if (fieldName === "ifsc") originalValue = existing.extractedIfsc;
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

      applyOfflineFieldCorrection(extractionId, fieldName, correctedValue, dto);
      return dto;
    }
  } catch (err: unknown) {
    const classification = classifyPrismaWriteFailure(err, phase);
    if (classification === "AMBIGUOUS_WRITE_OUTCOME") {
      // Ambiguous outcome on commit: mark cache entry as PERSISTENCE_UNKNOWN
      const existingEntry = findCachedExtraction(extractionId);
      if (existingEntry) {
        const nextGen = getNextDocumentGeneration(existingEntry.extraction.documentId);
        const token = generateRevisionToken(existingEntry.extraction.documentId, globalVaultEpoch);
        inMemoryExtractionsVault.set(existingEntry.extraction.documentId, {
          extraction: existingEntry.extraction,
          provenance: "PERSISTENCE_UNKNOWN",
          updatedAt: Date.now(),
          generation: nextGen,
          revisionToken: token,
          durableSnapshot: existingEntry.durableSnapshot,
        });
      }
    } else {
      // Database offline fallback: update in-memory vault through controlled mutation boundary
      const existingEntry = findCachedExtraction(extractionId);
      if (existingEntry) {
        const existing = existingEntry.extraction;
        if (fieldName === "fdrNumber") originalValue = existing.extractedFdrNumber;
        else if (fieldName === "amount") originalValue = existing.extractedAmount ? String(existing.extractedAmount) : null;
        else if (fieldName === "bankName") originalValue = existing.extractedBankName;
        else if (fieldName === "issueDate") originalValue = existing.extractedIssueDate;
        else if (fieldName === "maturityDate") originalValue = existing.extractedMaturityDate;
        else if (fieldName === "ifsc") originalValue = existing.extractedIfsc;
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

      applyOfflineFieldCorrection(extractionId, fieldName, correctedValue, dto);
      return dto;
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
