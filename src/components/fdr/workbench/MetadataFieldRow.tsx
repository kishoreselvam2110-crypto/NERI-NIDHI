"use client";

import React from "react";
import { Badge, type BadgeVariant, Button } from "@/components/ui";
import {
  CheckCircle2,
  AlertTriangle,
  AlertCircle,
  Clock,
  Crosshair,
  Edit3,
  ShieldCheck,
  Building2,
  FileText,
  HelpCircle,
} from "lucide-react";

export type FieldVerificationState =
  | "BANK_CONFIRMED"
  | "BANK_ENDORSEMENT_REVIEWED"
  | "MANUAL_LIEN_MARKED"
  | "REGISTRY_VERIFIED"
  | "DATA_MISMATCH"
  | "PENDING"
  | "UNAVAILABLE"
  | "SANDBOX";

export interface MetadataFieldRowProps {
  label: string;
  extractedValue?: string | number | null;
  submittedValue?: string | number | null;
  confidence?: number | null;
  confidenceStatus?: string | null;
  source?: string;
  verificationState: FieldVerificationState;
  mismatchExplanation?: string;
  hasBoundingBox?: boolean;
  isHighlighted?: boolean;
  onJumpToBoundingBox?: () => void;
  onCorrectField?: () => void;
}

export function MetadataFieldRow({
  label,
  extractedValue,
  submittedValue,
  confidence,
  confidenceStatus,
  source = "Tesseract Neural OCR",
  verificationState,
  mismatchExplanation,
  hasBoundingBox = false,
  isHighlighted = false,
  onJumpToBoundingBox,
  onCorrectField,
}: MetadataFieldRowProps) {
  const isAvailable = extractedValue != null && extractedValue !== "";

  // Map semantic confidence status
  let confStatusVariant: BadgeVariant = "slate";
  let confStatusLabel = "";
  if (confidenceStatus) {
    if (confidenceStatus === "HIGH_CONFIDENCE" || confidenceStatus === "HIGH") {
      confStatusVariant = "emerald";
      confStatusLabel = "High Confidence";
    } else if (confidenceStatus === "MEDIUM_CONFIDENCE" || confidenceStatus === "MEDIUM") {
      confStatusVariant = "amber";
      confStatusLabel = "Medium Confidence";
    } else if (confidenceStatus === "LOW_CONFIDENCE" || confidenceStatus === "LOW") {
      confStatusVariant = "rose";
      confStatusLabel = "Low Confidence";
    } else if (confidenceStatus === "NEEDS_REVIEW") {
      confStatusVariant = "amber";
      confStatusLabel = "Needs Review";
    }
  }

  return (
    <div
      className={`p-3.5 rounded-xl border transition-all duration-150 space-y-2.5 ${
        isHighlighted
          ? "bg-blue-50/60 dark:bg-blue-950/40 border-blue-500 dark:border-blue-400 ring-2 ring-blue-500/20"
          : verificationState === "DATA_MISMATCH"
          ? "bg-rose-50/70 dark:bg-rose-950/40 border-rose-300 dark:border-rose-800"
          : "bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700 shadow-2xs"
      }`}
    >
      {/* Top Row: Label, Status Badge & Action Controls */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0 flex-wrap">
          <span className="text-[11px] font-mono font-bold text-slate-600 dark:text-slate-400 uppercase tracking-wider truncate">
            {label}
          </span>

          {confidence != null && (
            <Badge
              variant={
                confidence >= 90
                  ? "emerald"
                  : confidence >= 70
                  ? "amber"
                  : "rose"
              }
              size="sm"
              title={`OCR Extraction Confidence: ${confidence.toFixed(1)}%`}
            >
              {confidence.toFixed(0)}% OCR
            </Badge>
          )}

          {confStatusLabel && (
            <Badge variant={confStatusVariant} size="sm">
              {confStatusLabel}
            </Badge>
          )}
        </div>

        {/* Verification Status Pill */}
        <div className="flex items-center gap-1.5 shrink-0">
          {verificationState === "BANK_CONFIRMED" && (
            <Badge variant="emerald" size="sm" title="Authoritative bank channel confirmed (Tier 3)">
              <CheckCircle2 className="w-3 h-3 text-emerald-600 dark:text-emerald-400" />
              <span>BANK CONFIRMED</span>
            </Badge>
          )}

          {verificationState === "BANK_ENDORSEMENT_REVIEWED" && (
            <Badge variant="teal" size="sm" title="Bank lien endorsement document verified by scrutiny officer (Tier 2)">
              <ShieldCheck className="w-3 h-3 text-teal-600 dark:text-teal-400" />
              <span>ENDORSEMENT REVIEWED</span>
            </Badge>
          )}

          {verificationState === "MANUAL_LIEN_MARKED" && (
            <Badge variant="amber" size="sm" title="Internal manual lien recorded by authorized officer (Tier 1) — Not bank channel confirmed">
              <AlertTriangle className="w-3 h-3 text-amber-600 dark:text-amber-400" />
              <span>MANUAL LIEN</span>
            </Badge>
          )}

          {verificationState === "REGISTRY_VERIFIED" && (
            <Badge variant="indigo" size="sm" title="Authoritative institutional regulatory registry verified (AICTE) — Not bank channel confirmed">
              <Building2 className="w-3 h-3 text-indigo-600 dark:text-indigo-400" />
              <span>REGISTRY VERIFIED</span>
            </Badge>
          )}

          {verificationState === "DATA_MISMATCH" && (
            <Badge variant="rose" size="sm">
              <AlertCircle className="w-3 h-3 text-rose-600 dark:text-rose-400" />
              <span>DATA MISMATCH</span>
            </Badge>
          )}

          {verificationState === "PENDING" && (
            <Badge variant="cobalt" size="sm">
              <Clock className="w-3 h-3 text-blue-600 dark:text-blue-400" />
              <span>PENDING REVIEW</span>
            </Badge>
          )}

          {verificationState === "UNAVAILABLE" && (
            <Badge variant="slate" size="sm">
              UNAVAILABLE
            </Badge>
          )}

          {verificationState === "SANDBOX" && (
            <Badge variant="violet" size="sm" title="Simulated Sandbox Outcome — Not Live Production">
              SANDBOX SIMULATION
            </Badge>
          )}
        </div>
      </div>

      {/* Value Display Row: Extracted vs Registered */}
      <div className="flex flex-col sm:flex-row sm:items-baseline justify-between gap-3">
        <div className="min-w-0 flex-1 space-y-1">
          <div className="flex items-baseline gap-2">
            <span className="text-[10px] font-mono text-slate-400 dark:text-slate-500 uppercase tracking-wider">
              Scan Extracted:
            </span>
            {isAvailable ? (
              <span className="font-mono font-bold text-sm text-slate-900 dark:text-white truncate">
                {String(extractedValue)}
              </span>
            ) : (
              <span className="text-xs text-slate-400 dark:text-slate-500 italic font-mono">
                Not extracted from document
              </span>
            )}
          </div>

          {submittedValue != null && (
            <div className="flex items-baseline gap-2 text-[11px] font-mono text-slate-500 dark:text-slate-400">
              <span className="text-[10px] uppercase tracking-wider text-slate-400 dark:text-slate-500">
                Registered Principal:
              </span>
              <strong className="text-slate-900 dark:text-slate-100 font-bold">
                {String(submittedValue)}
              </strong>
            </div>
          )}
        </div>

        {/* Action Controls */}
        <div className="flex items-center gap-1.5 shrink-0 self-start sm:self-auto">
          {hasBoundingBox && onJumpToBoundingBox && (
            <Button
              variant="outline"
              size="xs"
              leftIcon={<Crosshair className="w-3 h-3 text-blue-600 dark:text-blue-400" />}
              onClick={onJumpToBoundingBox}
              title="Locate and highlight bounding box on document scan"
            >
              Canvas
            </Button>
          )}

          {onCorrectField && (
            <Button
              variant="secondary"
              size="xs"
              leftIcon={<Edit3 className="w-3 h-3 text-slate-600 dark:text-slate-300" />}
              onClick={onCorrectField}
              title="Record manual field correction with audit justification"
            >
              Correct
            </Button>
          )}
        </div>
      </div>

      {/* Mismatch Conflict Detail Container */}
      {verificationState === "DATA_MISMATCH" && mismatchExplanation && (
        <div className="p-3 rounded-lg bg-rose-100/90 dark:bg-rose-950/60 border border-rose-300 dark:border-rose-800 text-xs font-mono text-rose-950 dark:text-rose-200 space-y-1">
          <div className="flex items-center gap-1.5 font-bold text-[11px] text-rose-800 dark:text-rose-300">
            <AlertTriangle className="w-3.5 h-3.5 shrink-0 text-rose-600 dark:text-rose-400" />
            <span>Conflicting Field Records Detected</span>
          </div>
          <p className="text-[11px] leading-relaxed text-rose-900 dark:text-rose-200">
            {mismatchExplanation}
          </p>
        </div>
      )}

      {/* Footer Provenance Info */}
      <div className="flex items-center justify-between text-[10px] font-mono text-slate-400 dark:text-slate-500 pt-1 border-t border-slate-100 dark:border-slate-800">
        <span>Source: {source}</span>
        {isAvailable && (
          <span className="text-emerald-600 dark:text-emerald-400 font-semibold">
            Extraction Active
          </span>
        )}
      </div>
    </div>
  );
}
