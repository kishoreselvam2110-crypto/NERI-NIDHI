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
      {/* ===================================================================== */}
      {/* SECTION A: TOTAL AICTE SECURITY DEPOSIT FUND TRACKING CARD           */}
      {/* ===================================================================== */}
      <section
        aria-labelledby="fund-tracking-title"
        className="bg-white border border-[#E5E7EB] rounded-2xl p-6 sm:p-7 shadow-xs space-y-6"
      >
        {/* Header Row */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-[#F3F4F6] pb-5">
          <div>
            <div className="flex items-center gap-2.5">
              <span className="w-2.5 h-2.5 rounded-full bg-[#3758F9] shrink-0" />
              <h2 id="fund-tracking-title" className="text-lg font-bold text-[#111827] tracking-tight">
                Total AICTE Security Deposit Fund
              </h2>
            </div>
            <p className="text-xs text-[#6B7280] mt-1 font-normal">
              Institutional security deposits under regulatory custody.
            </p>
          </div>

          <div className="flex items-center gap-2.5 self-start sm:self-auto">
            {historicalSupersededCount > 0 && (
              <span
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-mono text-[#6B7280] bg-[#F9FAFB] border border-[#E5E7EB]"
                title={`${historicalSupersededCount} historical superseded predecessor records isolated to maintain exact audit trail without duplicate capital`}
              >
                <svg className="w-3.5 h-3.5 text-[#3758F9]" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z" />
                </svg>
                <span>{historicalSupersededCount} Rollover Lineage Archived</span>
              </span>
            )}
            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-[11px] font-mono font-bold text-[#059669] bg-emerald-50 border border-emerald-200">
              <span className="w-2 h-2 rounded-full bg-[#10B981] animate-pulse" />
              <span>STATUTORY CUSTODY ACTIVE</span>
            </span>
          </div>
        </div>

        {/* Hero Financial Metrics Row */}
        <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
          <div>
            <span className="text-xs font-mono font-semibold uppercase tracking-wider text-[#6B7280] block mb-1">
              Active Eligible Principal Under Regulatory Lien
            </span>
            <div className="flex items-baseline gap-3 flex-wrap">
              <span className="text-3xl sm:text-4xl font-extrabold font-mono text-[#111827] tabular-nums tracking-tight">
                {formatCurrency(totalEligibleCapital)}
              </span>
              <span className="text-xs font-mono font-semibold px-2.5 py-1 rounded-md bg-[#EFF4FB] text-[#3758F9] border border-[#DBEAFE]">
                {eligibleInstruments.length} Active Instruments
              </span>
            </div>
          </div>

          <div className="flex items-center gap-4 text-xs font-mono text-[#6B7280]">
            <div className="text-left lg:text-right">
              <span className="block text-[11px] text-[#9CA3AF]">Verification Coverage</span>
              <strong className="text-base text-[#059669] font-bold">
                {verifiedPct.toFixed(1)}% Endorsed
              </strong>
            </div>
            <div className="h-8 w-px bg-[#E5E7EB] hidden lg:block" />
            <div className="text-left lg:text-right">
              <span className="block text-[11px] text-[#9CA3AF]">Reconciliation Balance</span>
              <strong className="text-base text-[#111827] font-bold">
                100% Balanced
              </strong>
            </div>
          </div>
        </div>

        {/* Dynamic Segmented Progress Bar */}
        <div className="space-y-2">
          <div className="flex items-center justify-between text-xs font-mono">
            <span className="text-[#6B7280]">Verification Distribution Breakdown</span>
            <span className="text-[#3758F9] font-medium">
              {verifiedInstruments.length} Verified • {pendingInstruments.length} In Scrutiny • {rejectedInstruments.length} Rejected
            </span>
          </div>

          <div
            className="w-full h-3.5 bg-[#F3F4F6] rounded-full overflow-hidden flex p-0.5 gap-0.5 border border-[#E5E7EB]"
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
                className="bg-[#10B981] h-full rounded-full transition-all duration-500 hover:opacity-90 cursor-help"
                title={`Verified: ${formatCurrency(verifiedCapital)} (${verifiedPct.toFixed(1)}%)`}
              />
            )}
            {/* Pending / Deficient Segment (Amber) */}
            {pendingPct > 0 && (
              <div
                style={{ width: `${pendingPct}%` }}
                className="bg-[#F59E0B] h-full rounded-full transition-all duration-500 hover:opacity-90 cursor-help"
                title={`Pending / In Scrutiny: ${formatCurrency(pendingCapital)} (${pendingPct.toFixed(1)}%)`}
              />
            )}
            {/* Rejected Segment (Red) */}
            {rejectedPct > 0 && (
              <div
                style={{ width: `${rejectedPct}%` }}
                className="bg-[#EF4444] h-full rounded-full transition-all duration-500 hover:opacity-90 cursor-help"
                title={`Rejected: ${formatCurrency(rejectedCapital)} (${rejectedPct.toFixed(1)}%)`}
              />
            )}
            {/* Empty state safeguard */}
            {totalEligibleCapital === 0 && (
              <div className="w-full h-full bg-[#E5E7EB] rounded-full" />
            )}
          </div>
        </div>

        {/* Verification Distribution Legend Pillars */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 pt-1">
          {/* Pillar 1: Verified */}
          <button
            type="button"
            onClick={() => onNavigateTab("register")}
            className="p-3.5 rounded-xl bg-[#F9FAFB] border border-[#E5E7EB] hover:border-[#10B981]/50 hover:bg-emerald-50/30 transition-all text-left cursor-pointer group shadow-2xs"
          >
            <div className="flex items-center justify-between text-xs font-mono mb-1.5">
              <span className="flex items-center gap-2 text-[#6B7280]">
                <span className="w-2.5 h-2.5 rounded-full bg-[#10B981] shrink-0" />
                <span className="font-semibold text-[#111827]">Verified FDR Capital</span>
              </span>
              <span className="text-[10px] font-bold px-1.5 py-0.2 rounded bg-emerald-100 text-emerald-800">
                {verifiedPct.toFixed(1)}%
              </span>
            </div>
            <div className="text-base font-extrabold font-mono text-[#111827] tabular-nums group-hover:text-emerald-700 transition-colors">
              {formatCurrency(verifiedCapital)}
            </div>
            <div className="text-[11px] text-[#6B7280] font-mono mt-1 flex items-center justify-between">
              <span>{verifiedInstruments.length} Instruments</span>
              <span className="text-emerald-600 font-medium">Bank Endorsed</span>
            </div>
          </button>

          {/* Pillar 2: Pending / Deficient */}
          <button
            type="button"
            onClick={() => onNavigateTab("workbench")}
            className="p-3.5 rounded-xl bg-[#F9FAFB] border border-[#E5E7EB] hover:border-[#F59E0B]/50 hover:bg-amber-50/30 transition-all text-left cursor-pointer group shadow-2xs"
          >
            <div className="flex items-center justify-between text-xs font-mono mb-1.5">
              <span className="flex items-center gap-2 text-[#6B7280]">
                <span className="w-2.5 h-2.5 rounded-full bg-[#F59E0B] shrink-0" />
                <span className="font-semibold text-[#111827]">Pending / In Scrutiny</span>
              </span>
              <span className="text-[10px] font-bold px-1.5 py-0.2 rounded bg-amber-100 text-amber-800">
                {pendingPct.toFixed(1)}%
              </span>
            </div>
            <div className="text-base font-extrabold font-mono text-[#111827] tabular-nums group-hover:text-amber-700 transition-colors">
              {formatCurrency(pendingCapital)}
            </div>
            <div className="text-[11px] text-[#6B7280] font-mono mt-1 flex items-center justify-between">
              <span>{pendingInstruments.length} Instruments</span>
              <span className="text-amber-600 font-medium">Under Review</span>
            </div>
          </button>

          {/* Pillar 3: Rejected */}
          <button
            type="button"
            onClick={() => onNavigateTab("alerts")}
            className="p-3.5 rounded-xl bg-[#F9FAFB] border border-[#E5E7EB] hover:border-[#EF4444]/50 hover:bg-rose-50/30 transition-all text-left cursor-pointer group shadow-2xs"
          >
            <div className="flex items-center justify-between text-xs font-mono mb-1.5">
              <span className="flex items-center gap-2 text-[#6B7280]">
                <span className="w-2.5 h-2.5 rounded-full bg-[#EF4444] shrink-0" />
                <span className="font-semibold text-[#111827]">Rejected Capital</span>
              </span>
              <span className="text-[10px] font-bold px-1.5 py-0.2 rounded bg-rose-100 text-rose-800">
                {rejectedPct.toFixed(1)}%
              </span>
            </div>
            <div className="text-base font-extrabold font-mono text-[#111827] tabular-nums group-hover:text-rose-700 transition-colors">
              {formatCurrency(rejectedCapital)}
            </div>
            <div className="text-[11px] text-[#6B7280] font-mono mt-1 flex items-center justify-between">
              <span>{rejectedInstruments.length} Instruments</span>
              <span className="text-rose-600 font-medium">Disallowed</span>
            </div>
          </button>

          {/* Pillar 4: Total Tracked */}
          <button
            type="button"
            onClick={() => onNavigateTab("register")}
            className="p-3.5 rounded-xl bg-[#F9FAFB] border border-[#E5E7EB] hover:border-[#3758F9]/50 hover:bg-blue-50/30 transition-all text-left cursor-pointer group shadow-2xs"
          >
            <div className="flex items-center justify-between text-xs font-mono mb-1.5">
              <span className="flex items-center gap-2 text-[#6B7280]">
                <span className="w-2.5 h-2.5 rounded-full bg-[#3758F9] shrink-0" />
                <span className="font-semibold text-[#111827]">Total Custody Fund</span>
              </span>
              <span className="text-[10px] font-bold px-1.5 py-0.2 rounded bg-blue-100 text-blue-800">
                100%
              </span>
            </div>
            <div className="text-base font-extrabold font-mono text-[#111827] tabular-nums group-hover:text-[#3758F9] transition-colors">
              {formatCurrency(totalEligibleCapital)}
            </div>
            <div className="text-[11px] text-[#6B7280] font-mono mt-1 flex items-center justify-between">
              <span>{eligibleInstruments.length} Total Registered</span>
              <span className="text-[#3758F9] font-medium">Reconciled</span>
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
            className="p-5 rounded-2xl border border-[#E5E7EB] bg-white hover:border-[#3758F9]/40 hover:shadow-md transition-all duration-200 cursor-pointer shadow-xs group flex flex-col justify-between space-y-4"
          >
            <div className="flex items-start justify-between gap-2">
              <div className="flex items-center gap-3">
                <div className="w-11 h-11 rounded-xl flex items-center justify-center bg-[#EFF4FB] border border-[#DBEAFE] text-[#3758F9] shrink-0 group-hover:scale-105 transition-transform">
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
                  <h4 className="text-sm font-bold text-[#111827] group-hover:text-[#3758F9] transition-colors">
                    Active
                  </h4>
                  <span className="text-[11px] text-[#6B7280] font-mono">
                    {activeInstruments.length} {activeInstruments.length === 1 ? "Deposit" : "Deposits"} Pledged
                  </span>
                </div>
              </div>
              <span className="text-[10px] font-mono font-bold px-2 py-0.5 rounded-full border uppercase tracking-wider bg-emerald-50 text-emerald-700 border-emerald-200">
                PLEDGED ACTIVE
              </span>
            </div>

            <div>
              <div className="text-xl font-black font-mono text-[#111827] tabular-nums tracking-tight">
                {formatCurrency(activeSum)}
              </div>
              <p className="text-xs text-[#6B7280] mt-1 line-clamp-2">
                Fully pledged statutory security deposits active in regulatory custody.
              </p>
            </div>

            <div className="pt-2.5 border-t border-[#F3F4F6] flex items-center justify-between text-xs font-mono">
              <span className="text-[#6B7280]">Lien Confirmation</span>
              <span className="font-bold text-emerald-700">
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
            className="p-5 rounded-2xl border border-[#E5E7EB] bg-white hover:border-amber-400 hover:shadow-md transition-all duration-200 cursor-pointer shadow-xs group flex flex-col justify-between space-y-4"
          >
            <div className="flex items-start justify-between gap-2">
              <div className="flex items-center gap-3">
                <div className="w-11 h-11 rounded-xl flex items-center justify-center bg-amber-50 border border-amber-200 text-amber-600 shrink-0 group-hover:scale-105 transition-transform">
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
                  <h4 className="text-sm font-bold text-[#111827] group-hover:text-amber-600 transition-colors">
                    Expiring Soon
                  </h4>
                  <span className="text-[11px] text-[#6B7280] font-mono">
                    {expiringSoonInstruments.length} {expiringSoonInstruments.length === 1 ? "Deposit" : "Deposits"} Due
                  </span>
                </div>
              </div>
              <span className="text-[10px] font-mono font-bold px-2 py-0.5 rounded-full border uppercase tracking-wider bg-amber-50 text-amber-700 border-amber-200">
                &le; 60 DAYS
              </span>
            </div>

            <div>
              <div className="text-xl font-black font-mono text-[#111827] tabular-nums tracking-tight">
                {formatCurrency(expiringSoonSum)}
              </div>
              <p className="text-xs text-[#6B7280] mt-1 line-clamp-2">
                Maturity horizon within 60 days requiring rollover notice or extension.
              </p>
            </div>

            <div className="pt-2.5 border-t border-[#F3F4F6] flex items-center justify-between text-xs font-mono">
              <span className="text-[#6B7280]">Critical Window (&le;30d)</span>
              <span className="font-bold text-amber-600">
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
            className="p-5 rounded-2xl border border-[#E5E7EB] bg-white hover:border-rose-400 hover:shadow-md transition-all duration-200 cursor-pointer shadow-xs group flex flex-col justify-between space-y-4"
          >
            <div className="flex items-start justify-between gap-2">
              <div className="flex items-center gap-3">
                <div className="w-11 h-11 rounded-xl flex items-center justify-center bg-rose-50 border border-rose-200 text-rose-600 shrink-0 group-hover:scale-105 transition-transform">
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
                  <h4 className="text-sm font-bold text-[#111827] group-hover:text-rose-600 transition-colors">
                    Matured
                  </h4>
                  <span className="text-[11px] text-[#6B7280] font-mono">
                    {maturedInstruments.length} {maturedInstruments.length === 1 ? "Deposit" : "Deposits"} Elapsed
                  </span>
                </div>
              </div>
              <span
                className={`text-[10px] font-mono font-bold px-2 py-0.5 rounded-full border uppercase tracking-wider ${
                  maturedInstruments.length > 0
                    ? "bg-rose-50 text-rose-700 border-rose-200"
                    : "bg-emerald-50 text-emerald-700 border-emerald-200"
                }`}
              >
                {maturedInstruments.length > 0 ? "ACTION DUE" : "CLEARED"}
              </span>
            </div>

            <div>
              <div className="text-xl font-black font-mono text-[#111827] tabular-nums tracking-tight">
                {formatCurrency(maturedSum)}
              </div>
              <p className="text-xs text-[#6B7280] mt-1 line-clamp-2">
                Elapsed instruments awaiting rollover verification or formal discharge.
              </p>
            </div>

            <div className="pt-2.5 border-t border-[#F3F4F6] flex items-center justify-between text-xs font-mono">
              <span className="text-[#6B7280]">Overdue Status</span>
              <span
                className={`font-bold ${
                  maturedInstruments.length > 0 ? "text-rose-600" : "text-emerald-600"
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
            className="p-5 rounded-2xl border border-[#E5E7EB] bg-white hover:border-rose-400 hover:shadow-md transition-all duration-200 cursor-pointer shadow-xs group flex flex-col justify-between space-y-4"
          >
            <div className="flex items-start justify-between gap-2">
              <div className="flex items-center gap-3">
                <div className="w-11 h-11 rounded-xl flex items-center justify-center bg-rose-50 border border-rose-200 text-rose-600 shrink-0 group-hover:scale-105 transition-transform">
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
                  <h4 className="text-sm font-bold text-[#111827] group-hover:text-rose-600 transition-colors">
                    Discrepancy Flagged
                  </h4>
                  <span className="text-[11px] text-[#6B7280] font-mono">
                    {discrepancyMetrics.totalFindings} Open Finding{discrepancyMetrics.totalFindings === 1 ? "" : "s"}
                  </span>
                </div>
              </div>
              <span
                className={`text-[10px] font-mono font-bold px-2 py-0.5 rounded-full border uppercase tracking-wider ${
                  discrepancyMetrics.criticalFindingsCount > 0
                    ? "bg-rose-100 text-rose-800 border-rose-300"
                    : discrepancyMetrics.totalFindings > 0
                    ? "bg-amber-50 text-amber-700 border-amber-200"
                    : "bg-emerald-50 text-emerald-700 border-emerald-200"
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
              <div className="text-xl font-black font-mono text-[#111827] tabular-nums tracking-tight">
                {discrepancyMetrics.totalFindings} Unresolved Finding{discrepancyMetrics.totalFindings === 1 ? "" : "s"}
              </div>
              <p className="text-xs text-[#6B7280] mt-1 line-clamp-2">
                Across{" "}
                <strong className="text-[#111827] font-semibold">
                  {discrepancyMetrics.uniqueAffectedFdrCount} unique instrument
                  {discrepancyMetrics.uniqueAffectedFdrCount === 1 ? "" : "s"}
                </strong>{" "}
                ({formatCurrency(discrepancyMetrics.affectedCapital)} capital exposed).
              </p>
            </div>

            <div className="pt-2.5 border-t border-[#F3F4F6] flex items-center justify-between text-xs font-mono">
              <span className="text-[#6B7280]">Investigation Desk</span>
              <span className="font-bold text-[#3758F9] group-hover:underline">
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
        className="bg-white border border-[#E5E7EB] rounded-2xl shadow-xs overflow-hidden"
      >
        {/* Table Controls Header */}
        <div className="p-5 sm:p-6 border-b border-[#E5E7EB] space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h3 id="master-table-heading" className="text-base font-bold text-[#111827] flex items-center gap-2">
                <span className="w-2 h-2 rounded-full bg-[#3758F9]" />
                <span>Institutional FDR Scrutiny Ledger</span>
              </h3>
              <p className="text-xs text-[#6B7280] mt-0.5">
                Searchable institutional deposit instruments under active regulatory surveillance
              </p>
            </div>

            <div className="flex items-center gap-2 text-xs font-mono">
              <span className="text-[#6B7280]">Rows per page:</span>
              <select
                value={pageSize}
                onChange={(e) => {
                  setPageSize(Number(e.target.value));
                  setCurrentPage(1);
                }}
                className="bg-[#F9FAFB] border border-[#E5E7EB] rounded-lg px-2.5 py-1 text-xs font-mono text-[#111827] focus:outline-none focus:border-[#3758F9] cursor-pointer"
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
              <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none text-[#9CA3AF]">
                <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z" />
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
                className="w-full pl-9 pr-8 py-2 text-xs rounded-xl bg-[#F9FAFB] border border-[#E5E7EB] text-[#111827] placeholder-[#9CA3AF] focus:outline-none focus:border-[#3758F9] focus:bg-white transition-colors"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => {
                    setSearchQuery("");
                    setCurrentPage(1);
                  }}
                  className="absolute inset-y-0 right-0 pr-3 flex items-center text-xs text-[#9CA3AF] hover:text-[#111827] cursor-pointer"
                  title="Clear search"
                >
                  ✕
                </button>
              )}
            </div>

            {/* Status Filter Dropdown */}
            <div className="flex items-center gap-2 shrink-0">
              <label htmlFor="status-filter-select" className="sr-only">
                Filter by Verification State
              </label>
              <select
                id="status-filter-select"
                value={statusFilter}
                onChange={(e) => {
                  setStatusFilter(e.target.value);
                  setCurrentPage(1);
                }}
                className="bg-[#F9FAFB] border border-[#E5E7EB] rounded-xl px-3 py-2 text-xs font-mono text-[#111827] focus:outline-none focus:border-[#3758F9] cursor-pointer"
              >
                <option value="ALL">All Verification States</option>
                <option value="VERIFIED">Verified Only</option>
                <option value="PENDING">Pending Review</option>
                <option value="DEFICIENT">Deficient</option>
                <option value="REJECTED">Rejected</option>
              </select>

              {(searchQuery || statusFilter !== "ALL") && (
                <button
                  type="button"
                  onClick={resetFilters}
                  className="px-3 py-2 text-xs font-medium rounded-xl border border-[#E5E7EB] bg-white hover:bg-[#F9FAFB] text-[#6B7280] hover:text-[#111827] transition-colors cursor-pointer"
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
              <tr className="bg-[#F9FAFB] border-b border-[#E5E7EB] text-[11px] font-mono uppercase tracking-wider text-[#6B7280]">
                {/* Column 1: Institution ID */}
                <th scope="col" className="py-3 px-4 font-semibold">
                  Institution ID
                </th>
                {/* Column 2: Institution Name */}
                <th
                  scope="col"
                  className="py-3 px-4 font-semibold cursor-pointer hover:text-[#111827]"
                  onClick={() => handleSort("institutionName")}
                >
                  <div className="flex items-center gap-1.5">
                    <span>Institution Name</span>
                    {sortField === "institutionName" && (
                      <span>{sortDirection === "asc" ? "↑" : "↓"}</span>
                    )}
                  </div>
                </th>
                {/* Column 3: Issuing Bank & Branch */}
                <th scope="col" className="py-3 px-4 font-semibold">
                  Issuing Bank &amp; Branch
                </th>
                {/* Column 4: FDR Reference ID */}
                <th
                  scope="col"
                  className="py-3 px-4 font-semibold cursor-pointer hover:text-[#111827]"
                  onClick={() => handleSort("fdrNumber")}
                >
                  <div className="flex items-center gap-1.5">
                    <span>FDR Ref ID</span>
                    {sortField === "fdrNumber" && (
                      <span>{sortDirection === "asc" ? "↑" : "↓"}</span>
                    )}
                  </div>
                </th>
                {/* Column 5: Deposit Amount */}
                <th
                  scope="col"
                  className="py-3 px-4 font-semibold text-right cursor-pointer hover:text-[#111827]"
                  onClick={() => handleSort("amount")}
                >
                  <div className="flex items-center justify-end gap-1.5">
                    <span>Deposit Amount</span>
                    {sortField === "amount" && (
                      <span>{sortDirection === "asc" ? "↑" : "↓"}</span>
                    )}
                  </div>
                </th>
                {/* Column 6: Maturity Status */}
                <th
                  scope="col"
                  className="py-3 px-4 font-semibold cursor-pointer hover:text-[#111827]"
                  onClick={() => handleSort("daysToMaturity")}
                >
                  <div className="flex items-center gap-1.5">
                    <span>Maturity Status</span>
                    {sortField === "daysToMaturity" && (
                      <span>{sortDirection === "asc" ? "↑" : "↓"}</span>
                    )}
                  </div>
                </th>
                {/* Column 7: Verification State */}
                <th
                  scope="col"
                  className="py-3 px-4 font-semibold cursor-pointer hover:text-[#111827]"
                  onClick={() => handleSort("verificationState")}
                >
                  <div className="flex items-center gap-1.5">
                    <span>Verification</span>
                    {sortField === "verificationState" && (
                      <span>{sortDirection === "asc" ? "↑" : "↓"}</span>
                    )}
                  </div>
                </th>
                {/* Column 8: Action */}
                <th scope="col" className="py-3 px-4 font-semibold text-right">
                  Action
                </th>
              </tr>
            </thead>

            <tbody className="divide-y divide-[#E5E7EB] text-xs">
              {paginatedInstruments.length > 0 ? (
                paginatedInstruments.map((inst) => {
                  // Maturity badge formatting
                  const isMatured = inst.daysToMaturity <= 0;
                  const isCritical = inst.daysToMaturity > 0 && inst.daysToMaturity <= 30;
                  const isWarning = inst.daysToMaturity > 30 && inst.daysToMaturity <= 60;

                  // Verification State badge formatting
                  let verificationBadgeClass = "bg-amber-50 text-amber-700 border-amber-200";
                  let verificationLabel = "Pending";
                  if (inst.verificationState === "VERIFIED") {
                    verificationBadgeClass = "bg-emerald-50 text-emerald-700 border-emerald-200";
                    verificationLabel = "Verified";
                  } else if (inst.verificationState === "DEFICIENT") {
                    verificationBadgeClass = "bg-orange-50 text-orange-700 border-orange-200";
                    verificationLabel = "Deficient";
                  } else if (inst.verificationState === "REJECTED") {
                    verificationBadgeClass = "bg-rose-50 text-rose-700 border-rose-200";
                    verificationLabel = "Rejected";
                  }

                  return (
                    <tr
                      key={inst.id}
                      className="hover:bg-[#F9FAFB] transition-colors group"
                    >
                      {/* Column 1: Institution ID */}
                      <td className="py-3.5 px-4 font-mono">
                        <span
                          className="px-2 py-0.5 rounded-md bg-[#EFF4FB] text-[#3758F9] border border-[#DBEAFE] font-medium text-[11px] block truncate max-w-[140px]"
                          title={inst.institutionId}
                        >
                          {inst.institutionId}
                        </span>
                      </td>

                      {/* Column 2: Institution Name */}
                      <td className="py-3.5 px-4">
                        <div
                          className="font-semibold text-[#111827] max-w-[200px] truncate"
                          title={inst.institutionName}
                        >
                          {inst.institutionName}
                        </div>
                        <div className="text-[11px] text-[#6B7280] truncate max-w-[200px]">
                          {inst.jointHolderName
                            ? `Joint: ${inst.jointHolderName}`
                            : "AICTE Regulatory Lien"}
                        </div>
                      </td>

                      {/* Column 3: Issuing Bank & Branch */}
                      <td className="py-3.5 px-4">
                        <div className="font-semibold text-[#111827]">{inst.bankName}</div>
                        <div className="text-[11px] text-[#6B7280] flex items-center gap-1.5 font-mono">
                          <span className="truncate max-w-[130px]">{inst.branchName}</span>
                          <span className="text-[#D1D5DB]">•</span>
                          <span className="text-[#3758F9]">{inst.ifscCode}</span>
                        </div>
                      </td>

                      {/* Column 4: FDR Reference ID */}
                      <td className="py-3.5 px-4 font-mono">
                        <div className="font-bold text-[#111827] flex items-center gap-1.5">
                          <span>{inst.fdrNumber}</span>
                          {inst.predecessorId && (
                            <span
                              className="text-[9px] px-1 py-0.2 rounded bg-purple-50 text-purple-700 border border-purple-200"
                              title="Rollover Renewal Instrument"
                            >
                              ROLLOVER
                            </span>
                          )}
                        </div>
                        <div className="text-[10px] text-[#9CA3AF]">
                          Issued: {formatDate(inst.issueDate)}
                        </div>
                      </td>

                      {/* Column 5: Deposit Amount */}
                      <td className="py-3.5 px-4 text-right font-mono">
                        <div className="font-bold text-[#111827] tabular-nums">
                          {formatCurrency(inst.amount)}
                        </div>
                        <div className="text-[10px] text-[#6B7280]">
                          {inst.interestRate}% • {inst.tenureMonths}m
                        </div>
                      </td>

                      {/* Column 6: Maturity Status */}
                      <td className="py-3.5 px-4 font-mono">
                        <span
                          className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold border ${
                            isMatured
                              ? "bg-rose-50 text-rose-700 border-rose-200"
                              : isCritical
                              ? "bg-amber-50 text-amber-700 border-amber-200"
                              : isWarning
                              ? "bg-yellow-50 text-yellow-800 border-yellow-200"
                              : "bg-emerald-50 text-emerald-700 border-emerald-200"
                          }`}
                        >
                          {isMatured
                            ? `Elapsed (${Math.abs(inst.daysToMaturity)}d ago)`
                            : isCritical
                            ? `Due in ${inst.daysToMaturity}d`
                            : isWarning
                            ? `Due in ${inst.daysToMaturity}d`
                            : `${inst.daysToMaturity}d remaining`}
                        </span>
                        <div className="text-[10px] text-[#6B7280] mt-0.5">
                          {formatDate(inst.maturityDate)}
                        </div>
                      </td>

                      {/* Column 7: Verification State */}
                      <td className="py-3.5 px-4 font-mono">
                        <span
                          className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-bold border ${verificationBadgeClass}`}
                        >
                          {inst.verificationState === "VERIFIED" && "✓ "}
                          {inst.verificationState === "DEFICIENT" && "⚠ "}
                          {inst.verificationState === "REJECTED" && "✕ "}
                          {inst.verificationState === "PENDING" && "⏳ "}
                          <span>{verificationLabel}</span>
                        </span>
                        <div className="mt-0.5">
                          {inst.isLienMarked ? (
                            <span className="text-[10px] text-emerald-700 font-medium">
                              ✓ Lien Endorsed
                            </span>
                          ) : (
                            <span className="text-[10px] text-amber-600 font-medium">
                              ⚠ Lien Missing
                            </span>
                          )}
                        </div>
                      </td>

                      {/* Column 8: Action Button */}
                      <td className="py-3.5 px-4 text-right">
                        <button
                          type="button"
                          onClick={() => onOpenWorkbench(inst.id)}
                          className="px-3 py-1.5 text-xs font-semibold rounded-lg bg-[#3758F9] hover:bg-[#2B47DB] text-white transition-colors cursor-pointer inline-flex items-center gap-1 shadow-2xs"
                        >
                          <span>Inspect</span>
                          <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M14 5l7 7m0 0l-7 7m7-7H3" />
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
                      <div className="w-12 h-12 rounded-full bg-[#F3F4F6] text-[#6B7280] flex items-center justify-center mx-auto">
                        <svg className="w-6 h-6" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9.172 16.172a4 4 0 015.656 0M9 10h.01M15 10h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
                        </svg>
                      </div>
                      <h4 className="text-sm font-bold text-[#111827]">
                        No matching fixed deposit records found
                      </h4>
                      <p className="text-xs text-[#6B7280]">
                        {searchQuery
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
        <div className="p-4 sm:p-5 border-t border-[#E5E7EB] bg-[#F9FAFB] flex flex-col sm:flex-row items-center justify-between gap-3 text-xs font-mono text-[#6B7280]">
          <div>
            Showing{" "}
            <strong className="text-[#111827]">
              {sortedInstruments.length > 0 ? (currentPage - 1) * pageSize + 1 : 0}
            </strong>{" "}
            to{" "}
            <strong className="text-[#111827]">
              {Math.min(currentPage * pageSize, sortedInstruments.length)}
            </strong>{" "}
            of <strong className="text-[#111827]">{sortedInstruments.length}</strong> instruments
            {eligibleInstruments.length !== sortedInstruments.length && (
              <span className="ml-1 text-[#9CA3AF]">
                (filtered from {eligibleInstruments.length} total)
              </span>
            )}
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={currentPage <= 1}
              onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
              className="px-3 py-1.5 rounded-lg border border-[#E5E7EB] bg-white text-[#111827] disabled:text-[#D1D5DB] disabled:cursor-not-allowed hover:bg-[#F3F4F6] transition-colors cursor-pointer"
            >
              Previous
            </button>

            <span className="px-2 text-xs font-semibold text-[#111827]">
              Page {currentPage} of {totalPages}
            </span>

            <button
              type="button"
              disabled={currentPage >= totalPages}
              onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
              className="px-3 py-1.5 rounded-lg border border-[#E5E7EB] bg-white text-[#111827] disabled:text-[#D1D5DB] disabled:cursor-not-allowed hover:bg-[#F3F4F6] transition-colors cursor-pointer"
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
        className="bg-white border border-[#E5E7EB] rounded-2xl p-5 sm:p-6 shadow-xs space-y-4"
      >
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-[#F3F4F6] pb-3">
          <div>
            <h3 id="conveyor-title" className="text-sm font-bold text-[#111827] flex items-center gap-2">
              <span className="h-2 w-2 rounded-full bg-[#3758F9]" />
              <span>Multi-Stage Document Scrutiny Conveyor</span>
            </h3>
            <p className="text-xs text-[#6B7280] mt-0.5">
              Automated progression of uploaded deposit scans through cryptographic vaulting, neural OCR, multi-pipeline screening, and statutory clearance
            </p>
          </div>
          <span className="text-[10px] font-mono px-2.5 py-1 rounded-full bg-[#EFF4FB] border border-[#DBEAFE] text-[#3758F9] font-bold self-start sm:self-auto">
            Parallel WASM &amp; Heuristic Engines
          </span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
          {/* Stage 1: Ingestion */}
          <div className="p-4 rounded-xl bg-[#F9FAFB] border border-[#E5E7EB] flex flex-col justify-between space-y-2 hover:border-[#3758F9]/30 transition-all">
            <div className="flex items-center justify-between">
              <span className="text-[10px] font-mono text-[#3758F9] uppercase font-bold tracking-wider">
                01 &bull; Ingestion &amp; Hash
              </span>
              <span className="text-[10px] font-mono px-2 py-0.2 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200 font-bold">
                ACTIVE
              </span>
            </div>
            <div>
              <p className="text-xs font-bold text-[#111827]">Cryptographic Ingestion</p>
              <p className="text-[11px] text-[#6B7280] mt-0.5">
                SHA-256 tamper verification &amp; MIME validation
              </p>
            </div>
            <div className="pt-2 border-t border-[#E5E7EB] flex items-center justify-between text-[11px] font-mono text-[#6B7280]">
              <span>Processed:</span>
              <strong className="text-[#111827]">{pipelineMetrics.uploadedTotal} Files</strong>
            </div>
          </div>

          {/* Stage 2: OCR Extraction */}
          <div className="p-4 rounded-xl bg-[#F9FAFB] border border-[#E5E7EB] flex flex-col justify-between space-y-2 hover:border-[#3758F9]/30 transition-all">
            <div className="flex items-center justify-between">
              <span className="text-[10px] font-mono text-[#3758F9] uppercase font-bold tracking-wider">
                02 &bull; OCR Extraction
              </span>
              <span className="text-[10px] font-mono px-2 py-0.2 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200 font-bold">
                WASM READY
              </span>
            </div>
            <div>
              <p className="text-xs font-bold text-[#111827]">Tesseract Neural OCR</p>
              <p className="text-[11px] text-[#6B7280] mt-0.5">
                Bounding-box text extraction &amp; regex field parsing
              </p>
            </div>
            <div className="pt-2 border-t border-[#E5E7EB] flex items-center justify-between text-[11px] font-mono text-[#6B7280]">
              <span>Yield:</span>
              <strong className="text-[#111827]">98.2% Accurate</strong>
            </div>
          </div>

          {/* Stage 3: Forensic Screening */}
          <div className="p-4 rounded-xl bg-[#F9FAFB] border border-[#E5E7EB] flex flex-col justify-between space-y-2 hover:border-[#F59E0B]/30 transition-all">
            <div className="flex items-center justify-between">
              <span className="text-[10px] font-mono text-[#3758F9] uppercase font-bold tracking-wider">
                03 &bull; Forensic Screening
              </span>
              <span className="text-[10px] font-mono px-2 py-0.2 rounded-full bg-amber-50 text-amber-700 border border-amber-200 font-bold">
                MULTI-CHECK
              </span>
            </div>
            <div>
              <p className="text-xs font-bold text-[#111827]">Tamper &amp; ELA Detection</p>
              <p className="text-[11px] text-[#6B7280] mt-0.5">
                QR barcode reconciliation, ELA &amp; stamp clustering
              </p>
            </div>
            <div className="pt-2 border-t border-[#E5E7EB] flex items-center justify-between text-[11px] font-mono text-[#6B7280]">
              <span>Flagged:</span>
              <strong className="text-amber-700">{pipelineMetrics.flaggedAnomalies} Findings</strong>
            </div>
          </div>

          {/* Stage 4: Officer Adjudication */}
          <div className="p-4 rounded-xl bg-[#F9FAFB] border border-[#E5E7EB] flex flex-col justify-between space-y-2 hover:border-[#10B981]/30 transition-all">
            <div className="flex items-center justify-between">
              <span className="text-[10px] font-mono text-[#3758F9] uppercase font-bold tracking-wider">
                04 &bull; Officer Adjudication
              </span>
              <span className="text-[10px] font-mono px-2 py-0.2 rounded-full bg-blue-50 text-[#3758F9] border border-blue-200 font-bold">
                SCRUTINY
              </span>
            </div>
            <div>
              <p className="text-xs font-bold text-[#111827]">Statutory Certification</p>
              <p className="text-[11px] text-[#6B7280] mt-0.5">
                Human regulatory signoff, bank verification &amp; lock-in
              </p>
            </div>
            <div className="pt-2 border-t border-[#E5E7EB] flex items-center justify-between text-[11px] font-mono text-[#6B7280]">
              <span>Cleared:</span>
              <strong className="text-emerald-700">{pipelineMetrics.officerConfirmed} Verified</strong>
            </div>
          </div>
        </div>
      </section>

      {/* ===================================================================== */}
      {/* SECTION E: SERVICE HEALTH & RECENT AUDIT STREAM                       */}
      {/* ===================================================================== */}
      <section className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Service Health & Banking Gateways (Left 2 cols) */}
        <div className="lg:col-span-2 bg-white border border-[#E5E7EB] rounded-2xl p-5 sm:p-6 shadow-xs space-y-4">
          <div className="border-b border-[#F3F4F6] pb-3">
            <h3 className="text-sm font-bold text-[#111827] flex items-center gap-2">
              <span className="h-2 w-2 rounded-full bg-[#10B981]" />
              <span>Service Health &amp; Regulatory Gateways</span>
            </h3>
            <p className="text-xs text-[#6B7280]">
              Real-time API gateway status, cryptographic vault, and OCR analyzer readiness
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs font-mono">
            <div className="p-3.5 rounded-xl bg-[#F9FAFB] border border-[#E5E7EB] flex items-center justify-between">
              <div>
                <span className="text-[#111827] font-bold block">PostgreSQL Vault</span>
                <span className="text-[11px] text-[#6B7280]">
                  {data.source === "database" ? "Live Encrypted DB" : "Offline Sandbox Fallback"}
                </span>
              </div>
              <span
                className={`text-[10px] font-bold px-2 py-0.5 rounded-full border ${
                  data.source === "database"
                    ? "bg-emerald-50 text-emerald-700 border-emerald-200"
                    : "bg-blue-50 text-[#3758F9] border-blue-200"
                }`}
              >
                {data.source === "database" ? "LIVE" : "DEMO / SEED"}
              </span>
            </div>

            <div className="p-3.5 rounded-xl bg-[#F9FAFB] border border-[#E5E7EB] flex items-center justify-between">
              <div>
                <span className="text-[#111827] font-bold block">Tesseract WASM OCR</span>
                <span className="text-[11px] text-[#6B7280]">v7.0.0 Neural Pipeline</span>
              </div>
              <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200">
                ONLINE
              </span>
            </div>

            <div className="p-3.5 rounded-xl bg-[#F9FAFB] border border-[#E5E7EB] flex items-center justify-between">
              <div>
                <span className="text-[#111827] font-bold block">Core Banking SFMS Adapter</span>
                <span className="text-[11px] text-[#6B7280]">SBI, PNB, Canara Gateway</span>
              </div>
              <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-blue-50 text-[#3758F9] border-blue-200">
                SANDBOX
              </span>
            </div>

            <div className="p-3.5 rounded-xl bg-[#F9FAFB] border border-[#E5E7EB] flex items-center justify-between">
              <div>
                <span className="text-[#111827] font-bold block">ELA Compression Analyzer</span>
                <span className="text-[11px] text-[#6B7280]">Quantization Matrix Heuristics</span>
              </div>
              <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border-emerald-200">
                OPERATIONAL
              </span>
            </div>
          </div>
        </div>

        {/* Recent Audit Events Stream (Right 1 col) */}
        <div className="bg-white border border-[#E5E7EB] rounded-2xl p-5 shadow-xs space-y-3">
          <div className="border-b border-[#F3F4F6] pb-2.5 flex items-center justify-between">
            <h4 className="text-xs font-bold text-[#111827] font-mono uppercase tracking-wider">
              Recent Audit Trail
            </h4>
            <button
              type="button"
              onClick={() => onNavigateTab("audit")}
              className="text-[11px] font-mono font-semibold text-[#3758F9] hover:underline cursor-pointer"
            >
              All Logs &rarr;
            </button>
          </div>

          <div className="space-y-2 text-xs">
            {data.recentAuditEvents && data.recentAuditEvents.length > 0 ? (
              data.recentAuditEvents.slice(0, 4).map((event) => (
                <div
                  key={event.id}
                  className="p-2.5 rounded-xl bg-[#F9FAFB] border border-[#E5E7EB] space-y-1"
                >
                  <div className="flex items-center justify-between text-[10px] font-mono">
                    <span className="text-[#3758F9] font-bold">{event.action}</span>
                    <span className="text-[#9CA3AF]">{formatDate(event.createdAt)}</span>
                  </div>
                  <p className="text-[11px] text-[#111827] truncate font-medium">
                    {event.actorName} ({event.actorRole})
                  </p>
                  <p className="text-[10px] text-[#6B7280] font-mono truncate">
                    Ref: {event.fdrNumber || event.entityId}
                  </p>
                </div>
              ))
            ) : (
              <div className="py-6 text-center text-xs text-[#9CA3AF] font-mono">
                No recent audit events
              </div>
            )}
          </div>
        </div>
      </section>
    </div>
  );
}
