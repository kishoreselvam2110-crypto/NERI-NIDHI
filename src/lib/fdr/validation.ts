import path from "path";
import { PDFDocument } from "pdf-lib";

/**
 * File validation and forensic integrity checks for uploaded FDR documents.
 * SIH26265 - Streamline of Security Deposit / FDR Portal
 *
 * Hardened for Phase 2.7 Stage 4:
 * - Binary magic-byte enforcement (PDF, JPEG, PNG)
 * - Extension and declared MIME parity checks
 * - File-size ceiling enforcement (15 MB)
 * - Path traversal and filename sanitization
 * - Image dimension parsing and decompression bomb prevention (Max 36 Megapixels)
 * - Transparent malware scanning adapter (never falsely claims scanned clean)
 */

export const MAX_FILE_SIZE_BYTES = 15 * 1024 * 1024; // 15 Megabytes
export const MAX_SAFE_IMAGE_PIXELS = 36_000_000; // 36 Megapixels (e.g. 6000x6000)
export const MAX_IMAGE_DIMENSION_PX = 4096; // Ceiling per axis to prevent pathological aspect/decompression DoS
export const MAX_PDF_PAGE_COUNT = 20; // Hard limit on uploaded PDF document page count
export const MAX_UNTRUSTED_TEXT_CHARS = 250_000; // Ceiling for extracted text strings

export type SupportedMimeType = "application/pdf" | "image/jpeg" | "image/png";

export interface MagicByteRule {
  mimeType: SupportedMimeType;
  extensions: string[];
  description: string;
  check: (buffer: Buffer) => boolean;
}

export const SUPPORTED_RULES: MagicByteRule[] = [
  {
    mimeType: "application/pdf",
    extensions: [".pdf"],
    description: "Adobe Portable Document Format (PDF)",
    check: (buf: Buffer) => {
      // PDF magic bytes: '%PDF-' (0x25, 0x50, 0x44, 0x46, 0x2D)
      if (buf.length < 5) return false;
      return (
        buf[0] === 0x25 &&
        buf[1] === 0x50 &&
        buf[2] === 0x44 &&
        buf[3] === 0x46 &&
        buf[4] === 0x2d
      );
    },
  },
  {
    mimeType: "image/jpeg",
    extensions: [".jpg", ".jpeg"],
    description: "Joint Photographic Experts Group (JPEG)",
    check: (buf: Buffer) => {
      // JPEG magic bytes: 0xFF, 0xD8, 0xFF
      if (buf.length < 3) return false;
      return buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff;
    },
  },
  {
    mimeType: "image/png",
    extensions: [".png"],
    description: "Portable Network Graphics (PNG)",
    check: (buf: Buffer) => {
      // PNG magic bytes: 0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A
      if (buf.length < 8) return false;
      return (
        buf[0] === 0x89 &&
        buf[1] === 0x50 &&
        buf[2] === 0x4e &&
        buf[3] === 0x47 &&
        buf[4] === 0x0d &&
        buf[5] === 0x0a &&
        buf[6] === 0x1a &&
        buf[7] === 0x0a
      );
    },
  },
];

export interface FileValidationResult {
  isValid: boolean;
  sanitizedFileName: string;
  detectedMimeType: SupportedMimeType | null;
  fileSizeBytes: number;
  dimensions?: { width: number; height: number };
  errorCode?:
    | "EMPTY_FILE"
    | "FILE_TOO_LARGE"
    | "UNSUPPORTED_TYPE"
    | "SIGNATURE_MISMATCH"
    | "INVALID_FILENAME"
    | "PIXELS_EXCEEDED"
    | "DIMENSIONS_EXCEEDED"
    | "CORRUPT_HEADER"
    | "PDF_PAGE_LIMIT_EXCEEDED"
    | "INVALID_PDF_STRUCTURE";
  errorMessage?: string;
}

/**
 * Sanitizes a client-provided file name:
 * - Strips directory traversal sequences ('..', '/', '\')
 * - Strips null bytes (\0)
 * - Limits length to 200 characters
 * - Ensures a non-empty name with an alphanumeric base
 */
