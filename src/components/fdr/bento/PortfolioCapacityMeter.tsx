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
    <div className="p-6 rounded-xl border border-[#E5E7EB] dark:border-[#26364C] bg-white dark:bg-[#101A2B] shadow-xs space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-[#F3F4F6] dark:border-[#26364C] pb-4">
        <div>
          <div className="flex items-center gap-2">
            <span className="w-2 h-2 rounded-full bg-[#3758F9] dark:bg-[#538BFF]" />
            <h3 className="text-base font-semibold text-[#111827] dark:text-[#F0F5FF] tracking-tight">
              Institutional Pledged Capital Vault
            </h3>
          </div>
          <p className="text-xs text-[#6B7280] dark:text-[#A5B5CA] mt-0.5">
            Total statutory deposit security holdings &amp; bank-lien verification coverage
          </p>
        </div>

        <div className="text-left sm:text-right">
          <span className="text-2xl font-semibold text-[#111827] dark:text-[#F0F5FF] tabular-nums tracking-tight block">
            {totalCapitalFormatted}
          </span>
          <span className="text-[11px] text-[#3758F9] dark:text-[#538BFF] font-semibold tabular-nums">
            {totalInstruments} Instruments Registered
          </span>
        </div>
      </div>

      {/* Segmented Capacity Progress Bar */}
      <div className="space-y-2">
        <div className="flex items-center justify-between text-xs tabular-nums">
          <span className="text-[#6B7280] dark:text-[#A5B5CA]">Lien Verification Coverage</span>
          <span className="text-[#059669] dark:text-[#36C995] font-semibold">{verifiedPct}% Endorsed</span>
        </div>
        <div className="w-full h-3.5 bg-[#F3F4F6] dark:bg-[#0B1423] rounded-full overflow-hidden flex p-0.5 gap-0.5 border border-[#E5E7EB] dark:border-[#26364C]">
          <div
            style={{ width: `${verifiedPct}%` }}
            className="bg-[#10B981] dark:bg-[#36C995] h-full rounded-full transition-all duration-500"
            title={`Bank Lien Verified: ${verifiedPct}%`}
          />
          <div
            style={{ width: `${pendingPct}%` }}
            className="bg-[#F59E0B] dark:bg-[#E8B45A] h-full rounded-full transition-all duration-500"
            title={`Pending Verification: ${pendingPct}%`}
          />
          <div
            style={{ width: `${flaggedPct}%` }}
            className="bg-[#EF4444] dark:bg-[#E87982] h-full rounded-full transition-all duration-500"
            title={`Flagged Discrepancies: ${flaggedPct}%`}
          />
        </div>
      </div>

      {/* Breakdown Legend Pill Rows */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-1 text-xs">
        <button
          type="button"
          onClick={() => onNavigateTab("register")}
          className="p-3 rounded-xl bg-[#F9FAFB] dark:bg-[#0B1423] border border-[#E5E7EB] dark:border-[#26364C] hover:border-[#10B981]/50 dark:hover:border-[#36C995]/50 hover:bg-emerald-50/30 dark:hover:bg-[#0F2421] flex items-center justify-between text-left transition-colors cursor-pointer"
        >
          <div className="flex items-center gap-2.5">
            <span className="w-2 h-2 rounded-full bg-[#10B981] dark:bg-[#36C995] shrink-0" />
            <span className="text-[#6B7280] dark:text-[#A5B5CA] text-xs font-medium">Bank Verified</span>
          </div>
          <span className="font-semibold tabular-nums text-[#111827] dark:text-[#F0F5FF]">{verifiedCount}</span>
        </button>

        <button
          type="button"
          onClick={() => onNavigateTab("workbench")}
          className="p-3 rounded-xl bg-[#F9FAFB] dark:bg-[#0B1423] border border-[#E5E7EB] dark:border-[#26364C] hover:border-[#F59E0B]/50 dark:hover:border-[#E8B45A]/50 hover:bg-amber-50/30 dark:hover:bg-[#151821] flex items-center justify-between text-left transition-colors cursor-pointer"
        >
          <div className="flex items-center gap-2.5">
            <span className="w-2 h-2 rounded-full bg-[#F59E0B] dark:bg-[#E8B45A] shrink-0" />
            <span className="text-[#6B7280] dark:text-[#A5B5CA] text-xs font-medium">In Scrutiny</span>
          </div>
          <span className="font-semibold tabular-nums text-[#111827] dark:text-[#F0F5FF]">{pendingCount}</span>
        </button>

        <button
          type="button"
          onClick={() => onNavigateTab("alerts")}
          className="p-3 rounded-xl bg-[#F9FAFB] dark:bg-[#0B1423] border border-[#E5E7EB] dark:border-[#26364C] hover:border-[#EF4444]/50 dark:hover:border-[#E87982]/50 hover:bg-rose-50/30 dark:hover:bg-[#1E1418] flex items-center justify-between text-left transition-colors cursor-pointer"
        >
          <div className="flex items-center gap-2.5">
            <span className="w-2 h-2 rounded-full bg-[#EF4444] dark:bg-[#E87982] shrink-0" />
            <span className="text-[#6B7280] dark:text-[#A5B5CA] text-xs font-medium">Flagged Gaps</span>
          </div>
          <span className="font-semibold tabular-nums text-[#111827] dark:text-[#F0F5FF]">{flaggedCount}</span>
        </button>
      </div>
    </div>
  );
}
