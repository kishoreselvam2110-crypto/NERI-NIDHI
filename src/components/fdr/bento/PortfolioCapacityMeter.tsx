import React from "react";

export interface PortfolioCapacityMeterProps {
  totalCapitalFormatted: string;
  totalInstruments: number;
  lienRate: number; // 0 to 100 percentage
  verifiedCount: number;
  pendingCount: number;
  flaggedCount: number;
  onNavigateTab: (tab: string) => void;
}

export function PortfolioCapacityMeter({
  totalCapitalFormatted,
  totalInstruments,
  lienRate,
  verifiedCount,
  pendingCount,
  flaggedCount,
  onNavigateTab,
}: PortfolioCapacityMeterProps) {
  const verifiedPct = Math.min(100, Math.round(lienRate));
  const pendingPct = totalInstruments > 0 ? Math.min(100, Math.round((pendingCount / totalInstruments) * 100)) : 0;
  const flaggedPct = totalInstruments > 0 ? Math.min(100, Math.round((flaggedCount / totalInstruments) * 100)) : 0;

  return (
    <div className="p-6 rounded-2xl border border-[#E5E7EB] bg-white shadow-xs space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-[#F3F4F6] pb-4">
        <div>
          <div className="flex items-center gap-2">
            <span className="w-2.5 h-2.5 rounded-full bg-[#3758F9]" />
            <h3 className="text-base font-bold text-[#111827] tracking-tight">
              Institutional Pledged Capital Vault
            </h3>
          </div>
          <p className="text-xs text-[#6B7280] mt-0.5">
            Total statutory deposit security holdings &amp; bank-lien verification coverage
          </p>
        </div>

        <div className="text-left sm:text-right">
          <span className="text-2xl font-black font-mono text-[#111827] tabular-nums block">
            {totalCapitalFormatted}
          </span>
          <span className="text-[11px] font-mono text-[#3758F9] font-semibold">
            {totalInstruments} Instruments Registered
          </span>
        </div>
      </div>

      {/* Segmented Capacity Progress Bar */}
      <div className="space-y-2">
        <div className="flex items-center justify-between text-xs font-mono">
          <span className="text-[#6B7280]">Lien Verification Coverage</span>
          <span className="text-[#059669] font-bold">{verifiedPct}% Endorsed</span>
        </div>
        <div className="w-full h-3.5 bg-[#F3F4F6] rounded-full overflow-hidden flex p-0.5 gap-0.5 border border-[#E5E7EB]">
          <div
            style={{ width: `${verifiedPct}%` }}
            className="bg-[#10B981] h-full rounded-full transition-all duration-500"
            title={`Bank Lien Verified: ${verifiedPct}%`}
          />
          <div
            style={{ width: `${pendingPct}%` }}
            className="bg-[#F59E0B] h-full rounded-full transition-all duration-500"
            title={`Pending Verification: ${pendingPct}%`}
          />
          <div
            style={{ width: `${flaggedPct}%` }}
            className="bg-[#EF4444] h-full rounded-full transition-all duration-500"
            title={`Flagged Discrepancies: ${flaggedPct}%`}
          />
        </div>
      </div>

      {/* Breakdown Legend Pill Rows */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-1 font-mono text-xs">
        <button
          type="button"
          onClick={() => onNavigateTab("register")}
          className="p-3 rounded-xl bg-[#F9FAFB] border border-[#E5E7EB] hover:border-[#10B981]/50 hover:bg-emerald-50/30 flex items-center justify-between text-left transition-colors cursor-pointer"
        >
          <div className="flex items-center gap-2.5">
            <span className="w-2.5 h-2.5 rounded-full bg-[#10B981] shrink-0" />
            <span className="text-[#6B7280] text-xs font-medium">Bank Verified</span>
          </div>
          <span className="font-bold text-[#111827]">{verifiedCount}</span>
        </button>

        <button
          type="button"
          onClick={() => onNavigateTab("workbench")}
          className="p-3 rounded-xl bg-[#F9FAFB] border border-[#E5E7EB] hover:border-[#F59E0B]/50 hover:bg-amber-50/30 flex items-center justify-between text-left transition-colors cursor-pointer"
        >
          <div className="flex items-center gap-2.5">
            <span className="w-2.5 h-2.5 rounded-full bg-[#F59E0B] shrink-0" />
            <span className="text-[#6B7280] text-xs font-medium">In Scrutiny</span>
          </div>
          <span className="font-bold text-[#111827]">{pendingCount}</span>
        </button>

        <button
          type="button"
          onClick={() => onNavigateTab("alerts")}
          className="p-3 rounded-xl bg-[#F9FAFB] border border-[#E5E7EB] hover:border-[#EF4444]/50 hover:bg-rose-50/30 flex items-center justify-between text-left transition-colors cursor-pointer"
        >
          <div className="flex items-center gap-2.5">
            <span className="w-2.5 h-2.5 rounded-full bg-[#EF4444] shrink-0" />
            <span className="text-[#6B7280] text-xs font-medium">Flagged Gaps</span>
          </div>
          <span className="font-bold text-[#111827]">{flaggedCount}</span>
        </button>
      </div>
    </div>
  );
}