export function sanitizeFileName(rawFileName: string): string {
  if (!rawFileName || typeof rawFileName !== "string") {
    return "unnamed_document.bin";
  }

  // 1. Remove null bytes
  let cleaned = rawFileName.replace(/\0/g, "");

  // 2. Extract base name to strip directory traversal (e.g. ../../../etc/passwd)
  cleaned = path.basename(cleaned);

  // 3. Remove dangerous shell / filesystem characters
  cleaned = cleaned.replace(/[^a-zA-Z0-9._-]/g, "_");

  // 4. Remove leading dots to prevent hidden files
  cleaned = cleaned.replace(/^\.+/, "");

  // 5. Length cap
  if (cleaned.length > 200) {
    const ext = path.extname(cleaned);
    const base = path.basename(cleaned, ext).slice(0, 190);
    cleaned = `${base}${ext}`;
  }

  return cleaned || "sanitized_document.bin";
}

/**
 * Extracts width and height from raw image headers without decompressing full raster.
 * Used for decompression bomb prevention.
 */
export function extractImageDimensions(
  buffer: Buffer,
  mimeType: SupportedMimeType
): { width: number; height: number } | null {
  try {
    if (mimeType === "image/png" && buffer.length >= 24) {
      const width = buffer.readUInt32BE(16);
      const height = buffer.readUInt32BE(20);
      return { width, height };
    }

    if (mimeType === "image/jpeg" && buffer.length >= 4) {
      let offset = 2;
      while (offset < buffer.length - 8) {
        if (buffer[offset] !== 0xff) {
          offset++;
          continue;
        }
        const marker = buffer[offset + 1];
        // SOF0 (0xC0), SOF1 (0xC1), SOF2 (0xC2)
        if (marker >= 0xc0 && marker <= 0xc3 && marker !== 0xc4) {
          const height = buffer.readUInt16BE(offset + 5);
          const width = buffer.readUInt16BE(offset + 7);
          return { width, height };
        }
        const length = buffer.readUInt16BE(offset + 2);
        offset += 2 + length;
      }
    }
  } catch {
    // If header parsing fails, return null
  }
  return null;
}

/**
 * Validates an uploaded document file buffer:
 * 1. Checks that the buffer is not empty
 * 2. Checks file size against MAX_FILE_SIZE_BYTES
 * 3. Inspects binary magic bytes
 * 4. Verifies file extension matches detected format
 * 5. Cross-checks client-declared MIME type
 * 6. Checks image dimensions against decompression bomb limits
 */
