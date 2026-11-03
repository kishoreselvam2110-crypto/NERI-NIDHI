"use client";

import React, { useState, useMemo } from "react";
import type {
  FdrInstrumentDto,
  DocumentDto,
  BankVerificationResponseDto,
  EvidenceDiscrepancyField,
} from "@/lib/fdr/types";
import { OCR_CONFIDENCE_STATUTORY_DISCLAIMER } from "@/lib/fdr/types";
import { compareEvidenceFields } from "@/lib/fdr/lifecycleService";
import { submitFieldCorrectionAction } from "@/lib/fdr/service";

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

  const selectedInstrument = useMemo(() => {
    return instruments.find((i) => i.id === selectedFdrId) || instruments[0];
  }, [instruments, selectedFdrId]);

  const activeDocuments = useMemo(() => {
    return documents.filter((d) => d.fdrId === selectedInstrument?.id);
  }, [documents, selectedInstrument]);

  const activeBankVerifications = useMemo(() => {
    return bankVerifications.filter((bv) => bv.fdrId === selectedInstrument?.id);
  }, [bankVerifications, selectedInstrument]);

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

  return (
    <div className="space-y-6">
      {/* 1. MANDATED REGULATORY STATUTORY DISCLAIMER */}
      <div className="p-4 rounded-xl border border-amber-200 bg-amber-50/70 text-xs text-amber-950 shadow-xs">
        <div className="flex items-start gap-3">
          <span className="text-xl text-amber-600">⚖️</span>
          <div>
            <h4 className="font-bold uppercase tracking-wider font-mono text-[11px] text-amber-900">
              Statutory Evidence Non-Authenticity Disclosures
            </h4>
            <p className="mt-1 leading-relaxed text-amber-800">
              {OCR_CONFIDENCE_STATUTORY_DISCLAIMER}
            </p>
            <p className="mt-1 text-[11px] font-mono text-amber-900 font-semibold">
              Rule 14-B AICTE Regulations: Direct bank confirmation (via SFMS or issuing branch letter) is mandatory for legal release.
            </p>
          </div>
        </div>
      </div>

      {/* 2. INSTRUMENT SELECTION & EVIDENCE OVERVIEW BAR */}
      <div className="bg-white border border-[#E5E7EB] rounded-2xl p-4 flex flex-col md:flex-row md:items-center justify-between gap-4 shadow-xs">
        <div>
          <span className="text-[10px] font-mono font-bold uppercase tracking-wider text-[#6B7280] block">
            Active Scrutiny Dossier
          </span>
          <div className="flex items-center gap-3 mt-1 flex-wrap">
            <select
              value={selectedFdrId}
              onChange={(e) => {
                setSelectedFdrId(e.target.value);
                if (onSelectInstrument) onSelectInstrument(e.target.value);
              }}
              className="px-3 py-1.5 text-xs font-mono font-bold rounded-xl border border-[#E5E7EB] bg-[#F8FAFC] text-[#111827] focus:outline-none focus:border-[#3758F9] focus:bg-white cursor-pointer"
            >
              {instruments.map((inst) => (
                <option key={inst.id} value={inst.id}>
                  {inst.fdrNumber} — {inst.institutionName} (₹{(inst.amount / 100000).toFixed(1)}L)
                </option>
              ))}
            </select>

            <span className="text-xs font-mono font-bold text-[#3758F9]">
              {selectedInstrument?.bankName} ({selectedInstrument?.ifscCode})
            </span>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => onOpenUploadModal(selectedInstrument.id)}
            className="px-3.5 py-1.5 text-xs font-mono font-bold rounded-lg border border-blue-200 text-[#3758F9] bg-blue-50 hover:bg-blue-100 transition-colors cursor-pointer shadow-xs"
          >
            + Ingest Document Scan
          </button>
        </div>
      </div>

      {/* 3. SIDE-BY-SIDE EVIDENCE COMPARISON MATRIX */}
      <div className="bg-white border border-[#E5E7EB] rounded-2xl overflow-hidden shadow-xs">
        <div className="p-4 border-b border-[#E5E7EB] flex items-center justify-between bg-[#F8FAFC]">
          <div>
            <h3 className="text-sm font-bold text-[#111827] font-mono flex items-center gap-2">
              <span className="h-2 w-2 rounded-full bg-[#3758F9]" />
              <span>Triangulated Evidence Comparison Matrix</span>
            </h3>
            <p className="text-xs text-[#6B7280] mt-0.5">
              Cross-validating Registry Values vs. OCR Extracted Text vs. Core Banking Records
            </p>
          </div>
          <span className="text-xs font-mono font-bold text-amber-800 px-2.5 py-0.5 rounded-full bg-amber-50 border border-amber-200">
            {discrepancyFields.filter((f) => f.isMismatch).length} Discrepancy Flag{discrepancyFields.filter((f) => f.isMismatch).length === 1 ? "" : "s"}
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-[#E5E7EB] bg-[#F8FAFC] text-[11px] font-mono font-semibold text-[#6B7280] uppercase tracking-wider">
                <th className="p-3 pl-4">Field Attribute</th>
                <th className="p-3">Submitted (Registry)</th>
                <th className="p-3">OCR Extracted (Scan)</th>
                <th className="p-3">Bank Verified (Gateway)</th>
                <th className="p-3">OCR Confidence</th>
                <th className="p-3">Status</th>
                <th className="p-3 pr-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#F3F4F6]">
              {discrepancyFields.map((field) => (
                <tr
                  key={field.fieldKey}
                  className={`transition-colors font-mono ${
                    field.isMismatch
                      ? "bg-rose-50/50 hover:bg-rose-50/80"
                      : "hover:bg-blue-50/40"
                  }`}
                >
                  <td className="p-3 pl-4">
                    <span className="font-bold text-[#111827] block font-sans text-xs">
                      {field.fieldLabel}
                    </span>
                    <span className="text-[10px] text-[#6B7280]">
                      {field.documentReference || "Scan Attached"}
                    </span>
                  </td>

                  {/* Submitted Value */}
                  <td className="p-3 font-semibold text-[#111827]">
                    {field.submittedValue}
                  </td>

                  {/* OCR Extracted Value */}
                  <td className="p-3">
                    {field.extractedValue ? (
                      <span
                        className={`font-semibold ${
                          field.isMismatch
                            ? "text-rose-700 underline decoration-rose-500 font-bold"
                            : "text-[#111827]"
                        }`}
                      >
                        {field.extractedValue}
                      </span>
                    ) : (
                      <span className="text-[#9CA3AF] italic">Not detected</span>
                    )}

                    {field.corrections.length > 0 && (
                      <span className="block text-[9px] text-[#3758F9] font-bold mt-0.5">
                        ✎ Corrected ({field.corrections.length}x)
                      </span>
                    )}
                  </td>

                  {/* Bank Gateway Verified Value */}
                  <td className="p-3 font-semibold text-emerald-700">
                    {field.verifiedValue || (
                      <span className="text-[#9CA3AF] italic font-normal">Pending Inquiry</span>
                    )}
                  </td>

                  {/* OCR Confidence */}
                  <td className="p-3">
                    {field.extractionConfidence != null ? (() => {
                      const confPct = Math.round(
                        field.extractionConfidence > 1
                          ? field.extractionConfidence
                          : field.extractionConfidence * 100
                      );
                      return (
                        <span
                          className={`px-2 py-0.5 rounded text-[10px] font-bold font-mono ${
                            confPct >= 90
                              ? "bg-emerald-50 text-emerald-700 border border-emerald-200"
                              : confPct >= 70
                              ? "bg-amber-50 text-amber-700 border border-amber-200"
                              : "bg-rose-50 text-rose-700 border border-rose-200"
                          }`}
                        >
                          {confPct}%
                        </span>
                      );
                    })() : (
                      <span className="text-[#9CA3AF] text-[10px]">Unrated</span>
                    )}
                  </td>

                  {/* Status Badge */}
                  <td className="p-3">
                    {field.isMismatch ? (
                      <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-rose-50 text-rose-700 border border-rose-200">
                        MISMATCH
                      </span>
                    ) : (
                      <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200">
                        MATCH
                      </span>
                    )}
                  </td>

                  {/* Reviewer Action */}
                  <td className="p-3 pr-4 text-right">
                    <button
                      type="button"
                      onClick={() => handleOpenCorrection(field)}
                      className="px-2.5 py-1 text-[11px] font-bold rounded-md bg-[#F3F4F6] border border-[#E5E7EB] text-[#3758F9] hover:bg-[#E5E7EB] transition-colors cursor-pointer"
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
      <div className="bg-white border border-[#E5E7EB] rounded-2xl p-5 space-y-4 shadow-xs">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-[#E5E7EB] pb-3">
          <div>
            <h3 className="text-sm font-bold text-[#111827] font-mono flex items-center gap-2">
              <span className="h-2 w-2 rounded-full bg-emerald-500" />
              <span>Field Correction History &amp; Immutable Audit Trail</span>
            </h3>
            <p className="text-xs text-[#6B7280] mt-0.5">
              Historical ledger of all manual officer adjustments with justification reasons
            </p>
          </div>

          <input
            type="text"
            placeholder="Search correction audit..."
            value={searchHistoryQuery}
            onChange={(e) => setSearchHistoryQuery(e.target.value)}
            className="px-3 py-1.5 text-xs font-mono rounded-lg bg-[#F8FAFC] border border-[#E5E7EB] text-[#111827] placeholder:text-[#9CA3AF] focus:outline-none focus:border-[#3758F9] focus:bg-white w-64"
          />
        </div>

        {primaryDoc?.extractedData?.corrections && primaryDoc.extractedData.corrections.length > 0 ? (
          <div className="space-y-2 text-xs font-mono">
            {primaryDoc.extractedData.corrections
              .filter(
                (c) =>
                  !searchHistoryQuery ||
                  c.fieldName.toLowerCase().includes(searchHistoryQuery.toLowerCase()) ||
                  c.justification.toLowerCase().includes(searchHistoryQuery.toLowerCase())
              )
              .map((c) => (
                <div key={c.id} className="p-3.5 rounded-xl bg-[#F8FAFC] border border-[#E5E7EB] flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div className="space-y-0.5">
                    <span className="text-[#3758F9] font-bold block">{c.fieldName}</span>
                    <p className="text-[#374151]">
                      &quot;{c.originalValue}&quot; → <strong className="text-emerald-700">&quot;{c.correctedValue}&quot;</strong>
                    </p>
                    <p className="text-[11px] text-[#6B7280] italic">Reason: {c.justification}</p>
                  </div>
                  <div className="text-right text-[10px] text-[#6B7280]">
                    <span className="font-semibold text-[#111827] block">{c.correctedByUserName} ({c.correctedByUserRole})</span>
                    <span>{new Date(c.createdAt).toLocaleDateString("en-IN")}</span>
                  </div>
                </div>
              ))}
          </div>
        ) : (
          <p className="text-xs text-[#6B7280] font-mono py-2">
            No manual corrections recorded for this document. OCR values remain authentic to engine yield.
          </p>
        )}
      </div>

      {/* Field Correction Modal */}
      {correctionModal.isOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/40 backdrop-blur-xs animate-in fade-in">
          <div className="w-full max-w-md bg-white border border-[#E5E7EB] rounded-2xl p-6 shadow-2xl space-y-4">
            <div className="border-b border-[#E5E7EB] pb-3">
              <h3 className="text-sm font-bold text-[#111827] font-mono">
                Scrutiny Correction: {correctionModal.field?.fieldLabel}
              </h3>
              <p className="text-xs text-[#6B7280] mt-0.5">
                Provide certified human correction with mandatory audit rationale.
              </p>
            </div>

            <form onSubmit={handleCorrectionSubmit} className="space-y-3 text-xs font-mono">
              <div>
                <label className="text-[#6B7280] block mb-1">Original Extraction:</label>
                <input
                  type="text"
                  disabled
                  value={correctionModal.field?.extractedValue || "Not detected"}
                  className="w-full px-3 py-1.5 rounded-lg bg-[#F3F4F6] border border-[#E5E7EB] text-[#6B7280]"
                />
              </div>

              <div>
                <label className="text-[#374151] font-bold block mb-1">Corrected Official Value:</label>
                <input
                  type="text"
                  required
                  value={correctionModal.correctedValue}
                  onChange={(e) => setCorrectionModal((p) => ({ ...p, correctedValue: e.target.value }))}
                  className="w-full px-3 py-2 rounded-lg bg-[#F8FAFC] border border-[#E5E7EB] text-[#111827] focus:outline-none focus:border-[#3758F9] focus:bg-white"
                />
              </div>

              <div>
                <label className="text-[#374151] font-bold block mb-1">
                  Justification <span className="text-rose-600">*</span> (Min 10 characters):
                </label>
                <textarea
                  rows={2}
                  required
                  value={correctionModal.justification}
                  onChange={(e) => setCorrectionModal((p) => ({ ...p, justification: e.target.value }))}
                  placeholder="Explain why the OCR reading is inaccurate and provide physical citation..."
                  className="w-full px-3 py-2 rounded-lg bg-[#F8FAFC] border border-[#E5E7EB] text-[#111827] focus:outline-none focus:border-[#3758F9] focus:bg-white"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-[#E5E7EB]">
                <button
                  type="button"
                  onClick={() => setCorrectionModal((p) => ({ ...p, isOpen: false }))}
                  className="px-3.5 py-1.5 text-xs text-[#6B7280] hover:text-[#111827] hover:bg-[#F3F4F6] rounded-lg cursor-pointer"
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
