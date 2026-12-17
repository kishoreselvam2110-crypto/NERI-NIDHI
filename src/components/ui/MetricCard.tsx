"use client";

import React from "react";
import { cn } from "@/lib/utils";
import { IconContainer, type IconContainerTone } from "./icons";
import { Card } from "./Card";

export interface MetricCardProps {
  title: string;
  value: string | number;
  subtitle?: string;
  icon?: React.ReactNode;
  tone?: IconContainerTone;
  trend?: {
    value: string;
    isPositive?: boolean;
    isNeutral?: boolean;
  };
  badge?: React.ReactNode;
  onClick?: () => void;
  className?: string;
}

export function MetricCard({
  title,
  value,
  subtitle,
  icon,
  tone = "cobalt",
  trend,
  badge,
  onClick,
  className,
}: MetricCardProps) {
  const isClickable = Boolean(onClick);

  return (
    <Card
      variant={isClickable ? "interactive" : "default"}
      padding="md"
      onClick={onClick}
      className={cn(
        "relative overflow-hidden group flex flex-col justify-between",
        className
      )}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0 flex-1">
          <p className="text-[11px] font-semibold text-slate-500 dark:text-[#91A4BE] uppercase tracking-wider truncate">
            {title}
          </p>
          <div className="mt-1.5 flex items-baseline gap-2 flex-wrap">
            <span className="text-2xl sm:text-3xl font-bold text-slate-900 dark:text-[#F0F5FF] tabular-nums tracking-tight font-sans">
              {value}
            </span>
            {trend && (
              <span
                className={cn(
                  "text-xs font-semibold px-1.5 py-0.5 rounded-md inline-flex items-center gap-0.5 tabular-nums",
                  trend.isNeutral
                    ? "bg-slate-100 dark:bg-[#142136] text-slate-600 dark:text-[#A5B5CA]"
                    : trend.isPositive
                    ? "bg-emerald-50 dark:bg-[#36C995]/14 text-emerald-700 dark:text-[#4ADBA6]"
                    : "bg-rose-50 dark:bg-[#E87982]/14 text-rose-700 dark:text-[#F29199]"
                )}
              >
                {trend.value}
              </span>
            )}
          </div>
        </div>

        {icon && (
          <IconContainer tone={tone} size="lg" className="shrink-0">
            {icon}
          </IconContainer>
        )}
      </div>

      {(subtitle || badge) && (
        <div className="mt-3 pt-2.5 border-t border-slate-100 dark:border-[#26364C] flex items-center justify-between text-xs text-slate-500 dark:text-[#A5B5CA] gap-2">
          {subtitle && <span className="truncate">{subtitle}</span>}
          {badge && <span className="shrink-0">{badge}</span>}
        </div>
      )}
    </Card>
  );
}

// Backward-compatibility alias
export const StatCard = MetricCard;
