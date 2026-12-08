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
      <div className="bg-white dark:bg-[#0B0F19] border-2 border-slate-200/80 dark:border-slate-800 rounded-2xl p-4 sm:p-5 shadow-sm transition-colors">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div>
            <span className="text-[10px] font-mono font-extrabold uppercase tracking-wider text-slate-500 dark:text-slate-400 block">
              Instrument Lifecycle Dossier
            </span>
            <div className="flex items-center gap-3 mt-1.5 flex-wrap">
              <select
                value={selectedFdrId}
                onChange={(e) => setSelectedFdrId(e.target.value)}
                className="px-3.5 py-2 text-xs font-mono font-bold rounded-xl border-2 border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 focus:outline-none focus:border-[#3758F9] focus:ring-3 focus:ring-blue-500/10 cursor-pointer shadow-2xs hover:border-slate-300 dark:hover:border-slate-600 transition-colors"
              >
                {instruments.map((i) => (
                  <option key={i.id} value={i.id} className="dark:bg-slate-900 dark:text-slate-100">
                    {i.fdrNumber} — {i.institutionName}
                  </option>
                ))}
              </select>

              {inst && (
                <span
                  className={`text-[10px] font-mono font-extrabold px-3 py-1 rounded-full shadow-2xs flex items-center gap-1.5 ${
                    inst.administrativeState === "PLEDGED_ACTIVE"
                      ? "bg-emerald-100 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300 border border-emerald-300 dark:border-emerald-700/60"
                      : inst.administrativeState === "MATURED_PENDING_ACTION"
                      ? "bg-rose-100 dark:bg-rose-950/60 text-rose-800 dark:text-rose-300 border border-rose-300 dark:border-rose-700/60"
                      : "bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border border-slate-300 dark:border-slate-700"
                  }`}
                >
                  <span className={`w-1.5 h-1.5 rounded-full ${inst.administrativeState === "PLEDGED_ACTIVE" ? "bg-emerald-600 dark:bg-emerald-400" : "bg-rose-600 dark:bg-rose-400"}`} />
                  {inst.administrativeState.replace(/_/g, " ")}
                </span>
              )}
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => onOpenWorkbench(selectedFdrId)}
              className="px-4 py-2 text-xs font-bold rounded-xl bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-700 hover:to-indigo-700 text-white transition-all cursor-pointer shadow-xs hover:shadow-md hover:-translate-y-0.5 active:scale-95"
            >
              Forensic Workbench 🔬
            </button>
            <button
              type="button"
              onClick={() => onOpenUploadModal(selectedFdrId)}
              className="px-4 py-2 text-xs font-bold rounded-xl border-2 border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-200 transition-all cursor-pointer shadow-2xs active:scale-95"
            >
              + Upload Document
            </button>
          </div>
        </div>
      </div>

      {instruments.length === 0 ? (
        <div className="p-12 text-center text-slate-600 dark:text-slate-300 font-mono text-xs bg-white dark:bg-[#0B0F19] rounded-2xl border-2 border-dashed border-slate-200 dark:border-slate-800 shadow-sm space-y-2">
          <p className="font-bold text-sm text-slate-900 dark:text-white">No Registered FDR Instruments</p>
          <p>Register an institutional Fixed Deposit certificate to trace renewal lineage and custody timelines.</p>
        </div>
      ) : isLoading ? (
        <div className="p-16 text-center text-slate-500 dark:text-slate-400 font-mono text-xs bg-white dark:bg-[#0B0F19] rounded-2xl border-2 border-slate-200/80 dark:border-slate-800 shadow-sm">
          <span className="animate-spin text-2xl block mb-2 text-[#3758F9]">↻</span>
          Retrieving complete instrument lifecycle and lineage relationships...
        </div>
      ) : loadError || !detail || !inst ? (
        <div className="p-8 text-center text-rose-800 dark:text-rose-200 font-mono text-xs bg-rose-50/70 dark:bg-rose-950/30 rounded-2xl border-2 border-rose-200 dark:border-rose-800 shadow-sm space-y-3">
          <p className="font-bold text-sm">Lifecycle Telemetry Unavailable</p>
          <p>{loadError || "Unable to load lifecycle dossier for the selected instrument."}</p>
          {selectedFdrId && (
            <button
              type="button"
              onClick={() => loadLifecycle(selectedFdrId)}
              className="px-4 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white font-bold cursor-pointer"
            >
              Retry Load
            </button>
          )}
        </div>
      ) : (
        <>
          {/* 2. INSTRUMENT OVERVIEW CARD */}
          <div className="p-5 sm:p-6 rounded-2xl border-2 border-slate-200/80 dark:border-slate-800 bg-gradient-to-br from-white via-blue-50/25 to-indigo-50/30 dark:from-slate-900 dark:via-blue-950/20 dark:to-slate-900 shadow-sm space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-100 dark:border-slate-800 pb-3">
              <div>
                <h3 className="text-base font-extrabold text-[#111827] dark:text-white font-mono flex items-center gap-2">
                  <span className="w-2.5 h-2.5 rounded-full bg-[#3758F9] shadow-xs shadow-blue-500 animate-pulse" />
                  <span>{inst.fdrNumber}</span>
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 font-medium mt-0.5">
                  {inst.institutionName} • Pledged in favor of {inst.jointHolderName || "Member Secretary, AICTE"}
                </p>
              </div>

              <div className="text-right">
                <span className="text-2xl sm:text-3xl font-black font-mono tabular-nums bg-gradient-to-r from-blue-700 via-indigo-700 to-purple-800 dark:from-blue-400 dark:via-indigo-300 dark:to-purple-300 bg-clip-text text-transparent block">
                  {formatCurrency(inst.amount)}
                </span>
                <span className="text-[11px] text-slate-500 dark:text-slate-400 font-mono font-bold block mt-0.5">
                  {inst.tenureMonths} Months @ {inst.interestRate}% p.a.
                </span>
              </div>
            </div>

            <div className="grid grid-cols-2 md:grid-cols-4 gap-4 text-xs font-mono">
              <div className="p-3 rounded-xl bg-white/70 dark:bg-slate-800/80 border border-slate-200/80 dark:border-slate-700 shadow-2xs">
                <span className="text-slate-400 dark:text-slate-400 text-[10px] block uppercase font-extrabold">Issuing Bank</span>
                <span className="font-extrabold text-slate-900 dark:text-white mt-0.5 block">
                  {inst.bankName}
                </span>
                <span className="text-[11px] text-blue-600 dark:text-blue-400 font-bold block mt-0.5">{inst.ifscCode}</span>
              </div>

              <div className="p-3 rounded-xl bg-white/70 dark:bg-slate-800/80 border border-slate-200/80 dark:border-slate-700 shadow-2xs">
                <span className="text-slate-400 dark:text-slate-400 text-[10px] block uppercase font-extrabold">Branch Location</span>
                <span className="font-extrabold text-slate-900 dark:text-white mt-0.5 block">
                  {inst.branchName}
                </span>
              </div>

              <div className="p-3 rounded-xl bg-white/70 dark:bg-slate-800/80 border border-slate-200/80 dark:border-slate-700 shadow-2xs">
                <span className="text-slate-400 dark:text-slate-400 text-[10px] block uppercase font-extrabold">Issue &amp; Maturity</span>
                <span className="text-slate-600 dark:text-slate-300 block mt-0.5 font-medium">
                  Issued: {formatDate(inst.issueDate)}
                </span>
                <span className="font-extrabold text-slate-900 dark:text-white block mt-0.5">
                  Matures: {formatDate(inst.maturityDate)} ({inst.daysToMaturity}d left)
                </span>
              </div>

              <div className="p-3 rounded-xl bg-white/70 dark:bg-slate-800/80 border border-slate-200/80 dark:border-slate-700 shadow-2xs">
                <span className="text-slate-400 dark:text-slate-400 text-[10px] block uppercase font-extrabold">Lien &amp; Renewal</span>
                <span
                  className={`font-extrabold block mt-0.5 ${
                    inst.isLienMarked ? "text-emerald-700 dark:text-emerald-400" : "text-rose-600 dark:text-rose-400"
                  }`}
                >
                  {inst.isLienMarked ? "✓ Bank Lien Active" : "⚠ Lien Missing"}
                </span>
                <span className="text-[11px] text-slate-500 dark:text-slate-400 font-medium block mt-0.5">
                  State: {inst.renewalState}
                </span>
              </div>
            </div>
          </div>

          {/* 3. WORKSPACE SUB-NAVIGATION TABS */}
          <div className="flex items-center gap-2 border-b-2 border-slate-200 dark:border-slate-800 pb-2 text-xs font-semibold overflow-x-auto">
            <button
              type="button"
              onClick={() => setActiveTab("timeline")}
              className={`px-4 py-2 rounded-xl transition-all cursor-pointer shrink-0 font-bold ${
                activeTab === "timeline"
                  ? "bg-gradient-to-r from-blue-600 to-indigo-600 text-white shadow-xs"
                  : "text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-white"
              }`}
            >
              Unified Timeline ({detail.timeline.length})
            </button>

            <button
              type="button"
              onClick={() => setActiveTab("lineage")}
              className={`px-4 py-2 rounded-xl transition-all cursor-pointer shrink-0 font-bold ${
                activeTab === "lineage"
                  ? "bg-gradient-to-r from-blue-600 to-indigo-600 text-white shadow-xs"
                  : "text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-white"
              }`}
            >
              Lineage &amp; Replacement Graph ({detail.lineageGraph.nodes.length} Nodes)
            </button>

            <button
              type="button"
              onClick={() => setActiveTab("documents")}
              className={`px-4 py-2 rounded-xl transition-all cursor-pointer shrink-0 font-bold ${
                activeTab === "documents"
                  ? "bg-gradient-to-r from-blue-600 to-indigo-600 text-white shadow-xs"
                  : "text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-white"
              }`}
            >
              Linked Scans &amp; Vault ({detail.documents.length})
            </button>

            <button
              type="button"
              onClick={() => setActiveTab("obligations")}
              className={`px-4 py-2 rounded-xl transition-all cursor-pointer shrink-0 font-bold ${
                activeTab === "obligations"
                  ? "bg-gradient-to-r from-blue-600 to-indigo-600 text-white shadow-xs"
                  : "text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-white"
              }`}
            >
              Outstanding Obligations ({detail.outstandingObligations.length})
            </button>
          </div>

          {/* 4. TAB CONTENT: UNIFIED CHRONOLOGICAL TIMELINE */}
          {activeTab === "timeline" && (
            <div className="bg-white dark:bg-[#0B0F19] border border-[#E5E7EB] dark:border-slate-800 rounded-2xl p-5 shadow-xs space-y-4">
              <div className="flex items-center justify-between border-b border-[#E5E7EB] dark:border-slate-800 pb-3">
                <h4 className="text-sm font-bold text-[#111827] dark:text-white">
                  Chronological Lifecycle Ledger
                </h4>
                <span className="text-xs text-[#6B7280] dark:text-slate-400 font-mono">
                  Synthesized from Vault, Bank Gateway &amp; Scrutiny Logs
                </span>
              </div>

              <div className="relative pl-6 border-l-2 border-blue-200 dark:border-blue-900 space-y-6">
                {detail.timeline.map((event) => (
                  <div key={event.id} className="relative group">
                    {/* Timeline Node Dot */}
                    <div
                      className={`absolute -left-[31px] top-1.5 h-3.5 w-3.5 rounded-full border-2 border-white dark:border-slate-900 ${
                        event.severity === "CRITICAL"
                          ? "bg-rose-500 ring-4 ring-rose-100 dark:ring-rose-950/60"
                          : event.severity === "SUCCESS"
                          ? "bg-emerald-500 ring-4 ring-emerald-100 dark:ring-emerald-950/60"
                          : event.severity === "WARNING"
                          ? "bg-amber-500 ring-4 ring-amber-100 dark:ring-amber-950/60"
                          : "bg-blue-500 ring-4 ring-blue-100 dark:ring-blue-950/60"
                      }`}
                    />

                    <div className="space-y-1">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-[10px] font-mono font-bold px-2 py-0.5 rounded bg-[#F3F4F6] dark:bg-slate-800 text-[#374151] dark:text-slate-300 border border-[#E5E7EB] dark:border-slate-700">
                          {event.eventType.replace(/_/g, " ")}
                        </span>
                        <span className="text-xs font-mono text-[#6B7280] dark:text-slate-400">
                          {new Date(event.timestamp).toLocaleString("en-IN")}
                        </span>
                        {event.actorName && (
                          <span className="text-[10px] font-mono font-bold text-[#3758F9] dark:text-blue-400">
                            by {event.actorName} ({event.actorRole})
                          </span>
                        )}
                      </div>

                      <h5 className="font-bold text-[#111827] dark:text-white text-xs">
                        {event.title}
                      </h5>

                      <p className="text-xs text-[#6B7280] dark:text-slate-400 leading-relaxed">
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
            <div className="bg-white dark:bg-[#0B0F19] border border-[#E5E7EB] dark:border-slate-800 rounded-2xl p-5 shadow-xs space-y-6">
              <div className="border-b border-[#E5E7EB] dark:border-slate-800 pb-3">
                <h4 className="text-sm font-bold text-[#111827] dark:text-white">
                  Predecessor &amp; Replacement Lineage Graph
                </h4>
                <p className="text-xs text-[#6B7280] dark:text-slate-400 mt-0.5">
                  Under statutory mandate, replaced instruments are never overwritten. Historical certificates are preserved immutably.
                </p>
              </div>

              {/* Informational banner about capital non-double-counting */}
              <div className="p-3.5 rounded-xl bg-blue-50/60 dark:bg-blue-950/40 border border-blue-200 dark:border-blue-800 text-xs text-blue-900 dark:text-blue-200 flex items-start gap-2">
                <span className="text-sm">ℹ</span>
                <div>
                  <strong>Statutory Lineage Rule:</strong> Superseded predecessor instruments represent retired capital lock-ins. Their principal amounts are archived in the historical ledger and are <em>not double-counted</em> in the active AICTE Security Deposit Fund.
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
                      className={`p-5 rounded-2xl border-2 transition-all cursor-pointer max-w-xs w-full shadow-sm hover:-translate-y-1 ${
                        node.isCurrent
                          ? "border-[#3758F9] bg-gradient-to-br from-blue-50/80 via-white to-indigo-50/60 dark:from-blue-950/60 dark:via-slate-900 dark:to-indigo-950/60 ring-4 ring-blue-500/20 shadow-md"
                          : node.isPredecessor
                          ? "border-amber-300 dark:border-amber-700/60 bg-gradient-to-br from-amber-50/80 via-white to-orange-50/40 dark:from-amber-950/40 dark:via-slate-900 dark:to-slate-900 hover:border-amber-400 hover:shadow-md"
                          : "border-blue-200 dark:border-slate-700 bg-gradient-to-br from-white to-blue-50/30 dark:from-slate-900 dark:to-slate-800 hover:border-blue-400 hover:shadow-md"
                      }`}
                    >
                      <div className="flex items-center justify-between">
                        <span
                          className={`text-[9px] font-mono font-extrabold px-2.5 py-0.5 rounded-full shadow-2xs flex items-center gap-1 ${
                            node.isCurrent
                              ? "bg-gradient-to-r from-blue-600 to-indigo-600 text-white"
                              : node.isPredecessor
                              ? "bg-amber-100 dark:bg-amber-950/60 text-amber-900 dark:text-amber-300 border border-amber-300 dark:border-amber-700/60"
                              : "bg-blue-100 dark:bg-blue-950/60 text-blue-900 dark:text-blue-300 border border-blue-300 dark:border-blue-700/60"
                          }`}
                        >
                          <span className={`w-1.5 h-1.5 rounded-full ${node.isCurrent ? "bg-white animate-pulse" : node.isPredecessor ? "bg-amber-600 dark:bg-amber-400" : "bg-blue-600 dark:bg-blue-400"}`} />
                          {node.isCurrent
                            ? "ACTIVE INSTRUMENT"
                            : node.isPredecessor
                            ? "PREDECESSOR (SUPERSEDED)"
                            : "REPLACEMENT SUCCESSOR"}
                        </span>
                        <span className="text-[10px] text-slate-500 dark:text-slate-400 font-mono font-medium">
                          {node.tenureDates}
                        </span>
                      </div>

                      <h5 className="font-mono font-extrabold text-base text-slate-900 dark:text-white mt-2.5">
                        {node.fdrNumber}
                      </h5>

                      <p className="text-xs text-slate-600 dark:text-slate-400 mt-1 font-medium">
                        {node.bankName}
                      </p>

                      <div className="flex items-center justify-between pt-2.5 mt-2.5 border-t border-slate-200 dark:border-slate-800 text-xs font-mono">
                        <span className="font-extrabold text-slate-900 dark:text-white">
                          {formatCurrency(node.amount)}
                        </span>
                        <span className="text-slate-500 dark:text-slate-400 text-[10px] font-medium">
                          {node.administrativeState.replace(/_/g, " ")}
                        </span>
                      </div>

                      {!node.isCurrent && (
                        <span className="text-[11px] text-[#3758F9] dark:text-blue-400 font-extrabold block text-center mt-2.5 hover:underline">
                          Inspect Node Dossier →
                        </span>
                      )}
                    </div>

                    {/* Connecting Directed Arrow */}
                    {index < detail.lineageGraph.nodes.length - 1 && (
                      <div className="flex flex-col items-center justify-center text-slate-400 dark:text-slate-500 font-mono text-xs">
                        <span className="text-2xl hidden lg:block text-[#3758F9] dark:text-blue-400 font-black">➔</span>
                        <span className="text-2xl block lg:hidden text-[#3758F9] dark:text-blue-400 font-black">↓</span>
                        <span className="text-[9px] text-center font-extrabold text-[#3758F9] dark:text-blue-300 uppercase tracking-wider bg-blue-50 dark:bg-blue-950/60 px-2 py-0.5 rounded-md border border-blue-200 dark:border-blue-800 mt-1">
                          Superseded By
                        </span>
                      </div>
                    )}
                  </React.Fragment>
                ))}
              </div>

              {detail.lineageGraph.nodes.length === 1 && (
                <div className="p-4 rounded-xl bg-[#F8FAFC] dark:bg-slate-900 border border-[#E5E7EB] dark:border-slate-800 text-xs text-[#6B7280] dark:text-slate-400 text-center font-mono">
                  This instrument represents an original statutory pledge without prior historical predecessor replacements.
                </div>
              )}
            </div>
          )}

          {/* 6. TAB CONTENT: LINKED DOCUMENTS */}
          {activeTab === "documents" && (
            <div className="bg-white dark:bg-[#0B0F19] border border-[#E5E7EB] dark:border-slate-800 rounded-2xl p-5 shadow-xs space-y-4">
              <div className="flex items-center justify-between border-b border-[#E5E7EB] dark:border-slate-800 pb-3">
                <h4 className="text-sm font-bold text-[#111827] dark:text-white">
                  Secure Vault Documents ({detail.documents.length})
                </h4>
                <button
                  type="button"
                  onClick={() => onOpenUploadModal(selectedFdrId)}
                  className="px-3 py-1.5 text-xs font-bold rounded-lg bg-blue-50 dark:bg-blue-950/60 hover:bg-blue-100 dark:hover:bg-blue-900/60 text-[#3758F9] dark:text-blue-400 border border-blue-200 dark:border-blue-800 cursor-pointer shadow-xs"
                >
                  + Add Document
                </button>
              </div>

              <div className="divide-y divide-[#F3F4F6] dark:divide-slate-800">
                {detail.documents.map((doc) => (
                  <div key={doc.id} className="py-3 flex items-center justify-between gap-4 text-xs">
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="font-bold text-[#111827] dark:text-white">
                          {doc.fileName}
                        </span>
                        <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-[#F3F4F6] dark:bg-slate-800 text-[#4B5563] dark:text-slate-300 border border-[#E5E7EB] dark:border-slate-700">
                          {doc.documentType.replace(/_/g, " ")}
                        </span>
                      </div>
                      <p className="text-[11px] text-[#6B7280] dark:text-slate-400 font-mono mt-0.5">
                        SHA-256: {doc.sha256Checksum || "N/A"} • Size: {(doc.fileSizeBytes / 1024).toFixed(1)} KB
                      </p>
                    </div>

                    <div className="flex items-center gap-2">
                      <span className={`text-[11px] font-mono font-bold ${
                        doc.isVerified ? "text-emerald-700 dark:text-emerald-400" : "text-amber-700 dark:text-amber-400"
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
            <div className="bg-white dark:bg-[#0B0F19] border border-[#E5E7EB] dark:border-slate-800 rounded-2xl p-5 shadow-xs space-y-4">
              <div className="border-b border-[#E5E7EB] dark:border-slate-800 pb-3">
                <h4 className="text-sm font-bold text-[#111827] dark:text-white">
                  Regulatory Compliance Checklist &amp; Outstanding Obligations
                </h4>
                <p className="text-xs text-[#6B7280] dark:text-slate-400 mt-0.5">
                  Deficiencies that block release petitions or encashment clearances
                </p>
              </div>

              {detail.outstandingObligations.length === 0 ? (
                <div className="p-8 text-center text-emerald-700 dark:text-emerald-400 font-mono text-xs bg-emerald-50 dark:bg-emerald-950/40 rounded-xl border border-emerald-200 dark:border-emerald-800">
                  <span className="text-3xl block mb-2">✓</span>
                  All statutory obligations, bank liens, and forensic checks are fully satisfied.
                </div>
              ) : (
                <div className="space-y-3">
                  {detail.outstandingObligations.map((obl) => (
                    <div
                      key={obl.id}
                      className={`p-3.5 rounded-xl border flex items-start justify-between gap-3 text-xs ${
                        obl.severity === "CRITICAL"
                          ? "border-rose-200 dark:border-rose-900/50 bg-rose-50/70 dark:bg-rose-950/30"
                          : "border-amber-200 dark:border-amber-900/50 bg-amber-50/70 dark:bg-amber-950/30"
                      }`}
                    >
                      <div className="space-y-1">
                        <div className="flex items-center gap-2">
                          <span
                            className={`text-[9px] font-mono font-bold px-1.5 py-0.5 rounded-full ${
                              obl.severity === "CRITICAL"
                                ? "bg-rose-600 text-white"
                                : "bg-amber-600 text-white"
                            }`}
                          >
                            {obl.severity}
                          </span>
                          <span className="font-bold text-[#111827] dark:text-white">
                            {obl.title}
                          </span>
                        </div>
                        <p className="text-[#374151] dark:text-slate-300">{obl.description}</p>
                        <p className="text-[#3758F9] dark:text-blue-400 font-mono text-[11px] font-bold">
                          Required Action: {obl.actionRequired}
                        </p>
                      </div>

                      <button
                        type="button"
                        onClick={() => onOpenWorkbench(selectedFdrId)}
                        className="px-2.5 py-1 text-[11px] font-bold rounded-lg bg-white dark:bg-slate-800 border border-[#E5E7EB] dark:border-slate-700 hover:bg-[#F3F4F6] dark:hover:bg-slate-700 text-[#111827] dark:text-white cursor-pointer shrink-0 shadow-xs"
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
