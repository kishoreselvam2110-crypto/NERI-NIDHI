/**
 * FDR Guardian AI - Server-Side Bounded PDF Page Rasterization & Hybrid Geometry Engine
 * SIH26265 - Streamline of Security Deposit / FDR Portal
 *
 * Capabilities:
 * - Server-side PDF rendering using pure Node.js compatible PDF.js canvas pipeline
 * - Strict resource boundaries: configurable max pages, max page dimensions, max total pixels
 * - Accurate page rotation (0, 90, 180, 270) and viewport coordinate transformations
 * - Native PDF text extraction mapped into the standard Page Pixel Coordinate system
 * - Safe resource cleanup with try/finally releasing PageProxy and PDFParse resources
 * - Typed errors (PdfRasterizerError) distinguishing malformed, oversized, or corrupt inputs
 * - Non-destructive: uploads remain immutable; raster artifacts exist strictly in memory
 */

import { PDFParse } from "pdf-parse";

export const COORDINATE_SYSTEM_NAME = "PAGE_PIXEL_COORDINATES";

/**
 * Default, battle-tested configuration balancing OCR legibility, memory consumption, and latency.
 * Scale 1.5 renders standard A4 (595x842 pt) at 893x1263 px, optimal for WASM Tesseract.
 */
export interface PdfRasterizerConfig {
  maxPages: number;
  scale: number;
  maxPageDimensionPx: number;
  maxTotalPixels: number;
  timeoutMs: number;
  signal?: AbortSignal;
}

export const DEFAULT_RASTERIZER_CONFIG: PdfRasterizerConfig = {
  maxPages: 5,
  scale: 1.5,
  maxPageDimensionPx: 4096,
  maxTotalPixels: 16_000_000, // Max 16 megapixels across all rendered pages
  timeoutMs: 25000,
};

export type PdfRasterizerErrorCode =
  | "INVALID_PDF"
  | "EMPTY_PDF"
  | "PAGE_LIMIT_EXCEEDED"
  | "DIMENSION_LIMIT_EXCEEDED"
  | "TOTAL_PIXELS_EXCEEDED"
  | "RENDER_TIMEOUT"
  | "RENDER_FAILED";

export class PdfRasterizerError extends Error {
  readonly code: PdfRasterizerErrorCode;
  readonly details?: Record<string, unknown>;

  constructor(code: PdfRasterizerErrorCode, message: string, details?: Record<string, unknown>) {
    super(`[PDF_RASTERIZER_${code}]: ${message}`);
    this.name = "PdfRasterizerError";
    this.code = code;
    this.details = details;
  }
}

