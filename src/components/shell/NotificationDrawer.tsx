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
        className="w-full max-w-md h-full bg-white dark:bg-[#101A2B] border-l border-slate-200 dark:border-[#26364C] shadow-2xl flex flex-col animate-in slide-in-from-right duration-200"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="p-4 border-b border-slate-200 dark:border-[#26364C] flex items-center justify-between bg-slate-50/50 dark:bg-[#0D1728] shrink-0">
          <div className="flex items-center gap-2.5">
            <div className="p-1.5 rounded-lg bg-blue-50 dark:bg-[#538BFF]/15 text-blue-700 dark:text-[#538BFF]">
              <Bell className="w-4 h-4" />
            </div>
            <div>
              <h3 className="text-sm font-bold text-slate-900 dark:text-[#F0F5FF] flex items-center gap-1.5">
                <span>Regulatory Alerts & Notices</span>
                {error ? (
                  <span className="text-[10px] font-sans font-semibold px-2 py-0.5 rounded-md bg-amber-100 text-amber-800 dark:bg-[#E8B45A]/14 dark:text-[#F0C473]">
                    Unavailable
                  </span>
                ) : isLoading ? (
                  <span className="text-[10px] font-sans font-semibold px-2 py-0.5 rounded-md bg-blue-100 text-blue-800 dark:bg-[#538BFF]/14 dark:text-[#8FB4FF]">
                    Syncing
                  </span>
                ) : displayAlerts.length > 0 ? (
                  <span className="text-[10px] font-sans font-semibold px-2 py-0.5 rounded-md bg-rose-100 text-rose-800 dark:bg-[#E87982]/14 dark:text-[#F29199]">
                    {displayAlerts.filter((a) => !a.isResolved).length} Active
                  </span>
                ) : (
                  <span className="text-[10px] font-sans font-semibold px-2 py-0.5 rounded-md bg-emerald-100 text-emerald-800 dark:bg-[#36C995]/14 dark:text-[#4ADBA6]">
                    0 Active
                  </span>
                )}
              </h3>
              <p className="text-[11px] text-slate-500 dark:text-[#91A4BE]">
                Authoritative compliance notifications & maturity warnings
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="text-slate-400 dark:text-[#91A4BE] hover:text-slate-700 dark:hover:text-[#F0F5FF] p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-[#142136] transition-colors cursor-pointer"
            aria-label="Close notifications"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Content List */}
        <div className="flex-1 overflow-y-auto divide-y divide-slate-100 dark:divide-[#26364C]/70 p-2 space-y-1">
          {error ? (
            <div className="py-16 px-6 text-center space-y-3">
              <div className="w-12 h-12 rounded-2xl bg-amber-50 dark:bg-[#E8B45A]/12 border border-amber-200 dark:border-[#E8B45A]/30 flex items-center justify-center text-amber-600 dark:text-[#E8B45A] mx-auto">
                <AlertTriangle className="w-6 h-6" />
              </div>
              <div className="space-y-1">
                <p className="text-sm font-bold text-slate-800 dark:text-[#F0F5FF]">
                  Notification Source Unavailable
                </p>
                <p className="text-xs text-slate-500 dark:text-[#A5B5CA] leading-relaxed max-w-xs mx-auto">
                  {error}
                </p>
                <p className="text-[11px] text-amber-600 dark:text-[#E8B45A] font-medium pt-1">
                  Alert state cannot be confirmed while telemetry source is unavailable.
                </p>
              </div>
            </div>
          ) : isLoading ? (
            <div className="py-16 px-6 text-center space-y-3">
              <div className="w-8 h-8 rounded-full border-2 border-blue-600 dark:border-[#538BFF] border-t-transparent animate-spin mx-auto" />
              <div className="space-y-1">
                <p className="text-sm font-bold text-slate-800 dark:text-[#F0F5FF]">
                  Loading Regulatory Notices...
                </p>
                <p className="text-xs text-slate-500 dark:text-[#A5B5CA] leading-relaxed max-w-xs mx-auto">
                  Verifying current alerts with authoritative banking and compliance telemetry.
                </p>
              </div>
            </div>
          ) : displayAlerts.length === 0 ? (
            <div className="py-16 px-6 text-center space-y-3">
              <div className="w-12 h-12 rounded-2xl bg-emerald-50 dark:bg-[#36C995]/12 border border-emerald-200 dark:border-[#36C995]/30 flex items-center justify-center text-emerald-600 dark:text-[#36C995] mx-auto">
                <CheckCircle2 className="w-6 h-6" />
              </div>
              <div className="space-y-1">
                <p className="text-sm font-bold text-slate-800 dark:text-[#F0F5FF]">
                  All Notices Resolved
                </p>
                <p className="text-xs text-slate-500 dark:text-[#A5B5CA] leading-relaxed max-w-xs mx-auto">
                  There are no open regulatory alerts, broken lien warnings, or overdue maturity escalations.
                </p>
              </div>
            </div>
          ) : (
            displayAlerts.map((item) => {
              const isResolved = item.isResolved;
              let badgeClass = "bg-blue-50 text-blue-700 dark:bg-[#538BFF]/14 dark:text-[#8FB4FF] border-blue-200 dark:border-[#538BFF]/35";
              let indicatorColor = "bg-blue-600 dark:bg-[#538BFF]";

              if (item.severity === "CRITICAL") {
                badgeClass = "bg-rose-50 text-rose-800 dark:bg-[#E87982]/14 dark:text-[#F29199] border-rose-200 dark:border-[#E87982]/35";
                indicatorColor = "bg-rose-600 dark:bg-[#E87982]";
              } else if (item.severity === "WARNING") {
                badgeClass = "bg-amber-50 text-amber-800 dark:bg-[#E8B45A]/14 dark:text-[#F0C473] border-amber-200 dark:border-[#E8B45A]/35";
                indicatorColor = "bg-amber-500 dark:bg-[#E8B45A]";
              }

              return (
                <div
                  key={item.id}
                  className={cn(
                    "p-3.5 flex items-start gap-3 rounded-xl transition-colors select-none",
                    isResolved
                      ? "opacity-60 bg-slate-50/60 dark:bg-[#0B1423]/70"
                      : "hover:bg-slate-50 dark:hover:bg-[#142136]"
                  )}
                >
                  <span className={cn("h-2.5 w-2.5 rounded-full mt-1 shrink-0", indicatorColor)} />
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center justify-between gap-2 mb-1">
                      <span className={cn("text-[10px] font-semibold px-2 py-0.5 rounded-md border uppercase tracking-wider font-sans", badgeClass)}>
                        {item.severity}
                      </span>
                      <span className="text-[10px] font-mono text-slate-400 dark:text-[#91A4BE]">
                        {formatTimestamp(item.createdAt)}
                      </span>
                    </div>

                    <h4 className="text-xs font-bold text-slate-900 dark:text-[#F0F5FF] leading-snug">
                      {item.title}
                    </h4>
                    <p className="text-[11px] text-slate-600 dark:text-[#A5B5CA] mt-1 leading-relaxed">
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
                          className="text-[11px] font-mono font-semibold text-blue-700 dark:text-[#538BFF] hover:underline cursor-pointer flex items-center gap-1"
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
        <div className="p-3 border-t border-slate-200 dark:border-[#26364C] bg-slate-50/50 dark:bg-[#0B1423] text-center shrink-0">
          <Link
            href="/fdr?tab=alerts"
            onClick={onClose}
            className="text-xs font-semibold text-blue-700 dark:text-[#538BFF] hover:underline inline-flex items-center gap-1"
          >
            <span>Open All Escalations & Alerts</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </Link>
        </div>
      </div>
    </div>
  );
}
