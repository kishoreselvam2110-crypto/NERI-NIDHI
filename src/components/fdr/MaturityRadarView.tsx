"use client";

import React, { useState, useMemo } from "react";
import type {
  FdrInstrumentDto,
  MaturityHorizonFilter,
  MaturityFollowUpTask,
} from "@/lib/fdr/types";
import { evaluateMaturityFollowUpTasks } from "@/lib/fdr/lifecycleService";
import {
  Card,
  Badge,
  Button,
  Select,
  SearchInput,
  Table,
  TableHeader,
  TableBody,
  TableRow,
  TableHead,
  TableCell,
  EmptyState,
} from "@/components/ui";
import {
  ChevronDown,
  ChevronUp,
  RotateCcw,
  Clock,
  UserCheck,
  Building2,
  FileCheck2,
  AlertCircle,
  HelpCircle,
  ShieldCheck,
  Database,
  Layers,
  ArrowRight,
} from "lucide-react";

interface MaturityRadarViewProps {
  instruments: FdrInstrumentDto[];
  dataSource?: "database" | "synthetic_seed";
  onSelectInstrument: (fdrId: string) => void;
  onOpenWorkbench: (fdrId: string) => void;
  onOpenRenewalModal: (instrument: FdrInstrumentDto) => void;
  onAssignReviewer: (fdrId: string) => void;
  showToast: (toast: {
    title: string;
    message: string;
    type: "success" | "info" | "warning" | "error";
  }) => void;
}

