/**
 * SIH26265 FDR Guardian AI - Core Domain Types and API Contracts
 */

export type FdrVerificationState = "PENDING" | "VERIFIED" | "DEFICIENT" | "REJECTED";

export type FdrAdministrativeState =
  | "PLEDGED_ACTIVE"
  | "MATURED_PENDING_ACTION"
  | "RENEWED"
  | "RELEASE_PENDING"
  | "RELEASED"
  | "FORFEITED_ENCASHED";

export type FdrRenewalState =
  | "ORIGINAL"
  | "RENEWAL_REQUESTED"
  | "RENEWAL_IN_PROGRESS"
  | "RENEWED_ACTIVE"
  | "REPLACED_SUPERSEDED";

export type FdrDocumentType =
  | "FDR_CERTIFICATE_SCAN"
  | "BANK_CONFIRMATION_LETTER"
  | "LIEN_ENDORSEMENT"
  | "TRIPARTITE_AGREEMENT"
  | "RENEWAL_ADVICE"
  | "NOC_RELEASE_ORDER";

export type AlertSeverity = "CRITICAL" | "WARNING" | "INFO";

export type AlertType =
  | "MATURITY_CRITICAL_30D"
  | "MATURITY_WARNING_60D"
  | "EXPIRED_NO_RENEWAL"
  | "LIEN_MISSING"
  | "STATUTORY_DEFICIT"
  | "UNRESOLVED_DISCREPANCY"
  | "RENEWAL_EVIDENCE_MISSING";

export type ReleaseRequestStatus =
  | "SUBMITTED"
  | "UNDER_SCRUTINY"
  | "COMMITTEE_REVIEW"
  | "APPROVED"
  | "REJECTED"
  | "DISBURSED";

export interface FdrInstrumentDto {
  id: string;
  institutionId: string;
  institutionName: string;
  fdrNumber: string;
  bankName: string;
  branchName: string;
  ifscCode: string;
  amount: number; // in INR
  issueDate: string; // ISO string
  maturityDate: string; // ISO string
  tenureMonths: number;
  interestRate: number; // Percentage
  jointHolderName: string;
  isLienMarked: boolean;
  lienConfirmedAt?: string | null;
  verificationState: FdrVerificationState;
  administrativeState: FdrAdministrativeState;
  renewalState: FdrRenewalState;
  predecessorId?: string | null;
  daysToMaturity: number;
  maturityStatus: "EXPIRED" | "CRITICAL_30D" | "WARNING_60D" | "NORMAL";
  documentsCount: number;
  alertsCount: number;
  createdAt: string;
  updatedAt: string;
}

// =============================================================================
// CANONICAL HIERARCHICAL OCR RESULT SCHEMA & TYPE CONTRACTS (STAGE B)
// =============================================================================

/**
 * Coordinate space of raw extracted bounding boxes.
 * Distinguishes raster image pixels from PDF vector points (72 DPI).
 */
export type OcrCoordinateSpace = "RASTER_PIXEL" | "PDF_POINT";

/**
 * Original source bounding box representation with explicit coordinate space
 * and parent dimension context. Top-left origin: (0, 0).
 */
export interface OcrBoundingBox {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  coordinateSpace: OcrCoordinateSpace;
  sourceWidth: number;
  sourceHeight: number;
}

/**
 * Normalized bounding box where all coordinates are finite numbers in [0, 1].
 * Top-left origin: (0.0, 0.0) to bottom-right (1.0, 1.0).
 * Facilitates cross-resolution rendering across high-DPI viewports.
 */
export interface OcrNormalizedBoundingBox {
  x0Norm: number; // In inclusive interval [0, 1]
  y0Norm: number; // In inclusive interval [0, 1]
  x1Norm: number; // In inclusive interval [0, 1]
  y1Norm: number; // In inclusive interval [0, 1]
}

/**
 * Atomic recognized word token with stable ID, reading order, and genuine confidence.
 */
export interface OcrWord {
  id: string; // Deterministic, unique word identifier (e.g. "p1_w0004")
  text: string; // Exact recognized text from engine
  normalizedText?: string; // Trimmed or canonicalized text if applicable
  pageNumber: number; // 1-based page index
  readingOrder: number; // 0-based sequential reading order within page
  bbox?: OcrBoundingBox; // Original coordinates when available
  bboxNorm?: OcrNormalizedBoundingBox; // Normalized [0, 1] coordinates
  confidence: number | null; // OCR engine recognition certainty (0.0 to 1.0 or 0 to 100). Null if not provided.
  lineId?: string; // Reference to enclosing OcrLine ID
  blockId?: string; // Reference to enclosing OcrBlock ID
  recognitionSource: "NATIVE_PDF_TEXT" | "RASTER_OCR" | "HYBRID";
  language?: string; // e.g. "eng"
}

/**
 * Recognized text line composed of ordered word tokens.
 */
export interface OcrLine {
  id: string; // Unique line identifier (e.g. "p1_l0001")
  pageNumber: number; // 1-based page index
  blockId?: string; // Reference to enclosing OcrBlock ID
  readingOrder: number; // 0-based sequential reading order within page
  text: string; // Full line text
  words: OcrWord[]; // Constituent word tokens
  bbox?: OcrBoundingBox; // Line-enclosing bounding box
  bboxNorm?: OcrNormalizedBoundingBox; // Normalized line bounding box
  confidence: number | null; // Mean confidence across words, null if unavailable
}

/**
 * Categorical semantic block classification.
 */
export type OcrBlockType =
  | "HEADING"
  | "PARAGRAPH"
  | "TABLE"
  | "KEY_VALUE"
  | "HEADER"
  | "FOOTER"
  | "UNKNOWN";

/**
 * Structural inference provenance recording whether block semantics were reported
 * directly by the OCR engine or inferred heuristically by the application.
 */
export interface OcrStructuralInference {
  inferredBy: string; // e.g. "TESSERACT_LAYOUT_ANALYSIS" | "GEOMETRIC_HEURISTIC" | "UNINFERRED"
  confidence?: number | null; // Confidence in structural classification (0.0 to 1.0)
  isEstimated: boolean; // True if inferred heuristically rather than engine-declared
  details?: string;
}

/**
 * Structural document block (e.g. paragraph, table, key-value section) containing text lines.
 */
export interface OcrBlock {
  id: string; // Unique block identifier (e.g. "p1_b0001")
  pageNumber: number; // 1-based page index
  blockType: OcrBlockType;
  readingOrder: number; // 0-based sequential reading order within page
  text: string; // Full aggregated text of the block
  lines: OcrLine[]; // Constituent lines
  bbox?: OcrBoundingBox; // Block-enclosing bounding box
  bboxNorm?: OcrNormalizedBoundingBox; // Normalized block bounding box
  confidence: number | null; // Mean confidence across block lines
  structuralInference?: OcrStructuralInference;
}

/**
 * Warning code categories representing scan degradation, rotation, or sparse text.
 */
export type OcrQualityWarningCode =
  | "POOR_SCAN_QUALITY"
  | "LOW_MEAN_CONFIDENCE"
  | "ROTATED_CONTENT"
  | "SPARSE_TEXT"
  | "UNSUPPORTED_LANGUAGE"
  | "CROPPED_MARGINS"
  | "POSSIBLE_OCCLUSION"
  | "HIGH_SKEW_DETECTED"
  | "PARTIAL_OCR_TIMEOUT"
  | "PAGE_OCR_FAILED"
  | "PAGE_LIMIT_TRUNCATED"
  | "PARTIAL_OCR_RESULT";

/**
 * Individual quality warning associated with a page or entire document.
 */
export interface OcrQualityWarning {
  code: OcrQualityWarningCode;
  message: string;
  pageNumber?: number;
  severity: "INFO" | "WARNING" | "CRITICAL";
  evidenceDetails?: string;
}

export type OcrQualityWarnings = OcrQualityWarning[];

/**
 * Document page containing hierarchical blocks, lines, and words.
 */
export interface OcrPage {
  pageIndex: number; // 0-based page index
  pageNumber: number; // 1-based page index
  width: number; // Page width in pixels or points
  height: number; // Page height in pixels or points
  coordinateSpace: OcrCoordinateSpace;
  rotation: number; // 0, 90, 180, 270 degrees
  isDigital: boolean; // True if page contained born-digital vector text
  hasRasterOcr: boolean; // True if page was processed via raster OCR
  fullText: string; // Complete text of the page
  readingOrder: number; // 0-based sequential reading order across document
  blocks: OcrBlock[];
  lines: OcrLine[];
  words: OcrWord[];
  qualityWarnings?: OcrQualityWarning[];
  fallbackReason?: string;
  status?: "COMPLETED" | "PARTIAL" | "FAILED";
  error?: OcrEngineError;
}

/**
 * Categorical failure classifications for OCR operations.
 */
export type OcrErrorCode =
  | "INPUT_INVALID"
  | "UNSUPPORTED_FORMAT"
  | "PDF_PARSE_FAILED"
  | "RASTERIZATION_FAILED"
  | "OCR_INITIALIZATION_FAILED"
  | "OCR_RECOGNITION_FAILED"
  | "OCR_TIMEOUT"
  | "OCR_CANCELLED"
  | "RESOURCE_LIMIT_EXCEEDED"
  | "INTERNAL_ERROR";