export interface BoundingBox {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

export interface NativePdfWordToken {
  text: string;
  bbox: BoundingBox;
  page: number;
  source: "NATIVE_PDF_TEXT";
}

export interface RasterizedPdfPage {
  pageNumber: number; // 1-based index
  width: number; // Rendered width in pixels
  height: number; // Rendered height in pixels
  originalWidthPt: number; // Original width in PDF points
  originalHeightPt: number; // Original height in PDF points
  scale: number;
  rotation: number; // 0, 90, 180, 270 degrees
  coordinateSystem: typeof COORDINATE_SYSTEM_NAME;
  imageFormat: "image/png";
  imageBuffer: Buffer;
  dataUrl: string;
  isDigital: boolean;
  nativeText: string;
  nativeWords: NativePdfWordToken[];
  fallbackReason?: string;
}

export interface PdfRasterizationResult {
  pageCount: number;
  renderedPageCount: number;
  pages: RasterizedPdfPage[];
  combinedNativeText: string;
  hasDigitalContent: boolean;
  hasScannedContent: boolean;
  isMixed: boolean;
  totalPixelsRendered: number;
  excludedPagesCount?: number;
  isTruncatedByPageLimit?: boolean;
}

/**
 * Validates PDF buffer magic bytes '%PDF-' (0x25, 0x50, 0x44, 0x46, 0x2D)
 */
export function isPdfBuffer(buffer: Buffer): boolean {
  if (!buffer || buffer.length < 5) return false;
  return (
    buffer[0] === 0x25 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x44 &&
    buffer[3] === 0x46 &&
    buffer[4] === 0x2d
  );
}

/**
 * Safely segments a native text string run into word tokens and estimates their
 * sub-token bounding box along the horizontal baseline within the page viewport.
 */
function segmentTextItemIntoWords(
  text: string,
  itemBox: BoundingBox,
  pageNumber: number,
  pageWidth: number,
  pageHeight: number,
  rotation = 0
): NativePdfWordToken[] {
  const trimmed = text.trim();
  if (!trimmed) return [];

  const tokens = text.split(/(\s+)/);
  const words: NativePdfWordToken[] = [];
  const totalLength = text.length;
  const boxWidth = Math.max(1, itemBox.x1 - itemBox.x0);
  const boxHeight = Math.max(1, itemBox.y1 - itemBox.y0);

  // When page is rotated 90 or 270, the text baseline runs vertically down the page viewport
  const isVertical = rotation === 90 || rotation === 270 || (boxHeight > boxWidth * 1.5);

  let currentOffset = 0;
  for (const token of tokens) {
    const tokenLen = token.length;
    if (token.trim().length > 0) {
      // Proportional sub-box calculation
      const startFrac = currentOffset / totalLength;
      const endFrac = (currentOffset + tokenLen) / totalLength;

      let wx0: number, wx1: number, wy0: number, wy1: number;

      if (isVertical) {
        wx0 = Math.max(0, Math.min(pageWidth, Math.round(itemBox.x0)));
        wx1 = Math.max(wx0 + 1, Math.min(pageWidth, Math.round(itemBox.x1)));
        wy0 = Math.max(0, Math.min(pageHeight, Math.round(itemBox.y0 + startFrac * boxHeight)));
        wy1 = Math.max(wy0 + 1, Math.min(pageHeight, Math.round(itemBox.y0 + endFrac * boxHeight)));
      } else {
        wx0 = Math.max(0, Math.min(pageWidth, Math.round(itemBox.x0 + startFrac * boxWidth)));
        wx1 = Math.max(wx0 + 1, Math.min(pageWidth, Math.round(itemBox.x0 + endFrac * boxWidth)));
        wy0 = Math.max(0, Math.min(pageHeight, Math.round(itemBox.y0)));
        wy1 = Math.max(wy0 + 1, Math.min(pageHeight, Math.round(itemBox.y1)));
      }

      words.push({
        text: token.trim(),
        bbox: { x0: wx0, y0: wy0, x1: wx1, y1: wy1 },
        page: pageNumber,
        source: "NATIVE_PDF_TEXT",
      });
    }
    currentOffset += tokenLen;
  }

  return words;
}

/**
 * Rasterizes a validated PDF buffer into structured page image buffers and native text streams
 * with strict memory, timeout, and coordinate bounds.
 */
export async function rasterizePdfDocument(
  pdfBuffer: Buffer,
  userConfig: Partial<PdfRasterizerConfig> = {}
): Promise<PdfRasterizationResult> {
  const config: PdfRasterizerConfig = {
    ...DEFAULT_RASTERIZER_CONFIG,
    ...userConfig,
  };

  // 1. Validate buffer presence and magic bytes
  if (!pdfBuffer || pdfBuffer.length === 0) {
    throw new PdfRasterizerError("EMPTY_PDF", "Cannot rasterize empty PDF buffer (0 bytes).");
  }

  if (!isPdfBuffer(pdfBuffer)) {
    throw new PdfRasterizerError(
      "INVALID_PDF",
      "Supplied buffer does not begin with valid PDF header magic bytes ('%PDF-')."
    );
  }

  // 2. Initialize PDFParse wrapper with timeout race
  let parser: PDFParse | null = null;

  try {
    parser = new PDFParse({ data: pdfBuffer });

    // Enforce safety timeout promise
    let timeoutHandle: NodeJS.Timeout | undefined;
    const timeoutPromise = new Promise<never>((_, reject) => {
      timeoutHandle = setTimeout(() => {
        reject(
          new PdfRasterizerError(
            "RENDER_TIMEOUT",
            `PDF rasterization timed out after ${config.timeoutMs}ms.`
          )
        );
      }, config.timeoutMs);
    });

interface PdfJsViewport {
  width: number;
  height: number;
  convertToViewportRectangle?: (rect: number[]) => number[];
}

interface PdfJsTextItem {
  str?: string;
  transform?: number[];
  width?: number;
  height?: number;
}

interface PdfJsPageProxy {
  rotate?: number;
  getViewport: (opts: { scale: number }) => PdfJsViewport;
  getTextContent: () => Promise<{ items?: PdfJsTextItem[] }>;
  cleanup?: () => void;
}

interface PdfJsParserInternals {
  load: () => Promise<void>;
  doc?: {
    numPages?: number;
    getPage: (pageNum: number) => Promise<PdfJsPageProxy>;
  };
}

    const parserAny = parser as unknown as PdfJsParserInternals;

    const loadPromise = (async () => {
      if (config.signal?.aborted) {
        throw new PdfRasterizerError("RENDER_FAILED", "PDF rasterization was cancelled");
      }
      await parserAny.load();

      const totalDocPages: number = parserAny.doc?.numPages || 1;
      if (totalDocPages === 0) {
        throw new PdfRasterizerError("EMPTY_PDF", "PDF contains zero pages.");
      }

      // Check max page count boundary
      const pagesToProcess = Math.min(totalDocPages, config.maxPages);
      const pageIndices = Array.from({ length: pagesToProcess }, (_, i) => i + 1);

      // 3. Render pages using PDF.js canvas renderer
      const screenshotResult = await parser!.getScreenshot({
        partial: pageIndices,
        scale: config.scale,
        imageBuffer: true,
        imageDataUrl: true,
      });

      const pages: RasterizedPdfPage[] = [];
      let totalPixels = 0;
      let hasDigital = false;
      let hasScanned = false;
      let combinedNativeText = "";

      for (const pageNum of pageIndices) {
        let pageProxy: PdfJsPageProxy | null = null;
        try {
          pageProxy = (await parserAny.doc?.getPage(pageNum)) ?? null;
          if (!pageProxy) {
            throw new PdfRasterizerError("RENDER_FAILED", `Unable to obtain PDF page ${pageNum}.`);
          }
          const rotation: number = pageProxy.rotate || 0;
          const originalViewport = pageProxy.getViewport({ scale: 1 });
          const renderedViewport = pageProxy.getViewport({ scale: config.scale });

          const pWidth = Math.round(renderedViewport.width);
          const pHeight = Math.round(renderedViewport.height);

          // Dimension boundary check
          if (pWidth > config.maxPageDimensionPx || pHeight > config.maxPageDimensionPx) {
            throw new PdfRasterizerError(
              "DIMENSION_LIMIT_EXCEEDED",
              `Page ${pageNum} rendered dimensions (${pWidth}x${pHeight}) exceed maximum allowed dimension of ${config.maxPageDimensionPx}px.`,
              { width: pWidth, height: pHeight, max: config.maxPageDimensionPx }
            );
          }

          const pagePixelCount = pWidth * pHeight;
          totalPixels += pagePixelCount;

          if (totalPixels > config.maxTotalPixels) {
            throw new PdfRasterizerError(
              "TOTAL_PIXELS_EXCEEDED",
              `Cumulative rendered pixels (${totalPixels}) exceed memory safety limit of ${config.maxTotalPixels}px across ${pageNum} pages.`,
              { totalPixels, max: config.maxTotalPixels }
            );
          }

          // Retrieve rendered screenshot for this page
          const renderedItem = (screenshotResult.pages as Array<{ pageNumber: number; data?: Uint8Array; dataUrl?: string }>).find(
            (p) => p.pageNumber === pageNum
          );
          let imageBuffer: Buffer;
          let dataUrl = "";

          if (renderedItem && renderedItem.data) {
            imageBuffer = Buffer.from(renderedItem.data);
            dataUrl =
              renderedItem.dataUrl ||
              `data:image/png;base64,${imageBuffer.toString("base64")}`;
          } else if (renderedItem && renderedItem.dataUrl && renderedItem.dataUrl.includes(",")) {
            const b64 = renderedItem.dataUrl.split(",")[1];
            imageBuffer = Buffer.from(b64, "base64");
            dataUrl = renderedItem.dataUrl;
          } else {
            throw new PdfRasterizerError(
              "RENDER_FAILED",
              `Renderer did not produce image data for page ${pageNum}.`
            );
          }

          // 4. Native text extraction and viewport coordinate transformation
          const textContent = await pageProxy.getTextContent();
          let pageText = "";
          const nativeWords: NativePdfWordToken[] = [];

          if (textContent && Array.isArray(textContent.items)) {
            for (const item of textContent.items) {
              if (item.str && item.str.trim()) {
                pageText += (pageText ? " " : "") + item.str;

                const tx: number = item.transform ? item.transform[4] : 0;
                const ty: number = item.transform ? item.transform[5] : 0;
                const iWidth: number = item.width || 0;
                const iHeight: number = item.height || 12;

                // Transform PDF user space coordinates [tx, ty, tx + w, ty + h] to viewport pixels
                let rect = [tx, ty, tx + iWidth, ty + iHeight];
                if (typeof renderedViewport.convertToViewportRectangle === "function") {
                  rect = renderedViewport.convertToViewportRectangle(rect);
                }

                const rx0 = Math.max(0, Math.min(pWidth, Math.min(rect[0], rect[2])));
                const ry0 = Math.max(0, Math.min(pHeight, Math.min(rect[1], rect[3])));
                const rx1 = Math.min(pWidth, Math.max(rx0 + 1, Math.max(rect[0], rect[2])));
                const ry1 = Math.min(pHeight, Math.max(ry0 + 1, Math.max(rect[1], rect[3])));

                const itemBox: BoundingBox = {
                  x0: Math.round(rx0),
                  y0: Math.round(ry0),
                  x1: Math.round(rx1),
                  y1: Math.round(ry1),
                };

                const words = segmentTextItemIntoWords(
                  item.str,
                  itemBox,
                  pageNum,
                  pWidth,
                  pHeight,
                  rotation
                );
                nativeWords.push(...words);
              }
            }
          }

          // Heuristic to classify page as Digital vs Scanned:
          // Must have substantive length (>= 25 chars) and reasonable alphanumeric content
          const cleanText = pageText.replace(/\s+/g, "");
          const alphaNumCount = (cleanText.match(/[a-zA-Z0-9]/g) || []).length;
          const isDigital =
            cleanText.length >= 25 &&
            nativeWords.length >= 4 &&
            alphaNumCount / Math.max(1, cleanText.length) >= 0.55;

          if (isDigital) {
            hasDigital = true;
          } else {
            hasScanned = true;
          }

          combinedNativeText += (combinedNativeText ? "\n\n" : "") + pageText;

          pages.push({
            pageNumber: pageNum,
            width: pWidth,
            height: pHeight,
            originalWidthPt: Math.round(originalViewport.width),
            originalHeightPt: Math.round(originalViewport.height),
            scale: config.scale,
            rotation,
            coordinateSystem: COORDINATE_SYSTEM_NAME,
            imageFormat: "image/png",
            imageBuffer,
            dataUrl,
            isDigital,
            nativeText: pageText,
            nativeWords,
            fallbackReason: !isDigital
              ? "Native digital text stream is empty, sparse, or lacks legible typography. Scanned raster OCR required."
              : undefined,
          });
        } finally {
          if (pageProxy && typeof pageProxy.cleanup === "function") {
            try {
              pageProxy.cleanup();
            } catch {
              // Ignore page proxy cleanup errors
            }
          }
        }
      }

      const isMixed = hasDigital && hasScanned;
      const isTruncatedByPageLimit = totalDocPages > config.maxPages;
      const excludedPagesCount = isTruncatedByPageLimit ? totalDocPages - pagesToProcess : 0;

      return {
        pageCount: totalDocPages,
        renderedPageCount: pages.length,
        pages,
        combinedNativeText,
        hasDigitalContent: hasDigital,
        hasScannedContent: hasScanned,
        isMixed,
        totalPixelsRendered: totalPixels,
        excludedPagesCount,
        isTruncatedByPageLimit,
      };
    })();

    const result = await Promise.race([loadPromise, timeoutPromise]);
    if (timeoutHandle) clearTimeout(timeoutHandle);
    return result;
  } catch (err: unknown) {
    if (err instanceof PdfRasterizerError) {
      throw err;
    }
    const error = err as Error;
    throw new PdfRasterizerError("RENDER_FAILED", error.message || "Failed to render PDF document.");
  } finally {
    if (parser && typeof parser.destroy === "function") {
      try {
        await parser.destroy();
      } catch {
        // Ignore parser cleanup error
      }
    }
  }
}
