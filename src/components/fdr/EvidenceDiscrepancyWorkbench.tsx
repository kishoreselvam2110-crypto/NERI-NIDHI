"use client";

import React, { useState, useMemo, useEffect } from "react";
import type {
  FdrInstrumentDto,
  DocumentDto,
  BankVerificationResponseDto,
  EvidenceDiscrepancyField,
} from "@/lib/fdr/types";
import { OCR_CONFIDENCE_STATUTORY_DISCLAIMER } from "@/lib/fdr/types";
import { compareEvidenceFields } from "@/lib/fdr/lifecycleCalculators";
import {
  submitFieldCorrectionAction,
  getFdrForensicDetailsAction,
} from "@/lib/fdr/service";

interface EvidenceDiscrepancyWorkbenchProps {
  instruments: FdrInstrumentDto[];
  initialFdrId?: string;
  documents: DocumentDto[];
  bankVerifications: BankVerificationResponseDto[];
  currentRole: string;
  onOpenUploadModal: (fdrId: string) => void;
  showToast: (toast: {
    title: string;
    message: string;
    type: "success" | "info" | "warning" | "error";
  }) => void;
  onSelectInstrument?: (fdrId: string) => void;
}

export function EvidenceDiscrepancyWorkbench({
  instruments,
  initialFdrId,
  documents,
  bankVerifications,
  currentRole,
  onOpenUploadModal,
  showToast,
  onSelectInstrument,
}: EvidenceDiscrepancyWorkbenchProps) {
  const [selectedFdrId, setSelectedFdrId] = useState<string>(
    initialFdrId || instruments[0]?.id || ""
  );
  const [searchHistoryQuery, setSearchHistoryQuery] = useState("");
  const [fetchedDocs, setFetchedDocs] = useState<DocumentDto[]>([]);
  const [fetchedVerifications, setFetchedVerifications] = useState<BankVerificationResponseDto[]>([]);
  const [isLoadingDetails, setIsLoadingDetails] = useState<boolean>(false);
  const [detailsError, setDetailsError] = useState<string | null>(null);

  useEffect(() => {
    if (!selectedFdrId && instruments.length > 0) {
      setSelectedFdrId(instruments[0].id);
      return;
    }
    if (!selectedFdrId) {
      setFetchedDocs([]);
      setFetchedVerifications([]);
      setIsLoadingDetails(false);
      return;
    }

    let cancelled = false;
    setIsLoadingDetails(true);
    setDetailsError(null);
    getFdrForensicDetailsAction(selectedFdrId)
      .then((res) => {
        if (cancelled) return;
        setFetchedDocs(res.documents || []);
        setFetchedVerifications(res.bankVerifications || []);
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        setFetchedDocs([]);
        setFetchedVerifications([]);
        setDetailsError(err instanceof Error ? err.message : "Failed to load persisted forensic evidence.");
      })
      .finally(() => {
        if (!cancelled) setIsLoadingDetails(false);
      });

    return () => {
      cancelled = true;
    };
  }, [selectedFdrId, instruments]);

  const selectedInstrument = useMemo(() => {
    return instruments.find((i) => i.id === selectedFdrId) || instruments[0];
  }, [instruments, selectedFdrId]);

  const activeDocuments = useMemo(() => {
    if (!selectedInstrument) return [];
    const byId = new Map<string, DocumentDto>();
    for (const d of fetchedDocs) {
      if (d.fdrId === selectedInstrument.id) byId.set(d.id, d);
    }
    for (const d of documents) {
      if (d.fdrId === selectedInstrument.id) byId.set(d.id, d);
    }
    return Array.from(byId.values());
  }, [documents, fetchedDocs, selectedInstrument]);

  const activeBankVerifications = useMemo(() => {
    if (!selectedInstrument) return [];
    const byId = new Map<string, BankVerificationResponseDto>();
    for (const bv of fetchedVerifications) {
      if (bv.fdrId === selectedInstrument.id) byId.set(bv.correlationId || bv.fdrId, bv);
    }
    for (const bv of bankVerifications) {
      if (bv.fdrId === selectedInstrument.id) byId.set(bv.correlationId || bv.fdrId, bv);
    }
    return Array.from(byId.values());
  }, [bankVerifications, fetchedVerifications, selectedInstrument]);

  const primaryDoc = activeDocuments[0] || null;
  const latestBankVerification = activeBankVerifications[0] || null;

  // Compute the 5 evidence comparison fields
  const discrepancyFields: EvidenceDiscrepancyField[] = useMemo(() => {
    if (!selectedInstrument) return [];
    return compareEvidenceFields(selectedInstrument, primaryDoc, latestBankVerification);
  }, [selectedInstrument, primaryDoc, latestBankVerification]);

  // Correction Modal State
  const [correctionModal, setCorrectionModal] = useState<{
    isOpen: boolean;
    field: EvidenceDiscrepancyField | null;
    correctedValue: string;
    justification: string;
    isSubmitting: boolean;
  }>({
    isOpen: false,
    field: null,
    correctedValue: "",
    justification: "",
    isSubmitting: false,
  });

  const handleOpenCorrection = (field: EvidenceDiscrepancyField) => {
    setCorrectionModal({
      isOpen: true,
      field,
      correctedValue: field.extractedValue || field.submittedValue,
      justification: "",
      isSubmitting: false,
    });
  };

  const handleCorrectionSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!correctionModal.field || !primaryDoc?.extractedData?.id) {
      showToast({
        title: "Correction Unavailable",
        message: "No active extraction record is linked to this document scan.",
        type: "error",
      });
      return;
    }

    if (correctionModal.justification.trim().length < 10) {
      showToast({
        title: "Justification Required",
        message: "A mandatory regulatory explanation (minimum 10 characters) is required to correct OCR readings.",
        type: "error",
      });
      return;
    }

    setCorrectionModal((prev) => ({ ...prev, isSubmitting: true }));
    try {
      await submitFieldCorrectionAction({
        extractionId: primaryDoc.extractedData.id,
        fdrId: selectedInstrument.id,
        institutionId: selectedInstrument.institutionId,
        fieldName: correctionModal.field.fieldKey,
        correctedValue: correctionModal.correctedValue,
        justification: correctionModal.justification,
        officerId: "usr-officer-01",
        officerName: "Dr. R. Ramanathan",
        officerRole: currentRole || "Regulatory Scrutiny Officer",
      });

      showToast({
        title: "Field Correction Recorded",
        message: `Value for '${correctionModal.field.fieldLabel}' corrected and logged in audit ledger. Original value preserved.`,
        type: "success",
      });

      setCorrectionModal({
        isOpen: false,
        field: null,
        correctedValue: "",
        justification: "",
        isSubmitting: false,
      });
    } catch (err: unknown) {
      const error = err as Error;
      setCorrectionModal((prev) => ({ ...prev, isSubmitting: false }));
      showToast({
        title: "Correction Failed",
        message: error.message,
        type: "error",
      });
    }
  };

  if (!selectedInstrument) {
    return (
      <div className="p-12 text-center rounded-2xl border-2 border-dashed border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/90 text-xs font-mono text-slate-600 dark:text-slate-300 space-y-2">
        <p className="font-bold text-sm text-slate-900 dark:text-white">No Fixed Deposit Instruments in Scope</p>
        <p>Upload or register an institutional FDR certificate to run triangulated evidence comparison.</p>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* 1. MANDATED REGULATORY STATUTORY DISCLAIMER */}
      <div className="p-4 sm:p-5 rounded-2xl border-2 border-amber-300/80 dark:border-amber-800/60 bg-gradient-to-r from-amber-500/15 via-orange-500/10 to-amber-500/5 dark:from-amber-950/30 dark:via-slate-900 dark:to-amber-950/15 text-xs text-amber-950 dark:text-amber-300 shadow-sm transition-colors">
        <div className="flex items-start gap-3.5">
          <span className="text-2xl text-amber-600 dark:text-amber-400 shrink-0">⚖️</span>
          <div>
            <h4 className="font-extrabold uppercase tracking-wider font-mono text-xs text-amber-950 dark:text-amber-300 flex items-center gap-2">
              <span className="w-2 h-2 rounded-full bg-amber-500 shadow-xs shadow-amber-500 animate-pulse" />
              <span>Statutory Evidence Non-Authenticity Disclosures</span>
            </h4>
            <p className="mt-1 leading-relaxed text-amber-900 dark:text-amber-400 font-medium">
              {OCR_CONFIDENCE_STATUTORY_DISCLAIMER}
            </p>
            <p className="mt-1.5 text-[11px] font-mono text-amber-950 dark:text-amber-300 font-bold bg-amber-100/70 dark:bg-amber-950/60 p-2 rounded-xl border border-amber-200 dark:border-amber-800/60">
              Rule 14-B AICTE Regulations: Direct bank confirmation (via SFMS or issuing branch letter) is mandatory for legal release.
            </p>
          </div>
        </div>
      </div>

      {/* 2. INSTRUMENT SELECTION & EVIDENCE OVERVIEW BAR */}
      <div className="bg-white dark:bg-slate-900/90 border-2 border-slate-200/80 dark:border-slate-800 rounded-2xl p-4 sm:p-5 flex flex-col md:flex-row md:items-center justify-between gap-4 shadow-sm transition-colors">
        <div>
          <span className="text-[10px] font-mono font-extrabold uppercase tracking-wider text-slate-500 dark:text-slate-400 block">
            Active Scrutiny Dossier
          </span>
          <div className="flex items-center gap-3 mt-1.5 flex-wrap">
            <select
              value={selectedFdrId}
              onChange={(e) => {
                setSelectedFdrId(e.target.value);
                if (onSelectInstrument) onSelectInstrument(e.target.value);
              }}
              className="px-3.5 py-2 text-xs font-mono font-bold rounded-xl border-2 border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white focus:outline-none focus:border-[#3758F9] focus:ring-3 focus:ring-blue-500/10 cursor-pointer shadow-2xs hover:border-slate-300 dark:hover:border-slate-600 transition-colors"
            >
              {instruments.map((inst) => (
                <option key={inst.id} value={inst.id}>
                  {inst.fdrNumber} — {inst.institutionName} (₹{(inst.amount / 100000).toFixed(1)}L)
                </option>
              ))}
            </select>

            <span className="text-xs font-mono font-extrabold text-[#3758F9] dark:text-blue-400 bg-gradient-to-r from-blue-50 to-indigo-50 dark:from-blue-950/40 dark:to-indigo-950/40 px-3 py-1 rounded-lg border border-blue-200 dark:border-blue-700/60 shadow-2xs">
              {selectedInstrument?.bankName} ({selectedInstrument?.ifscCode})
            </span>
          </div>
        </div>

        <div className="flex items-center gap-2">
          {isLoadingDetails && (
            <span className="text-[11px] font-mono text-blue-600 dark:text-blue-400">
              Loading persisted scans...
            </span>
          )}
          <button
            type="button"
            onClick={() => onOpenUploadModal(selectedInstrument.id)}
            className="px-4 py-2 text-xs font-mono font-bold rounded-xl bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-700 hover:to-indigo-700 text-white transition-all cursor-pointer shadow-xs hover:shadow-md hover:-translate-y-0.5 active:scale-95"
          >
            + Ingest Document Scan
          </button>
        </div>
      </div>

      {detailsError && (
        <div className="p-3.5 rounded-xl border border-rose-200 bg-rose-50/70 text-rose-800 text-xs font-mono">
          <strong>Evidence Load Error:</strong> {detailsError}
        </div>
      )}

      {/* 3. SIDE-BY-SIDE EVIDENCE COMPARISON MATRIX */}
      <div className="bg-white dark:bg-slate-900/90 border-2 border-slate-200/80 dark:border-slate-800 rounded-2xl overflow-hidden shadow-sm transition-colors">
        <div className="p-4 sm:p-5 border-b-2 border-slate-200 dark:border-slate-800 flex items-center justify-between bg-gradient-to-r from-slate-50 via-blue-50/20 to-slate-50 dark:from-slate-900 dark:via-slate-800/40 dark:to-slate-900">
          <div>
            <h3 className="text-sm font-extrabold text-[#111827] dark:text-white font-mono flex items-center gap-2">
              <span className="h-2.5 w-2.5 rounded-full bg-[#3758F9] shadow-xs shadow-blue-500 animate-pulse" />
              <span>Triangulated Evidence Comparison Matrix</span>
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 font-medium">
              Cross-validating Registry Values vs. OCR Extracted Text vs. Core Banking Records
            </p>
          </div>
          <span className="text-xs font-mono font-extrabold text-amber-900 dark:text-amber-300 px-3 py-1 rounded-full bg-amber-100 dark:bg-amber-950/60 border-2 border-amber-300 dark:border-amber-700 shadow-2xs">
            {discrepancyFields.filter((f) => f.isMismatch).length} Discrepancy Flag{discrepancyFields.filter((f) => f.isMismatch).length === 1 ? "" : "s"}
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b-2 border-slate-200 dark:border-slate-700 bg-gradient-to-r from-slate-100 via-blue-50/20 to-slate-100 dark:from-slate-800/90 dark:via-slate-800/60 dark:to-slate-800/90 text-[11px] font-mono font-bold text-slate-700 dark:text-slate-300 uppercase tracking-wider">
                <th className="p-3.5 pl-4">Field Attribute</th>
                <th className="p-3.5">Submitted (Registry)</th>
                <th className="p-3.5">OCR Extracted (Scan)</th>
                <th className="p-3.5">Bank Verified (Gateway)</th>
                <th className="p-3.5">OCR Confidence</th>
                <th className="p-3.5">Status</th>
                <th className="p-3.5 pr-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {discrepancyFields.map((field) => (
                <tr
                  key={field.fieldKey}
                  className={`transition-all duration-150 font-mono border-b border-slate-100 dark:border-slate-800/60 group ${
                    field.isMismatch
                      ? "bg-rose-50/60 dark:bg-rose-950/30 hover:bg-rose-100/60 dark:hover:bg-rose-950/50 border-l-4 border-l-rose-500"
                      : "hover:bg-blue-50/40 dark:hover:bg-slate-800/60 border-l-4 border-l-emerald-500"
                  }`}
                >
                  <td className="p-3.5 pl-4">
                    <span className="font-extrabold text-slate-900 dark:text-white block font-sans text-xs group-hover:text-blue-600 dark:group-hover:text-blue-400 transition-colors">
                      {field.fieldLabel}
                    </span>
                    <span className="text-[10px] text-slate-500 dark:text-slate-400 font-medium">
                      {field.documentReference || "Scan Attached"}
                    </span>
                  </td>

                  {/* Submitted Value */}
                  <td className="p-3.5 font-bold text-slate-900 dark:text-white">
                    {field.submittedValue}
                  </td>

                  {/* OCR Extracted Value */}
                  <td className="p-3.5">
                    {field.extractedValue ? (
                      <span
                        className={`font-bold ${
                          field.isMismatch
                            ? "text-rose-700 dark:text-rose-400 underline decoration-rose-500 font-black"
                            : "text-slate-900 dark:text-white"
                        }`}
                      >
                        {field.extractedValue}
                      </span>
                    ) : (
                      <span className="text-slate-400 dark:text-slate-500 italic">Not detected</span>
                    )}

                    {field.corrections.length > 0 && (
                      <span className="block text-[9px] text-[#3758F9] dark:text-blue-400 font-extrabold mt-0.5">
                        ✎ Corrected ({field.corrections.length}x)
                      </span>
                    )}
                  </td>

                  {/* Bank Gateway Verified Value */}
                  <td className="p-3.5 font-extrabold text-emerald-800 dark:text-emerald-300">
                    {field.verifiedValue || (
                      <span className="text-slate-400 dark:text-slate-500 italic font-normal">Pending Inquiry</span>
                    )}
                  </td>

                  {/* OCR Confidence */}
                  <td className="p-3.5">
                    {field.extractionConfidence != null ? (() => {
                      const confPct = Math.round(
                        field.extractionConfidence > 1
                          ? field.extractionConfidence
                          : field.extractionConfidence * 100
                      );
                      return (
                        <span
                          className={`px-2.5 py-0.5 rounded-full text-[10px] font-extrabold font-mono shadow-2xs inline-flex items-center gap-1 ${
                            confPct >= 90
                              ? "bg-emerald-100 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300 border border-emerald-300 dark:border-emerald-700"
                              : confPct >= 70
                              ? "bg-amber-100 dark:bg-amber-950/60 text-amber-900 dark:text-amber-300 border border-amber-300 dark:border-amber-700"
                              : "bg-rose-100 dark:bg-rose-950/60 text-rose-800 dark:text-rose-300 border border-rose-300 dark:border-rose-700"
                          }`}
                        >
                          <span
                            className={`w-1.5 h-1.5 rounded-full ${
                              confPct >= 90
                                ? "bg-emerald-600"
                                : confPct >= 70
                                ? "bg-amber-600"
                                : "bg-rose-600 animate-pulse"
                            }`}
                          />
                          <span>{confPct}%</span>
                        </span>
                      );
                    })() : (
                      <span className="text-slate-400 dark:text-slate-500 text-[10px]">Unrated</span>
                    )}
                  </td>

                  {/* Status Badge */}
                  <td className="p-3.5">
                    {field.isMismatch ? (
                      <span className="px-2.5 py-0.5 rounded-full text-[10px] font-black bg-rose-100 dark:bg-rose-950/60 text-rose-800 dark:text-rose-300 border border-rose-300 dark:border-rose-700 shadow-2xs flex items-center gap-1 w-fit">
                        <span className="w-1.5 h-1.5 rounded-full bg-rose-600 animate-pulse" />
                        MISMATCH
                      </span>
                    ) : (
                      <span className="px-2.5 py-0.5 rounded-full text-[10px] font-black bg-emerald-100 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300 border border-emerald-300 dark:border-emerald-700 shadow-2xs flex items-center gap-1 w-fit">
                        <span className="w-1.5 h-1.5 rounded-full bg-emerald-600" />
                        MATCH
                      </span>
                    )}
                  </td>

                  {/* Reviewer Action */}
                  <td className="p-3.5 pr-4 text-right">
                    <button
                      type="button"
                      onClick={() => handleOpenCorrection(field)}
                      className="px-3 py-1.5 text-[11px] font-bold rounded-xl bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-700 hover:to-indigo-700 text-white shadow-2xs hover:shadow-md transition-all cursor-pointer active:scale-95"
                    >
                      Correct ✎
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* 4. SEARCHABLE CORRECTION AUDIT TRAIL */}
      <div className="bg-white dark:bg-slate-900/90 border-2 border-slate-200/80 dark:border-slate-800 rounded-2xl p-5 sm:p-6 space-y-4 shadow-sm transition-colors">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-100 dark:border-slate-800 pb-3">
          <div>
            <h3 className="text-sm font-extrabold text-[#111827] dark:text-white font-mono flex items-center gap-2">
              <span className="h-2.5 w-2.5 rounded-full bg-emerald-500 shadow-xs shadow-emerald-500 animate-pulse" />
              <span>Field Correction History &amp; Immutable Audit Trail</span>
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 font-medium mt-0.5">
              Historical ledger of all manual officer adjustments with justification reasons
            </p>
          </div>

          <input
            type="text"
            placeholder="Search correction audit..."
            value={searchHistoryQuery}
            onChange={(e) => setSearchHistoryQuery(e.target.value)}
            className="px-3.5 py-2 text-xs font-mono rounded-xl bg-slate-50 dark:bg-slate-800 border-2 border-slate-200 dark:border-slate-700 text-[#111827] dark:text-white placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:border-[#3758F9] focus:bg-white dark:focus:bg-slate-800 focus:ring-3 focus:ring-blue-500/10 shadow-2xs w-64 transition-all font-medium"
          />
        </div>

        {primaryDoc?.extractedData?.corrections && primaryDoc.extractedData.corrections.length > 0 ? (
          <div className="space-y-2.5 text-xs font-mono">
            {primaryDoc.extractedData.corrections
              .filter(
                (c) =>
                  !searchHistoryQuery ||
                  c.fieldName.toLowerCase().includes(searchHistoryQuery.toLowerCase()) ||
                  c.justification.toLowerCase().includes(searchHistoryQuery.toLowerCase())
              )
              .map((c) => (
                <div key={c.id} className="p-4 rounded-xl bg-gradient-to-r from-slate-50 to-blue-50/20 dark:from-slate-800/80 dark:to-blue-950/30 border-2 border-slate-100 dark:border-slate-700/60 hover:border-blue-200 dark:hover:border-blue-500 hover:shadow-2xs transition-all flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 shadow-2xs">
                  <div className="space-y-1">
                    <span className="text-[#3758F9] dark:text-blue-400 font-black block text-xs">{c.fieldName}</span>
                    <p className="text-slate-700 dark:text-slate-200 font-medium">
                      &quot;{c.originalValue}&quot; → <strong className="text-emerald-800 dark:text-emerald-300 font-black">&quot;{c.correctedValue}&quot;</strong>
                    </p>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 italic font-sans font-medium">Reason: {c.justification}</p>
                  </div>
                  <div className="text-right text-[10px] text-slate-500 dark:text-slate-400 font-medium">
                    <span className="font-bold text-slate-900 dark:text-white block">{c.correctedByUserName} ({c.correctedByUserRole})</span>
                    <span>{new Date(c.createdAt).toLocaleDateString("en-IN")}</span>
                  </div>
                </div>
              ))}
          </div>
        ) : (
          <p className="text-xs text-slate-400 dark:text-slate-500 font-mono py-2">
            No manual corrections recorded for this document. OCR values remain authentic to engine yield.
          </p>
        )}
      </div>

      {/* Field Correction Modal */}
      {correctionModal.isOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs animate-in fade-in">
          <div className="w-full max-w-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 shadow-2xl space-y-4">
            <div className="border-b border-slate-200 dark:border-slate-800 pb-3">
              <h3 className="text-sm font-bold text-slate-900 dark:text-white font-mono">
                Scrutiny Correction: {correctionModal.field?.fieldLabel}
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Provide certified human correction with mandatory audit rationale.
              </p>
            </div>

            <form onSubmit={handleCorrectionSubmit} className="space-y-3 text-xs font-mono">
              <div>
                <label className="text-slate-500 dark:text-slate-400 block mb-1">Original Extraction:</label>
                <input
                  type="text"
                  disabled
                  value={correctionModal.field?.extractedValue || "Not detected"}
                  className="w-full px-3 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-500 dark:text-slate-400"
                />
              </div>

              <div>
                <label className="text-slate-700 dark:text-slate-300 font-bold block mb-1">Corrected Official Value:</label>
                <input
                  type="text"
                  required
                  value={correctionModal.correctedValue}
                  onChange={(e) => setCorrectionModal((p) => ({ ...p, correctedValue: e.target.value }))}
                  className="w-full px-3 py-2 rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white focus:outline-none focus:border-[#3758F9] focus:bg-white dark:focus:bg-slate-800"
                />
              </div>

              <div>
                <label className="text-slate-700 dark:text-slate-300 font-bold block mb-1">
                  Justification <span className="text-rose-600">*</span> (Min 10 characters):
                </label>
                <textarea
                  rows={2}
                  required
                  value={correctionModal.justification}
                  onChange={(e) => setCorrectionModal((p) => ({ ...p, justification: e.target.value }))}
                  placeholder="Explain why the OCR reading is inaccurate and provide physical citation..."
                  className="w-full px-3 py-2 rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white focus:outline-none focus:border-[#3758F9] focus:bg-white dark:focus:bg-slate-800"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-200 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => setCorrectionModal((p) => ({ ...p, isOpen: false }))}
                  className="px-3.5 py-1.5 text-xs text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={correctionModal.isSubmitting}
                  className="px-4 py-1.5 text-xs font-mono font-bold rounded-lg bg-[#3758F9] text-white hover:bg-[#2B44C9] disabled:opacity-50 cursor-pointer shadow-xs"
                >
                  {correctionModal.isSubmitting ? "Committing..." : "Commit To Audit Ledger"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
