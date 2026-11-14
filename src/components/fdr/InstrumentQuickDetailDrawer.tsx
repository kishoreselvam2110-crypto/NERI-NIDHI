"use client";

import React, { useEffect } from "react";
import type { FdrInstrumentDto } from "@/lib/fdr/types";
import { StatusBadge } from "@/components/ui/StatusBadge";

interface InstrumentQuickDetailDrawerProps {
  instrument: FdrInstrumentDto | null;
  isOpen: boolean;
  onClose: () => void;
  onOpenWorkbench: (fdrId: string) => void;
  onOpenLifecycle: (fdrId: string) => void;
  onConfirmLien?: (instrument: FdrInstrumentDto) => void;
  onOpenRenewalModal?: (instrument: FdrInstrumentDto) => void;
}

export function InstrumentQuickDetailDrawer({
  instrument,
  isOpen,
  onClose,
  onOpenWorkbench,
  onOpenLifecycle,
  onConfirmLien,
  onOpenRenewalModal,
}: InstrumentQuickDetailDrawerProps) {
  // Listen for Escape key
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && isOpen) {
        onClose();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen || !instrument) return null;

  const formatCurrency = (val: number) => {
    return new Intl.NumberFormat("en-IN", {
      style: "currency",
      currency: "INR",
      maximumFractionDigits: 0,
    }).format(val);
  };

  const formatDate = (isoString: string) => {
    return new Date(isoString).toLocaleDateString("en-IN", {
      day: "2-digit",
      month: "short",
      year: "numeric",
    });
  };

  const isExpired = instrument.daysToMaturity <= 0;
  const isCritical = instrument.daysToMaturity > 0 && instrument.daysToMaturity <= 30;
  const isWarning = instrument.daysToMaturity > 30 && instrument.daysToMaturity <= 60;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`Instrument Quick Detail: ${instrument.fdrNumber}`}
      className="fixed inset-0 z-50 overflow-hidden select-none"
    >
      {/* Backdrop */}
      <div
        className="absolute inset-0 bg-black/40 backdrop-blur-xs transition-opacity animate-in fade-in duration-200"
        onClick={onClose}
      />

      <div className="fixed inset-y-0 right-0 max-w-full flex pl-10 pointer-events-none">
        <div className="w-screen max-w-md pointer-events-auto bg-white dark:bg-[#0B0F19] border-l border-[#E5E7EB] dark:border-slate-800 shadow-2xl flex flex-col animate-in slide-in-from-right duration-200">
          {/* Header */}
          <div className="p-5 border-b border-[#E5E7EB] dark:border-slate-800 flex items-start justify-between bg-[#F8FAFC] dark:bg-slate-900">
            <div>
              <div className="flex items-center gap-2">
                <span className="font-mono font-black text-base text-[#111827] dark:text-white">
                  {instrument.fdrNumber}
                </span>
                <StatusBadge status={instrument.verificationState} size="sm" />
              </div>
              <p className="text-xs text-[#6B7280] dark:text-slate-400 mt-1 font-medium truncate max-w-[280px]">
                {instrument.institutionName}
              </p>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close drawer"
              className="text-[#6B7280] dark:text-slate-400 hover:text-[#111827] dark:hover:text-white text-xl leading-none p-1.5 rounded-lg hover:bg-[#E5E7EB] dark:hover:bg-slate-800 transition-colors cursor-pointer"
            >
              ×
            </button>
          </div>

          {/* Drawer Body */}
          <div className="p-5 overflow-y-auto space-y-4 flex-1 text-xs">
            {/* Financial Telemetry Card */}
            <div className="p-4 rounded-xl bg-[#F8FAFC] dark:bg-slate-900 border border-[#E5E7EB] dark:border-slate-800 space-y-3 shadow-xs">
              <span className="text-[10px] font-mono font-bold text-[#6B7280] dark:text-slate-400 uppercase tracking-wider block">
                Pledged Principal &amp; Yield
              </span>
              <div className="flex items-baseline justify-between">
                <span className="text-2xl font-black font-mono tabular-nums text-[#3758F9] dark:text-blue-400">
                  {formatCurrency(instrument.amount)}
                </span>
                <span className="text-xs font-mono font-bold text-emerald-700 dark:text-emerald-400">
                  @{instrument.interestRate}% p.a.
                </span>
              </div>
              <div className="grid grid-cols-2 gap-2 pt-2 border-t border-[#E5E7EB] dark:border-slate-800 text-[11px] font-mono">
                <div>
                  <span className="text-[#6B7280] dark:text-slate-400 block text-[10px] font-bold">ESTABLISHED DATE</span>
                  <span className="font-semibold text-[#111827] dark:text-white">
                    {formatDate(instrument.issueDate)}
                  </span>
                </div>
                <div>
                  <span className="text-[#6B7280] dark:text-slate-400 block text-[10px] font-bold">MANDATED MATURITY</span>
                  <span className="font-semibold text-[#111827] dark:text-white">
                    {formatDate(instrument.maturityDate)}
                  </span>
                </div>
              </div>
            </div>

            {/* Issuing Bank & Joint Custody */}
            <div className="space-y-2">
              <span className="text-[10px] font-mono font-bold text-[#6B7280] dark:text-slate-400 uppercase tracking-wider block">
                Issuing Bank &amp; Joint Custody
              </span>
              <div className="p-3.5 rounded-xl bg-[#F8FAFC] dark:bg-slate-900 border border-[#E5E7EB] dark:border-slate-800 space-y-2 font-mono shadow-xs">
                <div className="flex items-start justify-between">
                  <div>
                    <p className="font-bold text-[#111827] dark:text-white text-xs font-sans">
                      {instrument.bankName}
                    </p>
                    <p className="text-[11px] text-[#6B7280] dark:text-slate-400">
                      IFSC: {instrument.ifscCode} • {instrument.branchName}
                    </p>
                  </div>
                  <span
                    className={`text-[10px] font-mono font-bold px-2 py-0.5 rounded-full ${
                      instrument.isLienMarked
                        ? "bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-400 border border-emerald-200 dark:border-emerald-800"
                        : "bg-amber-50 dark:bg-amber-950/60 text-amber-700 dark:text-amber-400 border border-amber-200 dark:border-amber-800"
                    }`}
                  >
                    {instrument.isLienMarked ? "Lien Marked ✓" : "Lien Pending ✗"}
                  </span>
                </div>
                <p className="text-[11px] text-[#374151] dark:text-slate-300">
                  <strong>Joint Holder:</strong> {instrument.jointHolderName || "Member Secretary, AICTE"}
                </p>

                {!instrument.isLienMarked && onConfirmLien && (
                  <button
                    type="button"
                    onClick={() => onConfirmLien(instrument)}
                    className="w-full mt-1 px-3 py-1.5 rounded-lg bg-emerald-50 dark:bg-emerald-950/60 hover:bg-emerald-100 dark:hover:bg-emerald-900/60 border border-emerald-300 dark:border-emerald-700 text-emerald-800 dark:text-emerald-300 font-bold text-xs transition-colors flex items-center justify-center gap-1.5 cursor-pointer shadow-xs"
                  >
                    <span>✓ Mark Bank Lien Confirmed</span>
                  </button>
                )}
              </div>
            </div>

            {/* Maturity Horizon Status */}
            <div className="space-y-2">
              <span className="text-[10px] font-mono font-bold text-[#6B7280] dark:text-slate-400 uppercase tracking-wider block">
                Maturity Horizon &amp; Renewal Status
              </span>
              <div
                className={`p-3.5 rounded-xl border font-mono shadow-xs ${
                  isExpired
                    ? "bg-rose-50/70 dark:bg-rose-950/40 border-rose-200 dark:border-rose-900/60 text-rose-900 dark:text-rose-200"
                    : isCritical
                    ? "bg-amber-50/70 dark:bg-amber-950/40 border-amber-200 dark:border-amber-900/60 text-amber-900 dark:text-amber-200"
                    : isWarning
                    ? "bg-yellow-50/70 dark:bg-yellow-950/40 border-yellow-200 dark:border-yellow-900/60 text-yellow-900 dark:text-yellow-200"
                    : "bg-[#F8FAFC] dark:bg-slate-900 border-[#E5E7EB] dark:border-slate-800 text-[#374151] dark:text-slate-200"
                }`}
              >
                <div className="flex items-center justify-between">
                  <span className="font-bold text-xs">
                    {isExpired
                      ? `Matured ${Math.abs(instrument.daysToMaturity)} days ago`
                      : `${instrument.daysToMaturity} days remaining`}
                  </span>
                  <span className="text-[10px] uppercase font-bold text-[#6B7280] dark:text-slate-400">
                    Tenure: {instrument.tenureMonths} Mo
                  </span>
                </div>
                <p className="text-[11px] text-[#4B5563] dark:text-slate-400 mt-1 font-sans">
                  {isExpired
                    ? "Statutory tenure has lapsed. Mandatory extension petition or replacement instrument required."
                    : isCritical
                    ? "Approaching 30-day statutory expiry window. Prioritize renewal verification."
                    : "Within approved operational validity."}
                </p>

                {(isExpired || isCritical) &&
                  instrument.renewalState !== "RENEWAL_REQUESTED" &&
                  onOpenRenewalModal && (
                    <button
                      type="button"
                      onClick={() => onOpenRenewalModal(instrument)}
                      className="w-full mt-2 px-3 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-600 text-white font-bold text-xs transition-colors flex items-center justify-center gap-1.5 cursor-pointer shadow-xs"
                    >
                      <span>↻ Petition FDR Extension</span>
                    </button>
                  )}
              </div>
            </div>

            {/* Statutory Safeguard Notice */}
            <div className="p-3 rounded-xl border border-blue-200 dark:border-blue-800 bg-blue-50/60 dark:bg-blue-950/40 text-[11px] font-mono text-blue-900 dark:text-blue-200 space-y-1">
              <p>
                <strong>Statutory Safeguard:</strong> This instrument remains preserved in the immutable audit ledger. Historical replacements are linked via non-overwriting node relationships.
              </p>
            </div>
          </div>

          {/* Footer Actions */}
          <div className="p-4 border-t border-[#E5E7EB] dark:border-slate-800 bg-[#F8FAFC] dark:bg-slate-900 flex flex-col gap-2 font-mono">
            <button
              type="button"
              onClick={() => {
                onClose();
                onOpenWorkbench(instrument.id);
              }}
              className="w-full py-2 px-3 rounded-lg bg-[#3758F9] hover:bg-[#2B44C9] text-white font-bold text-xs transition-colors flex items-center justify-center gap-1.5 cursor-pointer shadow-xs"
            >
              <span>🔬 Open in Forensic Workbench</span>
            </button>
            <button
              type="button"
              onClick={() => {
                onClose();
                onOpenLifecycle(instrument.id);
              }}
              className="w-full py-2 px-3 rounded-lg bg-white dark:bg-slate-800 hover:bg-[#F3F4F6] dark:hover:bg-slate-700 border border-[#E5E7EB] dark:border-slate-700 text-[#111827] dark:text-white font-bold text-xs transition-colors flex items-center justify-center gap-1.5 cursor-pointer shadow-xs"
            >
              <span>📊 View Lifecycle Node Graph &amp; Timeline</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
