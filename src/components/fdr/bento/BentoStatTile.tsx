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
  let indicatorColor = "bg-[#3758F9]";
  let valueColor = "text-[#111827]";

  if (variant === "primary") {
    indicatorColor = "bg-[#3758F9]";
    valueColor = "text-[#3758F9]";
  } else if (variant === "success") {
    indicatorColor = "bg-[#10B981]";
    valueColor = "text-[#059669]";
  } else if (variant === "warning") {
    indicatorColor = "bg-[#F59E0B]";
    valueColor = "text-[#D97706]";
  } else if (variant === "danger") {
    indicatorColor = "bg-[#EF4444]";
    valueColor = "text-[#DC2626]";
  }

  let trendColor = "text-[#6B7280]";
  if (trendType === "positive") trendColor = "text-[#059669]";
  if (trendType === "negative") trendColor = "text-[#DC2626]";
  if (trendType === "warning") trendColor = "text-[#D97706]";

  const clickableClasses = onClick
    ? "cursor-pointer hover:border-[#3758F9]/40 hover:shadow-md transition-all duration-150"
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
      className={`bg-white border border-[#E5E7EB] rounded-2xl p-5 relative overflow-hidden group shadow-xs ${clickableClasses} ${className}`}
    >
      <div className="flex items-center justify-between text-xs text-[#6B7280]">
        <div className="flex items-center gap-2">
          {icon && <span className="text-base text-[#3758F9]">{icon}</span>}
          <span className="uppercase tracking-wider font-semibold text-[11px] font-mono">
            {label}
          </span>
        </div>
        <span className={`h-2.5 w-2.5 rounded-full ${indicatorColor}`} />
      </div>

      <div className="mt-3 flex items-baseline gap-2">
        <span className={`text-2xl font-black font-mono tracking-tight tabular-nums ${valueColor}`}>
          {value}
        </span>
      </div>

      {(subtext || trendText || actionPill) && (
        <div className="mt-3 flex items-center justify-between text-xs border-t border-[#F3F4F6] pt-2.5 font-mono">
          {subtext && <span className="text-[#6B7280] truncate">{subtext}</span>}
          {trendText && (
            <span className={`font-semibold shrink-0 ${trendColor}`}>{trendText}</span>
          )}
          {actionPill && <div className="shrink-0">{actionPill}</div>}
        </div>
      )}
    </div>
  );
}