/**
 * Structured, typed error representation for OCR failures.
 */
export interface OcrEngineError {
  category: OcrErrorCode;
  code: string;
  message: string;
  details?: Record<string, unknown> | string;
  retryable: boolean;
  timestamp: string;
  stackSnippet?: string;
}

/**
 * Comprehensive engine execution metadata and telemetry.
 */
export interface OcrProcessingMetadata {
  engineName: string; // e.g. "Tesseract.js (WASM Core)"
  engineVersion: string; // e.g. "7.0.0"
  pipelineMode: "NATIVE_PDF" | "RASTER_OCR" | "HYBRID_PER_PAGE" | "IMAGE_OCR";
  languageConfig: string; // e.g. "eng"
  startedAt: string; // ISO 8601
  completedAt: string; // ISO 8601
  durationMs: number;
  pageCount: number;
  nativeTextLength: number;
  ocrTextLength: number;
  preprocessingApplied?: string[];
  processedPagesCount?: number;
  excludedPagesCount?: number;
  pageLimit?: number;
  isMixed?: boolean;
}

/**
 * Strict canonical status for candidate FDR fields.
 */
export type OcrFieldStatus =
  | "FOUND"
  | "LOW_CONFIDENCE"
  | "NOT_FOUND"
  | "AMBIGUOUS"
  | "CONFLICT"
  | "INVALID_FORMAT";

/**
 * Explicit confidence measurement state for OCR processing results and fields.
 */
export type OcrConfidenceStatus =
  | "MEASURED"
  | "UNMEASURED"
  | "FAILED"
  | "LEGACY_UNKNOWN";

/**
 * Permitted confidence statuses produced by modern active OCR pipeline execution (new or reprocessed documents).
 * Crucially excludes 'LEGACY_UNKNOWN', which is reserved exclusively for historical records.
 */
export type OcrPipelineConfidenceStatus = "MEASURED" | "UNMEASURED" | "FAILED";

/**
 * Canonical permitted array of active OCR pipeline confidence statuses.
 */
export const OCR_PIPELINE_CONFIDENCE_STATUSES = [
  "MEASURED",
  "UNMEASURED",
  "FAILED",
] as const;

/**
 * Type guard for OcrPipelineConfidenceStatus.
 */
export function isPipelineOcrConfidenceStatus(value: unknown): value is OcrPipelineConfidenceStatus {
  return (
    typeof value === "string" &&
    (OCR_PIPELINE_CONFIDENCE_STATUSES as readonly string[]).includes(value as OcrPipelineConfidenceStatus)
  );
}

/**
 * Canonical permitted array of OCR confidence statuses.
 */
export const VALID_OCR_CONFIDENCE_STATUSES = [
  "MEASURED",
  "UNMEASURED",
  "FAILED",
  "LEGACY_UNKNOWN",
] as const;

/**
 * Type guard for OcrConfidenceStatus.
 */
export function isValidOcrConfidenceStatus(value: unknown): value is OcrConfidenceStatus {
  return (
    typeof value === "string" &&
    (VALID_OCR_CONFIDENCE_STATUSES as readonly string[]).includes(value)
  );
}

/**
 * Canonical resolution boundary for OCR confidence status.
 *
 * Rules:
 * 1. An explicitly persisted valid status ("MEASURED", "UNMEASURED", "FAILED", "LEGACY_UNKNOWN") must be preserved.
 * 2. A genuinely null or undefined database status must remain null (never silently replaced with a fabricated status).
 * 3. Never infer LEGACY_UNKNOWN from confidenceScore === 0.0 alone; a numeric zero does not prove legacy provenance.
 * 4. Unexpected non-null values are rejected at the data boundary and normalized to null,
 *    preventing invalid values from passing through via type assertions, while refusing to
 *    silently convert unknown values into MEASURED, UNMEASURED, or LEGACY_UNKNOWN.
 */
export function resolveOcrConfidenceStatus(rawStatus: unknown): OcrConfidenceStatus | null {
  if (rawStatus === null || rawStatus === undefined) {
    return null;
  }
  if (isValidOcrConfidenceStatus(rawStatus)) {
    return rawStatus;
  }
  return null;
}

/**
 * Diagnostic indicator distinguishing valid, genuinely null, and anomalous stored states.
 */
export type OcrConfidenceDiagnostic =
  | "VALID_STATUS"
  | "GENUINELY_NULL"
  | "INVALID_STATUS_VALUE"
  | "SCORE_OUT_OF_RANGE"
  | "SCORE_NON_FINITE";

/**
 * Result structure produced by canonical confidence resolution.
 */
export interface OcrConfidenceResolution {
  confidenceStatus: OcrConfidenceStatus | null;
  confidenceScore: number | null;
  /**
   * Diagnostic indicator distinguishing valid, genuinely null, and anomalous stored states.
   * - "VALID_STATUS": An explicitly contracted status was validated and preserved.
   * - "GENUINELY_NULL": Database status was null/undefined (truthfully preserved without fabrication).
   * - "INVALID_STATUS_VALUE": Stored status was non-null but not a permitted OcrConfidenceStatus.
   * - "SCORE_OUT_OF_RANGE": Numeric confidence score fell outside valid [0.0, 1.0] interval.
   * - "SCORE_NON_FINITE": Confidence score was NaN or non-finite.
   */
  diagnostic: OcrConfidenceDiagnostic;
  /**
   * Explanatory diagnostic message when a stored status or score violates contractual invariants.
   */
  diagnosticMessage?: string;
}

/**
 * Canonical normalization boundary for the (confidenceStatus, confidenceScore) pair across all response boundaries.
 *
 * Invariants:
 * 1. Status is resolved via canonical resolveOcrConfidenceStatus().
 * 2. MEASURED retains its associated confidence score without alteration (including 0.0 or non-zero float).
 * 3. UNMEASURED and FAILED preserve a nullable confidence score (null if unmeasured or failed).
 * 4. LEGACY_UNKNOWN preserves its legacy score representation (e.g. 0.0).
 * 5. Genuinely null status preserves its score without inferring LEGACY_UNKNOWN from score === 0.0.
 * 6. Non-finite scores (NaN, Infinity, -Infinity) are normalized to null with diagnostic 'SCORE_NON_FINITE'.
 * 7. Out-of-range scores (< 0.0 or > 1.0) are normalized to null with diagnostic 'SCORE_OUT_OF_RANGE'.
 * 8. A genuinely null status and an invalid status are distinguished via .diagnostic ('GENUINELY_NULL' vs 'INVALID_STATUS_VALUE').
 * 9. Anomalous diagnostics are observable via structured console warning without logging sensitive document data.
 */
export function resolveOcrConfidencePair(
  rawStatus: unknown,
  rawScore: number | null | undefined,
  context?: { documentId?: string }
): OcrConfidenceResolution {
  // 1. Differentiate genuinely null vs invalid non-null status
  let confidenceStatus: OcrConfidenceStatus | null = null;
  let diagnostic: OcrConfidenceDiagnostic = "VALID_STATUS";
  let diagnosticMessage: string | undefined = undefined;

  if (rawStatus === null || rawStatus === undefined) {
    confidenceStatus = null;
    diagnostic = "GENUINELY_NULL";
  } else if (isValidOcrConfidenceStatus(rawStatus)) {
    confidenceStatus = rawStatus;
    diagnostic = "VALID_STATUS";
  } else {
    // Unexpected non-null status string: explicitly observable as INVALID_STATUS_VALUE
    confidenceStatus = null;
    diagnostic = "INVALID_STATUS_VALUE";
    diagnosticMessage = `Stored confidenceStatus '${String(rawStatus)}' is not a canonical OcrConfidenceStatus. Rejected at boundary.`;
  }

  // 2. Score validation & normalization
  let confidenceScore: number | null = null;

  if (confidenceStatus === "UNMEASURED" || confidenceStatus === "FAILED") {
    // UNMEASURED and FAILED extractions must strictly retain null score
    confidenceScore = null;
  } else if (rawScore === null || rawScore === undefined) {
    confidenceScore = null;
  } else if (typeof rawScore === "number") {
    if (!Number.isFinite(rawScore)) {
      confidenceScore = null;
      if (diagnostic === "VALID_STATUS" || diagnostic === "GENUINELY_NULL") {
        diagnostic = "SCORE_NON_FINITE";
        diagnosticMessage = `Stored confidenceScore is non-finite (${String(rawScore)}). Normalized to null.`;
      }
    } else if (rawScore < 0.0 || rawScore > 1.0) {
      confidenceScore = null; // Stage I.4.4: Invalid out-of-range scores normalized to null in resolved pair
      if (diagnostic === "VALID_STATUS" || diagnostic === "GENUINELY_NULL") {
        diagnostic = "SCORE_OUT_OF_RANGE";
        diagnosticMessage = `Stored confidenceScore (${rawScore}) is outside canonical [0.0, 1.0] interval. Normalized to null.`;
      }
    } else {
      // Valid finite score within [0.0, 1.0] preserved exactly without rounding
      confidenceScore = rawScore;
    }
  } else {
    confidenceScore = null;
  }

  // 3. Observable diagnostic logging for anomalies (preserves privacy: no PII, text, or bank data)
  if (
    diagnostic === "INVALID_STATUS_VALUE" ||
    diagnostic === "SCORE_OUT_OF_RANGE" ||
    diagnostic === "SCORE_NON_FINITE"
  ) {
    const docPrefix = context?.documentId ? `[doc:${context.documentId}] ` : "";
    console.warn(`[OCR_CONFIDENCE_DIAGNOSTIC] ${docPrefix}${diagnostic}: ${diagnosticMessage}`);
  }

  return {
    confidenceStatus,
    confidenceScore,
    diagnostic,
    ...(diagnosticMessage ? { diagnosticMessage } : {}),
  };
}

