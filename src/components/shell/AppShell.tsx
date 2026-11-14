"use client";

import React, { useState } from "react";
import { Sidebar } from "./Sidebar";
import { TopHeader } from "./TopHeader";
import { ToastProvider } from "../ui/Toast";
import type { AlertDto } from "@/lib/fdr/types";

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
  onSelectAlertInstrument?: (fdrNumber: string) => void;
  portfolioMetrics?: PortfolioMetricsProp;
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
  onSelectAlertInstrument,
  portfolioMetrics,
}: AppShellProps) {
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [currentRole, setCurrentRole] = useState("Regulatory Scrutiny Officer");

  return (
    <ToastProvider>
      <div className="min-h-screen bg-[#F4F7FA] dark:bg-[#090D16] text-[#111827] dark:text-[#F8FAFC] flex flex-col antialiased transition-colors duration-200">
        {/* Accessible keyboard skip link */}
        <a
          href="#main-content"
          className="sr-only focus:not-sr-only focus:absolute focus:top-2 focus:left-2 focus:z-50 px-4 py-2 bg-white dark:bg-slate-900 border border-[#3758F9] text-[#3758F9] dark:text-blue-400 rounded-md text-xs font-bold font-mono shadow-md"
        >
          Skip to main content
        </a>

        {/* Left Fixed Desktop Sidebar (272px) & Responsive Mobile Drawer */}
        <Sidebar
          isOpen={sidebarOpen}
          onClose={() => setSidebarOpen(false)}
          currentRole={currentRole}
          onRoleChange={setCurrentRole}
          portfolioMetrics={portfolioMetrics}
        />

        {/* Main Operational Canvas with exact 272px desktop padding offset */}
        <div className="flex-1 flex flex-col min-w-0 lg:pl-[272px]">
          {/* 64px Sticky Top Header */}
          <TopHeader
            onToggleSidebar={() => setSidebarOpen((prev) => !prev)}
            currentRole={currentRole}
            searchQuery={searchQuery}
            onSearchChange={onSearchChange}
            alerts={alerts}
            unreadAlertsCount={unreadAlertsCount}
            onSelectAlertInstrument={onSelectAlertInstrument}
          />

          {/* Optional Page Title & Contextual Action Bar */}
          {(pageTitle || contextualActions) && (
            <div className="bg-white dark:bg-[#0B0F19] border-b border-[#E5E7EB] dark:border-slate-800 px-4 sm:px-6 lg:px-8 py-3.5 shadow-2xs">
              <div className="max-w-[1600px] mx-auto flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="min-w-0">
                  {pageTitle && (
                    <h1 className="text-base sm:text-lg font-bold tracking-tight text-[#111827] dark:text-white flex items-center gap-2 truncate">
                      <span className="h-2 w-2 rounded-full bg-[#3758F9] shrink-0" />
                      <span className="truncate">{pageTitle}</span>
                    </h1>
                  )}
                  {pageSubtitle && (
                    <p className="text-xs text-[#64748B] dark:text-slate-400 mt-0.5 truncate">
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
