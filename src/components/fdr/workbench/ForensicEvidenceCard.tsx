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
      <Card variant="default" className="overflow-hidden">
        <div className="p-4 sm:p-5 border-b border-slate-100 dark:border-[#26364C] bg-slate-50/40 dark:bg-[#0D1728]">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <span className="text-[11px] font-sans uppercase tracking-wider text-slate-500 dark:text-[#91A4BE] block font-semibold">
                Multi-Pipeline Composite Risk Score
              </span>
              <div className="flex items-baseline gap-2.5 mt-1 flex-wrap">
                <span className="text-3xl font-bold font-sans text-slate-900 dark:text-[#F0F5FF] tabular-nums tracking-tight">
                  {compositeRisk.score}
                </span>
                <span className="text-xs font-sans text-slate-400 dark:text-[#91A4BE] font-semibold">
                  / 100
                </span>
                <Badge variant={badgeVariant} size="md" dot>
                  {compositeRisk.riskTier} RISK &bull; {compositeRisk.statusLabel}
                </Badge>
              </div>
            </div>

            <div className="text-left sm:text-right text-xs font-sans bg-white dark:bg-[#0B1423] p-2.5 rounded-xl border border-slate-200/80 dark:border-[#26364C]">
              <span className="text-slate-500 dark:text-[#91A4BE] block text-[10px] uppercase font-semibold tracking-wider">
                Open Findings
              </span>
              <span className="font-bold text-slate-900 dark:text-[#F0F5FF] text-sm tabular-nums">
                {compositeRisk.openFindingsCount}{" "}
                <span className="text-xs font-normal text-slate-400 dark:text-[#91A4BE]">
                  of {compositeRisk.totalFindingsCount}
                </span>
              </span>
            </div>
          </div>
        </div>

        {/* Mandatory Statutory Disclaimer Alert (Rule 14-B) */}
        <div className="p-3.5 sm:p-4 bg-amber-50/80 dark:bg-[#151821] border-t border-amber-200/80 dark:border-[#E8B45A]/30 flex items-start gap-3 text-xs">
          <div className="p-1 rounded-lg bg-amber-100 dark:bg-[#E8B45A]/15 text-amber-700 dark:text-[#E8B45A] shrink-0 mt-0.5">
            <Scale className="w-4 h-4" aria-hidden="true" />
          </div>
          <div className="space-y-1">
            <strong className="block text-[11px] font-sans uppercase tracking-wide text-amber-950 dark:text-[#E8B45A] font-semibold">
              Statutory Scrutiny Notice (Rule 14-B)
            </strong>
            <p className="text-[11px] font-sans leading-relaxed text-amber-900 dark:text-[#A5B5CA]">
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
          <CardTitle className="text-xs font-sans uppercase tracking-wider flex items-center gap-2">
            <Cpu className="w-4 h-4 text-blue-600 dark:text-[#538BFF]" />
            <span>Analyzer Diagnostics &amp; Evidence Matrix</span>
          </CardTitle>
          <span className="text-[10px] font-sans text-slate-400 dark:text-[#91A4BE] uppercase font-semibold tracking-wider">
            4 Detection Engines
          </span>
        </CardHeader>

        <CardContent className="p-4 sm:p-5 pt-3">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs font-sans">
            {/* Diagnostic 1: OCR Engine */}
            <div className="p-3 rounded-xl bg-slate-50 dark:bg-[#0B1423] border border-slate-200 dark:border-[#26364C] space-y-1.5 transition-colors">
              <div className="flex items-center justify-between">
                <span className="text-slate-500 dark:text-[#91A4BE] text-[10px] font-semibold flex items-center gap-1.5">
                  <FileText className="w-3 h-3 text-blue-500 dark:text-[#538BFF]" />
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
              <p className="font-semibold text-slate-900 dark:text-[#F0F5FF]">
                {ocrData
                  ? `${ocrData.ocrEngine || "Tesseract.js"} (${
                      ocrData.confidenceScore != null
                        ? `${ocrData.confidenceScore.toFixed(0)}% conf`
                        : "Unmeasured / Failed"
                    })`
                  : "Awaiting OCR Run"}
              </p>
              {ocrData?.processingDurationMs && (
                <p className="text-[10px] font-mono text-slate-500 dark:text-[#91A4BE]">
                  Execution: {ocrData.processingDurationMs}ms
                </p>
              )}
            </div>

            {/* Diagnostic 2: Barcode / QR Decoder */}
            <div className="p-3 rounded-xl bg-slate-50 dark:bg-[#0B1423] border border-slate-200 dark:border-[#26364C] space-y-1.5 transition-colors">
              <div className="flex items-center justify-between">
                <span className="text-slate-500 dark:text-[#91A4BE] text-[10px] font-semibold flex items-center gap-1.5">
                  <QrCode className="w-3 h-3 text-teal-500 dark:text-[#23B8C8]" />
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
              <p className="font-semibold text-slate-900 dark:text-[#F0F5FF]">
                {barcodes.length > 0
                  ? `${barcodes.length} QR Code(s) Decoded`
                  : "No 2D Barcodes Present"}
              </p>
              {barcodes[0] && (
                <p className="text-[10px] font-mono text-slate-500 dark:text-[#91A4BE] truncate">
                  Schema: {barcodes[0].schemaType}
                </p>
              )}
            </div>

            {/* Diagnostic 3: ELA Analyzer */}
            <div className="p-3 rounded-xl bg-slate-50 dark:bg-[#0B1423] border border-slate-200 dark:border-[#26364C] space-y-1.5 transition-colors">
              <div className="flex items-center justify-between">
                <span className="text-slate-500 dark:text-[#91A4BE] text-[10px] font-semibold flex items-center gap-1.5">
                  <Activity className="w-3 h-3 text-indigo-500 dark:text-[#B59AFF]" />
                  <span>ERROR LEVEL ANALYSIS (ELA)</span>
                </span>
                <Badge variant={ela ? "cobalt" : "slate"} size="sm">
                  {ela ? "SCREENED" : "NOT_PROFILED"}
                </Badge>
              </div>
              <p className="font-semibold text-slate-900 dark:text-[#F0F5FF]">
                {ela
                  ? `Avg Error: ${ela.averageErrorLevel.toFixed(1)} (Peak ${ela.peakError})`
                  : "Unprofiled"}
              </p>
              <p className="text-[10px] text-amber-700 dark:text-[#E8B45A] flex items-center gap-1">
                <AlertTriangle className="w-3 h-3 shrink-0" />
                <span>Screening heuristic &bull; Not proof of forgery</span>
              </p>
            </div>

            {/* Diagnostic 4: Seal & Signature Detector */}
            <div className="p-3 rounded-xl bg-slate-50 dark:bg-[#0B1423] border border-slate-200 dark:border-[#26364C] space-y-1.5 transition-colors">
              <div className="flex items-center justify-between">
                <span className="text-slate-500 dark:text-[#91A4BE] text-[10px] font-semibold flex items-center gap-1.5">
                  <Fingerprint className="w-3 h-3 text-purple-500 dark:text-[#B59AFF]" />
                  <span>SEAL &amp; SIGNATURE DETECTOR</span>
                </span>
                <Badge variant={visualRegions.length > 0 ? "violet" : "slate"} size="sm">
                  {visualRegions.length > 0 ? "EXPERIMENTAL" : "NOT_DETECTED"}
                </Badge>
              </div>
              <p className="font-semibold text-slate-900 dark:text-[#F0F5FF]">
                {visualRegions.length > 0
                  ? `${visualRegions.length} Candidate Region(s)`
                  : "No Anchors Identified"}
              </p>
              <p className="text-[10px] text-purple-700 dark:text-[#C8B4FF]">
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
              <CardTitle className="text-xs font-sans uppercase tracking-wider flex items-center justify-between w-full">
                <span className="flex items-center gap-2">
                  <QrCode className="w-4 h-4 text-teal-600 dark:text-[#23B8C8]" />
                  <span>QR Cross-Validation Ledger</span>
                </span>
                <span className="text-[10px] font-normal text-slate-500 dark:text-[#91A4BE]">
                  source: ZXing Core Engine
                </span>
              </CardTitle>
            </CardHeader>

            <CardContent className="p-0 overflow-x-auto">
              <table className="w-full text-left text-xs font-sans border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-[#26364C] bg-slate-50/70 dark:bg-[#0B1423] text-slate-500 dark:text-[#91A4BE] text-[10px] uppercase font-semibold">
                    <th className="py-2.5 px-4">Field</th>
                    <th className="py-2.5 px-4">QR Payload Value</th>
                    <th className="py-2.5 px-4">Registered Certificate Value</th>
                    <th className="py-2.5 px-4 text-right">Outcome</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-[#26364C]/70">
                  {barcodes[0].comparisons.map((c, idx) => (
                    <tr
                      key={idx}
                      className="hover:bg-slate-50/80 dark:hover:bg-[#142136] transition-colors"
                    >
                      <td className="py-2.5 px-4 font-semibold text-slate-900 dark:text-[#F0F5FF] uppercase">
                        {c.field}
                      </td>
                      <td className="py-2.5 px-4 font-mono text-slate-600 dark:text-[#A5B5CA]">
                        {c.firstValue}
                      </td>
                      <td className="py-2.5 px-4 font-mono text-slate-600 dark:text-[#A5B5CA]">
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
        <Card variant="subtle" className="p-4 space-y-2 text-xs font-sans">
          <h4 className="font-semibold text-slate-900 dark:text-[#F0F5FF] uppercase tracking-wider text-[11px] border-b border-slate-200 dark:border-[#26364C] pb-2 flex items-center justify-between">
            <span className="flex items-center gap-1.5">
              <FileText className="w-3.5 h-3.5 text-blue-600 dark:text-[#538BFF]" />
              <span>Document Metadata &amp; File Integrity</span>
            </span>
            <span className="text-[10px] text-slate-500 dark:text-[#91A4BE] font-normal">
              EXIF / PDF Header
            </span>
          </h4>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-[11px] text-slate-600 dark:text-[#A5B5CA] pt-1">
            <div>
              <span className="text-slate-400 dark:text-[#91A4BE]">Software: </span>
              <strong className="text-slate-900 dark:text-[#F0F5FF]">
                {metadata.software || "None recorded"}
              </strong>
            </div>
            <div>
              <span className="text-slate-400 dark:text-[#91A4BE]">PDF Producer: </span>
              <strong className="text-slate-900 dark:text-[#F0F5FF]">
                {metadata.producer || "Standard PDF Driver"}
              </strong>
            </div>
            <div>
              <span className="text-slate-400 dark:text-[#91A4BE]">Creation Date: </span>
              <strong className="text-slate-900 dark:text-[#F0F5FF] font-mono">
                {metadata.creationDate || "N/A"}
              </strong>
            </div>
            <div>
              <span className="text-slate-400 dark:text-[#91A4BE]">Modification Date: </span>
              <strong className="text-slate-900 dark:text-[#F0F5FF] font-mono">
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
        <div className="flex items-center justify-between text-xs font-sans">
          <h4 className="font-semibold text-slate-900 dark:text-[#F0F5FF] uppercase tracking-wider flex items-center gap-2">
            <ShieldAlert className="w-4 h-4 text-rose-600 dark:text-[#E87982]" />
            <span>Active Forensic Findings ({findings.length})</span>
          </h4>
          <span className="text-[10px] text-slate-500 dark:text-[#91A4BE] font-semibold uppercase">
            Auditable Regulatory Queue
          </span>
        </div>

        {findings.length === 0 ? (
          <Card
            variant="subtle"
            className="p-8 text-center text-xs font-sans text-slate-500 dark:text-[#A5B5CA] space-y-2 border-dashed"
          >
            <div className="w-12 h-12 rounded-2xl bg-emerald-50 dark:bg-[#36C995]/14 border border-emerald-200 dark:border-[#36C995]/30 text-emerald-600 dark:text-[#36C995] flex items-center justify-center mx-auto text-xl">
              <ShieldCheck className="w-6 h-6" />
            </div>
            <div className="space-y-1">
              <p className="font-semibold text-slate-900 dark:text-[#F0F5FF] text-sm">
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
                    ? "bg-slate-50/70 dark:bg-[#0B1423]/70 border-slate-200 dark:border-[#26364C] opacity-80"
                    : finding.severity === "CRITICAL"
                    ? "bg-rose-50/60 dark:bg-[#1A1320] border-rose-200 dark:border-[#E87982]/35"
                    : "bg-amber-50/60 dark:bg-[#151821] border-amber-200 dark:border-[#E8B45A]/35"
                }`}
              >
                <div className="flex items-start justify-between gap-2.5">
                  <div className="space-y-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-[10px] font-mono font-semibold px-2 py-0.5 rounded bg-white dark:bg-[#142136] border border-slate-200 dark:border-[#26364C] text-blue-700 dark:text-[#8FB4FF]">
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
                    <h5 className="text-xs font-semibold text-slate-900 dark:text-[#F0F5FF]">
                      {finding.description}
                    </h5>
                  </div>
                </div>

                {finding.recommendedAction && (
                  <p className="text-xs text-slate-600 dark:text-[#A5B5CA] font-sans flex items-start gap-1.5 bg-white/70 dark:bg-[#0B1423] p-2.5 rounded-lg border border-slate-200/60 dark:border-[#26364C]">
                    <Scale className="w-3.5 h-3.5 text-slate-500 dark:text-[#91A4BE] shrink-0 mt-0.5" />
                    <span>Statutory Protocol: {finding.recommendedAction}</span>
                  </p>
                )}

                <div className="flex items-center justify-between pt-2 border-t border-slate-200/80 dark:border-[#26364C] text-[11px] font-sans">
                  <span className="text-slate-500 dark:text-[#91A4BE]">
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