/**
 * Validation message documenting syntactic or cross-field validation outcomes.
 */
export interface OcrFieldValidationMessage {
  rule: string;
  severity: "INFO" | "WARNING" | "ERROR";
  message: string;
}

/**
 * Explicit evidence linkage for an extracted candidate field.
 */
export interface OcrFieldEvidence {
  pageNumber: number;
  supportingTextSnippet: string | null;
  evidenceWordIds: string[];
  boundingBox?: OcrBoundingBox | null;
  normalizedBoundingBox?: OcrNormalizedBoundingBox | null;
  extractionMethod:
    | "EXACT_REGEX"
    | "CONTEXTUAL_LABEL"
    | "KEY_VALUE_PROXIMITY"
    | "TABLE_CELL"
    | "HEURISTIC"
    | "FALLBACK_SCAN";
}

/**
 * Strongly typed extracted candidate field for FDR statutory scrutiny.
 */
export interface OcrFieldCandidate<T = string | number | null> {
  field: string;
  value: T;
  rawValue: string | null;
  normalizedValue?: T;
  confidence: number | null; // Nullable if engine does not supply confidence
  confidenceStatus?: OcrConfidenceStatus;
  status: OcrFieldStatus;
  pageNumber: number;
  boundingBox?: OcrBoundingBox | null;
  normalizedBoundingBox?: OcrNormalizedBoundingBox | null;
  evidenceText: string | null;
  evidenceWordIds: string[];
  extractionMethod: string;
  validationMessages: OcrFieldValidationMessage[];
  competingCandidates?: OcrFieldCandidate<T>[];
}

/**
 * The 12 standard statutory FDR fields scrutinized for regulatory clearance.
 */
export interface OcrStandardFields {
  fdrNumber: OcrFieldCandidate<string | null>;
  bankName: OcrFieldCandidate<string | null>;
  branchName: OcrFieldCandidate<string | null>;
  ifsc: OcrFieldCandidate<string | null>;
  amount: OcrFieldCandidate<number | null>;
  amountInWords: OcrFieldCandidate<string | null>;
  issueDate: OcrFieldCandidate<string | null>;
  maturityDate: OcrFieldCandidate<string | null>;
  institutionName: OcrFieldCandidate<string | null>;
  tenureText: OcrFieldCandidate<string | null>;
  interestRate: OcrFieldCandidate<number | null>;
  lienEndorsementText: OcrFieldCandidate<string | null>;
}

/**
 * Canonical top-level Document OCR Result representation.
 */
export interface OcrDocumentResult {
  documentId: string;
  fileSha256?: string;
  mimeType: string;
  pageCount: number;
  fullText: string;
  pages: OcrPage[];
  words: OcrWord[]; // Derived flat view of all constituent words in reading order
  lines: OcrLine[]; // Derived flat view of all lines
  blocks: OcrBlock[]; // Derived flat view of all blocks
  fieldCandidates?: OcrStandardFields | null; // Canonical fields or null on failed recognition
  status: "PENDING" | "PROCESSING" | "COMPLETED" | "PARTIAL" | "FAILED";
  isMixed?: boolean;
  processingMetadata: OcrProcessingMetadata;
  warnings: OcrQualityWarning[];
  error?: OcrEngineError;
  discrepancies?: Array<{
    field: string;
    description: string;
    severity: "CRITICAL" | "HIGH" | "MEDIUM" | "LOW";
  }>;
}

// =============================================================================
// BACKWARD-COMPATIBLE ADAPTER INTERFACES
// =============================================================================

export type ExtractedFieldValidationStatus =
  | "CANDIDATE"
  | "AMBIGUOUS"
  | "NOT_FOUND"
  | "FOUND"
  | "LOW_CONFIDENCE"
  | "CONFLICT"
  | "INVALID_FORMAT";

export interface ExtractedFieldCandidate<T = string | number | null> {
  field: string;
  value: T;
  rawValue: string | null;
  confidence: number | null; // 0.0 to 1.0 (actual OCR engine confidence) or null when unmeasured/unavailable
  confidenceStatus?: OcrConfidenceStatus;
  sourcePage: number;
  supportingTextSnippet: string | null;
  boundingBox?: { x0: number; y0: number; x1: number; y1: number } | null;
  validationStatus: ExtractedFieldValidationStatus;
  normalizedValue?: T;
  normalizedBoundingBox?: OcrNormalizedBoundingBox | null;
  evidenceWordIds?: string[];
  extractionMethod?: string;
  validationMessages?: OcrFieldValidationMessage[];
  competingCandidates?: ExtractedFieldCandidate<T>[];
}

export interface DocumentFieldCorrectionDto {
  id: string;
  extractionId: string;
  fieldName: string;
  originalValue: string | null;
  correctedValue: string;
  correctedByUserId: string;
  correctedByUserName: string;
  correctedByUserRole: string;
  justification: string;
  createdAt: string;
}

export interface OcrStandardFieldCandidates {
  fdrNumber: ExtractedFieldCandidate<string | null>;
  bankName: ExtractedFieldCandidate<string | null>;
  institutionName: ExtractedFieldCandidate<string | null>;
  amount: ExtractedFieldCandidate<number | null>;
  issueDate: ExtractedFieldCandidate<string | null>;
  maturityDate: ExtractedFieldCandidate<string | null>;
  ifsc: ExtractedFieldCandidate<string | null>;
  branchName?: ExtractedFieldCandidate<string | null>;
  amountInWords?: ExtractedFieldCandidate<string | null>;
  tenureText?: ExtractedFieldCandidate<string | null>;
  interestRate?: ExtractedFieldCandidate<number | null>;
  lienEndorsementText?: ExtractedFieldCandidate<string | null>;
}

export interface DocumentOcrExtractionResultDto {
  id: string;
  documentId: string;
  extractedFdrNumber: string | null;
  extractedAmount: number | null;
  extractedBankName: string | null;
  extractedIfsc: string | null;
  extractedIssueDate: string | null;
  extractedMaturityDate: string | null;
  extractedInstitutionName: string | null;
  extractedBranchName?: string | null;
  extractedAmountInWords?: string | null;
  extractedInterestRate?: number | null;
  extractedTenure?: string | null;
  extractedLienEndorsement?: string | null;
  discrepancies?: Array<{
    field: string;
    description: string;
    severity: "CRITICAL" | "HIGH" | "MEDIUM" | "LOW";
  }>;
  confidenceScore: number | null; // Float in [0.0, 1.0] or null if unavailable / failed recognition
  confidenceStatus?: OcrConfidenceStatus | null;
  diagnostic?: OcrConfidenceDiagnostic;
  diagnosticMessage?: string;
  ocrEngine: string;
  ocrVersion: string;
  processingDurationMs: number;
  extractedText: string;
  pageCount: number;
  status: "COMPLETED" | "PARTIAL" | "FAILED";
  candidates?: OcrStandardFieldCandidates | null;
  corrections: DocumentFieldCorrectionDto[];
  words?: Array<{
    id?: string;
    text: string;
    confidence: number | null;
    bbox?: { x0: number; y0: number; x1: number; y1: number };
    page?: number;
    source?: "NATIVE_PDF_TEXT" | "RASTER_OCR";
  }>;
  pipelineMode?: "NATIVE_PDF" | "RASTER_OCR" | "HYBRID_PER_PAGE" | "IMAGE_OCR";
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
  createdAt: string;

  // Stage B canonical hierarchy extensions (optional for backward compatibility)
  documentResult?: OcrDocumentResult;
  hierarchy?: OcrDocumentResult;
  pages?: OcrPage[];
  lines?: OcrLine[];
  blocks?: OcrBlock[];

  // Stage I.5.2.7 persistence provenance metadata
  persistenceProvenance?: OcrPersistenceProvenance;
}

/**
 * Canonical persistence provenance of an OCR extraction result.
 * Truthfully reflects the durable storage status of the record.
 */
export type OcrPersistenceProvenance =
  | "PERSISTED"            // Confirmed committed in PostgreSQL
  | "OFFLINE_CACHED"       // Local in-memory cache only (intentional offline or confirmed pre-write transport drop)
  | "LOCAL_MODIFIED"       // Offline modification/correction of a previously persisted or offline extraction
  | "PERSISTENCE_UNKNOWN"; // Ambiguous outcome: write was dispatched or timed out, commit state uncertain

/**
 * Explicit terminal lifecycle states for staged cache publication handles.
 */
export type StagedPublicationState = "STAGED" | "COMMITTED" | "ABORTED" | "REJECTED_STALE";

/**
 * Read-only receipt returned to callers inside a transactional staging scope.
 * Structurally encapsulates internal lifecycle operations without exposing commit() or abort().
 */
