import React from "react";

export interface CategoryFolderCardProps {
  title: string;
  count: number;
  totalSumFormatted: string;
  icon: React.ReactNode;
  categoryTag: string;
  tagVariant?: "primary" | "success" | "warning" | "danger";
  metricLabel: string;
  metricValue: string;
  onClick: () => void;
  className?: string;
}

export function CategoryFolderCard({
  title,
  count,
  totalSumFormatted,
  icon,
  categoryTag,
  tagVariant = "primary",
  metricLabel,
  metricValue,
  onClick,
  className = "",
}: CategoryFolderCardProps) {
  let tagStyles = "bg-[#3758F9]/10 text-[#3758F9] dark:bg-[#142136] dark:text-[#538BFF] border-[#3758F9]/20 dark:border-[#538BFF]/30";
  let iconBg = "bg-[#3758F9]/10 text-[#3758F9] dark:bg-[#142136] dark:text-[#538BFF] border-[#3758F9]/20 dark:border-[#538BFF]/30";

  if (tagVariant === "success") {
    tagStyles = "bg-emerald-50 text-emerald-700 dark:bg-[#0F2421] dark:text-[#36C995] border-emerald-200 dark:border-[#36C995]/30";
    iconBg = "bg-emerald-50 text-emerald-600 dark:bg-[#0F2421] dark:text-[#36C995] border-emerald-200 dark:border-[#36C995]/30";
  } else if (tagVariant === "warning") {
    tagStyles = "bg-amber-50 text-amber-700 dark:bg-[#151821] dark:text-[#E8B45A] border-amber-200 dark:border-[#E8B45A]/30";
    iconBg = "bg-amber-50 text-amber-600 dark:bg-[#151821] dark:text-[#E8B45A] border-amber-200 dark:border-[#E8B45A]/30";
  } else if (tagVariant === "danger") {
    tagStyles = "bg-rose-50 text-rose-700 dark:bg-[#1E1418] dark:text-[#E87982] border-rose-200 dark:border-[#E87982]/30";
    iconBg = "bg-rose-50 text-rose-600 dark:bg-[#1E1418] dark:text-[#E87982] border-rose-200 dark:border-[#E87982]/30";
  }

  return (
    <div
      onClick={onClick}
      role="button"
      tabIndex={0}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          onClick();
        }
      }}
      className={`p-5 rounded-xl border border-[#E5E7EB] dark:border-[#26364C] bg-white dark:bg-[#101A2B] hover:border-[#3758F9]/40 dark:hover:border-[#538BFF]/60 hover:bg-slate-50/40 dark:hover:bg-[#142136] transition-all duration-200 cursor-pointer shadow-xs group flex flex-col justify-between space-y-4 ${className}`}
    >
      <div className="flex items-start justify-between gap-2">
        <div className="flex items-center gap-3">
          <div
            className={`w-11 h-11 rounded-xl flex items-center justify-center text-lg border ${iconBg} shrink-0`}
          >
            {icon}
          </div>
          <div>
            <h4 className="text-sm font-semibold text-[#111827] dark:text-[#F0F5FF] group-hover:text-[#3758F9] dark:group-hover:text-[#538BFF] transition-colors">
              {title}
            </h4>
            <span className="text-[11px] text-[#6B7280] dark:text-[#91A4BE] tabular-nums">
              {count} {count === 1 ? "Instrument" : "Instruments"} Registered
            </span>
          </div>
        </div>

        <span
          className={`text-[10px] font-semibold px-2.5 py-0.5 rounded-full border uppercase tracking-wider shrink-0 ${tagStyles}`}
        >
          {categoryTag}
        </span>
      </div>

      <div className="space-y-1.5 pt-2 border-t border-[#F3F4F6] dark:border-[#26364C]">
        <div className="flex items-center justify-between text-xs">
          <span className="text-[#6B7280] dark:text-[#A5B5CA]">{metricLabel}</span>
          <span className="font-semibold text-[#111827] dark:text-[#F0F5FF] tabular-nums">{metricValue}</span>
        </div>
        <div className="flex items-center justify-between text-xs">
          <span className="text-[#6B7280] dark:text-[#A5B5CA]">Pledged Capital</span>
          <span className="font-semibold text-[#3758F9] dark:text-[#538BFF] tabular-nums">
            {totalSumFormatted}
          </span>
        </div>
      </div>
    </div>
  );
}
