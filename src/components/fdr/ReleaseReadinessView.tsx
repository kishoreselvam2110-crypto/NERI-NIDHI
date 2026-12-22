"use client";

import React, { useState, useEffect } from "react";
import type {
  ReleaseReadinessEvaluationDto,
  ReleaseRequestStatus,
} from "@/lib/fdr/types";
import { AI_RELEASE_DECISION_SAFEGUARD } from "@/lib/fdr/types";
import { Dialog, DialogFooter, Button } from "@/components/ui";
import {
  ShieldCheck,
  FileText,
  Scale,
  XCircle,
  AlertTriangle,
  CheckCircle2,
  Clock,
  Sparkles,
} from "lucide-react";

interface ReleaseReadinessViewProps {
  currentRole: string;
  onOpenWorkbench: (fdrId: string) => void;
  showToast: (toast: {
    title: string;
    message: string;
    type: "success" | "info" | "warning" | "error";
  }) => void;
}

export function ReleaseReadinessView({
  currentRole,
  onOpenWorkbench,
  showToast,
}: ReleaseReadinessViewProps) {
  const [evaluations, setEvaluations] = useState<ReleaseReadinessEvaluationDto[]>([]);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [loadError, setLoadError] = useState<{ message: string; isPermissionDenied: boolean } | null>(null);
  const [selectedRequestId, setSelectedRequestId] = useState<string | null>(null);

  // Transition Modal State
  const [transitionModal, setTransitionModal] = useState<{
    isOpen: boolean;
    targetStatus: ReleaseRequestStatus;
    remarks: string;
    committeeException: boolean;
    committeeReference: string;
    committeeExceptionJustification: string;
    isSubmitting: boolean;
  }>({
    isOpen: false,
    targetStatus: "UNDER_SCRUTINY",
    remarks: "",
    committeeException: false,
    committeeReference: "",
    committeeExceptionJustification: "",
    isSubmitting: false,
  });

  const loadReleases = async () => {
    setIsLoading(true);
    setLoadError(null);
    try {
      const res = await fetch("/api/fdr/releases");
      const json = await res.json().catch(() => ({}));
      if (res.ok && json.success && json.data) {
        setEvaluations(json.data);
        if (json.data.length > 0 && !selectedRequestId) {
          setSelectedRequestId(json.data[0].requestId);
        }
      } else {
        setEvaluations([]);
        setLoadError({
          message: json.message || json.error || `Release petitions request failed (HTTP ${res.status}).`,
          isPermissionDenied: res.status === 401 || res.status === 403,
        });
      }
    } catch (err: unknown) {
      setEvaluations([]);
      setLoadError({
        message: err instanceof Error ? err.message : "Network error while querying release petitions.",
        isPermissionDenied: false,
      });
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    loadReleases();
  }, []);

  const selectedEvaluation =
    evaluations.find((e) => e.requestId === selectedRequestId) || evaluations[0];

  const formatCurrency = (val: number) =>
    new Intl.NumberFormat("en-IN", {
      style: "currency",
      currency: "INR",
      maximumFractionDigits: 0,
    }).format(val);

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

  const handleOpenTransition = (status: ReleaseRequestStatus) => {
    setTransitionModal({
      isOpen: true,
      targetStatus: status,
      remarks: "",
      committeeException: false,
      committeeReference: "",
      committeeExceptionJustification: "",
      isSubmitting: false,
    });
  };

  const handleTransitionSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedEvaluation) return;

    if (
      transitionModal.targetStatus === "REJECTED" &&
      transitionModal.remarks.trim().length < 10
    ) {
      showToast({
        title: "Justification Required",
        message: "Mandatory regulatory justification (minimum 10 characters) is required to reject a petition.",
        type: "error",
      });
      return;
    }

    if (transitionModal.targetStatus === "APPROVED" && transitionModal.committeeException) {
      if (transitionModal.committeeReference.trim().length < 3) {
        showToast({
          title: "Committee Reference Required",
          message: "Committee governance exceptions require a formal committee minute/reference identifier.",
          type: "error",
        });
        return;
      }
      if (transitionModal.committeeExceptionJustification.trim().length < 20) {
        showToast({
          title: "Committee Justification Required",
          message: "Committee governance exceptions require at least 20 characters of substantive justification.",
          type: "error",
        });
        return;
      }
    }

    setTransitionModal((prev) => ({ ...prev, isSubmitting: true }));
    try {
      const res = await fetch(`/api/fdr/releases/${selectedEvaluation.requestId}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          newStatus: transitionModal.targetStatus,
          remarks: transitionModal.remarks,
          ...(transitionModal.targetStatus === "APPROVED" && transitionModal.committeeException
            ? {
                committeeException: true,
                committeeReference: transitionModal.committeeReference.trim(),
                committeeExceptionJustification:
                  transitionModal.committeeExceptionJustification.trim(),
              }
            : {}),
        }),
      });

      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json.message || json.error || "Workflow transition rejected");
      }

      showToast({
        title: "Workflow Status Updated",
        message: json.message || `Petition transitioned to ${transitionModal.targetStatus}.`,
        type: "success",
      });

      setTransitionModal({
        isOpen: false,
        targetStatus: "UNDER_SCRUTINY",
        remarks: "",
        committeeException: false,
        committeeReference: "",
        committeeExceptionJustification: "",
        isSubmitting: false,
      });

      // Reload list
      await loadReleases();
    } catch (err: unknown) {
      const error = err as Error;
      setTransitionModal((prev) => ({ ...prev, isSubmitting: false }));
      showToast({
        title: "Action Denied",
        message: error.message,
        type: "error",
      });
    }
  };

  // Readiness Badge Helper
  const renderReadinessBadge = (state: ReleaseReadinessEvaluationDto["readinessState"]) => {
    switch (state) {
      case "COMPLETE":
        return (
          <span className="px-2.5 py-0.5 rounded-full text-[10px] font-semibold bg-emerald-100 dark:bg-[#0F2421] text-emerald-800 dark:text-[#36C995] border border-emerald-300 dark:border-[#36C995]/30 inline-flex items-center gap-1.5">
            <CheckCircle2 className="w-3 h-3 text-emerald-600 dark:text-[#36C995]" aria-hidden="true" />
            <span>Ready</span>
          </span>
        );
      case "READY_FOR_DECISION":
        return (
          <span className="px-2.5 py-0.5 rounded-full text-[10px] font-semibold bg-blue-100 dark:bg-[#142136] text-blue-800 dark:text-[#538BFF] border border-blue-300 dark:border-[#538BFF]/30 inline-flex items-center gap-1.5">
            <Scale className="w-3 h-3 text-blue-600 dark:text-[#538BFF]" aria-hidden="true" />
            <span>Decision Ready</span>
          </span>
        );
      case "BLOCKED_DEPENDENCY":
        return (
          <span className="px-2.5 py-0.5 rounded-full text-[10px] font-semibold bg-rose-100 dark:bg-[#1E1418] text-rose-800 dark:text-[#E87982] border border-rose-300 dark:border-[#E87982]/30 inline-flex items-center gap-1.5">
            <XCircle className="w-3 h-3 text-rose-600 dark:text-[#E87982]" aria-hidden="true" />
            <span>Blocked</span>
          </span>
        );
      case "MISSING_EVIDENCE":
        return (
          <span className="px-2.5 py-0.5 rounded-full text-[10px] font-semibold bg-amber-100 dark:bg-[#151821] text-amber-900 dark:text-[#E8B45A] border border-amber-300 dark:border-[#E8B45A]/30 inline-flex items-center gap-1.5">
            <AlertTriangle className="w-3 h-3 text-amber-600 dark:text-[#E8B45A]" aria-hidden="true" />
            <span>Missing Docs</span>
          </span>
        );
      case "AWAITING_REVIEW":
      default:
        return (
          <span className="px-2.5 py-0.5 rounded-full text-[10px] font-semibold bg-slate-100 dark:bg-[#142136] text-slate-800 dark:text-[#A5B5CA] border border-slate-300 dark:border-[#26364C] inline-flex items-center gap-1.5">
            <Clock className="w-3 h-3 text-slate-500 dark:text-[#91A4BE]" aria-hidden="true" />
            <span>In Scrutiny</span>
          </span>
        );
    }
  };

  return (
    <div className="space-y-6">
      {/* 1. MANDATED STATUTORY AI SAFEGUARD BANNER */}
      <div className="p-4 sm:p-5 rounded-xl border border-blue-200 dark:border-[#538BFF]/30 bg-blue-50/70 dark:bg-[#101A2B] text-xs text-blue-950 dark:text-[#A5B5CA] shadow-xs transition-colors">
        <div className="flex items-start gap-3">
          <div className="p-2 rounded-lg bg-blue-100 dark:bg-[#142136] border border-blue-200 dark:border-[#538BFF]/30 text-blue-600 dark:text-[#538BFF] shrink-0">
            <ShieldCheck className="w-4 h-4" aria-hidden="true" />
          </div>
          <div>
            <h4 className="font-semibold uppercase tracking-wider text-xs text-blue-900 dark:text-[#F0F5FF] flex items-center gap-2">
              <span className="w-2 h-2 rounded-full bg-[#3758F9] dark:bg-[#538BFF]" />
              <span>Statutory Decision Authority Safeguard</span>
            </h4>
            <p className="mt-1 leading-relaxed text-blue-900/90 dark:text-[#A5B5CA] font-medium">
              {AI_RELEASE_DECISION_SAFEGUARD}
            </p>
          </div>
        </div>
      </div>

      {isLoading ? (
        <div className="p-16 text-center text-[#6B7280] dark:text-[#A5B5CA] text-xs bg-white dark:bg-[#101A2B] rounded-xl border border-[#E5E7EB] dark:border-[#26364C]">
          <span className="animate-spin text-2xl block mb-2 text-[#3758F9] dark:text-[#538BFF]">↻</span>
          Evaluating release readiness requirements and workflow state...
        </div>
      ) : loadError ? (
        <div className="p-10 text-center text-xs bg-rose-50/70 dark:bg-[#1E1418] rounded-xl border border-rose-200 dark:border-[#E87982]/30 text-rose-800 dark:text-[#E87982] space-y-3">
          <p className="font-semibold text-sm text-rose-950 dark:text-[#F0F5FF]">
            {loadError.isPermissionDenied ? "Authorization Required / Access Denied" : "Unable to Load Release Petitions"}
          </p>
          <p>{loadError.message}</p>
          {!loadError.isPermissionDenied && (
            <button
              type="button"
              onClick={loadReleases}
              className="px-4 py-1.5 rounded-lg bg-rose-600 dark:bg-[#E87982] hover:bg-rose-700 dark:hover:bg-[#ef8d95] text-white dark:text-[#080E1B] font-semibold cursor-pointer"
            >
              Retry Query
            </button>
          )}
        </div>
      ) : evaluations.length === 0 ? (
        <div className="p-12 text-center text-[#6B7280] dark:text-[#A5B5CA] text-xs bg-white dark:bg-[#101A2B] rounded-xl border border-[#E5E7EB] dark:border-[#26364C] space-y-2.5">
          <div className="w-11 h-11 rounded-xl bg-slate-100 dark:bg-[#0B1423] border border-slate-200 dark:border-[#26364C] flex items-center justify-center mx-auto text-slate-500 dark:text-[#91A4BE]">
            <FileText className="w-5 h-5" aria-hidden="true" />
          </div>
          <p className="font-semibold text-sm text-slate-900 dark:text-[#F0F5FF]">
            No Active Security Deposit Release Petitions
          </p>
          <p className="max-w-md mx-auto">
            No active security deposit release petitions currently on file. Institutions eligible for statutory post-lock-in refund submission will appear here for committee review.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          {/* 2. PETITION SELECTION COLUMN */}
          <div className="space-y-3">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-[#6B7280] dark:text-[#91A4BE]">
              Release Petitions Queue ({evaluations.length})
            </h3>

            {evaluations.map((ev) => (
              <div
                key={ev.requestId}
                onClick={() => setSelectedRequestId(ev.requestId)}
                className={`p-4 rounded-xl border transition-all cursor-pointer shadow-xs space-y-2 ${
                  selectedRequestId === ev.requestId
                    ? "border-[#3758F9] dark:border-[#538BFF] bg-blue-50/60 dark:bg-[#142136] ring-2 ring-blue-200 dark:ring-[#538BFF]/25"
                    : "border-[#E5E7EB] dark:border-[#26364C] bg-white dark:bg-[#101A2B] hover:border-blue-200 dark:hover:border-[#324763] hover:bg-[#F8FAFC] dark:hover:bg-[#142136]"
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono font-semibold text-xs text-[#111827] dark:text-[#538BFF]">
                    {ev.fdrNumber}
                  </span>
                  {renderReadinessBadge(ev.readinessState)}
                </div>

                <p className="text-xs font-semibold text-[#111827] dark:text-[#F0F5FF] truncate">
                  {ev.institutionName}
                </p>

                <div className="flex items-center justify-between text-[11px] text-[#6B7280] dark:text-[#A5B5CA] pt-1.5 border-t border-[#F3F4F6] dark:border-[#26364C]">
                  <span className="tabular-nums font-medium">Amount: {formatCurrency(ev.requestedAmount)}</span>
                  <span>{ev.currentStatus.replace(/_/g, " ")}</span>
                </div>
              </div>
            ))}
          </div>

          {/* 3. DETAILED READINESS DOSSIER */}
          {selectedEvaluation && (
            <div className="lg:col-span-2 space-y-5">
              <div className="bg-white dark:bg-[#101A2B] border border-[#E5E7EB] dark:border-[#26364C] rounded-xl p-5 shadow-xs space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-[#E5E7EB] dark:border-[#26364C] pb-3.5">
                  <div>
                    <span className="text-[10px] font-semibold tracking-wider text-[#6B7280] dark:text-[#91A4BE] uppercase">
                      Statutory Release Dossier #{selectedEvaluation.requestId}
                    </span>
                    <h2 className="text-base font-semibold text-[#111827] dark:text-[#F0F5FF] mt-0.5">
                      <span className="font-mono text-[#3758F9] dark:text-[#538BFF]">{selectedEvaluation.fdrNumber}</span> — {selectedEvaluation.institutionName}
                    </h2>
                  </div>

                  <div className="text-right">
                    <span className="text-xl font-semibold text-[#3758F9] dark:text-[#F0F5FF] block tabular-nums">
                      {formatCurrency(selectedEvaluation.requestedAmount)}
                    </span>
                    <span className="text-[11px] text-[#6B7280] dark:text-[#91A4BE] tabular-nums">
                      Submitted: {formatDate(selectedEvaluation.submissionDate)}
                    </span>
                  </div>
                </div>

                {/* Status Bar */}
                <div className="flex items-center justify-between p-3.5 rounded-xl bg-[#F8FAFC] dark:bg-[#0B1423] border border-[#E5E7EB] dark:border-[#26364C] text-xs">
                  <div>
                    <span className="text-[#6B7280] dark:text-[#91A4BE] text-[10px] uppercase font-semibold tracking-wider block">
                      Current Workflow State
                    </span>
                    <span className="font-semibold text-[#111827] dark:text-[#F0F5FF]">
                      {selectedEvaluation.currentStatus.replace(/_/g, " ")}
                    </span>
                  </div>

                  <div className="text-right">
                    <span className="text-[#6B7280] dark:text-[#91A4BE] text-[10px] uppercase font-semibold tracking-wider block mb-0.5">
                      Readiness Status
                    </span>
                    {renderReadinessBadge(selectedEvaluation.readinessState)}
                  </div>
                </div>

                {/* AI Evidence Recommendation (Strictly Advisory) */}
                <div className="p-3.5 rounded-xl border border-blue-200 dark:border-[#538BFF]/30 bg-blue-50/60 dark:bg-[#142136] text-xs space-y-1">
                  <div className="flex items-center gap-1.5 font-semibold text-[#3758F9] dark:text-[#538BFF] text-[11px]">
                    <Sparkles className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                    <span>AI Advisory Analysis (Advisory Only):</span>
                  </div>
                  <p className="text-[#1E3A8A] dark:text-[#A5B5CA] leading-relaxed">
                    {selectedEvaluation.aiRecommendation}
                  </p>
                </div>

                {/* 5-State Requirements Checklist */}
                <div className="space-y-3">
                  <h4 className="text-xs font-semibold uppercase tracking-wider text-[#6B7280] dark:text-[#91A4BE]">
                    Statutory Release Requirements Checklist
                  </h4>

                  <div className="space-y-2">
                    {selectedEvaluation.requirements.map((req) => (
                      <div
                        key={req.key}
                        className={`p-3 rounded-xl border flex items-start justify-between gap-3 text-xs ${
                          req.status === "MET"
                            ? "border-emerald-200 dark:border-[#36C995]/30 bg-emerald-50/60 dark:bg-[#0F2421]"
                            : req.status === "BLOCKED"
                            ? "border-rose-200 dark:border-[#E87982]/30 bg-rose-50/60 dark:bg-[#1E1418]"
                            : "border-amber-200 dark:border-[#E8B45A]/30 bg-amber-50/60 dark:bg-[#151821]"
                        }`}
                      >
                        <div className="space-y-0.5">
                          <div className="flex items-center gap-2">
                            <span
                              className={`inline-flex items-center ${
                                req.status === "MET"
                                  ? "text-emerald-700 dark:text-[#36C995]"
                                  : req.status === "BLOCKED"
                                  ? "text-rose-700 dark:text-[#E87982]"
                                  : "text-amber-700 dark:text-[#E8B45A]"
                              }`}
                            >
                              {req.status === "MET" ? (
                                <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                              ) : req.status === "BLOCKED" ? (
                                <XCircle className="w-3.5 h-3.5" aria-hidden="true" />
                              ) : (
                                <AlertTriangle className="w-3.5 h-3.5" aria-hidden="true" />
                              )}
                            </span>
                            <span className="font-semibold text-[#111827] dark:text-[#F0F5FF]">
                              {req.title}
                            </span>
                          </div>
                          <p className="text-[#4B5563] dark:text-[#A5B5CA] text-[11px]">
                            {req.explanation}
                          </p>
                        </div>

                        <span
                          className={`text-[10px] font-semibold px-2 py-0.5 rounded-md shrink-0 ${
                            req.status === "MET"
                              ? "bg-emerald-100 dark:bg-[#0B1423] text-emerald-800 dark:text-[#36C995] border border-emerald-300 dark:border-[#36C995]/40"
                              : req.status === "BLOCKED"
                              ? "bg-rose-100 dark:bg-[#0B1423] text-rose-800 dark:text-[#E87982] border border-rose-300 dark:border-[#E87982]/40"
                              : "bg-amber-100 dark:bg-[#0B1423] text-amber-800 dark:text-[#E8B45A] border border-amber-300 dark:border-[#E8B45A]/40"
                          }`}
                        >
                          {req.status}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>

                {/* Blocked Dependencies Alert */}
                {selectedEvaluation.blockedDependencies.length > 0 && (
                  <div className="p-3.5 rounded-xl border border-rose-200 dark:border-[#E87982]/30 bg-rose-50/80 dark:bg-[#1E1418] text-xs text-rose-950 dark:text-[#E87982] space-y-1">
                    <span className="font-semibold text-[11px] text-rose-700 dark:text-[#E87982] block">
                      ⛔ BLOCKING CONDITIONS DETECTED:
                    </span>
                    <ul className="list-disc pl-4 space-y-0.5 text-rose-900 dark:text-[#F0A0A8]">
                      {selectedEvaluation.blockedDependencies.map((b, idx) => (
                        <li key={idx}>{b}</li>
                      ))}
                    </ul>
                  </div>
                )}

                {/* Workflow Actions Bar */}
                <div className="pt-4 border-t border-[#E5E7EB] dark:border-[#26364C] flex items-center justify-between flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => onOpenWorkbench(selectedEvaluation.fdrId)}
                    className="px-3.5 py-1.5 text-xs font-semibold rounded-lg border border-[#E5E7EB] dark:border-[#26364C] bg-[#F8FAFC] dark:bg-[#142136] hover:bg-[#F3F4F6] dark:hover:bg-[#192842] text-[#111827] dark:text-[#F0F5FF] transition-colors cursor-pointer"
                  >
                    Open Forensic Workbench
                  </button>

                  <div className="flex items-center gap-2 flex-wrap">
                    {/* Render Allowed Transitions */}
                    {selectedEvaluation.allowedTransitions.map((target) => (
                      <button
                        key={target}
                        type="button"
                        onClick={() => handleOpenTransition(target)}
                        className={`px-3.5 py-1.5 text-xs font-semibold rounded-lg cursor-pointer transition-colors shadow-xs ${
                          target === "APPROVED"
                            ? "bg-emerald-600 dark:bg-[#36C995] hover:bg-emerald-700 dark:hover:bg-[#49d9a6] text-white dark:text-[#080E1B]"
                            : target === "REJECTED"
                            ? "bg-rose-600 dark:bg-[#E87982] hover:bg-rose-700 dark:hover:bg-[#ef8d95] text-white dark:text-[#080E1B]"
                            : target === "DISBURSED"
                            ? "bg-[#2F68E8] hover:bg-[#4178F6] text-white"
                            : "bg-white dark:bg-[#142136] hover:bg-[#F8FAFC] dark:hover:bg-[#192842] text-[#111827] dark:text-[#F0F5FF] border border-[#E5E7EB] dark:border-[#26364C]"
                        }`}
                      >
                        {target === "UNDER_SCRUTINY"
                          ? "Initiate Scrutiny"
                          : target === "COMMITTEE_REVIEW"
                          ? "Forward to Committee"
                          : target === "APPROVED"
                          ? "Authorize Approval"
                          : target === "DISBURSED"
                          ? "Confirm Disbursement"
                          : "Reject Petition"}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* 4. WORKFLOW TRANSITION MODAL */}
      <Dialog
        isOpen={transitionModal.isOpen}
        onClose={() =>
          setTransitionModal({
            isOpen: false,
            targetStatus: "UNDER_SCRUTINY",
            remarks: "",
            committeeException: false,
            committeeReference: "",
            committeeExceptionJustification: "",
            isSubmitting: false,
          })
        }
        title={`Confirm Workflow Transition: ${transitionModal.targetStatus.replace(/_/g, " ")}`}
        description={`Executing statutory state transition for FDR #${selectedEvaluation?.fdrNumber || "N/A"}.`}
        maxWidth="md"
      >
        <form onSubmit={handleTransitionSubmit} className="space-y-4">
          <div>
            <label
              htmlFor="release-transition-remarks"
              className="block text-xs font-semibold text-[#374151] dark:text-[#A5B5CA] mb-1.5"
            >
              Official Decision Remarks / Justification:
            </label>
            <textarea
              id="release-transition-remarks"
              rows={3}
              required={transitionModal.targetStatus === "REJECTED"}
              value={transitionModal.remarks}
              onChange={(e) =>
                setTransitionModal((prev) => ({ ...prev, remarks: e.target.value }))
              }
              placeholder={
                transitionModal.targetStatus === "REJECTED"
                  ? "Mandatory legal reason for rejecting refund petition (e.g. 'Premature release petition; 8-year lock-in tenure incomplete')."
                  : "Optional committee observations or scrutiny clearance reference."
              }
              className="w-full px-3 py-2 text-xs rounded-lg border border-[#E5E7EB] dark:border-[#26364C] bg-[#F8FAFC] dark:bg-[#0B1423] text-[#111827] dark:text-[#F0F5FF] focus:outline-none focus:border-[#3758F9] dark:focus:border-[#538BFF] focus:bg-white dark:focus:bg-[#0B1423]"
            />
          </div>

          {transitionModal.targetStatus === "APPROVED" && (
            <div className="p-3 rounded-xl border border-amber-200 dark:border-[#E8B45A]/30 bg-amber-50/50 dark:bg-[#151821] space-y-2.5 text-xs">
              <label className="flex items-start gap-2 cursor-pointer text-amber-950 dark:text-[#E8B45A] font-semibold">
                <input
                  type="checkbox"
                  checked={transitionModal.committeeException}
                  onChange={(e) =>
                    setTransitionModal((prev) => ({
                      ...prev,
                      committeeException: e.target.checked,
                    }))
                  }
                  className="mt-0.5 rounded border-amber-300 dark:border-[#26364C]"
                />
                <span>
                  Apply Formal Committee Governance Exception (only if approver also conducted scrutiny)
                </span>
              </label>

              {transitionModal.committeeException && (
                <div className="space-y-2 pt-1">
                  <div>
                    <label
                      htmlFor="release-committee-ref"
                      className="block text-[11px] font-medium text-[#374151] dark:text-[#A5B5CA] mb-1"
                    >
                      Committee Resolution / Minute Reference:
                    </label>
                    <input
                      id="release-committee-ref"
                      type="text"
                      required
                      value={transitionModal.committeeReference}
                      onChange={(e) =>
                        setTransitionModal((prev) => ({
                          ...prev,
                          committeeReference: e.target.value,
                        }))
                      }
                      placeholder="e.g. AICTE-FC-2026-12-R08"
                      className="w-full px-3 py-1.5 text-xs rounded-lg border border-[#E5E7EB] dark:border-[#26364C] bg-white dark:bg-[#0B1423] text-[#111827] dark:text-[#F0F5FF] font-mono"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="release-committee-justification"
                      className="block text-[11px] font-medium text-[#374151] dark:text-[#A5B5CA] mb-1"
                    >
                      Exception Governance Justification (&ge; 20 chars):
                    </label>
                    <textarea
                      id="release-committee-justification"
                      rows={2}
                      required
                      value={transitionModal.committeeExceptionJustification}
                      onChange={(e) =>
                        setTransitionModal((prev) => ({
                          ...prev,
                          committeeExceptionJustification: e.target.value,
                        }))
                      }
                      placeholder="Explain quorum authorization for scrutinizer-approver overlap..."
                      className="w-full px-3 py-1.5 text-xs rounded-lg border border-[#E5E7EB] dark:border-[#26364C] bg-white dark:bg-[#0B1423] text-[#111827] dark:text-[#F0F5FF]"
                    />
                  </div>
                </div>
              )}
            </div>
          )}

          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() =>
                setTransitionModal({
                  isOpen: false,
                  targetStatus: "UNDER_SCRUTINY",
                  remarks: "",
                  committeeException: false,
                  committeeReference: "",
                  committeeExceptionJustification: "",
                  isSubmitting: false,
                })
              }
            >
              Cancel
            </Button>
            <Button
              type="submit"
              variant={transitionModal.targetStatus === "REJECTED" ? "danger" : "primary"}
              size="sm"
              isLoading={transitionModal.isSubmitting}
              disabled={transitionModal.isSubmitting}
            >
              Confirm Transition
            </Button>
          </DialogFooter>
        </form>
      </Dialog>
    </div>
  );
}