export interface OcrStagedReceipt {
  readonly documentId: string;
  readonly candidate: PipelineDocumentOcrExtractionResultDto;
  readonly state: StagedPublicationState;
  readonly generation: number;
}

/**
 * Scoped staging interface provided to transaction callbacks.
 * Enforces transaction-local staging while strictly forbidding callback-driven global publication.
 */
export interface OcrStagingScope {
  stage: (
    documentId: string,
    result: PipelineDocumentOcrExtractionResultDto,
    tx: unknown
  ) => Promise<OcrStagedReceipt>;
  getStagedCount: () => number;
}

/**
 * Strongly typed extraction result produced by active OCR pipeline execution (new or reprocessed).
 * Structurally requires a valid OcrPipelineConfidenceStatus ("MEASURED" | "UNMEASURED" | "FAILED")
 * and strictly excludes "LEGACY_UNKNOWN", "null", or "undefined".
 */
export interface PipelineDocumentOcrExtractionResultDto
  extends Omit<DocumentOcrExtractionResultDto, "confidenceStatus"> {
  confidenceStatus: OcrPipelineConfidenceStatus;
}

/**
 * Authoritative outcome of the PostgreSQL database transaction.
 */
export type DatabaseWriteOutcome = "COMMITTED" | "ROLLED_BACK" | "UNKNOWN";

/**
 * Independent outcome of the in-memory cache publication step.
 * Crucially decoupled from DatabaseWriteOutcome: cache stale rejection after commit
 * must never be represented as a database transaction rollback.
 */
export type CachePublicationOutcome = "PUBLISHED" | "REJECTED_STALE" | "NOT_APPLICABLE";

/**
 * Outcome of an OCR extraction persistence attempt.
 * Truthfully distinguishes between durable PostgreSQL persistence, temporary in-memory caching,
 * local offline modifications, ambiguous write outcomes, and explicitly separates database transaction
 * outcome from in-memory cache publication outcome.
 */
export type ExtractionPersistenceOutcome =
  | {
      status: "PERSISTED";
      documentId: string;
      provenance?: "PERSISTED";
      databaseOutcome?: DatabaseWriteOutcome;
      cacheOutcome?: CachePublicationOutcome;
      reason?: string;
    }
  | {
      status: "OFFLINE_CACHED";
      documentId: string;
      provenance?: "OFFLINE_CACHED";
      databaseOutcome?: DatabaseWriteOutcome;
      cacheOutcome?: CachePublicationOutcome;
      reason?: string;
    }
  | {
      status: "LOCAL_MODIFIED";
      documentId: string;
      provenance?: "LOCAL_MODIFIED";
      databaseOutcome?: DatabaseWriteOutcome;
      cacheOutcome?: CachePublicationOutcome;
      reason?: string;
    }
  | {
      status: "PERSISTENCE_UNKNOWN";
      documentId: string;
      provenance?: "PERSISTENCE_UNKNOWN";
      databaseOutcome?: DatabaseWriteOutcome;
      cacheOutcome?: CachePublicationOutcome;
      error?: string;
      reason?: string;
    }
  | {
      status: "TRANSACTION_ABORTED";
      documentId: string;
      databaseOutcome?: DatabaseWriteOutcome;
      cacheOutcome?: CachePublicationOutcome;
      reason?: string;
    };

/**
 * Handle returned by transactional persistence operations.
 * Allows the transaction coordinator to publish the staged candidate to the global
 * in-memory cache strictly AFTER the outer transaction successfully commits.
 * Governed by an explicit terminal state machine (STAGED -> COMMITTED / ABORTED).
 */
export interface StagedExtractionPublication {
  readonly documentId: string;
  readonly candidate: PipelineDocumentOcrExtractionResultDto;
  readonly state: StagedPublicationState;
  readonly generation: number;
  readonly revisionToken: string;
  commit: () => ExtractionPersistenceOutcome;
  abort: () => void;
}

// =============================================================================
// RUNTIME SCHEMA & COORDINATE VALIDATION HELPERS (STAGE B)
// =============================================================================

export function isFiniteNumber(val: unknown): val is number {
  return typeof val === "number" && Number.isFinite(val);
}

export function validateOcrBoundingBox(box: unknown): { isValid: boolean; errors: string[] } {
  const errors: string[] = [];
  if (!box || typeof box !== "object") {
    return { isValid: false, errors: ["Bounding box must be a non-null object"] };
  }
  const b = box as Record<string, unknown>;
  if (!isFiniteNumber(b.x0)) errors.push("x0 must be a finite number");
  if (!isFiniteNumber(b.y0)) errors.push("y0 must be a finite number");
  if (!isFiniteNumber(b.x1)) errors.push("x1 must be a finite number");
  if (!isFiniteNumber(b.y1)) errors.push("y1 must be a finite number");
  if (isFiniteNumber(b.x0) && isFiniteNumber(b.x1) && (b.x1 as number) < (b.x0 as number)) {
    errors.push(`x1 (${b.x1}) cannot be less than x0 (${b.x0})`);
  }
  if (isFiniteNumber(b.y0) && isFiniteNumber(b.y1) && (b.y1 as number) < (b.y0 as number)) {
    errors.push(`y1 (${b.y1}) cannot be less than y0 (${b.y0})`);
  }
  if (b.coordinateSpace !== "RASTER_PIXEL" && b.coordinateSpace !== "PDF_POINT") {
    errors.push("coordinateSpace must be either 'RASTER_PIXEL' or 'PDF_POINT'");
  }
  if (!isFiniteNumber(b.sourceWidth) || (b.sourceWidth as number) <= 0) {
    errors.push("sourceWidth must be a positive finite number");
  }
  if (!isFiniteNumber(b.sourceHeight) || (b.sourceHeight as number) <= 0) {
    errors.push("sourceHeight must be a positive finite number");
  }
  return { isValid: errors.length === 0, errors };
}

export function validateOcrNormalizedBoundingBox(box: unknown): { isValid: boolean; errors: string[] } {
  const errors: string[] = [];
  if (!box || typeof box !== "object") {
    return { isValid: false, errors: ["Normalized bounding box must be a non-null object"] };
  }
  const b = box as Record<string, unknown>;
  const checkBounds = (val: unknown, name: string) => {
    if (!isFiniteNumber(val)) {
      errors.push(`${name} must be a finite number`);
    } else if ((val as number) < 0 || (val as number) > 1) {
      errors.push(`${name} (${val}) must be in the inclusive interval [0, 1]`);
    }
  };
  checkBounds(b.x0Norm, "x0Norm");
  checkBounds(b.y0Norm, "y0Norm");
  checkBounds(b.x1Norm, "x1Norm");
  checkBounds(b.y1Norm, "y1Norm");
  if (isFiniteNumber(b.x0Norm) && isFiniteNumber(b.x1Norm) && (b.x1Norm as number) < (b.x0Norm as number)) {
    errors.push(`x1Norm (${b.x1Norm}) cannot be less than x0Norm (${b.x0Norm})`);
  }
  if (isFiniteNumber(b.y0Norm) && isFiniteNumber(b.y1Norm) && (b.y1Norm as number) < (b.y0Norm as number)) {
    errors.push(`y1Norm (${b.y1Norm}) cannot be less than y0Norm (${b.y0Norm})`);
  }
  return { isValid: errors.length === 0, errors };
}

export function normalizeBoundingBox(box: OcrBoundingBox): OcrNormalizedBoundingBox | undefined {
  const validation = validateOcrBoundingBox(box);
  if (!validation.isValid) return undefined;
  const round6 = (num: number) => Math.round(num * 1_000_000) / 1_000_000;
  return {
    x0Norm: round6(Math.max(0, Math.min(1, box.x0 / box.sourceWidth))),
    y0Norm: round6(Math.max(0, Math.min(1, box.y0 / box.sourceHeight))),
    x1Norm: round6(Math.max(0, Math.min(1, box.x1 / box.sourceWidth))),
    y1Norm: round6(Math.max(0, Math.min(1, box.y1 / box.sourceHeight))),
  };
}

export function denormalizeBoundingBox(
  normBox: OcrNormalizedBoundingBox,
  targetWidth: number,
  targetHeight: number,
  coordinateSpace: OcrCoordinateSpace = "RASTER_PIXEL"
): OcrBoundingBox | undefined {
  const validation = validateOcrNormalizedBoundingBox(normBox);
  if (!validation.isValid || targetWidth <= 0 || targetHeight <= 0) return undefined;
  return {
    x0: Math.round(normBox.x0Norm * targetWidth),
    y0: Math.round(normBox.y0Norm * targetHeight),
    x1: Math.round(normBox.x1Norm * targetWidth),
    y1: Math.round(normBox.y1Norm * targetHeight),
    coordinateSpace,
    sourceWidth: targetWidth,
    sourceHeight: targetHeight,
  };
}

