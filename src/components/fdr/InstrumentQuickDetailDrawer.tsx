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
        className="absolute inset-0 bg-black/50 backdrop-blur-xs transition-opacity animate-in fade-in duration-200"
        onClick={onClose}
      />

      <div className="fixed inset-y-0 right-0 max-w-full flex pl-10 pointer-events-none">
        <div className="w-screen max-w-md pointer-events-auto bg-white dark:bg-[#101A2B] border-l border-[#E5E7EB] dark:border-[#26364C] shadow-2xl flex flex-col animate-in slide-in-from-right duration-200">
          {/* Header */}
          <div className="p-5 border-b border-[#E5E7EB] dark:border-[#26364C] flex items-start justify-between bg-[#F8FAFC] dark:bg-[#0D1728]">
            <div>
              <div className="flex items-center gap-2">
                <span className="font-mono font-semibold text-base text-[#111827] dark:text-[#F0F5FF]">
                  {instrument.fdrNumber}
                </span>
                <StatusBadge status={instrument.verificationState} size="sm" />
              </div>
              <p className="text-xs text-[#6B7280] dark:text-[#A5B5CA] mt-1 font-medium truncate max-w-[280px]">
                {instrument.institutionName}
              </p>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close drawer"
              className="text-[#6B7280] dark:text-[#91A4BE] hover:text-[#111827] dark:hover:text-[#F0F5FF] text-xl leading-none p-1.5 rounded-lg hover:bg-[#E5E7EB] dark:hover:bg-[#142136] transition-colors cursor-pointer"
            >
              ×
            </button>
          </div>

          {/* Drawer Body */}
          <div className="p-5 overflow-y-auto space-y-4 flex-1 text-xs">
            {/* Financial Telemetry Card */}
            <div className="p-4 rounded-xl bg-[#F8FAFC] dark:bg-[#0B1423] border border-[#E5E7EB] dark:border-[#26364C] space-y-3 shadow-xs">
              <span className="text-[11px] font-semibold text-[#6B7280] dark:text-[#91A4BE] uppercase tracking-wider block">
                Pledged Principal &amp; Yield
              </span>
              <div className="flex items-baseline justify-between">
                <span className="text-2xl font-semibold tabular-nums text-[#3758F9] dark:text-[#F0F5FF] tracking-tight">
                  {formatCurrency(instrument.amount)}
                </span>
                <span className="text-xs font-semibold tabular-nums text-emerald-700 dark:text-[#36C995]">
                  @{instrument.interestRate}% p.a.
                </span>
              </div>
              <div className="grid grid-cols-2 gap-2 pt-2 border-t border-[#E5E7EB] dark:border-[#26364C] text-[11px]">
                <div>
                  <span className="text-[#6B7280] dark:text-[#91A4BE] block text-[10px] font-semibold tracking-wider uppercase">ESTABLISHED DATE</span>
                  <span className="font-semibold tabular-nums text-[#111827] dark:text-[#F0F5FF]">
                    {formatDate(instrument.issueDate)}
                  </span>
                </div>
                <div>
                  <span className="text-[#6B7280] dark:text-[#91A4BE] block text-[10px] font-semibold tracking-wider uppercase">MANDATED MATURITY</span>
                  <span className="font-semibold tabular-nums text-[#111827] dark:text-[#F0F5FF]">
                    {formatDate(instrument.maturityDate)}
                  </span>
                </div>
              </div>
            </div>

            {/* Issuing Bank & Joint Custody */}
            <div className="space-y-2">
              <span className="text-[11px] font-semibold text-[#6B7280] dark:text-[#91A4BE] uppercase tracking-wider block">
                Issuing Bank &amp; Joint Custody
              </span>
              <div className="p-3.5 rounded-xl bg-[#F8FAFC] dark:bg-[#0B1423] border border-[#E5E7EB] dark:border-[#26364C] space-y-2 shadow-xs">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <p className="font-semibold text-[#111827] dark:text-[#F0F5FF] text-xs">
                      {instrument.bankName}
                    </p>
                    <p className="text-[11px] text-[#6B7280] dark:text-[#A5B5CA] mt-0.5">
                      IFSC: <span className="font-mono dark:text-[#23B8C8]">{instrument.ifscCode}</span> • {instrument.branchName}
                    </p>
                  </div>
                  <span
                    className={`text-[10px] font-semibold px-2 py-0.5 rounded-md shrink-0 ${
                      instrument.isLienMarked
                        ? "bg-emerald-50 dark:bg-[#0F2421] text-emerald-700 dark:text-[#36C995] border border-emerald-200 dark:border-[#36C995]/30"
                        : "bg-amber-50 dark:bg-[#151821] text-amber-700 dark:text-[#E8B45A] border border-amber-200 dark:border-[#E8B45A]/30"
                    }`}
                  >
                    {instrument.isLienMarked ? "Lien Marked ✓" : "Lien Pending ✗"}
                  </span>
                </div>
                <p className="text-[11px] text-[#374151] dark:text-[#A5B5CA]">
                  <strong className="dark:text-[#F0F5FF]">Joint Holder:</strong> {instrument.jointHolderName || "Member Secretary, AICTE"}
                </p>

                {!instrument.isLienMarked && onConfirmLien && (
                  <button
                    type="button"
                    onClick={() => onConfirmLien(instrument)}
                    className="w-full mt-1 px-3 py-1.5 rounded-lg bg-emerald-50 dark:bg-[#0F2421] hover:bg-emerald-100 dark:hover:bg-[#13302B] border border-emerald-300 dark:border-[#36C995]/40 text-emerald-800 dark:text-[#36C995] font-semibold text-xs transition-colors flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <span>✓ Mark Bank Lien Confirmed</span>
                  </button>
                )}
              </div>
            </div>

            {/* Maturity Horizon Status */}
            <div className="space-y-2">
              <span className="text-[11px] font-semibold text-[#6B7280] dark:text-[#91A4BE] uppercase tracking-wider block">
                Maturity Horizon &amp; Renewal Status
              </span>
              <div
                className={`p-3.5 rounded-xl border shadow-xs ${
                  isExpired
                    ? "bg-rose-50/70 dark:bg-[#1E1418] border-rose-200 dark:border-[#E87982]/30 text-rose-900 dark:text-[#E87982]"
                    : isCritical
                    ? "bg-amber-50/70 dark:bg-[#151821] border-amber-200 dark:border-[#E8B45A]/30 text-amber-900 dark:text-[#E8B45A]"
                    : isWarning
                    ? "bg-yellow-50/70 dark:bg-[#151821] border-yellow-200 dark:border-[#E8B45A]/30 text-yellow-900 dark:text-[#E8B45A]"
                    : "bg-[#F8FAFC] dark:bg-[#0B1423] border-[#E5E7EB] dark:border-[#26364C] text-[#374151] dark:text-[#F0F5FF]"
                }`}
              >
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-xs tabular-nums">
                    {isExpired
                      ? `Matured ${Math.abs(instrument.daysToMaturity)} days ago`
                      : `${instrument.daysToMaturity} days remaining`}
                  </span>
                  <span className="text-[10px] uppercase font-semibold text-[#6B7280] dark:text-[#91A4BE]">
                    Tenure: {instrument.tenureMonths} Mo
                  </span>
                </div>
                <p className="text-[11px] text-[#4B5563] dark:text-[#A5B5CA] mt-1 leading-relaxed">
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
                      className="w-full mt-2 px-3 py-1.5 rounded-lg bg-amber-500 dark:bg-[#E8B45A] hover:bg-amber-600 dark:hover:bg-[#f0c473] text-white dark:text-[#080E1B] font-semibold text-xs transition-colors flex items-center justify-center gap-1.5 cursor-pointer"
                    >
                      <span>↻ Petition FDR Extension</span>
                    </button>
                  )}
              </div>
            </div>

            {/* Statutory Safeguard Notice */}
            <div className="p-3 rounded-xl border border-blue-200 dark:border-[#538BFF]/30 bg-blue-50/60 dark:bg-[#142136] text-[11px] text-blue-900 dark:text-[#A5B5CA] space-y-1 leading-relaxed">
              <p>
                <strong className="dark:text-[#F0F5FF]">Statutory Safeguard:</strong> This instrument remains preserved in the immutable audit ledger. Historical replacements are linked via non-overwriting node relationships.
              </p>
            </div>
          </div>

          {/* Footer Actions */}
          <div className="p-4 border-t border-[#E5E7EB] dark:border-[#26364C] bg-[#F8FAFC] dark:bg-[#0D1728] flex flex-col gap-2">
            <button
              type="button"
              onClick={() => {
                onClose();
                onOpenWorkbench(instrument.id);
              }}
              className="w-full py-2 px-3 rounded-lg bg-[#2F68E8] hover:bg-[#4178F6] text-white font-semibold text-xs transition-colors flex items-center justify-center gap-1.5 cursor-pointer shadow-xs"
            >
              <span>Open in Forensic Workbench</span>
            </button>
            <button
              type="button"
              onClick={() => {
                onClose();
                onOpenLifecycle(instrument.id);
              }}
              className="w-full py-2 px-3 rounded-lg bg-white dark:bg-[#142136] hover:bg-[#F3F4F6] dark:hover:bg-[#192842] border border-[#E5E7EB] dark:border-[#26364C] text-[#111827] dark:text-[#F0F5FF] font-semibold text-xs transition-colors flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <span>View Lifecycle Node Graph &amp; Timeline</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
