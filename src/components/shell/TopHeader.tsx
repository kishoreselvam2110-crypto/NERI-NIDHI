"use client";

import React, { useState, useEffect, useRef } from "react";
import Link from "next/link";
import { usePathname, useSearchParams, useRouter } from "next/navigation";
import { NAV_ITEMS } from "@/lib/navigation";
import { NotificationDrawer } from "./NotificationDrawer";
import { KeyboardShortcutsModal } from "./KeyboardShortcutsModal";
import { GlobalSearchModal } from "./GlobalSearchModal";
import { useTheme } from "@/components/ui/ThemeProvider";
import {
  Menu,
  Search,
  Bell,
  Sun,
  Moon,
  Keyboard,
} from "@/components/ui/icons";
import { StatusIndicator, type StatusIndicatorState } from "@/components/ui/StatusIndicator";
import { Dialog, DialogFooter } from "@/components/ui/Dialog";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { cn } from "@/lib/utils";
import {
  getConnectivityDisplayInfo,
  resolveDatabaseConnectivityStatus,
} from "@/lib/fdr/connectivityStatus";
import type { AlertDto, DatabaseConnectivityStatus, FdrSyncState } from "@/lib/fdr/types";

interface TopHeaderProps {
  onToggleSidebar: () => void;
  currentRole: string;
  searchQuery?: string;
  onSearchChange?: (query: string) => void;
  unreadAlertsCount?: number;
  alerts?: AlertDto[];
  syncState?: FdrSyncState;
  connectivityStatus?: DatabaseConnectivityStatus;
  syncError?: string | null;
  isSyncing?: boolean;
  onSelectAlertInstrument?: (fdrNumber: string) => void;
  onOpenRoleModal?: () => void;
  dataSource?: "database" | "synthetic_seed";
  lastSuccessfulSyncTime?: Date | null;
  lastSyncTime?: Date | null;
  intervalSeconds?: number;
  isPaused?: boolean;
  onRefresh?: () => void;
  isAuthenticated?: boolean;
  onSignOut?: () => void;
}