export function validateOcrWord(word: unknown): { isValid: boolean; errors: string[] } {
  const errors: string[] = [];
  if (!word || typeof word !== "object") {
    return { isValid: false, errors: ["Word token must be a non-null object"] };
  }
  const w = word as Record<string, unknown>;
  if (typeof w.id !== "string" || w.id.trim().length === 0) {
    errors.push("Word id must be a non-empty string");
  }
  if (typeof w.text !== "string") {
    errors.push("Word text must be a string");
  }
  if (!Number.isInteger(w.pageNumber) || (w.pageNumber as number) < 1) {
    errors.push("Word pageNumber must be a positive integer >= 1");
  }
  if (!Number.isInteger(w.readingOrder) || (w.readingOrder as number) < 0) {
    errors.push("Word readingOrder must be an integer >= 0");
  }
  if (
    w.recognitionSource !== "NATIVE_PDF_TEXT" &&
    w.recognitionSource !== "RASTER_OCR" &&
    w.recognitionSource !== "HYBRID"
  ) {
    errors.push("Word recognitionSource must be 'NATIVE_PDF_TEXT', 'RASTER_OCR', or 'HYBRID'");
  }
  if (w.confidence !== null && w.confidence !== undefined && !isFiniteNumber(w.confidence)) {
    errors.push("Word confidence must be null or a finite number");
  }
  if (w.bbox !== undefined && w.bbox !== null) {
    const boxVal = validateOcrBoundingBox(w.bbox);
    if (!boxVal.isValid) errors.push(...boxVal.errors.map((e) => `Word bbox: ${e}`));
  }
  if (w.bboxNorm !== undefined && w.bboxNorm !== null) {
    const normVal = validateOcrNormalizedBoundingBox(w.bboxNorm);
    if (!normVal.isValid) errors.push(...normVal.errors.map((e) => `Word bboxNorm: ${e}`));
  }
  return { isValid: errors.length === 0, errors };
}

export function validateOcrLine(line: unknown): { isValid: boolean; errors: string[] } {
  const errors: string[] = [];
  if (!line || typeof line !== "object") {
    return { isValid: false, errors: ["Line must be a non-null object"] };
  }
  const l = line as Record<string, unknown>;
  if (typeof l.id !== "string" || l.id.trim().length === 0) {
    errors.push("Line id must be a non-empty string");
  }
  if (!Number.isInteger(l.pageNumber) || (l.pageNumber as number) < 1) {
    errors.push("Line pageNumber must be a positive integer >= 1");
  }
  if (!Number.isInteger(l.readingOrder) || (l.readingOrder as number) < 0) {
    errors.push("Line readingOrder must be an integer >= 0");
  }
  if (typeof l.text !== "string") {
    errors.push("Line text must be a string");
  }
  if (!Array.isArray(l.words)) {
    errors.push("Line words must be an array");
  }
  if (l.confidence !== null && l.confidence !== undefined && !isFiniteNumber(l.confidence)) {
    errors.push("Line confidence must be null or a finite number");
  }
  if (l.bbox !== undefined && l.bbox !== null) {
    const boxVal = validateOcrBoundingBox(l.bbox);
    if (!boxVal.isValid) errors.push(...boxVal.errors.map((e) => `Line bbox: ${e}`));
  }
  if (l.bboxNorm !== undefined && l.bboxNorm !== null) {
    const normVal = validateOcrNormalizedBoundingBox(l.bboxNorm);
    if (!normVal.isValid) errors.push(...normVal.errors.map((e) => `Line bboxNorm: ${e}`));
  }
  return { isValid: errors.length === 0, errors };
}

export function validateOcrBlock(block: unknown): { isValid: boolean; errors: string[] } {
  const errors: string[] = [];
  if (!block || typeof block !== "object") {
    return { isValid: false, errors: ["Block must be a non-null object"] };
  }
  const b = block as Record<string, unknown>;
  const validBlockTypes: OcrBlockType[] = [
    "HEADING",
    "PARAGRAPH",
    "TABLE",
    "KEY_VALUE",
    "HEADER",
    "FOOTER",
    "UNKNOWN",
  ];
  if (typeof b.id !== "string" || b.id.trim().length === 0) {
    errors.push("Block id must be a non-empty string");
  }
  if (!Number.isInteger(b.pageNumber) || (b.pageNumber as number) < 1) {
    errors.push("Block pageNumber must be a positive integer >= 1");
  }
  if (!Number.isInteger(b.readingOrder) || (b.readingOrder as number) < 0) {
    errors.push("Block readingOrder must be an integer >= 0");
  }
  if (!validBlockTypes.includes(b.blockType as OcrBlockType)) {
    errors.push(`Invalid blockType: ${b.blockType}`);
  }
  if (typeof b.text !== "string") {
    errors.push("Block text must be a string");
  }
  if (!Array.isArray(b.lines)) {
    errors.push("Block lines must be an array");
  }
  if (b.confidence !== null && b.confidence !== undefined && !isFiniteNumber(b.confidence)) {
    errors.push("Block confidence must be null or a finite number");
  }
  if (b.bbox !== undefined && b.bbox !== null) {
    const boxVal = validateOcrBoundingBox(b.bbox);
    if (!boxVal.isValid) errors.push(...boxVal.errors.map((e) => `Block bbox: ${e}`));
  }
  if (b.bboxNorm !== undefined && b.bboxNorm !== null) {
    const normVal = validateOcrNormalizedBoundingBox(b.bboxNorm);
    if (!normVal.isValid) errors.push(...normVal.errors.map((e) => `Block bboxNorm: ${e}`));
  }
  return { isValid: errors.length === 0, errors };
}

export function validateOcrPage(page: unknown): { isValid: boolean; errors: string[] } {
  const errors: string[] = [];
  if (!page || typeof page !== "object") {
    return { isValid: false, errors: ["Page must be a non-null object"] };
  }
  const p = page as Record<string, unknown>;
  if (!Number.isInteger(p.pageIndex) || (p.pageIndex as number) < 0) {
    errors.push("pageIndex must be an integer >= 0");
  }
  if (!Number.isInteger(p.pageNumber) || (p.pageNumber as number) < 1) {
    errors.push("pageNumber must be an integer >= 1");
  }
  if (!isFiniteNumber(p.width) || (p.width as number) <= 0) {
    errors.push("Page width must be a positive finite number");
  }
  if (!isFiniteNumber(p.height) || (p.height as number) <= 0) {
    errors.push("Page height must be a positive finite number");
  }
  if (p.coordinateSpace !== "RASTER_PIXEL" && p.coordinateSpace !== "PDF_POINT") {
    errors.push("coordinateSpace must be either 'RASTER_PIXEL' or 'PDF_POINT'");
  }
  if (![0, 90, 180, 270].includes(p.rotation as number)) {
    errors.push("Page rotation must be 0, 90, 180, or 270 degrees");
  }
  if (typeof p.fullText !== "string") {
    errors.push("Page fullText must be a string");
  }
  if (!Array.isArray(p.blocks)) errors.push("Page blocks must be an array");
  if (!Array.isArray(p.lines)) errors.push("Page lines must be an array");
  if (!Array.isArray(p.words)) errors.push("Page words must be an array");
  return { isValid: errors.length === 0, errors };
}

export function validateOcrFieldCandidate(candidate: unknown): { isValid: boolean; errors: string[] } {
  const errors: string[] = [];
  if (!candidate || typeof candidate !== "object") {
    return { isValid: false, errors: ["Candidate must be a non-null object"] };
  }
  const c = candidate as Record<string, unknown>;
  const validStatuses: (OcrFieldStatus | ExtractedFieldValidationStatus)[] = [
    "FOUND",
    "LOW_CONFIDENCE",
    "NOT_FOUND",
    "AMBIGUOUS",
    "CONFLICT",
    "INVALID_FORMAT",
    "CANDIDATE",
  ];
  if (typeof c.field !== "string" || c.field.trim().length === 0) {
    errors.push("Candidate field must be a non-empty string");
  }
  const status = c.status || c.validationStatus;
  if (!validStatuses.includes(status as OcrFieldStatus)) {
    errors.push(`Invalid candidate status: ${status}`);
  }
  if (!Number.isInteger(c.pageNumber || c.sourcePage) || ((c.pageNumber || c.sourcePage) as number) < 1) {
    errors.push("Candidate page number must be an integer >= 1");
  }
  if (c.confidence !== null && c.confidence !== undefined && !isFiniteNumber(c.confidence)) {
    errors.push("Candidate confidence must be null or a finite number");
  }
  if (c.boundingBox !== undefined && c.boundingBox !== null) {
    const box = c.boundingBox as Record<string, unknown>;
    if (
      !isFiniteNumber(box.x0) ||
      !isFiniteNumber(box.y0) ||
      !isFiniteNumber(box.x1) ||
      !isFiniteNumber(box.y1)
    ) {
      errors.push("Candidate boundingBox must contain finite numeric coordinates");
    }
  }
  if (c.normalizedBoundingBox !== undefined && c.normalizedBoundingBox !== null) {
    const normVal = validateOcrNormalizedBoundingBox(c.normalizedBoundingBox);
    if (!normVal.isValid) errors.push(...normVal.errors.map((e) => `Candidate normalizedBoundingBox: ${e}`));
  }
  return { isValid: errors.length === 0, errors };
}

