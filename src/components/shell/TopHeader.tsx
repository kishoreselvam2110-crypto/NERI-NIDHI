"use client";

import React, { useState, useEffect, useRef } from "react";
import Link from "next/link";
import { usePathname, useSearchParams, useRouter } from "next/navigation";
import { NAV_ITEMS } from "@/lib/navigation";
import { NotificationDrawer } from "./NotificationDrawer";
import { KeyboardShortcutsModal } from "./KeyboardShortcutsModal";
import { useTheme } from "@/components/ui/ThemeProvider";
import type { AlertDto } from "@/lib/fdr/types";

interface TopHeaderProps {
  onToggleSidebar: () => void;
  currentRole: string;
  searchQuery?: string;
  onSearchChange?: (query: string) => void;
  unreadAlertsCount?: number;
  alerts?: AlertDto[];
  onSelectAlertInstrument?: (fdrNumber: string) => void;
}

export function TopHeader({
  onToggleSidebar,
  currentRole,
  searchQuery = "",
  onSearchChange,
  unreadAlertsCount = 0,
  alerts,
  onSelectAlertInstrument,
}: TopHeaderProps) {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const router = useRouter();
  const { theme, toggleTheme } = useTheme();

  const [localSearch, setLocalSearch] = useState(searchQuery || searchParams.get("query") || "");
  const [notifOpen, setNotifOpen] = useState(false);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const searchInputRef = useRef<HTMLInputElement>(null);

  // Sync local search when parent searchQuery changes
  useEffect(() => {
    setLocalSearch(searchQuery);
  }, [searchQuery]);

  // Global Keyboard listener for `/` and `?`
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      const activeTag = document.activeElement?.tagName?.toLowerCase();
      const isInput = activeTag === "input" || activeTag === "textarea" || activeTag === "select";

      if (!isInput && e.key === "/") {
        e.preventDefault();
        searchInputRef.current?.focus();
        searchInputRef.current?.select();
      } else if (!isInput && (e.key === "?" || (e.shiftKey && e.key === "?"))) {
        e.preventDefault();
        setShortcutsOpen((prev) => !prev);
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, []);

  // Update query state and URL while strictly preserving all other parameters
  const handleSearchSubmit = (value: string) => {
    setLocalSearch(value);
    if (onSearchChange) {
      onSearchChange(value);
    } else {
      const params = new URLSearchParams(searchParams.toString());
      if (value.trim()) {
        params.set("query", value.trim());
      } else {
        params.delete("query");
      }
      router.replace(`${pathname}?${params.toString()}`);
    }
  };

  const handleClearSearch = () => {
    setLocalSearch("");
    handleSearchSubmit("");
    searchInputRef.current?.focus();
  };

  // Determine current breadcrumbs
  const currentTab = searchParams.get("tab") || "overview";
  const fdrId = searchParams.get("fdrId");

  let currentPageTitle = "Command Center";
  if (pathname === "/admin/dashboard") {
    currentPageTitle = "Affiliation Scrutiny Console";
  } else if (currentTab) {
    const matched = NAV_ITEMS.find((item) => item.tabKey === currentTab || item.href.includes(`tab=${currentTab}`));
    if (matched) {
      currentPageTitle = matched.name;
    } else if (currentTab === "renewals") {
      currentPageTitle = "Renewal Queue";
    } else if (currentTab === "documents") {
      currentPageTitle = "Discrepancy Workbench";
    }
  }

  return (
    <>
      <header className="h-16 w-full bg-white/95 dark:bg-[#0B0F19]/95 backdrop-blur-md border-b border-slate-200/90 dark:border-slate-800/90 sticky top-0 z-20 shadow-2xs transition-colors">
        <div className="h-full px-4 sm:px-6 flex items-center justify-between gap-4">
          {/* Left: Mobile Hamburger & Dynamic Breadcrumbs */}
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={onToggleSidebar}
              className="lg:hidden p-2 rounded-lg text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              aria-label="Toggle navigation drawer"
            >
              <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M3.75 6.75h16.5M3.75 12h16.5m-16.5 5.25h16.5" />
              </svg>
            </button>

            {/* Breadcrumb Hierarchy */}
            <nav aria-label="Breadcrumb" className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400 min-w-0">
              <Link
                href="/fdr?tab=overview"
                className="font-bold text-slate-600 dark:text-slate-300 hover:text-[#3758F9] dark:hover:text-blue-400 truncate transition-colors flex items-center gap-1.5"
              >
                <span className="w-2 h-2 rounded-full bg-[#3758F9] shadow-xs shadow-blue-500/50" />
                <span>FDR Guardian AI</span>
              </Link>
              <span className="text-slate-300 dark:text-slate-700 font-bold">/</span>
              <span className="font-extrabold text-slate-900 dark:text-white truncate bg-gradient-to-r from-blue-600 to-indigo-600 dark:from-blue-400 dark:to-indigo-300 bg-clip-text text-transparent">
                {currentPageTitle}
              </span>
              {fdrId && (
                <>
                  <span className="text-slate-300 dark:text-slate-700 font-bold">/</span>
                  <span className="font-mono text-[11px] font-extrabold text-[#2563EB] dark:text-blue-400 bg-blue-500/10 dark:bg-blue-500/20 px-2 py-0.5 rounded-md border border-blue-300 dark:border-blue-500/40 truncate max-w-[120px] sm:max-w-[200px] shadow-2xs">
                    {fdrId}
                  </span>
                </>
              )}
            </nav>
          </div>

          {/* Center: Real Global Search Input (Desktop & Tablet) */}
          <div className="hidden md:flex items-center flex-1 max-w-sm lg:max-w-md mx-2">
            <div className="relative w-full">
              <span className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 dark:text-slate-500 pointer-events-none">
                <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                  <path strokeLinecap="round" strokeLinejoin="round" d="M21 21l-5.197-5.197m0 0A7.5 7.5 0 105.196 5.196a7.5 7.5 0 0010.607 10.607z" />
                </svg>
              </span>

              <input
                ref={searchInputRef}
                type="text"
                value={localSearch}
                onChange={(e) => {
                  setLocalSearch(e.target.value);
                  handleSearchSubmit(e.target.value);
                }}
                onKeyDown={(e) => {
                  if (e.key === "Escape") {
                    handleClearSearch();
                    searchInputRef.current?.blur();
                  }
                }}
                placeholder="Search FDR number, institution, or bank..."
                className="w-full pl-9 pr-14 py-1.5 text-xs bg-slate-50/90 dark:bg-slate-900/90 border border-slate-200 dark:border-slate-800 rounded-xl text-slate-900 dark:text-white placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:bg-white dark:focus:bg-slate-900 focus:border-[#3758F9] focus:ring-2 focus:ring-[#3758F9]/20 outline-none transition-all shadow-2xs"
                aria-label="Global search across FDR reference number, institution, and bank"
              />

              {localSearch ? (
                <button
                  type="button"
                  onClick={handleClearSearch}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-800 dark:hover:text-slate-200 p-0.5 text-xs cursor-pointer"
                  title="Clear search"
                >
                  ✕
                </button>
              ) : (
                <kbd className="absolute right-2.5 top-1/2 -translate-y-1/2 px-1.5 py-0.5 text-[10px] font-mono text-slate-400 dark:text-slate-500 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded shadow-2xs pointer-events-none">
                  /
                </kbd>
              )}
            </div>
          </div>

          {/* Right: Gateway Status, Theme Toggle, Notification Bell, Shortcuts, Officer Persona */}
          <div className="flex items-center gap-2 sm:gap-2.5 shrink-0">
            {/* Live Gateway Status Indicator */}
            <div
              title="External Core Banking & SFMS Gateway Status"
              className="hidden lg:flex items-center gap-2 px-3 py-1 rounded-full bg-emerald-500/10 dark:bg-emerald-950/40 border border-emerald-300/80 dark:border-emerald-600/50 text-[11px] text-emerald-800 dark:text-emerald-300 font-bold shadow-2xs"
            >
              <span className="h-2 w-2 rounded-full bg-emerald-500 animate-pulse shadow-xs shadow-emerald-500/50" />
              <span className="font-mono">
                SFMS Gateway • Live
              </span>
            </div>

            {/* Stylish Interactive Dark/Light Theme Toggle */}
            <button
              type="button"
              onClick={toggleTheme}
              title={`Switch to ${theme === "dark" ? "Light" : "Dark"} Mode`}
              aria-label="Toggle theme mode"
              className="relative p-2 rounded-xl text-slate-600 dark:text-amber-400 hover:text-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 transition-all border border-slate-200 dark:border-slate-800 cursor-pointer shadow-2xs group"
            >
              {theme === "dark" ? (
                <svg className="w-4 h-4 text-amber-400 transition-transform duration-300 group-hover:rotate-45" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                  <path strokeLinecap="round" strokeLinejoin="round" d="M12 3v2.25m6.364.386l-1.591 1.591M21 12h-2.25m-.386 6.364l-1.591-1.591M12 18.75V21m-4.773-4.227l-1.591 1.591M5.25 12H3m4.227-4.773L5.636 5.636M15.75 12a3.75 3.75 0 11-7.5 0 3.75 3.75 0 017.5 0z" />
                </svg>
              ) : (
                <svg className="w-4 h-4 text-indigo-600 transition-transform duration-300 group-hover:-rotate-12" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                  <path strokeLinecap="round" strokeLinejoin="round" d="M21.752 15.002A9.718 9.718 0 0118 15.75c-5.385 0-9.75-4.365-9.75-9.75 0-1.33.266-2.597.748-3.752A9.753 9.753 0 003 11.25C3 16.635 7.365 21 12.75 21a9.753 9.753 0 009.002-5.998z" />
                </svg>
              )}
            </button>

            {/* Keyboard Shortcuts Dialog Trigger */}
            <button
              type="button"
              onClick={() => setShortcutsOpen(true)}
              title="Keyboard Shortcuts (?)"
              aria-label="View keyboard shortcuts"
              className="hidden sm:flex items-center justify-center px-2 py-1.5 rounded-lg text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors border border-slate-200 dark:border-slate-800 cursor-pointer shadow-2xs font-mono text-xs font-bold"
            >
              ⌨ ?
            </button>

            {/* Real Notification Bell with Unread Count Badge */}
            <button
              type="button"
              onClick={() => setNotifOpen(true)}
              className="relative p-2 rounded-lg text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors border border-slate-200 dark:border-slate-800 cursor-pointer shadow-2xs"
              aria-label={`View notifications (${unreadAlertsCount} unread)`}
            >
              <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.75}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M14.857 17.082a23.848 23.848 0 005.454-1.31A8.967 8.967 0 0118 9.75v-.7V9A6 6 0 006 9v.75a8.967 8.967 0 01-2.312 6.022c1.733.64 3.56 1.085 5.455 1.31m5.714 0a24.255 24.255 0 01-5.714 0m5.714 0a3 3 0 11-5.714 0" />
              </svg>

              {unreadAlertsCount > 0 && (
                <span className="absolute top-1 right-1 h-4 min-w-[16px] px-1 rounded-full bg-rose-500 text-white text-[10px] font-bold font-mono flex items-center justify-center shadow-xs shadow-rose-500/50">
                  {unreadAlertsCount > 9 ? "9+" : unreadAlertsCount}
                </span>
              )}
            </button>

            {/* Officer Identity Pill */}
            <div className="flex items-center gap-2 pl-1 sm:border-l sm:border-slate-200 dark:sm:border-slate-800 sm:pl-3">
              <div className="w-8 h-8 rounded-full bg-gradient-to-tr from-blue-600 to-indigo-600 text-white font-black text-xs flex items-center justify-center font-mono shadow-xs shadow-blue-500/30 shrink-0 ring-2 ring-blue-500/20">
                {currentRole.charAt(0)}
              </div>
              <div className="hidden xl:block min-w-0">
                <span className="text-xs font-bold text-slate-900 dark:text-slate-100 truncate block leading-tight">
                  {currentRole.split(" ")[0]}
                </span>
                <span className="text-[10px] text-blue-700 dark:text-blue-400 font-mono font-bold truncate block">
                  Scrutiny Desk
                </span>
              </div>
            </div>
          </div>
        </div>
      </header>

      {/* Keyboard Shortcuts Dialog Modal */}
      <KeyboardShortcutsModal isOpen={shortcutsOpen} onClose={() => setShortcutsOpen(false)} />

      {/* Real Notifications Drawer */}
      <NotificationDrawer
        isOpen={notifOpen}
        onClose={() => setNotifOpen(false)}
        alerts={alerts}
        onSelectInstrument={onSelectAlertInstrument}
      />
    </>
  );
}
