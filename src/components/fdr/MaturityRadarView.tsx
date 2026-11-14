"use client";

import React, { useState, useMemo } from "react";
import type {
  FdrInstrumentDto,
  MaturityHorizonFilter,
  MaturityFollowUpTask,
} from "@/lib/fdr/types";
import { evaluateMaturityFollowUpTasks } from "@/lib/fdr/lifecycleService";

interface MaturityRadarViewProps {
  instruments: FdrInstrumentDto[];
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
  onSelectInstrument,
  onOpenWorkbench,
  onOpenRenewalModal,
  onAssignReviewer,
  showToast,
}: MaturityRadarViewProps) {
  // Filters
  const [institutionFilter, setInstitutionFilter] = useState<string>("ALL");
  const [horizonFilter, setHorizonFilter] = useState<MaturityHorizonFilter>("ALL");
  const [adminStatusFilter, setAdminStatusFilter] = useState<string>("ALL");
  const [verificationFilter, setVerificationFilter] = useState<string>("ALL");
  const [assignmentFilter, setAssignmentFilter] = useState<string>("ALL");
  const [searchQuery, setSearchQuery] = useState<string>("");
  const [currentPage, setCurrentPage] = useState<number>(1);
  const pageSize = 8;

  // Active follow-up tasks evaluated from real instruments
  const followUpTasks = useMemo(() => {
    return evaluateMaturityFollowUpTasks(instruments);
  }, [instruments]);

  // Unique institutions list for dropdown
  const uniqueInstitutions = useMemo(() => {
    const map = new Map<string, string>();
    for (const inst of instruments) {
      map.set(inst.institutionId, inst.institutionName);
    }
    return Array.from(map.entries());
  }, [instruments]);

  // Aggregated amounts and counts for the 6 horizons
  const horizonStats = useMemo(() => {
    const expiredList = instruments.filter((i) => i.daysToMaturity <= 0);
    const criticalList = instruments.filter((i) => i.daysToMaturity > 0 && i.daysToMaturity <= 30);
    const warningList = instruments.filter((i) => i.daysToMaturity > 30 && i.daysToMaturity <= 60);
    const horizon90List = instruments.filter((i) => i.daysToMaturity > 60 && i.daysToMaturity <= 90);
    const horizon180List = instruments.filter((i) => i.daysToMaturity > 90 && i.daysToMaturity <= 180);
    const beyond180List = instruments.filter((i) => i.daysToMaturity > 180);

    const sumAmount = (list: FdrInstrumentDto[]) => list.reduce((acc, curr) => acc + (curr.amount || 0), 0);

    return {
      expired: { count: expiredList.length, amount: sumAmount(expiredList) },
      critical30: { count: criticalList.length, amount: sumAmount(criticalList) },
      warning60: { count: warningList.length, amount: sumAmount(warningList) },
      horizon90: { count: horizon90List.length, amount: sumAmount(horizon90List) },
      horizon180: { count: horizon180List.length, amount: sumAmount(horizon180List) },
      beyond180: { count: beyond180List.length, amount: sumAmount(beyond180List) },
    };
  }, [instruments]);

  // Filtered instruments
  const filteredInstruments = useMemo(() => {
    return instruments.filter((inst) => {
      // 1. Search Query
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

      // 3. Maturity Horizon
      if (horizonFilter === "EXPIRED" && inst.daysToMaturity > 0) return false;
      if (horizonFilter === "CRITICAL_30D" && (inst.daysToMaturity <= 0 || inst.daysToMaturity > 30)) return false;
      if (horizonFilter === "WARNING_60D" && (inst.daysToMaturity <= 30 || inst.daysToMaturity > 60)) return false;
      if (horizonFilter === "HORIZON_90D" && (inst.daysToMaturity <= 60 || inst.daysToMaturity > 90)) return false;
      if (horizonFilter === "HORIZON_180D" && (inst.daysToMaturity <= 90 || inst.daysToMaturity > 180)) return false;
      if (horizonFilter === "BEYOND_180D" && inst.daysToMaturity <= 180) return false;
      if (horizonFilter === "HEALTHY_ABOVE_90D" && inst.daysToMaturity <= 90) return false;

      // 4. Administrative Status
      if (adminStatusFilter !== "ALL" && inst.administrativeState !== adminStatusFilter) {
        return false;
      }

      // 5. Verification Status
      if (verificationFilter !== "ALL" && inst.verificationState !== verificationFilter) {
        return false;
      }

      // 6. Assignment Filter
      if (assignmentFilter === "UNASSIGNED") {
        const task = followUpTasks.find((t) => t.fdrId === inst.id);
        if (task && task.assignedOfficer) return false;
      } else if (assignmentFilter === "ASSIGNED") {
        const task = followUpTasks.find((t) => t.fdrId === inst.id);
        if (!task || !task.assignedOfficer) return false;
      }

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
    followUpTasks,
  ]);

  // Pagination
  const totalPages = Math.max(1, Math.ceil(filteredInstruments.length / pageSize));
  const paginatedInstruments = filteredInstruments.slice(
    (currentPage - 1) * pageSize,
    currentPage * pageSize
  );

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
    document.getElementById("maturity-table-anchor")?.scrollIntoView({ behavior: "smooth" });
  };

  return (
    <div className="space-y-6">
      {/* 1. OPERATIONAL KPI METRIC TILES - 6 INTERACTIVE HORIZON SELECTORS */}
      <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-3.5">
        {/* Horizon 1: Expired */}
        <button
          type="button"
          onClick={() => {
            setHorizonFilter(horizonFilter === "EXPIRED" ? "ALL" : "EXPIRED");
            setCurrentPage(1);
            scrollToTable();
          }}
          className={`p-4 rounded-2xl border-2 text-left transition-all motion-reduce:transition-none cursor-pointer shadow-sm hover:-translate-y-1 hover:shadow-md ${
            horizonFilter === "EXPIRED"
              ? "border-rose-500 ring-4 ring-rose-500/20 bg-gradient-to-br from-rose-100 via-white to-red-100 dark:from-rose-950/60 dark:via-slate-900 dark:to-rose-900/40 shadow-md"
              : "border-rose-200/90 dark:border-rose-900/50 bg-gradient-to-br from-rose-50/80 via-white to-red-50/40 dark:from-rose-950/30 dark:via-slate-900/90 dark:to-rose-950/10 hover:border-rose-400 dark:hover:border-rose-600"
          }`}
        >
          <div className="flex items-center justify-between">
            <span className="text-[10px] font-mono font-extrabold text-rose-700 dark:text-rose-400 block uppercase tracking-wider">
              Expired (≤ 0d)
            </span>
            <span className="h-2 w-2 rounded-full bg-rose-500 animate-pulse shadow-xs shadow-rose-500" />
          </div>
          <span className="text-2xl font-black text-rose-900 dark:text-white font-mono tabular-nums mt-1.5 block">
            {horizonStats.expired.count}
          </span>
          <span className="text-[11px] font-mono font-bold text-rose-700 dark:text-rose-300 block mt-0.5">
            {formatShortCurrency(horizonStats.expired.amount)}
          </span>
          <span className="text-[10px] text-rose-600 dark:text-rose-400 font-medium block mt-1">Lock-in broken</span>
        </button>

        {/* Horizon 2: 30-Day Critical */}
        <button
          type="button"
          onClick={() => {
            setHorizonFilter(horizonFilter === "CRITICAL_30D" ? "ALL" : "CRITICAL_30D");
            setCurrentPage(1);
            scrollToTable();
          }}
          className={`p-4 rounded-2xl border-2 text-left transition-all motion-reduce:transition-none cursor-pointer shadow-sm hover:-translate-y-1 hover:shadow-md ${
            horizonFilter === "CRITICAL_30D"
              ? "border-amber-500 ring-4 ring-amber-500/20 bg-gradient-to-br from-amber-100 via-white to-orange-100 dark:from-amber-950/60 dark:via-slate-900 dark:to-amber-900/40 shadow-md"
              : "border-amber-200/90 dark:border-amber-900/50 bg-gradient-to-br from-amber-50/80 via-white to-orange-50/40 dark:from-amber-950/30 dark:via-slate-900/90 dark:to-amber-950/10 hover:border-amber-400 dark:hover:border-amber-600"
          }`}
        >
          <div className="flex items-center justify-between">
            <span className="text-[10px] font-mono font-extrabold text-amber-800 dark:text-amber-400 block uppercase tracking-wider">
              Critical (1–30d)
            </span>
            <span className="h-2 w-2 rounded-full bg-amber-500 shadow-xs shadow-amber-500" />
          </div>
          <span className="text-2xl font-black text-amber-950 dark:text-white font-mono tabular-nums mt-1.5 block">
            {horizonStats.critical30.count}
          </span>
          <span className="text-[11px] font-mono font-bold text-amber-800 dark:text-amber-300 block mt-0.5">
            {formatShortCurrency(horizonStats.critical30.amount)}
          </span>
          <span className="text-[10px] text-amber-700 dark:text-amber-400 font-medium block mt-1">Urgent notice</span>
        </button>

        {/* Horizon 3: 60-Day Warning */}
        <button
          type="button"
          onClick={() => {
            setHorizonFilter(horizonFilter === "WARNING_60D" ? "ALL" : "WARNING_60D");
            setCurrentPage(1);
            scrollToTable();
          }}
          className={`p-4 rounded-2xl border-2 text-left transition-all motion-reduce:transition-none cursor-pointer shadow-sm hover:-translate-y-1 hover:shadow-md ${
            horizonFilter === "WARNING_60D"
              ? "border-yellow-500 ring-4 ring-yellow-500/20 bg-gradient-to-br from-yellow-100 via-white to-amber-100 dark:from-yellow-950/60 dark:via-slate-900 dark:to-yellow-900/40 shadow-md"
              : "border-yellow-200/90 dark:border-yellow-900/50 bg-gradient-to-br from-yellow-50/80 via-white to-amber-50/40 dark:from-yellow-950/30 dark:via-slate-900/90 dark:to-yellow-950/10 hover:border-yellow-400 dark:hover:border-yellow-600"
          }`}
        >
          <div className="flex items-center justify-between">
            <span className="text-[10px] font-mono font-extrabold text-yellow-800 dark:text-yellow-400 block uppercase tracking-wider">
              Warning (31–60d)
            </span>
            <span className="h-2 w-2 rounded-full bg-yellow-500 shadow-xs shadow-yellow-500" />
          </div>
          <span className="text-2xl font-black text-yellow-950 dark:text-white font-mono tabular-nums mt-1.5 block">
            {horizonStats.warning60.count}
          </span>
          <span className="text-[11px] font-mono font-bold text-yellow-800 dark:text-yellow-300 block mt-0.5">
            {formatShortCurrency(horizonStats.warning60.amount)}
          </span>
          <span className="text-[10px] text-yellow-700 dark:text-yellow-400 font-medium block mt-1">Early monitor</span>
        </button>

        {/* Horizon 4: 90-Day Planning */}
        <button
          type="button"
          onClick={() => {
            setHorizonFilter(horizonFilter === "HORIZON_90D" ? "ALL" : "HORIZON_90D");
            setCurrentPage(1);
            scrollToTable();
          }}
          className={`p-4 rounded-2xl border-2 text-left transition-all motion-reduce:transition-none cursor-pointer shadow-sm hover:-translate-y-1 hover:shadow-md ${
            horizonFilter === "HORIZON_90D"
              ? "border-[#3758F9] ring-4 ring-blue-500/20 bg-gradient-to-br from-blue-100 via-white to-indigo-100 dark:from-blue-950/60 dark:via-slate-900 dark:to-blue-900/40 shadow-md"
              : "border-blue-200/90 dark:border-blue-900/50 bg-gradient-to-br from-blue-50/80 via-white to-indigo-50/40 dark:from-blue-950/30 dark:via-slate-900/90 dark:to-blue-950/10 hover:border-blue-400 dark:hover:border-blue-600"
          }`}
        >
          <div className="flex items-center justify-between">
            <span className="text-[10px] font-mono font-extrabold text-blue-800 dark:text-blue-400 block uppercase tracking-wider">
              Horizon (61–90d)
            </span>
            <span className="h-2 w-2 rounded-full bg-blue-500 shadow-xs shadow-blue-500" />
          </div>
          <span className="text-2xl font-black text-[#111827] dark:text-white font-mono tabular-nums mt-1.5 block">
            {horizonStats.horizon90.count}
          </span>
          <span className="text-[11px] font-mono font-bold text-blue-700 dark:text-blue-300 block mt-0.5">
            {formatShortCurrency(horizonStats.horizon90.amount)}
          </span>
          <span className="text-[10px] text-blue-600 dark:text-blue-400 font-medium block mt-1">Planning stage</span>
        </button>

        {/* Horizon 5: 180-Day Horizon */}
        <button
          type="button"
          onClick={() => {
            setHorizonFilter(horizonFilter === "HORIZON_180D" ? "ALL" : "HORIZON_180D");
            setCurrentPage(1);
            scrollToTable();
          }}
          className={`p-4 rounded-2xl border-2 text-left transition-all motion-reduce:transition-none cursor-pointer shadow-sm hover:-translate-y-1 hover:shadow-md ${
            horizonFilter === "HORIZON_180D"
              ? "border-indigo-500 ring-4 ring-indigo-500/20 bg-gradient-to-br from-indigo-100 via-white to-purple-100 dark:from-indigo-950/60 dark:via-slate-900 dark:to-indigo-900/40 shadow-md"
              : "border-indigo-200/90 dark:border-indigo-900/50 bg-gradient-to-br from-indigo-50/80 via-white to-purple-50/40 dark:from-indigo-950/30 dark:via-slate-900/90 dark:to-indigo-950/10 hover:border-indigo-400 dark:hover:border-indigo-600"
          }`}
        >
          <div className="flex items-center justify-between">
            <span className="text-[10px] font-mono font-extrabold text-indigo-800 dark:text-indigo-400 block uppercase tracking-wider">
              Horizon (91–180d)
            </span>
            <span className="h-2 w-2 rounded-full bg-indigo-500 shadow-xs shadow-indigo-500" />
          </div>
          <span className="text-2xl font-black text-indigo-950 dark:text-white font-mono tabular-nums mt-1.5 block">
            {horizonStats.horizon180.count}
          </span>
          <span className="text-[11px] font-mono font-bold text-indigo-800 dark:text-indigo-300 block mt-0.5">
            {formatShortCurrency(horizonStats.horizon180.amount)}
          </span>
          <span className="text-[10px] text-indigo-600 dark:text-indigo-400 font-medium block mt-1">Scheduled audit</span>
        </button>

        {/* Horizon 6: Beyond 180 Days */}
        <button
          type="button"
          onClick={() => {
            setHorizonFilter(horizonFilter === "BEYOND_180D" ? "ALL" : "BEYOND_180D");
            setCurrentPage(1);
            scrollToTable();
          }}
          className={`p-4 rounded-2xl border-2 text-left transition-all motion-reduce:transition-none cursor-pointer shadow-sm hover:-translate-y-1 hover:shadow-md ${
            horizonFilter === "BEYOND_180D"
              ? "border-emerald-500 ring-4 ring-emerald-500/20 bg-gradient-to-br from-emerald-100 via-white to-teal-100 dark:from-emerald-950/60 dark:via-slate-900 dark:to-emerald-900/40 shadow-md"
              : "border-emerald-200/90 dark:border-emerald-900/50 bg-gradient-to-br from-emerald-50/80 via-white to-teal-50/40 dark:from-emerald-950/30 dark:via-slate-900/90 dark:to-emerald-950/10 hover:border-emerald-400 dark:hover:border-emerald-600"
          }`}
        >
          <div className="flex items-center justify-between">
            <span className="text-[10px] font-mono font-extrabold text-emerald-800 dark:text-emerald-400 block uppercase tracking-wider">
              Healthy (&gt; 180d)
            </span>
            <span className="h-2 w-2 rounded-full bg-emerald-500 shadow-xs shadow-emerald-500" />
          </div>
          <span className="text-2xl font-black text-emerald-950 dark:text-white font-mono tabular-nums mt-1.5 block">
            {horizonStats.beyond180.count}
          </span>
          <span className="text-[11px] font-mono font-bold text-emerald-800 dark:text-emerald-300 block mt-0.5">
            {formatShortCurrency(horizonStats.beyond180.amount)}
          </span>
          <span className="text-[10px] text-emerald-600 dark:text-emerald-400 font-medium block mt-1">Statutory compliant</span>
        </button>
      </div>

      {/* 2. STATUTORY MATURITY FOLLOW-UP QUEUE DESK */}
      {followUpTasks.length > 0 && (
        <div className="p-5 rounded-2xl border-2 border-amber-300/80 dark:border-amber-800/60 bg-gradient-to-r from-amber-500/10 via-orange-500/5 to-white dark:from-amber-950/20 dark:via-slate-900/90 dark:to-slate-900/90 shadow-sm space-y-3.5 transition-colors">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-amber-200/80 dark:border-amber-800/60 pb-3">
            <div className="flex items-center gap-2">
              <span className="h-2.5 w-2.5 rounded-full bg-amber-500 shadow-xs shadow-amber-500 animate-pulse" />
              <h3 className="text-xs font-extrabold font-mono uppercase tracking-wider text-amber-950 dark:text-amber-300">
                Statutory Maturity Follow-Up Queue ({followUpTasks.length} Active Tasks)
              </h3>
            </div>
            <span className="text-[11px] text-amber-900 dark:text-amber-400 font-mono font-medium">
              Prioritized by urgency &amp; remaining lock-in tenure
            </span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3.5">
            {followUpTasks.slice(0, 3).map((task) => (
              <div
                key={task.id}
                className="p-4 rounded-xl bg-white dark:bg-slate-800/90 border-2 border-slate-200/80 dark:border-slate-700/80 hover:border-amber-400 dark:hover:border-amber-500 hover:shadow-md hover:-translate-y-0.5 transition-all duration-150 space-y-3 shadow-2xs group"
              >
                <div className="flex items-center justify-between">
                  <span className="font-mono font-black text-xs text-slate-900 dark:text-white group-hover:text-amber-700 dark:group-hover:text-amber-400 transition-colors">
                    {task.fdrNumber}
                  </span>
                  <span
                    className={`text-[9px] font-mono font-extrabold px-2.5 py-0.5 rounded-full shadow-2xs flex items-center gap-1 ${
                      task.priority === "HIGH"
                        ? "bg-rose-100 dark:bg-rose-950/60 text-rose-800 dark:text-rose-300 border border-rose-300 dark:border-rose-700"
                        : "bg-amber-100 dark:bg-amber-950/60 text-amber-900 dark:text-amber-300 border border-amber-300 dark:border-amber-700"
                    }`}
                  >
                    <span className={`w-1.5 h-1.5 rounded-full ${task.priority === "HIGH" ? "bg-rose-600 animate-pulse" : "bg-amber-600"}`} />
                    {task.daysToMaturity <= 0 ? "MATURED" : `${task.daysToMaturity}d left`}
                  </span>
                </div>

                <div>
                  <p className="text-xs text-slate-900 dark:text-white font-bold truncate">
                    {task.institutionName}
                  </p>
                  <p className="text-[11px] text-amber-900 dark:text-amber-300 mt-1 font-mono leading-relaxed font-medium bg-amber-50/70 dark:bg-amber-950/40 p-2 rounded-lg border border-amber-200/60 dark:border-amber-800/60">
                    {task.recommendedAction}
                  </p>
                </div>

                <div className="flex items-center justify-between pt-2.5 border-t border-slate-100 dark:border-slate-700 text-[10px]">
                  <span className="text-slate-600 dark:text-slate-400 font-mono font-medium flex items-center gap-1">
                    {task.assignedOfficer ? (
                      <>
                        <span className="text-emerald-600 font-bold">●</span>
                        <span className="text-slate-900 dark:text-white">{task.assignedOfficer.split(" ")[0]}</span>
                      </>
                    ) : (
                      <span className="text-slate-400 dark:text-slate-500 italic">Unassigned</span>
                    )}
                  </span>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => onSelectInstrument(task.fdrId)}
                      className="px-2.5 py-1 font-mono font-bold rounded-lg bg-slate-100 dark:bg-slate-700 hover:bg-slate-200 dark:hover:bg-slate-600 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-600 transition-all cursor-pointer shadow-2xs active:scale-95"
                    >
                      Detail
                    </button>
                    <button
                      type="button"
                      onClick={() => onAssignReviewer(task.fdrId)}
                      className="px-2.5 py-1 font-mono font-bold rounded-lg bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-700 hover:to-indigo-700 text-white transition-all cursor-pointer shadow-2xs active:scale-95"
                    >
                      Assign
                    </button>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* 3. MULTI-FACETED FILTER CONTROLS */}
      <div className="bg-white dark:bg-slate-900/90 border-2 border-slate-200/80 dark:border-slate-800 rounded-2xl p-4 sm:p-5 space-y-3.5 shadow-sm transition-colors">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div className="flex-1 relative">
            <input
              type="text"
              placeholder="Search reference, institution, bank, or IFSC..."
              value={searchQuery}
              onChange={(e) => {
                setSearchQuery(e.target.value);
                setCurrentPage(1);
              }}
              className="w-full px-4 py-2.5 text-xs font-mono rounded-xl border-2 border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-white placeholder-slate-400 dark:placeholder-slate-500 font-medium focus:outline-none focus:border-[#3758F9] focus:bg-white dark:focus:bg-slate-800 focus:ring-3 focus:ring-blue-500/10 transition-all shadow-2xs"
            />
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            {/* Institution Filter */}
            <select
              value={institutionFilter}
              onChange={(e) => {
                setInstitutionFilter(e.target.value);
                setCurrentPage(1);
              }}
              className="px-3 py-2 text-xs font-mono rounded-xl border-2 border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 font-bold focus:outline-none focus:border-[#3758F9] cursor-pointer shadow-2xs hover:border-slate-300 dark:hover:border-slate-600 transition-colors"
            >
              <option value="ALL">All Institutions</option>
              {uniqueInstitutions.map(([id, name]) => (
                <option key={id} value={id}>
                  {name.length > 28 ? name.substring(0, 28) + "..." : name}
                </option>
              ))}
            </select>

            {/* Maturity Horizon Filter */}
            <select
              value={horizonFilter}
              onChange={(e) => {
                setHorizonFilter(e.target.value as MaturityHorizonFilter);
                setCurrentPage(1);
              }}
              className="px-3 py-2 text-xs font-mono rounded-xl border-2 border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 font-bold focus:outline-none focus:border-[#3758F9] cursor-pointer shadow-2xs hover:border-slate-300 dark:hover:border-slate-600 transition-colors"
            >
              <option value="ALL">All Horizons</option>
              <option value="EXPIRED">Matured / Expired (≤ 0d)</option>
              <option value="CRITICAL_30D">Critical (&lt; 30 Days)</option>
              <option value="WARNING_60D">Warning (31 – 60 Days)</option>
              <option value="HORIZON_90D">Horizon (61 – 90 Days)</option>
              <option value="HORIZON_180D">Horizon (91 – 180 Days)</option>
              <option value="BEYOND_180D">Healthy (&gt; 180 Days)</option>
            </select>

            {/* Administrative Status */}
            <select
              value={adminStatusFilter}
              onChange={(e) => {
                setAdminStatusFilter(e.target.value);
                setCurrentPage(1);
              }}
              className="px-3 py-2 text-xs font-mono rounded-xl border-2 border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 font-bold focus:outline-none focus:border-[#3758F9] cursor-pointer shadow-2xs hover:border-slate-300 dark:hover:border-slate-600 transition-colors"
            >
              <option value="ALL">All Admin States</option>
              <option value="PLEDGED_ACTIVE">Pledged Active</option>
              <option value="MATURED_PENDING_ACTION">Matured (Action Pending)</option>
              <option value="RENEWED">Renewed</option>
              <option value="RELEASE_PENDING">Release Pending</option>
              <option value="RELEASED">Released</option>
            </select>

            {/* Verification Status */}
            <select
              value={verificationFilter}
              onChange={(e) => {
                setVerificationFilter(e.target.value);
                setCurrentPage(1);
              }}
              className="px-3 py-2 text-xs font-mono rounded-xl border-2 border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 font-bold focus:outline-none focus:border-[#3758F9] cursor-pointer shadow-2xs hover:border-slate-300 dark:hover:border-slate-600 transition-colors"
            >
              <option value="ALL">All Verification States</option>
              <option value="VERIFIED">Verified</option>
              <option value="PENDING">Pending</option>
              <option value="DEFICIENT">Deficient</option>
              <option value="REJECTED">Rejected</option>
            </select>

            {/* Assignment Filter */}
            <select
              value={assignmentFilter}
              onChange={(e) => {
                setAssignmentFilter(e.target.value);
                setCurrentPage(1);
              }}
              className="px-3 py-2 text-xs font-mono rounded-xl border-2 border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 font-bold focus:outline-none focus:border-[#3758F9] cursor-pointer shadow-2xs hover:border-slate-300 dark:hover:border-slate-600 transition-colors"
            >
              <option value="ALL">All Assignments</option>
              <option value="ASSIGNED">Assigned Reviewer</option>
              <option value="UNASSIGNED">Unassigned</option>
            </select>
          </div>
        </div>
      </div>

      {/* 4. MASTER RADAR TABLE WITH ACCESSIBLE PAGINATION */}
      <div id="maturity-table-anchor" className="bg-white dark:bg-slate-900/90 border-2 border-slate-200/80 dark:border-slate-800 rounded-2xl overflow-hidden shadow-sm scroll-mt-6 transition-colors">
        <div className="p-4 sm:p-5 border-b-2 border-slate-200 dark:border-slate-800 flex items-center justify-between bg-gradient-to-r from-slate-50 via-blue-50/20 to-slate-50 dark:from-slate-900 dark:via-slate-800/40 dark:to-slate-900">
          <div>
            <h2 className="text-sm font-extrabold text-[#111827] dark:text-white font-mono uppercase tracking-wider flex items-center gap-2">
              <span className="w-2.5 h-2.5 rounded-full bg-[#3758F9] shadow-xs shadow-blue-500 animate-pulse" />
              <span>Maturity Radar &amp; Early-Warning Register</span>
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 font-medium">
              Showing {filteredInstruments.length} matched security deposit instrument{filteredInstruments.length === 1 ? "" : "s"}
            </p>
          </div>
          <span className="text-xs font-mono font-bold text-[#3758F9] dark:text-blue-400 flex items-center gap-1.5 bg-gradient-to-r from-blue-50 to-indigo-50 dark:from-blue-950/40 dark:to-indigo-950/40 px-3 py-1 rounded-full border-2 border-blue-200 dark:border-blue-700/60 shadow-2xs">
            <span className="h-2 w-2 rounded-full bg-[#3758F9] animate-pulse" />
            Radar Telemetry Active
          </span>
        </div>

        {filteredInstruments.length === 0 ? (
          <div className="p-12 text-center text-slate-500 dark:text-slate-400 font-mono text-xs">
            <span className="text-3xl block mb-2 opacity-50">🔍</span>
            No security deposit instruments match the selected radar filter criteria.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b-2 border-slate-200 dark:border-slate-700 bg-gradient-to-r from-slate-100 via-blue-50/20 to-slate-100 dark:from-slate-800/90 dark:via-slate-800/60 dark:to-slate-800/90 text-[11px] font-mono font-bold text-slate-700 dark:text-slate-300 uppercase tracking-wider">
                  <th className="p-3.5 pl-4">Instrument Reference</th>
                  <th className="p-3.5">Institution &amp; Bank</th>
                  <th className="p-3.5">Deposit Amount</th>
                  <th className="p-3.5">Maturity Date</th>
                  <th className="p-3.5">Remaining Horizon</th>
                  <th className="p-3.5">Lien &amp; Renewal</th>
                  <th className="p-3.5">Reviewer</th>
                  <th className="p-3.5 pr-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {paginatedInstruments.map((inst) => {
                  const task = followUpTasks.find((t) => t.fdrId === inst.id);
                  const isExpired = inst.daysToMaturity <= 0;
                  const isCritical = inst.daysToMaturity > 0 && inst.daysToMaturity <= 30;
                  const isWarning = inst.daysToMaturity > 30 && inst.daysToMaturity <= 60;

                  return (
                    <tr
                      key={inst.id}
                      onClick={() => onSelectInstrument(inst.id)}
                      className="hover:bg-gradient-to-r hover:from-blue-50/60 hover:via-indigo-50/30 hover:to-white dark:hover:from-slate-800/60 dark:hover:via-slate-800/40 dark:hover:to-slate-800/60 cursor-pointer transition-all duration-150 group border-b border-slate-100 dark:border-slate-800/60"
                    >
                      <td className="p-3.5 pl-4 font-mono font-bold text-slate-900 dark:text-white">
                        <span className="text-blue-700 dark:text-blue-400 group-hover:text-blue-800 dark:group-hover:text-blue-300 transition-colors font-black">
                          {inst.fdrNumber}
                        </span>
                        {inst.predecessorId && (
                          <span className="block text-[9px] text-purple-700 dark:text-purple-400 font-mono mt-0.5 font-bold">
                            ↳ Replaced Predecessor
                          </span>
                        )}
                      </td>
                      <td className="p-3.5">
                        <div className="font-bold text-slate-900 dark:text-white max-w-xs truncate group-hover:text-blue-600 dark:group-hover:text-blue-400 transition-colors">
                          {inst.institutionName}
                        </div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400 font-mono font-medium mt-0.5">
                          {inst.bankName} • <span className="text-blue-600 dark:text-blue-400 font-bold">{inst.ifscCode}</span>
                        </div>
                      </td>
                      <td className="p-3.5 font-mono font-black text-slate-900 dark:text-white text-[13px] tabular-nums tracking-tight">
                        {formatCurrency(inst.amount)}
                      </td>
                      <td className="p-3.5 font-mono text-slate-600 dark:text-slate-400 font-medium">
                        {formatDate(inst.maturityDate)}
                      </td>
                      <td className="p-3.5">
                        <span
                          className={`inline-flex items-center gap-1.5 font-mono text-[10px] font-bold px-2.5 py-0.5 rounded-full shadow-2xs ${
                            isExpired
                              ? "bg-rose-100/90 dark:bg-rose-950/60 text-rose-800 dark:text-rose-300 border border-rose-300 dark:border-rose-700"
                              : isCritical
                              ? "bg-amber-100/90 dark:bg-amber-950/60 text-amber-900 dark:text-amber-300 border border-amber-300 dark:border-amber-700"
                              : isWarning
                              ? "bg-yellow-100/90 dark:bg-yellow-950/60 text-yellow-900 dark:text-yellow-300 border border-yellow-300 dark:border-yellow-700"
                              : "bg-emerald-100/90 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300 border border-emerald-300 dark:border-emerald-700"
                          }`}
                        >
                          <span
                            className={`w-1.5 h-1.5 rounded-full ${
                              isExpired
                                ? "bg-rose-600 animate-pulse"
                                : isCritical
                                ? "bg-amber-600"
                                : isWarning
                                ? "bg-yellow-600"
                                : "bg-emerald-600"
                            }`}
                          />
                          <span>
                            {isExpired
                              ? `Overdue (${Math.abs(inst.daysToMaturity)}d)`
                              : `${inst.daysToMaturity} Days`}
                          </span>
                        </span>
                      </td>
                      <td className="p-3.5 text-[11px]">
                        <span
                          className={`font-mono font-bold block ${
                            inst.isLienMarked ? "text-emerald-700 dark:text-emerald-400" : "text-rose-600 dark:text-rose-400"
                          }`}
                        >
                          {inst.isLienMarked ? "✓ Lien Marked" : "⚠ Lien Missing"}
                        </span>
                        <span className="text-[10px] text-slate-500 dark:text-slate-400 font-mono font-medium">
                          {inst.renewalState === "RENEWAL_REQUESTED"
                            ? "Renewal Petition In Review"
                            : inst.renewalState}
                        </span>
                      </td>
                      <td className="p-3.5 text-[11px] text-slate-700 dark:text-slate-300">
                        {task?.assignedOfficer ? (
                          <span className="font-mono text-slate-900 dark:text-white font-bold flex items-center gap-1">
                            <span className="text-emerald-600">●</span> {task.assignedOfficer}
                          </span>
                        ) : (
                          <span className="text-slate-400 dark:text-slate-500 italic">Unassigned</span>
                        )}
                      </td>
                      <td
                        className="p-3.5 pr-4 text-right"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <div className="flex items-center justify-end gap-1.5">
                          <button
                            type="button"
                            onClick={() => onSelectInstrument(inst.id)}
                            className="px-2.5 py-1 text-[11px] font-mono font-bold rounded-lg bg-blue-50 dark:bg-blue-950/40 hover:bg-blue-100 dark:hover:bg-blue-900/60 text-blue-700 dark:text-blue-300 border border-blue-200 dark:border-blue-700/60 transition-all cursor-pointer shadow-2xs active:scale-95"
                            title="Open in Instrument Lifecycle Explorer"
                          >
                            Lifecycle
                          </button>

                          <button
                            type="button"
                            onClick={() => onOpenWorkbench(inst.id)}
                            className="px-2.5 py-1 text-[11px] font-mono font-bold rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-slate-700 transition-all cursor-pointer shadow-2xs active:scale-95"
                            title="Open Evidence Discrepancy Workbench"
                          >
                            Workbench
                          </button>

                          {(isExpired || isCritical) &&
                            inst.renewalState !== "RENEWAL_REQUESTED" && (
                              <button
                                type="button"
                                onClick={() => onOpenRenewalModal(inst)}
                                className="px-2.5 py-1 text-[11px] font-mono font-bold rounded-lg bg-gradient-to-r from-amber-500 to-orange-500 hover:from-amber-600 hover:to-orange-600 text-white transition-all cursor-pointer shadow-2xs active:scale-95"
                              >
                                Renew
                              </button>
                            )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        {/* 5. ACCESSIBLE PAGINATION */}
        {totalPages > 1 && (
          <div className="p-3 border-t border-slate-200 dark:border-slate-800 bg-[#F8FAFC] dark:bg-slate-900/90 flex items-center justify-between text-xs text-slate-500 dark:text-slate-400 font-mono">
            <span>
              Page {currentPage} of {totalPages} ({filteredInstruments.length} total)
            </span>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                disabled={currentPage === 1}
                onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                className="px-2.5 py-1 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 disabled:opacity-40 hover:bg-slate-50 dark:hover:bg-slate-700 cursor-pointer disabled:cursor-not-allowed shadow-xs"
              >
                Previous
              </button>
              <button
                type="button"
                disabled={currentPage === totalPages}
                onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                className="px-2.5 py-1 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 disabled:opacity-40 hover:bg-slate-50 dark:hover:bg-slate-700 cursor-pointer disabled:cursor-not-allowed shadow-xs"
              >
                Next
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