export function validateOcrDocumentResult(result: unknown): { isValid: boolean; errors: string[] } {
  const errors: string[] = [];
  if (!result || typeof result !== "object") {
    return { isValid: false, errors: ["Document result must be a non-null object"] };
  }
  const r = result as Record<string, unknown>;
  const validProcessingStatuses = ["PENDING", "PROCESSING", "COMPLETED", "PARTIAL", "FAILED"];
  if (typeof r.documentId !== "string" || r.documentId.trim().length === 0) {
    errors.push("documentId must be a non-empty string");
  }
  if (typeof r.mimeType !== "string" || r.mimeType.trim().length === 0) {
    errors.push("mimeType must be a non-empty string");
  }
  if (!Number.isInteger(r.pageCount) || (r.pageCount as number) < 0) {
    errors.push("pageCount must be an integer >= 0");
  }
  if (typeof r.fullText !== "string") {
    errors.push("fullText must be a string");
  }
  if (!validProcessingStatuses.includes(r.status as string)) {
    errors.push(`Invalid processing status: ${r.status}`);
  }
  if (!Array.isArray(r.pages)) {
    errors.push("pages must be an array");
  }
  if (r.processingMetadata && typeof r.processingMetadata === "object") {
    const meta = r.processingMetadata as Record<string, unknown>;
    if (typeof meta.engineName !== "string" || meta.engineName.trim().length === 0) {
      errors.push("processingMetadata.engineName must be a non-empty string");
    }
    if (typeof meta.engineVersion !== "string" || meta.engineVersion.trim().length === 0) {
      errors.push("processingMetadata.engineVersion must be a non-empty string");
    }
  }
  return { isValid: errors.length === 0, errors };
}

export type CrossValidationOutcome = "MATCH" | "MISMATCH" | "INCONCLUSIVE";

export interface BarcodeCrossValidationRecord {
  field: "fdrNumber" | "amount" | "issueDate" | "maturityDate" | "issuingBank";
  firstValue: string;
  firstSource: string;
  secondValue: string;
  secondSource: string;
  normalizationRule: string;
  outcome: CrossValidationOutcome;
  explanation: string;
}

export interface DocumentBarcodeDto {
  id: string;
  documentId: string;
  fdrId: string;
  barcodeType: string;
  rawPayload: string;
  pageNumber: number;
  schemaType: string;
  extractedFdrNumber?: string | null;
  extractedAmount?: number | null;
  extractedBankName?: string | null;
  extractedIssueDate?: string | null;
  extractedMaturityDate?: string | null;
  parsedFields: Record<string, unknown>;
  comparisons: BarcodeCrossValidationRecord[];
  validationStatus: "MATCH" | "MISMATCH" | "INCONCLUSIVE" | "UNRECOGNIZED" | "NO_CODES";
  hasMismatch: boolean;
  analyzerVersion: string;
  analyzedAt: string;
}

export interface MetadataForensicFinding {
  id: string;
  documentId: string;
  ruleKey: string;
  severity: "INFO" | "WARNING" | "CRITICAL";
  title: string;
  explanation: string;
  supportingEvidence: Record<string, unknown>;
  recommendedAction: string;
  analyzerVersion: string;
  analyzedAt: string;
  isResolved: boolean;
}

export interface DocumentMetadataDto {
  id: string;
  documentId: string;
  software?: string | null;
  producer?: string | null;
  creator?: string | null;
  cameraMake?: string | null;
  cameraModel?: string | null;
  creationDate?: string | null;
  modificationDate?: string | null;
  pageCount?: number | null;
  imageWidth?: number | null;
  imageHeight?: number | null;
  analyzerVersion: string;
  rawMetadata?: Record<string, unknown> | null;
  findings: MetadataForensicFinding[];
  status: "PENDING" | "COMPLETED" | "FAILED";
  analyzedAt: string;
}

export interface DocumentAiEfficiencyDto {
  pipelineDurationMs: number;
  ocrDurationMs: number;
  elaDurationMs: number;
  barcodeDurationMs: number;
  metadataDurationMs: number;
  parallelSpeedupFactor: number;
  fieldExtractionYield: string;
  mlReviewPriority: "STANDARD_REVIEW" | "ELEVATED_PRIORITY";
  /**
   * @deprecated Renamed to heuristicRiskIndex per Stage F.8. Retained for backward compatibility.
   */
  mlElevatedProbability: number;
  heuristicRiskIndex?: number;
  heuristicRiskScore?: number;
  reviewPriorityIndex?: number;
  reviewPriority?: "STANDARD_REVIEW" | "ELEVATED_PRIORITY";
  mlTriageQueue: string;
}

export interface DocumentDto {
  id: string;
  fdrId: string;
  documentType: FdrDocumentType;
  fileName: string;
  fileUrl: string;
  fileSizeBytes: number;
  mimeType: string;
  storageKey?: string | null;
  sha256Checksum?: string | null;
  uploadedByUserId?: string | null;
  uploadedByRole?: string | null;
  processingStatus?: string;
  isVerified: boolean;
  verifiedAt?: string | null;
  extractedData?: {
    id?: string;
    extractedFdrNumber?: string | null;
    extractedAmount?: number | null;
    extractedBankName?: string | null;
    extractedIfsc?: string | null;
    extractedIssueDate?: string | null;
    extractedMaturityDate?: string | null;
    extractedInstitutionName?: string | null;
    confidenceScore?: number | null;
    confidenceStatus?: OcrConfidenceStatus | null;
    diagnostic?: OcrConfidenceDiagnostic;
    diagnosticMessage?: string;
    ocrEngine?: string | null;
    ocrVersion?: string | null;
    processingDurationMs?: number | null;
    status?: string;
    candidates?: Record<string, ExtractedFieldCandidate<unknown>> | null;
    corrections?: DocumentFieldCorrectionDto[];
    pageCount?: number;
    words?: Array<{
      text: string;
      confidence: number | null;
      bbox?: { x0: number; y0: number; x1: number; y1: number };
      page?: number;
    }>;
  } | null;
  metadata?: DocumentMetadataDto | null;
  barcodes?: DocumentBarcodeDto[] | null;
  elaResult?: DocumentElaResultDto | null;
  layoutFindings?: LayoutAnomalyFindingDto[] | null;
  visualRegions?: DocumentVisualRegionDto[] | null;
  findings?: RiskFindingDto[] | null;
  aiEfficiency?: DocumentAiEfficiencyDto | null;
  createdAt: string;
}

export interface ReleaseRequestDto {
  id: string;
  fdrId: string;
  fdrNumber: string;
  institutionId: string;
  institutionName: string;
  requestedAmount: number;
  statutoryTenureCompleted: boolean;
  nocIssued: boolean;
  status: ReleaseRequestStatus;
  governanceVersion?: number;
  submittedByUserId?: string | null;
  scrutinizedByUserId?: string | null;
  scrutinizedAt?: string | null;
  approvedByUserId?: string | null;
  approvedAt?: string | null;
  rejectedByUserId?: string | null;
  rejectedAt?: string | null;
  disbursedByUserId?: string | null;
  disbursedAt?: string | null;
  submissionDate: string;
  committeeDecisionDate?: string | null;
  committeeRemarks?: string | null;
}

export interface AlertDto {
  id: string;
  fdrId?: string | null;
  fdrNumber?: string;
  institutionId: string;
  institutionName?: string;
  alertType: AlertType;
  severity: AlertSeverity;
  title: string;
  description: string;
  isResolved: boolean;
  createdAt: string;
}

export interface AuditLogDto {
  id: string;
  fdrId?: string | null;
  fdrNumber?: string;
  institutionId?: string | null;
  institutionName?: string;
  actorId: string;
  actorName: string;
  actorRole: string;
  action: string;
  entityType: string;
  entityId: string;
  details?: Record<string, unknown> | null;
  createdAt: string;
}

export type RiskFindingCategory =
  | "METADATA_REVIEW_INDICATOR"
  | "QR_REFERENCE_MISMATCH"
  | "AMOUNT_MISMATCH"
  | "DATE_INCONSISTENCY"
  | "OCR_UNCERTAINTY"
  | "ELA_ANOMALY"
  | "LAYOUT_INCONSISTENCY"
  | "SEAL_SIGNATURE_ISSUE"
  | "EXTERNAL_VERIFICATION_MISMATCH"
  | "EXTERNAL_VERIFICATION_UNAVAILABLE"
  | "GENERAL_DISCREPANCY"
  | "DUAL_STREAM_DISCREPANCY"
  | "PDF_STRUCTURE_ANOMALY"
  | "PDF_SIGNATURE_ANOMALY";

export type RiskFindingSourceAnalysis =
  | "METADATA_FORENSICS"
  | "BARCODE_CROSS_VALIDATION"
  | "OCR_EXTRACTION"
  | "ERROR_LEVEL_ANALYSIS"
  | "LAYOUT_CONSISTENCY"
  | "SEAL_SIGNATURE_DETECTOR"
  | "EXTERNAL_BANK_VERIFICATION"
  | "ADMINISTRATIVE_RULE"
  | "SYSTEM"
  | "DUAL_STREAM_CONSISTENCY"
  | "PDF_STRUCTURE_ANALYSIS"
  | "PDF_SIGNATURE_ANALYSIS";

export type RiskFindingResolutionState = "OPEN" | "RESOLVED" | "DISMISSED";
export type RiskFindingSeverity = AlertSeverity;

export type RiskEvaluationStatus =
  | "SCREENING_INDICATOR"
  | "FIELD_MISMATCH"
  | "VERIFICATION_FAILED"
  | "VERIFICATION_INCONCLUSIVE"
  | "NO_INDICATORS_FOUND"
  | "ANALYSIS_INCOMPLETE";

export type RiskTier = "LOW" | "MEDIUM" | "HIGH" | "CRITICAL";

