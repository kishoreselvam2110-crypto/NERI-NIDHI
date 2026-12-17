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
      <div className="p-12 text-center rounded-xl border border-dashed border-slate-200 dark:border-[#26364C] bg-slate-50/70 dark:bg-[#0B1423] text-xs font-sans text-slate-600 dark:text-[#A5B5CA] space-y-2">
        <p className="font-semibold text-sm text-slate-900 dark:text-[#F0F5FF]">No Fixed Deposit Instruments in Scope</p>
        <p>Upload or register an institutional FDR certificate to run triangulated evidence comparison.</p>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* 1. MANDATED REGULATORY STATUTORY DISCLAIMER */}
      <div className="px-4 py-3.5 rounded-xl border border-amber-300/80 dark:border-[#E8B45A]/35 bg-amber-50/90 dark:bg-[#151821] text-xs text-amber-950 dark:text-[#F0F5FF] transition-colors">
        <div className="flex items-start gap-3">
          <span className="text-lg text-amber-600 dark:text-[#E8B45A] shrink-0 mt-0.5">§</span>
          <div>
            <h4 className="font-semibold uppercase tracking-wider font-sans text-[11px] text-amber-950 dark:text-[#E8B45A] flex items-center gap-2">
              <span className="w-1.5 h-1.5 rounded-full bg-amber-500 dark:bg-[#E8B45A]" />
              <span>Statutory Evidence Non-Authenticity Disclosures</span>
            </h4>
            <p className="mt-1 leading-relaxed text-amber-900 dark:text-[#A5B5CA]">
              {OCR_CONFIDENCE_STATUTORY_DISCLAIMER}
            </p>
            <p className="mt-2 text-[11px] font-sans text-amber-950 dark:text-[#F0F5FF] font-medium bg-amber-100/70 dark:bg-[#0B1423] p-2.5 rounded-lg border border-amber-200 dark:border-[#E8B45A]/25">
              Rule 14-B AICTE Regulations: Direct bank confirmation (via SFMS or issuing branch letter) is mandatory for legal release.
            </p>
          </div>
        </div>
      </div>

      {/* 2. INSTRUMENT SELECTION & EVIDENCE OVERVIEW BAR */}
      <div className="bg-white dark:bg-[#101A2B] border border-slate-200 dark:border-[#26364C] rounded-xl p-4 sm:p-5 flex flex-col md:flex-row md:items-center justify-between gap-4 transition-colors">
        <div>
          <span className="text-[11px] font-sans font-semibold uppercase tracking-wider text-slate-500 dark:text-[#91A4BE] block">
            Active Scrutiny Dossier
          </span>
          <div className="flex items-center gap-3 mt-1.5 flex-wrap">
            <select
              value={selectedFdrId}
              onChange={(e) => {
                setSelectedFdrId(e.target.value);
                if (onSelectInstrument) onSelectInstrument(e.target.value);
              }}
              className="px-3 py-2 text-xs font-sans font-semibold rounded-lg border border-slate-200 dark:border-[#26364C] bg-white dark:bg-[#0B1423] text-slate-900 dark:text-[#F0F5FF] focus:outline-none focus:border-[#538BFF] focus:ring-2 focus:ring-[#538BFF]/20 cursor-pointer transition-colors"
            >
              {instruments.map((inst) => (
                <option key={inst.id} value={inst.id} className="dark:bg-[#101A2B]">
                  {inst.fdrNumber} — {inst.institutionName} (₹{(inst.amount / 100000).toFixed(1)}L)
                </option>
              ))}
            </select>

            <span className="text-xs font-mono font-semibold text-[#3758F9] dark:text-[#8FB4FF] bg-blue-50 dark:bg-[#538BFF]/14 px-3 py-1.5 rounded-lg border border-blue-200 dark:border-[#538BFF]/30">
              {selectedInstrument?.bankName} ({selectedInstrument?.ifscCode})
            </span>
          </div>
        </div>

        <div className="flex items-center gap-2">
          {isLoadingDetails && (
            <span className="text-[11px] font-sans text-blue-600 dark:text-[#538BFF]">
              Loading persisted scans...
            </span>
          )}
          <button
            type="button"
            onClick={() => onOpenUploadModal(selectedInstrument.id)}
            className="px-3.5 py-2 text-xs font-sans font-semibold rounded-lg bg-[#3758F9] dark:bg-[#2F68E8] hover:bg-[#2B44C9] dark:hover:bg-[#4178F6] text-white transition-colors cursor-pointer"
          >
            + Ingest Document Scan
          </button>
        </div>
      </div>

      {detailsError && (
        <div className="p-3.5 rounded-xl border border-rose-200 dark:border-[#E87982]/40 bg-rose-50/70 dark:bg-[#1A1320] text-rose-800 dark:text-[#F29199] text-xs font-sans">
          <strong>Evidence Load Error:</strong> {detailsError}
        </div>
      )}

      {/* 3. SIDE-BY-SIDE EVIDENCE COMPARISON MATRIX */}
      <div className="bg-white dark:bg-[#101A2B] border border-slate-200 dark:border-[#26364C] rounded-xl overflow-hidden transition-colors">
        <div className="p-4 sm:p-5 border-b border-slate-200 dark:border-[#26364C] flex items-center justify-between bg-slate-50/70 dark:bg-[#0D1728] gap-3 flex-wrap">
          <div>
            <h3 className="text-sm font-bold text-[#111827] dark:text-[#F0F5FF] font-sans flex items-center gap-2">
              <span className="h-2 w-2 rounded-full bg-[#3758F9] dark:bg-[#538BFF]" />
              <span>Triangulated Evidence Comparison Matrix</span>
            </h3>
            <p className="text-xs text-slate-500 dark:text-[#A5B5CA] mt-0.5">
              Cross-validating Registry Values vs. OCR Extracted Text vs. Core Banking Records
            </p>
          </div>
          <span className="text-xs font-sans font-semibold text-amber-900 dark:text-[#E8B45A] px-2.5 py-1 rounded-md bg-amber-100 dark:bg-[#E8B45A]/14 border border-amber-300 dark:border-[#E8B45A]/30">
            {discrepancyFields.filter((f) => f.isMismatch).length} Discrepancy Flag{discrepancyFields.filter((f) => f.isMismatch).length === 1 ? "" : "s"}
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-slate-200 dark:border-[#26364C] bg-slate-100/70 dark:bg-[#0B1423] text-[11px] font-sans font-semibold text-slate-600 dark:text-[#91A4BE] uppercase tracking-wider">
                <th className="p-3.5 pl-4">Field Attribute</th>
                <th className="p-3.5">Submitted (Registry)</th>
                <th className="p-3.5">OCR Extracted (Scan)</th>
                <th className="p-3.5">Bank Verified (Gateway)</th>
                <th className="p-3.5">OCR Confidence</th>
                <th className="p-3.5">Status</th>
                <th className="p-3.5 pr-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-[#26364C]/70">
              {discrepancyFields.map((field) => (
                <tr
                  key={field.fieldKey}
                  className={`transition-colors duration-150 font-sans border-b border-slate-100 dark:border-[#26364C]/60 group ${
                    field.isMismatch
                      ? "bg-rose-50/60 dark:bg-[#1A1320] hover:bg-rose-100/60 dark:hover:bg-[#22172A] border-l-3 border-l-rose-500 dark:border-l-[#E87982]"
                      : "hover:bg-blue-50/40 dark:hover:bg-[#142136] border-l-3 border-l-emerald-500 dark:border-l-[#36C995]"
                  }`}
                >
                  <td className="p-3.5 pl-4">
                    <span className="font-semibold text-slate-900 dark:text-[#F0F5FF] block text-xs group-hover:text-blue-600 dark:group-hover:text-[#538BFF] transition-colors">
                      {field.fieldLabel}
                    </span>
                    <span className="text-[11px] text-slate-500 dark:text-[#91A4BE]">
                      {field.documentReference || "Scan Attached"}
                    </span>
                  </td>

                  {/* Submitted Value */}
                  <td className="p-3.5 font-semibold font-mono text-slate-900 dark:text-[#F0F5FF]">
                    {field.submittedValue}
                  </td>

                  {/* OCR Extracted Value */}
                  <td className="p-3.5 font-mono">
                    {field.extractedValue ? (
                      <span
                        className={`font-semibold ${
                          field.isMismatch
                            ? "text-rose-700 dark:text-[#E87982] underline decoration-rose-500"
                            : "text-slate-900 dark:text-[#F0F5FF]"
                        }`}
                      >
                        {field.extractedValue}
                      </span>
                    ) : (
                      <span className="text-slate-400 dark:text-[#91A4BE] italic font-sans">Not detected</span>
                    )}

                    {field.corrections.length > 0 && (
                      <span className="block text-[10px] font-sans text-[#3758F9] dark:text-[#538BFF] font-semibold mt-0.5">
                        ✎ Corrected ({field.corrections.length}x)
                      </span>
                    )}
                  </td>

                  {/* Bank Gateway Verified Value */}
                  <td className="p-3.5 font-semibold font-mono text-emerald-800 dark:text-[#36C995]">
                    {field.verifiedValue || (
                      <span className="text-slate-400 dark:text-[#91A4BE] italic font-sans font-normal">Pending Inquiry</span>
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
                          className={`px-2 py-0.5 rounded-md text-[11px] font-semibold font-sans inline-flex items-center gap-1.5 border ${
                            confPct >= 90
                              ? "bg-emerald-100 dark:bg-[#36C995]/14 text-emerald-800 dark:text-[#4ADBA6] border-emerald-300 dark:border-[#36C995]/30"
                              : confPct >= 70
                              ? "bg-amber-100 dark:bg-[#E8B45A]/14 text-amber-900 dark:text-[#F0C473] border-amber-300 dark:border-[#E8B45A]/30"
                              : "bg-rose-100 dark:bg-[#E87982]/14 text-rose-800 dark:text-[#F29199] border-rose-300 dark:border-[#E87982]/30"
                          }`}
                        >
                          <span
                            className={`w-1.5 h-1.5 rounded-full ${
                              confPct >= 90
                                ? "bg-emerald-600 dark:bg-[#36C995]"
                                : confPct >= 70
                                ? "bg-amber-600 dark:bg-[#E8B45A]"
                                : "bg-rose-600 dark:bg-[#E87982]"
                            }`}
                          />
                          <span>{confPct}%</span>
                        </span>
                      );
                    })() : (
                      <span className="text-slate-400 dark:text-[#91A4BE] text-[11px]">Unrated</span>
                    )}
                  </td>

                  {/* Status Badge */}
                  <td className="p-3.5">
                    {field.isMismatch ? (
                      <span className="px-2 py-0.5 rounded-md text-[10px] font-semibold bg-rose-100 dark:bg-[#E87982]/14 text-rose-800 dark:text-[#F29199] border border-rose-300 dark:border-[#E87982]/35 flex items-center gap-1.5 w-fit">
                        <span className="w-1.5 h-1.5 rounded-full bg-rose-600 dark:bg-[#E87982]" />
                        MISMATCH
                      </span>
                    ) : (
                      <span className="px-2 py-0.5 rounded-md text-[10px] font-semibold bg-emerald-100 dark:bg-[#36C995]/14 text-emerald-800 dark:text-[#4ADBA6] border border-emerald-300 dark:border-[#36C995]/35 flex items-center gap-1.5 w-fit">
                        <span className="w-1.5 h-1.5 rounded-full bg-emerald-600 dark:bg-[#36C995]" />
                        MATCH
                      </span>
                    )}
                  </td>

                  {/* Reviewer Action */}
                  <td className="p-3.5 pr-4 text-right">
                    <button
                      type="button"
                      onClick={() => handleOpenCorrection(field)}
                      className="px-3 py-1.5 text-[11px] font-semibold rounded-lg bg-[#3758F9] dark:bg-[#2F68E8] hover:bg-[#2B44C9] dark:hover:bg-[#4178F6] text-white transition-colors cursor-pointer"
                    >
                      Correct
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* 4. SEARCHABLE CORRECTION AUDIT TRAIL */}
      <div className="bg-white dark:bg-[#101A2B] border border-slate-200 dark:border-[#26364C] rounded-xl p-5 sm:p-6 space-y-4 transition-colors">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-100 dark:border-[#26364C] pb-3.5">
          <div>
            <h3 className="text-sm font-bold text-[#111827] dark:text-[#F0F5FF] font-sans flex items-center gap-2">
              <span className="h-2 w-2 rounded-full bg-emerald-500 dark:bg-[#36C995]" />
              <span>Field Correction History &amp; Immutable Audit Trail</span>
            </h3>
            <p className="text-xs text-slate-500 dark:text-[#A5B5CA] mt-0.5">
              Historical ledger of all manual officer adjustments with justification reasons
            </p>
          </div>

          <input
            type="text"
            placeholder="Search correction audit..."
            value={searchHistoryQuery}
            onChange={(e) => setSearchHistoryQuery(e.target.value)}
            className="px-3 py-2 text-xs font-sans rounded-lg bg-slate-50 dark:bg-[#0B1423] border border-slate-200 dark:border-[#26364C] text-[#111827] dark:text-[#F0F5FF] placeholder:text-slate-400 dark:placeholder:text-[#91A4BE]/70 focus:outline-none focus:border-[#538BFF] focus:ring-2 focus:ring-[#538BFF]/20 w-64 transition-all"
          />
        </div>

        {primaryDoc?.extractedData?.corrections && primaryDoc.extractedData.corrections.length > 0 ? (
          <div className="space-y-2.5 text-xs font-sans">
            {primaryDoc.extractedData.corrections
              .filter(
                (c) =>
                  !searchHistoryQuery ||
                  c.fieldName.toLowerCase().includes(searchHistoryQuery.toLowerCase()) ||
                  c.justification.toLowerCase().includes(searchHistoryQuery.toLowerCase())
              )
              .map((c) => (
                <div key={c.id} className="p-4 rounded-xl bg-slate-50 dark:bg-[#0B1423] border border-slate-200 dark:border-[#26364C] hover:border-blue-200 dark:hover:border-[#538BFF]/40 transition-all flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                  <div className="space-y-1">
                    <span className="text-[#3758F9] dark:text-[#8FB4FF] font-semibold font-mono block text-xs">{c.fieldName}</span>
                    <p className="text-slate-700 dark:text-[#F0F5FF] font-medium font-mono">
                      &quot;{c.originalValue}&quot; → <strong className="text-emerald-800 dark:text-[#36C995] font-semibold">&quot;{c.correctedValue}&quot;</strong>
                    </p>
                    <p className="text-[11px] text-slate-500 dark:text-[#A5B5CA] italic">Reason: {c.justification}</p>
                  </div>
                  <div className="text-right text-[11px] text-slate-500 dark:text-[#91A4BE]">
                    <span className="font-semibold text-slate-900 dark:text-[#F0F5FF] block">{c.correctedByUserName} ({c.correctedByUserRole})</span>
                    <span className="font-mono">{new Date(c.createdAt).toLocaleDateString("en-IN")}</span>
                  </div>
                </div>
              ))}
          </div>
        ) : (
          <p className="text-xs text-slate-400 dark:text-[#91A4BE] font-sans py-2">
            No manual corrections recorded for this document. OCR values remain authentic to engine yield.
          </p>
        )}
      </div>

      {/* Field Correction Modal */}
      {correctionModal.isOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/65 backdrop-blur-xs animate-in fade-in">
          <div className="w-full max-w-md bg-white dark:bg-[#101A2B] border border-slate-200 dark:border-[#26364C] rounded-2xl p-6 shadow-2xl space-y-4">
            <div className="border-b border-slate-200 dark:border-[#26364C] pb-3">
              <h3 className="text-sm font-bold text-slate-900 dark:text-[#F0F5FF] font-sans">
                Scrutiny Correction: {correctionModal.field?.fieldLabel}
              </h3>
              <p className="text-xs text-slate-500 dark:text-[#A5B5CA] mt-0.5">
                Provide certified human correction with mandatory audit rationale.
              </p>
            </div>

            <form onSubmit={handleCorrectionSubmit} className="space-y-3 text-xs font-sans">
              <div>
                <label className="text-slate-500 dark:text-[#91A4BE] block mb-1">Original Extraction:</label>
                <input
                  type="text"
                  disabled
                  value={correctionModal.field?.extractedValue || "Not detected"}
                  className="w-full px-3 py-1.5 rounded-lg bg-slate-100 dark:bg-[#0B1423]/70 border border-slate-200 dark:border-[#26364C] text-slate-500 dark:text-[#91A4BE] font-mono"
                />
              </div>

              <div>
                <label className="text-slate-700 dark:text-[#A5B5CA] font-medium block mb-1">Corrected Official Value:</label>
                <input
                  type="text"
                  required
                  value={correctionModal.correctedValue}
                  onChange={(e) => setCorrectionModal((p) => ({ ...p, correctedValue: e.target.value }))}
                  className="w-full px-3 py-2 rounded-lg bg-slate-50 dark:bg-[#0B1423] border border-slate-200 dark:border-[#26364C] text-slate-900 dark:text-[#F0F5FF] focus:outline-none focus:border-[#538BFF]"
                />
              </div>

              <div>
                <label className="text-slate-700 dark:text-[#A5B5CA] font-medium block mb-1">
                  Justification <span className="text-rose-600 dark:text-[#E87982]">*</span> (Min 10 characters):
                </label>
                <textarea
                  rows={2}
                  required
                  value={correctionModal.justification}
                  onChange={(e) => setCorrectionModal((p) => ({ ...p, justification: e.target.value }))}
                  placeholder="Explain why the OCR reading is inaccurate and provide physical citation..."
                  className="w-full px-3 py-2 rounded-lg bg-slate-50 dark:bg-[#0B1423] border border-slate-200 dark:border-[#26364C] text-slate-900 dark:text-[#F0F5FF] focus:outline-none focus:border-[#538BFF]"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-200 dark:border-[#26364C]">
                <button
                  type="button"
                  onClick={() => setCorrectionModal((p) => ({ ...p, isOpen: false }))}
                  className="px-3.5 py-1.5 text-xs text-slate-500 dark:text-[#A5B5CA] hover:text-slate-900 dark:hover:text-[#F0F5FF] hover:bg-slate-100 dark:hover:bg-[#142136] rounded-lg cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={correctionModal.isSubmitting}
                  className="px-4 py-1.5 text-xs font-semibold rounded-lg bg-[#3758F9] dark:bg-[#2F68E8] text-white hover:bg-[#2B44C9] dark:hover:bg-[#4178F6] disabled:opacity-50 cursor-pointer"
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
