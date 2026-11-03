"use client";

import React, { useState, useEffect, useRef } from "react";
import Link from "next/link";
import { usePathname, useSearchParams, useRouter } from "next/navigation";
import { NAV_ITEMS } from "@/lib/navigation";
import { NotificationDrawer } from "./NotificationDrawer";
import { KeyboardShortcutsModal } from "./KeyboardShortcutsModal";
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
      <header className="h-16 w-full bg-white border-b border-[#E5E7EB] sticky top-0 z-20 shadow-2xs">
        <div className="h-full px-4 sm:px-6 flex items-center justify-between gap-4">
          {/* Left: Mobile Hamburger & Dynamic Breadcrumbs */}
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={onToggleSidebar}
              className="lg:hidden p-2 rounded-lg text-[#64748B] hover:text-[#111827] hover:bg-[#F8FAFC] cursor-pointer"
              aria-label="Toggle navigation drawer"
            >
              <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M3.75 6.75h16.5M3.75 12h16.5m-16.5 5.25h16.5" />
              </svg>
            </button>

            {/* Breadcrumb Hierarchy */}
            <nav aria-label="Breadcrumb" className="flex items-center gap-2 text-xs text-[#64748B] min-w-0">
              <Link
                href="/fdr?tab=overview"
                className="font-medium hover:text-[#3758F9] truncate transition-colors"
              >
                FDR Guardian AI
              </Link>
              <span className="text-[#CBD5E1]">/</span>
              <span className="font-bold text-[#111827] truncate">
                {currentPageTitle}
              </span>
              {fdrId && (
                <>
                  <span className="text-[#CBD5E1]">/</span>
                  <span className="font-mono text-[11px] font-bold text-[#3758F9] bg-[#3758F9]/10 px-1.5 py-0.5 rounded border border-[#3758F9]/20 truncate max-w-[120px] sm:max-w-[200px]">
                    {fdrId}
                  </span>
                </>
              )}
            </nav>
          </div>

          {/* Center: Real Global Search Input (Desktop & Tablet) */}
          <div className="hidden md:flex items-center flex-1 max-w-sm lg:max-w-md mx-2">
            <div className="relative w-full">
              <span className="absolute left-3 top-1/2 -translate-y-1/2 text-[#94A3B8] pointer-events-none">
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
                className="w-full pl-9 pr-14 py-1.5 text-xs bg-[#F8FAFC] border border-[#E5E7EB] rounded-lg text-[#111827] placeholder:text-[#94A3B8] focus:bg-white focus:border-[#3758F9] focus:ring-1 focus:ring-[#3758F9] outline-none transition-all shadow-2xs"
                aria-label="Global search across FDR reference number, institution, and bank"
              />

              {localSearch ? (
                <button
                  type="button"
                  onClick={handleClearSearch}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#94A3B8] hover:text-[#111827] p-0.5 text-xs cursor-pointer"
                  title="Clear search"
                >
                  ✕
                </button>
              ) : (
                <kbd className="absolute right-2.5 top-1/2 -translate-y-1/2 px-1.5 py-0.5 text-[10px] font-mono text-[#94A3B8] bg-white border border-[#E5E7EB] rounded shadow-2xs pointer-events-none">
                  /
                </kbd>
              )}
            </div>
          </div>

          {/* Right: Gateway Status, Notification Bell, Shortcuts, Officer Persona */}
          <div className="flex items-center gap-2 sm:gap-3 shrink-0">
            {/* Live Gateway Status Indicator */}
            <div
              title="External Core Banking & SFMS Gateway Status"
              className="hidden lg:flex items-center gap-2 px-2.5 py-1 rounded-md bg-[#F8FAFC] border border-[#E5E7EB] text-[11px] text-[#475569]"
            >
              <span className="h-2 w-2 rounded-full bg-[#10B981] animate-pulse" />
              <span className="font-mono font-medium">
                SFMS Gateway • Live
              </span>
            </div>

            {/* Keyboard Shortcuts Dialog Trigger */}
            <button
              type="button"
              onClick={() => setShortcutsOpen(true)}
              title="Keyboard Shortcuts (?)"
              aria-label="View keyboard shortcuts"
              className="hidden sm:flex items-center justify-center p-2 rounded-lg text-[#64748B] hover:text-[#111827] hover:bg-[#F8FAFC] transition-colors border border-transparent hover:border-[#E5E7EB] cursor-pointer"
            >
              <span className="text-xs font-mono font-bold">⌨ ?</span>
            </button>

            {/* Real Notification Bell with Unread Count Badge */}
            <button
              type="button"
              onClick={() => setNotifOpen(true)}
              className="relative p-2 rounded-lg text-[#64748B] hover:text-[#111827] hover:bg-[#F8FAFC] transition-colors border border-transparent hover:border-[#E5E7EB] cursor-pointer"
              aria-label={`View notifications (${unreadAlertsCount} unread)`}
            >
              <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.75}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M14.857 17.082a23.848 23.848 0 005.454-1.31A8.967 8.967 0 0118 9.75v-.7V9A6 6 0 006 9v.75a8.967 8.967 0 01-2.312 6.022c1.733.64 3.56 1.085 5.455 1.31m5.714 0a24.255 24.255 0 01-5.714 0m5.714 0a3 3 0 11-5.714 0" />
              </svg>

              {unreadAlertsCount > 0 && (
                <span className="absolute top-1 right-1 h-4 min-w-[16px] px-1 rounded-full bg-[#EF4444] text-white text-[10px] font-bold font-mono flex items-center justify-center shadow-xs">
                  {unreadAlertsCount > 9 ? "9+" : unreadAlertsCount}
                </span>
              )}
            </button>

            {/* Officer Identity Pill */}
            <div className="flex items-center gap-2 pl-1 sm:border-l sm:border-[#E5E7EB] sm:pl-3">
              <div className="w-7 h-7 rounded-full bg-[#3758F9]/10 text-[#3758F9] font-bold text-xs flex items-center justify-center font-mono border border-[#3758F9]/20 shrink-0">
                RO
              </div>
              <div className="hidden xl:block min-w-0">
                <span className="text-xs font-bold text-[#111827] truncate block leading-tight">
                  {currentRole.split(" ")[0]}
                </span>
                <span className="text-[10px] text-[#64748B] font-mono truncate block">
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