export const RISK_ENGINE_REGULATORY_DISCLAIMER =
  'Administrative risk scores and forensic screening indicators are decision-support metrics designed to guide regulatory scrutiny and direct bank verification. A high risk score does not prove criminal forgery; conversely, "No indicators found" does NOT imply the instrument is authentic or genuine. Direct statutory bank verification is always required.';

export interface RiskFindingDto {
  id: string;
  fdrId: string;
  fdrNumber?: string;
  institutionName?: string;
  documentId?: string | null;
  riskCode: string;
  category?: RiskFindingCategory;
  sourceAnalysis?: RiskFindingSourceAnalysis;
  evidenceJson?: string | null;
  evidence?: Record<string, unknown> | null;
  ruleKey?: string;
  ruleVersion?: string;
  severity: AlertSeverity;
  description: string;
  recommendedAction?: string | null;
  resolutionState?: RiskFindingResolutionState;
  isResolved: boolean;
  reviewerDecision?: string | null;
  reviewerJustification?: string | null;
  resolvedByUserId?: string | null;
  resolvedAt?: string | null;
  createdAt: string;
  updatedAt?: string;
}

export interface ContributingRiskFactor {
  category: RiskFindingCategory;
  ruleKey: string;
  points: number;
  description: string;
  severity: AlertSeverity;
}

export interface CompositeRiskScoreDto {
  fdrId: string;
  score: number; // 0 to 100
  riskTier: RiskTier;
  evaluationStatus: RiskEvaluationStatus;
  statusLabel: string;
  contributingFactors: ContributingRiskFactor[];
  openFindingsCount: number;
  totalFindingsCount: number;
  disclaimer: string;
  calculatedAt: string;
}

export interface RiskFindingResolutionRequestDto {
  findingId: string;
  fdrId: string;
  decision: "ACCEPTED_RISK" | "FALSE_POSITIVE" | "BANK_CONFIRMED" | "REJECTED_INSTRUMENT";
  justification: string;
  officerId: string;
  officerName: string;
  officerRole: string;
}

/**
 * Command Center aggregated summary contract
 */
export interface CommandCenterMetricsDto {
  source: "database" | "synthetic_seed";
  timestamp: string;
  scope: {
    institutionId?: string;
    institutionName?: string;
    role: string;
  };
  overview: {
    totalPledgedCapital: number;
    activeInstrumentCount: number;
    pendingVerificationCount: number;
    maturedPendingFollowupCount: number;
    upcomingMaturitiesCount30D: number;
    upcomingMaturitiesCount60D: number;
    upcomingMaturitiesCount90D: number;
    missingRenewalEvidenceCount: number;
    openReleaseRequestsCount: number;
    unresolvedDiscrepanciesCount: number;
    lienConfirmationRate: number; // 0 to 100 percentage
  };
  instruments: FdrInstrumentDto[];
  upcomingMaturities: FdrInstrumentDto[];
  pendingVerifications: FdrInstrumentDto[];
  maturedPendingFollowup: FdrInstrumentDto[];
  missingRenewalEvidence: FdrInstrumentDto[];
  openReleaseRequests: ReleaseRequestDto[];
  unresolvedDiscrepancies: RiskFindingDto[];
  recentAuditEvents: AuditLogDto[];
  criticalAlerts: AlertDto[];
}

export const ELA_REGULATORY_DISCLAIMER =
  "Error Level Analysis (ELA) and layout consistency indicators identify digital resaving patterns, compression disparities, and geometric misalignments. They are forensic indicators to guide human regulatory scrutiny and direct bank verification, NOT definitive proof of forgery. Scanning artifacts, re-compression, physical stamps, and legitimate cropping naturally introduce variations.";

export interface ElaFinding {
  id: string;
  severity: "INFO" | "WARNING";
  title: string;
  explanation: string;
  measuredValue?: number | string;
  threshold?: number | string;
  recommendedAction: string;
}

export type ElaOutcomeStatus =
  | "ANALYSIS_AVAILABLE"
  | "ANOMALY_SIGNAL_OBSERVED"
  | "NO_ANOMALY_SIGNAL_OBSERVED"
  | "INSUFFICIENT_IMAGE_EVIDENCE"
  | "UNSUPPORTED_FORMAT"
  | "ANALYSIS_FAILED";

export interface DocumentElaResultDto {
  id: string;
  documentId: string;
  recompressionQuality: number;
  originalEstimatedQuality?: number | null;
  quantizationTablesCount?: number;
  averageErrorLevel: number;
  peakError: number;
  highDiscrepancyRatio: number;
  diagnosticStorageKey?: string | null;
  diagnosticImageUrl?: string | null;
  formatType: "JPEG" | "PNG" | "PDF_RASTER" | "PDF_VECTOR" | "UNSUPPORTED";
  status: "COMPLETED" | "SKIPPED" | "FAILED";
  outcomeStatus?: ElaOutcomeStatus;
  findings: ElaFinding[];
  analyzerVersion: string;
  analyzedAt: string;
}

export interface LayoutAnomalyFindingDto {
  id: string;
  documentId: string;
  anomalyType:
    | "BASELINE_VARIANCE"
    | "FONT_HEIGHT_JUMP"
    | "SPACING_IRREGULARITY"
    | "TEXT_COLLISION"
    | "DIGITAL_RASTER_INCONSISTENCY";
  pageNumber: number;
  severity: "INFO" | "WARNING" | "CRITICAL";
  fieldName?: string | null;
  observedValue?: string | null;
  thresholdApplied: string;
  boundingBox?: { x0: number; y0: number; x1: number; y1: number } | null;
  explanation: string;
  recommendedAction: string;
  analyzerVersion: string;
  analyzedAt: string;
}

export const SEAL_SIGNATURE_REGULATORY_DISCLAIMER =
  "Visual seal and signature detection uses experimental layout heuristics and chromatic ink analysis. Absence of a detected region does not prove that a stamp or signature is missing; presence of a stamp or signature does not establish that it is genuine or authorized. Visual detections must NEVER be used as sole proof of authenticity or forgery.";

export type VisualRegionCandidateClass =
  | "BANK_SEAL"
  | "BRANCH_MANAGER_SIGNATURE"
  | "AUTHORIZED_SIGNATORY"
  | "JOINT_HOLDER_SIGNATURE"
  | "UNKNOWN_STAMP_SIGNATURE";

export type VisualRegionDetectionMethod =
  | "EXPERIMENTAL_HEURISTIC"
  | "TRAINED_MODEL"
  | "NOT_CONFIGURED";

export type VisualRegionDetectionStatus =
  | "CANDIDATE_DETECTED"
  | "NOT_DETECTED"
  | "INCONCLUSIVE"
  | "NOT_CONFIGURED";

export interface DocumentVisualRegionDto {
  id: string;
  documentId: string;
  candidateClass: VisualRegionCandidateClass;
  detectionMethod: VisualRegionDetectionMethod;
  detectionStatus: VisualRegionDetectionStatus;
  pageNumber: number;
  confidenceScore: number | null;
  boundingBox: { x0: number; y0: number; x1: number; y1: number } | null;
  anchorText?: string | null;
  inkCharacteristics?: string | null;
  limitations: string;
  isVerifiedByReviewer: boolean;
  reviewerRemarks?: string | null;
  reviewedByUserId?: string | null;
  reviewedAt?: string | null;
  analyzerVersion: string;
  analyzedAt: string;
}

// ==========================================
// PHASE 3.8 — BANK VERIFICATION PROVIDER & SANDBOX
// ==========================================

export type BankVerificationMode = "SANDBOX_SIMULATED" | "PRODUCTION_LIVE";

export type BankVerificationOutcome =
  | "SANDBOX_MATCH"
  | "SANDBOX_MISMATCH"
  | "SANDBOX_NOT_FOUND"
  | "INCONCLUSIVE"
  | "UNAVAILABLE"
  | "NOT_CONFIGURED"
  | "EXTERNAL_VERIFIED";

export const BANK_VERIFICATION_SANDBOX_DISCLAIMER =
  "SANDBOX SIMULATION ONLY: This verification was generated by the deterministic FDR Guardian AI Sandbox Gateway using synthetic test fixtures. No real bank system, API, or SFMS gateway was contacted. Under statutory regulations, sandbox outcomes must NEVER be represented as live bank confirmations or authorize financial release.";

export interface BankVerificationComparisonItem {
  field: "fdrNumber" | "amount" | "issuingBank" | "ifscCode";
  submittedValue: string;
  providerValue: string | null;
  isMatch: boolean;
  notes?: string;
}

export interface BankVerificationRequestParams {
  fdrId: string;
  fdrNumber: string;
  amount: number;
  bankName: string;
  ifscCode?: string;
  issueDate?: string;
  maturityDate?: string;
  officerUserId: string;
  officerName: string;
  officerRole: string;
  simulationScenario?:
    | "MATCH"
    | "AMOUNT_MISMATCH"
    | "NOT_FOUND"
    | "INCONCLUSIVE"
    | "UNAVAILABLE"
    | "TIMEOUT";
}

