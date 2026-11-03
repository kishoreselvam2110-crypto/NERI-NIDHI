"use client";

import React, { useState, useEffect } from "react";
import type {
  FdrInstrumentDto,
  InstrumentLifecycleDetailDto,
} from "@/lib/fdr/types";
import { getInstrumentLifecycleDetail } from "@/lib/fdr/lifecycleService";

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
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [activeTab, setActiveTab] = useState<"timeline" | "lineage" | "documents" | "obligations">("timeline");

  const loadLifecycle = async (fdrId: string) => {
    setIsLoading(true);
    try {
      const res = await fetch(`/api/fdr/${fdrId}/lifecycle`);
      const json = await res.json();
      if (json.success && json.data) {
        setDetail(json.data);
      } else {
        // Fallback to direct client service evaluation
        const fallback = await getInstrumentLifecycleDetail(fdrId);
        setDetail(fallback);
      }
    } catch {
      const fallback = await getInstrumentLifecycleDetail(fdrId);
      setDetail(fallback);
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    if (selectedFdrId) {
      loadLifecycle(selectedFdrId);
    }
  }, [selectedFdrId]);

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
      <div className="bg-white border border-[#E5E7EB] rounded-2xl p-4 shadow-xs">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div>
            <span className="text-[10px] font-mono font-bold uppercase tracking-wider text-[#6B7280] block">
              Instrument Lifecycle Dossier
            </span>
            <div className="flex items-center gap-3 mt-1 flex-wrap">
              <select
                value={selectedFdrId}
                onChange={(e) => setSelectedFdrId(e.target.value)}
                className="px-3 py-1.5 text-xs font-mono font-bold rounded-xl border border-[#E5E7EB] bg-[#F8FAFC] text-[#111827] focus:outline-none focus:border-[#3758F9] focus:bg-white cursor-pointer"
              >
                {instruments.map((i) => (
                  <option key={i.id} value={i.id}>
                    {i.fdrNumber} — {i.institutionName}
                  </option>
                ))}
              </select>

              {inst && (
                <span
                  className={`text-[10px] font-mono font-bold px-2.5 py-0.5 rounded-full ${
                    inst.administrativeState === "PLEDGED_ACTIVE"
                      ? "bg-emerald-50 text-emerald-700 border border-emerald-200"
                      : inst.administrativeState === "MATURED_PENDING_ACTION"
                      ? "bg-rose-50 text-rose-700 border border-rose-200"
                      : "bg-[#F3F4F6] text-[#4B5563] border border-[#E5E7EB]"
                  }`}
                >
                  {inst.administrativeState.replace(/_/g, " ")}
                </span>
              )}
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => onOpenWorkbench(selectedFdrId)}
              className="px-3.5 py-1.5 text-xs font-bold rounded-lg bg-blue-50 hover:bg-blue-100 text-[#3758F9] border border-blue-200 transition-colors cursor-pointer"
            >
              Forensic Workbench 🔬
            </button>
            <button
              type="button"
              onClick={() => onOpenUploadModal(selectedFdrId)}
              className="px-3.5 py-1.5 text-xs font-bold rounded-lg border border-[#E5E7EB] bg-[#F8FAFC] hover:bg-[#F3F4F6] text-[#111827] transition-colors cursor-pointer shadow-xs"
            >
              + Upload Document
            </button>
          </div>
        </div>
      </div>

      {isLoading || !detail || !inst ? (
        <div className="p-16 text-center text-[#6B7280] font-mono text-xs bg-white rounded-2xl border border-[#E5E7EB]">
          <span className="animate-spin text-2xl block mb-2 text-[#3758F9]">↻</span>
          Retrieving complete instrument lifecycle and lineage relationships...
        </div>
      ) : (
        <>
          {/* 2. INSTRUMENT OVERVIEW CARD */}
          <div className="p-5 rounded-2xl border border-[#E5E7EB] bg-white shadow-xs space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-[#E5E7EB] pb-3">
              <div>
                <h3 className="text-base font-bold text-[#111827] font-mono">
                  {inst.fdrNumber}
                </h3>
                <p className="text-xs text-[#6B7280] mt-0.5">
                  {inst.institutionName} • Pledged in favor of {inst.jointHolderName || "Member Secretary, AICTE"}
                </p>
              </div>

              <div className="text-right">
                <span className="text-2xl font-black font-mono tabular-nums text-[#3758F9]">
                  {formatCurrency(inst.amount)}
                </span>
                <span className="text-[11px] text-[#6B7280] font-mono block">
                  {inst.tenureMonths} Months @ {inst.interestRate}% p.a.
                </span>
              </div>
            </div>

            <div className="grid grid-cols-2 md:grid-cols-4 gap-4 text-xs font-mono">
              <div>
                <span className="text-[#6B7280] text-[10px] block uppercase font-bold">Issuing Bank</span>
                <span className="font-bold text-[#111827]">
                  {inst.bankName}
                </span>
                <span className="text-[11px] text-[#6B7280] block">{inst.ifscCode}</span>
              </div>

              <div>
                <span className="text-[#6B7280] text-[10px] block uppercase font-bold">Branch Location</span>
                <span className="font-bold text-[#111827]">
                  {inst.branchName}
                </span>
              </div>

              <div>
                <span className="text-[#6B7280] text-[10px] block uppercase font-bold">Issue &amp; Maturity</span>
                <span className="text-[#4B5563] block">
                  Issued: {formatDate(inst.issueDate)}
                </span>
                <span className="font-bold text-[#111827] block">
                  Matures: {formatDate(inst.maturityDate)} ({inst.daysToMaturity}d left)
                </span>
              </div>

              <div>
                <span className="text-[#6B7280] text-[10px] block uppercase font-bold">Lien &amp; Renewal</span>
                <span
                  className={`font-bold block ${
                    inst.isLienMarked ? "text-emerald-700" : "text-rose-600"
                  }`}
                >
                  {inst.isLienMarked ? "✓ Bank Lien Active" : "⚠ Lien Missing"}
                </span>
                <span className="text-[11px] text-[#6B7280] block">
                  State: {inst.renewalState}
                </span>
              </div>
            </div>
          </div>

          {/* 3. WORKSPACE SUB-NAVIGATION TABS */}
          <div className="flex items-center gap-2 border-b border-[#E5E7EB] pb-2 text-xs font-semibold overflow-x-auto">
            <button
              type="button"
              onClick={() => setActiveTab("timeline")}
              className={`px-3.5 py-1.5 rounded-lg transition-colors cursor-pointer shrink-0 ${
                activeTab === "timeline"
                  ? "bg-[#3758F9] text-white shadow-xs"
                  : "text-[#6B7280] hover:bg-[#F3F4F6] hover:text-[#111827]"
              }`}
            >
              Unified Timeline ({detail.timeline.length})
            </button>

            <button
              type="button"
              onClick={() => setActiveTab("lineage")}
              className={`px-3.5 py-1.5 rounded-lg transition-colors cursor-pointer shrink-0 ${
                activeTab === "lineage"
                  ? "bg-[#3758F9] text-white shadow-xs"
                  : "text-[#6B7280] hover:bg-[#F3F4F6] hover:text-[#111827]"
              }`}
            >
              Lineage &amp; Replacement Graph ({detail.lineageGraph.nodes.length} Nodes)
            </button>

            <button
              type="button"
              onClick={() => setActiveTab("documents")}
              className={`px-3.5 py-1.5 rounded-lg transition-colors cursor-pointer shrink-0 ${
                activeTab === "documents"
                  ? "bg-[#3758F9] text-white shadow-xs"
                  : "text-[#6B7280] hover:bg-[#F3F4F6] hover:text-[#111827]"
              }`}
            >
              Linked Scans &amp; Vault ({detail.documents.length})
            </button>

            <button
              type="button"
              onClick={() => setActiveTab("obligations")}
              className={`px-3.5 py-1.5 rounded-lg transition-colors cursor-pointer shrink-0 ${
                activeTab === "obligations"
                  ? "bg-[#3758F9] text-white shadow-xs"
                  : "text-[#6B7280] hover:bg-[#F3F4F6] hover:text-[#111827]"
              }`}
            >
              Outstanding Obligations ({detail.outstandingObligations.length})
            </button>
          </div>

          {/* 4. TAB CONTENT: UNIFIED CHRONOLOGICAL TIMELINE */}
          {activeTab === "timeline" && (
            <div className="bg-white border border-[#E5E7EB] rounded-2xl p-5 shadow-xs space-y-4">
              <div className="flex items-center justify-between border-b border-[#E5E7EB] pb-3">
                <h4 className="text-sm font-bold text-[#111827]">
                  Chronological Lifecycle Ledger
                </h4>
                <span className="text-xs text-[#6B7280] font-mono">
                  Synthesized from Vault, Bank Gateway &amp; Scrutiny Logs
                </span>
              </div>

              <div className="relative pl-6 border-l-2 border-blue-200 space-y-6">
                {detail.timeline.map((event) => (
                  <div key={event.id} className="relative group">
                    {/* Timeline Node Dot */}
                    <div
                      className={`absolute -left-[31px] top-1.5 h-3.5 w-3.5 rounded-full border-2 border-white ${
                        event.severity === "CRITICAL"
                          ? "bg-rose-500 ring-4 ring-rose-100"
                          : event.severity === "SUCCESS"
                          ? "bg-emerald-500 ring-4 ring-emerald-100"
                          : event.severity === "WARNING"
                          ? "bg-amber-500 ring-4 ring-amber-100"
                          : "bg-blue-500 ring-4 ring-blue-100"
                      }`}
                    />

                    <div className="space-y-1">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-[10px] font-mono font-bold px-2 py-0.5 rounded bg-[#F3F4F6] text-[#374151] border border-[#E5E7EB]">
                          {event.eventType.replace(/_/g, " ")}
                        </span>
                        <span className="text-xs font-mono text-[#6B7280]">
                          {new Date(event.timestamp).toLocaleString("en-IN")}
                        </span>
                        {event.actorName && (
                          <span className="text-[10px] font-mono font-bold text-[#3758F9]">
                            by {event.actorName} ({event.actorRole})
                          </span>
                        )}
                      </div>

                      <h5 className="font-bold text-[#111827] text-xs">
                        {event.title}
                      </h5>

                      <p className="text-xs text-[#6B7280] leading-relaxed">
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
            <div className="bg-white border border-[#E5E7EB] rounded-2xl p-5 shadow-xs space-y-6">
              <div className="border-b border-[#E5E7EB] pb-3">
                <h4 className="text-sm font-bold text-[#111827]">
                  Predecessor &amp; Replacement Lineage Graph
                </h4>
                <p className="text-xs text-[#6B7280] mt-0.5">
                  Under statutory mandate, replaced instruments are never overwritten. Historical certificates are preserved immutably.
                </p>
              </div>

              {/* Informational banner about capital non-double-counting */}
              <div className="p-3.5 rounded-xl bg-blue-50/60 border border-blue-200 text-xs text-blue-900 flex items-start gap-2">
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
                      className={`p-4 rounded-2xl border-2 transition-all cursor-pointer max-w-xs w-full shadow-sm ${
                        node.isCurrent
                          ? "border-[#3758F9] bg-blue-50/60 ring-4 ring-blue-100"
                          : node.isPredecessor
                          ? "border-amber-300 bg-amber-50/60 hover:border-amber-400"
                          : "border-blue-200 bg-white hover:border-blue-300"
                      }`}
                    >
                      <div className="flex items-center justify-between">
                        <span
                          className={`text-[9px] font-mono font-bold px-2 py-0.5 rounded-full ${
                            node.isCurrent
                              ? "bg-[#3758F9] text-white"
                              : node.isPredecessor
                              ? "bg-amber-100 text-amber-800 border border-amber-300"
                              : "bg-blue-100 text-blue-800 border border-blue-200"
                          }`}
                        >
                          {node.isCurrent
                            ? "ACTIVE INSTRUMENT"
                            : node.isPredecessor
                            ? "PREDECESSOR (SUPERSEDED)"
                            : "REPLACEMENT SUCCESSOR"}
                        </span>
                        <span className="text-[10px] text-[#6B7280] font-mono">
                          {node.tenureDates}
                        </span>
                      </div>

                      <h5 className="font-mono font-bold text-sm text-[#111827] mt-2">
                        {node.fdrNumber}
                      </h5>

                      <p className="text-xs text-[#6B7280] mt-1">
                        {node.bankName}
                      </p>

                      <div className="flex items-center justify-between pt-2 mt-2 border-t border-[#E5E7EB] text-xs font-mono">
                        <span className="font-bold text-[#111827]">
                          {formatCurrency(node.amount)}
                        </span>
                        <span className="text-[#6B7280] text-[10px]">
                          {node.administrativeState.replace(/_/g, " ")}
                        </span>
                      </div>

                      {!node.isCurrent && (
                        <span className="text-[10px] text-[#3758F9] font-bold block text-center mt-2 hover:underline">
                          Inspect Node Dossier →
                        </span>
                      )}
                    </div>

                    {/* Connecting Directed Arrow */}
                    {index < detail.lineageGraph.nodes.length - 1 && (
                      <div className="flex flex-col items-center justify-center text-[#9CA3AF] font-mono text-xs">
                        <span className="text-xl hidden lg:block text-[#3758F9]">➔</span>
                        <span className="text-xl block lg:hidden text-[#3758F9]">↓</span>
                        <span className="text-[9px] text-center font-bold text-[#3758F9] uppercase tracking-wider">
                          Superseded By
                        </span>
                      </div>
                    )}
                  </React.Fragment>
                ))}
              </div>

              {detail.lineageGraph.nodes.length === 1 && (
                <div className="p-4 rounded-xl bg-[#F8FAFC] border border-[#E5E7EB] text-xs text-[#6B7280] text-center font-mono">
                  This instrument represents an original statutory pledge without prior historical predecessor replacements.
                </div>
              )}
            </div>
          )}

          {/* 6. TAB CONTENT: LINKED DOCUMENTS */}
          {activeTab === "documents" && (
            <div className="bg-white border border-[#E5E7EB] rounded-2xl p-5 shadow-xs space-y-4">
              <div className="flex items-center justify-between border-b border-[#E5E7EB] pb-3">
                <h4 className="text-sm font-bold text-[#111827]">
                  Secure Vault Documents ({detail.documents.length})
                </h4>
                <button
                  type="button"
                  onClick={() => onOpenUploadModal(selectedFdrId)}
                  className="px-3 py-1.5 text-xs font-bold rounded-lg bg-blue-50 hover:bg-blue-100 text-[#3758F9] border border-blue-200 cursor-pointer shadow-xs"
                >
                  + Add Document
                </button>
              </div>

              <div className="divide-y divide-[#F3F4F6]">
                {detail.documents.map((doc) => (
                  <div key={doc.id} className="py-3 flex items-center justify-between gap-4 text-xs">
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="font-bold text-[#111827]">
                          {doc.fileName}
                        </span>
                        <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-[#F3F4F6] text-[#4B5563] border border-[#E5E7EB]">
                          {doc.documentType.replace(/_/g, " ")}
                        </span>
                      </div>
                      <p className="text-[11px] text-[#6B7280] font-mono mt-0.5">
                        SHA-256: {doc.sha256Checksum || "N/A"} • Size: {(doc.fileSizeBytes / 1024).toFixed(1)} KB
                      </p>
                    </div>

                    <div className="flex items-center gap-2">
                      <span className={`text-[11px] font-mono font-bold ${
                        doc.isVerified ? "text-emerald-700" : "text-amber-700"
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
            <div className="bg-white border border-[#E5E7EB] rounded-2xl p-5 shadow-xs space-y-4">
              <div className="border-b border-[#E5E7EB] pb-3">
                <h4 className="text-sm font-bold text-[#111827]">
                  Regulatory Compliance Checklist &amp; Outstanding Obligations
                </h4>
                <p className="text-xs text-[#6B7280] mt-0.5">
                  Deficiencies that block release petitions or encashment clearances
                </p>
              </div>

              {detail.outstandingObligations.length === 0 ? (
                <div className="p-8 text-center text-emerald-700 font-mono text-xs bg-emerald-50 rounded-xl border border-emerald-200">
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
                          ? "border-rose-200 bg-rose-50/70"
                          : "border-amber-200 bg-amber-50/70"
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
                          <span className="font-bold text-[#111827]">
                            {obl.title}
                          </span>
                        </div>
                        <p className="text-[#374151]">{obl.description}</p>
                        <p className="text-[#3758F9] font-mono text-[11px] font-bold">
                          Required Action: {obl.actionRequired}
                        </p>
                      </div>

                      <button
                        type="button"
                        onClick={() => onOpenWorkbench(selectedFdrId)}
                        className="px-2.5 py-1 text-[11px] font-bold rounded-lg bg-white border border-[#E5E7EB] hover:bg-[#F3F4F6] text-[#111827] cursor-pointer shrink-0 shadow-xs"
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