export function validateDocumentFile(
  buffer: Buffer,
  rawFileName: string,
  declaredMimeType?: string
): FileValidationResult {
  const sanitizedFileName = sanitizeFileName(rawFileName);
  const fileSizeBytes = buffer.length;

  // 1. Empty buffer check
  if (fileSizeBytes === 0) {
    return {
      isValid: false,
      sanitizedFileName,
      detectedMimeType: null,
      fileSizeBytes: 0,
      errorCode: "EMPTY_FILE",
      errorMessage: "Uploaded file is empty (0 bytes).",
    };
  }

  // 2. File size limit enforcement
  if (fileSizeBytes > MAX_FILE_SIZE_BYTES) {
    const maxMb = (MAX_FILE_SIZE_BYTES / (1024 * 1024)).toFixed(0);
    const actualMb = (fileSizeBytes / (1024 * 1024)).toFixed(2);
    return {
      isValid: false,
      sanitizedFileName,
      detectedMimeType: null,
      fileSizeBytes,
      errorCode: "FILE_TOO_LARGE",
      errorMessage: `File size (${actualMb} MB) exceeds maximum allowed limit of ${maxMb} MB.`,
    };
  }

  // 3. Magic bytes inspection
  const matchingRule = SUPPORTED_RULES.find((rule) => rule.check(buffer));
  if (!matchingRule) {
    return {
      isValid: false,
      sanitizedFileName,
      detectedMimeType: null,
      fileSizeBytes,
      errorCode: "UNSUPPORTED_TYPE",
      errorMessage:
        "File signature does not match any allowed format. Only genuine PDF, JPEG, and PNG files are accepted.",
    };
  }

  // 4. File extension consistency check
  const ext = path.extname(sanitizedFileName).toLowerCase();
  if (!matchingRule.extensions.includes(ext)) {
    return {
      isValid: false,
      sanitizedFileName,
      detectedMimeType: matchingRule.mimeType,
      fileSizeBytes,
      errorCode: "SIGNATURE_MISMATCH",
      errorMessage: `File extension '${ext}' does not match its detected binary format (${matchingRule.description}). Potential file spoofing attempt detected.`,
    };
  }

  // 5. Declared MIME cross-check (if provided by client)
  if (declaredMimeType) {
    const normalizedDeclared = declaredMimeType.toLowerCase().trim();
    if (
      normalizedDeclared !== matchingRule.mimeType &&
      !(normalizedDeclared === "image/jpg" && matchingRule.mimeType === "image/jpeg") &&
      !(normalizedDeclared === "application/x-pdf" && matchingRule.mimeType === "application/pdf")
    ) {
      return {
        isValid: false,
        sanitizedFileName,
        detectedMimeType: matchingRule.mimeType,
        fileSizeBytes,
        errorCode: "SIGNATURE_MISMATCH",
        errorMessage: `Declared MIME type '${declaredMimeType}' contradicts detected file format '${matchingRule.mimeType}'.`,
      };
    }
  }

  // 6. Image dimensions & decompression bomb check
  const dims = extractImageDimensions(buffer, matchingRule.mimeType);
  if (dims) {
    if (dims.width <= 0 || dims.height <= 0) {
      return {
        isValid: false,
        sanitizedFileName,
        detectedMimeType: matchingRule.mimeType,
        fileSizeBytes,
        dimensions: dims,
        errorCode: "CORRUPT_HEADER",
        errorMessage: `Image header reports invalid dimensions (${dims.width}x${dims.height}).`,
      };
    }
    if (dims.width > MAX_IMAGE_DIMENSION_PX || dims.height > MAX_IMAGE_DIMENSION_PX) {
      return {
        isValid: false,
        sanitizedFileName,
        detectedMimeType: matchingRule.mimeType,
        fileSizeBytes,
        dimensions: dims,
        errorCode: "DIMENSIONS_EXCEEDED",
        errorMessage: `Image dimensions (${dims.width}x${dims.height}) exceed maximum allowed ${MAX_IMAGE_DIMENSION_PX}px per axis.`,
      };
    }
    const totalPixels = dims.width * dims.height;
    if (totalPixels > MAX_SAFE_IMAGE_PIXELS) {
      return {
        isValid: false,
        sanitizedFileName,
        detectedMimeType: matchingRule.mimeType,
        fileSizeBytes,
        dimensions: dims,
        errorCode: "PIXELS_EXCEEDED",
        errorMessage: `Image resolution (${dims.width}x${dims.height} = ${(totalPixels / 1e6).toFixed(1)} MP) exceeds maximum safe forensic processing limit of ${(MAX_SAFE_IMAGE_PIXELS / 1e6).toFixed(0)} MP. Potential decompression bomb rejected.`,
      };
    }
  }

  return {
    isValid: true,
    sanitizedFileName,
    detectedMimeType: matchingRule.mimeType,
    fileSizeBytes,
    dimensions: dims || undefined,
  };
}

/**
 * Sanitizes untrusted strings extracted from uploaded documents (OCR text, QR payloads, metadata).
 * Strips NUL bytes and ASCII control characters (except \n, \r, \t) and caps length.
 */
export function sanitizeUntrustedText(
  raw: string | null | undefined,
  maxLength: number = MAX_UNTRUSTED_TEXT_CHARS
): string {
  if (!raw || typeof raw !== "string") return "";
  const stripped = raw.replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/g, "");
  return stripped.length > maxLength ? stripped.slice(0, maxLength) : stripped;
}

/**
 * Inspects PDF structural parseability and page-count ceiling without full rasterization.
 */
export async function inspectPdfDocumentBounds(
  buffer: Buffer,
  maxPages: number = MAX_PDF_PAGE_COUNT
): Promise<{
  isValid: boolean;
  pageCount: number;
  errorCode?: "PDF_PAGE_LIMIT_EXCEEDED" | "INVALID_PDF_STRUCTURE";
  errorMessage?: string;
}> {
  try {
    const pdfDoc = await PDFDocument.load(buffer, {
      ignoreEncryption: true,
      updateMetadata: false,
    });
    const pageCount = pdfDoc.getPageCount();
    if (pageCount <= 0) {
      return {
        isValid: false,
        pageCount: 0,
        errorCode: "INVALID_PDF_STRUCTURE",
        errorMessage: "PDF contains zero pages.",
      };
    }
    if (pageCount > maxPages) {
      return {
        isValid: false,
        pageCount,
        errorCode: "PDF_PAGE_LIMIT_EXCEEDED",
        errorMessage: `PDF contains ${pageCount} pages, exceeding the maximum allowed ceiling of ${maxPages} pages.`,
      };
    }
    return { isValid: true, pageCount };
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "Malformed PDF stream";
    return {
      isValid: false,
      pageCount: 0,
      errorCode: "INVALID_PDF_STRUCTURE",
      errorMessage: `Uploaded PDF failed structural parsing: ${message}`,
    };
  }
}

