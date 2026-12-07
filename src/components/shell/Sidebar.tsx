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

function getIconBadgeStyle(iconName: string, active: boolean) {
  if (active) {
    return "bg-blue-700 text-white shadow-xs shadow-blue-500/40 ring-1 ring-blue-400/40";
  }
  switch (iconName) {
    case "layout-dashboard":
    case "dashboard":
      return "bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300 group-hover:bg-blue-700 group-hover:text-white";
    case "microscope":
    case "workbench":
      return "bg-purple-50 dark:bg-purple-950/60 text-purple-700 dark:text-purple-300 group-hover:bg-purple-700 group-hover:text-white";
    case "folder":
    case "register":
      return "bg-sky-50 dark:bg-sky-950/60 text-sky-700 dark:text-sky-300 group-hover:bg-sky-700 group-hover:text-white";
    case "file-diff":
    case "discrepancies":
      return "bg-rose-50 dark:bg-rose-950/60 text-rose-700 dark:text-rose-300 group-hover:bg-rose-700 group-hover:text-white";
    case "scroll":
    case "audit":
      return "bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 group-hover:bg-indigo-700 group-hover:text-white";
    case "file-bar-chart":
    case "reports":
      return "bg-teal-50 dark:bg-teal-950/60 text-teal-700 dark:text-teal-300 group-hover:bg-teal-700 group-hover:text-white";
    case "crosshair":
    case "maturity":
      return "bg-amber-50 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300 group-hover:bg-amber-700 group-hover:text-white";
    case "git-fork":
    case "lifecycle":
      return "bg-cyan-50 dark:bg-cyan-950/60 text-cyan-700 dark:text-cyan-300 group-hover:bg-cyan-700 group-hover:text-white";
    case "unlock":
    case "releases":
      return "bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 group-hover:bg-emerald-700 group-hover:text-white";
    case "shield-check":
    case "trust-guard":
      return "bg-purple-50 dark:bg-purple-950/60 text-purple-700 dark:text-purple-300 group-hover:bg-purple-700 group-hover:text-white";
    case "alert-triangle":
    case "alerts":
      return "bg-rose-50 dark:bg-rose-950/60 text-rose-700 dark:text-rose-300 group-hover:bg-rose-700 group-hover:text-white";
    default:
      return "bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400 group-hover:bg-slate-700 group-hover:text-white";
  }
}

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
    let sectionDot = "bg-blue-600 shadow-blue-500/50";
    if (title.includes("Compliance") || title.includes("Verification")) {
      sectionDot = "bg-purple-600 shadow-purple-500/50";
    } else if (title.includes("Maturity") || title.includes("Release")) {
      sectionDot = "bg-emerald-600 shadow-emerald-500/50";
    }

    return (
      <div key={title} className="space-y-1">
        {!isCollapsed && (
          <div className="px-3 flex items-center justify-between text-[10px] font-bold uppercase tracking-wider font-mono">
            <span className="flex items-center gap-1.5 text-slate-500 dark:text-slate-400">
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
                "group flex items-center transition-all duration-150 select-none",
                isCollapsed
                  ? "justify-center p-2 rounded-xl my-1"
                  : "justify-between px-3 py-2 text-xs rounded-r-xl",
                active
                  ? "bg-blue-50 dark:bg-blue-950/40 text-blue-800 dark:text-blue-300 font-bold border-l-4 border-blue-700 dark:border-blue-500 shadow-2xs"
                  : "text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800/60 hover:text-slate-900 dark:hover:text-white font-medium"
              )}
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <div
                  className={cn(
                    "p-1 rounded-lg transition-all shrink-0",
                    getIconBadgeStyle(item.iconName, active)
                  )}
                >
                  <DynamicIcon name={item.iconName} size={16} />
                </div>
                {!isCollapsed && <span className="truncate">{item.name}</span>}
              </div>

              {!isCollapsed && (
                <div className="flex items-center gap-1.5 shrink-0">
                  {item.shortcut && (
                    <kbd
                      className={cn(
                        "hidden sm:inline-block px-1.5 py-0.2 text-[9px] font-mono rounded border transition-colors",
                        active
                          ? "bg-white dark:bg-slate-800 text-blue-700 dark:text-blue-400 border-blue-300 dark:border-blue-700 font-bold shadow-2xs"
                          : "bg-slate-50 dark:bg-slate-800 text-slate-400 dark:text-slate-500 border-slate-200 dark:border-slate-700"
                      )}
                    >
                      {item.shortcut}
                    </kbd>
                  )}

                  {item.badge && (
                    <span
                      className={cn(
                        "text-[9px] font-mono px-1.5 py-0.5 rounded font-bold shadow-2xs",
                        active
                          ? "bg-blue-700 text-white"
                          : item.badgeVariant === "brand"
                          ? "bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300 border border-blue-200 dark:border-blue-800/80"
                          : item.badgeVariant === "amber"
                          ? "bg-amber-50 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 border border-amber-200 dark:border-amber-800/80"
                          : item.badgeVariant === "rose"
                          ? "bg-rose-50 dark:bg-rose-950/60 text-rose-800 dark:text-rose-300 border border-rose-200 dark:border-rose-800/80"
                          : item.badgeVariant === "emerald"
                          ? "bg-emerald-50 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800/80"
                          : "bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700"
                      )}
                    >
                      {item.badge}
                    </span>
                  )}
                </div>
              )}
            </Link>
          );

          if (isCollapsed) {
            return (
              <Tooltip key={item.id} content={`${item.name} (${item.badge || "View"})`} position="right">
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
        "flex flex-col h-full bg-white dark:bg-[#0B0F19] text-slate-900 dark:text-slate-100 border-r border-slate-200 dark:border-slate-800 transition-all duration-200",
        isCollapsed ? "w-[72px]" : "w-[272px]"
      )}
    >
      {/* Brand Header */}
      <div className="p-3.5 border-b border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-900/50">
        <div className="flex items-center justify-between">
          <Link href="/fdr" className="flex items-center gap-2.5 min-w-0" onClick={onClose}>
            <div className="w-9 h-9 rounded-xl bg-blue-700 text-white flex items-center justify-center font-black text-xs shadow-md shadow-blue-500/20 shrink-0 ring-2 ring-blue-600/30">
              FG
            </div>
            {!isCollapsed && (
              <div className="min-w-0">
                <h1 className="text-sm font-extrabold tracking-tight text-slate-900 dark:text-white flex items-center gap-1.5 truncate">
                  <span>FDR Guardian AI</span>
                  <span className="w-2 h-2 rounded-full bg-emerald-500 shrink-0 shadow-xs shadow-emerald-500/50" />
                </h1>
                <p className="text-[10px] text-blue-700 dark:text-blue-400 font-mono truncate font-semibold">
                  AICTE Scrutiny Console
                </p>
              </div>
            )}
          </Link>

          {onClose && (
            <button
              type="button"
              onClick={onClose}
              className="lg:hidden text-slate-500 hover:text-slate-900 dark:hover:text-white p-1 rounded-md hover:bg-slate-100 dark:hover:bg-slate-800"
              aria-label="Close navigation"
            >
              <X className="w-5 h-5" />
            </button>
          )}
        </div>

        {/* Regulatory Node Status Tag */}
        {!isCollapsed && (
          <div className="mt-3 flex items-center justify-between px-2.5 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 text-[10px] font-mono">
            <span className="flex items-center gap-1.5 text-slate-700 dark:text-slate-300 font-bold">
              <span className="h-2 w-2 rounded-full bg-emerald-600 dark:bg-emerald-400 shrink-0" />
              <span>REGULATORY NODE</span>
            </span>
            <span className="text-slate-600 dark:text-slate-400 font-semibold text-[9px] px-2 py-0.5 rounded-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 shadow-2xs">
              AICTE NODE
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
      <div className="p-2.5 border-t border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-900/50 space-y-2">
        {/* Storage / Portfolio Capacity Mini-Widget (Full View Only) */}
        {!isCollapsed && (
          <div className="p-2.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xs space-y-1.5">
            <div className="flex items-center justify-between text-[11px] font-mono">
              <span className="text-slate-600 dark:text-slate-400 font-semibold flex items-center gap-1.5" title="Bank lien endorsement status recorded in central regulatory ledger">
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
                Ledger Lien Marked
              </span>
              <span className="text-emerald-800 dark:text-emerald-300 font-bold text-[10px]">
                {portfolioMetrics?.lienConfirmationRate ?? 0}% Marked
              </span>
            </div>
            <div className="w-full h-1.5 bg-slate-100 dark:bg-slate-800 rounded-full overflow-hidden">
              <div
                className="bg-emerald-600 dark:bg-emerald-500 h-full rounded-full transition-all duration-300"
                style={{ width: `${portfolioMetrics?.lienConfirmationRate ?? 0}%` }}
              />
            </div>
            <div className="flex items-center justify-between text-[10px] font-mono font-bold">
              <span className="text-slate-800 dark:text-slate-200">
                {portfolioMetrics?.totalPledgedCapital !== undefined && portfolioMetrics?.totalPledgedCapital !== null
                  ? `₹${(portfolioMetrics.totalPledgedCapital / 10000000).toFixed(2)} Cr`
                  : "₹0.00 Cr"}
              </span>
              <span className="text-blue-700 dark:text-blue-400">
                {portfolioMetrics?.activeInstrumentCount ?? 0} Active FDRs
              </span>
            </div>
          </div>
        )}

        {/* Current Officer Role Persona Switcher */}
        {!isCollapsed ? (
          <div className="flex items-center justify-between px-2.5 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xs">
            <div className="min-w-0 pr-2">
              <span className="text-[10px] text-blue-700 dark:text-blue-400 block uppercase font-mono tracking-wider font-bold">
                Active Officer
              </span>
              <p className="text-xs font-bold text-slate-900 dark:text-white truncate">
                {currentRole}
              </p>
            </div>
            <button
              type="button"
              onClick={() => setRoleModalOpen(true)}
              className="px-2 py-0.5 text-[10px] font-mono font-bold rounded-md bg-blue-700 text-white hover:bg-blue-800 transition-colors shrink-0"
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
                className="p-2 rounded-lg bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300 hover:bg-blue-100"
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
              className="w-full flex items-center justify-center gap-1.5 py-1.5 px-2 text-xs font-mono text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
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
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl max-w-sm w-full p-5 space-y-4 shadow-2xl animate-in zoom-in-95 duration-150">
            <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-3">
              <h3 className="text-sm font-bold text-slate-900 dark:text-white font-mono flex items-center gap-2">
                <ShieldCheck className="w-4 h-4 text-blue-600" />
                <span>Select Scrutiny Officer Persona</span>
              </h3>
              <button
                type="button"
                onClick={() => setRoleModalOpen(false)}
                className="text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 p-1 rounded-md"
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
                    "w-full text-left px-3 py-2.5 rounded-xl text-xs font-mono transition-colors",
                    currentRole === role
                      ? "bg-blue-700 text-white font-bold"
                      : "text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-white"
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
