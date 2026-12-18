"use client";

import React, { useState, useEffect, useCallback } from "react";
import type {
  FdrInstrumentDto,
  InstrumentLifecycleDetailDto,
} from "@/lib/fdr/types";

interface InstrumentLifecycleExplorerProps {
  instruments: FdrInstrumentDto[];
  initialFdrId?: string;
  onOpenWorkbench: (fdrId: string) => void;
  onOpenUploadModal: (fdrId: string) => void;
  showToast: (toast: {
    title: string;
    message: string;
    type: "success" | "info" | "warning" | "error";
  }) => void;
}

export function InstrumentLifecycleExplorer({
  instruments,
  initialFdrId,
  onOpenWorkbench,
  onOpenUploadModal,
  showToast,
}: InstrumentLifecycleExplorerProps) {
  const [selectedFdrId, setSelectedFdrId] = useState<string>(
    initialFdrId || instruments[0]?.id || ""
  );
  const [detail, setDetail] = useState<InstrumentLifecycleDetailDto | null>(null);
  const [isLoading, setIsLoading] = useState<boolean>(Boolean(initialFdrId || instruments[0]?.id));
  const [loadError, setLoadError] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<"timeline" | "lineage" | "documents" | "obligations">("timeline");

  const loadLifecycle = useCallback(async (fdrId: string) => {
    if (!fdrId) {
      setIsLoading(false);
      setDetail(null);
      setLoadError(null);
      return;
    }
    setIsLoading(true);
    setLoadError(null);
    try {
      const res = await fetch(`/api/fdr/${fdrId}/lifecycle`);
      const json = await res.json().catch(() => ({}));
      if (res.ok && json.success && json.data) {
        setDetail(json.data);
      } else {
        setDetail(null);
        setLoadError(json.message || json.error || `Failed to load lifecycle (${res.status}).`);
      }
    } catch (err: unknown) {
      setDetail(null);
      setLoadError(err instanceof Error ? err.message : "Network error while retrieving lifecycle.");
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!selectedFdrId && instruments.length > 0) {
      setSelectedFdrId(instruments[0].id);
      return;
    }
    if (selectedFdrId) {
      loadLifecycle(selectedFdrId);
    } else {
      setIsLoading(false);
      setDetail(null);
    }
  }, [selectedFdrId, instruments, loadLifecycle]);

  const inst = detail?.instrument;

  const formatCurrency = (val: number) =>
    new Intl.NumberFormat("en-IN", {
      style: "currency",
      currency: "INR",
      maximumFractionDigits: 0,
    }).format(val);

  const formatDate = (val?: string | null) => {
    if (!val) return "N/A";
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

  return (
    <div className="space-y-6">
      {/* 1. INSTRUMENT SELECTOR BAR */}
      <div className="bg-white dark:bg-[#101A2B] border border-slate-200 dark:border-[#26364C] rounded-xl p-4 sm:p-5 shadow-xs transition-colors">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div>
            <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-[#91A4BE] block">
              Instrument Lifecycle Dossier
            </span>
            <div className="flex items-center gap-3 mt-1.5 flex-wrap">
              <select
                aria-label="Select FDR Instrument for Lifecycle Dossier"
                value={selectedFdrId}
                disabled={instruments.length === 0}
                onChange={(e) => setSelectedFdrId(e.target.value)}
                className="min-w-[280px] max-w-full px-3.5 py-2 text-xs font-medium rounded-xl border border-slate-200 dark:border-[#26364C] bg-white dark:bg-[#0B1423] text-slate-900 dark:text-[#F0F5FF] focus:outline-none focus:border-[#3758F9] dark:focus:border-[#538BFF] focus:ring-2 focus:ring-blue-500/15 cursor-pointer shadow-2xs hover:border-slate-300 dark:hover:border-[#324763] transition-colors disabled:opacity-60 disabled:cursor-not-allowed"
              >
                {instruments.length === 0 ? (
                  <option value="" disabled className="dark:bg-[#0B1423] dark:text-[#91A4BE]">
                    No registered FDR instruments available for lifecycle inspection.
                  </option>
                ) : (
                  instruments.map((i) => (
                    <option key={i.id} value={i.id} className="dark:bg-[#0B1423] dark:text-[#F0F5FF]">
                      {i.fdrNumber} — {i.institutionName}
                    </option>
                  ))
                )}
              </select>

              {inst && (
                <span
                  className={`text-[11px] font-semibold px-2.5 py-1 rounded-lg flex items-center gap-1.5 ${
                    inst.administrativeState === "PLEDGED_ACTIVE"
                      ? "bg-emerald-50 dark:bg-[#0F2421] text-emerald-800 dark:text-[#36C995] border border-emerald-200 dark:border-[#36C995]/30"
                      : inst.administrativeState === "MATURED_PENDING_ACTION"
                      ? "bg-rose-50 dark:bg-[#1E1418] text-rose-800 dark:text-[#E87982] border border-rose-200 dark:border-[#E87982]/30"
                      : "bg-slate-100 dark:bg-[#142136] text-slate-700 dark:text-[#A5B5CA] border border-slate-200 dark:border-[#26364C]"
                  }`}
                >
                  <span className={`w-1.5 h-1.5 rounded-full ${inst.administrativeState === "PLEDGED_ACTIVE" ? "bg-emerald-600 dark:bg-[#36C995]" : "bg-rose-600 dark:bg-[#E87982]"}`} />
                  {inst.administrativeState.replace(/_/g, " ")}
                </span>
              )}
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={!selectedFdrId || instruments.length === 0}
              title={
                !selectedFdrId || instruments.length === 0
                  ? "Register an FDR instrument before opening the Forensic Workbench"
                  : "Open selected FDR in Forensic Workbench"
              }
              onClick={() => selectedFdrId && onOpenWorkbench(selectedFdrId)}
              className="px-4 py-2 text-xs font-semibold rounded-lg bg-[#2F68E8] hover:bg-[#4178F6] text-white transition-colors cursor-pointer shadow-xs active:scale-[0.99] disabled:opacity-50 disabled:cursor-not-allowed"
            >
              Forensic Workbench
            </button>
            <button
              type="button"
              disabled={!selectedFdrId || instruments.length === 0}
              title={
                !selectedFdrId || instruments.length === 0
                  ? "Register an FDR instrument before uploading supporting documents"
                  : "Upload document to selected FDR instrument"
              }
              onClick={() => selectedFdrId && onOpenUploadModal(selectedFdrId)}
              className="px-4 py-2 text-xs font-semibold rounded-lg border border-slate-200 dark:border-[#26364C] bg-white dark:bg-[#142136] hover:bg-slate-50 dark:hover:bg-[#192842] text-slate-800 dark:text-[#F0F5FF] transition-colors cursor-pointer active:scale-[0.99] disabled:opacity-50 disabled:cursor-not-allowed"
            >
              + Upload Document
            </button>
          </div>
        </div>
      </div>

      {instruments.length === 0 ? (
        <div className="p-12 text-center text-slate-600 dark:text-[#A5B5CA] text-xs bg-white dark:bg-[#101A2B] rounded-xl border border-dashed border-slate-300 dark:border-[#26364C] space-y-2">
          <p className="font-semibold text-sm text-slate-900 dark:text-[#F0F5FF]">No Registered FDR Instruments</p>
          <p className="max-w-md mx-auto">Register an institutional Fixed Deposit certificate to trace renewal lineage and custody timelines.</p>
        </div>
      ) : isLoading ? (
        <div className="p-16 text-center text-slate-500 dark:text-[#A5B5CA] text-xs bg-white dark:bg-[#101A2B] rounded-xl border border-slate-200 dark:border-[#26364C]">
          <span className="animate-spin text-2xl block mb-2 text-[#3758F9] dark:text-[#538BFF]">↻</span>
          Retrieving complete instrument lifecycle and lineage relationships...
        </div>
      ) : loadError || !detail || !inst ? (
        <div className="p-8 text-center text-rose-800 dark:text-[#E87982] text-xs bg-rose-50/70 dark:bg-[#1E1418] rounded-xl border border-rose-200 dark:border-[#E87982]/30 space-y-3">
          <p className="font-semibold text-sm text-rose-950 dark:text-[#F0F5FF]">Lifecycle Telemetry Unavailable</p>
          <p>{loadError || "Unable to load lifecycle dossier for the selected instrument."}</p>
          {selectedFdrId && (
            <button
              type="button"
              onClick={() => loadLifecycle(selectedFdrId)}
              className="px-4 py-1.5 rounded-lg bg-rose-600 dark:bg-[#E87982] hover:bg-rose-700 dark:hover:bg-[#ef8d95] text-white dark:text-[#080E1B] font-semibold cursor-pointer"
            >
              Retry Load
            </button>
          )}
        </div>
      ) : (
        <>
          {/* 2. INSTRUMENT OVERVIEW CARD */}
          <div className="p-5 sm:p-6 rounded-xl border border-slate-200 dark:border-[#26364C] bg-white dark:bg-[#101A2B] shadow-xs space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-100 dark:border-[#26364C] pb-3.5">
              <div>
                <h3 className="text-base font-semibold text-[#111827] dark:text-[#F0F5FF] font-mono flex items-center gap-2">
                  <span className="w-2 h-2 rounded-full bg-[#3758F9] dark:bg-[#538BFF]" />
                  <span>{inst.fdrNumber}</span>
                </h3>
                <p className="text-xs text-slate-500 dark:text-[#A5B5CA] font-medium mt-0.5">
                  {inst.institutionName} • Pledged in favor of {inst.jointHolderName || "Member Secretary, AICTE"}
                </p>
              </div>

              <div className="text-right">
                <span className="text-2xl sm:text-3xl font-semibold tabular-nums text-slate-900 dark:text-[#F0F5FF] tracking-tight block">
                  {formatCurrency(inst.amount)}
                </span>
                <span className="text-[11px] text-slate-500 dark:text-[#A5B5CA] font-medium tabular-nums block mt-0.5">
                  {inst.tenureMonths} Months @ {inst.interestRate}% p.a.
                </span>
              </div>
            </div>

            <div className="grid grid-cols-2 md:grid-cols-4 gap-3.5 text-xs">
              <div className="p-3 rounded-xl bg-slate-50 dark:bg-[#0B1423] border border-slate-200/80 dark:border-[#26364C]">
                <span className="text-slate-500 dark:text-[#91A4BE] text-[10px] block uppercase tracking-wider font-semibold">Issuing Bank</span>
                <span className="font-semibold text-slate-900 dark:text-[#F0F5FF] mt-0.5 block">
                  {inst.bankName}
                </span>
                <span className="text-[11px] font-mono text-blue-600 dark:text-[#23B8C8] font-medium block mt-0.5">{inst.ifscCode}</span>
              </div>

              <div className="p-3 rounded-xl bg-slate-50 dark:bg-[#0B1423] border border-slate-200/80 dark:border-[#26364C]">
                <span className="text-slate-500 dark:text-[#91A4BE] text-[10px] block uppercase tracking-wider font-semibold">Branch Location</span>
                <span className="font-semibold text-slate-900 dark:text-[#F0F5FF] mt-0.5 block">
                  {inst.branchName}
                </span>
              </div>

              <div className="p-3 rounded-xl bg-slate-50 dark:bg-[#0B1423] border border-slate-200/80 dark:border-[#26364C]">
                <span className="text-slate-500 dark:text-[#91A4BE] text-[10px] block uppercase tracking-wider font-semibold">Issue &amp; Maturity</span>
                <span className="text-slate-600 dark:text-[#A5B5CA] block mt-0.5 font-medium tabular-nums">
                  Issued: {formatDate(inst.issueDate)}
                </span>
                <span className="font-semibold text-slate-900 dark:text-[#F0F5FF] block mt-0.5 tabular-nums">
                  Matures: {formatDate(inst.maturityDate)} ({inst.daysToMaturity}d left)
                </span>
              </div>

              <div className="p-3 rounded-xl bg-slate-50 dark:bg-[#0B1423] border border-slate-200/80 dark:border-[#26364C]">
                <span className="text-slate-500 dark:text-[#91A4BE] text-[10px] block uppercase tracking-wider font-semibold">Lien &amp; Renewal</span>
                <span
                  className={`font-semibold block mt-0.5 ${
                    inst.isLienMarked ? "text-emerald-700 dark:text-[#36C995]" : "text-rose-600 dark:text-[#E87982]"
                  }`}
                >
                  {inst.isLienMarked ? "✓ Bank Lien Active" : "⚠ Lien Missing"}
                </span>
                <span className="text-[11px] text-slate-500 dark:text-[#A5B5CA] font-medium block mt-0.5">
                  State: {inst.renewalState}
                </span>
              </div>
            </div>
          </div>

          {/* 3. WORKSPACE SUB-NAVIGATION TABS */}
          <div className="flex items-center gap-2 border-b border-slate-200 dark:border-[#26364C] pb-2.5 text-xs font-semibold overflow-x-auto">
            <button
              type="button"
              onClick={() => setActiveTab("timeline")}
              className={`px-3.5 py-2 rounded-lg transition-colors cursor-pointer shrink-0 font-semibold ${
                activeTab === "timeline"
                  ? "bg-[#2F68E8] text-white"
                  : "text-slate-600 dark:text-[#A5B5CA] hover:bg-slate-100 dark:hover:bg-[#142136] hover:text-slate-900 dark:hover:text-[#F0F5FF]"
              }`}
            >
              Unified Timeline ({detail.timeline.length})
            </button>

            <button
              type="button"
              onClick={() => setActiveTab("lineage")}
              className={`px-3.5 py-2 rounded-lg transition-colors cursor-pointer shrink-0 font-semibold ${
                activeTab === "lineage"
                  ? "bg-[#2F68E8] text-white"
                  : "text-slate-600 dark:text-[#A5B5CA] hover:bg-slate-100 dark:hover:bg-[#142136] hover:text-slate-900 dark:hover:text-[#F0F5FF]"
              }`}
            >
              Lineage &amp; Replacement Graph ({detail.lineageGraph.nodes.length} Nodes)
            </button>

            <button
              type="button"
              onClick={() => setActiveTab("documents")}
              className={`px-3.5 py-2 rounded-lg transition-colors cursor-pointer shrink-0 font-semibold ${
                activeTab === "documents"
                  ? "bg-[#2F68E8] text-white"
                  : "text-slate-600 dark:text-[#A5B5CA] hover:bg-slate-100 dark:hover:bg-[#142136] hover:text-slate-900 dark:hover:text-[#F0F5FF]"
              }`}
            >
              Linked Scans &amp; Vault ({detail.documents.length})
            </button>

            <button
              type="button"
              onClick={() => setActiveTab("obligations")}
              className={`px-3.5 py-2 rounded-lg transition-colors cursor-pointer shrink-0 font-semibold ${
                activeTab === "obligations"
                  ? "bg-[#2F68E8] text-white"
                  : "text-slate-600 dark:text-[#A5B5CA] hover:bg-slate-100 dark:hover:bg-[#142136] hover:text-slate-900 dark:hover:text-[#F0F5FF]"
              }`}
            >
              Outstanding Obligations ({detail.outstandingObligations.length})
            </button>
          </div>

          {/* 4. TAB CONTENT: UNIFIED CHRONOLOGICAL TIMELINE */}
          {activeTab === "timeline" && (
            <div className="bg-white dark:bg-[#101A2B] border border-[#E5E7EB] dark:border-[#26364C] rounded-xl p-5 shadow-xs space-y-4">
              <div className="flex items-center justify-between border-b border-[#E5E7EB] dark:border-[#26364C] pb-3">
                <h4 className="text-sm font-semibold text-[#111827] dark:text-[#F0F5FF]">
                  Chronological Lifecycle Ledger
                </h4>
                <span className="text-xs text-[#6B7280] dark:text-[#91A4BE]">
                  Synthesized from Vault, Bank Gateway &amp; Scrutiny Logs
                </span>
              </div>

              <div className="relative pl-6 border-l-2 border-blue-200 dark:border-[#26364C] space-y-6">
                {detail.timeline.map((event) => (
                  <div key={event.id} className="relative group">
                    {/* Timeline Node Dot */}
                    <div
                      className={`absolute -left-[31px] top-1.5 h-3.5 w-3.5 rounded-full border-2 border-white dark:border-[#101A2B] ${
                        event.severity === "CRITICAL"
                          ? "bg-rose-500 dark:bg-[#E87982] ring-4 ring-rose-100 dark:ring-[#E87982]/20"
                          : event.severity === "SUCCESS"
                          ? "bg-emerald-500 dark:bg-[#36C995] ring-4 ring-emerald-100 dark:ring-[#36C995]/20"
                          : event.severity === "WARNING"
                          ? "bg-amber-500 dark:bg-[#E8B45A] ring-4 ring-amber-100 dark:ring-[#E8B45A]/20"
                          : "bg-blue-500 dark:bg-[#538BFF] ring-4 ring-blue-100 dark:ring-[#538BFF]/20"
                      }`}
                    />

                    <div className="space-y-1">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-[10px] font-semibold px-2 py-0.5 rounded bg-[#F3F4F6] dark:bg-[#0B1423] text-[#374151] dark:text-[#A5B5CA] border border-[#E5E7EB] dark:border-[#26364C]">
                          {event.eventType.replace(/_/g, " ")}
                        </span>
                        <span className="text-xs tabular-nums text-[#6B7280] dark:text-[#91A4BE]">
                          {new Date(event.timestamp).toLocaleString("en-IN")}
                        </span>
                        {event.actorName && (
                          <span className="text-[11px] font-semibold text-[#3758F9] dark:text-[#538BFF]">
                            by {event.actorName} ({event.actorRole})
                          </span>
                        )}
                      </div>

                      <h5 className="font-semibold text-[#111827] dark:text-[#F0F5FF] text-xs">
                        {event.title}
                      </h5>

                      <p className="text-xs text-[#6B7280] dark:text-[#A5B5CA] leading-relaxed">
                        {event.description}
                      </p>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* 5. TAB CONTENT: LINEAGE & REPLACEMENT GRAPH */}
          {activeTab === "lineage" && (
            <div className="bg-white dark:bg-[#101A2B] border border-[#E5E7EB] dark:border-[#26364C] rounded-xl p-5 shadow-xs space-y-6">
              <div className="border-b border-[#E5E7EB] dark:border-[#26364C] pb-3">
                <h4 className="text-sm font-semibold text-[#111827] dark:text-[#F0F5FF]">
                  Predecessor &amp; Replacement Lineage Graph
                </h4>
                <p className="text-xs text-[#6B7280] dark:text-[#A5B5CA] mt-0.5">
                  Under statutory mandate, replaced instruments are never overwritten. Historical certificates are preserved immutably.
                </p>
              </div>

              {/* Informational banner about capital non-double-counting */}
              <div className="p-3.5 rounded-xl bg-blue-50/60 dark:bg-[#142136] border border-blue-200 dark:border-[#538BFF]/30 text-xs text-blue-900 dark:text-[#A5B5CA] flex items-start gap-2">
                <span className="text-sm text-blue-600 dark:text-[#538BFF]">ℹ</span>
                <div>
                  <strong className="dark:text-[#F0F5FF]">Statutory Lineage Rule:</strong> Superseded predecessor instruments represent retired capital lock-ins. Their principal amounts are archived in the historical ledger and are <em>not double-counted</em> in the active AICTE Security Deposit Fund.
                </div>
              </div>

              {/* Visual Interactive Node Tree */}
              <div className="flex flex-col lg:flex-row items-center justify-center gap-4 py-6">
                {detail.lineageGraph.nodes.map((node, index) => (
                  <React.Fragment key={node.id}>
                    {/* Node Card */}
                    <div
                      onClick={() => {
                        if (!node.isCurrent) {
                          setSelectedFdrId(node.id);
                        }
                      }}
                      className={`p-5 rounded-xl border transition-all cursor-pointer max-w-xs w-full shadow-xs ${
                        node.isCurrent
                          ? "border-[#3758F9] dark:border-[#538BFF] bg-blue-50/50 dark:bg-[#142136] ring-2 ring-blue-500/20 dark:ring-[#538BFF]/25"
                          : node.isPredecessor
                          ? "border-amber-300 dark:border-[#E8B45A]/40 bg-amber-50/40 dark:bg-[#0B1423] hover:border-amber-400 dark:hover:border-[#E8B45A]"
                          : "border-blue-200 dark:border-[#26364C] bg-white dark:bg-[#0B1423] hover:border-blue-400 dark:hover:border-[#538BFF]"
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span
                          className={`text-[10px] font-semibold px-2 py-0.5 rounded-md flex items-center gap-1.5 ${
                            node.isCurrent
                              ? "bg-[#2F68E8] text-white"
                              : node.isPredecessor
                              ? "bg-amber-100 dark:bg-[#151821] text-amber-900 dark:text-[#E8B45A] border border-amber-300 dark:border-[#E8B45A]/30"
                              : "bg-blue-100 dark:bg-[#142136] text-blue-900 dark:text-[#538BFF] border border-blue-300 dark:border-[#538BFF]/30"
                          }`}
                        >
                          <span className={`w-1.5 h-1.5 rounded-full ${node.isCurrent ? "bg-white" : node.isPredecessor ? "bg-amber-600 dark:bg-[#E8B45A]" : "bg-blue-600 dark:bg-[#538BFF]"}`} />
                          {node.isCurrent
                            ? "ACTIVE INSTRUMENT"
                            : node.isPredecessor
                            ? "PREDECESSOR (SUPERSEDED)"
                            : "REPLACEMENT SUCCESSOR"}
                        </span>
                        <span className="text-[10px] text-slate-500 dark:text-[#91A4BE] tabular-nums font-medium">
                          {node.tenureDates}
                        </span>
                      </div>

                      <h5 className="font-mono font-semibold text-base text-slate-900 dark:text-[#F0F5FF] mt-2.5">
                        {node.fdrNumber}
                      </h5>

                      <p className="text-xs text-slate-600 dark:text-[#A5B5CA] mt-1 font-medium">
                        {node.bankName}
                      </p>

                      <div className="flex items-center justify-between pt-2.5 mt-2.5 border-t border-slate-200 dark:border-[#26364C] text-xs">
                        <span className="font-semibold text-slate-900 dark:text-[#F0F5FF] tabular-nums">
                          {formatCurrency(node.amount)}
                        </span>
                        <span className="text-slate-500 dark:text-[#91A4BE] text-[10px] font-medium">
                          {node.administrativeState.replace(/_/g, " ")}
                        </span>
                      </div>

                      {!node.isCurrent && (
                        <span className="text-[11px] text-[#3758F9] dark:text-[#538BFF] font-semibold block text-center mt-2.5 hover:underline">
                          Inspect Node Dossier →
                        </span>
                      )}
                    </div>

                    {/* Connecting Directed Arrow */}
                    {index < detail.lineageGraph.nodes.length - 1 && (
                      <div className="flex flex-col items-center justify-center text-slate-400 dark:text-[#91A4BE] text-xs">
                        <span className="text-xl hidden lg:block text-[#3758F9] dark:text-[#538BFF] font-bold">➔</span>
                        <span className="text-xl block lg:hidden text-[#3758F9] dark:text-[#538BFF] font-bold">↓</span>
                        <span className="text-[9px] text-center font-semibold text-[#3758F9] dark:text-[#538BFF] uppercase tracking-wider bg-blue-50 dark:bg-[#142136] px-2 py-0.5 rounded-md border border-blue-200 dark:border-[#538BFF]/30 mt-1">
                          Superseded By
                        </span>
                      </div>
                    )}
                  </React.Fragment>
                ))}
              </div>

              {detail.lineageGraph.nodes.length === 1 && (
                <div className="p-4 rounded-xl bg-[#F8FAFC] dark:bg-[#0B1423] border border-[#E5E7EB] dark:border-[#26364C] text-xs text-[#6B7280] dark:text-[#A5B5CA] text-center">
                  This instrument represents an original statutory pledge without prior historical predecessor replacements.
                </div>
              )}
            </div>
          )}

          {/* 6. TAB CONTENT: LINKED DOCUMENTS */}
          {activeTab === "documents" && (
            <div className="bg-white dark:bg-[#101A2B] border border-[#E5E7EB] dark:border-[#26364C] rounded-xl p-5 shadow-xs space-y-4">
              <div className="flex items-center justify-between border-b border-[#E5E7EB] dark:border-[#26364C] pb-3">
                <h4 className="text-sm font-semibold text-[#111827] dark:text-[#F0F5FF]">
                  Secure Vault Documents ({detail.documents.length})
                </h4>
                <button
                  type="button"
                  onClick={() => onOpenUploadModal(selectedFdrId)}
                  className="px-3 py-1.5 text-xs font-semibold rounded-lg bg-blue-50 dark:bg-[#142136] hover:bg-blue-100 dark:hover:bg-[#192842] text-[#3758F9] dark:text-[#538BFF] border border-blue-200 dark:border-[#538BFF]/30 cursor-pointer"
                >
                  + Add Document
                </button>
              </div>

              <div className="divide-y divide-[#F3F4F6] dark:divide-[#26364C]">
                {detail.documents.map((doc) => (
                  <div key={doc.id} className="py-3 flex items-center justify-between gap-4 text-xs">
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="font-semibold text-[#111827] dark:text-[#F0F5FF]">
                          {doc.fileName}
                        </span>
                        <span className="text-[10px] font-medium px-2 py-0.5 rounded bg-[#F3F4F6] dark:bg-[#0B1423] text-[#4B5563] dark:text-[#A5B5CA] border border-[#E5E7EB] dark:border-[#26364C]">
                          {doc.documentType.replace(/_/g, " ")}
                        </span>
                      </div>
                      <p className="text-[11px] text-[#6B7280] dark:text-[#91A4BE] font-mono mt-0.5">
                        SHA-256: {doc.sha256Checksum || "N/A"} • Size: {(doc.fileSizeBytes / 1024).toFixed(1)} KB
                      </p>
                    </div>

                    <div className="flex items-center gap-2">
                      <span className={`text-[11px] font-semibold ${
                        doc.isVerified ? "text-emerald-700 dark:text-[#36C995]" : "text-amber-700 dark:text-[#E8B45A]"
                      }`}>
                        {doc.isVerified ? "✓ Verified" : "Pending Review"}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* 7. TAB CONTENT: OUTSTANDING OBLIGATIONS */}
          {activeTab === "obligations" && (
            <div className="bg-white dark:bg-[#101A2B] border border-[#E5E7EB] dark:border-[#26364C] rounded-xl p-5 shadow-xs space-y-4">
              <div className="border-b border-[#E5E7EB] dark:border-[#26364C] pb-3">
                <h4 className="text-sm font-semibold text-[#111827] dark:text-[#F0F5FF]">
                  Regulatory Compliance Checklist &amp; Outstanding Obligations
                </h4>
                <p className="text-xs text-[#6B7280] dark:text-[#A5B5CA] mt-0.5">
                  Deficiencies that block release petitions or encashment clearances
                </p>
              </div>

              {detail.outstandingObligations.length === 0 ? (
                <div className="p-8 text-center text-emerald-700 dark:text-[#36C995] text-xs bg-emerald-50 dark:bg-[#0F2421] rounded-xl border border-emerald-200 dark:border-[#36C995]/30">
                  <span className="text-2xl block mb-1.5">✓</span>
                  All statutory obligations, bank liens, and forensic checks are fully satisfied.
                </div>
              ) : (
                <div className="space-y-3">
                  {detail.outstandingObligations.map((obl) => (
                    <div
                      key={obl.id}
                      className={`p-3.5 rounded-xl border flex items-start justify-between gap-3 text-xs ${
                        obl.severity === "CRITICAL"
                          ? "border-rose-200 dark:border-[#E87982]/30 bg-rose-50/70 dark:bg-[#1E1418]"
                          : "border-amber-200 dark:border-[#E8B45A]/30 bg-amber-50/70 dark:bg-[#151821]"
                      }`}
                    >
                      <div className="space-y-1">
                        <div className="flex items-center gap-2">
                          <span
                            className={`text-[9px] font-semibold px-2 py-0.5 rounded-md ${
                              obl.severity === "CRITICAL"
                                ? "bg-rose-600 dark:bg-[#E87982] text-white dark:text-[#080E1B]"
                                : "bg-amber-600 dark:bg-[#E8B45A] text-white dark:text-[#080E1B]"
                            }`}
                          >
                            {obl.severity}
                          </span>
                          <span className="font-semibold text-[#111827] dark:text-[#F0F5FF]">
                            {obl.title}
                          </span>
                        </div>
                        <p className="text-[#374151] dark:text-[#A5B5CA]">{obl.description}</p>
                        <p className="text-[#3758F9] dark:text-[#538BFF] text-[11px] font-semibold">
                          Required Action: {obl.actionRequired}
                        </p>
                      </div>

                      <button
                        type="button"
                        onClick={() => onOpenWorkbench(selectedFdrId)}
                        className="px-2.5 py-1.5 text-[11px] font-semibold rounded-lg bg-white dark:bg-[#142136] border border-[#E5E7EB] dark:border-[#26364C] hover:bg-[#F3F4F6] dark:hover:bg-[#192842] text-[#111827] dark:text-[#F0F5FF] cursor-pointer shrink-0"
                      >
                        Workbench →
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </>
      )}
    </div>
  );
}