export function TopHeader({
  onToggleSidebar,
  currentRole,
  searchQuery = "",
  onSearchChange,
  unreadAlertsCount = 0,
  alerts,
  syncState,
  connectivityStatus,
  syncError,
  isSyncing = false,
  onSelectAlertInstrument,
  onOpenRoleModal,
  dataSource = "database",
  lastSuccessfulSyncTime,
  lastSyncTime,
  intervalSeconds = 30,
  isPaused = false,
  onRefresh,
  isAuthenticated = false,
  onSignOut,
}: TopHeaderProps) {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const router = useRouter();
  const { theme, toggleTheme } = useTheme();

  const [notifOpen, setNotifOpen] = useState(false);
  const [telemetryModalOpen, setTelemetryModalOpen] = useState(false);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);

  // Global Keyboard shortcuts: Ctrl+K / Cmd+K and ?
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      const activeTag = document.activeElement?.tagName?.toLowerCase();
      const isContentEditable = (document.activeElement as HTMLElement)?.isContentEditable;
      const isInput =
        activeTag === "input" || activeTag === "textarea" || activeTag === "select" || isContentEditable;

      // Ctrl+K / Cmd+K opens command palette from anywhere (including inputs if explicit key combo)
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setPaletteOpen((prev) => !prev);
        return;
      }

      // If user is currently typing in an input/textarea, suppress single-key shortcuts
      if (isInput) return;

      if (e.key === "/") {
        e.preventDefault();
        setPaletteOpen(true);
      } else if (e.key === "?" || (e.shiftKey && e.key === "?")) {
        e.preventDefault();
        setShortcutsOpen((prev) => !prev);
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, []);

  // Determine current breadcrumb title from central navigation
  const currentTab = searchParams.get("tab") || "overview";
  const fdrId = searchParams.get("fdrId");

  let currentPageTitle = "Command Center";
  if (pathname === "/admin/dashboard") {
    currentPageTitle = "Affiliation Scrutiny Console";
  } else if (currentTab) {
    const matched = NAV_ITEMS.find(
      (item) => item.tabKey === currentTab || item.href.includes(`tab=${currentTab}`)
    );
    if (matched) {
      currentPageTitle = matched.name;
    } else if (currentTab === "renewals") {
      currentPageTitle = "Renewal Queue";
    } else if (currentTab === "documents") {
      currentPageTitle = "Document Repository";
    } else if (currentTab === "discrepancies") {
      currentPageTitle = "Discrepancy Workbench";
    }
  }

  const effectiveConnectivity =
    connectivityStatus ??
    resolveDatabaseConnectivityStatus({
      isAuthenticated,
      syncState,
      dataSource,
      hasVerifiedDatabaseCheck: Boolean(
        isAuthenticated && (syncState === "LIVE" || syncState === "UPDATED" || syncState === "SYNCING" || syncState === "STALE")
      ),
      telemetryEnabled: Boolean(syncState),
    });

  const connectivityDisplay = getConnectivityDisplayInfo({
    status: effectiveConnectivity,
    syncState,
    dataSource,
  });

  // Differentiated Connection Telemetry (Workstream A & C)
  const getTelemetryStatus = (): { state: StatusIndicatorState; label: string } => ({
    state: connectivityDisplay.headerState,
    label: connectivityDisplay.headerLabel,
  });

  const telemetry = getTelemetryStatus();

  return (
    <>
      <header className="h-16 w-full bg-white/95 dark:bg-[#0D1728]/95 backdrop-blur-md border-b border-slate-200 dark:border-[#26364C] sticky top-0 z-20 transition-colors">
        <div className="h-full px-4 sm:px-6 flex items-center justify-between gap-4">
          {/* Left: Mobile Hamburger & Dynamic Breadcrumbs */}
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={onToggleSidebar}
              className="lg:hidden p-2 rounded-lg text-slate-500 hover:text-slate-900 dark:text-[#A5B5CA] dark:hover:text-[#F0F5FF] hover:bg-slate-100 dark:hover:bg-[#142136] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#538BFF]"
              aria-label="Open navigation menu"
            >
              <Menu className="w-5 h-5" />
            </button>

            {/* Breadcrumb Hierarchy */}
            <nav
              aria-label="Breadcrumb"
              className="flex items-center gap-2 text-xs text-slate-500 dark:text-[#91A4BE] min-w-0"
            >
              <Link
                href="/fdr?tab=overview"
                className="font-semibold text-slate-600 dark:text-[#A5B5CA] hover:text-blue-600 dark:hover:text-[#538BFF] truncate transition-colors flex items-center gap-1.5"
              >
                <span className="w-2 h-2 rounded-full bg-blue-600 dark:bg-[#538BFF]" />
                <span>FDR Guardian AI</span>
              </Link>
              <span className="text-slate-300 dark:text-[#3A5272] font-bold">/</span>
              <span className="font-bold text-slate-900 dark:text-[#F0F5FF] truncate">
                {currentPageTitle}
              </span>
              {fdrId && (
                <>
                  <span className="text-slate-300 dark:text-[#3A5272] font-bold">/</span>
                  <span className="font-mono text-[11px] font-semibold text-blue-700 dark:text-[#8FB4FF] bg-blue-50 dark:bg-[#538BFF]/14 px-2 py-0.5 rounded-md border border-blue-200 dark:border-[#538BFF]/35 truncate max-w-[120px] sm:max-w-[200px]">
                    {fdrId}
                  </span>
                </>
              )}
            </nav>
          </div>

          {/* Center: Command Palette Trigger Button (Desktop & Tablet) */}
          <div className="hidden md:flex items-center flex-1 max-w-sm lg:max-w-md mx-2">
            <button
              type="button"
              onClick={() => setPaletteOpen(true)}
              aria-label="Search navigation destinations and commands (Ctrl+K)"
              className="w-full flex items-center justify-between px-3.5 py-1.5 text-xs bg-slate-50 dark:bg-[#0B1423] border border-slate-200 dark:border-[#26364C] rounded-xl text-slate-400 dark:text-[#91A4BE] hover:border-slate-300 dark:hover:border-[#3A5272] hover:text-slate-600 dark:hover:text-[#F0F5FF] transition-colors group cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#538BFF]"
            >
              <div className="flex items-center gap-2.5 truncate">
                <Search className="w-4 h-4 text-slate-400 dark:text-[#91A4BE] group-hover:text-slate-600 dark:group-hover:text-[#F0F5FF] shrink-0" />
                <span className="truncate">Search commands & routes...</span>
              </div>
              <kbd className="hidden sm:inline-flex items-center gap-0.5 px-1.5 py-0.5 text-[10px] font-mono text-slate-500 dark:text-[#91A4BE] bg-white dark:bg-[#142136] border border-slate-200 dark:border-[#26364C] rounded select-none">
                <span>Ctrl</span>
                <span>K</span>
              </kbd>
            </button>
          </div>

          {/* Right: Gateway Status, Theme Toggle, Notification Bell, Shortcuts, Officer Persona */}
          <div className="flex items-center gap-2 sm:gap-2.5 shrink-0">
            {/* Consolidated Connection Telemetry Status Pill */}
            <button
              type="button"
              onClick={() => setTelemetryModalOpen(true)}
              aria-label="View system and banking gateway connectivity telemetry"
              title="Click to view Database, SFMS Gateway, and Polling Telemetry"
              className="hidden sm:flex items-center gap-2 px-3 py-1 rounded-full bg-slate-100 dark:bg-[#101A2B] hover:bg-slate-200 dark:hover:bg-[#142136] border border-slate-200 dark:border-[#26364C] text-[11px] font-medium transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#538BFF]"
            >
              <StatusIndicator state={telemetry.state} label={telemetry.label} />
            </button>

            {/* Dark/Light Theme Toggle */}
            <button
              type="button"
              onClick={toggleTheme}
              title={`Switch to ${theme === "dark" ? "Light" : "Dark"} Mode`}
              aria-label={`Switch to ${theme === "dark" ? "Light" : "Dark"} Mode`}
              className="p-2 rounded-xl text-slate-600 dark:text-[#E8B45A] hover:text-slate-900 hover:bg-slate-100 dark:bg-[#101A2B] dark:hover:bg-[#142136] transition-colors border border-slate-200 dark:border-[#26364C] cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#538BFF]"
            >
              {theme === "dark" ? (
                <Sun className="w-4 h-4 text-[#E8B45A]" />
              ) : (
                <Moon className="w-4 h-4 text-slate-700" />
              )}
            </button>

            {/* Keyboard Shortcuts Trigger */}
            <button
              type="button"
              onClick={() => setShortcutsOpen(true)}
              title="Keyboard Shortcuts (?)"
              aria-label="View keyboard shortcuts"
              className="hidden sm:flex items-center justify-center px-2 py-1.5 rounded-lg text-slate-600 dark:text-[#A5B5CA] hover:text-slate-900 dark:hover:text-[#F0F5FF] hover:bg-slate-100 dark:bg-[#101A2B] dark:hover:bg-[#142136] transition-colors border border-slate-200 dark:border-[#26364C] font-mono text-xs font-semibold gap-1 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#538BFF]"
            >
              <Keyboard className="w-3.5 h-3.5" />
              <span>?</span>
            </button>

            {/* Authoritative Single Notification Bell */}
            <button
              type="button"
              onClick={() => setNotifOpen(true)}
              className="relative p-2 rounded-lg text-slate-600 dark:text-[#A5B5CA] hover:text-slate-900 dark:hover:text-[#F0F5FF] hover:bg-slate-100 dark:bg-[#101A2B] dark:hover:bg-[#142136] transition-colors border border-slate-200 dark:border-[#26364C] cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#538BFF]"
              aria-label={
                effectiveConnectivity === "UNAUTHENTICATED"
                  ? "View notifications (Authentication required)"
                  : syncState === "OFFLINE" || effectiveConnectivity === "UNAVAILABLE"
                  ? "View notifications (Database unavailable)"
                  : `View notifications (${unreadAlertsCount} unread)`
              }
            >
              <Bell className="w-4.5 h-4.5" />
              {effectiveConnectivity === "UNAVAILABLE" || syncState === "OFFLINE" ? (
                <span
                  className="absolute top-1 right-1 h-2.5 w-2.5 rounded-full bg-amber-500 dark:bg-[#E8B45A] ring-2 ring-white dark:ring-[#0D1728]"
                  title="Alert telemetry offline"
                />
              ) : unreadAlertsCount > 0 ? (
                <span className="absolute top-1 right-1 h-4 min-w-[16px] px-1 rounded-full bg-rose-600 dark:bg-[#E87982] text-white dark:text-[#080E1B] text-[10px] font-bold font-sans flex items-center justify-center">
                  {unreadAlertsCount > 9 ? "9+" : unreadAlertsCount}
                </span>
              ) : null}
            </button>

            {/* Officer Persona Badge */}
            <div
              onClick={onOpenRoleModal}
              role={onOpenRoleModal ? "button" : undefined}
              tabIndex={onOpenRoleModal ? 0 : undefined}
              className={cn(
                "flex items-center gap-2 pl-1 sm:border-l sm:border-slate-200 dark:sm:border-[#26364C] sm:pl-3",
                onOpenRoleModal && "cursor-pointer rounded-lg p-1 hover:bg-slate-100 dark:hover:bg-[#142136] transition-colors"
              )}
            >
              <div className="w-8 h-8 rounded-full bg-blue-700 dark:bg-[#142136] text-white dark:text-[#8FB4FF] font-bold text-xs flex items-center justify-center font-sans shrink-0 border border-transparent dark:border-[#538BFF]/40">
                {currentRole.charAt(0)}
              </div>
              <div className="hidden xl:block min-w-0">
                <span className="text-xs font-semibold text-slate-900 dark:text-[#F0F5FF] truncate block leading-tight">
                  {currentRole.split(" ")[0]}
                </span>
                <span className="text-[10px] text-blue-700 dark:text-[#91A4BE] font-sans font-medium truncate block">
                  Scrutiny Desk
                </span>
              </div>
            </div>

            {isAuthenticated && onSignOut && (
              <button
                type="button"
                onClick={onSignOut}
                className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-[#26364C] text-xs font-sans font-semibold text-slate-700 dark:text-[#A5B5CA] hover:bg-slate-100 dark:hover:bg-[#142136] dark:hover:text-[#F0F5FF] cursor-pointer"
              >
                Sign Out
              </button>
            )}
          </div>
        </div>
      </header>

      {/* Global Navigation Command Palette Modal (Ctrl+K / Cmd+K) */}
      <GlobalSearchModal
        isOpen={paletteOpen}
        onClose={() => setPaletteOpen(false)}
        onToggleTheme={toggleTheme}
        onOpenRoleModal={onOpenRoleModal}
      />

      {/* Keyboard Shortcuts Dialog Modal (?) */}
      <KeyboardShortcutsModal
        isOpen={shortcutsOpen}
        onClose={() => setShortcutsOpen(false)}
      />

      {/* Real Authoritative Notifications Drawer */}
      <NotificationDrawer
        isOpen={notifOpen}
        onClose={() => setNotifOpen(false)}
        alerts={alerts}
        isLoading={isSyncing && alerts === undefined}
        error={syncState === "OFFLINE" ? (syncError || "Database Offline") : syncError}
        onSelectInstrument={onSelectAlertInstrument}
      />

      {/* Consolidated System Telemetry & Gateway Connectivity Modal (Workstream A & C) */}
      <Dialog
        isOpen={telemetryModalOpen}
        onClose={() => setTelemetryModalOpen(false)}
        title="System Telemetry & Gateway Connectivity"
        description="Authoritative status of PostgreSQL database repository, banking gateway, and polling synchronization"
        maxWidth="md"
      >
        <div className="space-y-3.5 text-xs">
          {/* 1. Database Connection */}
          <div className="p-3.5 rounded-xl border border-slate-200 dark:border-[#26364C] bg-slate-50/50 dark:bg-[#0B1423] space-y-1.5">
            <div className="flex items-center justify-between">
              <span className="font-semibold text-slate-900 dark:text-[#F0F5FF] flex items-center gap-2">
                <span className={`h-2 w-2 rounded-full ${connectivityDisplay.dotClass}`} />
                PostgreSQL Database Repository
              </span>
              <Badge variant={connectivityDisplay.badgeVariant} size="sm">
                {connectivityDisplay.badgeLabel}
              </Badge>
            </div>
            <p className="text-slate-600 dark:text-[#A5B5CA] font-sans text-[11px]">
              {connectivityDisplay.description}
            </p>
          </div>

          {/* 2. Core Banking & SFMS Gateway */}
          <div className="p-3.5 rounded-xl border border-slate-200 dark:border-[#26364C] bg-slate-50/50 dark:bg-[#0B1423] space-y-1.5">
            <div className="flex items-center justify-between">
              <span className="font-semibold text-slate-900 dark:text-[#F0F5FF] flex items-center gap-2">
                <span className="h-2 w-2 rounded-full bg-slate-400 dark:bg-[#91A4BE]" />
                RBI / SFMS Core Banking Gateway
              </span>
              <Badge variant="slate" size="sm">
                Standby (Unconfigured)
              </Badge>
            </div>
            <p className="text-slate-600 dark:text-[#A5B5CA] font-sans text-[11px]">
              Direct ISO 20022 / SFMS network adapter requires production regulatory PKI credentials. System is operating in regulatory ledger audit mode.
            </p>
          </div>

          {/* 3. Controlled Polling & Freshness */}
          <div className="p-3.5 rounded-xl border border-slate-200 dark:border-[#26364C] bg-slate-50/50 dark:bg-[#0B1423] space-y-2 font-sans text-[11px]">
            <div className="flex items-center justify-between">
              <span className="text-slate-600 dark:text-[#91A4BE]">Polling State:</span>
              <span className="font-semibold text-blue-700 dark:text-[#538BFF] font-mono">
                {intervalSeconds}s Interval {isPaused ? "(Paused — Tab Inactive)" : "(Active)"}
              </span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-slate-600 dark:text-[#91A4BE]">Last Verified Snapshot:</span>
              <span className="text-slate-900 dark:text-[#F0F5FF] font-semibold font-mono">
                {effectiveConnectivity === "UNAUTHENTICATED"
                  ? "Authentication Required"
                  : lastSuccessfulSyncTime
                  ? lastSuccessfulSyncTime.toLocaleTimeString("en-IN")
                  : "Awaiting Database Sync"}
              </span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-slate-600 dark:text-[#91A4BE]">Data Environment:</span>
              <span className="text-slate-900 dark:text-[#F0F5FF] font-semibold">
                {connectivityDisplay.environmentLabel}
              </span>
            </div>
          </div>
        </div>

        <DialogFooter>
          {onRefresh && (
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                onRefresh();
              }}
              isLoading={isSyncing}
              disabled={isSyncing}
            >
              Sync Now
            </Button>
          )}
          <Button
            variant="primary"
            size="sm"
            onClick={() => setTelemetryModalOpen(false)}
          >
            Close
          </Button>
        </DialogFooter>
      </Dialog>
    </>
  );
}
