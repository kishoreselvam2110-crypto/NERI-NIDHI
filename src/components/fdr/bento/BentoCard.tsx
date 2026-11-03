import React from "react";

export interface BentoCardProps {
  children: React.ReactNode;
  title?: string;
  subtitle?: string;
  badge?: React.ReactNode;
  action?: React.ReactNode;
  icon?: React.ReactNode;
  className?: string;
  headerClassName?: string;
  bodyClassName?: string;
  variant?: "default" | "elevated" | "subtle";
}

export function BentoCard({
  children,
  title,
  subtitle,
  badge,
  action,
  icon,
  className = "",
  headerClassName = "",
  bodyClassName = "",
  variant = "default",
}: BentoCardProps) {
  const bgClass =
    variant === "elevated"
      ? "bg-white border-[#E5E7EB] shadow-md"
      : variant === "subtle"
      ? "bg-[#F9FAFB] border-[#E5E7EB]"
      : "bg-white border-[#E5E7EB]";

  return (
    <div
      className={`rounded-2xl border ${bgClass} shadow-xs transition-colors duration-150 ${className}`}
    >
      {(title || subtitle || action || badge || icon) && (
        <div
          className={`px-5 py-4 border-b border-[#F3F4F6] flex items-center justify-between gap-3 ${headerClassName}`}
        >
          <div className="flex items-center gap-2.5 min-w-0">
            {icon && (
              <span className="shrink-0 flex items-center justify-center text-[#3758F9]">
                {icon}
              </span>
            )}
            <div className="min-w-0">
              {title && (
                <h3 className="text-sm font-bold text-[#111827] tracking-tight truncate flex items-center gap-2">
                  <span>{title}</span>
                  {badge && <span className="inline-block shrink-0">{badge}</span>}
                </h3>
              )}
              {subtitle && (
                <p className="text-xs text-[#6B7280] truncate mt-0.5">{subtitle}</p>
              )}
            </div>
          </div>
          {action && <div className="shrink-0 flex items-center gap-2">{action}</div>}
        </div>
      )}
      <div className={`p-5 ${bodyClassName}`}>{children}</div>
    </div>
  );
}
