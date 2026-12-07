"use client";

import React from "react";
import type {
  CompositeRiskScoreDto,
  DocumentDto,
  RiskFindingDto,
} from "@/lib/fdr/types";
import { Badge, type BadgeVariant } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card, CardHeader, CardTitle, CardContent } from "@/components/ui/Card";
import {
  ShieldAlert,
  ShieldCheck,
  AlertTriangle,
  Scale,
  QrCode,
  Activity,
  Fingerprint,
  FileText,
  ArrowRight,
  CheckCircle2,
  XCircle,
  HelpCircle,
  Cpu,
} from "lucide-react";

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

  // Risk tier badge mapping
  const riskTierVariant: Record<string, BadgeVariant> = {
    CRITICAL: "rose",
    HIGH: "amber",
    MEDIUM: "amber",
    LOW: "emerald",
  };

  const badgeVariant = riskTierVariant[compositeRisk.riskTier] || "slate";

  return (
    <div className="space-y-5">
      {/* ===================================================================== */}
      {/* 1. COMPOSITE FORENSIC RISK HERO                                      */}
      {/* ===================================================================== */}
      <Card variant="elevated" className="overflow-hidden">
        <div className="p-4 sm:p-5 border-b border-slate-100 dark:border-slate-800 bg-gradient-to-r from-slate-50 via-white to-blue-50/30 dark:from-slate-900 dark:via-slate-900 dark:to-blue-950/20">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <span className="text-[10px] font-mono uppercase tracking-wider text-slate-500 dark:text-slate-400 block font-semibold">
                Multi-Pipeline Composite Risk Score
              </span>
              <div className="flex items-baseline gap-2.5 mt-1">
                <span className="text-3xl font-black font-mono text-slate-900 dark:text-white tabular-nums tracking-tight">
                  {compositeRisk.score}
                </span>
                <span className="text-xs font-mono text-slate-400 dark:text-slate-500 font-semibold">
                  / 100
                </span>
                <Badge variant={badgeVariant} size="md" dot>
                  {compositeRisk.riskTier} RISK &bull; {compositeRisk.statusLabel}
                </Badge>
              </div>
            </div>

            <div className="text-left sm:text-right text-xs font-mono bg-white dark:bg-slate-800/80 p-2 sm:p-2.5 rounded-xl border border-slate-200/80 dark:border-slate-700">
              <span className="text-slate-500 dark:text-slate-400 block text-[10px] uppercase font-semibold">
                Open Findings
              </span>
              <span className="font-extrabold text-slate-900 dark:text-white text-sm tabular-nums">
                {compositeRisk.openFindingsCount}{" "}
                <span className="text-xs font-normal text-slate-400">
                  of {compositeRisk.totalFindingsCount}
                </span>
              </span>
            </div>
          </div>
        </div>

        {/* Mandatory Statutory Disclaimer Alert (Rule 14-B) */}
        <div className="p-3.5 sm:p-4 bg-amber-50/80 dark:bg-amber-950/40 border-t border-amber-200/80 dark:border-amber-800/60 flex items-start gap-3 text-xs">
          <div className="p-1 rounded-lg bg-amber-100 dark:bg-amber-900/60 text-amber-700 dark:text-amber-400 shrink-0 mt-0.5">
            <Scale className="w-4 h-4" aria-hidden="true" />
          </div>
          <div className="space-y-1">
            <strong className="block text-[11px] font-mono uppercase tracking-wide text-amber-950 dark:text-amber-300 font-bold">
              Statutory Scrutiny Notice (Rule 14-B)
            </strong>
            <p className="text-[11px] font-sans leading-relaxed text-amber-900 dark:text-amber-300/90">
              {compositeRisk.disclaimer ||
                'Administrative risk scores and forensic screening indicators are decision-support metrics designed to guide regulatory scrutiny. A high score does not prove criminal forgery; conversely, "No indicators found" does NOT imply the instrument is authentic. Direct statutory bank verification is always required.'}
            </p>
          </div>
        </div>
      </Card>

      {/* ===================================================================== */}
      {/* 2. ANALYZER PIPELINE READINESS GRID                                  */}
      {/* ===================================================================== */}
      <Card variant="default">
        <CardHeader className="py-3 px-4 sm:px-5">
          <CardTitle className="text-xs font-mono uppercase tracking-wider flex items-center gap-2">
            <Cpu className="w-4 h-4 text-blue-600 dark:text-blue-400" />
            <span>Analyzer Diagnostics &amp; Evidence Matrix</span>
          </CardTitle>
          <span className="text-[10px] font-mono text-slate-400 dark:text-slate-500 uppercase">
            4 Detection Engines
          </span>
        </CardHeader>

        <CardContent className="p-4 sm:p-5 pt-3">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs font-mono">
            {/* Diagnostic 1: OCR Engine */}
            <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-900/70 border border-slate-200 dark:border-slate-800 space-y-1.5 transition-colors">
              <div className="flex items-center justify-between">
                <span className="text-slate-500 dark:text-slate-400 text-[10px] font-bold flex items-center gap-1.5">
                  <FileText className="w-3 h-3 text-blue-500" />
                  <span>TESSERACT WASM OCR</span>
                </span>
                <Badge
                  variant={
                    ocrData
                      ? ocrData.status === "FAILED"
                        ? "rose"
                        : "emerald"
                      : "slate"
                  }
                  size="sm"
                >
                  {ocrData ? ocrData.status || "COMPLETED" : "NOT_RUN"}
                </Badge>
              </div>
              <p className="font-bold text-slate-900 dark:text-slate-100">
                {ocrData
                  ? `${ocrData.ocrEngine || "Tesseract.js"} (${
                      ocrData.confidenceScore != null
                        ? `${ocrData.confidenceScore.toFixed(0)}% conf`
                        : "Unmeasured / Failed"
                    })`
                  : "Awaiting OCR Run"}
              </p>
              {ocrData?.processingDurationMs && (
                <p className="text-[10px] text-slate-500 dark:text-slate-400">
                  Execution: {ocrData.processingDurationMs}ms
                </p>
              )}
            </div>

            {/* Diagnostic 2: Barcode / QR Decoder */}
            <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-900/70 border border-slate-200 dark:border-slate-800 space-y-1.5 transition-colors">
              <div className="flex items-center justify-between">
                <span className="text-slate-500 dark:text-slate-400 text-[10px] font-bold flex items-center gap-1.5">
                  <QrCode className="w-3 h-3 text-teal-500" />
                  <span>QR CROSS-VALIDATION</span>
                </span>
                <Badge
                  variant={
                    barcodes.length > 0
                      ? barcodes.some((b) => b.hasMismatch)
                        ? "rose"
                        : "emerald"
                      : "slate"
                  }
                  size="sm"
                >
                  {barcodes.length > 0
                    ? barcodes.some((b) => b.hasMismatch)
                      ? "MISMATCH"
                      : "VERIFIED"
                    : "NO_CODES"}
                </Badge>
              </div>
              <p className="font-bold text-slate-900 dark:text-slate-100">
                {barcodes.length > 0
                  ? `${barcodes.length} QR Code(s) Decoded`
                  : "No 2D Barcodes Present"}
              </p>
              {barcodes[0] && (
                <p className="text-[10px] text-slate-500 dark:text-slate-400 truncate">
                  Schema: {barcodes[0].schemaType}
                </p>
              )}
            </div>

            {/* Diagnostic 3: ELA Analyzer */}
            <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-900/70 border border-slate-200 dark:border-slate-800 space-y-1.5 transition-colors">
              <div className="flex items-center justify-between">
                <span className="text-slate-500 dark:text-slate-400 text-[10px] font-bold flex items-center gap-1.5">
                  <Activity className="w-3 h-3 text-indigo-500" />
                  <span>ERROR LEVEL ANALYSIS (ELA)</span>
                </span>
                <Badge variant={ela ? "cobalt" : "slate"} size="sm">
                  {ela ? "SCREENED" : "NOT_PROFILED"}
                </Badge>
              </div>
              <p className="font-bold text-slate-900 dark:text-slate-100">
                {ela
                  ? `Avg Error: ${ela.averageErrorLevel.toFixed(1)} (Peak ${ela.peakError})`
                  : "Unprofiled"}
              </p>
              <p className="text-[10px] text-amber-700 dark:text-amber-400 flex items-center gap-1">
                <AlertTriangle className="w-3 h-3 shrink-0" />
                <span>Screening heuristic &bull; Not proof of forgery</span>
              </p>
            </div>

            {/* Diagnostic 4: Seal & Signature Detector */}
            <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-900/70 border border-slate-200 dark:border-slate-800 space-y-1.5 transition-colors">
              <div className="flex items-center justify-between">
                <span className="text-slate-500 dark:text-slate-400 text-[10px] font-bold flex items-center gap-1.5">
                  <Fingerprint className="w-3 h-3 text-purple-500" />
                  <span>SEAL &amp; SIGNATURE DETECTOR</span>
                </span>
                <Badge variant={visualRegions.length > 0 ? "violet" : "slate"} size="sm">
                  {visualRegions.length > 0 ? "EXPERIMENTAL" : "NOT_DETECTED"}
                </Badge>
              </div>
              <p className="font-bold text-slate-900 dark:text-slate-100">
                {visualRegions.length > 0
                  ? `${visualRegions.length} Candidate Region(s)`
                  : "No Anchors Identified"}
              </p>
              <p className="text-[10px] text-purple-700 dark:text-purple-400">
                Experimental heuristic &bull; Non-probative
              </p>
            </div>
          </div>
        </CardContent>
      </Card>

      {/* ===================================================================== */}
      {/* 3. BARCODE COMPARISON DETAILED TABLE (IF PRESENT)                    */}
      {/* ===================================================================== */}
      {barcodes.length > 0 &&
        barcodes[0].comparisons &&
        barcodes[0].comparisons.length > 0 && (
          <Card variant="default">
            <CardHeader className="py-3 px-4 sm:px-5">
              <CardTitle className="text-xs font-mono uppercase tracking-wider flex items-center justify-between w-full">
                <span className="flex items-center gap-2">
                  <QrCode className="w-4 h-4 text-teal-600 dark:text-teal-400" />
                  <span>QR Cross-Validation Ledger</span>
                </span>
                <span className="text-[10px] font-normal text-slate-500 dark:text-slate-400 lowercase">
                  source: ZXing Core Engine
                </span>
              </CardTitle>
            </CardHeader>

            <CardContent className="p-0 overflow-x-auto">
              <table className="w-full text-left text-xs font-mono border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900 text-slate-500 dark:text-slate-400 text-[10px] uppercase font-semibold">
                    <th className="py-2.5 px-4">Field</th>
                    <th className="py-2.5 px-4">QR Payload Value</th>
                    <th className="py-2.5 px-4">Registered Certificate Value</th>
                    <th className="py-2.5 px-4 text-right">Outcome</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {barcodes[0].comparisons.map((c, idx) => (
                    <tr
                      key={idx}
                      className="hover:bg-slate-50/80 dark:hover:bg-slate-800/50 transition-colors"
                    >
                      <td className="py-2.5 px-4 font-bold text-slate-900 dark:text-slate-100 uppercase">
                        {c.field}
                      </td>
                      <td className="py-2.5 px-4 text-slate-600 dark:text-slate-300">
                        {c.firstValue}
                      </td>
                      <td className="py-2.5 px-4 text-slate-600 dark:text-slate-300">
                        {c.secondValue}
                      </td>
                      <td className="py-2.5 px-4 text-right">
                        <Badge
                          variant={
                            c.outcome === "MATCH"
                              ? "emerald"
                              : c.outcome === "MISMATCH"
                              ? "rose"
                              : "slate"
                          }
                          size="sm"
                        >
                          {c.outcome}
                        </Badge>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </CardContent>
          </Card>
        )}

      {/* ===================================================================== */}
      {/* 4. METADATA & EXIF FORENSICS                                         */}
      {/* ===================================================================== */}
      {metadata && (
        <Card variant="subtle" className="p-4 space-y-2 text-xs font-mono">
          <h4 className="font-bold text-slate-900 dark:text-slate-100 uppercase tracking-wider text-[11px] border-b border-slate-200 dark:border-slate-800 pb-2 flex items-center justify-between">
            <span className="flex items-center gap-1.5">
              <FileText className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
              <span>Document Metadata &amp; File Integrity</span>
            </span>
            <span className="text-[10px] text-slate-500 font-normal">
              EXIF / PDF Header
            </span>
          </h4>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-[11px] text-slate-600 dark:text-slate-400 pt-1">
            <div>
              <span className="text-slate-400">Software: </span>
              <strong className="text-slate-900 dark:text-slate-200">
                {metadata.software || "None recorded"}
              </strong>
            </div>
            <div>
              <span className="text-slate-400">PDF Producer: </span>
              <strong className="text-slate-900 dark:text-slate-200">
                {metadata.producer || "Standard PDF Driver"}
              </strong>
            </div>
            <div>
              <span className="text-slate-400">Creation Date: </span>
              <strong className="text-slate-900 dark:text-slate-200">
                {metadata.creationDate || "N/A"}
              </strong>
            </div>
            <div>
              <span className="text-slate-400">Modification Date: </span>
              <strong className="text-slate-900 dark:text-slate-200">
                {metadata.modificationDate || "Unmodified"}
              </strong>
            </div>
          </div>
        </Card>
      )}

      {/* ===================================================================== */}
      {/* 5. RISK FINDINGS & ANOMALIES LIST                                    */}
      {/* ===================================================================== */}
      <div className="space-y-3">
        <div className="flex items-center justify-between text-xs font-mono">
          <h4 className="font-bold text-slate-900 dark:text-white uppercase tracking-wider flex items-center gap-2">
            <ShieldAlert className="w-4 h-4 text-rose-600 dark:text-rose-400" />
            <span>Active Forensic Findings ({findings.length})</span>
          </h4>
          <span className="text-[10px] text-slate-500 dark:text-slate-400 font-semibold uppercase">
            Auditable Regulatory Queue
          </span>
        </div>

        {findings.length === 0 ? (
          <Card
            variant="default"
            className="p-8 text-center text-xs font-mono text-slate-500 dark:text-slate-400 space-y-2"
          >
            <div className="w-12 h-12 rounded-2xl bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-800 text-emerald-600 dark:text-emerald-400 flex items-center justify-center mx-auto text-xl">
              <ShieldCheck className="w-6 h-6" />
            </div>
            <div className="space-y-1">
              <p className="font-bold text-slate-900 dark:text-white text-sm">
                Zero Unresolved Discrepancies
              </p>
              <p className="text-[11px] max-w-sm mx-auto leading-relaxed">
                Document scan has passed automated baseline integrity checks. No open risk anomalies remain in queue.
              </p>
            </div>
          </Card>
        ) : (
          <div className="space-y-2.5">
            {findings.map((finding) => (
              <div
                key={finding.id}
                className={`p-4 rounded-xl border transition-all space-y-3 ${
                  finding.isResolved
                    ? "bg-slate-50/70 dark:bg-slate-900/50 border-slate-200 dark:border-slate-800 opacity-80"
                    : finding.severity === "CRITICAL"
                    ? "bg-rose-50/60 dark:bg-rose-950/30 border-rose-200 dark:border-rose-900/60"
                    : "bg-amber-50/60 dark:bg-amber-950/30 border-amber-200 dark:border-amber-900/60"
                }`}
              >
                <div className="flex items-start justify-between gap-2.5">
                  <div className="space-y-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-[10px] font-mono font-bold px-2 py-0.5 rounded bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-blue-700 dark:text-blue-400">
                        {finding.riskCode}
                      </span>
                      <Badge
                        variant={
                          finding.severity === "CRITICAL"
                            ? "rose"
                            : finding.severity === "WARNING"
                            ? "amber"
                            : "slate"
                        }
                        size="sm"
                      >
                        {finding.severity}
                      </Badge>
                      {finding.isResolved && (
                        <Badge variant="emerald" size="sm">
                          RESOLVED
                        </Badge>
                      )}
                    </div>
                    <h5 className="text-xs font-bold text-slate-900 dark:text-white">
                      {finding.description}
                    </h5>
                  </div>
                </div>

                {finding.recommendedAction && (
                  <p className="text-xs text-slate-600 dark:text-slate-400 font-mono italic flex items-start gap-1.5 bg-white/70 dark:bg-slate-900/70 p-2.5 rounded-lg border border-slate-200/60 dark:border-slate-800">
                    <Scale className="w-3.5 h-3.5 text-slate-500 shrink-0 mt-0.5" />
                    <span>Statutory Protocol: {finding.recommendedAction}</span>
                  </p>
                )}

                <div className="flex items-center justify-between pt-2 border-t border-slate-200/80 dark:border-slate-800 text-[11px] font-mono">
                  <span className="text-slate-500 dark:text-slate-400">
                    {finding.isResolved
                      ? `Resolved: ${finding.reviewerDecision || "ADJUDICATED"}`
                      : "Pending Scrutiny Adjudication"}
                  </span>

                  {!finding.isResolved && (
                    <Button
                      variant="primary"
                      size="xs"
                      rightIcon={<ArrowRight className="w-3 h-3" />}
                      onClick={() => onAdjudicateFinding(finding)}
                    >
                      Adjudicate
                    </Button>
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
