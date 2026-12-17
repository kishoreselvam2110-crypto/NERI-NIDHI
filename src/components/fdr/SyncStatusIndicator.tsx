"use client";

import React, { useState } from "react";
import type { FdrSyncState } from "@/lib/fdr/types";

interface SyncStatusIndicatorProps {
  syncState: FdrSyncState;
  lastSyncTime: Date | null;
  lastSuccessfulSyncTime: Date | null;
  intervalSeconds?: number;
  isPaused?: boolean;
  isSyncing?: boolean;
  onRefresh: () => void;
  error?: string | null;
}

export function SyncStatusIndicator({
  syncState,
  lastSyncTime,
  lastSuccessfulSyncTime,
  intervalSeconds = 30,
  isPaused = false,
  isSyncing = false,
  onRefresh,
  error,
}: SyncStatusIndicatorProps) {
  const [showTooltip, setShowTooltip] = useState(false);

  const getStatusBadge = () => {
    switch (syncState) {
      case "SYNCING":
        return {
          label: "Syncing...",
          sublabel: "Querying banking nodes",
          pillClass: "bg-cyan-100 text-cyan-800 dark:bg-[#102633] dark:text-[#23B8C8] border-cyan-300 dark:border-[#23B8C8]/40",
          dotClass: "bg-cyan-500 dark:bg-[#23B8C8] animate-spin",
          icon: "↻",
        };
      case "UPDATED":
        return {
          label: "Updated",
          sublabel: "Latest snapshot confirmed",
          pillClass: "bg-emerald-100 text-emerald-800 dark:bg-[#0F2421] dark:text-[#36C995] border-emerald-300 dark:border-[#36C995]/40",
          dotClass: "bg-emerald-500 dark:bg-[#36C995]",
          icon: "✓",
        };
      case "STALE":
        return {
          label: "Stale Data",
          sublabel: `Last sync > ${intervalSeconds + 15}s ago`,
          pillClass: "bg-amber-100 text-amber-800 dark:bg-[#151821] dark:text-[#E8B45A] border-amber-300 dark:border-[#E8B45A]/40",
          dotClass: "bg-amber-500 dark:bg-[#E8B45A]",
          icon: "⚠",
        };
      case "OFFLINE":
        return {
          label: "Offline",
          sublabel: "Gateway node unreachable",
          pillClass: "bg-rose-100 text-rose-800 dark:bg-[#1E1418] dark:text-[#E87982] border-rose-300 dark:border-[#E87982]/40",
          dotClass: "bg-rose-500 dark:bg-[#E87982]",
          icon: "✕",
        };
      case "LIVE":
      default:
        return {
          label: isPaused ? "Paused (Tab Hidden)" : "Live Sync",
          sublabel: `${intervalSeconds}s controlled polling`,
          pillClass: isPaused
            ? "bg-slate-100 text-slate-700 dark:bg-[#142136] dark:text-[#A5B5CA] border-slate-300 dark:border-[#26364C]"
            : "bg-teal-50 text-teal-800 dark:bg-[#102633] dark:text-[#23B8C8] border-teal-200 dark:border-[#23B8C8]/40",
          dotClass: isPaused ? "bg-slate-400 dark:bg-[#91A4BE]" : "bg-teal-500 dark:bg-[#23B8C8]",
          icon: "●",
        };
    }
  };

  const badge = getStatusBadge();

  return (
    <div className="relative inline-flex items-center gap-2">
      {/* Synchronization State Pill */}
      <div
        className="relative"
        onMouseEnter={() => setShowTooltip(true)}
        onMouseLeave={() => setShowTooltip(false)}
      >
        <div
          role="status"
          aria-live="polite"
          className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-xs font-medium cursor-help transition-colors ${badge.pillClass}`}
        >
          <span className={`h-2 w-2 rounded-full ${badge.dotClass}`} />
          <span>{badge.label}</span>
          <span className="text-[10px] tabular-nums opacity-75 hidden sm:inline">
            ({intervalSeconds}s)
          </span>
        </div>

        {/* Hover Disclosure Tooltip */}
        {showTooltip && (
          <div className="absolute right-0 top-full mt-2 w-80 p-3 rounded-xl bg-[#101A2B] text-[#F0F5FF] text-xs shadow-xl z-50 border border-[#26364C] font-sans space-y-2 animate-in fade-in duration-150">
            <div className="flex items-center justify-between border-b border-[#26364C] pb-1.5 text-[11px]">
              <span className="font-semibold text-[#23B8C8]">TELEMETRY SYNC STATUS</span>
              <span className="font-mono text-[#91A4BE]">STATE: {syncState}</span>
            </div>

            <p className="text-[#A5B5CA] text-[11px] leading-relaxed">
              <strong className="text-[#F0F5FF]">Mechanism:</strong> Controlled polling via protected Next.js Route Handler (<code className="font-mono text-[#23B8C8]">/api/fdr/sync</code>). Refreshes every {intervalSeconds} seconds.
            </p>

            <div className="space-y-1 font-mono text-[10px] text-[#91A4BE] border-t border-[#26364C] pt-1.5">
              <p>
                <strong>Last Gateway Sync:</strong>{" "}
                {lastSyncTime ? lastSyncTime.toLocaleTimeString("en-IN") : "Pending"}
              </p>
              <p>
                <strong>Last Valid Data:</strong>{" "}
                {lastSuccessfulSyncTime
                  ? lastSuccessfulSyncTime.toLocaleTimeString("en-IN")
                  : "Pending"}
              </p>
              <p>
                <strong>Tab Status:</strong>{" "}
                {isPaused ? "Paused (Page hidden to conserve bandwidth)" : "Active & Polling"}
              </p>
              {error && (
                <p className="text-[#E87982] font-sans text-[11px] mt-1">
                  <strong>Error:</strong> {error}
                </p>
              )}
            </div>

            <div className="text-[10px] text-[#91A4BE] border-t border-[#26364C] pt-1">
              * Does not claim sub-second updates; uses controlled HTTP polling with in-flight request locking.
            </div>
          </div>
        )}
      </div>

      {/* Manual Refresh Button */}
      <button
        type="button"
        onClick={onRefresh}
        disabled={isSyncing}
        title="Trigger immediate manual synchronization"
        className={`px-2.5 py-1 text-xs font-semibold rounded-lg border transition-colors flex items-center gap-1.5 cursor-pointer ${
          isSyncing
            ? "border-slate-300 bg-slate-100 text-slate-400 cursor-not-allowed dark:bg-[#0B1423] dark:border-[#26364C] dark:text-[#91A4BE]"
            : syncState === "OFFLINE"
            ? "border-rose-400 bg-rose-50 text-rose-800 hover:bg-rose-100 dark:bg-[#1E1418] dark:border-[#E87982]/40 dark:text-[#E87982]"
            : "border-slate-300 dark:border-[#26364C] bg-white dark:bg-[#142136] text-slate-700 dark:text-[#F0F5FF] hover:bg-slate-50 dark:hover:bg-[#192842]"
        }`}
      >
        <span className={isSyncing ? "animate-spin inline-block" : ""}>↻</span>
        <span className="hidden sm:inline">
          {isSyncing ? "Syncing..." : syncState === "OFFLINE" ? "Retry Sync" : "Sync Now"}
        </span>
      </button>
    </div>
  );
}
