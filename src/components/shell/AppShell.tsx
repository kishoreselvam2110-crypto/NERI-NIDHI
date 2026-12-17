"use client";

import React, { useState, useEffect } from "react";
import { Sidebar } from "./Sidebar";
import { TopHeader } from "./TopHeader";
import { ToastProvider } from "../ui/Toast";
import type { AlertDto, DatabaseConnectivityStatus, FdrSyncState } from "@/lib/fdr/types";
import { cn } from "@/lib/utils";

interface PortfolioMetricsProp {
  totalPledgedCapital?: number;
  activeInstrumentCount?: number;
  lienConfirmationRate?: number;
}

interface AppShellProps {
  children: React.ReactNode;
  pageTitle?: string;
  pageSubtitle?: string;
  contextualActions?: React.ReactNode;
  searchQuery?: string;
  onSearchChange?: (query: string) => void;
  alerts?: AlertDto[];
  unreadAlertsCount?: number;
  syncState?: FdrSyncState;
  connectivityStatus?: DatabaseConnectivityStatus;
  syncError?: string | null;
  isSyncing?: boolean;
  onSelectAlertInstrument?: (fdrNumber: string) => void;
  portfolioMetrics?: PortfolioMetricsProp;
  dataSource?: "database" | "synthetic_seed";
  initialRole?: string;
  lastSuccessfulSyncTime?: Date | null;
  lastSyncTime?: Date | null;
  intervalSeconds?: number;
  isPaused?: boolean;
  onRefresh?: () => void;
  isAuthenticated?: boolean;
  onSignOut?: () => void;
}

export function AppShell({
  children,
  pageTitle,
  pageSubtitle,
  contextualActions,
  searchQuery,
  onSearchChange,
  alerts,
  unreadAlertsCount,
  syncState,
  connectivityStatus,
  syncError,
  isSyncing,
  onSelectAlertInstrument,
  portfolioMetrics,
  dataSource = "database",
  initialRole,
  lastSuccessfulSyncTime,
  lastSyncTime,
  intervalSeconds,
  isPaused,
  onRefresh,
  isAuthenticated,
  onSignOut,
}: AppShellProps) {
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [isCollapsed, setIsCollapsed] = useState(false);
  const [currentRole, setCurrentRole] = useState(initialRole || "Regulatory Scrutiny Officer");

  useEffect(() => {
    try {
      const saved = localStorage.getItem("fdr-sidebar-collapsed");
      if (saved === "true") {
        setIsCollapsed(true);
      }
    } catch {
      // Storage unavailable in private browsing mode
    }
  }, []);

  const handleToggleCollapse = () => {
    setIsCollapsed((prev) => {
      const next = !prev;
      try {
        localStorage.setItem("fdr-sidebar-collapsed", String(next));
      } catch {}
      return next;
    });
  };

  return (
    <ToastProvider>
      <div className="min-h-screen bg-[#F4F7FB] dark:bg-[#080E1B] text-[#0F172A] dark:text-[#F0F5FF] flex flex-col antialiased transition-colors duration-200">
        {/* Accessible keyboard skip link */}
        <a
          href="#main-content"
          className="sr-only focus:not-sr-only focus:absolute focus:top-2 focus:left-2 focus:z-50 px-4 py-2 bg-white dark:bg-[#101A2B] border border-blue-600 dark:border-[#538BFF] text-blue-600 dark:text-[#538BFF] rounded-lg text-xs font-semibold shadow-md focus:outline-none focus:ring-2 focus:ring-[#538BFF]"
        >
          Skip to main content
        </a>

        {/* Left Desktop Sidebar & Responsive Mobile Drawer */}
        <Sidebar
          isOpen={sidebarOpen}
          onClose={() => setSidebarOpen(false)}
          currentRole={currentRole}
          onRoleChange={setCurrentRole}
          portfolioMetrics={portfolioMetrics}
          isCollapsed={isCollapsed}
          onToggleCollapse={handleToggleCollapse}
        />

        {/* Main Operational Canvas with dynamic desktop padding offset */}
        <div
          className={cn(
            "flex-1 flex flex-col min-w-0 transition-all duration-200",
            isCollapsed ? "lg:pl-[72px]" : "lg:pl-[272px]"
          )}
        >
          {/* 64px Sticky Top Header */}
          <TopHeader
            onToggleSidebar={() => setSidebarOpen((prev) => !prev)}
            currentRole={currentRole}
            searchQuery={searchQuery}
            onSearchChange={onSearchChange}
            alerts={alerts}
            unreadAlertsCount={unreadAlertsCount}
            syncState={syncState}
            connectivityStatus={connectivityStatus}
            syncError={syncError}
            isSyncing={isSyncing}
            onSelectAlertInstrument={onSelectAlertInstrument}
            dataSource={dataSource}
            lastSuccessfulSyncTime={lastSuccessfulSyncTime}
            lastSyncTime={lastSyncTime}
            intervalSeconds={intervalSeconds}
            isPaused={isPaused}
            onRefresh={onRefresh}
            isAuthenticated={isAuthenticated}
            onSignOut={onSignOut}
          />

          {/* Optional Page Title & Contextual Action Bar */}
          {(pageTitle || contextualActions) && (
            <div className="bg-white dark:bg-[#0D1728]/85 border-b border-slate-200 dark:border-[#26364C] px-4 sm:px-6 lg:px-8 py-3.5">
              <div className="max-w-[1600px] mx-auto flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="min-w-0">
                  {pageTitle && (
                    <h1 className="text-base sm:text-lg font-bold tracking-tight text-slate-900 dark:text-[#F0F5FF] flex items-center gap-2 truncate">
                      <span className="h-2 w-2 rounded-full bg-blue-600 dark:bg-[#538BFF] shrink-0" />
                      <span className="truncate">{pageTitle}</span>
                    </h1>
                  )}
                  {pageSubtitle && (
                    <p className="text-xs text-slate-500 dark:text-[#A5B5CA] mt-0.5 truncate">
                      {pageSubtitle}
                    </p>
                  )}
                </div>

                {contextualActions && (
                  <div className="flex items-center gap-2.5 shrink-0 flex-wrap">
                    {contextualActions}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* Main Content Area */}
          <main
            id="main-content"
            className="flex-1 p-4 sm:p-6 lg:p-8 max-w-[1600px] w-full mx-auto space-y-6 min-w-0 overflow-x-hidden"
          >
            {children}
          </main>
        </div>
      </div>
    </ToastProvider>
  );
}
