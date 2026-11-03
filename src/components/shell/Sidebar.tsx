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

  const renderNavGroup = (title: string, items: NavItem[]) => (
    <div key={title} className="space-y-1">
      <p className="px-3 text-[10px] font-bold uppercase tracking-wider text-[#64748B] font-mono">
        {title}
      </p>
      {items.map((item) => {
        const active = isNavActive(item);

        return (
          <Link
            key={item.id}
            href={item.href}
            onClick={onClose}
            className={`group flex items-center justify-between px-3 py-2 text-xs transition-all duration-150 ${
              active
                ? "bg-[#3758F9]/10 text-[#3758F9] font-bold border-l-4 border-[#3758F9] rounded-r-lg"
                : "text-[#475569] hover:bg-[#F8FAFC] hover:text-[#111827] rounded-r-lg font-medium"
            }`}
          >
            <div className="flex items-center gap-2.5 min-w-0">
              <NavIcon
                iconName={item.iconName}
                className={`w-4 h-4 shrink-0 transition-colors ${
                  active ? "text-[#3758F9]" : "text-[#64748B] group-hover:text-[#111827]"
                }`}
              />
              <span className="truncate">{item.name}</span>
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              {item.shortcut && (
                <kbd
                  className={`hidden sm:inline-block px-1.5 py-0.2 text-[9px] font-mono rounded border transition-colors ${
                    active
                      ? "bg-white text-[#3758F9] border-[#3758F9]/30 font-bold"
                      : "bg-[#F8FAFC] text-[#94A3B8] border-[#E2E8F0]"
                  }`}
                >
                  {item.shortcut}
                </kbd>
              )}

              {item.badge && (
                <span
                  className={`text-[9px] font-mono px-1.5 py-0.5 rounded font-bold ${
                    active
                      ? "bg-[#3758F9] text-white"
                      : item.badgeVariant === "brand"
                      ? "bg-[#3758F9]/10 text-[#3758F9] border border-[#3758F9]/20"
                      : item.badgeVariant === "amber"
                      ? "bg-[#F59E0B]/10 text-[#F59E0B] border border-[#F59E0B]/20"
                      : item.badgeVariant === "rose"
                      ? "bg-[#EF4444]/10 text-[#EF4444] border border-[#EF4444]/20"
                      : item.badgeVariant === "emerald"
                      ? "bg-[#10B981]/10 text-[#10B981] border border-[#10B981]/20"
                      : "bg-[#F1F5F9] text-[#64748B] border border-[#E2E8F0]"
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

  const sidebarContent = (
    <div className="flex flex-col h-full bg-white text-[#111827] border-r border-[#E5E7EB]">
      {/* Brand Header */}
      <div className="p-4 border-b border-[#E5E7EB] bg-white">
        <div className="flex items-center justify-between">
          <Link href="/fdr" className="flex items-center gap-2.5 min-w-0" onClick={onClose}>
            <div className="w-8 h-8 rounded-lg bg-[#3758F9] text-white flex items-center justify-center font-black text-xs shadow-xs shrink-0">
              FG
            </div>
            <div className="min-w-0">
              <h1 className="text-sm font-bold tracking-tight text-[#111827] flex items-center gap-1.5 truncate">
                <span>FDR Guardian AI</span>
              </h1>
              <p className="text-[10px] text-[#64748B] font-mono truncate">
                SIH26265 Scrutiny Console
              </p>
            </div>
          </Link>

          {onClose && (
            <button
              type="button"
              onClick={onClose}
              className="lg:hidden text-[#64748B] hover:text-[#111827] p-1.5 text-base cursor-pointer rounded-md hover:bg-[#F8FAFC]"
              aria-label="Close navigation"
            >
              ✕
            </button>
          )}
        </div>

        {/* Live Regulatory Node Status Tag */}
        <div className="mt-3 flex items-center justify-between px-2.5 py-1.5 rounded-lg bg-[#F8FAFC] border border-[#E5E7EB] text-[10px] font-mono text-[#64748B]">
          <span className="flex items-center gap-1.5">
            <span className="h-2 w-2 rounded-full bg-[#10B981] animate-pulse" />
            <span className="font-semibold text-[#111827]">REGULATORY NODE</span>
          </span>
          <span className="text-[#3758F9] font-bold text-[9px] px-1.5 py-0.5 rounded bg-[#3758F9]/10 border border-[#3758F9]/20">
            ACTIVE
          </span>
        </div>
      </div>

      {/* Navigation Scrollable Body */}
      <nav className="flex-1 overflow-y-auto p-3 space-y-5" aria-label="Main Scrutiny Navigation">
        {NAV_SECTIONS.map((sec) => renderNavGroup(sec.title, sec.items))}
      </nav>

      {/* TailGrids File Manager Storage / Quota Mini-Widget & Officer Persona Switcher */}
      <div className="p-3 border-t border-[#E5E7EB] bg-[#F8FAFC] space-y-2.5">
        {/* Storage / Portfolio Capacity Mini-Widget */}
        <div className="p-2.5 rounded-lg bg-white border border-[#E5E7EB] shadow-2xs space-y-1.5">
          <div className="flex items-center justify-between text-[11px] font-mono">
            <span className="text-[#64748B] font-medium">Lien Endorsement</span>
            <span className="text-[#10B981] font-bold">
              {portfolioMetrics?.lienConfirmationRate ?? 83}% Verified
            </span>
          </div>
          <div className="w-full h-1.5 bg-[#E5E7EB] rounded-full overflow-hidden">
            <div
              className="bg-[#10B981] h-full rounded-full transition-all duration-300"
              style={{ width: `${portfolioMetrics?.lienConfirmationRate ?? 83}%` }}
            />
          </div>
          <div className="flex items-center justify-between text-[10px] font-mono text-[#64748B]">
            <span>
              {portfolioMetrics?.totalPledgedCapital
                ? `₹${(portfolioMetrics.totalPledgedCapital / 10000000).toFixed(2)} Cr Pledged`
                : "₹12.85 Cr Pledged"}
            </span>
            <span className="text-[#3758F9] font-semibold">
              {portfolioMetrics?.activeInstrumentCount ?? 14} FDRs
            </span>
          </div>
        </div>

        {/* Current Officer Role Persona Switcher */}
        <div className="flex items-center justify-between px-2.5 py-2 rounded-lg bg-white border border-[#E5E7EB] shadow-2xs">
          <div className="min-w-0 pr-2">
            <span className="text-[10px] text-[#64748B] block uppercase font-mono tracking-wider font-semibold">
              Active Scrutiny Officer
            </span>
            <p className="text-xs font-bold text-[#111827] truncate">
              {currentRole}
            </p>
          </div>
          <button
            type="button"
            onClick={() => setRoleModalOpen(true)}
            className="px-2 py-1 text-[10px] font-mono font-bold rounded bg-[#3758F9]/10 text-[#3758F9] hover:bg-[#3758F9]/20 border border-[#3758F9]/20 transition-colors shrink-0 cursor-pointer"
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
          className={`fixed inset-0 z-40 bg-black/40 backdrop-blur-xs transition-opacity duration-200 ${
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
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/40 backdrop-blur-xs">
          <div className="bg-white border border-[#E5E7EB] rounded-xl max-w-sm w-full p-5 space-y-4 shadow-xl">
            <div className="flex items-center justify-between border-b border-[#E5E7EB] pb-2">
              <h3 className="text-sm font-bold text-[#111827] font-mono">
                Select Scrutiny Officer Persona
              </h3>
              <button
                type="button"
                onClick={() => setRoleModalOpen(false)}
                className="text-[#64748B] hover:text-[#111827] cursor-pointer"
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
                      : "text-[#475569] hover:bg-[#F8FAFC] hover:text-[#111827]"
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
