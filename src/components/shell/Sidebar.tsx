"use client";

import React, { useState, useEffect } from "react";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { NAV_SECTIONS, NavItem } from "@/lib/navigation";

interface PortfolioMiniMeterProps {
  totalPledgedCapital?: number;
  activeInstrumentCount?: number;
  lienConfirmationRate?: number;
}

interface SidebarProps {
  isOpen: boolean;
  onClose?: () => void;
  currentRole: string;
  onRoleChange: (role: string) => void;
  portfolioMetrics?: PortfolioMiniMeterProps;
}

export const REGULATORY_ROLES = [
  "Regulatory Scrutiny Officer",
  "AICTE Regional Director",
  "Finance & Bank Liaison Desk",
  "Institution Nodal Officer",
  "Central Audit Inspector",
];

function getIconBadgeStyle(iconName: string, active: boolean) {
  if (active) {
    return "bg-gradient-to-tr from-blue-600 to-indigo-600 text-white shadow-xs shadow-blue-500/40 ring-1 ring-blue-400/40";
  }
  switch (iconName) {
    case "layout-dashboard":
      return "bg-blue-500/10 dark:bg-blue-500/20 text-blue-600 dark:text-blue-400 group-hover:bg-blue-600 group-hover:text-white";
    case "microscope":
      return "bg-purple-500/10 dark:bg-purple-500/20 text-purple-600 dark:text-purple-400 group-hover:bg-purple-600 group-hover:text-white";
    case "folder":
      return "bg-sky-500/10 dark:bg-sky-500/20 text-sky-600 dark:text-sky-400 group-hover:bg-sky-600 group-hover:text-white";
    case "file-diff":
      return "bg-rose-500/10 dark:bg-rose-500/20 text-rose-600 dark:text-rose-400 group-hover:bg-rose-600 group-hover:text-white";
    case "scroll":
      return "bg-indigo-500/10 dark:bg-indigo-500/20 text-indigo-600 dark:text-indigo-400 group-hover:bg-indigo-600 group-hover:text-white";
    case "file-bar-chart":
      return "bg-teal-500/10 dark:bg-teal-500/20 text-teal-600 dark:text-teal-400 group-hover:bg-teal-600 group-hover:text-white";
    case "crosshair":
      return "bg-amber-500/10 dark:bg-amber-500/20 text-amber-600 dark:text-amber-400 group-hover:bg-amber-600 group-hover:text-white";
    case "git-fork":
      return "bg-cyan-500/10 dark:bg-cyan-500/20 text-cyan-600 dark:text-cyan-400 group-hover:bg-cyan-600 group-hover:text-white";
    case "unlock":
      return "bg-emerald-500/10 dark:bg-emerald-500/20 text-emerald-600 dark:text-emerald-400 group-hover:bg-emerald-600 group-hover:text-white";
    case "shield-check":
      return "bg-violet-500/10 dark:bg-violet-500/20 text-violet-600 dark:text-violet-400 group-hover:bg-violet-600 group-hover:text-white";
    case "alert-triangle":
      return "bg-rose-500/10 dark:bg-rose-500/20 text-rose-600 dark:text-rose-400 group-hover:bg-rose-600 group-hover:text-white";
    default:
      return "bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400 group-hover:bg-slate-700 group-hover:text-white";
  }
}