/**
 * Transparent malware scanning adapter.
 * Explicitly distinguishes clean vs unconfigured/unavailable states.
 * Never falsely reports clean when scanner has not run.
 */
export type MalwareScanStatus =
  | "NOT_CONFIGURED"
  | "UNAVAILABLE"
  | "SCANNING"
  | "CLEAN"
  | "THREAT_DETECTED"
  | "SCAN_ERROR"
  | "SCAN_TIMEOUT"
  | "SCANNED_CLEAN"
  | "INFECTED"
  | "SCANNER_UNAVAILABLE";

export interface MalwareScanResult {
  status: MalwareScanStatus;
  scannerName: string;
  threatDetails?: string;
  scannedAt: string;
  isClean: boolean;
  scanDurationMs: number;
}

export async function scanDocumentForMalware(
  buffer: Buffer,
  options?: { timeoutMs?: number }
): Promise<MalwareScanResult> {
  const startTime = Date.now();
  const scannerUrl = process.env.CLAMAV_URL;
  const timeoutMs = options?.timeoutMs ?? 3000;

  if (!scannerUrl || scannerUrl.trim().length === 0) {
    return {
      status: "NOT_CONFIGURED",
      scannerName: "ClamAV Antivirus Daemon (Not Configured)",
      threatDetails:
        "CLAMAV_URL is undefined in environment. Operating in pass-through mode without antivirus inspection.",
      scannedAt: new Date().toISOString(),
      isClean: false,
      scanDurationMs: Date.now() - startTime,
    };
  }

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const parsedUrl = new URL(scannerUrl);
    // Real ClamAV REST or ICAP endpoint probe
    const response = await fetch(parsedUrl.toString(), {
      method: "POST",
      body: new Uint8Array(buffer),
      headers: { "Content-Type": "application/octet-stream" },
      signal: controller.signal,
    });

    clearTimeout(timeoutId);

    if (response.ok) {
      const respText = await response.text();
      if (respText.includes("FOUND") || respText.includes("VIRUS")) {
        return {
          status: "THREAT_DETECTED",
          scannerName: "ClamAV Antivirus Daemon",
          threatDetails: `Malware detected by ClamAV: ${respText.trim()}`,
          scannedAt: new Date().toISOString(),
          isClean: false,
          scanDurationMs: Date.now() - startTime,
        };
      }
      return {
        status: "CLEAN",
        scannerName: "ClamAV Antivirus Daemon",
        threatDetails: "Document scanned and verified clean.",
        scannedAt: new Date().toISOString(),
        isClean: true,
        scanDurationMs: Date.now() - startTime,
      };
    }

    return {
      status: "SCAN_ERROR",
      scannerName: "ClamAV Antivirus Daemon",
      threatDetails: `ClamAV service returned HTTP status ${response.status}: ${response.statusText}`,
      scannedAt: new Date().toISOString(),
      isClean: false,
      scanDurationMs: Date.now() - startTime,
    };
  } catch (err: unknown) {
    clearTimeout(timeoutId);
    const error = err as Error;
    if (error.name === "AbortError") {
      return {
        status: "SCAN_TIMEOUT",
        scannerName: "ClamAV Antivirus Daemon",
        threatDetails: `Antivirus scanning timed out after ${timeoutMs}ms.`,
        scannedAt: new Date().toISOString(),
        isClean: false,
        scanDurationMs: Date.now() - startTime,
      };
    }
    return {
      status: "UNAVAILABLE",
      scannerName: "ClamAV Antivirus Daemon",
      threatDetails: `Unable to connect to ClamAV daemon at ${scannerUrl}: ${error.message}`,
      scannedAt: new Date().toISOString(),
      isClean: false,
      scanDurationMs: Date.now() - startTime,
    };
  }
}
