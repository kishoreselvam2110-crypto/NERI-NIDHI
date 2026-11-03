"use client";

import React from "react";
import Link from "next/link";
import type { AlertDto } from "@/lib/fdr/types";

interface NotificationDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  alerts?: AlertDto[];
  onSelectInstrument?: (fdrNumber: string) => void;
}

const DEFAULT_ALERTS: Array<{
  id: string;
  severity: "CRITICAL" | "WARNING" | "INFO";
  title: string;
  description: string;
  createdAt: string;
  href: string;
  fdrNumber?: string;
}> = [
  {
    id: "notif-1",
    severity: "CRITICAL",
    title: "Maturity Breach Warning (₹35 Lakhs)",
    description: "Apex Institute FDR-2024-SBI-8821 enters critical 14-day expiry window without renewal confirmation.",
    createdAt: new Date(Date.now() - 12 * 60 * 1000).toISOString(),
    href: "/fdr?tab=maturity",
    fdrNumber: "FDR-2024-SBI-8821",
  },
  {
    id: "notif-2",
    severity: "WARNING",
    title: "Bank Lien Confirmation Required",
    description: "HDFC Bank Branch #1042 lien confirmation letter pending for Bharat College (FDR-2025-HDFC-9932).",
    createdAt: new Date(Date.now() - 60 * 60 * 1000).toISOString(),
    href: "/fdr?tab=trust-guard",
    fdrNumber: "FDR-2025-HDFC-9932",
  },
  {
    id: "notif-3",
    severity: "INFO",
    title: "Security Deposit Release Petition",
    description: "National Academy submitted refund dossier following completion of 8-year statutory tenure.",
    createdAt: new Date(Date.now() - 3 * 60 * 60 * 1000).toISOString(),
    href: "/fdr?tab=releases",
  },
];

export function NotificationDrawer({
  isOpen,
  onClose,
  alerts,
  onSelectInstrument,
}: NotificationDrawerProps) {
  if (!isOpen) return null;

  const displayAlerts = (alerts && alerts.length > 0) ? alerts : DEFAULT_ALERTS;

  const formatTimestamp = (isoDate: string) => {
    try {
      const diffMs = Date.now() - new Date(isoDate).getTime();
      const diffMins = Math.round(diffMs / (1000 * 60));
      if (diffMins < 60) return `${diffMins}m ago`;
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
      className="fixed inset-0 z-50 flex justify-end bg-black/40 backdrop-blur-xs transition-opacity duration-200"
      onClick={onClose}
    >
      <div
        className="w-full max-w-md h-full bg-white border-l border-[#E5E7EB] shadow-2xl flex flex-col animate-in slide-in-from-right duration-200"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="p-4 border-b border-[#E5E7EB] flex items-center justify-between bg-[#F8FAFC]">
          <div>
            <h3 className="text-sm font-bold text-[#111827] flex items-center gap-2">
              <span>🔔</span>
              <span>Regulatory Alerts & Notifications</span>
            </h3>
            <p className="text-[11px] text-[#64748B]">
              Live operational events, maturity deadlines, and lien compliance feeds
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="text-[#64748B] hover:text-[#111827] p-1.5 rounded-md hover:bg-[#E5E7EB] text-sm cursor-pointer"
            aria-label="Close notifications"
          >
            ✕
          </button>
        </div>

        {/* Content List */}
        <div className="flex-1 overflow-y-auto divide-y divide-[#E5E7EB] p-2">
          {displayAlerts.map((item) => {
            const isResolved = "isResolved" in item ? (item as AlertDto).isResolved : false;
            let badgeClass = "bg-blue-50 text-blue-700 border-blue-200";
            let indicatorColor = "bg-[#3B82F6]";

            if (item.severity === "CRITICAL") {
              badgeClass = "bg-rose-50 text-rose-700 border-rose-200";
              indicatorColor = "bg-[#EF4444]";
            } else if (item.severity === "WARNING") {
              badgeClass = "bg-amber-50 text-amber-700 border-amber-200";
              indicatorColor = "bg-[#F59E0B]";
            }

            return (
              <div
                key={item.id}
                className={`p-3.5 flex items-start gap-3 rounded-xl transition-colors ${
                  isResolved ? "opacity-60 bg-gray-50/50" : "hover:bg-[#F8FAFC]"
                }`}
              >
                <span className={`h-2.5 w-2.5 rounded-full mt-1 shrink-0 ${indicatorColor}`} />
                <div className="flex-1 min-w-0">
                  <div className="flex items-center justify-between gap-2 mb-1">
                    <span className={`text-[9px] font-bold px-2 py-0.5 rounded border uppercase tracking-wider font-mono ${badgeClass}`}>
                      {item.severity}
                    </span>
                    <span className="text-[10px] font-mono text-[#64748B]">
                      {formatTimestamp(item.createdAt)}
                    </span>
                  </div>

                  <h4 className="text-xs font-bold text-[#111827] leading-snug">
                    {item.title}
                  </h4>
                  <p className="text-[11px] text-[#475569] mt-1 leading-relaxed">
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
                        className="text-[11px] font-mono font-bold text-[#3758F9] hover:underline cursor-pointer"
                      >
                        Inspect {item.fdrNumber} →
                      </button>
                    )}
                    {"href" in item && (
                      <Link
                        href={(item as any).href}
                        onClick={onClose}
                        className="text-[11px] font-medium text-[#3758F9] hover:underline"
                      >
                        View Details →
                      </Link>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>

        {/* Footer */}
        <div className="p-3 border-t border-[#E5E7EB] bg-[#F8FAFC] text-center">
          <Link
            href="/fdr?tab=alerts"
            onClick={onClose}
            className="text-xs font-bold text-[#3758F9] hover:text-[#2B44C9] hover:underline"
          >
            Open All Escalations & Alerts →
          </Link>
        </div>
      </div>
    </div>
  );
}