function NavIcon({ iconName, className = "w-4 h-4 shrink-0" }: { iconName: string; className?: string }) {
  switch (iconName) {
    case "layout-dashboard":
      return (
        <svg className={className} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.75}>
          <path strokeLinecap="round" strokeLinejoin="round" d="M3.75 6A2.25 2.25 0 016 3.75h2.25A2.25 2.25 0 0110.5 6v2.25a2.25 2.25 0 01-2.25 2.25H6a2.25 2.25 0 01-2.25-2.25V6zM3.75 15.75A2.25 2.25 0 016 13.5h2.25a2.25 2.25 0 012.25 2.25V18a2.25 2.25 0 01-2.25 2.25H6A2.25 2.25 0 013.75 18v-2.25zM13.5 6a2.25 2.25 0 012.25-2.25H18A2.25 2.25 0 0120.25 6v2.25A2.25 2.25 0 0118 10.5h-2.25a2.25 2.25 0 01-2.25-2.25V6zM13.5 15.75a2.25 2.25 0 012.25-2.25H18a2.25 2.25 0 012.25 2.25V18A2.25 2.25 0 0118 20.25h-2.25A2.25 2.25 0 0113.5 18v-2.25z" />
        </svg>
      );
    case "microscope":
      return (
        <svg className={className} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.75}>
          <path strokeLinecap="round" strokeLinejoin="round" d="M9.75 3.104v5.714a2.25 2.25 0 01-.659 1.591L5 14.5M9.75 3.104c-.251.023-.501.05-.75.082m.75-.082a24.301 24.301 0 014.5 0m0 0v5.714c0 .597.237 1.17.659 1.591L19.8 15.3M14.25 3.104c.251.023.501.05.75.082M19.8 15.3l-1.57.393A9.065 9.065 0 0112 15a9.065 9.065 0 01-6.23-.693L5 14.5m14.8.8l1.402 1.402c1.232 1.232.65 3.318-1.067 3.611A48.309 48.309 0 0112 21c-2.773 0-5.491-.235-8.135-.687-1.718-.293-2.3-2.379-1.067-3.61L5 14.5" />
        </svg>
      );
    case "folder":
      return (
        <svg className={className} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.75}>
          <path strokeLinecap="round" strokeLinejoin="round" d="M2.25 12.75V12A2.25 2.25 0 014.5 9.75h15A2.25 2.25 0 0121.75 12v.75m-8.69-6.44l-2.12-2.12a1.5 1.5 0 00-1.061-.44H4.5A2.25 2.25 0 002.25 6v12a2.25 2.25 0 002.25 2.25h15A2.25 2.25 0 0021.75 18V9a2.25 2.25 0 00-2.25-2.25h-5.379a1.5 1.5 0 01-1.06-.44z" />
        </svg>
      );
    case "file-diff":
      return (
        <svg className={className} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.75}>
          <path strokeLinecap="round" strokeLinejoin="round" d="M19.5 14.25v-2.625a3.375 3.375 0 00-3.375-3.375h-1.5A1.125 1.125 0 0113.5 7.125v-1.5a3.375 3.375 0 00-3.375-3.375H8.25m0 12.75h7.5m-7.5 3H12M10.5 2.25H5.625c-.621 0-1.125.504-1.125 1.125v17.25c0 .621.504 1.125 1.125 1.125h12.75c.621 0 1.125-.504 1.125-1.125V11.25a9 9 0 00-9-9z" />
        </svg>
      );
    case "scroll":
      return (
        <svg className={className} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.75}>
          <path strokeLinecap="round" strokeLinejoin="round" d="M9 12h3.75M9 15h3.75M9 18h3.75m3 .75H18a2.25 2.25 0 002.25-2.25V6.108c0-1.135-.845-2.098-1.976-2.192a48.424 48.424 0 00-1.123-.08m-5.801 0c-.065.21-.1.433-.1.664 0 .414.336.75.75.75h4.5a.75.75 0 00.75-.75 2.25 2.25 0 00-.1-.664m-5.8 0A2.251 2.251 0 0113.5 2.25H15c1.012 0 1.867.668 2.15 1.586m-5.8 0c-.376.023-.75.05-1.124.08C9.095 4.01 8.25 4.973 8.25 6.108V8.25m0 0H4.875c-.621 0-1.125.504-1.125 1.125v11.25c0 .621.504 1.125 1.125 1.125h9.75c.621 0 1.125-.504 1.125-1.125V9.375c0-.621-.504-1.125-1.125-1.125H8.25zM6.75 12h.008v.008H6.75V12zm0 3h.008v.008H6.75V15zm0 3h.008v.008H6.75V18z" />
        </svg>
      );
    case "file-bar-chart":
      return (
        <svg className={className} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.75}>
          <path strokeLinecap="round" strokeLinejoin="round" d="M3 13.125C3 12.504 3.504 12 4.125 12h2.25c.621 0 1.125.504 1.125 1.125v6.75C7.5 20.496 6.996 21 6.375 21h-2.25A1.125 1.125 0 013 19.875v-6.75zM9.75 8.625c0-.621.504-1.125 1.125-1.125h2.25c.621 0 1.125.504 1.125 1.125v11.25c0 .621-.504 1.125-1.125 1.125h-2.25a1.125 1.125 0 01-1.125-1.125V8.625zM16.5 4.125c0-.621.504-1.125 1.125-1.125h2.25C20.496 3 21 3.504 21 4.125v15.75c0 .621-.504 1.125-1.125 1.125h-2.25a1.125 1.125 0 01-1.125-1.125V4.125z" />
        </svg>
      );
    case "crosshair":
      return (
        <svg className={className} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.75}>
          <circle cx="12" cy="12" r="8" />
          <path strokeLinecap="round" strokeLinejoin="round" d="M12 2v4m0 12v4M2 12h4m12 0h4" />
        </svg>
      );
    case "git-fork":
      return (
        <svg className={className} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.75}>
          <circle cx="6" cy="6" r="3" />
          <circle cx="18" cy="6" r="3" />
          <circle cx="12" cy="18" r="3" />
          <path strokeLinecap="round" strokeLinejoin="round" d="M6 9v1a3 3 0 003 3h6a3 3 0 003-3V9m-6 4v2" />
        </svg>
      );
    case "unlock":
      return (
        <svg className={className} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.75}>
          <path strokeLinecap="round" strokeLinejoin="round" d="M13.5 10.5V6.75a4.5 4.5 0 119 0v3.75M3.75 21.75h10.5a2.25 2.25 0 002.25-2.25v-6.75a2.25 2.25 0 00-2.25-2.25H3.75a2.25 2.25 0 00-2.25 2.25v6.75a2.25 2.25 0 002.25 2.25z" />
        </svg>
      );
    case "shield-check":
      return (
        <svg className={className} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.75}>
          <path strokeLinecap="round" strokeLinejoin="round" d="M9 12.75L11.25 15 15 9.75m-3-7.036A11.959 11.959 0 013.598 6 11.99 11.99 0 003 9.749c0 5.592 3.824 10.29 9 11.623 5.176-1.332 9-6.03 9-11.622 0-1.31-.21-2.571-.598-3.751h-.152c-3.196 0-6.1-1.248-8.25-3.285z" />
        </svg>
      );
    case "alert-triangle":
      return (
        <svg className={className} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.75}>
          <path strokeLinecap="round" strokeLinejoin="round" d="M12 9v3.75m-9.303 3.376c-.866 1.5.217 3.374 1.948 3.374h14.71c1.73 0 2.813-1.874 1.948-3.374L13.949 3.378c-.866-1.5-3.032-1.5-3.898 0L2.697 16.126zM12 15.75h.007v.008H12v-.008z" />
        </svg>
      );
    default:
      return (
        <svg className={className} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.75}>
          <circle cx="12" cy="12" r="3" />
        </svg>
      );
  }
}

