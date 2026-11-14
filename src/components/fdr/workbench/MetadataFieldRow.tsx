"use client";

import React from "react";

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
  source = "Tesseract Neural OCR",
  verificationState,
  mismatchExplanation,
  hasBoundingBox = false,
  isHighlighted = false,
  onJumpToBoundingBox,
  onCorrectField,
}: MetadataFieldRowProps) {
  const isAvailable = extractedValue != null && extractedValue !== "";

  return (
    <div
      className={`p-3.5 rounded-xl border transition-all duration-150 space-y-2 ${
        isHighlighted
          ? "bg-blue-50/50 border-[#3758F9] ring-2 ring-[#3758F9]/20"
          : verificationState === "DATA_MISMATCH"
          ? "bg-rose-50/60 border-rose-200"
          : "bg-white border-[#E5E7EB] hover:border-[#D1D5DB]"
      }`}
    >
      {/* Top Row: Label, Status Badge & Action Controls */}
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <span className="text-[11px] font-mono font-semibold text-[#6B7280] uppercase tracking-wider truncate">
            {label}
          </span>
          {confidence != null && (
            <span
              className={`text-[10px] font-mono font-semibold px-1.5 py-0.2 rounded border ${
                confidence >= 90
                  ? "bg-emerald-50 text-emerald-700 border-emerald-200"
                  : confidence >= 70
                  ? "bg-amber-50 text-amber-700 border-amber-200"
                  : "bg-rose-50 text-rose-700 border-rose-200"
              }`}
              title={`OCR Extraction Confidence: ${confidence.toFixed(1)}%`}
            >
              {confidence.toFixed(0)}% OCR
            </span>
          )}
        </div>

        {/* Verification Status Pill */}
        <div className="flex items-center gap-1.5 shrink-0">
          {verificationState === "BANK_CONFIRMED" && (
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-mono font-bold bg-emerald-50 text-emerald-700 border border-emerald-500/60" title="Authoritative bank channel confirmed (Tier 3)">
              <svg className="w-3 h-3 text-emerald-600" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M5 13l4 4L19 7" />
              </svg>
              <span>BANK CONFIRMED</span>
            </span>
          )}

          {verificationState === "BANK_ENDORSEMENT_REVIEWED" && (
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-mono font-bold bg-sky-50 text-sky-800 border border-sky-300" title="Bank lien endorsement document verified by scrutiny officer (Tier 2)">
              <svg className="w-3 h-3 text-sky-600" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
              </svg>
              <span>BANK ENDORSEMENT REVIEWED</span>
            </span>
          )}

          {verificationState === "MANUAL_LIEN_MARKED" && (
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-mono font-bold bg-amber-50 text-amber-800 border border-amber-300" title="Internal manual lien recorded by authorized officer (Tier 1) — Not bank channel confirmed">
              <svg className="w-3 h-3 text-amber-600" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z" />
              </svg>
              <span>MANUAL LIEN MARKED</span>
            </span>
          )}

          {verificationState === "REGISTRY_VERIFIED" && (
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-mono font-bold bg-indigo-50 text-indigo-700 border border-indigo-200" title="Authoritative institutional regulatory registry verified (AICTE) — Not bank channel confirmed">
              <svg className="w-3 h-3 text-indigo-600" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12l2 2 4-4m5.618-4.016A11.955 11.955 0 0112 2.944a11.955 11.955 0 01-8.618 3.04A12.02 12.02 0 003 9c0 5.591 3.824 10.29 9 11.622 5.176-1.332 9-6.03 9-11.622 0-1.042-.133-2.052-.382-3.016z" />
              </svg>
              <span>REGISTRY VERIFIED</span>
            </span>
          )}

          {verificationState === "DATA_MISMATCH" && (
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-mono font-bold bg-rose-100 text-rose-800 border border-rose-300">
              <svg className="w-3 h-3 text-rose-600" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z" />
              </svg>
              <span>DATA MISMATCH</span>
            </span>
          )}

          {verificationState === "PENDING" && (
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-mono font-medium bg-blue-50 text-[#3758F9] border border-blue-200">
              <span>PENDING REVIEW</span>
            </span>
          )}

          {verificationState === "UNAVAILABLE" && (
            <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-mono text-[#9CA3AF] bg-[#F3F4F6] border border-[#E5E7EB]">
              UNAVAILABLE
            </span>
          )}

          {verificationState === "SANDBOX" && (
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-mono font-bold bg-purple-50 text-purple-700 border border-purple-200" title="Simulated Sandbox Outcome — Not Live Production">
              <span>SANDBOX SIMULATION</span>
            </span>
          )}
        </div>
      </div>

      {/* Value Display Row */}
      <div className="flex items-baseline justify-between gap-3">
        <div className="min-w-0 flex-1">
          {isAvailable ? (
            <div className="font-mono font-bold text-sm text-[#111827] truncate">
              {String(extractedValue)}
            </div>
          ) : (
            <span className="text-xs text-[#9CA3AF] italic font-mono">
              Not extracted from document
            </span>
          )}

          {submittedValue != null && submittedValue !== extractedValue && (
            <div className="text-[11px] font-mono text-[#6B7280] mt-0.5">
              <span>Registered value: </span>
              <strong className="text-[#111827]">{String(submittedValue)}</strong>
            </div>
          )}
        </div>

        {/* Action Controls */}
        <div className="flex items-center gap-1 shrink-0">
          {hasBoundingBox && onJumpToBoundingBox && (
            <button
              type="button"
              onClick={onJumpToBoundingBox}
              className="px-2 py-1 text-[11px] font-mono font-semibold text-[#3758F9] bg-[#EFF4FB] hover:bg-[#DBEAFE] border border-[#DBEAFE] rounded-md transition-colors cursor-pointer flex items-center gap-1"
              title="Locate and highlight bounding box on document scan"
            >
              <svg className="w-3 h-3" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" />
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M2.458 12C3.732 7.943 7.523 5 12 5c4.478 0 8.268 2.943 9.542 7-1.274 4.057-5.064 7-9.542 7-4.477 0-8.268-2.943-9.542-7z" />
              </svg>
              <span>Canvas</span>
            </button>
          )}

          {onCorrectField && (
            <button
              type="button"
              onClick={onCorrectField}
              className="px-2 py-1 text-[11px] font-mono font-semibold text-[#6B7280] hover:text-[#111827] bg-[#F9FAFB] hover:bg-[#F3F4F6] border border-[#E5E7EB] rounded-md transition-colors cursor-pointer"
              title="Record manual field correction with audit justification"
            >
              Correct ✎
            </button>
          )}
        </div>
      </div>

      {/* Mismatch Conflict Detail Container */}
      {verificationState === "DATA_MISMATCH" && mismatchExplanation && (
        <div className="p-2.5 rounded-lg bg-rose-100/70 border border-rose-300 text-xs font-mono text-rose-900 space-y-1">
          <div className="flex items-center gap-1.5 font-bold text-[11px] text-rose-800">
            <svg className="w-3.5 h-3.5 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z" />
            </svg>
            <span>Conflicting Field Records Detected</span>
          </div>
          <p className="text-[11px] leading-relaxed">{mismatchExplanation}</p>
        </div>
      )}

      {/* Footer Provenance Info */}
      <div className="flex items-center justify-between text-[10px] font-mono text-[#9CA3AF] pt-1 border-t border-[#F3F4F6]">
        <span>Source: {source}</span>
        {isAvailable && <span className="text-[#059669]">Extraction Active</span>}
      </div>
    </div>
  );
}
