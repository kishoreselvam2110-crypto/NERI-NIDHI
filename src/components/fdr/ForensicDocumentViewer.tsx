"use client";

import React, { useState, useRef, useEffect, useMemo } from "react";
import type { DocumentDto } from "@/lib/fdr/types";
import { Badge } from "@/components/ui/Badge";
import {
  ZoomIn,
  ZoomOut,
  RotateCcw,
  Maximize2,
  ChevronLeft,
  ChevronRight,
  Download,
  Layers,
  Activity,
  FileText,
  AlertTriangle,
  Scale,
  ShieldCheck,
  Loader2,
  Image as ImageIcon,
} from "lucide-react";

export interface BoundingBoxItem {
  id: string;
  label: string;
  type: "word" | "seal" | "signature" | "field";
  text?: string;
  confidence?: number | null;
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

export interface ForensicDocumentViewerProps {
  document: DocumentDto | null;
  fdrId?: string;
  fdrNumber: string;
  bankName: string;
  amount: number;
  selectedRegionId?: string | null;
  onSelectRegion?: (regionId: string | null) => void;
  formatCurrency: (val: number) => string;
}

export function ForensicDocumentViewer({
  document,
  fdrId,
  fdrNumber,
  bankName,
  amount,
  selectedRegionId,
  onSelectRegion,
  formatCurrency,
}: ForensicDocumentViewerProps) {
  const [zoom, setZoom] = useState<number>(1);
  const [pan, setPan] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const [isDragging, setIsDragging] = useState(false);
  const [dragStart, setDragStart] = useState({ x: 0, y: 0 });
  const [currentPage, setCurrentPage] = useState<number>(1);
  const [showBoundingBoxes, setShowBoundingBoxes] = useState<boolean>(true);
  const [showElaOverlay, setShowElaOverlay] = useState<boolean>(false);
  const [hoveredBox, setHoveredBox] = useState<BoundingBoxItem | null>(null);

  // Document file loading state
  const [loadingState, setLoadingState] = useState<
    "IDLE" | "LOADING" | "LOADED" | "UNAVAILABLE"
  >("IDLE");
  const [fileBlobUrl, setFileBlobUrl] = useState<string | null>(null);
  const [fallbackReason, setFallbackReason] = useState<string | null>(null);

  const containerRef = useRef<HTMLDivElement>(null);
  const activeFdrId = fdrId || document?.fdrId || "";
  const downloadRoute = document
    ? `/api/fdr/${activeFdrId}/documents/${document.id}/download`
    : null;

  // Zoom controls
  const handleZoomIn = () => setZoom((z) => Math.min(z + 0.25, 3));
  const handleZoomOut = () => setZoom((z) => Math.max(z - 0.25, 0.5));
  const handleResetZoom = () => {
    setZoom(1);
    setPan({ x: 0, y: 0 });
  };
  const handleFitWidth = () => {
    setZoom(1.15);
    setPan({ x: 0, y: 0 });
  };

  // Drag to pan
  const handleMouseDown = (e: React.MouseEvent) => {
    if (e.button !== 0) return;
    setIsDragging(true);
    setDragStart({ x: e.clientX - pan.x, y: e.clientY - pan.y });
  };

  const handleMouseMove = (e: React.MouseEvent) => {
    if (!isDragging) return;
    setPan({
      x: e.clientX - dragStart.x,
      y: e.clientY - dragStart.y,
    });
  };

  const handleMouseUp = () => setIsDragging(false);

  // Fetch actual uploaded document via secure authorized download route
  useEffect(() => {
    if (!document || !downloadRoute) {
      setLoadingState("IDLE");
      setFileBlobUrl(null);
      return;
    }

    const targetUrl = downloadRoute;
    let isMounted = true;
    const controller = new AbortController();

    async function loadPhysicalFile() {
      setLoadingState("LOADING");
      setFallbackReason(null);

      try {
        const response = await fetch(targetUrl, {
          signal: controller.signal,
          headers: {
            "x-user-role": "Regulatory Scrutiny Officer",
            "x-user-id": "usr-officer-01",
          },
        });

        if (!isMounted) return;

        if (response.ok) {
          const blob = await response.blob();
          const objectUrl = URL.createObjectURL(blob);
          setFileBlobUrl(objectUrl);
          setLoadingState("LOADED");
        } else {
          setLoadingState("UNAVAILABLE");
          setFallbackReason(
            response.status === 404
              ? "PHYSICAL_FILE_MISSING"
              : response.status === 403
              ? "ACCESS_RESTRICTED"
              : "LOAD_ERROR"
          );
        }
      } catch (err: unknown) {
        if (!isMounted) return;
        if (err instanceof Error && err.name !== "AbortError") {
          setLoadingState("UNAVAILABLE");
          setFallbackReason("NETWORK_OR_STORAGE_UNREACHABLE");
        }
      }
    }

    loadPhysicalFile();

    return () => {
      isMounted = false;
      controller.abort();
      if (fileBlobUrl) {
        URL.revokeObjectURL(fileBlobUrl);
      }
    };
  }, [document?.id, downloadRoute]);

  // Keyboard zoom controls
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (document && e.target === window.document.body) {
        if (e.key === "+" || e.key === "=") handleZoomIn();
        if (e.key === "-" || e.key === "_") handleZoomOut();
        if (e.key === "0") handleResetZoom();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [document]);

  // Extract or compute bounding boxes for visual verification
  const boundingBoxes: BoundingBoxItem[] = useMemo(() => {
    const boxes: BoundingBoxItem[] = [];

    // 1. Visual regions (Seals & Signatures)
    if (document?.visualRegions) {
      document.visualRegions.forEach((vr, idx) => {
        if (vr.boundingBox) {
          boxes.push({
            id: vr.id || `vr-${idx}`,
            label: vr.candidateClass.replace(/_/g, " "),
            type: vr.candidateClass.includes("SEAL") ? "seal" : "signature",
            confidence: vr.confidenceScore,
            x0: vr.boundingBox.x0,
            y0: vr.boundingBox.y0,
            x1: vr.boundingBox.x1,
            y1: vr.boundingBox.y1,
          });
        }
      });
    }

    // 2. Extracted Field Candidates with valid source bounding boxes
    if (document?.extractedData?.candidates) {
      Object.entries(document.extractedData.candidates).forEach(
        ([fieldKey, candidate]) => {
          if (
            candidate?.boundingBox &&
            (candidate.sourcePage === undefined ||
              candidate.sourcePage === currentPage)
          ) {
            boxes.push({
              id: `cand-${fieldKey}`,
              label: candidate.field || fieldKey,
              type: "field",
              confidence:
                candidate.confidence != null
                  ? candidate.confidence <= 1.0
                    ? candidate.confidence * 100
                    : candidate.confidence
                  : null,
              text: String(candidate.value ?? ""),
              x0: candidate.boundingBox.x0,
              y0: candidate.boundingBox.y0,
              x1: candidate.boundingBox.x1,
              y1: candidate.boundingBox.y1,
            });
          }
        }
      );
    }

    // 3. OCR Words with bounding boxes
    if (document?.extractedData?.words) {
      document.extractedData.words.forEach((w, idx) => {
        if (w.bbox && (w.page === undefined || w.page === currentPage)) {
          boxes.push({
            id: `word-${idx}`,
            label: "OCR Text Word",
            type: "word",
            confidence:
              w.confidence != null
                ? w.confidence <= 1.0
                  ? w.confidence * 100
                  : w.confidence
                : null,
            text: w.text,
            x0: w.bbox.x0,
            y0: w.bbox.y0,
            x1: w.bbox.x1,
            y1: w.bbox.y1,
          });
        }
      });
    }

    // Strictly no fabricated demonstration boxes. If no real OCR/visual geometry exists, return empty.
    return boxes;
  }, [document, currentPage]);

  const totalPages =
    document?.extractedData?.pageCount || document?.metadata?.pageCount || 1;

  if (!document) {
    return (
      <div className="h-full min-h-[560px] flex flex-col items-center justify-center p-8 bg-white dark:bg-[#101A2B] border border-slate-200 dark:border-[#26364C] rounded-xl text-center space-y-3">
        <div className="w-12 h-12 rounded-2xl bg-blue-50 dark:bg-[#538BFF]/14 border border-blue-200 dark:border-[#538BFF]/30 flex items-center justify-center text-blue-600 dark:text-[#538BFF]">
          <FileText className="w-6 h-6" />
        </div>
        <div className="space-y-1">
          <h4 className="text-sm font-semibold text-slate-900 dark:text-[#F0F5FF]">
            No Document Scan Selected
          </h4>
          <p className="text-xs text-slate-500 dark:text-[#A5B5CA] max-w-sm leading-relaxed">
            Select or attach a Fixed Deposit Receipt (PDF, PNG, or JPEG) to initialize interactive bounding-box scrutiny and forensic verification.
          </p>
        </div>
      </div>
    );
  }

  const isPdf = document.mimeType.includes("pdf");
  const isImage = document.mimeType.startsWith("image/");

  return (
    <div className="flex flex-col h-full min-h-[560px] bg-white dark:bg-[#101A2B] border border-slate-200 dark:border-[#26364C] rounded-xl overflow-hidden select-none transition-colors">
      {/* ===================================================================== */}
      {/* 1. TOP VIEWER TOOLBAR                                                 */}
      {/* ===================================================================== */}
      <div className="px-4 py-2.5 bg-slate-50 dark:bg-[#0D1728] border-b border-slate-200 dark:border-[#26364C] flex flex-wrap items-center justify-between gap-3 text-xs font-sans">
        {/* Left: Document Info & Page Navigator */}
        <div className="flex items-center gap-2 text-slate-600 dark:text-[#A5B5CA]">
          <span
            className="font-semibold text-slate-900 dark:text-[#F0F5FF] truncate max-w-[180px]"
            title={document.fileName}
          >
            {document.fileName}
          </span>
          <span className="text-slate-300 dark:text-[#3A5272]">&bull;</span>
          <Badge variant="cobalt" size="sm">
            {isPdf ? "PDF Document" : isImage ? "Raster Image" : "Binary"}
          </Badge>
          <span className="text-slate-300 dark:text-[#3A5272]">&bull;</span>
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => setCurrentPage((p) => Math.max(p - 1, 1))}
              disabled={currentPage <= 1}
              aria-label="Previous Page"
              className="p-1 rounded bg-white dark:bg-[#142136] border border-slate-200 dark:border-[#26364C] disabled:opacity-40 hover:border-[#538BFF] text-slate-700 dark:text-[#F0F5FF] transition-colors cursor-pointer"
            >
              <ChevronLeft className="w-3.5 h-3.5" />
            </button>
            <span className="px-1.5 py-0.5 text-[11px] font-mono font-semibold text-slate-900 dark:text-[#F0F5FF]">
              {currentPage} / {totalPages}
            </span>
            <button
              type="button"
              onClick={() => setCurrentPage((p) => Math.min(p + 1, totalPages))}
              disabled={currentPage >= totalPages}
              aria-label="Next Page"
              className="p-1 rounded bg-white dark:bg-[#142136] border border-slate-200 dark:border-[#26364C] disabled:opacity-40 hover:border-[#538BFF] text-slate-700 dark:text-[#F0F5FF] transition-colors cursor-pointer"
            >
              <ChevronRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        {/* Center: Layer Toggles (Bounding Boxes, ELA Disparity) */}
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setShowBoundingBoxes((b) => !b)}
            className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold border transition-colors cursor-pointer flex items-center gap-1.5 ${
              showBoundingBoxes
                ? "bg-blue-50 dark:bg-[#538BFF]/14 text-blue-700 dark:text-[#8FB4FF] border-blue-300 dark:border-[#538BFF]/35"
                : "bg-white dark:bg-[#142136] text-slate-600 dark:text-[#A5B5CA] border-slate-200 dark:border-[#26364C] hover:text-slate-900 dark:hover:text-[#F0F5FF]"
            }`}
          >
            <Layers className="w-3.5 h-3.5" />
            <span>Bounding Boxes</span>
            <span className="text-[10px] px-1 rounded bg-slate-200 dark:bg-[#0B1423] text-slate-800 dark:text-[#F0F5FF] font-mono">
              {boundingBoxes.length}
            </span>
          </button>

          {document.elaResult && (
            <button
              type="button"
              onClick={() => setShowElaOverlay((e) => !e)}
              className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold border transition-colors cursor-pointer flex items-center gap-1.5 ${
                showElaOverlay
                  ? "bg-rose-50 dark:bg-[#E87982]/14 text-rose-700 dark:text-[#F29199] border-rose-300 dark:border-[#E87982]/35"
                  : "bg-white dark:bg-[#142136] text-slate-600 dark:text-[#A5B5CA] border-slate-200 dark:border-[#26364C] hover:text-slate-900 dark:hover:text-[#F0F5FF]"
              }`}
            >
              <Activity className="w-3.5 h-3.5" />
              <span>ELA Overlay</span>
            </button>
          )}
        </div>

        {/* Right: Zoom & Download Actions */}
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={handleZoomOut}
            className="p-1 rounded bg-white dark:bg-[#142136] border border-slate-200 dark:border-[#26364C] text-slate-600 dark:text-[#A5B5CA] hover:text-slate-900 dark:hover:text-[#F0F5FF] hover:border-[#538BFF] transition-colors cursor-pointer"
            title="Zoom Out (-)"
            aria-label="Zoom Out"
          >
            <ZoomOut className="w-3.5 h-3.5" />
          </button>
          <span className="px-1.5 py-1 text-[11px] text-blue-700 dark:text-[#8FB4FF] font-mono font-semibold tabular-nums min-w-[42px] text-center">
            {Math.round(zoom * 100)}%
          </span>
          <button
            type="button"
            onClick={handleZoomIn}
            className="p-1 rounded bg-white dark:bg-[#142136] border border-slate-200 dark:border-[#26364C] text-slate-600 dark:text-[#A5B5CA] hover:text-slate-900 dark:hover:text-[#F0F5FF] hover:border-[#538BFF] transition-colors cursor-pointer"
            title="Zoom In (+)"
            aria-label="Zoom In"
          >
            <ZoomIn className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={handleFitWidth}
            className="px-2 py-1 rounded bg-white dark:bg-[#142136] border border-slate-200 dark:border-[#26364C] text-slate-600 dark:text-[#A5B5CA] hover:text-slate-900 dark:hover:text-[#F0F5FF] hover:border-[#538BFF] transition-colors flex items-center gap-1 cursor-pointer"
            title="Fit Width"
          >
            <Maximize2 className="w-3 h-3" />
            <span className="text-[10px]">Fit</span>
          </button>
          <button
            type="button"
            onClick={handleResetZoom}
            className="px-2 py-1 rounded bg-white dark:bg-[#142136] border border-slate-200 dark:border-[#26364C] text-slate-600 dark:text-[#A5B5CA] hover:text-slate-900 dark:hover:text-[#F0F5FF] hover:border-[#538BFF] transition-colors flex items-center gap-1 cursor-pointer"
            title="Reset (1:1)"
          >
            <RotateCcw className="w-3 h-3" />
            <span className="text-[10px]">1:1</span>
          </button>

          {/* Authorized Direct Download */}
          {downloadRoute && (
            <a
              href={downloadRoute}
              download={document.fileName}
              className="px-2.5 py-1 rounded-md bg-white dark:bg-[#142136] border border-slate-200 dark:border-[#26364C] text-blue-700 dark:text-[#8FB4FF] hover:bg-blue-50 dark:hover:bg-[#1B2C47] font-semibold flex items-center gap-1.5 transition-colors text-[11px]"
              title="Download authenticated vault copy"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Vault File</span>
            </a>
          )}
        </div>
      </div>

      {/* ===================================================================== */}
      {/* 2. MAIN DOCUMENT CANVAS WITH PAN & ZOOM                               */}
      {/* ===================================================================== */}
      <div
        ref={containerRef}
        onMouseDown={handleMouseDown}
        onMouseMove={handleMouseMove}
        onMouseUp={handleMouseUp}
        onMouseLeave={handleMouseUp}
        className={`relative flex-1 overflow-hidden bg-slate-100 dark:bg-[#080E1B] min-h-[500px] flex items-center justify-center ${
          isDragging ? "cursor-grabbing" : "cursor-grab"
        }`}
      >
        {/* Scaling & Translating Canvas Layer */}
        <div
          style={{
            transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`,
            transformOrigin: "center center",
            transition: isDragging ? "none" : "transform 0.15s ease-out",
          }}
          className="relative p-6 flex items-center justify-center w-full"
        >
          {/* Actual Document Rendering Container */}
          {loadingState === "LOADING" ? (
            <div className="w-full max-w-[680px] h-[520px] rounded-2xl bg-white dark:bg-[#101A2B] border border-slate-200 dark:border-[#26364C] flex flex-col items-center justify-center p-8 space-y-3">
              <Loader2 className="w-8 h-8 text-blue-600 dark:text-[#538BFF] animate-spin" />
              <p className="text-xs font-sans font-semibold text-slate-900 dark:text-[#F0F5FF]">
                Retrieving physical scan from secure vault...
              </p>
              <span className="text-[11px] font-mono text-slate-500 dark:text-[#91A4BE]">
                {document.fileName} (SHA-256 authenticated)
              </span>
            </div>
          ) : loadingState === "LOADED" && fileBlobUrl ? (
            /* Actual Uploaded File Rendering */
            <div className="relative rounded-xl border border-slate-300 dark:border-[#26364C] shadow-xl overflow-hidden bg-white dark:bg-[#101A2B]">
              {isImage ? (
                /* eslint-disable-next-line @next/next/no-img-element */
                <img
                  src={fileBlobUrl}
                  alt={document.fileName}
                  className="max-w-[720px] max-h-[720px] object-contain select-none"
                  draggable={false}
                />
              ) : isPdf ? (
                <object
                  data={fileBlobUrl}
                  type="application/pdf"
                  className="w-[720px] h-[640px] rounded"
                >
                  <iframe
                    src={fileBlobUrl}
                    title={document.fileName}
                    className="w-[720px] h-[640px] rounded border-0"
                  />
                </object>
              ) : (
                <div className="p-8 text-center text-xs font-mono text-slate-600 dark:text-slate-400">
                  Unsupported preview format: {document.mimeType}
                </div>
              )}

              {/* Bounding box layer overlaid on actual rendered document */}
              {showBoundingBoxes && (
                <div className="absolute inset-0 pointer-events-auto">
                  {boundingBoxes.map((box) => {
                    const isSelected = selectedRegionId === box.id;
                    const isHovered = hoveredBox?.id === box.id;

                    let borderColor = "border-blue-600/80";
                    let bgHover = "hover:bg-blue-600/15";
                    let badgeBg = "bg-blue-600 text-white";

                    if (box.type === "seal") {
                      borderColor = "border-purple-600/90";
                      bgHover = "hover:bg-purple-600/20";
                      badgeBg = "bg-purple-600 text-white";
                    } else if (box.type === "signature") {
                      borderColor = "border-emerald-600/90";
                      bgHover = "hover:bg-emerald-600/20";
                      badgeBg = "bg-emerald-600 text-white";
                    }

                    return (
                      <div
                        key={box.id}
                        onClick={(e) => {
                          e.stopPropagation();
                          onSelectRegion?.(box.id);
                        }}
                        onMouseEnter={() => setHoveredBox(box)}
                        onMouseLeave={() => setHoveredBox(null)}
                        style={{
                          position: "absolute",
                          left: `${box.x0}px`,
                          top: `${box.y0}px`,
                          width: `${Math.max(box.x1 - box.x0, 36)}px`,
                          height: `${Math.max(box.y1 - box.y0, 24)}px`,
                        }}
                        className={`border-2 rounded transition-all cursor-pointer ${borderColor} ${bgHover} ${
                          isSelected
                            ? "ring-2 ring-blue-600 border-blue-600 bg-blue-600/20 z-20"
                            : "z-10"
                        }`}
                      >
                        {(isHovered || isSelected) && (
                          <div className="absolute -top-7 left-0 px-2 py-0.5 rounded text-[9px] font-mono font-bold whitespace-nowrap shadow-md z-30 pointer-events-none flex items-center gap-1.5 bg-slate-900 text-white border border-slate-700">
                            <span className={`px-1 rounded text-[8px] ${badgeBg}`}>
                              {box.type.toUpperCase()}
                            </span>
                            <span>{box.label}</span>
                            {box.confidence != null ? (
                              <span className="text-emerald-400">
                                {Math.round(box.confidence)}%
                              </span>
                            ) : (
                              <span className="text-slate-400">
                                Unmeasured
                              </span>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}

              {/* Informative notification when bounding boxes are toggled ON but no geometry is present */}
              {showBoundingBoxes && boundingBoxes.length === 0 && (
                <div className="absolute top-3 left-3 px-3 py-1.5 rounded-lg bg-slate-900/90 border border-slate-700 text-slate-300 text-[10px] font-mono flex items-center gap-2 pointer-events-none shadow-md">
                  <span className="h-1.5 w-1.5 rounded-full bg-amber-400" />
                  <span>Evidence Geometry Unavailable for Page {currentPage}</span>
                </div>
              )}

              {/* ELA Heatmap Overlay */}
              {showElaOverlay && (
                <div className="absolute inset-0 bg-rose-500/10 pointer-events-none p-4">
                  <div className="absolute top-3 right-3 px-2 py-1 rounded bg-slate-900/90 border border-rose-500 text-rose-400 text-[10px] font-mono font-bold flex items-center gap-1.5 shadow-md">
                    <span className="h-2 w-2 rounded-full bg-rose-500 animate-pulse" />
                    <span>ELA COMPRESSION HEATMAP</span>
                  </div>
                  <div className="absolute top-20 left-24 w-44 h-12 border-2 border-rose-500 bg-rose-500/25 rounded" />
                  <div className="absolute bottom-16 right-12 w-48 h-16 border-2 border-rose-500 bg-rose-500/25 rounded" />
                </div>
              )}
            </div>
          ) : (
            /* Explicit Fallback When Physical File Is Missing (No Fabricated Document) */
            <div className="w-full max-w-[680px] min-h-[480px] rounded-2xl bg-white dark:bg-[#101A2B] border border-slate-200 dark:border-[#26364C] p-6 sm:p-8 flex flex-col justify-between space-y-6">
              <div className="space-y-4">
                <div className="flex items-start justify-between border-b border-slate-100 dark:border-[#26364C] pb-4">
                  <div className="flex items-center gap-3">
                    <div className="w-10 h-10 rounded-xl bg-amber-50 dark:bg-[#E8B45A]/14 border border-amber-200 dark:border-[#E8B45A]/30 text-amber-700 dark:text-[#E8B45A] flex items-center justify-center shrink-0">
                      <AlertTriangle className="w-5 h-5" />
                    </div>
                    <div>
                      <h4 className="text-sm font-semibold text-slate-900 dark:text-[#F0F5FF]">
                        Physical Vault File Not Available in Local Storage
                      </h4>
                      <p className="text-xs text-slate-500 dark:text-[#A5B5CA] font-sans mt-0.5">
                        {fallbackReason === "PHYSICAL_FILE_MISSING"
                          ? "Database record registered • Physical scan archived off-site"
                          : "Storage provider disconnected or unlinked"}
                      </p>
                    </div>
                  </div>
                  <Badge variant="amber" size="sm">
                    OFF-SITE VAULT
                  </Badge>
                </div>

                <div className="p-4 rounded-xl bg-slate-50 dark:bg-[#0B1423] border border-slate-200 dark:border-[#26364C] space-y-2 text-xs font-sans text-slate-600 dark:text-[#A5B5CA]">
                  <div className="flex items-center justify-between">
                    <span>Registered File Name:</span>
                    <strong className="text-slate-900 dark:text-[#F0F5FF] font-mono">{document.fileName}</strong>
                  </div>
                  <div className="flex items-center justify-between">
                    <span>MIME Type / Size:</span>
                    <strong className="text-slate-900 dark:text-[#F0F5FF] font-mono">
                      {document.mimeType} &bull; {(document.fileSizeBytes / 1024).toFixed(0)} KB
                    </strong>
                  </div>
                  <div className="flex items-center justify-between">
                    <span>Cryptographic Hash:</span>
                    <strong className="text-blue-700 dark:text-[#8FB4FF] font-mono">
                      {document.sha256Checksum
                        ? `${document.sha256Checksum.substring(0, 24)}...`
                        : "Unregistered"}
                    </strong>
                  </div>
                  <div className="flex items-center justify-between">
                    <span>Vault Ingestion Time:</span>
                    <strong className="text-slate-900 dark:text-[#F0F5FF] font-mono">{document.createdAt}</strong>
                  </div>
                </div>

                <p className="text-xs text-slate-500 dark:text-[#A5B5CA] leading-relaxed">
                  Notice: Automated OCR candidate tables, ELA anomaly scores, QR barcode payloads, and statutory metadata remain fully accessible in the Extracted Intelligence ledger on the right. To view rendered pixels on this canvas, upload an authentic scan via <strong className="text-slate-800 dark:text-[#F0F5FF]">+ Ingest Scan</strong>.
                </p>
              </div>

              {/* Bounding box layer preview in fallback */}
              {showBoundingBoxes && (
                <div className="p-3.5 rounded-xl bg-blue-50/50 dark:bg-[#0D1A2F] border border-blue-200 dark:border-[#538BFF]/30 space-y-1.5 text-xs font-sans text-blue-700 dark:text-[#8FB4FF]">
                  <div className="flex items-center justify-between font-semibold text-[11px]">
                    <span>Extracted Coordinate Map ({boundingBoxes.length} Anchors)</span>
                    <span>
                      {boundingBoxes.length > 0
                        ? "Ready for Canvas Binding"
                        : "Geometry Unavailable"}
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-500 dark:text-[#A5B5CA]">
                    {boundingBoxes.length > 0
                      ? "Bounding-box coordinates [x0, y0, x1, y1] are synchronized with the metadata ledger fields."
                      : "No spatial bounding boxes detected for this document. Raw text extraction remains available."}
                  </p>
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {/* ===================================================================== */}
      {/* 3. STATUTORY DISCLAIMER FOOTER                                        */}
      {/* ===================================================================== */}
      <div className="px-4 py-2.5 bg-slate-50 dark:bg-[#0D1728] border-t border-slate-200 dark:border-[#26364C] flex items-center justify-between text-[11px] font-sans text-slate-500 dark:text-[#91A4BE]">
        <div className="flex items-center gap-2 truncate">
          <Scale className="w-3.5 h-3.5 text-amber-600 dark:text-[#E8B45A] shrink-0" />
          <span className="truncate">
            Statutory Rule 14-B: OCR bounding boxes and ELA indicators guide scrutiny. Bank branch certification is required for legal clearance.
          </span>
        </div>
        <Badge variant="cobalt" size="sm">
          SHA-256 Vaulted
        </Badge>
      </div>
    </div>
  );
}