export interface BankVerificationResponseDto {
  id: string;
  correlationId: string;
  fdrId: string;
  providerKey: string;
  providerName: string;
  verificationMode: BankVerificationMode;
  outcome: BankVerificationOutcome;
  status: "COMPLETED" | "FAILED" | "TIMEOUT" | "UNAVAILABLE";
  requestedFields: {
    fdrNumber: string;
    amount: number;
    bankName: string;
    ifscCode?: string;
  };
  verifiedFields?: {
    fdrNumber?: string | null;
    amount?: number | null;
    bankName?: string | null;
    accountStatus?: "ACTIVE_PLEDGED" | "CLOSED" | "NOT_FOUND" | "FROZEN" | null;
    isLienMarked?: boolean;
    lienConfirmedAt?: string | null;
  } | null;
  verifiedAmount?: number | null;
  verifiedBankName?: string | null;
  isLienConfirmed?: boolean | null;
  comparisons: BankVerificationComparisonItem[];
  disclaimer: string;
  inconclusiveReason?: string | null;
  error?: {
    code: string;
    message: string;
    details?: Record<string, unknown>;
  } | null;
  durationMs: number;
  timestamp: string;
  requestedBy: {
    userId: string;
    name?: string | null;
    role: string;
  };
}

export interface BankVerificationProviderStatusDto {
  providerKey: string;
  providerName: string;
  mode: BankVerificationMode;
  isConfigured: boolean;
  status: "ONLINE" | "DEGRADED" | "OFFLINE" | "NOT_CONFIGURED";
  supportedFeatures: {
    referenceValidation: boolean;
    amountComparison: boolean;
    issuingBankComparison: boolean;
    lienConfirmation: boolean;
  };
  disclaimer: string;
}

/**
 * Server-side Provider Boundary Interface
 */
export interface BankVerificationProvider {
  readonly providerKey: string;
  readonly providerName: string;
  readonly mode: BankVerificationMode;
  getStatus(): Promise<BankVerificationProviderStatusDto>;
  verifyInstrument(
    params: BankVerificationRequestParams
  ): Promise<BankVerificationResponseDto>;
}

// ==========================================
// PHASE 4 — REACTIVE DASHBOARD & LIVE OPERATIONS
// ==========================================

export type FdrSyncState = "LIVE" | "SYNCING" | "UPDATED" | "STALE" | "OFFLINE";

export type DatabaseConnectivityStatus =
  | "CONNECTED"
  | "UNAUTHENTICATED"
  | "UNAVAILABLE"
  | "STANDBY";

export interface FdrSyncMetricsChanges {
  totalPledgedCapitalChanged: boolean;
  activeInstrumentCountChanged: boolean;
  upcomingMaturitiesCount30DChanged: boolean;
  lienConfirmationRateChanged: boolean;
  openReleaseRequestsCountChanged: boolean;
  unresolvedDiscrepanciesCountChanged: boolean;
  hasNewInstruments: boolean;
  hasNewFindings: boolean;
}

export interface FdrSyncResponseDto {
  success: boolean;
  serverTimestamp: string;
  intervalSeconds: number;
  syncMode: "CONTROLLED_POLLING";
  databaseVerified?: boolean;
  metrics: CommandCenterMetricsDto;
  alerts: AlertDto[];
  activeAlertsCount: number;
  criticalAlertsCount: number;
  recentAuditEvents: AuditLogDto[];
  changes?: FdrSyncMetricsChanges;
}

export const CONTROLLED_POLLING_DISCLOSURE =
  "Controlled polling active: Queries protected Next.js Route Handler every 30 seconds. Paused automatically when tab is hidden. Does not use high-overhead WebSockets or claim sub-second updates.";

// ==========================================
// PHASE 5 — FDR MATURITY RADAR, EVIDENCE INTELLIGENCE & LIFECYCLE EXPLORER
// ==========================================

export type MaturityHorizonFilter =
  | "ALL"
  | "EXPIRED"
  | "CRITICAL_30D"
  | "WARNING_60D"
  | "HORIZON_90D"
  | "HORIZON_180D"
  | "BEYOND_180D"
  | "HEALTHY_ABOVE_90D";

export interface MaturityFollowUpTask {
  id: string;
  fdrId: string;
  fdrNumber: string;
  institutionId: string;
  institutionName: string;
  daysToMaturity: number;
  maturityDate: string;
  maturityStatus: "EXPIRED" | "CRITICAL_30D" | "WARNING_60D" | "NORMAL";
  missingRenewalEvidence: boolean;
  pendingReplacementReview: boolean;
  assignedOfficer: string | null;
  recommendedAction: string;
  priority: "HIGH" | "MEDIUM" | "LOW";
}

export const OCR_CONFIDENCE_STATUTORY_DISCLAIMER =
  "OCR confidence reflects optical character clarity and glyph probability. It is strictly NOT document-authenticity confidence, legal validity, or proof of genuineness. Absence of detected OCR discrepancies does NOT prove an instrument is genuine without independent bank confirmation.";

export const AI_RELEASE_DECISION_SAFEGUARD =
  "AI Evidence Intelligence provides analytical observations, discrepancy detection, and regulatory checklist readiness. Under statutory regulations, AI output NEVER autonomously authorizes a financial release, security refund, or legal decision. Human statutory officer authorization is mandatory.";

export interface EvidenceDiscrepancyField {
  fieldKey: "fdrNumber" | "bankName" | "amount" | "issueDate" | "maturityDate";
  fieldLabel: string;
  submittedValue: string;
  extractedValue: string | null;
  verifiedValue: string | null;
  documentReference: string | null;
  pageNumber: number | null;
  extractionConfidence: number | null; // 0.0 to 1.0
  comparisonRule: string;
  isMismatch: boolean;
  explanation: string;
  requiredNextStep: string;
  reviewStatus: "MATCH" | "DISCREPANCY_OPEN" | "DISCREPANCY_RESOLVED" | "MANUALLY_CORRECTED";
  corrections: DocumentFieldCorrectionDto[];
}

export interface LineageGraphNode {
  id: string;
  fdrNumber: string;
  institutionName: string;
  amount: number;
  administrativeState: FdrAdministrativeState;
  renewalState: FdrRenewalState;
  isCurrent: boolean;
  isPredecessor: boolean;
  isReplacement: boolean;
  tenureDates: string;
  bankName: string;
}

export interface LineageGraphEdge {
  source: string;
  target: string;
  relationship: "SUPERSEDED_BY" | "RENEWAL_REPLACEMENT";
  description: string;
}

export interface LifecycleTimelineEvent {
  id: string;
  timestamp: string;
  eventType:
    | "ISSUANCE"
    | "VAULT_INGESTION"
    | "OCR_EXTRACTION"
    | "LIEN_CONFIRMATION"
    | "BANK_VERIFICATION"
    | "RISK_DISCREPANCY"
    | "RENEWAL_REQUEST"
    | "RELEASE_REQUEST"
    | "AUDIT_ACTION";
  title: string;
  description: string;
  actorName?: string;
  actorRole?: string;
  severity?: "INFO" | "WARNING" | "CRITICAL" | "SUCCESS";
  metadata?: Record<string, unknown>;
}

export interface OutstandingObligationItem {
  id: string;
  title: string;
  description: string;
  severity: "CRITICAL" | "WARNING" | "INFO";
  isSatisfied: boolean;
  actionRequired: string;
}

export interface InstrumentLifecycleDetailDto {
  instrument: FdrInstrumentDto;
  predecessor: FdrInstrumentDto | null;
  replacements: FdrInstrumentDto[];
  lineageGraph: {
    nodes: LineageGraphNode[];
    edges: LineageGraphEdge[];
  };
  documents: DocumentDto[];
  verificationEvents: {
    id: string;
    officerName: string;
    officerRole: string;
    actionTaken: string;
    previousState: string;
    newState: string;
    remarks: string;
    createdAt: string;
  }[];
  bankVerifications: BankVerificationResponseDto[];
  discrepancies: RiskFindingDto[];
  renewalRequests: {
    id: string;
    requestedTenureMonths: number;
    proposedMaturityDate: string;
    proposedAmount: number | null;
    status: string;
    officerRemarks: string | null;
    createdAt: string;
  }[];
  releaseRequests: ReleaseRequestDto[];
  auditLogs: AuditLogDto[];
  outstandingObligations: OutstandingObligationItem[];
  timeline: LifecycleTimelineEvent[];
}

export type ReleaseReadinessState =
  | "COMPLETE"
  | "MISSING_EVIDENCE"
  | "AWAITING_REVIEW"
  | "BLOCKED_DEPENDENCY"
  | "READY_FOR_DECISION";

export interface ReleaseRequirementCheck {
  key: string;
  title: string;
  isSatisfied: boolean;
  status: "MET" | "DEFICIENT" | "PENDING_VERIFICATION" | "BLOCKED";
  explanation: string;
  evidenceReference?: string | null;
}

export interface ReleaseReadinessEvaluationDto {
  requestId: string;
  fdrId: string;
  fdrNumber: string;
  institutionId: string;
  institutionName: string;
  requestedAmount: number;
  currentStatus: ReleaseRequestStatus;
  readinessState: ReleaseReadinessState;
  requirements: ReleaseRequirementCheck[];
  blockedDependencies: string[];
  reviewerObservations: string[];
  aiRecommendation: string;
  allowedTransitions: ReleaseRequestStatus[];
  submissionDate: string;
  committeeDecisionDate?: string | null;
  committeeRemarks?: string | null;
}


