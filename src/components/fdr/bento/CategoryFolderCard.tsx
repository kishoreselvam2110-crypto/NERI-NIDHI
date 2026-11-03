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
  let tagStyles = "bg-[#3758F9]/10 text-[#3758F9] border-[#3758F9]/20";
  let iconBg = "bg-[#3758F9]/10 text-[#3758F9] border-[#3758F9]/20";

  if (tagVariant === "success") {
    tagStyles = "bg-emerald-50 text-emerald-700 border-emerald-200";
    iconBg = "bg-emerald-50 text-emerald-600 border-emerald-200";
  } else if (tagVariant === "warning") {
    tagStyles = "bg-amber-50 text-amber-700 border-amber-200";
    iconBg = "bg-amber-50 text-amber-600 border-amber-200";
  } else if (tagVariant === "danger") {
    tagStyles = "bg-rose-50 text-rose-700 border-rose-200";
    iconBg = "bg-rose-50 text-rose-600 border-rose-200";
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
      className={`p-5 rounded-2xl border border-[#E5E7EB] bg-white hover:border-[#3758F9]/40 hover:shadow-md transition-all duration-200 cursor-pointer shadow-xs group flex flex-col justify-between space-y-4 ${className}`}
    >
      <div className="flex items-start justify-between gap-2">
        <div className="flex items-center gap-3">
          <div
            className={`w-11 h-11 rounded-xl flex items-center justify-center text-lg border ${iconBg} transition-transform group-hover:scale-105 shrink-0`}
          >
            {icon}
          </div>
          <div>
            <h4 className="text-sm font-bold text-[#111827] group-hover:text-[#3758F9] transition-colors">
              {title}
            </h4>
            <span className="text-[11px] text-[#6B7280] font-mono">
              {count} {count === 1 ? "Instrument" : "Instruments"} Registered
            </span>
          </div>
        </div>

        <span
          className={`text-[10px] font-mono font-bold px-2.5 py-0.5 rounded-full border uppercase tracking-wider ${tagStyles}`}
        >
          {categoryTag}
        </span>
      </div>

      <div className="space-y-1.5 pt-2 border-t border-[#F3F4F6]">
        <div className="flex items-center justify-between text-xs">
          <span className="text-[#6B7280] font-mono">{metricLabel}</span>
          <span className="font-mono font-bold text-[#111827]">{metricValue}</span>
        </div>
        <div className="flex items-center justify-between text-xs">
          <span className="text-[#6B7280] font-mono">Pledged Capital</span>
          <span className="font-mono font-extrabold text-[#3758F9] tabular-nums">
            {totalSumFormatted}
          </span>
        </div>
      </div>
    </div>
  );
}
