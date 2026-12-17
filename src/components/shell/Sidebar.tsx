"use client";

import React, { useState, useEffect } from "react";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { NAV_SECTIONS, NavItem, isRouteActive } from "@/lib/navigation";
import {
  DynamicIcon,
  ChevronLeft,
  ChevronRight,
  ShieldCheck,
  User,
  X,
} from "@/components/ui/icons";
import { Tooltip } from "@/components/ui/Tooltip";
import { cn } from "@/lib/utils";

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
  isCollapsed?: boolean;
  onToggleCollapse?: () => void;
}

export const REGULATORY_ROLES = [
  "Regulatory Scrutiny Officer",
  "AICTE Regional Director",
  "Finance & Bank Liaison Desk",
  "Institution Nodal Officer",
  "Central Audit Inspector",
];

export function Sidebar({
  isOpen,
  onClose,
  currentRole,
  onRoleChange,
  portfolioMetrics,
  isCollapsed = false,
  onToggleCollapse,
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
      if (
        (item.href === "/fdr" || item.href === "/fdr?tab=overview") &&
        (!searchParams.get("tab") || searchParams.get("tab") === "overview")
      ) {
        return true;
      }
      const itemTab =
        item.tabKey || (item.href.includes("?tab=") ? item.href.split("?tab=")[1] : "");
      return currentTab === itemTab;
    }
    return pathname === item.href;
  };

  const renderNavGroup = (title: string, items: NavItem[]) => {
    let sectionDot = "bg-blue-600 dark:bg-[#538BFF]";
    if (title.includes("Compliance") || title.includes("Verification")) {
      sectionDot = "bg-purple-600 dark:bg-[#B59AFF]";
    } else if (title.includes("Maturity") || title.includes("Release")) {
      sectionDot = "bg-emerald-600 dark:bg-[#36C995]";
    }

    return (
      <div key={title} className="space-y-1">
        {!isCollapsed && (
          <div className="px-3 pb-0.5 flex items-center justify-between text-[10px] font-semibold uppercase tracking-wider font-sans">
            <span className="flex items-center gap-1.5 text-slate-500 dark:text-[#91A4BE]">
              <span className={cn("w-1.5 h-1.5 rounded-full", sectionDot)} />
              {title}
            </span>
          </div>
        )}
        {items.map((item) => {
          const active = isRouteActive(item, pathname, currentTab);

          const navButton = (
            <Link
              key={item.id}
              href={item.href}
              onClick={onClose}
              aria-current={active ? "page" : undefined}
              className={cn(
                "group flex items-center transition-colors duration-150 select-none border-l-2",
                isCollapsed
                  ? "justify-center p-2 rounded-lg my-1 border-transparent"
                  : "justify-between px-3 py-2 text-[13px] rounded-r-lg",
                active
                  ? "bg-blue-50 dark:bg-[#142136] text-blue-800 dark:text-[#F0F5FF] font-semibold border-blue-700 dark:border-[#538BFF]"
                  : "border-transparent text-slate-700 dark:text-[#A5B5CA] hover:bg-slate-100 dark:hover:bg-[#101A2B] hover:text-slate-900 dark:hover:text-[#F0F5FF] font-medium"
              )}
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <DynamicIcon
                  name={item.iconName}
                  size={16}
                  className={cn(
                    "shrink-0 transition-colors",
                    active
                      ? "text-blue-700 dark:text-[#538BFF]"
                      : "text-slate-500 dark:text-[#91A4BE] group-hover:text-slate-800 dark:group-hover:text-[#F0F5FF]"
                  )}
                />
                {!isCollapsed && <span className="truncate">{item.name}</span>}
              </div>

              {!isCollapsed && item.shortcut && (
                <kbd
                  className={cn(
                    "hidden sm:inline-block px-1.5 py-0.5 text-[10px] font-mono rounded border transition-colors shrink-0",
                    active
                      ? "bg-white dark:bg-[#0B1423] text-blue-700 dark:text-[#8FB4FF] border-blue-200 dark:border-[#538BFF]/40"
                      : "bg-slate-50 dark:bg-[#0B1423] text-slate-400 dark:text-[#91A4BE]/70 border-slate-200 dark:border-[#26364C]"
                  )}
                >
                  {item.shortcut}
                </kbd>
              )}
            </Link>
          );

          if (isCollapsed) {
            return (
              <Tooltip key={item.id} content={item.name} position="right">
                {navButton}
              </Tooltip>
            );
          }

          return navButton;
        })}
      </div>
    );
  };

  const sidebarContent = (
    <div
      className={cn(
        "flex flex-col h-full bg-white dark:bg-[#0D1728] text-slate-900 dark:text-[#F0F5FF] border-r border-slate-200 dark:border-[#26364C] transition-all duration-200",
        isCollapsed ? "w-[72px]" : "w-[272px]"
      )}
    >
      {/* Brand Header */}
      <div className="p-3.5 border-b border-slate-200 dark:border-[#26364C] bg-slate-50/50 dark:bg-[#0B1423]">
        <div className="flex items-center justify-between">
          <Link href="/fdr" className="flex items-center gap-2.5 min-w-0" onClick={onClose}>
            <div className="w-9 h-9 rounded-xl bg-blue-700 dark:bg-[#142136] text-white dark:text-[#538BFF] flex items-center justify-center font-bold text-xs shrink-0 border border-blue-600/30 dark:border-[#538BFF]/35">
              FG
            </div>
            {!isCollapsed && (
              <div className="min-w-0">
                <h1 className="text-sm font-bold tracking-tight text-slate-900 dark:text-[#F0F5FF] flex items-center gap-1.5 truncate">
                  <span>FDR Guardian AI</span>
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 dark:bg-[#36C995] shrink-0" />
                </h1>
                <p className="text-[11px] text-blue-700 dark:text-[#23B8C8] font-sans truncate font-medium">
                  AICTE Scrutiny Console
                </p>
              </div>
            )}
          </Link>

          {onClose && (
            <button
              type="button"
              onClick={onClose}
              className="lg:hidden text-slate-500 dark:text-[#91A4BE] hover:text-slate-900 dark:hover:text-[#F0F5FF] p-1 rounded-md hover:bg-slate-100 dark:hover:bg-[#142136]"
              aria-label="Close navigation"
            >
              <X className="w-5 h-5" />
            </button>
          )}
        </div>

        {/* Regulatory Node Status Tag */}
        {!isCollapsed && (
          <div className="mt-3 flex items-center justify-between px-2.5 py-1.5 rounded-lg bg-slate-100 dark:bg-[#101A2B] border border-slate-200 dark:border-[#26364C] text-[11px] font-sans">
            <span className="flex items-center gap-1.5 text-slate-700 dark:text-[#A5B5CA] font-medium">
              <span className="h-1.5 w-1.5 rounded-full bg-emerald-600 dark:bg-[#36C995] shrink-0" />
              <span>AICTE Regulatory Node</span>
            </span>
            <span className="text-slate-500 dark:text-[#91A4BE] font-mono text-[10px]">
              SIH26265
            </span>
          </div>
        )}
      </div>

      {/* Navigation Scrollable Body */}
      <nav
        id="main-sidebar-nav"
        className="flex-1 overflow-y-auto p-2.5 space-y-4"
        aria-label="Main Scrutiny Navigation"
      >
        {NAV_SECTIONS.map((sec) => renderNavGroup(sec.title, sec.items))}
      </nav>

      {/* Footer Area: Quota Widget, Officer Persona & Collapse Toggle */}
      <div className="p-2.5 border-t border-slate-200 dark:border-[#26364C] bg-slate-50/50 dark:bg-[#0B1423] space-y-2">
        {/* Storage / Portfolio Capacity Mini-Widget (Full View Only) */}
        {!isCollapsed && (
          <div className="p-2.5 rounded-xl bg-white dark:bg-[#101A2B] border border-slate-200 dark:border-[#26364C] space-y-1.5">
            <div className="flex items-center justify-between text-[11px] font-sans">
              <span className="text-slate-600 dark:text-[#A5B5CA] font-medium flex items-center gap-1.5" title="Bank lien endorsement status recorded in central regulatory ledger">
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 dark:bg-[#36C995]" />
                Ledger Lien Marked
              </span>
              <span className="text-emerald-800 dark:text-[#36C995] font-semibold text-[11px] tabular-nums">
                {portfolioMetrics?.lienConfirmationRate ?? 0}% Marked
              </span>
            </div>
            <div className="w-full h-1.5 bg-slate-100 dark:bg-[#142136] rounded-full overflow-hidden">
              <div
                className="bg-emerald-600 dark:bg-[#36C995] h-full rounded-full transition-all duration-300"
                style={{ width: `${portfolioMetrics?.lienConfirmationRate ?? 0}%` }}
              />
            </div>
            <div className="flex items-center justify-between text-[11px] font-sans font-semibold tabular-nums">
              <span className="text-slate-800 dark:text-[#F0F5FF]">
                {portfolioMetrics?.totalPledgedCapital !== undefined && portfolioMetrics?.totalPledgedCapital !== null
                  ? `₹${(portfolioMetrics.totalPledgedCapital / 10000000).toFixed(2)} Cr`
                  : "₹0.00 Cr"}
              </span>
              <span className="text-blue-700 dark:text-[#538BFF]">
                {portfolioMetrics?.activeInstrumentCount ?? 0} Active FDRs
              </span>
            </div>
          </div>
        )}

        {/* Current Officer Role Persona Switcher */}
        {!isCollapsed ? (
          <div className="flex items-center justify-between px-2.5 py-2 rounded-xl bg-white dark:bg-[#101A2B] border border-slate-200 dark:border-[#26364C]">
            <div className="min-w-0 pr-2">
              <span className="text-[10px] text-blue-700 dark:text-[#91A4BE] block uppercase font-sans tracking-wider font-semibold">
                Active Officer
              </span>
              <p className="text-xs font-semibold text-slate-900 dark:text-[#F0F5FF] truncate">
                {currentRole}
              </p>
            </div>
            <button
              type="button"
              onClick={() => setRoleModalOpen(true)}
              className="px-2.5 py-1 text-[11px] font-sans font-semibold rounded-md bg-blue-700 dark:bg-[#142136] text-white dark:text-[#8FB4FF] border border-transparent dark:border-[#26364C] hover:bg-blue-800 dark:hover:bg-[#1B2C47] transition-colors shrink-0 cursor-pointer"
            >
              Switch
            </button>
          </div>
        ) : (
          <div className="flex justify-center">
            <Tooltip content={`Active: ${currentRole} (Click to switch)`} position="right">
              <button
                type="button"
                onClick={() => setRoleModalOpen(true)}
                className="p-2 rounded-lg bg-blue-50 dark:bg-[#142136] text-blue-700 dark:text-[#538BFF] border border-transparent dark:border-[#26364C] hover:bg-blue-100 dark:hover:bg-[#1B2C47] cursor-pointer"
                aria-label="Switch Officer Role"
              >
                <User className="w-4 h-4" />
              </button>
            </Tooltip>
          </div>
        )}

        {/* Desktop Collapse / Expand Toggle Button */}
        {onToggleCollapse && (
          <div className="hidden lg:flex justify-end pt-1">
            <button
              type="button"
              onClick={onToggleCollapse}
              aria-expanded={!isCollapsed}
              aria-controls="main-sidebar-nav"
              aria-label={isCollapsed ? "Expand sidebar (272px)" : "Collapse sidebar (72px)"}
              className="w-full flex items-center justify-center gap-1.5 py-1.5 px-2 text-xs font-sans text-slate-500 hover:text-slate-800 dark:text-[#91A4BE] dark:hover:text-[#F0F5FF] hover:bg-slate-100 dark:hover:bg-[#142136] rounded-lg transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#538BFF]"
            >
              {isCollapsed ? (
                <ChevronRight className="w-4 h-4" />
              ) : (
                <>
                  <ChevronLeft className="w-4 h-4" />
                  <span className="text-[11px]">Collapse Sidebar</span>
                </>
              )}
            </button>
          </div>
        )}
      </div>
    </div>
  );

  return (
    <>
      {/* Desktop Persistent Sidebar */}
      <aside
        className={cn(
          "hidden lg:flex lg:flex-col lg:fixed lg:inset-y-0 lg:left-0 z-30 transition-all duration-200",
          isCollapsed ? "lg:w-[72px]" : "lg:w-[272px]"
        )}
      >
        {sidebarContent}
      </aside>

      {/* Mobile / Tablet Off-Canvas Drawer (< 1024px) */}
      <div className="lg:hidden">
        {/* Backdrop overlay */}
        <div
          className={cn(
            "fixed inset-0 z-40 bg-black/50 backdrop-blur-xs transition-opacity duration-200",
            isOpen ? "opacity-100 pointer-events-auto" : "opacity-0 pointer-events-none"
          )}
          onClick={onClose}
          aria-hidden="true"
        />

        {/* Off-canvas slide-out container */}
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Main Navigation"
          className={cn(
            "fixed inset-y-0 left-0 w-[272px] z-50 transform transition-transform duration-200 ease-in-out shadow-2xl",
            isOpen ? "translate-x-0" : "-translate-x-full"
          )}
        >
          {sidebarContent}
        </div>
      </div>

      {/* Role Selection Modal */}
      {roleModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-xs">
          <div className="bg-white dark:bg-[#101A2B] border border-slate-200 dark:border-[#26364C] rounded-2xl max-w-sm w-full p-5 space-y-4 shadow-2xl animate-in zoom-in-95 duration-150">
            <div className="flex items-center justify-between border-b border-slate-100 dark:border-[#26364C] pb-3">
              <h3 className="text-sm font-bold text-slate-900 dark:text-[#F0F5FF] font-sans flex items-center gap-2">
                <ShieldCheck className="w-4 h-4 text-blue-600 dark:text-[#538BFF]" />
                <span>Select Scrutiny Officer Persona</span>
              </h3>
              <button
                type="button"
                onClick={() => setRoleModalOpen(false)}
                className="text-slate-400 dark:text-[#91A4BE] hover:text-slate-600 dark:hover:text-[#F0F5FF] p-1 rounded-md cursor-pointer"
              >
                <X className="w-4 h-4" />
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
                  className={cn(
                    "w-full text-left px-3 py-2.5 rounded-xl text-xs font-sans font-medium transition-colors cursor-pointer",
                    currentRole === role
                      ? "bg-blue-700 dark:bg-[#2F68E8] text-white font-semibold"
                      : "text-slate-700 dark:text-[#A5B5CA] hover:bg-slate-100 dark:hover:bg-[#142136] hover:text-slate-900 dark:hover:text-[#F0F5FF]"
                  )}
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