export function Sidebar({
  isOpen,
  onClose,
  currentRole,
  onRoleChange,
  portfolioMetrics,
}: SidebarProps) {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const currentTab = searchParams.get("tab") || "overview";
  const [roleModalOpen, setRoleModalOpen] = useState(false);

  // Body scroll lock on mobile when drawer is open
  useEffect(() => {
    if (isOpen) {
      document.body.style.overflow = "hidden";
    } else {
      document.body.style.overflow = "";
    }
    return () => {
      document.body.style.overflow = "";
    };
  }, [isOpen]);

  // Escape key listener to close drawer on mobile
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && isOpen && onClose) {
        onClose();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isOpen, onClose]);

  const isNavActive = (item: NavItem) => {
    if (pathname === "/fdr") {
      if ((item.href === "/fdr" || item.href === "/fdr?tab=overview") && (!searchParams.get("tab") || searchParams.get("tab") === "overview")) {
        return true;
      }
      const itemTab = item.tabKey || (item.href.includes("?tab=") ? item.href.split("?tab=")[1] : "");
      return currentTab === itemTab;
    }
    return pathname === item.href;
  };

  const renderNavGroup = (title: string, items: NavItem[]) => {
    let sectionDot = "bg-blue-500 shadow-blue-500/50";
    if (title.includes("Compliance") || title.includes("Verification")) {
      sectionDot = "bg-purple-500 shadow-purple-500/50";
    } else if (title.includes("Maturity") || title.includes("Release")) {
      sectionDot = "bg-emerald-500 shadow-emerald-500/50";
    }

    return (
      <div key={title} className="space-y-1.5">
        <div className="px-3 flex items-center justify-between text-[10px] font-bold uppercase tracking-wider font-mono">
          <span className="flex items-center gap-1.5 text-slate-500 dark:text-slate-400">
            <span className={`w-1.5 h-1.5 rounded-full shadow-xs ${sectionDot}`} />
            {title}
          </span>
        </div>
        {items.map((item) => {
          const active = isNavActive(item);

          return (
            <Link
              key={item.id}
              href={item.href}
              onClick={onClose}
              className={`group flex items-center justify-between px-3 py-2 text-xs transition-all duration-200 ${
                active
                  ? "bg-gradient-to-r from-blue-500/15 via-indigo-500/10 to-transparent dark:from-blue-600/25 dark:via-indigo-600/15 dark:to-transparent text-[#2563EB] dark:text-blue-400 font-bold border-l-4 border-[#3758F9] rounded-r-xl shadow-2xs"
                  : "text-slate-700 dark:text-slate-300 hover:bg-gradient-to-r hover:from-slate-100 hover:to-white dark:hover:from-slate-800/80 dark:hover:to-slate-800/40 hover:text-slate-900 dark:hover:text-white rounded-r-xl font-medium hover:translate-x-0.5"
              }`}
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <div className={`p-1 rounded-lg transition-all ${getIconBadgeStyle(item.iconName, active)}`}>
                  <NavIcon iconName={item.iconName} className="w-3.5 h-3.5 shrink-0" />
                </div>
                <span className="truncate">{item.name}</span>
              </div>

              <div className="flex items-center gap-1.5 shrink-0">
                {item.shortcut && (
                  <kbd
                    className={`hidden sm:inline-block px-1.5 py-0.2 text-[9px] font-mono rounded border transition-colors ${
                      active
                        ? "bg-white dark:bg-slate-800 text-[#3758F9] dark:text-blue-400 border-[#3758F9]/40 dark:border-blue-500/40 font-bold shadow-2xs"
                        : "bg-slate-50 dark:bg-slate-800/80 text-slate-400 dark:text-slate-500 border-slate-200 dark:border-slate-700"
                    }`}
                  >
                    {item.shortcut}
                  </kbd>
                )}

                {item.badge && (
                  <span
                    className={`text-[9px] font-mono px-1.5 py-0.5 rounded font-bold shadow-2xs ${
                      active
                        ? "bg-gradient-to-r from-blue-600 to-indigo-600 text-white"
                        : item.badgeVariant === "brand"
                        ? "bg-blue-500/10 dark:bg-blue-500/20 text-blue-700 dark:text-blue-300 border border-blue-300 dark:border-blue-500/40"
                        : item.badgeVariant === "amber"
                        ? "bg-amber-500/10 dark:bg-amber-500/20 text-amber-700 dark:text-amber-300 border border-amber-300 dark:border-amber-500/40"
                        : item.badgeVariant === "rose"
                        ? "bg-rose-500/10 dark:bg-rose-500/20 text-rose-700 dark:text-rose-300 border border-rose-300 dark:border-rose-500/40"
                        : item.badgeVariant === "emerald"
                        ? "bg-emerald-500/10 dark:bg-emerald-500/20 text-emerald-700 dark:text-emerald-300 border border-emerald-300 dark:border-emerald-500/40"
                        : "bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700"
                    }`}
                  >
                    {item.badge}
                  </span>
                )}
              </div>
            </Link>
          );
        })}
      </div>
    );
  };

  const sidebarContent = (
    <div className="flex flex-col h-full bg-white dark:bg-[#0B0F19] text-[#111827] dark:text-[#F8FAFC] border-r border-[#E5E7EB] dark:border-slate-800 transition-colors">
      {/* Brand Header */}
      <div className="p-4 border-b border-[#E5E7EB] dark:border-slate-800 bg-gradient-to-b from-slate-50/60 dark:from-slate-900/60 to-white dark:to-[#0B0F19]">
        <div className="flex items-center justify-between">
          <Link href="/fdr" className="flex items-center gap-2.5 min-w-0" onClick={onClose}>
            <div className="w-9 h-9 rounded-xl bg-gradient-to-tr from-[#1E40AF] via-[#3758F9] to-[#7C3AED] text-white flex items-center justify-center font-black text-xs shadow-md shadow-blue-500/30 shrink-0 ring-2 ring-blue-500/30">
              FG
            </div>
            <div className="min-w-0">
              <h1 className="text-sm font-extrabold tracking-tight text-slate-900 dark:text-white flex items-center gap-1.5 truncate">
                <span>FDR Guardian AI</span>
                <span className="w-2 h-2 rounded-full bg-emerald-500 ring-2 ring-emerald-200 dark:ring-emerald-900 animate-pulse shrink-0 shadow-xs shadow-emerald-500/50" />
              </h1>
              <p className="text-[10px] text-blue-700 dark:text-blue-400 font-mono truncate font-semibold">
                AICTE Scrutiny Console
              </p>
            </div>
          </Link>

          {onClose && (
            <button
              type="button"
              onClick={onClose}
              className="lg:hidden text-[#64748B] hover:text-[#111827] dark:hover:text-white p-1.5 text-base cursor-pointer rounded-md hover:bg-[#F8FAFC] dark:hover:bg-slate-800"
              aria-label="Close navigation"
            >
              ✕
            </button>
          )}
        </div>

        {/* Live Regulatory Node Status Tag */}
        <div className="mt-3 flex items-center justify-between px-2.5 py-1.5 rounded-lg bg-gradient-to-r from-emerald-500/10 via-teal-500/10 to-blue-500/10 dark:from-emerald-950/40 dark:via-teal-950/30 dark:to-blue-950/40 border border-emerald-300/60 dark:border-emerald-700/60 text-[10px] font-mono">
          <span className="flex items-center gap-1.5 text-emerald-800 dark:text-emerald-300 font-bold">
            <span className="h-2 w-2 rounded-full bg-emerald-500 animate-pulse shadow-xs shadow-emerald-500/50" />
            <span>REGULATORY NODE</span>
          </span>
          <span className="text-blue-700 dark:text-blue-300 font-extrabold text-[9px] px-2 py-0.5 rounded-full bg-white dark:bg-slate-800 border border-blue-200 dark:border-blue-700/60 shadow-2xs">
            LIVE 24/7
          </span>
        </div>
      </div>

      {/* Navigation Scrollable Body */}
      <nav className="flex-1 overflow-y-auto p-3 space-y-5" aria-label="Main Scrutiny Navigation">
        {NAV_SECTIONS.map((sec) => renderNavGroup(sec.title, sec.items))}
      </nav>

      {/* TailGrids File Manager Storage / Quota Mini-Widget & Officer Persona Switcher */}
      <div className="p-3 border-t border-[#E5E7EB] dark:border-slate-800 bg-gradient-to-b from-white dark:from-[#0B0F19] to-slate-50/80 dark:to-slate-900/80 space-y-2.5">
        {/* Storage / Portfolio Capacity Mini-Widget */}
        <div className="p-3 rounded-xl bg-gradient-to-br from-white via-emerald-50/30 to-teal-50/20 dark:from-slate-900/90 dark:via-emerald-950/20 dark:to-slate-900/90 border border-emerald-200/80 dark:border-emerald-800/60 shadow-xs space-y-2">
          <div className="flex items-center justify-between text-[11px] font-mono">
            <span className="text-slate-600 dark:text-slate-400 font-semibold flex items-center gap-1.5">
              <span className="w-2 h-2 rounded-full bg-emerald-500 shadow-xs shadow-emerald-500/50" />
              Lien Endorsement
            </span>
            <span className="text-emerald-700 dark:text-emerald-300 font-extrabold bg-emerald-100/80 dark:bg-emerald-900/40 px-2 py-0.5 rounded-full text-[10px] border border-emerald-300/50 dark:border-emerald-700/60">
              {portfolioMetrics?.lienConfirmationRate ?? 83}% Verified
            </span>
          </div>
          <div className="w-full h-2 bg-slate-100 dark:bg-slate-800 rounded-full overflow-hidden p-0.5 border border-slate-200/80 dark:border-slate-700/60">
            <div
              className="bg-gradient-to-r from-emerald-500 via-teal-400 to-emerald-500 h-full rounded-full transition-all duration-500 shadow-xs shadow-emerald-500/50"
              style={{ width: `${portfolioMetrics?.lienConfirmationRate ?? 83}%` }}
            />
          </div>
          <div className="flex items-center justify-between text-[10px] font-mono font-bold">
            <span className="text-slate-800 dark:text-slate-200">
              {portfolioMetrics?.totalPledgedCapital
                ? `₹${(portfolioMetrics.totalPledgedCapital / 10000000).toFixed(2)} Cr Pledged`
                : "₹12.85 Cr Pledged"}
            </span>
            <span className="text-blue-700 dark:text-blue-400 bg-blue-50 dark:bg-blue-950/40 px-1.5 py-0.5 rounded border border-blue-200 dark:border-blue-800/60">
              {portfolioMetrics?.activeInstrumentCount ?? 14} FDRs
            </span>
          </div>
        </div>

        {/* Current Officer Role Persona Switcher */}
        <div className="flex items-center justify-between px-3 py-2.5 rounded-xl bg-gradient-to-r from-white via-blue-50/30 to-white dark:from-slate-900/90 dark:via-blue-950/20 dark:to-slate-900/90 border border-blue-200/80 dark:border-blue-800/60 shadow-xs">
          <div className="min-w-0 pr-2">
            <span className="text-[10px] text-blue-700 dark:text-blue-400 block uppercase font-mono tracking-wider font-bold">
              Active Scrutiny Officer
            </span>
            <p className="text-xs font-extrabold text-slate-900 dark:text-white truncate">
              {currentRole}
            </p>
          </div>
          <button
            type="button"
            onClick={() => setRoleModalOpen(true)}
            className="px-2.5 py-1 text-[10px] font-mono font-bold rounded-lg bg-gradient-to-r from-blue-600 to-indigo-600 text-white hover:from-blue-700 hover:to-indigo-700 shadow-xs shadow-blue-500/25 transition-all shrink-0 cursor-pointer"
          >
            Switch
          </button>
        </div>
      </div>
    </div>
  );

  return (
    <>
      {/* Desktop Persistent Sidebar (Fixed width exactly 272px on >= 1024px) */}
      <aside className="hidden lg:flex lg:flex-col lg:fixed lg:inset-y-0 lg:left-0 lg:w-[272px] z-30">
        {sidebarContent}
      </aside>

      {/* Mobile / Tablet Off-Canvas Drawer (< 1024px) */}
      <div className="lg:hidden">
        {/* Backdrop overlay */}
        <div
          className={`fixed inset-0 z-40 bg-black/50 backdrop-blur-xs transition-opacity duration-200 ${
            isOpen ? "opacity-100 pointer-events-auto" : "opacity-0 pointer-events-none"
          }`}
          onClick={onClose}
          aria-hidden="true"
        />

        {/* Off-canvas slide-out container */}
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Main Navigation"
          className={`fixed inset-y-0 left-0 w-[272px] z-50 transform transition-transform duration-200 ease-in-out shadow-2xl ${
            isOpen ? "translate-x-0" : "-translate-x-full"
          }`}
        >
          {sidebarContent}
        </div>
      </div>

      {/* Role Selection Modal */}
      {roleModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs">
          <div className="bg-white dark:bg-slate-900 border border-[#E5E7EB] dark:border-slate-800 rounded-xl max-w-sm w-full p-5 space-y-4 shadow-2xl">
            <div className="flex items-center justify-between border-b border-[#E5E7EB] dark:border-slate-800 pb-2">
              <h3 className="text-sm font-bold text-[#111827] dark:text-white font-mono">
                Select Scrutiny Officer Persona
              </h3>
              <button
                type="button"
                onClick={() => setRoleModalOpen(false)}
                className="text-[#64748B] hover:text-[#111827] dark:hover:text-white cursor-pointer"
              >
                ✕
              </button>
            </div>
            <div className="space-y-1.5">
              {REGULATORY_ROLES.map((role) => (
                <button
                  key={role}
                  type="button"
                  onClick={() => {
                    onRoleChange(role);
                    setRoleModalOpen(false);
                  }}
                  className={`w-full text-left px-3 py-2 rounded-lg text-xs font-mono transition-colors cursor-pointer ${
                    currentRole === role
                      ? "bg-[#3758F9] text-white font-bold"
                      : "text-[#475569] dark:text-slate-300 hover:bg-[#F8FAFC] dark:hover:bg-slate-800 hover:text-[#111827] dark:hover:text-white"
                  }`}
                >
                  {role}
                </button>
              ))}
            </div>
          </div>
        </div>
      )}
    </>
  );
}
