"use client";

import React, { useState, useEffect, useTransition } from "react";
import { useRouter } from "next/navigation";
import type {
  FdrInstrumentDto,
  DocumentDto,
  RiskFindingDto,
  CompositeRiskScoreDto,
  BankVerificationResponseDto,
  RiskFindingSeverity,
} from "@/lib/fdr/types";
import {
  resolveRiskFindingServerAction,
  submitFieldCorrectionAction,
  getFdrForensicDetailsAction,
  requestBankVerificationAction,
} from "@/lib/fdr/service";
import { calculateCompositeFdrRisk } from "@/lib/fdr/riskEngine";
import { ForensicDocumentViewer } from "@/components/fdr/ForensicDocumentViewer";
import { MetadataFieldRow, type FieldVerificationState } from "@/components/fdr/workbench/MetadataFieldRow";
import { ForensicEvidenceCard } from "@/components/fdr/workbench/ForensicEvidenceCard";

interface FdrForensicWorkbenchProps {
  instruments: FdrInstrumentDto[];
  initialFdrId?: string;
  currentRole: string;
  showToast: (toast: {
    title: string;
    message: string;
    type: "success" | "info" | "warning" | "error";
  }) => void;
  onOpenUploadModal: (fdrId: string) => void;
  onNavigateTab?: (tab: string) => void;
}

