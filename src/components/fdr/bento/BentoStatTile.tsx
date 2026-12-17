import React from "react";

export interface BentoStatTileProps {
  label: string;
  value: string | number;
  subtext?: string;
  icon?: React.ReactNode;
  trendText?: string;
  trendType?: "positive" | "negative" | "warning" | "neutral";
  actionPill?: React.ReactNode;
  variant?: "primary" | "success" | "warning" | "danger" | "neutral";
  onClick?: () => void;
  className?: string;
}

export function BentoStatTile({
  label,
  value,
  subtext,
  icon,
  trendText,
  trendType = "neutral",
  actionPill,
  variant = "neutral",
  onClick,
  className = "",
}: BentoStatTileProps) {
  let indicatorColor = "bg-[#3758F9] dark:bg-[#538BFF]";
  let valueColor = "text-[#111827] dark:text-[#F0F5FF]";

  if (variant === "primary") {
    indicatorColor = "bg-[#3758F9] dark:bg-[#538BFF]";
    valueColor = "text-[#3758F9] dark:text-[#538BFF]";
  } else if (variant === "success") {
    indicatorColor = "bg-[#10B981] dark:bg-[#36C995]";
    valueColor = "text-[#059669] dark:text-[#36C995]";
  } else if (variant === "warning") {
    indicatorColor = "bg-[#F59E0B] dark:bg-[#E8B45A]";
    valueColor = "text-[#D97706] dark:text-[#E8B45A]";
  } else if (variant === "danger") {
    indicatorColor = "bg-[#EF4444] dark:bg-[#E87982]";
    valueColor = "text-[#DC2626] dark:text-[#E87982]";
  }

  let trendColor = "text-[#6B7280] dark:text-[#91A4BE]";
  if (trendType === "positive") trendColor = "text-[#059669] dark:text-[#36C995]";
  if (trendType === "negative") trendColor = "text-[#DC2626] dark:text-[#E87982]";
  if (trendType === "warning") trendColor = "text-[#D97706] dark:text-[#E8B45A]";

  const clickableClasses = onClick
    ? "cursor-pointer hover:border-[#3758F9]/40 dark:hover:border-[#538BFF]/60 hover:shadow-md transition-all duration-150"
    : "";

  return (
    <div
      onClick={onClick}
      role={onClick ? "button" : undefined}
      tabIndex={onClick ? 0 : undefined}
      onKeyDown={
        onClick
          ? (e) => {
              if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                onClick();
              }
            }
          : undefined
      }
      className={`bg-white dark:bg-[#101A2B] border border-[#E5E7EB] dark:border-[#26364C] rounded-xl p-5 relative overflow-hidden group shadow-xs ${clickableClasses} ${className}`}
    >
      <div className="flex items-center justify-between text-xs text-[#6B7280] dark:text-[#A5B5CA]">
        <div className="flex items-center gap-2">
          {icon && <span className="text-base text-[#3758F9] dark:text-[#538BFF]">{icon}</span>}
          <span className="uppercase tracking-wider font-semibold text-[11px]">
            {label}
          </span>
        </div>
        <span className={`h-2 w-2 rounded-full ${indicatorColor}`} />
      </div>

      <div className="mt-3 flex items-baseline gap-2">
        <span className={`text-2xl font-semibold tracking-tight tabular-nums ${valueColor}`}>
          {value}
        </span>
      </div>

      {(subtext || trendText || actionPill) && (
        <div className="mt-3 flex items-center justify-between text-xs border-t border-[#F3F4F6] dark:border-[#26364C] pt-2.5">
          {subtext && <span className="text-[#6B7280] dark:text-[#91A4BE] truncate">{subtext}</span>}
          {trendText && (
            <span className={`font-semibold shrink-0 tabular-nums ${trendColor}`}>{trendText}</span>
          )}
          {actionPill && <div className="shrink-0">{actionPill}</div>}
        </div>
      )}
    </div>
  );
}
