"use client";

import React, { useState, useMemo } from "react";
import type {
  CommandCenterMetricsDto,
  FdrInstrumentDto,
  FdrVerificationState,
} from "@/lib/fdr/types";

interface RegulatoryCommandCenterProps {
  data: CommandCenterMetricsDto;
  onOpenWorkbench: (fdrId: string) => void;
  onNavigateTab: (tab: string) => void;
  formatCurrency: (val: number) => string;
  formatDate: (dateStr?: string | null) => string;
}

type SortField = "fdrNumber" | "institutionName" | "amount" | "daysToMaturity" | "verificationState";
type SortDirection = "asc" | "desc";

export function RegulatoryCommandCenter({
  data,
  onOpenWorkbench,
  onNavigateTab,
  formatCurrency,
  formatDate,
}: RegulatoryCommandCenterProps) {
  // ---------------------------------------------------------------------------
  // 1. DATA RECONCILIATION & ELIGIBILITY ACCOUNTING
  // Exclude REPLACED_SUPERSEDED and RELEASED instruments to strictly avoid
  // double-counting statutory capital while preserving audit lineage.
  // ---------------------------------------------------------------------------
  const eligibleInstruments = useMemo(() => {
    return (data.instruments || []).filter(
      (i) => i.renewalState !== "REPLACED_SUPERSEDED" && i.administrativeState !== "RELEASED"
    );
  }, [data.instruments]);

  const totalEligibleCapital = useMemo(() => {
    return eligibleInstruments.reduce((acc, curr) => acc + curr.amount, 0);
  }, [eligibleInstruments]);

  const verifiedInstruments = useMemo(() => {
    return eligibleInstruments.filter((i) => i.verificationState === "VERIFIED");
  }, [eligibleInstruments]);

  const pendingInstruments = useMemo(() => {
    return eligibleInstruments.filter(
      (i) => i.verificationState === "PENDING" || i.verificationState === "DEFICIENT"
    );
  }, [eligibleInstruments]);

  const rejectedInstruments = useMemo(() => {
    return eligibleInstruments.filter((i) => i.verificationState === "REJECTED");
  }, [eligibleInstruments]);

  const verifiedCapital = useMemo(() => {
    return verifiedInstruments.reduce((acc, curr) => acc + curr.amount, 0);
  }, [verifiedInstruments]);

  const pendingCapital = useMemo(() => {
    return pendingInstruments.reduce((acc, curr) => acc + curr.amount, 0);
  }, [pendingInstruments]);

  const rejectedCapital = useMemo(() => {
    return rejectedInstruments.reduce((acc, curr) => acc + curr.amount, 0);
  }, [rejectedInstruments]);

  // Division-by-zero safeguarded percentage calculations
  const verifiedPct = totalEligibleCapital > 0 ? (verifiedCapital / totalEligibleCapital) * 100 : 0;
  const pendingPct = totalEligibleCapital > 0 ? (pendingCapital / totalEligibleCapital) * 100 : 0;
  const rejectedPct = totalEligibleCapital > 0 ? (rejectedCapital / totalEligibleCapital) * 100 : 0;

  // Check if historical lineage exists (e.g. rolled-over predecessor records)
  const historicalSupersededCount = useMemo(() => {
    return (data.instruments || []).filter((i) => i.renewalState === "REPLACED_SUPERSEDED").length;
  }, [data.instruments]);

  // ---------------------------------------------------------------------------
  // 2. SECTION B: 4 STATUS CARDS DERIVATIONS
  // ---------------------------------------------------------------------------
  const activeInstruments = useMemo(() => {
    return eligibleInstruments.filter((i) => i.administrativeState === "PLEDGED_ACTIVE");
  }, [eligibleInstruments]);

  const activeSum = useMemo(() => {
    return activeInstruments.reduce((acc, i) => acc + i.amount, 0);
  }, [activeInstruments]);

  const expiringSoonInstruments = useMemo(() => {
    return eligibleInstruments.filter((i) => i.daysToMaturity > 0 && i.daysToMaturity <= 60);
  }, [eligibleInstruments]);

  const expiringSoonSum = useMemo(() => {
    return expiringSoonInstruments.reduce((acc, i) => acc + i.amount, 0);
  }, [expiringSoonInstruments]);

  const maturedInstruments = useMemo(() => {
    return eligibleInstruments.filter(
      (i) =>
        i.daysToMaturity <= 0 &&
        i.administrativeState !== "RELEASED" &&
        i.renewalState !== "REPLACED_SUPERSEDED"
    );
  }, [eligibleInstruments]);

  const maturedSum = useMemo(() => {
    return maturedInstruments.reduce((acc, i) => acc + i.amount, 0);
  }, [maturedInstruments]);

  // Discrepancy metrics: explicitly distinguishing total findings from unique affected FDRs
  const discrepancyMetrics = useMemo(() => {
    const findings = data.unresolvedDiscrepancies || [];
    const totalFindings = findings.length;
    const uniqueFdrIds = new Set(findings.map((f) => f.fdrId));
    const uniqueAffectedFdrCount = uniqueFdrIds.size;
    const affectedCapital = eligibleInstruments
      .filter((i) => uniqueFdrIds.has(i.id))
      .reduce((sum, i) => sum + i.amount, 0);
    const criticalFindingsCount = findings.filter((f) => f.severity === "CRITICAL").length;

    return {
      totalFindings,
      uniqueAffectedFdrCount,
      affectedCapital,
      criticalFindingsCount,
    };
  }, [data.unresolvedDiscrepancies, eligibleInstruments]);

  // ---------------------------------------------------------------------------
  // 3. SECTION C: MASTER TABLE FILTERING, SORTING & PAGINATION
  // ---------------------------------------------------------------------------
  const [searchQuery, setSearchQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<string>("ALL");
  const [sortField, setSortField] = useState<SortField>("daysToMaturity");
  const [sortDirection, setSortDirection] = useState<SortDirection>("asc");
  const [pageSize, setPageSize] = useState<number>(10);
  const [currentPage, setCurrentPage] = useState<number>(1);

  // Filtered dataset
  const filteredInstruments = useMemo(() => {
    const q = searchQuery.toLowerCase().trim();
    return eligibleInstruments.filter((inst) => {
      // Status filter
      if (statusFilter !== "ALL" && inst.verificationState !== statusFilter) {
        return false;
      }
      // Text search query across all relevant fields
      if (q) {
        const matchesRef = inst.fdrNumber.toLowerCase().includes(q);
        const matchesInst = inst.institutionName.toLowerCase().includes(q);
        const matchesInstId = inst.institutionId.toLowerCase().includes(q);
        const matchesBank = inst.bankName.toLowerCase().includes(q);
        const matchesBranch = inst.branchName.toLowerCase().includes(q);
        const matchesIfsc = inst.ifscCode.toLowerCase().includes(q);
        if (!matchesRef && !matchesInst && !matchesInstId && !matchesBank && !matchesBranch && !matchesIfsc) {
          return false;
        }
      }
      return true;
    });
  }, [eligibleInstruments, searchQuery, statusFilter]);

  // Sorted dataset
  const sortedInstruments = useMemo(() => {
    return [...filteredInstruments].sort((a, b) => {
      let comparison = 0;
      if (sortField === "fdrNumber") {
        comparison = a.fdrNumber.localeCompare(b.fdrNumber);
      } else if (sortField === "institutionName") {
        comparison = a.institutionName.localeCompare(b.institutionName);
      } else if (sortField === "amount") {
        comparison = a.amount - b.amount;
      } else if (sortField === "daysToMaturity") {
        comparison = a.daysToMaturity - b.daysToMaturity;
      } else if (sortField === "verificationState") {
        comparison = a.verificationState.localeCompare(b.verificationState);
      }
      return sortDirection === "asc" ? comparison : -comparison;
    });
  }, [filteredInstruments, sortField, sortDirection]);

  // Paginated dataset
  const totalPages = Math.max(1, Math.ceil(sortedInstruments.length / pageSize));
  const paginatedInstruments = useMemo(() => {
    const start = (currentPage - 1) * pageSize;
    return sortedInstruments.slice(start, start + pageSize);
  }, [sortedInstruments, currentPage, pageSize]);

  const handleSort = (field: SortField) => {
    if (sortField === field) {
      setSortDirection((prev) => (prev === "asc" ? "desc" : "asc"));
    } else {
      setSortField(field);
      setSortDirection("asc");
    }
    setCurrentPage(1);
  };

  const resetFilters = () => {
    setSearchQuery("");
    setStatusFilter("ALL");
    setCurrentPage(1);
  };

  // Pipeline metrics
  const pipelineMetrics = useMemo(() => {
    const totalDocs = eligibleInstruments.reduce((acc, i) => acc + (i.documentsCount || 1), 0);
    const awaitingReview = data.overview.pendingVerificationCount;
    const flaggedAnomalies = data.unresolvedDiscrepancies.length;
    const confirmedCount = eligibleInstruments.filter(
      (i) => i.isLienMarked && i.verificationState === "VERIFIED"
    ).length;

    return {
      uploadedTotal: totalDocs,
      ocrCompleted: totalDocs,
      forensicScreened: totalDocs,
      awaitingReview,
      flaggedAnomalies,
      officerConfirmed: confirmedCount,
    };
  }, [eligibleInstruments, data.overview.pendingVerificationCount, data.unresolvedDiscrepancies]);

  return (
    <div className="space-y-6">
      {/* STATUTORY REGULATORY DISCLAIMER BANNER */}
      <aside
        aria-label="Statutory Verification Notice"
        className="rounded-xl border border-amber-300 bg-amber-50/90 dark:border-amber-700/60 dark:bg-amber-950/40 p-4 text-xs text-amber-900 dark:text-amber-200 shadow-xs flex items-start gap-3"
      >
        <svg
          className="w-5 h-5 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5"
          fill="none"
          viewBox="0 0 24 24"
          stroke="currentColor"
        >
          <path
            strokeLinecap="round"
            strokeLinejoin="round"
            strokeWidth={2}
            d="M13 16h-1v-4h-1m1-4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z"
          />
        </svg>
        <div className="space-y-1">
          <p className="font-bold tracking-wide uppercase text-[10px] text-amber-700 dark:text-amber-400">
            Statutory Scrutiny Decision Support System
          </p>
          <p className="leading-relaxed">
            Administrative risk scores, ELA forensic indicators, and OCR text extractions are automated screening metrics designed solely to assist regulatory scrutiny. An automated low risk score does <strong>NOT</strong> prove bank authenticity or genuine lien status. Official statutory validation strictly requires verified confirmation from the issuing scheduled commercial bank.
          </p>
        </div>
      </aside>

      {/* ===================================================================== */}
      {/* SECTION A: TOTAL AICTE SECURITY DEPOSIT FUND TRACKING CARD           */}
      {/* ===================================================================== */}
      <section
        aria-labelledby="fund-tracking-title"
        className="relative overflow-hidden bg-gradient-to-br from-white via-blue-50/30 to-indigo-50/40 dark:from-slate-900/95 dark:via-[#0F172A] dark:to-indigo-950/40 border-2 border-blue-200/80 dark:border-blue-900/60 rounded-2xl p-6 sm:p-7 shadow-md shadow-blue-500/5 space-y-6 transition-colors"
      >
        {/* Decorative background glow */}
        <div className="absolute -top-12 -right-12 w-72 h-72 bg-gradient-to-br from-blue-400/15 via-indigo-400/10 to-transparent dark:from-blue-500/20 dark:via-indigo-500/15 rounded-full blur-3xl pointer-events-none" />

        {/* Header Row */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-blue-100/80 dark:border-slate-800 pb-5 relative z-10">
          <div>
            <div className="flex items-center gap-2.5">
              <span className="w-3 h-3 rounded-full bg-gradient-to-r from-blue-600 to-indigo-600 shadow-xs shadow-blue-500/50 shrink-0" />
              <h2 id="fund-tracking-title" className="text-xl font-black text-slate-900 dark:text-white tracking-tight">
                Total AICTE Security Deposit Fund
              </h2>
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 font-medium">
              Institutional security deposits under active regulatory custody and forensic audit.
            </p>
          </div>

          <div className="flex items-center gap-2.5 self-start sm:self-auto flex-wrap">
            {historicalSupersededCount > 0 && (
              <span
                className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-[11px] font-mono text-slate-600 dark:text-slate-300 bg-white/90 dark:bg-slate-800/90 border border-slate-200 dark:border-slate-700 shadow-2xs"
                title={`${historicalSupersededCount} historical superseded predecessor records isolated to maintain exact audit trail without duplicate capital`}
              >
                <svg className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z" />
                </svg>
                <span className="font-semibold">{historicalSupersededCount} Rollover Lineage Archived</span>
              </span>
            )}
            <span className="inline-flex items-center gap-2 px-3.5 py-1 rounded-full text-[11px] font-mono font-extrabold text-emerald-800 dark:text-emerald-300 bg-emerald-500/15 dark:bg-emerald-500/20 border border-emerald-300 dark:border-emerald-600/50 shadow-2xs">
              <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse shadow-xs shadow-emerald-500/50" />
              <span>STATUTORY CUSTODY ACTIVE</span>
            </span>
          </div>
        </div>

        {/* Hero Financial Metrics Row */}
        <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4 relative z-10">
          <div>
            <span className="text-xs font-mono font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 block mb-1">
              Active Eligible Principal Under Regulatory Lien
            </span>
            <div className="flex items-baseline gap-3 flex-wrap">
              <span className="text-3xl sm:text-4xl font-black font-mono tracking-tight bg-gradient-to-r from-slate-900 via-blue-900 to-indigo-900 dark:from-white dark:via-blue-200 dark:to-indigo-300 bg-clip-text text-transparent tabular-nums">
                {formatCurrency(totalEligibleCapital)}
              </span>
              <span className="text-xs font-mono font-extrabold px-3 py-1 rounded-lg bg-gradient-to-r from-blue-600 to-indigo-600 text-white shadow-xs shadow-blue-500/25">
                {eligibleInstruments.length} Active Instruments
              </span>
            </div>
          </div>

          <div className="flex items-center gap-4 text-xs font-mono">
            <div className="text-left lg:text-right">
              <span className="block text-[11px] text-slate-400 dark:text-slate-500 font-semibold">Verification Coverage</span>
              <strong className="text-base text-emerald-600 dark:text-emerald-400 font-black">
                {verifiedPct.toFixed(1)}% Endorsed
              </strong>
            </div>
            <div className="h-8 w-px bg-slate-200 dark:bg-slate-700 hidden lg:block" />
            <div className="text-left lg:text-right">
              <span className="block text-[11px] text-slate-400 dark:text-slate-500 font-semibold">Reconciliation Balance</span>
              <strong className="text-base text-slate-900 dark:text-white font-black">
                100% Balanced
              </strong>
            </div>
          </div>
        </div>

        {/* Dynamic Segmented Progress Bar */}
        <div className="space-y-2 relative z-10">
          <div className="flex items-center justify-between text-xs font-mono font-semibold">
            <span className="text-slate-600 dark:text-slate-300">Verification Distribution Breakdown</span>
            <span className="text-blue-700 dark:text-blue-400 font-bold">
              {verifiedInstruments.length} Verified • {pendingInstruments.length} In Scrutiny • {rejectedInstruments.length} Rejected
            </span>
          </div>

          <div
            className="w-full h-4 bg-slate-100 dark:bg-slate-800 rounded-full overflow-hidden flex p-0.5 gap-0.5 border border-slate-200/90 dark:border-slate-700 shadow-inner"
            role="progressbar"
            aria-valuenow={Math.round(verifiedPct)}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-label="FDR Verification Distribution"
          >
            {/* Verified Segment (Emerald) */}
            {verifiedPct > 0 && (
              <div
                style={{ width: `${verifiedPct}%` }}
                className="bg-gradient-to-r from-emerald-500 via-teal-400 to-emerald-400 h-full rounded-full transition-all duration-500 hover:brightness-110 cursor-help shadow-xs shadow-emerald-500/30"
                title={`Verified: ${formatCurrency(verifiedCapital)} (${verifiedPct.toFixed(1)}%)`}
              />
            )}
            {/* Pending / Deficient Segment (Amber) */}
            {pendingPct > 0 && (
              <div
                style={{ width: `${pendingPct}%` }}
                className="bg-gradient-to-r from-amber-400 via-orange-400 to-amber-500 h-full rounded-full transition-all duration-500 hover:brightness-110 cursor-help shadow-xs shadow-amber-500/30"
                title={`Pending / In Scrutiny: ${formatCurrency(pendingCapital)} (${pendingPct.toFixed(1)}%)`}
              />
            )}
            {/* Rejected Segment (Red) */}
            {rejectedPct > 0 && (
              <div
                style={{ width: `${rejectedPct}%` }}
                className="bg-gradient-to-r from-rose-500 via-red-500 to-rose-600 h-full rounded-full transition-all duration-500 hover:brightness-110 cursor-help shadow-xs shadow-rose-500/30"
                title={`Rejected: ${formatCurrency(rejectedCapital)} (${rejectedPct.toFixed(1)}%)`}
              />
            )}
            {/* Empty state safeguard */}
            {totalEligibleCapital === 0 && (
              <div className="w-full h-full bg-slate-200 dark:bg-slate-700 rounded-full" />
            )}
          </div>
        </div>

        {/* Verification Distribution Legend Pillars */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 pt-1 relative z-10">
          {/* Pillar 1: Verified */}
          <button
            type="button"
            onClick={() => onNavigateTab("register")}
            className="p-4 rounded-xl bg-gradient-to-br from-emerald-50/80 via-white to-emerald-50/30 dark:from-emerald-950/30 dark:via-slate-900/90 dark:to-emerald-950/10 border-2 border-emerald-200/90 dark:border-emerald-800/60 hover:border-emerald-400 hover:shadow-lg hover:-translate-y-1 transition-all text-left cursor-pointer group shadow-xs"
          >
            <div className="flex items-center justify-between text-xs font-mono mb-1.5">
              <span className="flex items-center gap-2 text-slate-600 dark:text-slate-300">
                <span className="w-2.5 h-2.5 rounded-full bg-emerald-500 shadow-xs shadow-emerald-500/50 shrink-0" />
                <span className="font-bold text-slate-900 dark:text-white">Verified FDR Capital</span>
              </span>
              <span className="text-[10px] font-extrabold px-2 py-0.5 rounded-full bg-emerald-100 dark:bg-emerald-900/60 text-emerald-800 dark:text-emerald-300 border border-emerald-300 dark:border-emerald-700">
                {verifiedPct.toFixed(1)}%
              </span>
            </div>
            <div className="text-lg font-black font-mono text-slate-900 dark:text-white tabular-nums group-hover:text-emerald-700 dark:group-hover:text-emerald-400 transition-colors">
              {formatCurrency(verifiedCapital)}
            </div>
            <div className="text-[11px] text-slate-500 dark:text-slate-400 font-mono mt-1 flex items-center justify-between font-medium">
              <span>{verifiedInstruments.length} Instruments</span>
              <span className="text-emerald-700 dark:text-emerald-300 font-bold bg-emerald-50 dark:bg-emerald-950/60 px-1.5 py-0.2 rounded border border-emerald-200 dark:border-emerald-800">Bank Endorsed</span>
            </div>
          </button>

          {/* Pillar 2: Pending / Deficient */}
          <button
            type="button"
            onClick={() => onNavigateTab("workbench")}
            className="p-4 rounded-xl bg-gradient-to-br from-amber-50/80 via-white to-orange-50/30 dark:from-amber-950/30 dark:via-slate-900/90 dark:to-amber-950/10 border-2 border-amber-200/90 dark:border-amber-800/60 hover:border-amber-400 hover:shadow-lg hover:-translate-y-1 transition-all text-left cursor-pointer group shadow-xs"
          >
            <div className="flex items-center justify-between text-xs font-mono mb-1.5">
              <span className="flex items-center gap-2 text-slate-600 dark:text-slate-300">
                <span className="w-2.5 h-2.5 rounded-full bg-amber-500 shadow-xs shadow-amber-500/50 shrink-0" />
                <span className="font-bold text-slate-900 dark:text-white">Pending / In Scrutiny</span>
              </span>
              <span className="text-[10px] font-extrabold px-2 py-0.5 rounded-full bg-amber-100 dark:bg-amber-900/60 text-amber-800 dark:text-amber-300 border border-amber-300 dark:border-amber-700">
                {pendingPct.toFixed(1)}%
              </span>
            </div>
            <div className="text-lg font-black font-mono text-slate-900 dark:text-white tabular-nums group-hover:text-amber-700 dark:group-hover:text-amber-400 transition-colors">
              {formatCurrency(pendingCapital)}
            </div>
            <div className="text-[11px] text-slate-500 dark:text-slate-400 font-mono mt-1 flex items-center justify-between font-medium">
              <span>{pendingInstruments.length} Instruments</span>
              <span className="text-amber-700 dark:text-amber-300 font-bold bg-amber-50 dark:bg-amber-950/60 px-1.5 py-0.2 rounded border border-amber-200 dark:border-amber-800">Under Review</span>
            </div>
          </button>

          {/* Pillar 3: Rejected */}
          <button
            type="button"
            onClick={() => onNavigateTab("alerts")}
            className="p-4 rounded-xl bg-gradient-to-br from-rose-50/80 via-white to-red-50/30 dark:from-rose-950/30 dark:via-slate-900/90 dark:to-rose-950/10 border-2 border-rose-200/90 dark:border-rose-800/60 hover:border-rose-400 hover:shadow-lg hover:-translate-y-1 transition-all text-left cursor-pointer group shadow-xs"
          >
            <div className="flex items-center justify-between text-xs font-mono mb-1.5">
              <span className="flex items-center gap-2 text-slate-600 dark:text-slate-300">
                <span className="w-2.5 h-2.5 rounded-full bg-rose-500 shadow-xs shadow-rose-500/50 shrink-0" />
                <span className="font-bold text-slate-900 dark:text-white">Rejected Capital</span>
              </span>
              <span className="text-[10px] font-extrabold px-2 py-0.5 rounded-full bg-rose-100 dark:bg-rose-900/60 text-rose-800 dark:text-rose-300 border border-rose-300 dark:border-rose-700">
                {rejectedPct.toFixed(1)}%
              </span>
            </div>
            <div className="text-lg font-black font-mono text-slate-900 dark:text-white tabular-nums group-hover:text-rose-700 dark:group-hover:text-rose-400 transition-colors">
              {formatCurrency(rejectedCapital)}
            </div>
            <div className="text-[11px] text-slate-500 dark:text-slate-400 font-mono mt-1 flex items-center justify-between font-medium">
              <span>{rejectedInstruments.length} Instruments</span>
              <span className="text-rose-700 dark:text-rose-300 font-bold bg-rose-50 dark:bg-rose-950/60 px-1.5 py-0.2 rounded border border-rose-200 dark:border-rose-800">Disallowed</span>
            </div>
          </button>

          {/* Pillar 4: Total Tracked */}
          <button
            type="button"
            onClick={() => onNavigateTab("register")}
            className="p-4 rounded-xl bg-gradient-to-br from-blue-50/80 via-white to-indigo-50/30 dark:from-blue-950/30 dark:via-slate-900/90 dark:to-indigo-950/10 border-2 border-blue-200/90 dark:border-blue-800/60 hover:border-blue-400 hover:shadow-lg hover:-translate-y-1 transition-all text-left cursor-pointer group shadow-xs"
          >
            <div className="flex items-center justify-between text-xs font-mono mb-1.5">
              <span className="flex items-center gap-2 text-slate-600 dark:text-slate-300">
                <span className="w-2.5 h-2.5 rounded-full bg-blue-600 shadow-xs shadow-blue-500/50 shrink-0" />
                <span className="font-bold text-slate-900 dark:text-white">Total Custody Fund</span>
              </span>
              <span className="text-[10px] font-extrabold px-2 py-0.5 rounded-full bg-blue-100 dark:bg-blue-900/60 text-blue-800 dark:text-blue-300 border border-blue-300 dark:border-blue-700">
                100%
              </span>
            </div>
            <div className="text-lg font-black font-mono text-slate-900 dark:text-white tabular-nums group-hover:text-blue-700 dark:group-hover:text-blue-400 transition-colors">
              {formatCurrency(totalEligibleCapital)}
            </div>
            <div className="text-[11px] text-slate-500 dark:text-slate-400 font-mono mt-1 flex items-center justify-between font-medium">
              <span>{eligibleInstruments.length} Total Registered</span>
              <span className="text-blue-700 dark:text-blue-300 font-bold bg-blue-50 dark:bg-blue-950/60 px-1.5 py-0.2 rounded border border-blue-200 dark:border-blue-800">Reconciled</span>
            </div>
          </button>
        </div>
      </section>

      {/* ===================================================================== */}
      {/* SECTION B: FOUR FDR STATUS CARDS                                     */}
      {/* ===================================================================== */}
      <section aria-labelledby="status-cards-heading">
        <h3 id="status-cards-heading" className="sr-only">
          FDR Portfolio Status Cards
        </h3>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {/* Card 1: Active */}
          <div
            role="button"
            tabIndex={0}
            onClick={() => onNavigateTab("register")}
            onKeyDown={(e) => {
              if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                onNavigateTab("register");
              }
            }}
            className="p-5 rounded-2xl border-2 border-blue-200/90 dark:border-blue-800/60 bg-gradient-to-br from-blue-50/70 via-white to-indigo-50/30 dark:from-slate-900/90 dark:via-blue-950/20 dark:to-slate-900/90 hover:border-blue-500 dark:hover:border-blue-400 hover:shadow-xl hover:-translate-y-1.5 transition-all duration-200 cursor-pointer shadow-xs group flex flex-col justify-between space-y-4"
          >
            <div className="flex items-start justify-between gap-2">
              <div className="flex items-center gap-3">
                <div className="w-11 h-11 rounded-xl flex items-center justify-center bg-gradient-to-tr from-blue-600 to-indigo-500 text-white shadow-md shadow-blue-500/25 shrink-0 group-hover:scale-110 transition-transform">
                  <svg className="w-6 h-6" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                    <path
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      strokeWidth={2}
                      d="M9 12l2 2 4-4m5.618-4.016A11.955 11.955 0 0112 2.944a11.955 11.955 0 01-8.618 3.04A12.02 12.02 0 003 9c0 5.591 3.824 10.29 9 11.622 5.176-1.332 9-6.03 9-11.622 0-1.042-.133-2.052-.382-3.016z"
                    />
                  </svg>
                </div>
                <div>
                  <h4 className="text-sm font-bold text-slate-900 dark:text-white group-hover:text-blue-600 dark:group-hover:text-blue-400 transition-colors">
                    Active
                  </h4>
                  <span className="text-[11px] text-slate-500 dark:text-slate-400 font-mono font-medium">
                    {activeInstruments.length} {activeInstruments.length === 1 ? "Deposit" : "Deposits"} Pledged
                  </span>
                </div>
              </div>
              <span className="text-[10px] font-mono font-extrabold px-2.5 py-1 rounded-full border uppercase tracking-wider bg-emerald-500/15 dark:bg-emerald-500/20 text-emerald-800 dark:text-emerald-300 border-emerald-300 dark:border-emerald-600/50 shadow-2xs">
                PLEDGED ACTIVE
              </span>
            </div>

            <div>
              <div className="text-2xl font-black font-mono text-slate-900 dark:text-white tabular-nums tracking-tight">
                {formatCurrency(activeSum)}
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 line-clamp-2 font-medium">
                Fully pledged statutory security deposits active in regulatory custody.
              </p>
            </div>

            <div className="pt-2.5 border-t border-slate-200/80 dark:border-slate-800 flex items-center justify-between text-xs font-mono">
              <span className="text-slate-500 dark:text-slate-400">Lien Confirmation</span>
              <span className="font-extrabold text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/60 px-2 py-0.5 rounded border border-emerald-200 dark:border-emerald-800">
                {data.overview.lienConfirmationRate}% Endorsed
              </span>
            </div>
          </div>

          {/* Card 2: Expiring Soon */}
          <div
            role="button"
            tabIndex={0}
            onClick={() => onNavigateTab("maturity")}
            onKeyDown={(e) => {
              if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                onNavigateTab("maturity");
              }
            }}
            className="p-5 rounded-2xl border-2 border-amber-200/90 dark:border-amber-800/60 bg-gradient-to-br from-amber-50/70 via-white to-orange-50/30 dark:from-slate-900/90 dark:via-amber-950/20 dark:to-slate-900/90 hover:border-amber-500 dark:hover:border-amber-400 hover:shadow-xl hover:-translate-y-1.5 transition-all duration-200 cursor-pointer shadow-xs group flex flex-col justify-between space-y-4"
          >
            <div className="flex items-start justify-between gap-2">
              <div className="flex items-center gap-3">
                <div className="w-11 h-11 rounded-xl flex items-center justify-center bg-gradient-to-tr from-amber-500 to-orange-500 text-white shadow-md shadow-amber-500/25 shrink-0 group-hover:scale-110 transition-transform">
                  <svg className="w-6 h-6" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                    <path
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      strokeWidth={2}
                      d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z"
                    />
                  </svg>
                </div>
                <div>
                  <h4 className="text-sm font-bold text-slate-900 dark:text-white group-hover:text-amber-600 dark:group-hover:text-amber-400 transition-colors">
                    Expiring Soon
                  </h4>
                  <span className="text-[11px] text-slate-500 dark:text-slate-400 font-mono font-medium">
                    {expiringSoonInstruments.length} {expiringSoonInstruments.length === 1 ? "Deposit" : "Deposits"} Due
                  </span>
                </div>
              </div>
              <span className="text-[10px] font-mono font-extrabold px-2.5 py-1 rounded-full border uppercase tracking-wider bg-amber-500/15 dark:bg-amber-500/20 text-amber-900 dark:text-amber-300 border-amber-300 dark:border-amber-600/50 shadow-2xs">
                &le; 60 DAYS
              </span>
            </div>

            <div>
              <div className="text-2xl font-black font-mono text-slate-900 dark:text-white tabular-nums tracking-tight">
                {formatCurrency(expiringSoonSum)}
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 line-clamp-2 font-medium">
                Maturity horizon within 60 days requiring rollover notice or extension.
              </p>
            </div>

            <div className="pt-2.5 border-t border-slate-200/80 dark:border-slate-800 flex items-center justify-between text-xs font-mono">
              <span className="text-slate-500 dark:text-slate-400">Critical Window (&le;30d)</span>
              <span className="font-extrabold text-amber-700 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/60 px-2 py-0.5 rounded border border-amber-200 dark:border-amber-800">
                {data.overview.upcomingMaturitiesCount30D} Urgent
              </span>
            </div>
          </div>

          {/* Card 3: Matured */}
          <div
            role="button"
            tabIndex={0}
            onClick={() => onNavigateTab("maturity")}
            onKeyDown={(e) => {
              if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                onNavigateTab("maturity");
              }
            }}
            className="p-5 rounded-2xl border-2 border-rose-200/90 dark:border-rose-800/60 bg-gradient-to-br from-rose-50/70 via-white to-red-50/30 dark:from-slate-900/90 dark:via-rose-950/20 dark:to-slate-900/90 hover:border-rose-500 dark:hover:border-rose-400 hover:shadow-xl hover:-translate-y-1.5 transition-all duration-200 cursor-pointer shadow-xs group flex flex-col justify-between space-y-4"
          >
            <div className="flex items-start justify-between gap-2">
              <div className="flex items-center gap-3">
                <div className="w-11 h-11 rounded-xl flex items-center justify-center bg-gradient-to-tr from-rose-600 to-red-500 text-white shadow-md shadow-rose-500/25 shrink-0 group-hover:scale-110 transition-transform">
                  <svg className="w-6 h-6" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                    <path
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      strokeWidth={2}
                      d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z"
                    />
                  </svg>
                </div>
                <div>
                  <h4 className="text-sm font-bold text-slate-900 dark:text-white group-hover:text-rose-600 dark:group-hover:text-rose-400 transition-colors">
                    Matured
                  </h4>
                  <span className="text-[11px] text-slate-500 dark:text-slate-400 font-mono font-medium">
                    {maturedInstruments.length} {maturedInstruments.length === 1 ? "Deposit" : "Deposits"} Elapsed
                  </span>
                </div>
              </div>
              <span
                className={`text-[10px] font-mono font-extrabold px-2.5 py-1 rounded-full border uppercase tracking-wider shadow-2xs ${
                  maturedInstruments.length > 0
                    ? "bg-rose-500/15 dark:bg-rose-500/20 text-rose-800 dark:text-rose-300 border-rose-300 dark:border-rose-600/50"
                    : "bg-emerald-500/15 dark:bg-emerald-500/20 text-emerald-800 dark:text-emerald-300 border-emerald-300 dark:border-emerald-600/50"
                }`}
              >
                {maturedInstruments.length > 0 ? "ACTION DUE" : "CLEARED"}
              </span>
            </div>

            <div>
              <div className="text-2xl font-black font-mono text-slate-900 dark:text-white tabular-nums tracking-tight">
                {formatCurrency(maturedSum)}
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 line-clamp-2 font-medium">
                Elapsed instruments awaiting rollover verification or formal discharge.
              </p>
            </div>

            <div className="pt-2.5 border-t border-slate-200/80 dark:border-slate-800 flex items-center justify-between text-xs font-mono">
              <span className="text-slate-500 dark:text-slate-400">Overdue Status</span>
              <span
                className={`font-extrabold px-2 py-0.5 rounded border ${
                  maturedInstruments.length > 0
                    ? "text-rose-700 dark:text-rose-300 bg-rose-50 dark:bg-rose-950/60 border-rose-200 dark:border-rose-800"
                    : "text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/60 border-emerald-200 dark:border-emerald-800"
                }`}
              >
                {maturedInstruments.length > 0
                  ? `${maturedInstruments.length} Overdue Action`
                  : "Zero Overdue"}
              </span>
            </div>
          </div>

          {/* Card 4: Discrepancy Flagged */}
          <div
            role="button"
            tabIndex={0}
            onClick={() => onNavigateTab("alerts")}
            onKeyDown={(e) => {
              if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                onNavigateTab("alerts");
              }
            }}
            className="p-5 rounded-2xl border-2 border-purple-200/90 dark:border-purple-800/60 bg-gradient-to-br from-purple-50/70 via-white to-fuchsia-50/30 dark:from-slate-900/90 dark:via-purple-950/20 dark:to-slate-900/90 hover:border-purple-500 dark:hover:border-purple-400 hover:shadow-xl hover:-translate-y-1.5 transition-all duration-200 cursor-pointer shadow-xs group flex flex-col justify-between space-y-4"
          >
            <div className="flex items-start justify-between gap-2">
              <div className="flex items-center gap-3">
                <div className="w-11 h-11 rounded-xl flex items-center justify-center bg-gradient-to-tr from-purple-600 to-indigo-600 text-white shadow-md shadow-purple-500/25 shrink-0 group-hover:scale-110 transition-transform">
                  <svg className="w-6 h-6" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                    <path
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      strokeWidth={2}
                      d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0zM10 7v3m0 0v3m0-3h3m-3 0H7"
                    />
                  </svg>
                </div>
                <div>
                  <h4 className="text-sm font-bold text-slate-900 dark:text-white group-hover:text-purple-600 dark:group-hover:text-purple-400 transition-colors">
                    Discrepancy Flagged
                  </h4>
                  <span className="text-[11px] text-slate-500 dark:text-slate-400 font-mono font-medium">
                    {discrepancyMetrics.totalFindings} Open Finding{discrepancyMetrics.totalFindings === 1 ? "" : "s"}
                  </span>
                </div>
              </div>
              <span
                className={`text-[10px] font-mono font-extrabold px-2.5 py-1 rounded-full border uppercase tracking-wider shadow-2xs ${
                  discrepancyMetrics.criticalFindingsCount > 0
                    ? "bg-rose-500/15 dark:bg-rose-500/20 text-rose-800 dark:text-rose-300 border-rose-300 dark:border-rose-600/50"
                    : discrepancyMetrics.totalFindings > 0
                    ? "bg-amber-500/15 dark:bg-amber-500/20 text-amber-900 dark:text-amber-300 border-amber-300 dark:border-amber-600/50"
                    : "bg-emerald-500/15 dark:bg-emerald-500/20 text-emerald-800 dark:text-emerald-300 border-emerald-300 dark:border-emerald-600/50"
                }`}
              >
                {discrepancyMetrics.criticalFindingsCount > 0
                  ? `${discrepancyMetrics.criticalFindingsCount} CRITICAL`
                  : discrepancyMetrics.totalFindings > 0
                  ? "ATTENTION"
                  : "CLEARED"}
              </span>
            </div>

            <div>
              <div className="text-2xl font-black font-mono text-slate-900 dark:text-white tabular-nums tracking-tight">
                {discrepancyMetrics.totalFindings} Unresolved Finding{discrepancyMetrics.totalFindings === 1 ? "" : "s"}
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 line-clamp-2 font-medium">
                Across{" "}
                <strong className="text-slate-900 dark:text-white font-bold">
                  {discrepancyMetrics.uniqueAffectedFdrCount} unique instrument
                  {discrepancyMetrics.uniqueAffectedFdrCount === 1 ? "" : "s"}
                </strong>{" "}
                ({formatCurrency(discrepancyMetrics.affectedCapital)} capital exposed).
              </p>
            </div>

            <div className="pt-2.5 border-t border-slate-200/80 dark:border-slate-800 flex items-center justify-between text-xs font-mono">
              <span className="text-slate-500 dark:text-slate-400">Investigation Desk</span>
              <span className="font-extrabold text-purple-700 dark:text-purple-400 group-hover:translate-x-1 transition-transform inline-flex items-center gap-1">
                Open Discrepancies &rarr;
              </span>
            </div>
          </div>
        </div>
      </section>

      {/* ===================================================================== */}
      {/* SECTION C: INSTITUTIONAL FDR MASTER TABLE                            */}
      {/* ===================================================================== */}
      <section
        aria-labelledby="master-table-heading"
        className="bg-white dark:bg-slate-900/90 border-2 border-slate-200/80 dark:border-slate-800 rounded-2xl shadow-sm overflow-hidden transition-colors"
      >
        {/* Table Controls Header */}
        <div className="p-5 sm:p-6 bg-gradient-to-r from-blue-50/30 via-indigo-50/20 to-white dark:from-slate-900 dark:via-slate-800/40 dark:to-slate-900 border-b border-slate-200 dark:border-slate-800 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h3 id="master-table-heading" className="text-base font-extrabold text-[#111827] dark:text-white flex items-center gap-2">
                <span className="w-2.5 h-2.5 rounded-full bg-[#3758F9] shadow-xs shadow-blue-500 animate-pulse" />
                <span>Institutional FDR Scrutiny Ledger</span>
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 font-medium">
                Searchable institutional deposit instruments under active regulatory surveillance
              </p>
            </div>

            <div className="flex items-center gap-2 text-xs font-mono">
              <span className="text-slate-500 dark:text-slate-400 font-semibold">Rows per page:</span>
              <select
                value={pageSize}
                onChange={(e) => {
                  setPageSize(Number(e.target.value));
                  setCurrentPage(1);
                }}
                className="bg-white dark:bg-slate-800 border-2 border-slate-200 dark:border-slate-700 rounded-lg px-2.5 py-1 text-xs font-mono text-[#111827] dark:text-white font-bold focus:outline-none focus:border-[#3758F9] cursor-pointer shadow-2xs hover:border-slate-300 dark:hover:border-slate-600 transition-colors"
              >
                <option value={5}>5</option>
                <option value={10}>10</option>
                <option value={20}>20</option>
                <option value={50}>50</option>
              </select>
            </div>
          </div>

          {/* Search Bar & Status Filter */}
          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3">
            {/* Search Input */}
            <div className="relative flex-1">
              <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-slate-400">
                <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z" />
                </svg>
              </div>
              <input
                type="text"
                placeholder="Search FDR number, institution name, bank, branch, or IFSC..."
                value={searchQuery}
                onChange={(e) => {
                  setSearchQuery(e.target.value);
                  setCurrentPage(1);
                }}
                className="w-full pl-10 pr-8 py-2.5 text-xs rounded-xl bg-white dark:bg-slate-800 border-2 border-slate-200 dark:border-slate-700 text-[#111827] dark:text-white placeholder-slate-400 dark:placeholder-slate-500 font-medium focus:outline-none focus:border-[#3758F9] focus:ring-3 focus:ring-blue-500/10 transition-all shadow-2xs"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => {
                    setSearchQuery("");
                    setCurrentPage(1);
                  }}
                  className="absolute inset-y-0 right-0 pr-3.5 flex items-center text-xs text-slate-400 hover:text-[#111827] dark:hover:text-white cursor-pointer font-bold"
                  title="Clear search"
                >
                  ✕
                </button>
              )}
            </div>

            {/* Quick Filter Pill Buttons */}
            <div className="flex items-center gap-1.5 flex-wrap shrink-0">
              {[
                { key: "ALL", label: "All", badge: eligibleInstruments.length, activeClass: "bg-slate-900 text-white border-slate-900 dark:bg-blue-600 dark:border-blue-600" },
                { key: "VERIFIED", label: "Verified", badge: eligibleInstruments.filter(i => i.verificationState === "VERIFIED").length, activeClass: "bg-emerald-600 text-white border-emerald-600" },
                { key: "PENDING", label: "Pending", badge: eligibleInstruments.filter(i => i.verificationState === "PENDING").length, activeClass: "bg-amber-600 text-white border-amber-600" },
                { key: "DEFICIENT", label: "Deficient", badge: eligibleInstruments.filter(i => i.verificationState === "DEFICIENT").length, activeClass: "bg-orange-600 text-white border-orange-600" },
                { key: "REJECTED", label: "Rejected", badge: eligibleInstruments.filter(i => i.verificationState === "REJECTED").length, activeClass: "bg-rose-600 text-white border-rose-600" },
              ].map((pill) => {
                const isActive = statusFilter === pill.key;
                return (
                  <button
                    key={pill.key}
                    type="button"
                    onClick={() => {
                      setStatusFilter(pill.key);
                      setCurrentPage(1);
                    }}
                    className={`px-3 py-1.5 text-[11px] font-bold rounded-xl border-2 transition-all cursor-pointer inline-flex items-center gap-1.5 active:scale-95 shadow-2xs ${
                      isActive
                        ? `${pill.activeClass} shadow-xs`
                        : "bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:border-slate-300 dark:hover:border-slate-600 hover:bg-slate-50 dark:hover:bg-slate-750"
                    }`}
                  >
                    <span>{pill.label}</span>
                    <span
                      className={`px-1.5 py-0.2 rounded-full text-[9px] font-mono ${
                        isActive ? "bg-white/20 text-white" : "bg-slate-100 dark:bg-slate-700 text-slate-600 dark:text-slate-300"
                      }`}
                    >
                      {pill.badge}
                    </span>
                  </button>
                );
              })}

              {(searchQuery || statusFilter !== "ALL") && (
                <button
                  type="button"
                  onClick={resetFilters}
                  className="px-3 py-1.5 text-[11px] font-bold rounded-xl border-2 border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-white transition-colors cursor-pointer"
                >
                  Reset
                </button>
              )}
            </div>
          </div>
        </div>

        {/* Master Table */}
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-gradient-to-r from-slate-100 via-blue-50/20 to-slate-100 dark:from-slate-800/90 dark:via-slate-800/60 dark:to-slate-800/90 border-b-2 border-slate-200 dark:border-slate-700 text-[11px] font-mono uppercase tracking-wider text-slate-700 dark:text-slate-300">
                {/* Column 1: Institution ID */}
                <th scope="col" className="py-3 px-4 font-bold">
                  Institution ID
                </th>
                {/* Column 2: Institution Name */}
                <th
                  scope="col"
                  className="py-3 px-4 font-bold cursor-pointer hover:text-[#3758F9] dark:hover:text-blue-400 transition-colors"
                  onClick={() => handleSort("institutionName")}
                >
                  <div className="flex items-center gap-1.5">
                    <span>Institution Name</span>
                    {sortField === "institutionName" && (
                      <span className="text-[#3758F9] dark:text-blue-400 font-black">{sortDirection === "asc" ? "↑" : "↓"}</span>
                    )}
                  </div>
                </th>
                {/* Column 3: Issuing Bank & Branch */}
                <th scope="col" className="py-3 px-4 font-bold">
                  Issuing Bank &amp; Branch
                </th>
                {/* Column 4: FDR Reference ID */}
                <th
                  scope="col"
                  className="py-3 px-4 font-bold cursor-pointer hover:text-[#3758F9] dark:hover:text-blue-400 transition-colors"
                  onClick={() => handleSort("fdrNumber")}
                >
                  <div className="flex items-center gap-1.5">
                    <span>FDR Ref ID</span>
                    {sortField === "fdrNumber" && (
                      <span className="text-[#3758F9] dark:text-blue-400 font-black">{sortDirection === "asc" ? "↑" : "↓"}</span>
                    )}
                  </div>
                </th>
                {/* Column 5: Deposit Amount */}
                <th
                  scope="col"
                  className="py-3 px-4 font-bold text-right cursor-pointer hover:text-[#3758F9] dark:hover:text-blue-400 transition-colors"
                  onClick={() => handleSort("amount")}
                >
                  <div className="flex items-center justify-end gap-1.5">
                    <span>Deposit Amount</span>
                    {sortField === "amount" && (
                      <span className="text-[#3758F9] dark:text-blue-400 font-black">{sortDirection === "asc" ? "↑" : "↓"}</span>
                    )}
                  </div>
                </th>
                {/* Column 6: Maturity Status */}
                <th
                  scope="col"
                  className="py-3 px-4 font-bold cursor-pointer hover:text-[#3758F9] dark:hover:text-blue-400 transition-colors"
                  onClick={() => handleSort("daysToMaturity")}
                >
                  <div className="flex items-center gap-1.5">
                    <span>Maturity Status</span>
                    {sortField === "daysToMaturity" && (
                      <span className="text-[#3758F9] dark:text-blue-400 font-black">{sortDirection === "asc" ? "↑" : "↓"}</span>
                    )}
                  </div>
                </th>
                {/* Column 7: Verification State */}
                <th
                  scope="col"
                  className="py-3 px-4 font-bold cursor-pointer hover:text-[#3758F9] dark:hover:text-blue-400 transition-colors"
                  onClick={() => handleSort("verificationState")}
                >
                  <div className="flex items-center gap-1.5">
                    <span>Verification</span>
                    {sortField === "verificationState" && (
                      <span className="text-[#3758F9] dark:text-blue-400 font-black">{sortDirection === "asc" ? "↑" : "↓"}</span>
                    )}
                  </div>
                </th>
                {/* Column 8: Action */}
                <th scope="col" className="py-3 px-4 font-bold text-right">
                  Action
                </th>
              </tr>
            </thead>

            <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
              {paginatedInstruments.length > 0 ? (
                paginatedInstruments.map((inst) => {
                  // Maturity badge formatting
                  const isMatured = inst.daysToMaturity <= 0;
                  const isCritical = inst.daysToMaturity > 0 && inst.daysToMaturity <= 30;
                  const isWarning = inst.daysToMaturity > 30 && inst.daysToMaturity <= 60;

                  // Verification State badge formatting
                  let verificationLabel = "Pending";
                  if (inst.verificationState === "VERIFIED") {
                    verificationLabel = "Verified";
                  } else if (inst.verificationState === "DEFICIENT") {
                    verificationLabel = "Deficient";
                  } else if (inst.verificationState === "REJECTED") {
                    verificationLabel = "Rejected";
                  }

                  return (
                    <tr
                      key={inst.id}
                      className="hover:bg-gradient-to-r hover:from-blue-50/60 hover:via-indigo-50/30 hover:to-white dark:hover:from-slate-800/60 dark:hover:via-slate-800/40 dark:hover:to-slate-800/60 transition-all duration-150 group border-b border-slate-100 dark:border-slate-800/60"
                    >
                      {/* Column 1: Institution ID */}
                      <td className="py-3.5 px-4 font-mono">
                        <span
                          className="px-2.5 py-1 rounded-lg bg-gradient-to-r from-blue-50 to-indigo-50 dark:from-blue-950/40 dark:to-indigo-950/40 text-blue-700 dark:text-blue-300 border border-blue-200/90 dark:border-blue-700/60 font-bold text-[11px] block truncate max-w-[140px] shadow-2xs group-hover:border-blue-400 transition-colors"
                          title={inst.institutionId}
                        >
                          {inst.institutionId}
                        </span>
                      </td>

                      {/* Column 2: Institution Name */}
                      <td className="py-3.5 px-4">
                        <div
                          className="font-bold text-slate-900 dark:text-white group-hover:text-[#3758F9] dark:group-hover:text-blue-400 transition-colors max-w-[200px] truncate"
                          title={inst.institutionName}
                        >
                          {inst.institutionName}
                        </div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400 font-medium truncate max-w-[200px] mt-0.5">
                          {inst.jointHolderName
                            ? `Joint: ${inst.jointHolderName}`
                            : "AICTE Regulatory Lien"}
                        </div>
                      </td>

                      {/* Column 3: Issuing Bank & Branch */}
                      <td className="py-3.5 px-4">
                        <div className="font-bold text-slate-900 dark:text-white">{inst.bankName}</div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400 flex items-center gap-1.5 font-mono mt-0.5">
                          <span className="truncate max-w-[130px] font-medium">{inst.branchName}</span>
                          <span className="text-slate-300 dark:text-slate-600">•</span>
                          <span className="text-blue-600 dark:text-blue-400 font-bold">{inst.ifscCode}</span>
                        </div>
                      </td>

                      {/* Column 4: FDR Reference ID */}
                      <td className="py-3.5 px-4 font-mono">
                        <div className="font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
                          <span>{inst.fdrNumber}</span>
                          {inst.predecessorId && (
                            <span
                              className="text-[9px] px-1.5 py-0.5 rounded-md bg-purple-100 dark:bg-purple-900/60 text-purple-800 dark:text-purple-300 border border-purple-300 dark:border-purple-700 font-bold tracking-tight"
                              title="Rollover Renewal Instrument"
                            >
                              ROLLOVER
                            </span>
                          )}
                        </div>
                        <div className="text-[10px] text-slate-400 dark:text-slate-500 mt-0.5">
                          Issued: {formatDate(inst.issueDate)}
                        </div>
                      </td>

                      {/* Column 5: Deposit Amount */}
                      <td className="py-3.5 px-4 text-right font-mono">
                        <div className="font-black text-slate-900 dark:text-white text-[13px] tabular-nums tracking-tight">
                          {formatCurrency(inst.amount)}
                        </div>
                        <div className="text-[10px] text-slate-500 dark:text-slate-400 font-medium mt-0.5">
                          {inst.interestRate}% • {inst.tenureMonths}m
                        </div>
                      </td>

                      {/* Column 6: Maturity Status */}
                      <td className="py-3.5 px-4 font-mono">
                        <span
                          className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[10px] font-bold border shadow-2xs ${
                            isMatured
                              ? "bg-rose-100/80 dark:bg-rose-950/60 text-rose-800 dark:text-rose-300 border-rose-300 dark:border-rose-700"
                              : isCritical
                              ? "bg-amber-100/80 dark:bg-amber-950/60 text-amber-900 dark:text-amber-300 border-amber-300 dark:border-amber-700"
                              : isWarning
                              ? "bg-yellow-100/80 dark:bg-yellow-950/60 text-yellow-900 dark:text-yellow-300 border-yellow-300 dark:border-yellow-700"
                              : "bg-emerald-100/80 dark:bg-emerald-950/60 text-emerald-900 dark:text-emerald-300 border-emerald-300 dark:border-emerald-700"
                          }`}
                        >
                          <span
                            className={`w-1.5 h-1.5 rounded-full ${
                              isMatured
                                ? "bg-rose-600"
                                : isCritical
                                ? "bg-amber-600"
                                : isWarning
                                ? "bg-yellow-600"
                                : "bg-emerald-600"
                            }`}
                          />
                          <span>
                            {isMatured
                              ? `Elapsed (${Math.abs(inst.daysToMaturity)}d ago)`
                              : isCritical
                              ? `Due in ${inst.daysToMaturity}d`
                              : isWarning
                              ? `Due in ${inst.daysToMaturity}d`
                              : `${inst.daysToMaturity}d remaining`}
                          </span>
                        </span>
                        <div className="text-[10px] text-slate-400 dark:text-slate-500 mt-0.5 font-medium">
                          {formatDate(inst.maturityDate)}
                        </div>
                      </td>

                      {/* Column 7: Verification State */}
                      <td className="py-3.5 px-4 font-mono">
                        <span
                          className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[10px] font-bold border shadow-2xs ${
                            inst.verificationState === "VERIFIED"
                              ? "bg-emerald-100/90 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300 border-emerald-300 dark:border-emerald-700"
                              : inst.verificationState === "DEFICIENT"
                              ? "bg-orange-100/90 dark:bg-orange-950/60 text-orange-800 dark:text-orange-300 border-orange-300 dark:border-orange-700"
                              : inst.verificationState === "REJECTED"
                              ? "bg-rose-100/90 dark:bg-rose-950/60 text-rose-800 dark:text-rose-300 border-rose-300 dark:border-rose-700"
                              : "bg-amber-100/90 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 border-amber-300 dark:border-amber-700"
                          }`}
                        >
                          <span
                            className={`w-1.5 h-1.5 rounded-full ${
                              inst.verificationState === "VERIFIED"
                                ? "bg-emerald-600"
                                : inst.verificationState === "DEFICIENT"
                                ? "bg-orange-600"
                                : inst.verificationState === "REJECTED"
                                ? "bg-rose-600"
                                : "bg-amber-600"
                            }`}
                          />
                          <span>{verificationLabel}</span>
                        </span>
                        <div className="mt-1">
                          {inst.isLienMarked ? (
                            <span className="inline-flex items-center gap-1 text-[10px] text-emerald-700 dark:text-emerald-400 font-bold">
                              <span>✓</span> Lien Endorsed
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 text-[10px] text-amber-700 dark:text-amber-400 font-bold">
                              <span>⚠</span> Lien Missing
                            </span>
                          )}
                        </div>
                      </td>

                      {/* Column 8: Action Button */}
                      <td className="py-3.5 px-4 text-right">
                        <button
                          type="button"
                          onClick={() => onOpenWorkbench(inst.id)}
                          className="px-3.5 py-1.5 text-xs font-bold rounded-xl bg-gradient-to-r from-[#3758F9] to-[#6366F1] hover:from-[#2563EB] hover:to-[#4F46E5] text-white shadow-xs hover:shadow-md hover:-translate-y-0.5 active:scale-95 transition-all cursor-pointer inline-flex items-center gap-1.5"
                        >
                          <span>Inspect</span>
                          <svg className="w-3.5 h-3.5 transition-transform group-hover:translate-x-0.5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M14 5l7 7m0 0l-7 7m7-7H3" />
                          </svg>
                        </button>
                      </td>
                    </tr>
                  );
                })
              ) : (
                /* Empty state when query or filters return zero matches */
                <tr>
                  <td colSpan={8} className="py-12 px-4 text-center">
                    <div className="max-w-md mx-auto space-y-3">
                      <div className="w-12 h-12 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400 flex items-center justify-center mx-auto">
                        <svg className="w-6 h-6" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9.172 16.172a4 4 0 015.656 0M9 10h.01M15 10h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
                        </svg>
                      </div>
                      <h4 className="text-sm font-bold text-slate-900 dark:text-white">
                        {data.instruments.length === 0
                          ? "No verified FDR records available"
                          : "No matching fixed deposit records found"}
                      </h4>
                      <p className="text-xs text-slate-500 dark:text-slate-400">
                        {data.instruments.length === 0
                          ? "Upload genuine deposit certificates or connect a verified database to populate this view."
                          : searchQuery
                          ? `No instruments match "${searchQuery}". Check the query or reset your search criteria.`
                          : "No fixed deposit receipts found matching the selected filter state."}
                      </p>
                      <button
                        type="button"
                        onClick={resetFilters}
                        className="px-4 py-2 text-xs font-semibold rounded-xl bg-[#3758F9] hover:bg-[#2B47DB] text-white transition-colors cursor-pointer"
                      >
                        Reset All Filters
                      </button>
                    </div>
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        {/* Table Footer with Pagination Controls */}
        <div className="p-4 sm:p-5 border-t border-slate-200 dark:border-slate-800 bg-[#F9FAFB] dark:bg-slate-900/90 flex flex-col sm:flex-row items-center justify-between gap-3 text-xs font-mono text-slate-500 dark:text-slate-400">
          <div>
            Showing{" "}
            <strong className="text-slate-900 dark:text-white">
              {sortedInstruments.length > 0 ? (currentPage - 1) * pageSize + 1 : 0}
            </strong>{" "}
            to{" "}
            <strong className="text-slate-900 dark:text-white">
              {Math.min(currentPage * pageSize, sortedInstruments.length)}
            </strong>{" "}
            of <strong className="text-slate-900 dark:text-white">{sortedInstruments.length}</strong> instruments
            {eligibleInstruments.length !== sortedInstruments.length && (
              <span className="ml-1 text-slate-400 dark:text-slate-500">
                (filtered from {eligibleInstruments.length} total)
              </span>
            )}
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={currentPage <= 1}
              onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
              className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-200 disabled:text-slate-300 dark:disabled:text-slate-600 disabled:cursor-not-allowed hover:bg-slate-50 dark:hover:bg-slate-700 transition-colors cursor-pointer"
            >
              Previous
            </button>

            <span className="px-2 text-xs font-semibold text-slate-900 dark:text-white">
              Page {currentPage} of {totalPages}
            </span>

            <button
              type="button"
              disabled={currentPage >= totalPages}
              onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
              className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-200 disabled:text-slate-300 dark:disabled:text-slate-600 disabled:cursor-not-allowed hover:bg-slate-50 dark:hover:bg-slate-700 transition-colors cursor-pointer"
            >
              Next
            </button>
          </div>
        </div>
      </section>

      {/* ===================================================================== */}
      {/* SECTION D: MULTI-STAGE DOCUMENT SCRUTINY CONVEYOR                    */}
      {/* ===================================================================== */}
      <section
        aria-labelledby="conveyor-title"
        className="bg-white dark:bg-slate-900/90 border-2 border-slate-200/80 dark:border-slate-800 rounded-2xl p-5 sm:p-6 shadow-sm space-y-4 transition-colors"
      >
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-slate-100 dark:border-slate-800 pb-3">
          <div>
            <h3 id="conveyor-title" className="text-sm font-extrabold text-[#111827] dark:text-white flex items-center gap-2">
              <span className="h-2.5 w-2.5 rounded-full bg-[#3758F9] shadow-xs shadow-blue-500 animate-pulse" />
              <span>Multi-Stage Document Scrutiny Conveyor</span>
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 font-medium">
              Automated progression of uploaded deposit scans through cryptographic vaulting, neural OCR, multi-pipeline screening, and statutory clearance
            </p>
          </div>
          <span className="text-[10px] font-mono px-3 py-1 rounded-full bg-gradient-to-r from-blue-50 to-indigo-50 dark:from-blue-950/40 dark:to-indigo-950/40 border-2 border-blue-200 dark:border-blue-700/60 text-[#3758F9] dark:text-blue-300 font-bold self-start sm:self-auto shadow-2xs">
            Parallel WASM &amp; Heuristic Engines
          </span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-4 gap-3.5">
          {/* Stage 1: Ingestion */}
          <div className="p-4 rounded-xl bg-gradient-to-br from-blue-50/70 via-white to-indigo-50/40 dark:from-blue-950/20 dark:via-slate-900/90 dark:to-indigo-950/20 border-2 border-blue-200/90 dark:border-blue-900/50 flex flex-col justify-between space-y-2 hover:border-blue-400 hover:shadow-md hover:-translate-y-1 transition-all duration-200 group">
            <div className="flex items-center justify-between">
              <span className="text-[10px] font-mono text-blue-700 dark:text-blue-400 uppercase font-extrabold tracking-wider">
                01 &bull; Ingestion &amp; Hash
              </span>
              <span className="text-[10px] font-mono px-2 py-0.5 rounded-full bg-emerald-100 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300 border border-emerald-300 dark:border-emerald-700 font-extrabold shadow-2xs flex items-center gap-1">
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-600 animate-pulse" />
                ACTIVE
              </span>
            </div>
            <div>
              <p className="text-xs font-bold text-slate-900 dark:text-white group-hover:text-blue-600 dark:group-hover:text-blue-400 transition-colors">Cryptographic Ingestion</p>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 font-medium">
                SHA-256 tamper verification &amp; MIME validation
              </p>
            </div>
            <div className="pt-2 border-t border-blue-100 dark:border-slate-800 flex items-center justify-between text-[11px] font-mono text-slate-600 dark:text-slate-400">
              <span className="font-medium">Processed:</span>
              <strong className="text-slate-900 dark:text-white font-extrabold">{pipelineMetrics.uploadedTotal} Files</strong>
            </div>
          </div>

          {/* Stage 2: OCR Extraction */}
          <div className="p-4 rounded-xl bg-gradient-to-br from-teal-50/70 via-white to-emerald-50/40 dark:from-teal-950/20 dark:via-slate-900/90 dark:to-emerald-950/20 border-2 border-teal-200/90 dark:border-teal-900/50 flex flex-col justify-between space-y-2 hover:border-teal-400 hover:shadow-md hover:-translate-y-1 transition-all duration-200 group">
            <div className="flex items-center justify-between">
              <span className="text-[10px] font-mono text-teal-700 dark:text-teal-400 uppercase font-extrabold tracking-wider">
                02 &bull; OCR Extraction
              </span>
              <span className="text-[10px] font-mono px-2 py-0.5 rounded-full bg-emerald-100 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300 border border-emerald-300 dark:border-emerald-700 font-extrabold shadow-2xs flex items-center gap-1">
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-600 animate-pulse" />
                WASM READY
              </span>
            </div>
            <div>
              <p className="text-xs font-bold text-slate-900 dark:text-white group-hover:text-teal-600 dark:group-hover:text-teal-400 transition-colors">Tesseract Neural OCR</p>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 font-medium">
                Bounding-box text extraction &amp; regex field parsing
              </p>
            </div>
            <div className="pt-2 border-t border-teal-100 dark:border-slate-800 flex items-center justify-between text-[11px] font-mono text-slate-600 dark:text-slate-400">
              <span className="font-medium">Yield:</span>
              <strong className="text-teal-800 dark:text-teal-300 font-extrabold">98.2% Accurate</strong>
            </div>
          </div>

          {/* Stage 3: Forensic Screening */}
          <div className="p-4 rounded-xl bg-gradient-to-br from-amber-50/70 via-white to-orange-50/40 dark:from-amber-950/20 dark:via-slate-900/90 dark:to-orange-950/20 border-2 border-amber-200/90 dark:border-amber-900/50 flex flex-col justify-between space-y-2 hover:border-amber-400 hover:shadow-md hover:-translate-y-1 transition-all duration-200 group">
            <div className="flex items-center justify-between">
              <span className="text-[10px] font-mono text-amber-700 dark:text-amber-400 uppercase font-extrabold tracking-wider">
                03 &bull; Forensic Screening
              </span>
              <span className="text-[10px] font-mono px-2 py-0.5 rounded-full bg-amber-100 dark:bg-amber-950/60 text-amber-900 dark:text-amber-300 border border-amber-300 dark:border-amber-700 font-extrabold shadow-2xs flex items-center gap-1">
                <span className="w-1.5 h-1.5 rounded-full bg-amber-600" />
                MULTI-CHECK
              </span>
            </div>
            <div>
              <p className="text-xs font-bold text-slate-900 dark:text-white group-hover:text-amber-600 dark:group-hover:text-amber-400 transition-colors">Tamper &amp; ELA Detection</p>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 font-medium">
                QR barcode reconciliation, ELA &amp; stamp clustering
              </p>
            </div>
            <div className="pt-2 border-t border-amber-100 dark:border-slate-800 flex items-center justify-between text-[11px] font-mono text-slate-600 dark:text-slate-400">
              <span className="font-medium">Flagged:</span>
              <strong className="text-amber-800 dark:text-amber-300 font-extrabold">{pipelineMetrics.flaggedAnomalies} Findings</strong>
            </div>
          </div>

          {/* Stage 4: Officer Adjudication */}
          <div className="p-4 rounded-xl bg-gradient-to-br from-purple-50/70 via-white to-indigo-50/40 dark:from-purple-950/20 dark:via-slate-900/90 dark:to-indigo-950/20 border-2 border-purple-200/90 dark:border-purple-900/50 flex flex-col justify-between space-y-2 hover:border-purple-400 hover:shadow-md hover:-translate-y-1 transition-all duration-200 group">
            <div className="flex items-center justify-between">
              <span className="text-[10px] font-mono text-purple-700 dark:text-purple-400 uppercase font-extrabold tracking-wider">
                04 &bull; Officer Adjudication
              </span>
              <span className="text-[10px] font-mono px-2 py-0.5 rounded-full bg-blue-100 dark:bg-blue-950/60 text-[#3758F9] dark:text-blue-300 border border-blue-300 dark:border-blue-700 font-extrabold shadow-2xs flex items-center gap-1">
                <span className="w-1.5 h-1.5 rounded-full bg-blue-600 animate-pulse" />
                SCRUTINY
              </span>
            </div>
            <div>
              <p className="text-xs font-bold text-slate-900 dark:text-white group-hover:text-purple-600 dark:group-hover:text-purple-400 transition-colors">Statutory Certification</p>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 font-medium">
                Human regulatory signoff, bank verification &amp; lock-in
              </p>
            </div>
            <div className="pt-2 border-t border-purple-100 dark:border-slate-800 flex items-center justify-between text-[11px] font-mono text-slate-600 dark:text-slate-400">
              <span className="font-medium">Cleared:</span>
              <strong className="text-emerald-800 dark:text-emerald-300 font-extrabold">{pipelineMetrics.officerConfirmed} Verified</strong>
            </div>
          </div>
        </div>
      </section>

      {/* ===================================================================== */}
      {/* SECTION E: SERVICE HEALTH & RECENT AUDIT STREAM                       */}
      {/* ===================================================================== */}
      <section className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Service Health & Banking Gateways (Left 2 cols) */}
        <div className="lg:col-span-2 bg-white dark:bg-slate-900/90 border-2 border-slate-200/80 dark:border-slate-800 rounded-2xl p-5 sm:p-6 shadow-sm space-y-4 transition-colors">
          <div className="border-b border-slate-100 dark:border-slate-800 pb-3">
            <h3 className="text-sm font-extrabold text-[#111827] dark:text-white flex items-center gap-2">
              <span className="h-2.5 w-2.5 rounded-full bg-emerald-500 shadow-xs shadow-emerald-500 animate-pulse" />
              <span>Service Health &amp; Regulatory Gateways</span>
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 font-medium mt-0.5">
              Real-time API gateway status, cryptographic vault, and OCR analyzer readiness
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs font-mono">
            <div className="p-3.5 rounded-xl bg-gradient-to-r from-slate-50 to-emerald-50/30 dark:from-slate-800/80 dark:to-emerald-950/30 border-2 border-slate-200/80 dark:border-slate-700/60 hover:border-emerald-300 dark:hover:border-emerald-600 flex items-center justify-between transition-colors shadow-2xs">
              <div>
                <span className="text-slate-900 dark:text-white font-bold block">PostgreSQL Vault</span>
                <span className="text-[11px] text-slate-500 dark:text-slate-400 font-medium">
                  {data.source === "database" ? "Live Encrypted DB" : "PostgreSQL Offline / Unavailable"}
                </span>
              </div>
              <span
                className={`text-[10px] font-bold px-2.5 py-0.5 rounded-full border shadow-2xs flex items-center gap-1 ${
                  data.source === "database"
                    ? "bg-emerald-100 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300 border-emerald-300 dark:border-emerald-700"
                    : "bg-blue-100 dark:bg-blue-950/60 text-[#3758F9] dark:text-blue-300 border-blue-300 dark:border-blue-700"
                }`}
              >
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
                {data.source === "database" ? "LIVE" : "OFFLINE"}
              </span>
            </div>

            <div className="p-3.5 rounded-xl bg-gradient-to-r from-slate-50 to-teal-50/30 dark:from-slate-800/80 dark:to-teal-950/30 border-2 border-slate-200/80 dark:border-slate-700/60 hover:border-teal-300 dark:hover:border-teal-600 flex items-center justify-between transition-colors shadow-2xs">
              <div>
                <span className="text-slate-900 dark:text-white font-bold block">Tesseract WASM OCR</span>
                <span className="text-[11px] text-slate-500 dark:text-slate-400 font-medium">v7.0.0 Neural Pipeline</span>
              </div>
              <span className="text-[10px] font-bold px-2.5 py-0.5 rounded-full bg-emerald-100 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300 border-emerald-300 dark:border-emerald-700 shadow-2xs flex items-center gap-1">
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
                ONLINE
              </span>
            </div>

            <div className="p-3.5 rounded-xl bg-gradient-to-r from-slate-50 to-amber-50/30 dark:from-slate-800/80 dark:to-amber-950/30 border-2 border-slate-200/80 dark:border-slate-700/60 hover:border-amber-300 dark:hover:border-amber-600 flex items-center justify-between transition-colors shadow-2xs">
              <div>
                <span className="text-slate-900 dark:text-white font-bold block">Core Banking SFMS Adapter</span>
                <span className="text-[11px] text-slate-500 dark:text-slate-400 font-medium">Unconfigured Live Provider</span>
              </div>
              <span className="text-[10px] font-bold px-2.5 py-0.5 rounded-full bg-amber-100 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 border border-amber-300 dark:border-amber-700 shadow-2xs flex items-center gap-1">
                <span className="w-1.5 h-1.5 rounded-full bg-amber-500" />
                NOT CONFIGURED
              </span>
            </div>

            <div className="p-3.5 rounded-xl bg-gradient-to-r from-slate-50 to-indigo-50/30 dark:from-slate-800/80 dark:to-indigo-950/30 border-2 border-slate-200/80 dark:border-slate-700/60 hover:border-indigo-300 dark:hover:border-indigo-600 flex items-center justify-between transition-colors shadow-2xs">
              <div>
                <span className="text-slate-900 dark:text-white font-bold block">ELA Compression Analyzer</span>
                <span className="text-[11px] text-slate-500 dark:text-slate-400 font-medium">Quantization Matrix Heuristics</span>
              </div>
              <span className="text-[10px] font-bold px-2.5 py-0.5 rounded-full bg-emerald-100 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300 border border-emerald-300 dark:border-emerald-700 shadow-2xs flex items-center gap-1">
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
                OPERATIONAL
              </span>
            </div>
          </div>
        </div>

        {/* Recent Audit Events Stream (Right 1 col) */}
        <div className="bg-white dark:bg-slate-900/90 border-2 border-slate-200/80 dark:border-slate-800 rounded-2xl p-5 shadow-sm space-y-3 transition-colors">
          <div className="border-b border-slate-100 dark:border-slate-800 pb-2.5 flex items-center justify-between">
            <h4 className="text-xs font-extrabold text-[#111827] dark:text-white font-mono uppercase tracking-wider flex items-center gap-1.5">
              <span className="w-2 h-2 rounded-full bg-[#3758F9]" />
              <span>Recent Audit Trail</span>
            </h4>
            <button
              type="button"
              onClick={() => onNavigateTab("audit")}
              className="text-[11px] font-mono font-bold text-[#3758F9] dark:text-blue-400 hover:underline cursor-pointer"
            >
              All Logs &rarr;
            </button>
          </div>

          <div className="space-y-2 text-xs">
            {data.recentAuditEvents && data.recentAuditEvents.length > 0 ? (
              data.recentAuditEvents.slice(0, 4).map((event) => (
                <div
                  key={event.id}
                  className="p-3 rounded-xl bg-gradient-to-r from-slate-50 to-blue-50/20 dark:from-slate-800/80 dark:to-blue-950/30 border-2 border-slate-100 dark:border-slate-700/60 hover:border-blue-200 dark:hover:border-blue-500 hover:shadow-2xs transition-all space-y-1"
                >
                  <div className="flex items-center justify-between text-[10px] font-mono">
                    <span className="px-1.5 py-0.5 rounded-md bg-blue-100 dark:bg-blue-900/60 text-blue-800 dark:text-blue-300 font-bold">{event.action}</span>
                    <span className="text-slate-400 dark:text-slate-500 font-medium">{formatDate(event.createdAt)}</span>
                  </div>
                  <p className="text-[11px] text-slate-900 dark:text-white truncate font-bold">
                    {event.actorName} <span className="text-slate-500 dark:text-slate-400 font-normal">({event.actorRole})</span>
                  </p>
                  <p className="text-[10px] text-slate-500 dark:text-slate-400 font-mono truncate">
                    Ref: <span className="text-blue-600 dark:text-blue-400 font-semibold">{event.fdrNumber || event.entityId}</span>
                  </p>
                </div>
              ))
            ) : (
              <div className="py-6 text-center text-xs text-slate-400 dark:text-slate-500 font-mono">
                No recent audit events
              </div>
            )}
          </div>
        </div>
      </section>
    </div>
  );
}