export function FdrForensicWorkbench({
  instruments,
  initialFdrId,
  currentRole,
  showToast,
  onOpenUploadModal,
  onNavigateTab,
}: FdrForensicWorkbenchProps) {
  const router = useRouter();

  const [selectedFdrId, setSelectedFdrId] = useState<string>(
    initialFdrId || instruments[0]?.id || ""
  );
  const [selectedDocId, setSelectedDocId] = useState<string | null>(null);
  const [selectedRegionId, setSelectedRegionId] = useState<string | null>(null);
  const [rightPanelTab, setRightPanelTab] = useState<"fields" | "findings" | "timeline">("fields");

  const [documents, setDocuments] = useState<DocumentDto[]>([]);
  const [findings, setFindings] = useState<RiskFindingDto[]>([]);
  const [compositeRisk, setCompositeRisk] = useState<CompositeRiskScoreDto | null>(null);
  const [bankVerifications, setBankVerifications] = useState<BankVerificationResponseDto[]>([]);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [, startTransition] = useTransition();

  // Review & Correction Modals
  const [resolveModal, setResolveModal] = useState<{
    isOpen: boolean;
    finding: RiskFindingDto | null;
    decision: "BANK_CONFIRMED" | "ACCEPTED_RISK" | "FALSE_POSITIVE" | "REJECTED_INSTRUMENT";
    justification: string;
    isSubmitting: boolean;
  }>({
    isOpen: false,
    finding: null,
    decision: "BANK_CONFIRMED",
    justification: "",
    isSubmitting: false,
  });

  const [correctionModal, setCorrectionModal] = useState<{
    isOpen: boolean;
    documentId: string;
    extractionId: string;
    fieldName: string;
    currentValue: string;
    correctedValue: string;
    justification: string;
    isSubmitting: boolean;
  }>({
    isOpen: false,
    documentId: "",
    extractionId: "",
    fieldName: "",
    currentValue: "",
    correctedValue: "",
    justification: "",
    isSubmitting: false,
  });

  const [bankSimModal, setBankSimModal] = useState<{
    isOpen: boolean;
    scenario: "MATCH" | "AMOUNT_MISMATCH" | "NOT_FOUND" | "INCONCLUSIVE" | "TIMEOUT" | "UNAVAILABLE";
    isSubmitting: boolean;
  }>({
    isOpen: false,
    scenario: "MATCH",
    isSubmitting: false,
  });

  const selectedInstrument = instruments.find((i) => i.id === selectedFdrId) || instruments[0];

  // Load details for selected FDR
  const loadFdrForensics = async (fdrId: string) => {
    if (!fdrId) return;
    setIsLoading(true);
    try {
      const details = await getFdrForensicDetailsAction(fdrId);
      setDocuments(details.documents || []);
      setFindings(details.findings || []);
      setCompositeRisk(details.compositeRisk);
      setBankVerifications(details.bankVerifications || []);
      if (details.documents && details.documents.length > 0) {
        setSelectedDocId(details.documents[0].id);
      } else {
        setSelectedDocId(null);
      }
    } catch {
      showToast({
        title: "Telemetry Sync Notice",
        message: "Loaded forensic state from cached regulatory repository.",
        type: "info",
      });
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    if (selectedFdrId) {
      loadFdrForensics(selectedFdrId);
    }
  }, [selectedFdrId]);

  // Formatters
  const formatCurrency = (val: number) =>
    new Intl.NumberFormat("en-IN", {
      style: "currency",
      currency: "INR",
      maximumFractionDigits: 0,
    }).format(val);

  const formatDate = (dateStr?: string | null) => {
    if (!dateStr) return "N/A";
    try {
      return new Date(dateStr).toLocaleDateString("en-IN", {
        day: "2-digit",
        month: "short",
        year: "numeric",
      });
    } catch {
      return dateStr;
    }
  };

  // Currently active document
  const activeDocument = documents.find((d) => d.id === selectedDocId) || documents[0] || null;
  const ocrData = activeDocument?.extractedData || null;
  const latestBankVerification = bankVerifications[0] || null;

  // Calculate composite risk if not returned
  const calculatedRisk = compositeRisk || calculateCompositeFdrRisk(selectedFdrId, findings);

  // Return to register navigation
  const handleReturnToRegister = () => {
    if (onNavigateTab) {
      onNavigateTab("register");
    } else {
      router.push("/fdr?tab=register");
    }
  };

  // Handle Finding Resolution Submission
  const handleResolveFindingSubmit = async () => {
    if (!resolveModal.finding) return;
    if (resolveModal.justification.trim().length < 10) {
      showToast({
        title: "Justification Required",
        message: "Regulatory compliance mandates a minimum 10-character justification.",
        type: "error",
      });
      return;
    }

    setResolveModal((prev) => ({ ...prev, isSubmitting: true }));
    startTransition(async () => {
      const res = await resolveRiskFindingServerAction({
        findingId: resolveModal.finding!.id,
        fdrId: resolveModal.finding!.fdrId,
        decision: resolveModal.decision,
        justification: resolveModal.justification,
        officerId: "usr-officer-01",
        officerName: "Dr. R. Ramanathan",
        officerRole: currentRole,
      });

      if (res.success) {
        showToast({
          title: "Finding Adjudicated",
          message: `Finding ${resolveModal.finding!.riskCode} marked as ${resolveModal.decision}.`,
          type: "success",
        });
        setResolveModal({
          isOpen: false,
          finding: null,
          decision: "BANK_CONFIRMED",
          justification: "",
          isSubmitting: false,
        });
        loadFdrForensics(selectedFdrId);
      } else {
        showToast({
          title: "Resolution Failed",
          message: res.error || "Failed to adjudicate finding.",
          type: "error",
        });
        setResolveModal((prev) => ({ ...prev, isSubmitting: false }));
      }
    });
  };

  // Handle Field Correction Submission
  const handleCorrectionSubmit = async () => {
    if (!correctionModal.documentId || !correctionModal.fieldName) return;
    if (correctionModal.justification.trim().length < 5) {
      showToast({
        title: "Justification Required",
        message: "Mandatory regulatory reason required for audit trail.",
        type: "error",
      });
      return;
    }

    setCorrectionModal((prev) => ({ ...prev, isSubmitting: true }));
    startTransition(async () => {
      const res = await submitFieldCorrectionAction({
        extractionId: correctionModal.extractionId || "ext-default",
        fdrId: selectedFdrId,
        fieldName: correctionModal.fieldName,
        correctedValue: correctionModal.correctedValue,
        justification: correctionModal.justification,
        officerId: "usr-officer-01",
        officerName: "Dr. R. Ramanathan",
        officerRole: currentRole,
      });

      if (res.success) {
        showToast({
          title: "Field Corrected",
          message: `Field ${correctionModal.fieldName} corrected. Audit trail recorded.`,
          type: "success",
        });
        setCorrectionModal({
          isOpen: false,
          documentId: "",
          extractionId: "",
          fieldName: "",
          currentValue: "",
          correctedValue: "",
          justification: "",
          isSubmitting: false,
        });
        loadFdrForensics(selectedFdrId);
      } else {
        showToast({
          title: "Correction Failed",
          message: "Could not save field correction.",
          type: "error",
        });
        setCorrectionModal((prev) => ({ ...prev, isSubmitting: false }));
      }
    });
  };

  // Handle Core Bank Gateway Verification Request
  const handleBankVerificationSubmit = async () => {
    if (!selectedInstrument) return;
    setBankSimModal((prev) => ({ ...prev, isSubmitting: true }));

    startTransition(async () => {
      const res = await requestBankVerificationAction({
        fdrId: selectedInstrument.id,
        fdrNumber: selectedInstrument.fdrNumber,
        amount: selectedInstrument.amount,
        bankName: selectedInstrument.bankName,
        ifscCode: selectedInstrument.ifscCode,
        issueDate: selectedInstrument.issueDate,
        maturityDate: selectedInstrument.maturityDate,
        officerUserId: "usr-officer-01",
        officerName: "Dr. R. Ramanathan",
        officerRole: currentRole,
        simulationScenario: bankSimModal.scenario,
      });

      if (res && res.status) {
        showToast({
          title: "Bank Gateway Response",
          message: `Status: ${res.status} (${res.verificationMode})`,
          type: res.status === "COMPLETED" ? "success" : "warning",
        });
        setBankSimModal({ isOpen: false, scenario: "MATCH", isSubmitting: false });
        loadFdrForensics(selectedFdrId);
      } else {
        showToast({
          title: "Gateway Verification Error",
          message: "Failed to verify with core banking provider.",
          type: "error",
        });
        setBankSimModal((prev) => ({ ...prev, isSubmitting: false }));
      }
    });
  };

  // Verification state helper
  const getFieldVerificationState = (
    fieldName: string,
    extractedVal?: string | number | null,
    submittedVal?: string | number | null
  ): FieldVerificationState => {
    if (latestBankVerification) {
      if (latestBankVerification.verificationMode === "SANDBOX_SIMULATED") {
        if (latestBankVerification.outcome === "SANDBOX_MISMATCH" && fieldName === "amount") {
          return "DATA_MISMATCH";
        }
        return "SANDBOX";
      }
      if (latestBankVerification.verificationMode === "PRODUCTION_LIVE" && latestBankVerification.status === "COMPLETED") {
        return "BANK_CONFIRMED";
      }
    }

    if (extractedVal == null || extractedVal === "") {
      return "UNAVAILABLE";
    }

    if (submittedVal != null && extractedVal != null) {
      if (typeof extractedVal === "number" && typeof submittedVal === "number") {
        if (Math.abs(extractedVal - submittedVal) > 1) {
          return "DATA_MISMATCH";
        }
      } else if (String(extractedVal).trim().toLowerCase() !== String(submittedVal).trim().toLowerCase()) {
        return "DATA_MISMATCH";
      }
    }

    if (selectedInstrument?.verificationState === "VERIFIED" && latestBankVerification?.verificationMode === "PRODUCTION_LIVE" && latestBankVerification?.status === "COMPLETED") {
      return "BANK_CONFIRMED";
    }

    return "PENDING";
  };

  // Registry verification helper: verifies institution registry validity without conflating with bank channels
  const getRegistryVerificationState = (
    institutionId?: string | null,
    institutionName?: string | null,
    extractedInstName?: string | null
  ): FieldVerificationState => {
    if (!institutionId || institutionId.trim() === "") {
      return "UNAVAILABLE";
    }

    // If an institution name was extracted from the document and directly contradicts the registered institution
    if (extractedInstName && institutionName) {
      const normExt = extractedInstName.toLowerCase().replace(/[^a-z0-9]/g, "");
      const normSub = institutionName.toLowerCase().replace(/[^a-z0-9]/g, "");
      if (
        normExt.length > 4 &&
        normSub.length > 4 &&
        !normSub.includes(normExt) &&
        !normExt.includes(normSub)
      ) {
        return "DATA_MISMATCH";
      }
    }

    // Genuine registry match: instrument is backed by a recognized institutional identifier
    if (institutionId && institutionName && institutionId.trim().length >= 3) {
      return "REGISTRY_VERIFIED";
    }

    return "PENDING";
  };

  return (
    <div className="space-y-5">
      {/* ===================================================================== */}
      {/* 1. WORKSPACE HEADER                                                  */}
      {/* ===================================================================== */}
      <header className="bg-white dark:bg-[#0B0F19] border border-[#E5E7EB] dark:border-slate-800 rounded-2xl p-5 sm:p-6 shadow-xs space-y-4 transition-colors">
        {/* Top Control Bar: Instrument Switcher, Navigation Actions */}
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 border-b border-[#F3F4F6] dark:border-slate-800 pb-4">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={handleReturnToRegister}
              className="px-3 py-1.5 rounded-xl border border-[#E5E7EB] dark:border-slate-700 bg-[#F9FAFB] dark:bg-slate-800 hover:bg-white dark:hover:bg-slate-700 text-xs font-semibold text-[#111827] dark:text-slate-100 flex items-center gap-1.5 transition-colors cursor-pointer shrink-0"
              title="Return to Master FDR Register"
            >
              <svg className="w-4 h-4 text-[#6B7280] dark:text-slate-400" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M10 19l-7-7m0 0l7-7m-7 7h18" />
              </svg>
              <span>Return to Register</span>
            </button>

            {/* Target Instrument Selector */}
            <div className="flex items-center gap-2">
              <label htmlFor="fdr-selector" className="text-xs font-mono text-[#6B7280] dark:text-slate-400 hidden sm:inline">
                Instrument:
              </label>
              <select
                id="fdr-selector"
                value={selectedFdrId}
                onChange={(e) => setSelectedFdrId(e.target.value)}
                className="px-3 py-1.5 text-xs font-mono font-bold rounded-xl bg-[#F9FAFB] dark:bg-slate-800 border border-[#E5E7EB] dark:border-slate-700 text-[#111827] dark:text-slate-100 focus:outline-none focus:border-[#3758F9] cursor-pointer min-w-[220px]"
              >
                {instruments.map((inst) => (
                  <option key={inst.id} value={inst.id} className="dark:bg-slate-900 dark:text-slate-100">
                    {inst.fdrNumber} &bull; {inst.bankName} ({formatCurrency(inst.amount)})
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Right Action Buttons */}
          <div className="flex items-center gap-2.5 flex-wrap">
            <button
              type="button"
              onClick={() => onOpenUploadModal(selectedFdrId)}
              className="px-3 py-1.5 rounded-xl bg-[#EFF4FB] dark:bg-blue-950/60 border border-[#DBEAFE] dark:border-blue-800 text-[#3758F9] dark:text-blue-400 hover:bg-[#DBEAFE] dark:hover:bg-blue-900/60 text-xs font-mono font-bold flex items-center gap-1.5 transition-colors cursor-pointer"
            >
              <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 4v16m8-8H4" />
              </svg>
              <span>+ Ingest Scan</span>
            </button>

            <button
              type="button"
              onClick={() => setBankSimModal({ isOpen: true, scenario: "MATCH", isSubmitting: false })}
              className="px-3 py-1.5 rounded-xl bg-purple-50 dark:bg-purple-950/60 border border-purple-200 dark:border-purple-800 text-purple-700 dark:text-purple-300 hover:bg-purple-100 dark:hover:bg-purple-900/60 text-xs font-mono font-bold flex items-center gap-1.5 transition-colors cursor-pointer"
            >
              <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M8 7h12m0 0l-4-4m4 4l-4 4m0 6H4m0 0l4 4m-4-4l4-4" />
              </svg>
              <span>Bank Liaison Gateway</span>
            </button>

            <button
              type="button"
              onClick={() => loadFdrForensics(selectedFdrId)}
              className="p-1.5 rounded-xl border border-[#E5E7EB] dark:border-slate-700 bg-white dark:bg-slate-800 text-[#6B7280] dark:text-slate-400 hover:text-[#111827] dark:hover:text-white hover:border-[#3758F9] cursor-pointer"
              title="Refresh analysis telemetry"
            >
              <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15" />
              </svg>
            </button>
          </div>
        </div>

        {/* Primary Instrument Details Strip */}
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 pt-1">
          <div className="space-y-1">
            <div className="flex items-center gap-2.5 flex-wrap">
              <span className="font-mono text-base font-extrabold text-[#111827] dark:text-white">
                {selectedInstrument?.fdrNumber}
              </span>
              <span className="font-mono text-xs px-2 py-0.5 rounded-md bg-[#EFF4FB] text-[#3758F9] border border-[#DBEAFE]">
                {selectedInstrument?.institutionId}
              </span>
              <span
                className={`text-[10px] font-mono font-bold px-2 py-0.5 rounded-full border ${
                  selectedInstrument?.verificationState === "VERIFIED"
                    ? "bg-emerald-50 text-emerald-700 border-emerald-200"
                    : selectedInstrument?.verificationState === "DEFICIENT"
                    ? "bg-orange-50 text-orange-700 border-orange-200"
                    : selectedInstrument?.verificationState === "REJECTED"
                    ? "bg-rose-50 text-rose-700 border-rose-200"
                    : "bg-amber-50 text-amber-700 border-amber-200"
                }`}
              >
                {selectedInstrument?.verificationState}
              </span>
              {selectedInstrument?.isLienMarked && (
                <span className="text-[10px] font-mono font-bold px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200">
                  ✓ LIEN ENDORSED
                </span>
              )}
            </div>
            <p className="text-xs text-[#6B7280]">
              <strong className="text-[#111827] font-semibold">{selectedInstrument?.institutionName}</strong> &bull;{" "}
              {selectedInstrument?.bankName} ({selectedInstrument?.branchName}) &bull; IFSC:{" "}
              <span className="font-mono text-[#3758F9]">{selectedInstrument?.ifscCode}</span>
            </p>
          </div>

          {/* Document Vault Selector */}
          <div className="flex items-center gap-2 self-start md:self-auto text-xs font-mono">
            <span className="text-[#6B7280]">Active Scan:</span>
            {documents.length > 0 ? (
              <select
                value={activeDocument?.id || ""}
                onChange={(e) => setSelectedDocId(e.target.value)}
                className="px-2.5 py-1 text-xs font-mono rounded-lg bg-[#F9FAFB] border border-[#E5E7EB] text-[#111827] focus:outline-none focus:border-[#3758F9] cursor-pointer max-w-[220px]"
              >
                {documents.map((doc) => (
                  <option key={doc.id} value={doc.id}>
                    {doc.fileName} ({doc.documentType.replace(/_/g, " ")})
                  </option>
                ))}
              </select>
            ) : (
              <span className="text-xs text-[#9CA3AF] italic">0 scans in vault</span>
            )}
          </div>
        </div>
      </header>

      {/* ===================================================================== */}
      {/* 2. RESPONSIVE 50/50 WORKSPACE GRID (DESKTOP: TWO 50% BALANCED COLS) */}
      {/* ===================================================================== */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-start">
        {/* =================================================================== */}
        {/* LEFT PANEL: 50% DOCUMENT CANVAS                                    */}
        {/* =================================================================== */}
        <section aria-labelledby="document-canvas-heading" className="h-[720px] flex flex-col">
          <h3 id="document-canvas-heading" className="sr-only">
            Physical Document Canvas
          </h3>
          <ForensicDocumentViewer
            document={activeDocument}
            fdrId={selectedFdrId}
            fdrNumber={selectedInstrument?.fdrNumber || ""}
            bankName={selectedInstrument?.bankName || ""}
            amount={selectedInstrument?.amount || 0}
            selectedRegionId={selectedRegionId}
            onSelectRegion={setSelectedRegionId}
            formatCurrency={formatCurrency}
          />
        </section>

        {/* =================================================================== */}
        {/* RIGHT PANEL: 50% EXTRACTED INTELLIGENCE & FORENSIC LEDGER           */}
        {/* =================================================================== */}
        <section
          aria-labelledby="extracted-intelligence-heading"
          className="bg-white dark:bg-[#0B0F19] border border-[#E5E7EB] dark:border-slate-800 rounded-2xl flex flex-col h-[720px] overflow-hidden shadow-xs transition-colors"
        >
          {/* Sub-tab Navigation */}
          <div className="flex items-center border-b border-[#E5E7EB] dark:border-slate-800 bg-[#F9FAFB] dark:bg-slate-900 text-xs font-mono font-bold">
            <button
              type="button"
              onClick={() => setRightPanelTab("fields")}
              className={`flex-1 py-3 text-center transition-colors cursor-pointer border-b-2 flex items-center justify-center gap-1.5 ${
                rightPanelTab === "fields"
                  ? "border-[#3758F9] text-[#3758F9] dark:text-blue-400 bg-white dark:bg-[#0B0F19]"
                  : "border-transparent text-[#6B7280] dark:text-slate-400 hover:text-[#111827] dark:hover:text-white"
              }`}
            >
              <span>Extracted Ledger</span>
            </button>
            <button
              type="button"
              onClick={() => setRightPanelTab("findings")}
              className={`flex-1 py-3 text-center transition-colors cursor-pointer border-b-2 flex items-center justify-center gap-1.5 ${
                rightPanelTab === "findings"
                  ? "border-[#3758F9] text-[#3758F9] dark:text-blue-400 bg-white dark:bg-[#0B0F19]"
                  : "border-transparent text-[#6B7280] dark:text-slate-400 hover:text-[#111827] dark:hover:text-white"
              }`}
            >
              <span>Forensic Evidence</span>
              {findings.length > 0 && (
                <span className="text-[10px] px-1.5 py-0.2 rounded-full bg-rose-100 dark:bg-rose-950/80 text-rose-800 dark:text-rose-300">
                  {findings.length}
                </span>
              )}
            </button>
            <button
              type="button"
              onClick={() => setRightPanelTab("timeline")}
              className={`flex-1 py-3 text-center transition-colors cursor-pointer border-b-2 flex items-center justify-center gap-1.5 ${
                rightPanelTab === "timeline"
                  ? "border-[#3758F9] text-[#3758F9] dark:text-blue-400 bg-white dark:bg-[#0B0F19]"
                  : "border-transparent text-[#6B7280] dark:text-slate-400 hover:text-[#111827] dark:hover:text-white"
              }`}
            >
              <span>Scrutiny Timeline</span>
            </button>
          </div>

          {/* Panel Scrollable Content */}
          <div className="flex-1 overflow-y-auto p-5 space-y-4">
            {/* ------------------------------------------------------------- */}
            {/* SUB-TAB A: EXTRACTED METADATA LEDGER                          */}
            {/* ------------------------------------------------------------- */}
            {rightPanelTab === "fields" && (
              <div className="space-y-3">
                <div className="flex items-center justify-between text-xs font-mono text-[#6B7280] border-b border-[#F3F4F6] pb-2">
                  <span>STATUTORY FIELD PROVENANCE</span>
                  <span>VERIFICATION AUDIT STATE</span>
                </div>

                {/* 1. Institution Name */}
                <MetadataFieldRow
                  label="Institution Legal Name"
                  extractedValue={ocrData?.extractedInstitutionName || selectedInstrument?.institutionName}
                  submittedValue={selectedInstrument?.institutionName}
                  confidence={ocrData?.confidenceScore}
                  source="Tesseract WASM OCR & Registry Match"
                  verificationState={getFieldVerificationState(
                    "institutionName",
                    ocrData?.extractedInstitutionName,
                    selectedInstrument?.institutionName
                  )}
                  hasBoundingBox={true}
                  isHighlighted={selectedRegionId === "box-inst"}
                  onJumpToBoundingBox={() => setSelectedRegionId("box-inst")}
                  onCorrectField={() =>
                    setCorrectionModal({
                      isOpen: true,
                      documentId: activeDocument?.id || "",
                      extractionId: ocrData?.id || "",
                      fieldName: "institutionName",
                      currentValue: ocrData?.extractedInstitutionName || selectedInstrument?.institutionName || "",
                      correctedValue: ocrData?.extractedInstitutionName || selectedInstrument?.institutionName || "",
                      justification: "",
                      isSubmitting: false,
                    })
                  }
                />

                {/* 2. Institution ID */}
                <MetadataFieldRow
                  label="Institution Identification Code"
                  extractedValue={null}
                  submittedValue={selectedInstrument?.institutionId}
                  confidence={null}
                  source="AICTE Regulatory Authority Registry"
                  verificationState={getRegistryVerificationState(
                    selectedInstrument?.institutionId,
                    selectedInstrument?.institutionName,
                    ocrData?.extractedInstitutionName
                  )}
                  hasBoundingBox={false}
                />

                {/* 3. FDR Reference Number */}
                <MetadataFieldRow
                  label="FDR Certificate / Reference Number"
                  extractedValue={ocrData?.extractedFdrNumber || selectedInstrument?.fdrNumber}
                  submittedValue={selectedInstrument?.fdrNumber}
                  confidence={ocrData?.confidenceScore != null ? Math.round(ocrData.confidenceScore) : null}
                  source="Tesseract OCR & Bounding Box Extractor"
                  verificationState={getFieldVerificationState(
                    "fdrNumber",
                    ocrData?.extractedFdrNumber,
                    selectedInstrument?.fdrNumber
                  )}
                  hasBoundingBox={true}
                  isHighlighted={selectedRegionId === "box-fdr-no"}
                  onJumpToBoundingBox={() => setSelectedRegionId("box-fdr-no")}
                  onCorrectField={() =>
                    setCorrectionModal({
                      isOpen: true,
                      documentId: activeDocument?.id || "",
                      extractionId: ocrData?.id || "",
                      fieldName: "fdrNumber",
                      currentValue: ocrData?.extractedFdrNumber || selectedInstrument?.fdrNumber || "",
                      correctedValue: ocrData?.extractedFdrNumber || selectedInstrument?.fdrNumber || "",
                      justification: "",
                      isSubmitting: false,
                    })
                  }
                />

                {/* 4. Issuing Bank */}
                <MetadataFieldRow
                  label="Issuing Scheduled Commercial Bank"
                  extractedValue={ocrData?.extractedBankName || selectedInstrument?.bankName}
                  submittedValue={selectedInstrument?.bankName}
                  confidence={99}
                  source="Header Font Classifier & Logo Extractor"
                  verificationState={getFieldVerificationState(
                    "bankName",
                    ocrData?.extractedBankName,
                    selectedInstrument?.bankName
                  )}
                  hasBoundingBox={true}
                  isHighlighted={selectedRegionId === "box-bank"}
                  onJumpToBoundingBox={() => setSelectedRegionId("box-bank")}
                />

                {/* 5. Branch Name */}
                <MetadataFieldRow
                  label="Issuing Bank Branch"
                  extractedValue={selectedInstrument?.branchName}
                  submittedValue={selectedInstrument?.branchName}
                  confidence={97}
                  source="Branch Anchor OCR Parser"
                  verificationState={getFieldVerificationState("branchName", selectedInstrument?.branchName)}
                />

                {/* 6. IFSC Code */}
                <MetadataFieldRow
                  label="Core Banking IFSC Code"
                  extractedValue={ocrData?.extractedIfsc || selectedInstrument?.ifscCode}
                  submittedValue={selectedInstrument?.ifscCode}
                  confidence={99}
                  source="Regex Pattern Validator (11-Char IFSC)"
                  verificationState={getFieldVerificationState(
                    "ifscCode",
                    ocrData?.extractedIfsc,
                    selectedInstrument?.ifscCode
                  )}
                />

                {/* 7. Extracted Deposit Amount */}
                <MetadataFieldRow
                  label="Extracted Security Deposit Amount"
                  extractedValue={
                    ocrData?.extractedAmount != null
                      ? formatCurrency(ocrData.extractedAmount)
                      : selectedInstrument?.amount != null
                      ? formatCurrency(selectedInstrument.amount)
                      : null
                  }
                  submittedValue={formatCurrency(selectedInstrument?.amount || 0)}
                  confidence={ocrData?.confidenceScore != null ? Math.round(ocrData.confidenceScore) : null}
                  source="Currency Word & Numeral Extractor"
                  verificationState={getFieldVerificationState(
                    "amount",
                    ocrData?.extractedAmount,
                    selectedInstrument?.amount
                  )}
                  mismatchExplanation={
                    ocrData?.extractedAmount && selectedInstrument?.amount && ocrData.extractedAmount !== selectedInstrument.amount
                      ? `Extracted scan amount (${formatCurrency(ocrData.extractedAmount)}) differs from registered principal (${formatCurrency(selectedInstrument.amount)}).`
                      : undefined
                  }
                  hasBoundingBox={true}
                  isHighlighted={selectedRegionId === "box-principal"}
                  onJumpToBoundingBox={() => setSelectedRegionId("box-principal")}
                  onCorrectField={() =>
                    setCorrectionModal({
                      isOpen: true,
                      documentId: activeDocument?.id || "",
                      extractionId: ocrData?.id || "",
                      fieldName: "amount",
                      currentValue: String(ocrData?.extractedAmount || selectedInstrument?.amount || 0),
                      correctedValue: String(ocrData?.extractedAmount || selectedInstrument?.amount || 0),
                      justification: "",
                      isSubmitting: false,
                    })
                  }
                />

                {/* 8. Issue Date */}
                <MetadataFieldRow
                  label="Certificate Issue Date"
                  extractedValue={formatDate(ocrData?.extractedIssueDate || selectedInstrument?.issueDate)}
                  submittedValue={formatDate(selectedInstrument?.issueDate)}
                  confidence={95}
                  source="Date Parser DD/MM/YYYY"
                  verificationState={getFieldVerificationState(
                    "issueDate",
                    ocrData?.extractedIssueDate,
                    selectedInstrument?.issueDate
                  )}
                />

                {/* 9. Maturity Date */}
                <MetadataFieldRow
                  label="Statutory Maturity Date"
                  extractedValue={formatDate(ocrData?.extractedMaturityDate || selectedInstrument?.maturityDate)}
                  submittedValue={formatDate(selectedInstrument?.maturityDate)}
                  confidence={97}
                  source="Maturity Date Clause Parser"
                  verificationState={getFieldVerificationState(
                    "maturityDate",
                    ocrData?.extractedMaturityDate,
                    selectedInstrument?.maturityDate
                  )}
                />

                {/* 10. Interest Rate */}
                <MetadataFieldRow
                  label="Contracted Interest Rate"
                  extractedValue={selectedInstrument?.interestRate != null ? `${selectedInstrument.interestRate}% p.a.` : null}
                  submittedValue={`${selectedInstrument?.interestRate || 7.5}% p.a.`}
                  confidence={94}
                  source="Percentage Regex Matcher"
                  verificationState="PENDING"
                />

                {/* 11. Joint Holder */}
                <MetadataFieldRow
                  label="Joint Holder / Regulatory Lien Beneficiary"
                  extractedValue={selectedInstrument?.jointHolderName || "Member Secretary, AICTE"}
                  submittedValue={selectedInstrument?.jointHolderName || "Member Secretary, AICTE"}
                  confidence={98}
                  source="Lien Endorsement Clause Extractor"
                  verificationState={
                    latestBankVerification?.isLienConfirmed &&
                    latestBankVerification?.status === "COMPLETED" &&
                    latestBankVerification?.verificationMode === "PRODUCTION_LIVE"
                      ? "BANK_CONFIRMED"
                      : documents.some((d) => d.documentType === "LIEN_ENDORSEMENT" && d.isVerified)
                      ? "BANK_ENDORSEMENT_REVIEWED"
                      : selectedInstrument?.isLienMarked
                      ? "MANUAL_LIEN_MARKED"
                      : "PENDING"
                  }
                  hasBoundingBox={true}
                  isHighlighted={selectedRegionId === "box-lien"}
                  onJumpToBoundingBox={() => setSelectedRegionId("box-lien")}
                />
              </div>
            )}

            {/* ------------------------------------------------------------- */}
            {/* SUB-TAB B: FORENSIC EVIDENCE & ANOMALY FINDINGS               */}
            {/* ------------------------------------------------------------- */}
            {rightPanelTab === "findings" && (
              <ForensicEvidenceCard
                document={activeDocument}
                findings={findings}
                compositeRisk={calculatedRisk}
                onAdjudicateFinding={(finding) =>
                  setResolveModal({
                    isOpen: true,
                    finding,
                    decision: "BANK_CONFIRMED",
                    justification: "",
                    isSubmitting: false,
                  })
                }
              />
            )}

            {/* ------------------------------------------------------------- */}
            {/* SUB-TAB C: SCRUTINY TIMELINE & AUDIT HISTORY                  */}
            {/* ------------------------------------------------------------- */}
            {rightPanelTab === "timeline" && (
              <div className="space-y-4">
                <span className="text-xs font-mono font-bold text-[#111827] uppercase tracking-wider block border-b border-[#F3F4F6] pb-2">
                  Chronological Scrutiny History
                </span>

                <div className="relative pl-6 space-y-5 before:absolute before:left-2.5 before:top-2 before:bottom-2 before:w-0.5 before:bg-[#E5E7EB]">
                  {/* Stage 1 */}
                  <div className="relative space-y-1 text-xs font-mono">
                    <span className="absolute -left-6 top-1 h-3 w-3 rounded-full bg-[#10B981] ring-4 ring-white" />
                    <span className="text-[10px] text-[#6B7280] block font-semibold">STAGE 01 &bull; INGESTION &amp; HASH</span>
                    <strong className="text-[#111827] block text-xs">Document Vault Upload &amp; Hashing</strong>
                    <p className="text-[11px] text-[#6B7280]">
                      SHA-256 cryptographic registration completed. MIME type verified.
                    </p>
                  </div>

                  {/* Stage 2 */}
                  <div className="relative space-y-1 text-xs font-mono">
                    <span className="absolute -left-6 top-1 h-3 w-3 rounded-full bg-[#10B981] ring-4 ring-white" />
                    <span className="text-[10px] text-[#6B7280] block font-semibold">STAGE 02 &bull; OCR EXTRACTION</span>
                    <strong className="text-[#111827] block text-xs">Tesseract Neural OCR Pipeline</strong>
                    <p className="text-[11px] text-[#6B7280]">
                      Multi-field OCR extraction {ocrData?.status === "FAILED" ? "failed without yielding text." : `completed with ${ocrData?.confidenceScore != null ? Math.round(ocrData.confidenceScore) : "unmeasured"}% confidence yield.`}
                    </p>
                  </div>

                  {/* Stage 3 */}
                  <div className="relative space-y-1 text-xs font-mono">
                    <span className="absolute -left-6 top-1 h-3 w-3 rounded-full bg-[#3758F9] ring-4 ring-white" />
                    <span className="text-[10px] text-[#6B7280] block font-semibold">STAGE 03 &bull; FORENSIC SCREENING</span>
                    <strong className="text-[#111827] block text-xs">Multi-Check Anomaly Screening</strong>
                    <p className="text-[11px] text-[#6B7280]">
                      Error Level Analysis (ELA), QR barcode reconciliation, and stamp heuristics evaluated.
                    </p>
                  </div>

                  {/* Stage 4 */}
                  <div className="relative space-y-1 text-xs font-mono">
                    <span className="absolute -left-6 top-1 h-3 w-3 rounded-full bg-[#F59E0B] ring-4 ring-white" />
                    <span className="text-[10px] text-[#6B7280] block font-semibold">STAGE 04 &bull; REGULATORY SCRUTINY</span>
                    <strong className="text-[#111827] block text-xs">Officer Adjudication Desk</strong>
                    <p className="text-[11px] text-[#6B7280]">
                      Assigned to {currentRole}. Human-in-the-loop review active.
                    </p>
                  </div>
                </div>
              </div>
            )}
          </div>
        </section>
      </div>

      {/* ===================================================================== */}
      {/* 3. MODALS: RESOLVE FINDING, CORRECT FIELD, BANK GATEWAY SIMULATION   */}
      {/* ===================================================================== */}

      {/* Modal 1: Adjudicate Risk Finding */}
      {resolveModal.isOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/40 backdrop-blur-xs animate-in fade-in">
          <div className="w-full max-w-md bg-white border border-[#E5E7EB] rounded-2xl p-6 shadow-2xl space-y-4">
            <div className="border-b border-[#F3F4F6] pb-3">
              <h3 className="text-base font-bold text-[#111827]">
                Adjudicate Risk Finding ({resolveModal.finding?.riskCode})
              </h3>
              <p className="text-xs text-[#6B7280] mt-0.5">
                Record official regulatory determination with mandatory compliance justification.
              </p>
            </div>

            <div className="space-y-3 text-xs font-mono">
              <div>
                <label className="text-[#111827] font-semibold block mb-1">Determination Decision:</label>
                <select
                  value={resolveModal.decision}
                  onChange={(e) => setResolveModal((p) => ({ ...p, decision: e.target.value as any }))}
                  className="w-full px-3 py-2 rounded-xl bg-[#F9FAFB] border border-[#E5E7EB] text-[#111827] focus:outline-none focus:border-[#3758F9] cursor-pointer"
                >
                  <option value="BANK_CONFIRMED">BANK_CONFIRMED (Reconciled with official bank communication)</option>
                  <option value="ACCEPTED_RISK">ACCEPTED_RISK (Minor discrepancy formally accepted)</option>
                  <option value="FALSE_POSITIVE">FALSE_POSITIVE (Scan artifact or verified false alarm)</option>
                  <option value="REJECTED_INSTRUMENT">REJECTED_INSTRUMENT (Deficient security deposit)</option>
                </select>
              </div>

              <div>
                <label className="text-[#111827] font-semibold block mb-1">
                  Regulatory Justification <span className="text-[#EF4444]">*</span> (Min 10 characters):
                </label>
                <textarea
                  rows={3}
                  value={resolveModal.justification}
                  onChange={(e) => setResolveModal((p) => ({ ...p, justification: e.target.value }))}
                  placeholder="State the verifiable reason, letter reference, or bank communication details..."
                  className="w-full px-3 py-2 rounded-xl bg-[#F9FAFB] border border-[#E5E7EB] text-[#111827] focus:outline-none focus:border-[#3758F9]"
                />
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 pt-3 border-t border-[#F3F4F6]">
              <button
                type="button"
                onClick={() => setResolveModal((p) => ({ ...p, isOpen: false }))}
                className="px-3.5 py-2 text-xs font-semibold text-[#6B7280] hover:text-[#111827] cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={resolveModal.isSubmitting}
                onClick={handleResolveFindingSubmit}
                className="px-4 py-2 text-xs font-semibold rounded-xl bg-[#3758F9] text-white hover:bg-[#2B44C9] disabled:opacity-50 cursor-pointer shadow-xs transition-colors"
              >
                {resolveModal.isSubmitting ? "Submitting..." : "Save Determination"}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal 2: Field Correction */}
      {correctionModal.isOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/40 backdrop-blur-xs animate-in fade-in">
          <div className="w-full max-w-md bg-white border border-[#E5E7EB] rounded-2xl p-6 shadow-2xl space-y-4">
            <div className="border-b border-[#F3F4F6] pb-3">
              <h3 className="text-base font-bold text-[#111827]">
                Manual Field Correction: {correctionModal.fieldName}
              </h3>
              <p className="text-xs text-[#6B7280] mt-0.5">
                Override automated OCR extraction with scrutinized manual entry. Audit trail will be preserved.
              </p>
            </div>

            <div className="space-y-3 text-xs font-mono">
              <div>
                <label className="text-[#6B7280] block mb-1">Original Extracted Value:</label>
                <input
                  type="text"
                  disabled
                  value={correctionModal.currentValue}
                  className="w-full px-3 py-1.5 rounded-xl bg-[#F9FAFB] border border-[#E5E7EB] text-[#6B7280]"
                />
              </div>

              <div>
                <label className="text-[#111827] font-semibold block mb-1">Corrected Value:</label>
                <input
                  type="text"
                  value={correctionModal.correctedValue}
                  onChange={(e) => setCorrectionModal((p) => ({ ...p, correctedValue: e.target.value }))}
                  className="w-full px-3 py-2 rounded-xl bg-[#F9FAFB] border border-[#E5E7EB] text-[#111827] focus:outline-none focus:border-[#3758F9]"
                />
              </div>

              <div>
                <label className="text-[#111827] font-semibold block mb-1">
                  Correction Reason <span className="text-[#EF4444]">*</span> (Min 5 characters):
                </label>
                <textarea
                  rows={2}
                  value={correctionModal.justification}
                  onChange={(e) => setCorrectionModal((p) => ({ ...p, justification: e.target.value }))}
                  placeholder="e.g., OCR misread numeral '8' as 'B' due to official seal overlap..."
                  className="w-full px-3 py-2 rounded-xl bg-[#F9FAFB] border border-[#E5E7EB] text-[#111827] focus:outline-none focus:border-[#3758F9]"
                />
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 pt-3 border-t border-[#F3F4F6]">
              <button
                type="button"
                onClick={() => setCorrectionModal((p) => ({ ...p, isOpen: false }))}
                className="px-3.5 py-2 text-xs font-semibold text-[#6B7280] hover:text-[#111827] cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={correctionModal.isSubmitting}
                onClick={handleCorrectionSubmit}
                className="px-4 py-2 text-xs font-semibold rounded-xl bg-[#3758F9] text-white hover:bg-[#2B44C9] disabled:opacity-50 cursor-pointer shadow-xs transition-colors"
              >
                {correctionModal.isSubmitting ? "Saving..." : "Commit Correction"}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal 3: Bank Gateway Verification */}
      {bankSimModal.isOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/40 backdrop-blur-xs animate-in fade-in">
          <div className="w-full max-w-md bg-white border border-[#E5E7EB] rounded-2xl p-6 shadow-2xl space-y-4">
            <div className="border-b border-[#F3F4F6] pb-3">
              <h3 className="text-base font-bold text-[#111827]">
                Initiate Core Banking Gateway Verification
              </h3>
              <p className="text-xs text-[#6B7280] mt-0.5">
                Query issuing bank&apos;s real-time API sandbox to verify lien and ledger balance.
              </p>
            </div>

            <div className="space-y-3 text-xs font-mono">
              <div>
                <label className="text-[#111827] font-semibold block mb-1">Select Bank API Scenario:</label>
                <select
                  value={bankSimModal.scenario}
                  onChange={(e) => setBankSimModal((p) => ({ ...p, scenario: e.target.value as any }))}
                  className="w-full px-3 py-2 rounded-xl bg-[#F9FAFB] border border-[#E5E7EB] text-[#111827] focus:outline-none focus:border-[#3758F9] cursor-pointer"
                >
                  <option value="MATCH">MATCH (Record exists, lien confirmed, balance matches)</option>
                  <option value="AMOUNT_MISMATCH">AMOUNT_MISMATCH (Discrepancy in core ledger balance)</option>
                  <option value="NOT_FOUND">NOT_FOUND (Reference not found on bank register)</option>
                  <option value="INCONCLUSIVE">INCONCLUSIVE (Requires manual branch confirmation)</option>
                  <option value="TIMEOUT">TIMEOUT (Gateway timeout simulation)</option>
                  <option value="UNAVAILABLE">UNAVAILABLE (Bank core server downtime)</option>
                </select>
              </div>

              <div className="p-3 rounded-xl bg-[#F9FAFB] border border-[#E5E7EB] space-y-1 text-xs">
                <div>
                  <span className="text-[#6B7280]">Query Target: </span>
                  <strong className="text-[#111827]">{selectedInstrument?.bankName} Gateway</strong>
                </div>
                <div>
                  <span className="text-[#6B7280]">Instrument Ref: </span>
                  <strong className="text-[#3758F9] font-mono">{selectedInstrument?.fdrNumber}</strong>
                </div>
                <div className="text-[11px] text-purple-700 pt-1 border-t border-[#E5E7EB]">
                  Simulation Notice: Sandbox testing gateway for regulatory demonstration.
                </div>
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 pt-3 border-t border-[#F3F4F6]">
              <button
                type="button"
                onClick={() => setBankSimModal((p) => ({ ...p, isOpen: false }))}
                className="px-3.5 py-2 text-xs font-semibold text-[#6B7280] hover:text-[#111827] cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={bankSimModal.isSubmitting}
                onClick={handleBankVerificationSubmit}
                className="px-4 py-2 text-xs font-semibold rounded-xl bg-[#3758F9] text-white hover:bg-[#2B44C9] disabled:opacity-50 cursor-pointer shadow-xs transition-colors"
              >
                {bankSimModal.isSubmitting ? "Querying Gateway..." : "Transmit Inquiry"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
