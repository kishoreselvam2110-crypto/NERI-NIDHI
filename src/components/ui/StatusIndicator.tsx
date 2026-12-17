"use client";

import React from "react";
import { cn } from "@/lib/utils";

export type StatusIndicatorState = "live" | "syncing" | "offline" | "warning" | "error";

export interface StatusIndicatorProps {
  state?: StatusIndicatorState;
  label?: string;
  showLabel?: boolean;
  className?: string;
}

export function StatusIndicator({
  state = "live",
  label,
  showLabel = true,
  className,
}: StatusIndicatorProps) {
  const config: Record<
    StatusIndicatorState,
    { dot: string; ping: boolean; defaultLabel: string; text: string }
  > = {
    live: {
      dot: "bg-emerald-600 dark:bg-[#36C995]",
      ping: false, // Steady state must NOT continuously pulse per regulatory test invariant
      defaultLabel: "Ledger Live",
      text: "text-emerald-700 dark:text-[#36C995]",
    },
    syncing: {
      dot: "bg-blue-600 dark:bg-[#538BFF]",
      ping: true,
      defaultLabel: "Syncing Nodes",
      text: "text-blue-700 dark:text-[#8FB4FF]",
    },
    warning: {
      dot: "bg-amber-500 dark:bg-[#E8B45A]",
      ping: true,
      defaultLabel: "Degraded Connection",
      text: "text-amber-700 dark:text-[#E8B45A]",
    },
    error: {
      dot: "bg-rose-600 dark:bg-[#E87982]",
      ping: false,
      defaultLabel: "Connection Severed",
      text: "text-rose-700 dark:text-[#E87982]",
    },
    offline: {
      dot: "bg-slate-400 dark:bg-[#91A4BE]",
      ping: false,
      defaultLabel: "Quarantine Mode",
      text: "text-slate-500 dark:text-[#A5B5CA]",
    },
  };

  const current = config[state] || config.live;
  const displayLabel = label || current.defaultLabel;

  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 text-xs font-sans font-medium",
        current.text,
        className
      )}
      role="status"
      aria-label={displayLabel}
    >
      <span className="relative flex h-2 w-2 shrink-0">
        {current.ping && (
          <span
            className={cn(
              "animate-ping absolute inline-flex h-full w-full rounded-full opacity-75",
              current.dot
            )}
          />
        )}
        <span
          className={cn(
            "relative inline-flex rounded-full h-2 w-2",
            current.dot
          )}
        />
      </span>
      {showLabel && <span className="truncate">{displayLabel}</span>}
    </span>
  );
}