export function MaturityRadarView({
  instruments,
  dataSource = "synthetic_seed",
  onSelectInstrument,
  onOpenWorkbench,
  onOpenRenewalModal,
  onAssignReviewer,
  showToast,
}: MaturityRadarViewProps) {
  // Multi-dimensional filters
  const [institutionFilter, setInstitutionFilter] = useState<string>("ALL");
  const [horizonFilter, setHorizonFilter] = useState<MaturityHorizonFilter>("ALL");
  const [adminStatusFilter, setAdminStatusFilter] = useState<string>("ALL");
  const [verificationFilter, setVerificationFilter] = useState<string>("ALL");
  const [assignmentFilter, setAssignmentFilter] = useState<string>("ALL");
  const [provenanceFilter, setProvenanceFilter] = useState<"ALL" | "AUTHENTIC" | "SYNTHETIC">("ALL");
  const [searchQuery, setSearchQuery] = useState<string>("");
  const [currentPage, setCurrentPage] = useState<number>(1);
  const [isQueueExpanded, setIsQueueExpanded] = useState<boolean>(false);
  const pageSize = 8;

  // Authoritative active population excluding superseded historical records
  // (Preserves compileMetricsPayload accounting invariants)
  const activeEligibleInstruments = useMemo(() => {
    return instruments.filter(
      (i) => i.renewalState !== "REPLACED_SUPERSEDED" && i.administrativeState !== "RELEASED"
    );
  }, [instruments]);

  // Active follow-up tasks evaluated from real instruments
  const followUpTasks = useMemo(() => {
    return evaluateMaturityFollowUpTasks(instruments);
  }, [instruments]);

  // Unique institutions list for select control
  const uniqueInstitutions = useMemo(() => {
    const map = new Map<string, string>();
    for (const inst of instruments) {
      map.set(inst.institutionId, inst.institutionName);
    }
    return Array.from(map.entries());
  }, [instruments]);

  // Detect whether synthetic seed fixtures are present in the current dataset
  const hasSyntheticRecords = useMemo(() => {
    return instruments.some(
      (i) => i.institutionName.includes("[Synthetic]") || i.id.startsWith("fdr-synth")
    );
  }, [instruments]);

  // Aggregated amounts and counts across the 6 mutually exclusive maturity horizons
  // Exact boundaries:
  // 1. Expired / Matured: D <= 0
  // 2. Critical 30D: 0 < D <= 30
  // 3. Warning 60D: 30 < D <= 60
  // 4. Horizon 90D: 60 < D <= 90
  // 5. Horizon 180D: 90 < D <= 180
  // 6. Beyond 180D: D > 180
  const horizonStats = useMemo(() => {
    const expiredList = activeEligibleInstruments.filter((i) => i.daysToMaturity <= 0);
    const criticalList = activeEligibleInstruments.filter(
      (i) => i.daysToMaturity > 0 && i.daysToMaturity <= 30
    );
    const warningList = activeEligibleInstruments.filter(
      (i) => i.daysToMaturity > 30 && i.daysToMaturity <= 60
    );
    const horizon90List = activeEligibleInstruments.filter(
      (i) => i.daysToMaturity > 60 && i.daysToMaturity <= 90
    );
    const horizon180List = activeEligibleInstruments.filter(
      (i) => i.daysToMaturity > 90 && i.daysToMaturity <= 180
    );
    const beyond180List = activeEligibleInstruments.filter((i) => i.daysToMaturity > 180);

    const sumAmount = (list: FdrInstrumentDto[]) =>
      list.reduce((acc, curr) => acc + (curr.amount || 0), 0);

    return {
      expired: { count: expiredList.length, amount: sumAmount(expiredList) },
      critical30: { count: criticalList.length, amount: sumAmount(criticalList) },
      warning60: { count: warningList.length, amount: sumAmount(warningList) },
      horizon90: { count: horizon90List.length, amount: sumAmount(horizon90List) },
      horizon180: { count: horizon180List.length, amount: sumAmount(horizon180List) },
      beyond180: { count: beyond180List.length, amount: sumAmount(beyond180List) },
      totalEligibleCapital: sumAmount(activeEligibleInstruments),
    };
  }, [activeEligibleInstruments]);

  // Multi-dimensional filtered instruments
  const filteredInstruments = useMemo(() => {
    return instruments.filter((inst) => {
      // 1. Search Query (FDR number, Institution, Bank, IFSC)
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        const matches =
          inst.fdrNumber.toLowerCase().includes(q) ||
          inst.institutionName.toLowerCase().includes(q) ||
          inst.bankName.toLowerCase().includes(q) ||
          inst.ifscCode.toLowerCase().includes(q);
        if (!matches) return false;
      }

      // 2. Institution Filter
      if (institutionFilter !== "ALL" && inst.institutionId !== institutionFilter) {
        return false;
      }

      // 3. Authoritative Maturity Horizon Filter
      if (horizonFilter === "EXPIRED" && inst.daysToMaturity > 0) return false;
      if (
        horizonFilter === "CRITICAL_30D" &&
        (inst.daysToMaturity <= 0 || inst.daysToMaturity > 30)
      )
        return false;
      if (
        horizonFilter === "WARNING_60D" &&
        (inst.daysToMaturity <= 30 || inst.daysToMaturity > 60)
      )
        return false;
      if (
        horizonFilter === "HORIZON_90D" &&
        (inst.daysToMaturity <= 60 || inst.daysToMaturity > 90)
      )
        return false;
      if (
        horizonFilter === "HORIZON_180D" &&
        (inst.daysToMaturity <= 90 || inst.daysToMaturity > 180)
      )
        return false;
      if (horizonFilter === "BEYOND_180D" && inst.daysToMaturity <= 180) return false;
      if (horizonFilter === "HEALTHY_ABOVE_90D" && inst.daysToMaturity <= 90) return false;

      // 4. Administrative Status Filter
      if (adminStatusFilter !== "ALL" && inst.administrativeState !== adminStatusFilter) {
        return false;
      }

      // 5. Verification Status Filter
      if (verificationFilter !== "ALL" && inst.verificationState !== verificationFilter) {
        return false;
      }

      // 6. Reviewer Assignment Filter
      if (assignmentFilter === "UNASSIGNED") {
        const task = followUpTasks.find((t) => t.fdrId === inst.id);
        if (task && task.assignedOfficer) return false;
      } else if (assignmentFilter === "ASSIGNED") {
        const task = followUpTasks.find((t) => t.fdrId === inst.id);
        if (!task || !task.assignedOfficer) return false;
      }

      // 7. Provenance Filter (Workstream C)
      const isSynth =
        inst.institutionName.includes("[Synthetic]") || inst.id.startsWith("fdr-synth");
      if (provenanceFilter === "AUTHENTIC" && isSynth) return false;
      if (provenanceFilter === "SYNTHETIC" && !isSynth) return false;

      return true;
    });
  }, [
    instruments,
    searchQuery,
    institutionFilter,
    horizonFilter,
    adminStatusFilter,
    verificationFilter,
    assignmentFilter,
    provenanceFilter,
    followUpTasks,
  ]);

  // Pagination calculation
  const totalPages = Math.max(1, Math.ceil(filteredInstruments.length / pageSize));
  const paginatedInstruments = filteredInstruments.slice(
    (currentPage - 1) * pageSize,
    currentPage * pageSize
  );

  // Active filter state detection
  const hasActiveFilters =
    searchQuery.trim() !== "" ||
    institutionFilter !== "ALL" ||
    horizonFilter !== "ALL" ||
    adminStatusFilter !== "ALL" ||
    verificationFilter !== "ALL" ||
    assignmentFilter !== "ALL" ||
    provenanceFilter !== "ALL";

  const handleResetFilters = () => {
    setSearchQuery("");
    setInstitutionFilter("ALL");
    setHorizonFilter("ALL");
    setAdminStatusFilter("ALL");
    setVerificationFilter("ALL");
    setAssignmentFilter("ALL");
    setProvenanceFilter("ALL");
    setCurrentPage(1);
  };

  // Formatters
  const formatCurrency = (val: number) =>
    new Intl.NumberFormat("en-IN", {
      style: "currency",
      currency: "INR",
      maximumFractionDigits: 0,
    }).format(val);

  const formatShortCurrency = (val: number) => {
    if (val >= 10000000) {
      return `₹${(val / 10000000).toFixed(2)} Cr`;
    }
    if (val >= 100000) {
      return `₹${(val / 100000).toFixed(2)} Lakh`;
    }
    return formatCurrency(val);
  };

  const formatDate = (val: string) => {
    try {
      return new Date(val).toLocaleDateString("en-IN", {
        day: "2-digit",
        month: "short",
        year: "numeric",
      });
    } catch {
      return val;
    }
  };

  const scrollToTable = () => {
    const el = document.getElementById("maturity-table-anchor");
    if (!el) return;
    const isReduced =
      typeof window !== "undefined" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    el.scrollIntoView({ behavior: isReduced ? "auto" : "smooth", block: "start" });
  };

  // Tasks to display in follow-up queue
  const visibleFollowUpTasks = isQueueExpanded
    ? followUpTasks
    : followUpTasks.slice(0, 3);

  // Proportional percentages for visual maturity distribution bar
  const totalCapital = horizonStats.totalEligibleCapital || 1;
  const expiredPct = ((horizonStats.expired.amount / totalCapital) * 100).toFixed(1);
  const criticalPct = ((horizonStats.critical30.amount / totalCapital) * 100).toFixed(1);
  const warningPct = ((horizonStats.warning60.amount / totalCapital) * 100).toFixed(1);
  const horizon90Pct = ((horizonStats.horizon90.amount / totalCapital) * 100).toFixed(1);
  const horizon180Pct = ((horizonStats.horizon180.amount / totalCapital) * 100).toFixed(1);
  const beyond180Pct = ((horizonStats.beyond180.amount / totalCapital) * 100).toFixed(1);

  return (
    <div className="space-y-6">
      {/* 1. TOP EXECUTIVE TELEMETRY & CONTEXT HEADER */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-slate-200 dark:border-slate-800">
        <div>
          <div className="flex items-center gap-2 flex-wrap">
            <h1 className="text-lg font-bold text-slate-900 dark:text-slate-100 tracking-tight">
              Maturity Radar &amp; Early-Warning Register
            </h1>
            <Badge variant="cobalt" size="sm">
              Maturity Data Snapshot
            </Badge>
            {hasSyntheticRecords && (
              <Badge variant="amber" size="sm" title="Contains synthetic test fixtures isolated from live banking ledger">
                Demo Fixtures Active
              </Badge>
            )}
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            Surveillance of deposit tenures, approaching maturities, renewal petitions, and post-lock-in actions
          </p>
        </div>

        <div className="flex items-center gap-2 text-xs font-mono text-slate-600 dark:text-slate-400">
          <span className="font-semibold text-slate-900 dark:text-slate-200">
            {activeEligibleInstruments.length} Active Instruments
          </span>
          <span>•</span>
          <span className="text-blue-700 dark:text-blue-400 font-bold">
            {formatShortCurrency(horizonStats.totalEligibleCapital)} Capital
          </span>
        </div>
      </div>

      {/* SYNTHETIC DATA ISOLATION ADVISORY BANNER (Workstream C) */}
      {hasSyntheticRecords && (
        <div className="p-3.5 rounded-xl border border-amber-200/90 dark:border-amber-900/60 bg-amber-50/50 dark:bg-amber-950/20 text-xs text-amber-900 dark:text-amber-200 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
          <div className="flex items-start sm:items-center gap-2">
            <span className="h-2 w-2 rounded-full bg-amber-500 mt-1 sm:mt-0 shrink-0" />
            <span>
              <strong>Demo Environment Isolation:</strong> Pledged balances include synthetic demonstration fixtures (`[Synthetic]`). These records are isolated from authentic regulatory accounts and live bank ledgers.
            </span>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <Button
              variant="outline"
              size="xs"
              onClick={() => {
                setProvenanceFilter((prev) => (prev === "AUTHENTIC" ? "ALL" : "AUTHENTIC"));
                setCurrentPage(1);
              }}
            >
              {provenanceFilter === "AUTHENTIC" ? "Show All Records" : "Filter Authentic Only"}
            </Button>
          </div>
        </div>
      )}

      {/* 2. OPERATIONAL KPI METRIC TILES — 6 MUTUALLY EXCLUSIVE HORIZON SELECTORS */}
      <section aria-label="Maturity Horizon Metrics and Selectors">
        <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-3 sm:gap-3.5">
          {/* Horizon 1: Expired / Matured (<= 0d) */}
          <button
            type="button"
            role="button"
            aria-pressed={horizonFilter === "EXPIRED"}
            aria-label={`Filter by Expired or Matured instruments, count ${horizonStats.expired.count}, amount ${formatShortCurrency(horizonStats.expired.amount)}`}
            onClick={() => {
              setHorizonFilter(horizonFilter === "EXPIRED" ? "ALL" : "EXPIRED");
              setCurrentPage(1);
              scrollToTable();
            }}
            className={`p-3.5 sm:p-4 rounded-xl border text-left transition-all motion-reduce:transition-none cursor-pointer shadow-xs hover:shadow-md ${
              horizonFilter === "EXPIRED"
                ? "border-rose-500 ring-2 ring-rose-500/30 bg-rose-50/90 dark:bg-rose-950/40"
                : "border-rose-200/90 dark:border-rose-900/40 bg-rose-50/30 dark:bg-rose-950/20 hover:border-rose-400 dark:hover:border-rose-700"
            }`}
          >
            <div className="flex items-center justify-between">
              <span className="text-[10px] font-mono font-bold text-rose-800 dark:text-rose-300 block uppercase tracking-wider">
                Expired (≤ 0d)
              </span>
              <span
                className="h-2 w-2 rounded-full bg-rose-600 dark:bg-rose-500 animate-pulse motion-reduce:animate-none"
                aria-hidden="true"
              />
            </div>
            <span className="text-2xl font-black text-rose-950 dark:text-white font-mono tabular-nums mt-1.5 block">
              {horizonStats.expired.count}
            </span>
            <span className="text-xs font-mono font-bold text-rose-800 dark:text-rose-300 block mt-0.5">
              {formatShortCurrency(horizonStats.expired.amount)}
            </span>
            <span className="text-[10px] text-rose-700 dark:text-rose-400 font-medium block mt-1">
              Lock-in elapsed
            </span>
          </button>

          {/* Horizon 2: Critical 30D (1–30d) */}
          <button
            type="button"
            role="button"
            aria-pressed={horizonFilter === "CRITICAL_30D"}
            aria-label={`Filter by Critical 30-Day horizon, count ${horizonStats.critical30.count}, amount ${formatShortCurrency(horizonStats.critical30.amount)}`}
            onClick={() => {
              setHorizonFilter(horizonFilter === "CRITICAL_30D" ? "ALL" : "CRITICAL_30D");
              setCurrentPage(1);
              scrollToTable();
            }}
            className={`p-3.5 sm:p-4 rounded-xl border text-left transition-all motion-reduce:transition-none cursor-pointer shadow-xs hover:shadow-md ${
              horizonFilter === "CRITICAL_30D"
                ? "border-amber-500 ring-2 ring-amber-500/30 bg-amber-50/90 dark:bg-amber-950/40"
                : "border-amber-200/90 dark:border-amber-900/40 bg-amber-50/30 dark:bg-amber-950/20 hover:border-amber-400 dark:hover:border-amber-700"
            }`}
          >
            <div className="flex items-center justify-between">
              <span className="text-[10px] font-mono font-bold text-amber-800 dark:text-amber-300 block uppercase tracking-wider">
                Critical (1–30d)
              </span>
              <span
                className="h-2 w-2 rounded-full bg-amber-500 animate-pulse motion-reduce:animate-none"
                aria-hidden="true"
              />
            </div>
            <span className="text-2xl font-black text-amber-950 dark:text-white font-mono tabular-nums mt-1.5 block">
              {horizonStats.critical30.count}
            </span>
            <span className="text-xs font-mono font-bold text-amber-800 dark:text-amber-300 block mt-0.5">
              {formatShortCurrency(horizonStats.critical30.amount)}
            </span>
            <span className="text-[10px] text-amber-700 dark:text-amber-400 font-medium block mt-1">
              Renewal required
            </span>
          </button>

          {/* Horizon 3: Warning 60D (31–60d) */}
          <button
            type="button"
            role="button"
            aria-pressed={horizonFilter === "WARNING_60D"}
            aria-label={`Filter by Warning 60-Day horizon, count ${horizonStats.warning60.count}, amount ${formatShortCurrency(horizonStats.warning60.amount)}`}
            onClick={() => {
              setHorizonFilter(horizonFilter === "WARNING_60D" ? "ALL" : "WARNING_60D");
              setCurrentPage(1);
              scrollToTable();
            }}
            className={`p-3.5 sm:p-4 rounded-xl border text-left transition-all motion-reduce:transition-none cursor-pointer shadow-xs hover:shadow-md ${
              horizonFilter === "WARNING_60D"
                ? "border-orange-500 ring-2 ring-orange-500/30 bg-orange-50/90 dark:bg-orange-950/40"
                : "border-orange-200/90 dark:border-orange-900/40 bg-orange-50/30 dark:bg-orange-950/20 hover:border-orange-400 dark:hover:border-orange-700"
            }`}
          >
            <div className="flex items-center justify-between">
              <span className="text-[10px] font-mono font-bold text-orange-800 dark:text-orange-300 block uppercase tracking-wider">
                Warning (31–60d)
              </span>
              <span className="h-2 w-2 rounded-full bg-orange-400" aria-hidden="true" />
            </div>
            <span className="text-2xl font-black text-orange-950 dark:text-white font-mono tabular-nums mt-1.5 block">
              {horizonStats.warning60.count}
            </span>
            <span className="text-xs font-mono font-bold text-orange-800 dark:text-orange-300 block mt-0.5">
              {formatShortCurrency(horizonStats.warning60.amount)}
            </span>
            <span className="text-[10px] text-orange-700 dark:text-orange-400 font-medium block mt-1">
              Notice window
            </span>
          </button>

          {/* Horizon 4: Horizon 90D (61–90d) */}
          <button
            type="button"
            role="button"
            aria-pressed={horizonFilter === "HORIZON_90D"}
            aria-label={`Filter by 90-Day horizon, count ${horizonStats.horizon90.count}, amount ${formatShortCurrency(horizonStats.horizon90.amount)}`}
            onClick={() => {
              setHorizonFilter(horizonFilter === "HORIZON_90D" ? "ALL" : "HORIZON_90D");
              setCurrentPage(1);
              scrollToTable();
            }}
            className={`p-3.5 sm:p-4 rounded-xl border text-left transition-all motion-reduce:transition-none cursor-pointer shadow-xs hover:shadow-md ${
              horizonFilter === "HORIZON_90D"
                ? "border-sky-500 ring-2 ring-sky-500/30 bg-sky-50/90 dark:bg-sky-950/40"
                : "border-sky-200/90 dark:border-sky-900/40 bg-sky-50/30 dark:bg-sky-950/20 hover:border-sky-400 dark:hover:border-sky-700"
            }`}
          >
            <div className="flex items-center justify-between">
              <span className="text-[10px] font-mono font-bold text-sky-800 dark:text-sky-300 block uppercase tracking-wider">
                Horizon (61–90d)
              </span>
              <span className="h-2 w-2 rounded-full bg-sky-400" aria-hidden="true" />
            </div>
            <span className="text-2xl font-black text-sky-950 dark:text-white font-mono tabular-nums mt-1.5 block">
              {horizonStats.horizon90.count}
            </span>
            <span className="text-xs font-mono font-bold text-sky-800 dark:text-sky-300 block mt-0.5">
              {formatShortCurrency(horizonStats.horizon90.amount)}
            </span>
            <span className="text-[10px] text-sky-700 dark:text-sky-400 font-medium block mt-1">
              Early surveillance
            </span>
          </button>

          {/* Horizon 5: Horizon 180D (91–180d) */}
          <button
            type="button"
            role="button"
            aria-pressed={horizonFilter === "HORIZON_180D"}
            aria-label={`Filter by 180-Day horizon, count ${horizonStats.horizon180.count}, amount ${formatShortCurrency(horizonStats.horizon180.amount)}`}
            onClick={() => {
              setHorizonFilter(horizonFilter === "HORIZON_180D" ? "ALL" : "HORIZON_180D");
              setCurrentPage(1);
              scrollToTable();
            }}
            className={`p-3.5 sm:p-4 rounded-xl border text-left transition-all motion-reduce:transition-none cursor-pointer shadow-xs hover:shadow-md ${
              horizonFilter === "HORIZON_180D"
                ? "border-blue-500 ring-2 ring-blue-500/30 bg-blue-50/90 dark:bg-blue-950/40"
                : "border-blue-200/90 dark:border-blue-900/40 bg-blue-50/30 dark:bg-blue-950/20 hover:border-blue-400 dark:hover:border-blue-700"
            }`}
          >
            <div className="flex items-center justify-between">
              <span className="text-[10px] font-mono font-bold text-blue-800 dark:text-blue-300 block uppercase tracking-wider">
                Horizon (91–180d)
              </span>
              <span className="h-2 w-2 rounded-full bg-blue-400" aria-hidden="true" />
            </div>
            <span className="text-2xl font-black text-blue-950 dark:text-white font-mono tabular-nums mt-1.5 block">
              {horizonStats.horizon180.count}
            </span>
            <span className="text-xs font-mono font-bold text-blue-800 dark:text-blue-300 block mt-0.5">
              {formatShortCurrency(horizonStats.horizon180.amount)}
            </span>
            <span className="text-[10px] text-blue-700 dark:text-blue-400 font-medium block mt-1">
              Mid-term active
            </span>
          </button>

          {/* Horizon 6: Beyond 180D (> 180d) */}
          <button
            type="button"
            role="button"
            aria-pressed={horizonFilter === "BEYOND_180D"}
            aria-label={`Filter by Beyond 180-Day horizon, count ${horizonStats.beyond180.count}, amount ${formatShortCurrency(horizonStats.beyond180.amount)}`}
            onClick={() => {
              setHorizonFilter(horizonFilter === "BEYOND_180D" ? "ALL" : "BEYOND_180D");
              setCurrentPage(1);
              scrollToTable();
            }}
            className={`p-3.5 sm:p-4 rounded-xl border text-left transition-all motion-reduce:transition-none cursor-pointer shadow-xs hover:shadow-md ${
              horizonFilter === "BEYOND_180D"
                ? "border-emerald-500 ring-2 ring-emerald-500/30 bg-emerald-50/90 dark:bg-emerald-950/40"
                : "border-emerald-200/90 dark:border-emerald-900/40 bg-emerald-50/30 dark:bg-emerald-950/20 hover:border-emerald-400 dark:hover:border-emerald-700"
            }`}
          >
            <div className="flex items-center justify-between">
              <span className="text-[10px] font-mono font-bold text-emerald-800 dark:text-emerald-300 block uppercase tracking-wider">
                Beyond 180d (&gt; 180d)
              </span>
              <span className="h-2 w-2 rounded-full bg-emerald-500" aria-hidden="true" />
            </div>
            <span className="text-2xl font-black text-emerald-950 dark:text-white font-mono tabular-nums mt-1.5 block">
              {horizonStats.beyond180.count}
            </span>
            <span className="text-xs font-mono font-bold text-emerald-800 dark:text-emerald-300 block mt-0.5">
              {formatShortCurrency(horizonStats.beyond180.amount)}
            </span>
            <span className="text-[10px] text-emerald-700 dark:text-emerald-400 font-medium block mt-1">
              Fully compliant
            </span>
          </button>
        </div>
      </section>

      {/* 3. VISUAL MATURITY DISTRIBUTION BAR (Workstream E.C) */}
      <section aria-label="Maturity Capital Distribution">
        <Card variant="default" padding="sm" className="space-y-2.5">
          <div className="flex items-center justify-between text-xs font-mono">
            <span className="font-bold text-slate-700 dark:text-slate-300 flex items-center gap-1.5">
              <Layers className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
              Pledged Capital Horizon Distribution
            </span>
            <span className="text-slate-500 dark:text-slate-400 text-[11px]">
              {formatShortCurrency(horizonStats.totalEligibleCapital)} total surveillance capital
            </span>
          </div>

          {/* Segmented Horizontal Distribution Bar */}
          <div className="w-full h-3 bg-slate-100 dark:bg-slate-800 rounded-full overflow-hidden flex shadow-2xs">
            {horizonStats.expired.amount > 0 && (
              <div
                style={{ width: `${Math.max(2, Number(expiredPct))}%` }}
                className="bg-rose-500 h-full transition-all duration-300"
                title={`Expired: ${formatShortCurrency(horizonStats.expired.amount)} (${expiredPct}%)`}
              />
            )}
            {horizonStats.critical30.amount > 0 && (
              <div
                style={{ width: `${Math.max(2, Number(criticalPct))}%` }}
                className="bg-amber-500 h-full transition-all duration-300"
                title={`Critical (1-30d): ${formatShortCurrency(horizonStats.critical30.amount)} (${criticalPct}%)`}
              />
            )}
            {horizonStats.warning60.amount > 0 && (
              <div
                style={{ width: `${Math.max(2, Number(warningPct))}%` }}
                className="bg-orange-400 h-full transition-all duration-300"
                title={`Warning (31-60d): ${formatShortCurrency(horizonStats.warning60.amount)} (${warningPct}%)`}
              />
            )}
            {horizonStats.horizon90.amount > 0 && (
              <div
                style={{ width: `${Math.max(2, Number(horizon90Pct))}%` }}
                className="bg-sky-400 h-full transition-all duration-300"
                title={`Horizon (61-90d): ${formatShortCurrency(horizonStats.horizon90.amount)} (${horizon90Pct}%)`}
              />
            )}
            {horizonStats.horizon180.amount > 0 && (
              <div
                style={{ width: `${Math.max(2, Number(horizon180Pct))}%` }}
                className="bg-blue-500 h-full transition-all duration-300"
                title={`Horizon (91-180d): ${formatShortCurrency(horizonStats.horizon180.amount)} (${horizon180Pct}%)`}
              />
            )}
            {horizonStats.beyond180.amount > 0 && (
              <div
                style={{ width: `${Math.max(2, Number(beyond180Pct))}%` }}
                className="bg-emerald-500 h-full transition-all duration-300"
                title={`Beyond 180d: ${formatShortCurrency(horizonStats.beyond180.amount)} (${beyond180Pct}%)`}
              />
            )}
          </div>

          {/* Horizon Legend */}
          <div className="flex items-center justify-between gap-2 flex-wrap text-[10px] font-mono text-slate-500 dark:text-slate-400 pt-0.5">
            <span className="flex items-center gap-1">
              <span className="w-2 h-2 rounded-full bg-rose-500" />
              Expired ({expiredPct}%)
            </span>
            <span className="flex items-center gap-1">
              <span className="w-2 h-2 rounded-full bg-amber-500" />
              Critical 30d ({criticalPct}%)
            </span>
            <span className="flex items-center gap-1">
              <span className="w-2 h-2 rounded-full bg-orange-400" />
              Warning 60d ({warningPct}%)
            </span>
            <span className="flex items-center gap-1">
              <span className="w-2 h-2 rounded-full bg-sky-400" />
              Horizon 90d ({horizon90Pct}%)
            </span>
            <span className="flex items-center gap-1">
              <span className="w-2 h-2 rounded-full bg-blue-500" />
              Horizon 180d ({horizon180Pct}%)
            </span>
            <span className="flex items-center gap-1">
              <span className="w-2 h-2 rounded-full bg-emerald-500" />
              Beyond 180d ({beyond180Pct}%)
            </span>
          </div>
        </Card>
      </section>

      {/* 4. OPERATIONAL MATURITY FOLLOW-UP QUEUE DESK (Workstream E.D) */}
      <section aria-label="Operational Follow-Up Queue Desk">
        <Card
          variant="default"
          padding="md"
          className="border-amber-200 dark:border-amber-900/50 bg-amber-50/20 dark:bg-amber-950/10 space-y-4"
        >
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-amber-200/80 dark:border-amber-800/40 pb-3">
            <div className="flex items-center gap-2">
              <span
                className="h-2.5 w-2.5 rounded-full bg-amber-500 shadow-xs shadow-amber-500 animate-pulse motion-reduce:animate-none"
                aria-hidden="true"
              />
              <h2 className="text-xs font-bold font-mono uppercase tracking-wider text-amber-950 dark:text-amber-200">
                Operational Maturity Follow-Up Queue
              </h2>
              <Badge variant="amber" size="sm">
                {followUpTasks.length} Active Task{followUpTasks.length === 1 ? "" : "s"}
              </Badge>
            </div>

            <div className="flex items-center gap-2">
              <span className="text-[11px] text-slate-500 dark:text-slate-400 font-mono hidden md:inline">
                Ordered by priority &amp; countdown horizon
              </span>
              {followUpTasks.length > 3 && (
                <Button
                  variant="outline"
                  size="xs"
                  onClick={() => setIsQueueExpanded((prev) => !prev)}
                  leftIcon={
                    isQueueExpanded ? (
                      <ChevronUp className="w-3.5 h-3.5" />
                    ) : (
                      <ChevronDown className="w-3.5 h-3.5" />
                    )
                  }
                >
                  {isQueueExpanded
                    ? "Show Less (3)"
                    : `View All (${followUpTasks.length}) Tasks`}
                </Button>
              )}
            </div>
          </div>

          {followUpTasks.length === 0 ? (
            <div className="py-6 text-center text-xs text-slate-500 dark:text-slate-400 font-mono">
              <ShieldCheck className="w-6 h-6 mx-auto mb-1 text-emerald-600 dark:text-emerald-400" />
              All operational maturity follow-up tasks are currently resolved.
            </div>
          ) : followUpTasks.length === 1 ? (
            /* Single Task: Premium Full-Width Operational Row (Workstream E.D) */
            <div className="p-4 sm:p-5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:border-amber-400 dark:hover:border-amber-600 transition-all shadow-xs flex flex-col lg:flex-row lg:items-center justify-between gap-4">
              <div className="space-y-1.5 min-w-0">
                <div className="flex items-center gap-2">
                  <span className="font-mono font-bold text-sm text-blue-700 dark:text-blue-400">
                    {visibleFollowUpTasks[0].fdrNumber}
                  </span>
                  <Badge
                    variant={visibleFollowUpTasks[0].priority === "HIGH" ? "rose" : "amber"}
                    size="sm"
                    dot
                    pulse={visibleFollowUpTasks[0].priority === "HIGH"}
                  >
                    {visibleFollowUpTasks[0].daysToMaturity < 0
                      ? `Overdue (${Math.abs(visibleFollowUpTasks[0].daysToMaturity)}d)`
                      : visibleFollowUpTasks[0].daysToMaturity === 0
                      ? "Matures Today"
                      : `${visibleFollowUpTasks[0].daysToMaturity}d remaining`}
                  </Badge>
                </div>
                <p className="text-sm font-bold text-slate-900 dark:text-slate-100 truncate">
                  {visibleFollowUpTasks[0].institutionName}
                </p>
                <p className="text-xs text-amber-950 dark:text-amber-300 font-mono font-medium bg-amber-50/80 dark:bg-amber-950/40 px-2.5 py-1.5 rounded-lg border border-amber-200/60 dark:border-amber-800/60 inline-block">
                  {visibleFollowUpTasks[0].recommendedAction}
                </p>
              </div>

              <div className="flex flex-col sm:flex-row sm:items-center gap-3 pt-3 lg:pt-0 border-t lg:border-t-0 border-slate-100 dark:border-slate-800 shrink-0">
                <div className="text-xs font-mono text-slate-600 dark:text-slate-400">
                  <span className="block text-[10px] uppercase text-slate-400 dark:text-slate-500 font-bold">
                    Reviewer Assignment
                  </span>
                  {visibleFollowUpTasks[0].assignedOfficer ? (
                    <span className="font-bold text-slate-900 dark:text-white flex items-center gap-1 mt-0.5">
                      <span className="text-emerald-600 font-bold">●</span>
                      {visibleFollowUpTasks[0].assignedOfficer}
                    </span>
                  ) : (
                    <span className="italic text-slate-400 dark:text-slate-500">Unassigned</span>
                  )}
                </div>

                <div className="flex items-center gap-2">
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => onSelectInstrument(visibleFollowUpTasks[0].fdrId)}
                  >
                    Lifecycle
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => onOpenWorkbench(visibleFollowUpTasks[0].fdrId)}
                  >
                    Workbench
                  </Button>
                  <Button
                    variant="primary"
                    size="sm"
                    onClick={() => onAssignReviewer(visibleFollowUpTasks[0].fdrId)}
                  >
                    Assign
                  </Button>
                </div>
              </div>
            </div>
          ) : (
            /* Multiple Tasks: Balanced Responsive Grid (Workstream E.D) */
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3.5">
              {visibleFollowUpTasks.map((task) => {
                const isOverdue = task.daysToMaturity < 0;
                const isToday = task.daysToMaturity === 0;

                return (
                  <div
                    key={task.id}
                    className="p-4 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:border-amber-400 dark:hover:border-amber-600 hover:shadow-md transition-all motion-reduce:transition-none space-y-3 shadow-xs"
                  >
                    <div className="flex items-center justify-between">
                      <span className="font-mono font-bold text-xs text-blue-700 dark:text-blue-400">
                        {task.fdrNumber}
                      </span>
                      <Badge
                        variant={task.priority === "HIGH" ? "rose" : "amber"}
                        size="sm"
                        dot
                        pulse={task.priority === "HIGH"}
                      >
                        {isOverdue
                          ? `Overdue (${Math.abs(task.daysToMaturity)}d)`
                          : isToday
                          ? "Matures Today"
                          : `${task.daysToMaturity}d left`}
                      </Badge>
                    </div>

                    <div>
                      <p className="text-xs text-slate-900 dark:text-slate-100 font-bold truncate">
                        {task.institutionName}
                      </p>
                      <p className="text-[11px] text-amber-950 dark:text-amber-300 mt-1 font-mono leading-relaxed font-medium bg-amber-50/80 dark:bg-amber-950/40 p-2 rounded-lg border border-amber-200/60 dark:border-amber-800/60">
                        {task.recommendedAction}
                      </p>
                    </div>

                    {/* Operational Flags */}
                    <div className="flex flex-wrap gap-1 text-[10px]">
                      {task.missingRenewalEvidence && (
                        <span className="px-2 py-0.5 rounded-md bg-rose-50 dark:bg-rose-950/50 text-rose-800 dark:text-rose-300 border border-rose-200 dark:border-rose-800 font-mono font-semibold">
                          Renewal Evidence Needed
                        </span>
                      )}
                      {task.pendingReplacementReview && (
                        <span className="px-2 py-0.5 rounded-md bg-blue-50 dark:bg-blue-950/50 text-blue-800 dark:text-blue-300 border border-blue-200 dark:border-blue-800 font-mono font-semibold">
                          Replacement Under Review
                        </span>
                      )}
                    </div>

                    <div className="flex items-center justify-between pt-2.5 border-t border-slate-100 dark:border-slate-800 text-[10px]">
                      <span className="text-slate-600 dark:text-slate-400 font-mono font-medium flex items-center gap-1">
                        {task.assignedOfficer ? (
                          <>
                            <span className="text-emerald-600 font-bold">●</span>
                            <span className="text-slate-900 dark:text-white truncate max-w-[110px]">
                              {task.assignedOfficer.split(" ")[0]}
                            </span>
                          </>
                        ) : (
                          <span className="text-slate-400 dark:text-slate-500 italic">
                            Unassigned
                          </span>
                        )}
                      </span>
                      <div className="flex items-center gap-1.5">
                        <Button
                          variant="outline"
                          size="xs"
                          onClick={() => onSelectInstrument(task.fdrId)}
                          title="Open Lifecycle Dossier"
                        >
                          Detail
                        </Button>
                        <Button
                          variant="primary"
                          size="xs"
                          onClick={() => onAssignReviewer(task.fdrId)}
                          title="Assign Scrutiny Officer"
                        >
                          Assign
                        </Button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </Card>
      </section>

      {/* 5. MULTI-FACETED FILTER TOOLBAR (Workstream E.E) */}
      <section aria-label="Maturity Radar Filter Toolbar">
        <Card variant="default" padding="md" className="space-y-3.5">
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
            <div className="w-full lg:max-w-xs">
              <SearchInput
                placeholder="Search FDR, institution, bank, IFSC..."
                value={searchQuery}
                onChange={(val) => {
                  setSearchQuery(val);
                  setCurrentPage(1);
                }}
                onClear={() => {
                  setSearchQuery("");
                  setCurrentPage(1);
                }}
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:flex lg:flex-wrap items-center gap-2">
              {/* Institution Filter */}
              <div className="w-full sm:w-auto min-w-[160px]">
                <Select
                  options={[
                    { value: "ALL", label: "All Institutions" },
                    ...uniqueInstitutions.map(([id, name]) => ({
                      value: id,
                      label: name.length > 26 ? `${name.substring(0, 26)}...` : name,
                    })),
                  ]}
                  value={institutionFilter}
                  onChange={(e) => {
                    setInstitutionFilter(e.target.value);
                    setCurrentPage(1);
                  }}
                  aria-label="Filter by Institution"
                />
              </div>

              {/* Maturity Horizon Filter */}
              <div className="w-full sm:w-auto min-w-[160px]">
                <Select
                  options={[
                    { value: "ALL", label: "All Horizons" },
                    { value: "EXPIRED", label: "Expired / Matured (≤ 0d)" },
                    { value: "CRITICAL_30D", label: "Critical (1–30d)" },
                    { value: "WARNING_60D", label: "Warning (31–60d)" },
                    { value: "HORIZON_90D", label: "Horizon (61–90d)" },
                    { value: "HORIZON_180D", label: "Horizon (91–180d)" },
                    { value: "BEYOND_180D", label: "Beyond 180d (> 180d)" },
                  ]}
                  value={horizonFilter}
                  onChange={(e) => {
                    setHorizonFilter(e.target.value as MaturityHorizonFilter);
                    setCurrentPage(1);
                  }}
                  aria-label="Filter by Maturity Horizon"
                />
              </div>

              {/* Administrative Status Filter */}
              <div className="w-full sm:w-auto min-w-[160px]">
                <Select
                  options={[
                    { value: "ALL", label: "All Administrative States" },
                    { value: "PLEDGED_ACTIVE", label: "Pledged Active" },
                    { value: "MATURED_PENDING_ACTION", label: "Matured (Action Pending)" },
                    { value: "RENEWED", label: "Renewed" },
                    { value: "RELEASE_PENDING", label: "Release Pending" },
                    { value: "RELEASED", label: "Released" },
                    { value: "FORFEITED_ENCASHED", label: "Forfeited / Encashed" },
                  ]}
                  value={adminStatusFilter}
                  onChange={(e) => {
                    setAdminStatusFilter(e.target.value);
                    setCurrentPage(1);
                  }}
                  aria-label="Filter by Administrative Status"
                />
              </div>

              {/* Verification Status Filter */}
              <div className="w-full sm:w-auto min-w-[140px]">
                <Select
                  options={[
                    { value: "ALL", label: "All Verification States" },
                    { value: "VERIFIED", label: "Verified" },
                    { value: "PENDING", label: "Pending" },
                    { value: "DEFICIENT", label: "Deficient" },
                    { value: "REJECTED", label: "Rejected" },
                  ]}
                  value={verificationFilter}
                  onChange={(e) => {
                    setVerificationFilter(e.target.value);
                    setCurrentPage(1);
                  }}
                  aria-label="Filter by Verification Status"
                />
              </div>

              {/* Assignment Filter */}
              <div className="w-full sm:w-auto min-w-[140px]">
                <Select
                  options={[
                    { value: "ALL", label: "All Assignments" },
                    { value: "ASSIGNED", label: "Assigned Reviewer" },
                    { value: "UNASSIGNED", label: "Unassigned" },
                  ]}
                  value={assignmentFilter}
                  onChange={(e) => {
                    setAssignmentFilter(e.target.value);
                    setCurrentPage(1);
                  }}
                  aria-label="Filter by Reviewer Assignment"
                />
              </div>

              {/* Provenance Filter (Workstream C) */}
              <div className="w-full sm:w-auto min-w-[140px]">
                <Select
                  options={[
                    { value: "ALL", label: "All Provenance" },
                    { value: "AUTHENTIC", label: "Authentic Production" },
                    { value: "SYNTHETIC", label: "Demo Fixtures" },
                  ]}
                  value={provenanceFilter}
                  onChange={(e) => {
                    setProvenanceFilter(e.target.value as "ALL" | "AUTHENTIC" | "SYNTHETIC");
                    setCurrentPage(1);
                  }}
                  aria-label="Filter by Data Provenance"
                />
              </div>

              {/* Reset Filters CTA */}
              {hasActiveFilters && (
                <Button
                  variant="outline"
                  size="sm"
                  onClick={handleResetFilters}
                  leftIcon={<RotateCcw className="w-3.5 h-3.5" />}
                  className="w-full sm:w-auto"
                >
                  Reset Filters
                </Button>
              )}
            </div>
          </div>
        </Card>
      </section>

      {/* 6. MASTER RADAR TABLE WITH ACCESSIBLE PAGINATION (Workstream E.F) */}
      <section id="maturity-table-anchor" aria-label="Master Maturity Radar Register">
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden shadow-xs scroll-mt-6">
          <div className="p-4 sm:p-5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between bg-slate-50/50 dark:bg-slate-900/50">
            <div>
              <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100 font-mono uppercase tracking-wider flex items-center gap-2">
                <span
                  className="w-2.5 h-2.5 rounded-full bg-blue-600 animate-pulse motion-reduce:animate-none"
                  aria-hidden="true"
                />
                <span>Maturity Radar Register</span>
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Showing {filteredInstruments.length} matched security deposit instrument{filteredInstruments.length === 1 ? "" : "s"}
              </p>
            </div>
            <Badge variant="cobalt" size="sm">
              Snapshot Loaded
            </Badge>
          </div>

          {filteredInstruments.length === 0 ? (
            <div className="p-6">
              <EmptyState
                title="No Security Deposit Instruments Found"
                description={
                  provenanceFilter === "AUTHENTIC"
                    ? "No authentic production deposits found matching your filters. This environment contains synthetic test fixtures."
                    : "No instruments match the selected radar filter criteria. Try adjusting or resetting your filters."
                }
                actionLabel={hasActiveFilters ? "Clear All Filters" : undefined}
                onAction={hasActiveFilters ? handleResetFilters : undefined}
              />
            </div>
          ) : (
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead scope="col">Instrument Reference</TableHead>
                    <TableHead scope="col">Institution &amp; Bank</TableHead>
                    <TableHead scope="col" className="text-right">Deposit Amount</TableHead>
                    <TableHead scope="col">Maturity Date</TableHead>
                    <TableHead scope="col">Remaining Horizon</TableHead>
                    <TableHead scope="col">Lien &amp; Renewal</TableHead>
                    <TableHead scope="col">Reviewer</TableHead>
                    <TableHead scope="col" className="text-right">
                      Actions
                    </TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {paginatedInstruments.map((inst) => {
                    const task = followUpTasks.find((t) => t.fdrId === inst.id);
                    const isOverdue = inst.daysToMaturity < 0;
                    const isToday = inst.daysToMaturity === 0;
                    const isCritical = inst.daysToMaturity > 0 && inst.daysToMaturity <= 30;
                    const isWarning = inst.daysToMaturity > 30 && inst.daysToMaturity <= 60;
                    const isSynthetic =
                      inst.institutionName.includes("[Synthetic]") || inst.id.startsWith("fdr-synth");

                    return (
                      <TableRow
                        key={inst.id}
                        onClick={() => onSelectInstrument(inst.id)}
                        className="cursor-pointer"
                      >
                        <TableCell className="font-mono font-bold text-slate-900 dark:text-white">
                          <span className="text-blue-700 dark:text-blue-400 font-bold block">
                            {inst.fdrNumber}
                          </span>
                          {inst.predecessorId && (
                            <Badge variant="indigo" size="sm" className="mt-1">
                              ↳ Replaced Predecessor
                            </Badge>
                          )}
                          {isSynthetic && (
                            <span className="inline-block px-1.5 py-0.2 rounded text-[9px] font-mono text-amber-700 dark:text-amber-400 bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/60 mt-1">
                              Demo Fixture
                            </span>
                          )}
                        </TableCell>

                        <TableCell>
                          <div className="font-bold text-slate-900 dark:text-white max-w-xs truncate">
                            {inst.institutionName}
                          </div>
                          <div className="text-[11px] text-slate-500 dark:text-slate-400 font-mono font-medium mt-0.5">
                            {inst.bankName} •{" "}
                            <span className="text-blue-600 dark:text-blue-400 font-bold">
                              {inst.ifscCode}
                            </span>
                          </div>
                        </TableCell>

                        <TableCell className="font-mono font-bold text-slate-900 dark:text-white text-xs tabular-nums text-right">
                          {formatCurrency(inst.amount)}
                        </TableCell>

                        <TableCell className="font-mono text-slate-600 dark:text-slate-400 text-xs">
                          {formatDate(inst.maturityDate)}
                        </TableCell>

                        <TableCell>
                          <Badge
                            variant={
                              isOverdue || isToday
                                ? "rose"
                                : isCritical
                                ? "amber"
                                : isWarning
                                ? "amber"
                                : "emerald"
                            }
                            size="sm"
                            dot
                            pulse={isOverdue || isToday}
                          >
                            {isOverdue
                              ? `Overdue (${Math.abs(inst.daysToMaturity)}d)`
                              : isToday
                              ? "Matures Today"
                              : `${inst.daysToMaturity}d left`}
                          </Badge>
                        </TableCell>

                        <TableCell className="text-[11px]">
                          <Badge
                            variant={inst.isLienMarked ? "emerald" : "rose"}
                            size="sm"
                            className="block w-fit mb-1"
                          >
                            {inst.isLienMarked ? "✓ Lien Marked" : "⚠ Lien Missing"}
                          </Badge>
                          <span className="text-[10px] text-slate-500 dark:text-slate-400 font-mono font-medium block">
                            {inst.renewalState === "RENEWAL_REQUESTED"
                              ? "Renewal Petition In Review"
                              : inst.renewalState === "RENEWED_ACTIVE"
                              ? "Renewed Active"
                              : inst.renewalState === "REPLACED_SUPERSEDED"
                              ? "Replaced / Superseded"
                              : inst.renewalState}
                          </span>
                        </TableCell>

                        <TableCell className="text-xs text-slate-700 dark:text-slate-300">
                          {task?.assignedOfficer ? (
                            <span className="font-mono text-slate-900 dark:text-white font-bold flex items-center gap-1">
                              <span className="text-emerald-600 font-bold">●</span>{" "}
                              {task.assignedOfficer}
                            </span>
                          ) : (
                            <span className="text-slate-400 dark:text-slate-500 italic">
                              Unassigned
                            </span>
                          )}
                        </TableCell>

                        <TableCell
                          className="text-right"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <div className="flex items-center justify-end gap-1.5">
                            <Button
                              variant="outline"
                              size="xs"
                              onClick={() => onSelectInstrument(inst.id)}
                              title="Open in Instrument Lifecycle Explorer"
                            >
                              Lifecycle
                            </Button>

                            <Button
                              variant="outline"
                              size="xs"
                              onClick={() => onOpenWorkbench(inst.id)}
                              title="Open Evidence Discrepancy Workbench"
                            >
                              Workbench
                            </Button>

                            {(isOverdue || isToday || isCritical) &&
                              inst.renewalState !== "RENEWAL_REQUESTED" &&
                              inst.renewalState !== "RENEWED_ACTIVE" && (
                                <Button
                                  variant="primary"
                                  size="xs"
                                  onClick={() => onOpenRenewalModal(inst)}
                                  title="Submit Renewal Petition"
                                >
                                  Renew
                                </Button>
                              )}
                          </div>
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            </div>
          )}

          {/* Accessible Pagination Footer */}
          {totalPages > 1 && (
            <div className="p-3 border-t border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-900/50 flex items-center justify-between text-xs text-slate-500 dark:text-slate-400 font-mono">
              <span>
                Page {currentPage} of {totalPages} ({filteredInstruments.length} total)
              </span>
              <div className="flex items-center gap-1.5">
                <Button
                  variant="outline"
                  size="xs"
                  disabled={currentPage === 1}
                  onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                  aria-label="Go to previous page"
                >
                  Previous
                </Button>
                <Button
                  variant="outline"
                  size="xs"
                  disabled={currentPage === totalPages}
                  onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                  aria-label="Go to next page"
                >
                  Next
                </Button>
              </div>
            </div>
          )}
        </div>
      </section>
    </div>
  );
}
