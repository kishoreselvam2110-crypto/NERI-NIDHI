"use client";

import React, { useEffect } from "react";
import Link from "next/link";
import { Bell, X, CheckCircle2, AlertTriangle, ArrowRight } from "@/components/ui/icons";
import { cn } from "@/lib/utils";
import type { AlertDto } from "@/lib/fdr/types";

interface NotificationDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  alerts?: AlertDto[];
  isLoading?: boolean;
  error?: string | null;
  onSelectInstrument?: (fdrNumber: string) => void;
}

export function NotificationDrawer({
  isOpen,
  onClose,
  alerts,
  isLoading = false,
  error = null,
  onSelectInstrument,
}: NotificationDrawerProps) {
  // Escape key listener
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && isOpen) {
        onClose();
      }
    };
    if (isOpen) {
      document.body.style.overflow = "hidden";
      window.addEventListener("keydown", handleKeyDown);
    }
    return () => {
      document.body.style.overflow = "";
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const displayAlerts = alerts || [];

  const formatTimestamp = (isoDate?: string | Date) => {
    if (!isoDate) return "Recent";
    try {
      const d = typeof isoDate === "string" ? new Date(isoDate) : isoDate;
      const diffMs = Date.now() - d.getTime();
      const diffMins = Math.round(diffMs / (1000 * 60));
      if (diffMins < 60) return `${Math.max(1, diffMins)}m ago`;
      const diffHours = Math.round(diffMins / 60);
      if (diffHours < 24) return `${diffHours}h ago`;
      return `${Math.round(diffHours / 24)}d ago`;
    } catch {
      return "Recent";
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Regulatory Alerts Drawer"
      className="fixed inset-0 z-50 flex justify-end bg-slate-950/60 backdrop-blur-xs transition-opacity duration-200"
      onClick={onClose}
    >
      <div
        className="w-full max-w-md h-full bg-white dark:bg-slate-900 border-l border-slate-200 dark:border-slate-800 shadow-2xl flex flex-col animate-in slide-in-from-right duration-200"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="p-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between bg-slate-50/50 dark:bg-slate-800/40 shrink-0">
          <div className="flex items-center gap-2.5">
            <div className="p-1.5 rounded-lg bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-400">
              <Bell className="w-4 h-4" />
            </div>
            <div>
              <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
                <span>Regulatory Alerts & Notices</span>
                {error ? (
                  <span className="text-[10px] font-mono font-bold px-1.5 py-0.5 rounded-full bg-amber-100 text-amber-800 dark:bg-amber-950/80 dark:text-amber-300">
                    Unavailable
                  </span>
                ) : isLoading ? (
                  <span className="text-[10px] font-mono font-bold px-1.5 py-0.5 rounded-full bg-blue-100 text-blue-800 dark:bg-blue-950/80 dark:text-blue-300">
                    Syncing
                  </span>
                ) : displayAlerts.length > 0 ? (
                  <span className="text-[10px] font-mono font-bold px-1.5 py-0.5 rounded-full bg-rose-100 text-rose-800 dark:bg-rose-950/80 dark:text-rose-300">
                    {displayAlerts.filter((a) => !a.isResolved).length} Active
                  </span>
                ) : (
                  <span className="text-[10px] font-mono font-bold px-1.5 py-0.5 rounded-full bg-emerald-100 text-emerald-800 dark:bg-emerald-950/80 dark:text-emerald-300">
                    0 Active
                  </span>
                )}
              </h3>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Authoritative compliance notifications & maturity warnings
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
            aria-label="Close notifications"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Content List */}
        <div className="flex-1 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800 p-2 space-y-1">
          {error ? (
            <div className="py-16 px-6 text-center space-y-3">
              <div className="w-12 h-12 rounded-2xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/60 flex items-center justify-center text-amber-600 dark:text-amber-400 mx-auto">
                <AlertTriangle className="w-6 h-6" />
              </div>
              <div className="space-y-1">
                <p className="text-sm font-bold text-slate-800 dark:text-slate-200">
                  Notification Source Unavailable
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed max-w-xs mx-auto">
                  {error}
                </p>
                <p className="text-[11px] text-amber-600 dark:text-amber-400 font-medium pt-1">
                  Alert state cannot be confirmed while telemetry source is unavailable.
                </p>
              </div>
            </div>
          ) : isLoading ? (
            <div className="py-16 px-6 text-center space-y-3">
              <div className="w-8 h-8 rounded-full border-2 border-blue-600 border-t-transparent animate-spin mx-auto" />
              <div className="space-y-1">
                <p className="text-sm font-bold text-slate-800 dark:text-slate-200">
                  Loading Regulatory Notices...
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed max-w-xs mx-auto">
                  Verifying current alerts with authoritative banking and compliance telemetry.
                </p>
              </div>
            </div>
          ) : displayAlerts.length === 0 ? (
            <div className="py-16 px-6 text-center space-y-3">
              <div className="w-12 h-12 rounded-2xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800/60 flex items-center justify-center text-emerald-600 dark:text-emerald-400 mx-auto">
                <CheckCircle2 className="w-6 h-6" />
              </div>
              <div className="space-y-1">
                <p className="text-sm font-bold text-slate-800 dark:text-slate-200">
                  All Notices Resolved
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed max-w-xs mx-auto">
                  There are no open regulatory alerts, broken lien warnings, or overdue maturity escalations.
                </p>
              </div>
            </div>
          ) : (
            displayAlerts.map((item) => {
              const isResolved = item.isResolved;
              let badgeClass = "bg-blue-50 text-blue-700 dark:bg-blue-950/60 dark:text-blue-300 border-blue-200 dark:border-blue-800/80";
              let indicatorColor = "bg-blue-600";

              if (item.severity === "CRITICAL") {
                badgeClass = "bg-rose-50 text-rose-800 dark:bg-rose-950/60 dark:text-rose-300 border-rose-200 dark:border-rose-800/80";
                indicatorColor = "bg-rose-600";
              } else if (item.severity === "WARNING") {
                badgeClass = "bg-amber-50 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300 border-amber-200 dark:border-amber-800/80";
                indicatorColor = "bg-amber-500";
              }

              return (
                <div
                  key={item.id}
                  className={cn(
                    "p-3.5 flex items-start gap-3 rounded-xl transition-colors select-none",
                    isResolved
                      ? "opacity-60 bg-slate-50/60 dark:bg-slate-800/40"
                      : "hover:bg-slate-50 dark:hover:bg-slate-800/60"
                  )}
                >
                  <span className={cn("h-2.5 w-2.5 rounded-full mt-1 shrink-0", indicatorColor)} />
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center justify-between gap-2 mb-1">
                      <span className={cn("text-[9px] font-bold px-2 py-0.5 rounded border uppercase tracking-wider font-mono", badgeClass)}>
                        {item.severity}
                      </span>
                      <span className="text-[10px] font-mono text-slate-400 dark:text-slate-500">
                        {formatTimestamp(item.createdAt)}
                      </span>
                    </div>

                    <h4 className="text-xs font-bold text-slate-900 dark:text-slate-100 leading-snug">
                      {item.title}
                    </h4>
                    <p className="text-[11px] text-slate-600 dark:text-slate-400 mt-1 leading-relaxed">
                      {item.description}
                    </p>

                    <div className="mt-2.5 flex items-center gap-3">
                      {item.fdrNumber && onSelectInstrument && (
                        <button
                          type="button"
                          onClick={() => {
                            onSelectInstrument(item.fdrNumber!);
                            onClose();
                          }}
                          className="text-[11px] font-mono font-bold text-blue-700 dark:text-blue-400 hover:underline cursor-pointer flex items-center gap-1"
                        >
                          <span>Inspect {item.fdrNumber}</span>
                          <ArrowRight className="w-3 h-3" />
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              );
            })
          )}
        </div>

        {/* Footer */}
        <div className="p-3 border-t border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-900/50 text-center shrink-0">
          <Link
            href="/fdr?tab=alerts"
            onClick={onClose}
            className="text-xs font-bold text-blue-700 dark:text-blue-400 hover:text-blue-800 hover:underline inline-flex items-center gap-1"
          >
            <span>Open All Escalations & Alerts</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </Link>
        </div>
      </div>
    </div>
  );
}
