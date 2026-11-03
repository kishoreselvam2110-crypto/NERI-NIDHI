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
      <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-3">
        {/* Horizon 1: Expired */}
        <button
          type="button"
          onClick={() => {
            setHorizonFilter(horizonFilter === "EXPIRED" ? "ALL" : "EXPIRED");
            setCurrentPage(1);
            scrollToTable();
          }}
          className={`p-3.5 rounded-xl border text-left transition-all motion-reduce:transition-none cursor-pointer shadow-xs ${
            horizonFilter === "EXPIRED"
              ? "border-rose-400 ring-2 ring-rose-500 bg-rose-100/70 shadow-sm"
              : "border-rose-200 bg-rose-50/70 hover:border-rose-300 hover:bg-rose-50"
          }`}
        >
          <div className="flex items-center justify-between">
            <span className="text-[10px] font-mono font-bold text-rose-700 block uppercase tracking-wider">
              Expired (≤ 0d)
            </span>
            <span className="h-1.5 w-1.5 rounded-full bg-rose-500 animate-pulse" />
          </div>
          <span className="text-2xl font-black text-rose-900 font-mono tabular-nums mt-1 block">
            {horizonStats.expired.count}
          </span>
          <span className="text-[11px] font-mono font-semibold text-rose-700 block mt-0.5">
            {formatShortCurrency(horizonStats.expired.amount)}
          </span>
          <span className="text-[10px] text-rose-600 block mt-0.5">Lock-in broken</span>
        </button>

        {/* Horizon 2: 30-Day Critical */}
        <button
          type="button"
          onClick={() => {
            setHorizonFilter(horizonFilter === "CRITICAL_30D" ? "ALL" : "CRITICAL_30D");
            setCurrentPage(1);
            scrollToTable();
          }}
          className={`p-3.5 rounded-xl border text-left transition-all motion-reduce:transition-none cursor-pointer shadow-xs ${
            horizonFilter === "CRITICAL_30D"
              ? "border-amber-400 ring-2 ring-amber-500 bg-amber-100/70 shadow-sm"
              : "border-amber-200 bg-amber-50/70 hover:border-amber-300 hover:bg-amber-50"
          }`}
        >
          <div className="flex items-center justify-between">
            <span className="text-[10px] font-mono font-bold text-amber-800 block uppercase tracking-wider">
              Critical (1–30d)
            </span>
            <span className="h-1.5 w-1.5 rounded-full bg-amber-500" />
          </div>
          <span className="text-2xl font-black text-amber-950 font-mono tabular-nums mt-1 block">
            {horizonStats.critical30.count}
          </span>
          <span className="text-[11px] font-mono font-semibold text-amber-800 block mt-0.5">
            {formatShortCurrency(horizonStats.critical30.amount)}
          </span>
          <span className="text-[10px] text-amber-700 block mt-0.5">Urgent notice</span>
        </button>

        {/* Horizon 3: 60-Day Warning */}
        <button
          type="button"
          onClick={() => {
            setHorizonFilter(horizonFilter === "WARNING_60D" ? "ALL" : "WARNING_60D");
            setCurrentPage(1);
            scrollToTable();
          }}
          className={`p-3.5 rounded-xl border text-left transition-all motion-reduce:transition-none cursor-pointer shadow-xs ${
            horizonFilter === "WARNING_60D"
              ? "border-yellow-400 ring-2 ring-yellow-500 bg-yellow-100/70 shadow-sm"
              : "border-yellow-200 bg-yellow-50/70 hover:border-yellow-300 hover:bg-yellow-50"
          }`}
        >
          <div className="flex items-center justify-between">
            <span className="text-[10px] font-mono font-bold text-yellow-800 block uppercase tracking-wider">
              Warning (31–60d)
            </span>
            <span className="h-1.5 w-1.5 rounded-full bg-yellow-500" />
          </div>
          <span className="text-2xl font-black text-yellow-950 font-mono tabular-nums mt-1 block">
            {horizonStats.warning60.count}
          </span>
          <span className="text-[11px] font-mono font-semibold text-yellow-800 block mt-0.5">
            {formatShortCurrency(horizonStats.warning60.amount)}
          </span>
          <span className="text-[10px] text-yellow-700 block mt-0.5">Early monitor</span>
        </button>

        {/* Horizon 4: 90-Day Planning */}
        <button
          type="button"
          onClick={() => {
            setHorizonFilter(horizonFilter === "HORIZON_90D" ? "ALL" : "HORIZON_90D");
            setCurrentPage(1);
            scrollToTable();
          }}
          className={`p-3.5 rounded-xl border text-left transition-all motion-reduce:transition-none cursor-pointer shadow-xs ${
            horizonFilter === "HORIZON_90D"
              ? "border-[#3758F9] ring-2 ring-[#3758F9] bg-blue-100/70 shadow-sm"
              : "border-blue-200 bg-blue-50/70 hover:border-blue-300 hover:bg-blue-50"
          }`}
        >
          <div className="flex items-center justify-between">
            <span className="text-[10px] font-mono font-bold text-blue-800 block uppercase tracking-wider">
              Horizon (61–90d)
            </span>
            <span className="h-1.5 w-1.5 rounded-full bg-blue-500" />
          </div>
          <span className="text-2xl font-black text-[#111827] font-mono tabular-nums mt-1 block">
            {horizonStats.horizon90.count}
          </span>
          <span className="text-[11px] font-mono font-semibold text-blue-700 block mt-0.5">
            {formatShortCurrency(horizonStats.horizon90.amount)}
          </span>
          <span className="text-[10px] text-blue-600 block mt-0.5">Planning stage</span>
        </button>

        {/* Horizon 5: 180-Day Horizon */}
        <button
          type="button"
          onClick={() => {
            setHorizonFilter(horizonFilter === "HORIZON_180D" ? "ALL" : "HORIZON_180D");
            setCurrentPage(1);
            scrollToTable();
          }}
          className={`p-3.5 rounded-xl border text-left transition-all motion-reduce:transition-none cursor-pointer shadow-xs ${
            horizonFilter === "HORIZON_180D"
              ? "border-indigo-400 ring-2 ring-indigo-500 bg-indigo-100/70 shadow-sm"
              : "border-indigo-200 bg-indigo-50/70 hover:border-indigo-300 hover:bg-indigo-50"
          }`}
        >
          <div className="flex items-center justify-between">
            <span className="text-[10px] font-mono font-bold text-indigo-800 block uppercase tracking-wider">
              Horizon (91–180d)
            </span>
            <span className="h-1.5 w-1.5 rounded-full bg-indigo-500" />
          </div>
          <span className="text-2xl font-black text-indigo-950 font-mono tabular-nums mt-1 block">
            {horizonStats.horizon180.count}
          </span>
          <span className="text-[11px] font-mono font-semibold text-indigo-800 block mt-0.5">
            {formatShortCurrency(horizonStats.horizon180.amount)}
          </span>
          <span className="text-[10px] text-indigo-600 block mt-0.5">Scheduled audit</span>
        </button>

        {/* Horizon 6: Beyond 180 Days */}
        <button
          type="button"
          onClick={() => {
            setHorizonFilter(horizonFilter === "BEYOND_180D" ? "ALL" : "BEYOND_180D");
            setCurrentPage(1);
            scrollToTable();
          }}
          className={`p-3.5 rounded-xl border text-left transition-all motion-reduce:transition-none cursor-pointer shadow-xs ${
            horizonFilter === "BEYOND_180D"
              ? "border-emerald-400 ring-2 ring-emerald-500 bg-emerald-100/70 shadow-sm"
              : "border-emerald-200 bg-emerald-50/70 hover:border-emerald-300 hover:bg-emerald-50"
          }`}
        >
          <div className="flex items-center justify-between">
            <span className="text-[10px] font-mono font-bold text-emerald-800 block uppercase tracking-wider">
              Healthy (&gt; 180d)
            </span>
            <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
          </div>
          <span className="text-2xl font-black text-emerald-950 font-mono tabular-nums mt-1 block">
            {horizonStats.beyond180.count}
          </span>
          <span className="text-[11px] font-mono font-semibold text-emerald-800 block mt-0.5">
            {formatShortCurrency(horizonStats.beyond180.amount)}
          </span>
          <span className="text-[10px] text-emerald-600 block mt-0.5">Statutory compliant</span>
        </button>
      </div>

      {/* 2. STATUTORY MATURITY FOLLOW-UP QUEUE DESK */}
      {followUpTasks.length > 0 && (
        <div className="p-4 rounded-xl border border-amber-200 bg-amber-50/60 shadow-xs space-y-3">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-amber-200/60 pb-2.5">
            <div className="flex items-center gap-2">
              <span className="h-2 w-2 rounded-full bg-amber-500 animate-pulse" />
              <h3 className="text-xs font-bold font-mono uppercase tracking-wider text-amber-900">
                Statutory Maturity Follow-Up Queue ({followUpTasks.length} Active Tasks)
              </h3>
            </div>
            <span className="text-[11px] text-amber-800 font-mono">
              Prioritized by urgency &amp; remaining lock-in tenure
            </span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
            {followUpTasks.slice(0, 3).map((task) => (
              <div
                key={task.id}
                className="p-3.5 rounded-xl bg-white border border-[#E5E7EB] space-y-2.5 shadow-xs"
              >
                <div className="flex items-center justify-between">
                  <span className="font-mono font-bold text-xs text-[#111827]">
                    {task.fdrNumber}
                  </span>
                  <span
                    className={`text-[9px] font-mono font-bold px-2 py-0.5 rounded-full ${
                      task.priority === "HIGH"
                        ? "bg-rose-50 text-rose-700 border border-rose-200"
                        : "bg-amber-50 text-amber-700 border border-amber-200"
                    }`}
                  >
                    {task.daysToMaturity <= 0 ? "MATURED" : `${task.daysToMaturity}d left`}
                  </span>
                </div>

                <div>
                  <p className="text-xs text-[#111827] font-semibold truncate">
                    {task.institutionName}
                  </p>
                  <p className="text-[11px] text-amber-800 mt-1 font-mono leading-relaxed">
                    {task.recommendedAction}
                  </p>
                </div>

                <div className="flex items-center justify-between pt-2 border-t border-[#F3F4F6] text-[10px]">
                  <span className="text-[#6B7280] font-mono">
                    {task.assignedOfficer ? `👤 ${task.assignedOfficer.split(" ")[0]}` : "Unassigned"}
                  </span>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => onSelectInstrument(task.fdrId)}
                      className="px-2.5 py-1 font-mono font-bold rounded-md bg-[#F3F4F6] hover:bg-[#E5E7EB] text-[#374151] border border-[#E5E7EB] transition-colors cursor-pointer"
                    >
                      Detail
                    </button>
                    <button
                      type="button"
                      onClick={() => onAssignReviewer(task.fdrId)}
                      className="px-2.5 py-1 font-mono font-bold rounded-md bg-blue-50 hover:bg-blue-100 text-[#3758F9] border border-blue-200 transition-colors cursor-pointer"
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
      <div className="bg-white border border-[#E5E7EB] rounded-2xl p-4 space-y-3 shadow-xs">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div className="flex-1">
            <input
              type="text"
              placeholder="Search reference, institution, bank, or IFSC..."
              value={searchQuery}
              onChange={(e) => {
                setSearchQuery(e.target.value);
                setCurrentPage(1);
              }}
              className="w-full px-3.5 py-2 text-xs font-mono rounded-lg border border-[#E5E7EB] bg-[#F8FAFC] text-[#111827] placeholder-[#9CA3AF] focus:outline-none focus:border-[#3758F9] focus:bg-white"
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
              className="px-2.5 py-1.5 text-xs font-mono rounded-lg border border-[#E5E7EB] bg-[#F8FAFC] text-[#374151] focus:outline-none focus:border-[#3758F9] cursor-pointer"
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
              className="px-2.5 py-1.5 text-xs font-mono rounded-lg border border-[#E5E7EB] bg-[#F8FAFC] text-[#374151] focus:outline-none focus:border-[#3758F9] cursor-pointer"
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
              className="px-2.5 py-1.5 text-xs font-mono rounded-lg border border-[#E5E7EB] bg-[#F8FAFC] text-[#374151] focus:outline-none focus:border-[#3758F9] cursor-pointer"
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
              className="px-2.5 py-1.5 text-xs font-mono rounded-lg border border-[#E5E7EB] bg-[#F8FAFC] text-[#374151] focus:outline-none focus:border-[#3758F9] cursor-pointer"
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
              className="px-2.5 py-1.5 text-xs font-mono rounded-lg border border-[#E5E7EB] bg-[#F8FAFC] text-[#374151] focus:outline-none focus:border-[#3758F9] cursor-pointer"
            >
              <option value="ALL">All Assignments</option>
              <option value="ASSIGNED">Assigned Reviewer</option>
              <option value="UNASSIGNED">Unassigned</option>
            </select>
          </div>
        </div>
      </div>

      {/* 4. MASTER RADAR TABLE WITH ACCESSIBLE PAGINATION */}
      <div id="maturity-table-anchor" className="bg-white border border-[#E5E7EB] rounded-2xl overflow-hidden shadow-xs scroll-mt-6">
        <div className="p-4 border-b border-[#E5E7EB] flex items-center justify-between bg-[#F8FAFC]">
          <div>
            <h2 className="text-sm font-bold text-[#111827] font-mono uppercase tracking-wider">
              Maturity Radar &amp; Early-Warning Register
            </h2>
            <p className="text-xs text-[#6B7280] mt-0.5">
              Showing {filteredInstruments.length} matched security deposit instrument{filteredInstruments.length === 1 ? "" : "s"}
            </p>
          </div>
          <span className="text-xs font-mono font-bold text-[#3758F9] flex items-center gap-1.5 bg-blue-50 px-2.5 py-1 rounded-full border border-blue-200">
            <span className="h-2 w-2 rounded-full bg-[#3758F9] animate-pulse" />
            Radar Telemetry Active
          </span>
        </div>

        {filteredInstruments.length === 0 ? (
          <div className="p-12 text-center text-[#6B7280] font-mono text-xs">
            <span className="text-3xl block mb-2 opacity-50">🔍</span>
            No security deposit instruments match the selected radar filter criteria.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-[#E5E7EB] bg-[#F8FAFC] text-[11px] font-mono font-semibold text-[#6B7280] uppercase tracking-wider">
                  <th className="p-3 pl-4">Instrument Reference</th>
                  <th className="p-3">Institution &amp; Bank</th>
                  <th className="p-3">Deposit Amount</th>
                  <th className="p-3">Maturity Date</th>
                  <th className="p-3">Remaining Horizon</th>
                  <th className="p-3">Lien &amp; Renewal</th>
                  <th className="p-3">Reviewer</th>
                  <th className="p-3 pr-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#F3F4F6]">
                {paginatedInstruments.map((inst) => {
                  const task = followUpTasks.find((t) => t.fdrId === inst.id);
                  const isExpired = inst.daysToMaturity <= 0;
                  const isCritical = inst.daysToMaturity > 0 && inst.daysToMaturity <= 30;
                  const isWarning = inst.daysToMaturity > 30 && inst.daysToMaturity <= 60;

                  return (
                    <tr
                      key={inst.id}
                      onClick={() => onSelectInstrument(inst.id)}
                      className="hover:bg-blue-50/40 cursor-pointer transition-colors"
                    >
                      <td className="p-3 pl-4 font-mono font-bold text-[#111827]">
                        {inst.fdrNumber}
                        {inst.predecessorId && (
                          <span className="block text-[9px] text-amber-700 font-mono mt-0.5">
                            ↳ Replaced Predecessor
                          </span>
                        )}
                      </td>
                      <td className="p-3">
                        <div className="font-semibold text-[#111827] max-w-xs truncate">
                          {inst.institutionName}
                        </div>
                        <div className="text-[11px] text-[#6B7280] font-mono">
                          {inst.bankName} • {inst.ifscCode}
                        </div>
                      </td>
                      <td className="p-3 font-mono font-bold text-[#3758F9] tabular-nums">
                        {formatCurrency(inst.amount)}
                      </td>
                      <td className="p-3 font-mono text-[#374151]">
                        {formatDate(inst.maturityDate)}
                      </td>
                      <td className="p-3">
                        <span
                          className={`inline-flex items-center gap-1 font-mono text-[10px] font-bold px-2 py-0.5 rounded-full ${
                            isExpired
                              ? "bg-rose-50 text-rose-700 border border-rose-200"
                              : isCritical
                              ? "bg-amber-50 text-amber-700 border border-amber-200"
                              : isWarning
                              ? "bg-yellow-50 text-yellow-800 border border-yellow-200"
                              : "bg-[#F3F4F6] text-[#4B5563] border border-[#E5E7EB]"
                          }`}
                        >
                          {isExpired
                            ? `Overdue (${Math.abs(inst.daysToMaturity)}d)`
                            : `${inst.daysToMaturity} Days`}
                        </span>
                      </td>
                      <td className="p-3 text-[11px]">
                        <span
                          className={`font-mono font-semibold block ${
                            inst.isLienMarked ? "text-emerald-700" : "text-rose-600"
                          }`}
                        >
                          {inst.isLienMarked ? "✓ Lien Marked" : "⚠ Lien Missing"}
                        </span>
                        <span className="text-[10px] text-[#6B7280] font-mono">
                          {inst.renewalState === "RENEWAL_REQUESTED"
                            ? "Renewal Petition In Review"
                            : inst.renewalState}
                        </span>
                      </td>
                      <td className="p-3 text-[11px] text-[#4B5563]">
                        {task?.assignedOfficer ? (
                          <span className="font-mono text-[#111827] font-medium">
                            {task.assignedOfficer}
                          </span>
                        ) : (
                          <span className="text-[#9CA3AF] italic">Unassigned</span>
                        )}
                      </td>
                      <td
                        className="p-3 pr-4 text-right"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <div className="flex items-center justify-end gap-1.5">
                          <button
                            type="button"
                            onClick={() => onSelectInstrument(inst.id)}
                            className="px-2.5 py-1 text-[11px] font-mono font-bold rounded-md bg-[#F3F4F6] hover:bg-[#E5E7EB] text-[#3758F9] border border-[#E5E7EB] transition-colors cursor-pointer"
                            title="Open in Instrument Lifecycle Explorer"
                          >
                            Lifecycle
                          </button>

                          <button
                            type="button"
                            onClick={() => onOpenWorkbench(inst.id)}
                            className="px-2.5 py-1 text-[11px] font-mono font-bold rounded-md bg-[#F3F4F6] hover:bg-[#E5E7EB] text-[#374151] border border-[#E5E7EB] transition-colors cursor-pointer"
                            title="Open Evidence Discrepancy Workbench"
                          >
                            Workbench
                          </button>

                          {(isExpired || isCritical) &&
                            inst.renewalState !== "RENEWAL_REQUESTED" && (
                              <button
                                type="button"
                                onClick={() => onOpenRenewalModal(inst)}
                                className="px-2 py-1 text-[11px] font-mono font-bold rounded-md bg-amber-500 hover:bg-amber-600 text-white transition-colors cursor-pointer shadow-xs"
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
          <div className="p-3 border-t border-[#E5E7EB] bg-[#F8FAFC] flex items-center justify-between text-xs text-[#6B7280] font-mono">
            <span>
              Page {currentPage} of {totalPages} ({filteredInstruments.length} total)
            </span>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                disabled={currentPage === 1}
                onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                className="px-2.5 py-1 rounded-md border border-[#E5E7EB] bg-white text-[#374151] disabled:opacity-40 hover:bg-[#F3F4F6] cursor-pointer disabled:cursor-not-allowed shadow-xs"
              >
                Previous
              </button>
              <button
                type="button"
                disabled={currentPage === totalPages}
                onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                className="px-2.5 py-1 rounded-md border border-[#E5E7EB] bg-white text-[#374151] disabled:opacity-40 hover:bg-[#F3F4F6] cursor-pointer disabled:cursor-not-allowed shadow-xs"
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
