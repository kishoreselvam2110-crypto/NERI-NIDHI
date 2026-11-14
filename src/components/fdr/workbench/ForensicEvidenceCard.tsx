"use client";

import React from "react";
import type {
  CompositeRiskScoreDto,
  DocumentDto,
  RiskFindingDto,
} from "@/lib/fdr/types";

export interface ForensicEvidenceCardProps {
  document: DocumentDto | null;
  findings: RiskFindingDto[];
  compositeRisk: CompositeRiskScoreDto;
  onAdjudicateFinding: (finding: RiskFindingDto) => void;
}

export function ForensicEvidenceCard({
  document,
  findings,
  compositeRisk,
  onAdjudicateFinding,
}: ForensicEvidenceCardProps) {
  const ocrData = document?.extractedData;
  const ela = document?.elaResult;
  const barcodes = document?.barcodes || [];
  const metadata = document?.metadata;
  const visualRegions = document?.visualRegions || [];
  const layoutFindings = document?.layoutFindings || [];

  return (
    <div className="space-y-5">
      {/* 1. COMPOSITE FORENSIC RISK HERO */}
      <div className="p-4 rounded-xl bg-white border border-[#E5E7EB] shadow-xs space-y-3">
        <div className="flex items-center justify-between border-b border-[#F3F4F6] pb-2.5">
          <div>
            <span className="text-[10px] font-mono uppercase tracking-wider text-[#6B7280] block">
              Multi-Pipeline Composite Risk Score
            </span>
            <div className="flex items-baseline gap-2 mt-0.5">
              <span className="text-2xl font-black font-mono text-[#111827] tabular-nums">
                {compositeRisk.score}
              </span>
              <span className="text-xs font-mono text-[#6B7280]">/ 100</span>
              <span
                className={`text-[11px] font-mono font-bold px-2.5 py-0.5 rounded-full border ${
                  compositeRisk.riskTier === "CRITICAL"
                    ? "bg-rose-50 text-rose-700 border-rose-300"
                    : compositeRisk.riskTier === "HIGH"
                    ? "bg-amber-50 text-amber-700 border-amber-300"
                    : compositeRisk.riskTier === "MEDIUM"
                    ? "bg-yellow-50 text-yellow-800 border-yellow-300"
                    : "bg-emerald-50 text-emerald-700 border-emerald-300"
                }`}
              >
                {compositeRisk.riskTier} RISK &bull; {compositeRisk.statusLabel}
              </span>
            </div>
          </div>

          <div className="text-right text-xs font-mono">
            <span className="text-[#6B7280] block text-[10px]">Open Findings</span>
            <span className="font-extrabold text-[#111827]">
              {compositeRisk.openFindingsCount} of {compositeRisk.totalFindingsCount}
            </span>
          </div>
        </div>

        {/* Mandatory Statutory Disclaimer Alert */}
        <div className="p-3 rounded-lg bg-amber-50 border border-amber-200 text-xs font-mono text-amber-900 flex items-start gap-2.5">
          <svg className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M13 16h-1v-4h-1m1-4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
          </svg>
          <div className="space-y-0.5">
            <strong className="block text-[11px] text-amber-950 font-bold">
              STATUTORYscrutiny NOTICE (RULE 14-B)
            </strong>
            <p className="text-[11px] leading-relaxed text-amber-900">
              {compositeRisk.disclaimer ||
                'Administrative risk scores and forensic screening indicators are decision-support metrics designed to guide regulatory scrutiny. A high score does not prove criminal forgery; conversely, "No indicators found" does NOT imply the instrument is authentic. Direct statutory bank verification is always required.'}
            </p>
          </div>
        </div>
      </div>

      {/* 2. ANALYZER PIPELINE READINESS GRID */}
      <div className="p-4 rounded-xl bg-white border border-[#E5E7EB] shadow-xs space-y-3">
        <h4 className="text-xs font-mono font-bold text-[#111827] uppercase tracking-wider">
          Analyzer Diagnostics &amp; Evidence Matrix
        </h4>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs font-mono">
          {/* Diagnostic 1: OCR Engine */}
          <div className="p-3 rounded-lg bg-[#F9FAFB] border border-[#E5E7EB] space-y-1">
            <div className="flex items-center justify-between">
              <span className="text-[#6B7280] text-[10px] font-semibold">TESSERACT WASM OCR</span>
              <span
                className={`text-[10px] font-bold px-1.5 py-0.2 rounded border ${
                  ocrData
                    ? ocrData.status === "FAILED"
                      ? "bg-rose-50 text-rose-700 border-rose-200"
                      : "bg-emerald-50 text-emerald-700 border-emerald-200"
                    : "bg-gray-100 text-gray-600 border-gray-200"
                }`}
              >
                {ocrData ? (ocrData.status || "COMPLETED") : "NOT_RUN"}
              </span>
            </div>
            <p className="font-bold text-[#111827]">
              {ocrData
                ? `${ocrData.ocrEngine || "Tesseract.js"} (${
                    ocrData.confidenceScore != null
                      ? `${ocrData.confidenceScore.toFixed(0)}% conf`
                      : "Unmeasured / Failed"
                  })`
                : "Awaiting OCR Run"}
            </p>
            {ocrData?.processingDurationMs && (
              <p className="text-[10px] text-[#6B7280]">
                Execution: {ocrData.processingDurationMs}ms
              </p>
            )}
          </div>

          {/* Diagnostic 2: Barcode / QR Decoder */}
          <div className="p-3 rounded-lg bg-[#F9FAFB] border border-[#E5E7EB] space-y-1">
            <div className="flex items-center justify-between">
              <span className="text-[#6B7280] text-[10px] font-semibold">QR CROSS-VALIDATION</span>
              <span
                className={`text-[10px] font-bold px-1.5 py-0.2 rounded border ${
                  barcodes.length > 0
                    ? barcodes.some((b) => b.hasMismatch)
                      ? "bg-rose-50 text-rose-700 border-rose-200"
                      : "bg-emerald-50 text-emerald-700 border-emerald-200"
                    : "bg-gray-100 text-gray-600 border-gray-200"
                }`}
              >
                {barcodes.length > 0 ? (barcodes.some((b) => b.hasMismatch) ? "MISMATCH" : "VERIFIED") : "NO_CODES"}
              </span>
            </div>
            <p className="font-bold text-[#111827]">
              {barcodes.length > 0 ? `${barcodes.length} QR Code(s) Decoded` : "No 2D Barcodes Present"}
            </p>
            {barcodes[0] && (
              <p className="text-[10px] text-[#6B7280] truncate">
                Schema: {barcodes[0].schemaType}
              </p>
            )}
          </div>

          {/* Diagnostic 3: ELA Analyzer */}
          <div className="p-3 rounded-lg bg-[#F9FAFB] border border-[#E5E7EB] space-y-1">
            <div className="flex items-center justify-between">
              <span className="text-[#6B7280] text-[10px] font-semibold">ERROR LEVEL ANALYSIS (ELA)</span>
              <span
                className={`text-[10px] font-bold px-1.5 py-0.2 rounded border ${
                  ela
                    ? "bg-blue-50 text-[#3758F9] border-blue-200"
                    : "bg-gray-100 text-gray-600 border-gray-200"
                }`}
              >
                {ela ? "SCREENED" : "NOT_PROFILED"}
              </span>
            </div>
            <p className="font-bold text-[#111827]">
              {ela ? `Avg Error: ${ela.averageErrorLevel.toFixed(1)} (Peak ${ela.peakError})` : "Unprofiled"}
            </p>
            <p className="text-[10px] text-amber-700">
              Screening heuristic &bull; Not proof of forgery
            </p>
          </div>

          {/* Diagnostic 4: Seal & Signature Detector */}
          <div className="p-3 rounded-lg bg-[#F9FAFB] border border-[#E5E7EB] space-y-1">
            <div className="flex items-center justify-between">
              <span className="text-[#6B7280] text-[10px] font-semibold">SEAL &amp; SIGNATURE DETECTOR</span>
              <span
                className={`text-[10px] font-bold px-1.5 py-0.2 rounded border ${
                  visualRegions.length > 0
                    ? "bg-purple-50 text-purple-700 border-purple-200"
                    : "bg-gray-100 text-gray-600 border-gray-200"
                }`}
              >
                {visualRegions.length > 0 ? "EXPERIMENTAL" : "NOT_DETECTED"}
              </span>
            </div>
            <p className="font-bold text-[#111827]">
              {visualRegions.length > 0 ? `${visualRegions.length} Candidate Region(s)` : "No Anchors Identified"}
            </p>
            <p className="text-[10px] text-purple-700">
              Experimental heuristic &bull; Non-probative
            </p>
          </div>
        </div>
      </div>

      {/* 3. BARCODE COMPARISON DETAILED TABLE (IF PRESENT) */}
      {barcodes.length > 0 && barcodes[0].comparisons && barcodes[0].comparisons.length > 0 && (
        <div className="p-4 rounded-xl bg-white border border-[#E5E7EB] shadow-xs space-y-3">
          <h4 className="text-xs font-mono font-bold text-[#111827] uppercase tracking-wider flex items-center justify-between">
            <span>QR Cross-Validation Ledger</span>
            <span className="text-[10px] text-[#6B7280]">Source: ZXing Core Engine</span>
          </h4>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs font-mono border-collapse">
              <thead>
                <tr className="border-b border-[#E5E7EB] text-[#6B7280] text-[10px] uppercase">
                  <th className="py-2 px-2">Field</th>
                  <th className="py-2 px-2">QR Extracted</th>
                  <th className="py-2 px-2">Certificate Value</th>
                  <th className="py-2 px-2 text-right">Outcome</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#F3F4F6]">
                {barcodes[0].comparisons.map((c, idx) => (
                  <tr key={idx} className="hover:bg-[#F9FAFB]">
                    <td className="py-2 px-2 font-bold text-[#111827] uppercase">{c.field}</td>
                    <td className="py-2 px-2 text-[#6B7280]">{c.firstValue}</td>
                    <td className="py-2 px-2 text-[#6B7280]">{c.secondValue}</td>
                    <td className="py-2 px-2 text-right">
                      <span
                        className={`inline-flex px-1.5 py-0.5 rounded text-[10px] font-bold ${
                          c.outcome === "MATCH"
                            ? "bg-emerald-50 text-emerald-700 border border-emerald-200"
                            : c.outcome === "MISMATCH"
                            ? "bg-rose-50 text-rose-700 border border-rose-200"
                            : "bg-gray-100 text-gray-700 border border-gray-200"
                        }`}
                      >
                        {c.outcome}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* 4. METADATA & EXIF FORENSICS */}
      {metadata && (
        <div className="p-4 rounded-xl bg-white border border-[#E5E7EB] shadow-xs space-y-2 text-xs font-mono">
          <h4 className="font-bold text-[#111827] uppercase tracking-wider text-[11px] border-b border-[#F3F4F6] pb-2">
            Document Metadata &amp; File Integrity
          </h4>
          <div className="grid grid-cols-2 gap-2 text-[11px] text-[#6B7280]">
            <div>
              <span>Software: </span>
              <strong className="text-[#111827]">{metadata.software || "None recorded"}</strong>
            </div>
            <div>
              <span>PDF Producer: </span>
              <strong className="text-[#111827]">{metadata.producer || "Standard PDF Driver"}</strong>
            </div>
            <div>
              <span>Creation Date: </span>
              <strong className="text-[#111827]">{metadata.creationDate || "N/A"}</strong>
            </div>
            <div>
              <span>Modification Date: </span>
              <strong className="text-[#111827]">{metadata.modificationDate || "Unmodified"}</strong>
            </div>
          </div>
        </div>
      )}

      {/* 5. RISK FINDINGS & ANOMALIES LIST */}
      <div className="space-y-3">
        <h4 className="text-xs font-mono font-bold text-[#111827] uppercase tracking-wider flex items-center justify-between">
          <span>Active Forensic Findings ({findings.length})</span>
          <span className="text-[10px] text-[#6B7280]">Auditable Regulatory Queue</span>
        </h4>

        {findings.length === 0 ? (
          <div className="p-6 text-center rounded-xl bg-white border border-[#E5E7EB] shadow-xs text-xs font-mono text-[#6B7280] space-y-1">
            <span className="text-2xl block">🛡️</span>
            <p className="font-bold text-[#111827]">Zero Unresolved Discrepancies</p>
            <p className="text-[11px]">
              Document scan has passed automated baseline integrity checks.
            </p>
          </div>
        ) : (
          <div className="space-y-2.5">
            {findings.map((finding) => (
              <div
                key={finding.id}
                className={`p-4 rounded-xl border transition-all space-y-2.5 ${
                  finding.isResolved
                    ? "bg-gray-50/70 border-[#E5E7EB] opacity-75"
                    : finding.severity === "CRITICAL"
                    ? "bg-rose-50/50 border-rose-300"
                    : "bg-amber-50/50 border-amber-300"
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <span className="text-[10px] font-mono font-bold px-2 py-0.5 rounded bg-white border border-[#E5E7EB] text-[#3758F9]">
                      {finding.riskCode}
                    </span>
                    <h5 className="text-xs font-bold text-[#111827] mt-1">
                      {finding.description}
                    </h5>
                  </div>
                  <span
                    className={`text-[10px] font-mono font-bold px-2 py-0.5 rounded-full uppercase ${
                      finding.severity === "CRITICAL"
                        ? "bg-rose-600 text-white"
                        : "bg-amber-500 text-white"
                    }`}
                  >
                    {finding.severity}
                  </span>
                </div>

                {finding.recommendedAction && (
                  <p className="text-xs text-[#6B7280] italic font-mono">
                    Statutory Protocol: {finding.recommendedAction}
                  </p>
                )}

                <div className="flex items-center justify-between pt-2 border-t border-[#E5E7EB] text-[11px] font-mono">
                  <span className="text-[#6B7280]">
                    {finding.isResolved
                      ? `Resolved: ${finding.reviewerDecision}`
                      : "Pending Scrutiny Adjudication"}
                  </span>

                  {!finding.isResolved && (
                    <button
                      type="button"
                      onClick={() => onAdjudicateFinding(finding)}
                      className="px-3 py-1 rounded-lg bg-[#3758F9] hover:bg-[#2B44C9] text-white text-xs font-semibold cursor-pointer shadow-2xs transition-colors"
                    >
                      Adjudicate &rarr;
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
