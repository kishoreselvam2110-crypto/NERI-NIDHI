"use client";

import React from "react";
import { cn } from "@/lib/utils";

export type BadgeVariant =
  | "cobalt"
  | "emerald"
  | "amber"
  | "rose"
  | "indigo"
  | "teal"
  | "cyan"
  | "violet"
  | "slate"
  | "outline";

export type BadgeSize = "sm" | "md";

export interface BadgeProps extends React.HTMLAttributes<HTMLSpanElement> {
  variant?: BadgeVariant;
  size?: BadgeSize;
  dot?: boolean;
  pulse?: boolean;
  children: React.ReactNode;
}

export function Badge({
  className,
  variant = "cobalt",
  size = "md",
  dot = false,
  pulse = false,
  children,
  ...props
}: BadgeProps) {
  const variantStyles: Record<BadgeVariant, { container: string; dot: string }> = {
    cobalt: {
      container:
        "bg-blue-50 text-blue-800 border-blue-200/90 dark:bg-[#538BFF]/12 dark:text-[#8FB4FF] dark:border-[#538BFF]/30",
      dot: "bg-blue-600 dark:bg-[#538BFF]",
    },
    emerald: {
      container:
        "bg-emerald-50 text-emerald-800 border-emerald-200/90 dark:bg-[#36C995]/12 dark:text-[#4ADBA6] dark:border-[#36C995]/30",
      dot: "bg-emerald-600 dark:bg-[#36C995]",
    },
    amber: {
      container:
        "bg-amber-50 text-amber-900 border-amber-200/90 dark:bg-[#E8B45A]/12 dark:text-[#F0C473] dark:border-[#E8B45A]/30",
      dot: "bg-amber-600 dark:bg-[#E8B45A]",
    },
    rose: {
      container:
        "bg-rose-50 text-rose-800 border-rose-200/90 dark:bg-[#E87982]/12 dark:text-[#F29199] dark:border-[#E87982]/30",
      dot: "bg-rose-600 dark:bg-[#E87982]",
    },
    indigo: {
      container:
        "bg-indigo-50 text-indigo-800 border-indigo-200/90 dark:bg-[#B59AFF]/12 dark:text-[#C8B4FF] dark:border-[#B59AFF]/30",
      dot: "bg-indigo-600 dark:bg-[#B59AFF]",
    },
    teal: {
      container:
        "bg-teal-50 text-teal-800 border-teal-200/90 dark:bg-[#23B8C8]/12 dark:text-[#4ED2E0] dark:border-[#23B8C8]/30",
      dot: "bg-teal-600 dark:bg-[#23B8C8]",
    },
    cyan: {
      container:
        "bg-cyan-50 text-cyan-800 border-cyan-200/90 dark:bg-[#23B8C8]/12 dark:text-[#4ED2E0] dark:border-[#23B8C8]/30",
      dot: "bg-cyan-600 dark:bg-[#23B8C8]",
    },
    violet: {
      container:
        "bg-purple-50 text-purple-800 border-purple-200/90 dark:bg-[#B59AFF]/12 dark:text-[#C8B4FF] dark:border-[#B59AFF]/30",
      dot: "bg-purple-600 dark:bg-[#B59AFF]",
    },
    slate: {
      container:
        "bg-slate-100 text-slate-700 border-slate-200 dark:bg-[#142136] dark:text-[#A5B5CA] dark:border-[#26364C]",
      dot: "bg-slate-500 dark:bg-[#91A4BE]",
    },
    outline: {
      container:
        "bg-transparent text-slate-700 border-slate-300 dark:text-[#A5B5CA] dark:border-[#26364C]",
      dot: "bg-slate-500 dark:bg-[#91A4BE]",
    },
  };

  const sizeClasses: Record<BadgeSize, string> = {
    sm: "text-[10px] px-2 py-0.5 rounded-md gap-1 font-sans tracking-wide",
    md: "text-[11px] px-2.5 py-0.5 rounded-md gap-1.5 font-sans tracking-wide font-semibold",
  };

  const { container, dot: dotBg } = variantStyles[variant] || variantStyles.cobalt;

  return (
    <span
      className={cn(
        "inline-flex items-center font-medium border uppercase select-none transition-colors duration-150",
        container,
        sizeClasses[size],
        className
      )}
      {...props}
    >
      {dot && (
        <span
          className={cn(
            "w-1.5 h-1.5 rounded-full shrink-0",
            dotBg,
            pulse && "animate-pulse"
          )}
          aria-hidden="true"
        />
      )}
      <span>{children}</span>
    </span>
  );
}
