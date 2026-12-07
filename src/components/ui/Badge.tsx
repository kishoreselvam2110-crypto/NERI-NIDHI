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
        "bg-blue-50 text-blue-800 border-blue-200/90 dark:bg-blue-950/60 dark:text-blue-300 dark:border-blue-800/80",
      dot: "bg-blue-600 dark:bg-blue-400",
    },
    emerald: {
      container:
        "bg-emerald-50 text-emerald-800 border-emerald-200/90 dark:bg-emerald-950/60 dark:text-emerald-300 dark:border-emerald-800/80",
      dot: "bg-emerald-600 dark:bg-emerald-400",
    },
    amber: {
      container:
        "bg-amber-50 text-amber-900 border-amber-200/90 dark:bg-amber-950/60 dark:text-amber-300 dark:border-amber-800/80",
      dot: "bg-amber-600 dark:bg-amber-400",
    },
    rose: {
      container:
        "bg-rose-50 text-rose-800 border-rose-200/90 dark:bg-rose-950/60 dark:text-rose-300 dark:border-rose-800/80",
      dot: "bg-rose-600 dark:bg-rose-400",
    },
    indigo: {
      container:
        "bg-indigo-50 text-indigo-800 border-indigo-200/90 dark:bg-indigo-950/60 dark:text-indigo-300 dark:border-indigo-800/80",
      dot: "bg-indigo-600 dark:bg-indigo-400",
    },
    teal: {
      container:
        "bg-teal-50 text-teal-800 border-teal-200/90 dark:bg-teal-950/60 dark:text-teal-300 dark:border-teal-800/80",
      dot: "bg-teal-600 dark:bg-teal-400",
    },
    cyan: {
      container:
        "bg-cyan-50 text-cyan-800 border-cyan-200/90 dark:bg-cyan-950/60 dark:text-cyan-300 dark:border-cyan-800/80",
      dot: "bg-cyan-600 dark:bg-cyan-400",
    },
    violet: {
      container:
        "bg-purple-50 text-purple-800 border-purple-200/90 dark:bg-purple-950/60 dark:text-purple-300 dark:border-purple-800/80",
      dot: "bg-purple-600 dark:bg-purple-400",
    },
    slate: {
      container:
        "bg-slate-100 text-slate-700 border-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700",
      dot: "bg-slate-500 dark:bg-slate-400",
    },
    outline: {
      container:
        "bg-transparent text-slate-700 border-slate-300 dark:text-slate-300 dark:border-slate-700",
      dot: "bg-slate-500 dark:bg-slate-400",
    },
  };

  const sizeClasses: Record<BadgeSize, string> = {
    sm: "text-[10px] px-2 py-0.5 rounded-full gap-1 font-mono tracking-wide",
    md: "text-[11px] px-2.5 py-0.5 rounded-full gap-1.5 font-mono tracking-wide font-semibold",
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
