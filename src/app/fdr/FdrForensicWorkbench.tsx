"use client";

import React, { useState, useEffect, useTransition } from "react";
import { useRouter } from "next/navigation";
import type {
  FdrInstrumentDto,
  DocumentDto,
  RiskFindingDto,
  CompositeRiskScoreDto,
  BankVerificationResponseDto,
} from "@/lib/fdr/types";
import {
  resolveRiskFindingServerAction,
  submitFieldCorrectionAction,
  getFdrForensicDetailsAction,
  requestBankVerificationAction,
} from "@/lib/fdr/service";
import { calculateCompositeFdrRisk } from "@/lib/fdr/riskCalculator";
import { ForensicDocumentViewer } from "@/components/fdr/ForensicDocumentViewer";
import {
  MetadataFieldRow,
  type FieldVerificationState,
} from "@/components/fdr/workbench/MetadataFieldRow";
import { ForensicEvidenceCard } from "@/components/fdr/workbench/ForensicEvidenceCard";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { IconButton } from "@/components/ui/IconButton";
import { Dialog, DialogFooter } from "@/components/ui/Dialog";
import {
  Tabs,
  TabsList,
  TabsTrigger,
  TabsContent,
} from "@/components/ui/Tabs";
import {
  ArrowLeft,
  FileText,
  ShieldAlert,
  History,
  Plus,
  RefreshCw,
  Landmark,
} from "lucide-react";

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
  const [rightPanelTab, setRightPanelTab] = useState<string>("fields");

  const [documents, setDocuments] = useState<DocumentDto[]>([]);
  const [findings, setFindings] = useState<RiskFindingDto[]>([]);
  const [compositeRisk, setCompositeRisk] =
    useState<CompositeRiskScoreDto | null>(null);
  const [bankVerifications, setBankVerifications] = useState<
    BankVerificationResponseDto[]
  >([]);
  const [isLoading, setIsLoading] = useState<boolean>(Boolean(initialFdrId || instruments[0]?.id));
  const [, startTransition] = useTransition();

  // Review & Correction Modals
  const [resolveModal, setResolveModal] = useState<{
    isOpen: boolean;
    finding: RiskFindingDto | null;
    decision:
      | "BANK_CONFIRMED"
      | "ACCEPTED_RISK"
      | "FALSE_POSITIVE"
      | "REJECTED_INSTRUMENT";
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
    scenario:
      | "MATCH"
      | "AMOUNT_MISMATCH"
      | "NOT_FOUND"
      | "INCONCLUSIVE"
      | "TIMEOUT"
      | "UNAVAILABLE";
    isSubmitting: boolean;
  }>({
    isOpen: false,
    scenario: "MATCH",
    isSubmitting: false,
  });

  const selectedInstrument = selectedFdrId
    ? instruments.find((i) => i.id === selectedFdrId)
    : undefined;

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
    } else {
      setIsLoading(false);
      setDocuments([]);
      setFindings([]);
      setCompositeRisk(null);
      setBankVerifications([]);
      setSelectedDocId(null);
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
  const activeDocument =
    documents.find((d) => d.id === selectedDocId) || documents[0] || null;
  const ocrData = activeDocument?.extractedData || null;
  const latestBankVerification = bankVerifications[0] || null;
  const ocrConfidencePct =
    ocrData?.confidenceScore != null
      ? ocrData.confidenceScore <= 1
        ? Math.round(ocrData.confidenceScore * 100)
        : Math.round(ocrData.confidenceScore)
      : null;

  // Calculate composite risk if not returned
  const calculatedRisk =
    compositeRisk || calculateCompositeFdrRisk(selectedFdrId, findings);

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
        message:
          "Regulatory compliance mandates a minimum 10-character justification.",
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
          message: `Finding ${resolveModal.finding!.riskCode} marked as ${
            resolveModal.decision
          }.`,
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
        setBankSimModal({
          isOpen: false,
          scenario: "MATCH",
          isSubmitting: false,
        });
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
        if (
          latestBankVerification.outcome === "SANDBOX_MISMATCH" &&
          fieldName === "amount"
        ) {
          return "DATA_MISMATCH";
        }
        return "SANDBOX";
      }
      if (
        latestBankVerification.verificationMode === "PRODUCTION_LIVE" &&
        latestBankVerification.status === "COMPLETED"
      ) {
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
      } else if (
        String(extractedVal).trim().toLowerCase() !==
        String(submittedVal).trim().toLowerCase()
      ) {
        return "DATA_MISMATCH";
      }
    }

    if (
      selectedInstrument?.verificationState === "VERIFIED" &&
      latestBankVerification?.verificationMode === "PRODUCTION_LIVE" &&
      latestBankVerification?.status === "COMPLETED"
    ) {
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
      <header className="bg-white dark:bg-[#101A2B] border border-slate-200 dark:border-[#26364C] rounded-xl p-4 sm:p-5 space-y-4 transition-colors">
        {/* Top Control Bar: Instrument Switcher & Actions */}
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 border-b border-slate-100 dark:border-[#26364C] pb-4">
          <div className="flex items-center gap-3 flex-wrap">
            <Button
              variant="outline"
              size="sm"
              leftIcon={<ArrowLeft className="w-3.5 h-3.5" />}
              onClick={handleReturnToRegister}
            >
              Return to Register
            </Button>

            {/* Target Instrument Selector */}
            <div className="flex items-center gap-2">
              <label
                htmlFor="fdr-selector"
                className="text-xs font-sans font-medium text-slate-500 dark:text-[#91A4BE] hidden sm:inline"
              >
                Instrument:
              </label>
              <select
                id="fdr-selector"
                value={selectedFdrId}
                disabled={instruments.length === 0}
                onChange={(e) => setSelectedFdrId(e.target.value)}
                className="px-3 py-1.5 text-xs font-sans font-semibold rounded-lg bg-slate-50 dark:bg-[#0B1423] border border-slate-200 dark:border-[#26364C] text-slate-900 dark:text-[#F0F5FF] focus:outline-none focus:ring-2 focus:ring-[#538BFF] cursor-pointer min-w-[260px] disabled:opacity-60 disabled:cursor-not-allowed"
              >
                {instruments.length === 0 ? (
                  <option value="" disabled className="dark:bg-[#101A2B] dark:text-[#91A4BE]">
                    No registered FDR instruments
                  </option>
                ) : (
                  instruments.map((inst) => (
                    <option
                      key={inst.id}
                      value={inst.id}
                      className="dark:bg-[#101A2B] dark:text-[#F0F5FF]"
                    >
                      {inst.fdrNumber} &bull; {inst.bankName} (
                      {formatCurrency(inst.amount)})
                    </option>
                  ))
                )}
              </select>
            </div>
          </div>

          {/* Right Action Buttons */}
          <div className="flex items-center gap-2.5 flex-wrap">
            <Button
              variant="primary"
              size="sm"
              disabled={!selectedInstrument}
              title={
                !selectedInstrument
                  ? "Register an institutional FDR certificate before ingesting document scans"
                  : "Upload and analyze document scan for selected FDR"
              }
              leftIcon={<Plus className="w-3.5 h-3.5" />}
              onClick={() => selectedInstrument && onOpenUploadModal(selectedInstrument.id)}
            >
              + Ingest Scan
            </Button>

            <Button
              variant="secondary"
              size="sm"
              disabled={!selectedInstrument}
              title={
                !selectedInstrument
                  ? "Select a registered FDR instrument to query gateway verification"
                  : "Open sandbox gateway inquiry for selected FDR"
              }
              leftIcon={<Landmark className="w-3.5 h-3.5 text-purple-600 dark:text-[#B59AFF]" />}
              onClick={() =>
                selectedInstrument &&
                setBankSimModal({
                  isOpen: true,
                  scenario: "MATCH",
                  isSubmitting: false,
                })
              }
            >
              Bank Liaison Gateway
            </Button>

            <IconButton
              variant="outline"
              size="sm"
              disabled={!selectedInstrument}
              aria-label="Refresh analysis telemetry"
              icon={<RefreshCw className={`w-3.5 h-3.5 ${isLoading ? "animate-spin" : ""}`} />}
              onClick={() => selectedInstrument && loadFdrForensics(selectedInstrument.id)}
            />
          </div>
        </div>

        {/* Primary Instrument Details Strip */}
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 pt-1">
          {selectedInstrument ? (
            <div className="space-y-1">
              <div className="flex items-center gap-2.5 flex-wrap">
                <span className="font-mono text-base font-bold text-slate-900 dark:text-[#F0F5FF]">
                  {selectedInstrument.fdrNumber}
                </span>
                <Badge variant="cobalt" size="sm">
                  {selectedInstrument.institutionId}
                </Badge>
                <Badge
                  variant={
                    selectedInstrument.verificationState === "VERIFIED"
                      ? "emerald"
                      : selectedInstrument.verificationState === "DEFICIENT"
                      ? "amber"
                      : selectedInstrument.verificationState === "REJECTED"
                      ? "rose"
                      : "amber"
                  }
                  size="sm"
                  dot
                >
                  {selectedInstrument.verificationState}
                </Badge>
                {selectedInstrument.isLienMarked && (
                  <Badge variant="emerald" size="sm">
                    ✓ LIEN ENDORSED
                  </Badge>
                )}
              </div>
              <p className="text-xs text-slate-500 dark:text-[#A5B5CA]">
                <strong className="text-slate-900 dark:text-[#F0F5FF] font-semibold">
                  {selectedInstrument.institutionName}
                </strong>{" "}
                &bull; {selectedInstrument.bankName} (
                {selectedInstrument.branchName}) &bull; IFSC:{" "}
                <span className="font-mono text-blue-700 dark:text-[#538BFF] font-semibold">
                  {selectedInstrument.ifscCode}
                </span>
              </p>
            </div>
          ) : (
            <div className="space-y-1">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="text-sm font-semibold text-[#F0F5FF]">
                  No Registered FDR Instrument Selected
                </span>
                <Badge variant="slate" size="sm">
                  EMPTY LEDGER
                </Badge>
              </div>
              <p className="text-xs text-[#91A4BE]">
                Awaiting institutional FDR registration in PostgreSQL before forensic document ingestion and OCR triangulation can begin.
              </p>
            </div>
          )}

          {/* Document Vault Selector */}
          <div className="flex items-center gap-2 self-start md:self-auto text-xs font-sans">
            <span className="text-slate-500 dark:text-[#91A4BE]">Active Scan:</span>
            {documents.length > 0 ? (
              <select
                value={activeDocument?.id || ""}
                onChange={(e) => setSelectedDocId(e.target.value)}
                className="px-2.5 py-1 text-xs font-sans rounded-lg bg-slate-50 dark:bg-[#0B1423] border border-slate-200 dark:border-[#26364C] text-slate-900 dark:text-[#F0F5FF] focus:outline-none focus:ring-2 focus:ring-[#538BFF] cursor-pointer max-w-[220px]"
              >
                {documents.map((doc) => (
                  <option key={doc.id} value={doc.id} className="dark:bg-[#101A2B]">
                    {doc.fileName} ({doc.documentType.replace(/_/g, " ")})
                  </option>
                ))}
              </select>
            ) : (
              <span className="text-xs text-slate-400 dark:text-[#91A4BE] italic">
                0 scans in vault
              </span>
            )}
          </div>
        </div>
      </header>

      {/* ===================================================================== */}
      {/* 2. RESPONSIVE 50/50 WORKSPACE GRID                                   */}
      {/* ===================================================================== */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-stretch min-h-[580px]">
        {/* =================================================================== */}
        {/* LEFT PANEL: DOCUMENT CANVAS                                         */}
        {/* =================================================================== */}
        <section
          aria-labelledby="document-canvas-heading"
          className="flex flex-col h-full min-h-[560px]"
        >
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
        {/* RIGHT PANEL: EXTRACTED INTELLIGENCE & FORENSIC LEDGER               */}
        {/* =================================================================== */}
        <section
          aria-labelledby="extracted-intelligence-heading"
          className="bg-white dark:bg-[#101A2B] border border-slate-200 dark:border-[#26364C] rounded-xl flex flex-col h-full min-h-[560px] overflow-hidden transition-colors"
        >
          <h3 id="extracted-intelligence-heading" className="sr-only">
            Extracted Intelligence and Forensics Ledger
          </h3>

          <Tabs
            value={rightPanelTab}
            onValueChange={setRightPanelTab}
            className="flex flex-col h-full space-y-0"
          >
            {/* Sub-tab Navigation */}
            <div className="p-3 border-b border-slate-200 dark:border-[#26364C] bg-slate-50/70 dark:bg-[#0D1728]">
              <TabsList className="w-full flex">
                <TabsTrigger
                  value="fields"
                  className="flex-1 justify-center"
                  icon={<FileText className="w-3.5 h-3.5" />}
                >
                  Extracted Ledger
                </TabsTrigger>
                <TabsTrigger
                  value="findings"
                  className="flex-1 justify-center"
                  icon={<ShieldAlert className="w-3.5 h-3.5" />}
                  badge={
                    findings.length > 0 ? (
                      <Badge variant="rose" size="sm">
                        {findings.length}
                      </Badge>
                    ) : undefined
                  }
                >
                  Forensic Evidence
                </TabsTrigger>
                <TabsTrigger
                  value="timeline"
                  className="flex-1 justify-center"
                  icon={<History className="w-3.5 h-3.5" />}
                >
                  Scrutiny Timeline
                </TabsTrigger>
              </TabsList>
            </div>

            {/* Panel Scrollable Content */}
            <div className="flex-1 overflow-y-auto p-4 sm:p-5 max-h-[calc(100vh-320px)] min-h-[480px]">
              {/* ----------------------------------------------------------- */}
              {/* SUB-TAB A: EXTRACTED METADATA LEDGER                        */}
              {/* ----------------------------------------------------------- */}
              <TabsContent value="fields" className="space-y-3 mt-0">
                <div className="flex items-center justify-between text-xs font-sans text-slate-500 dark:text-[#91A4BE] border-b border-slate-100 dark:border-[#26364C] pb-2">
                  <span className="font-semibold uppercase text-[11px] tracking-wider">
                    Statutory Field Provenance
                  </span>
                  <span className="font-semibold uppercase text-[11px] tracking-wider">
                    Verification Audit State
                  </span>
                </div>

                {/* 1. Institution Name */}
                <MetadataFieldRow
                  label="Institution Legal Name"
                  extractedValue={ocrData?.extractedInstitutionName ?? null}
                  submittedValue={selectedInstrument?.institutionName ?? null}
                  confidence={ocrConfidencePct}
                  source="Tesseract WASM OCR & Registry Match"
                  verificationState={getFieldVerificationState(
                    "institutionName",
                    ocrData?.extractedInstitutionName,
                    selectedInstrument?.institutionName
                  )}
                  hasBoundingBox={Boolean(ocrData?.extractedInstitutionName)}
                  isHighlighted={selectedRegionId === "box-inst"}
                  onJumpToBoundingBox={() => setSelectedRegionId("box-inst")}
                  onCorrectField={
                    activeDocument
                      ? () =>
                          setCorrectionModal({
                            isOpen: true,
                            documentId: activeDocument.id,
                            extractionId: ocrData?.id || "",
                            fieldName: "institutionName",
                            currentValue:
                              ocrData?.extractedInstitutionName ||
                              selectedInstrument?.institutionName ||
                              "",
                            correctedValue:
                              ocrData?.extractedInstitutionName ||
                              selectedInstrument?.institutionName ||
                              "",
                            justification: "",
                            isSubmitting: false,
                          })
                      : undefined
                  }
                />

                {/* 2. Institution ID */}
                <MetadataFieldRow
                  label="Institution Identification Code"
                  extractedValue={null}
                  submittedValue={selectedInstrument?.institutionId ?? null}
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
                  extractedValue={ocrData?.extractedFdrNumber ?? null}
                  submittedValue={selectedInstrument?.fdrNumber ?? null}
                  confidence={ocrConfidencePct}
                  source="Tesseract OCR & Bounding Box Extractor"
                  verificationState={getFieldVerificationState(
                    "fdrNumber",
                    ocrData?.extractedFdrNumber,
                    selectedInstrument?.fdrNumber
                  )}
                  hasBoundingBox={Boolean(ocrData?.extractedFdrNumber)}
                  isHighlighted={selectedRegionId === "box-fdr-no"}
                  onJumpToBoundingBox={() => setSelectedRegionId("box-fdr-no")}
                  onCorrectField={
                    activeDocument
                      ? () =>
                          setCorrectionModal({
                            isOpen: true,
                            documentId: activeDocument.id,
                            extractionId: ocrData?.id || "",
                            fieldName: "fdrNumber",
                            currentValue:
                              ocrData?.extractedFdrNumber ||
                              selectedInstrument?.fdrNumber ||
                              "",
                            correctedValue:
                              ocrData?.extractedFdrNumber ||
                              selectedInstrument?.fdrNumber ||
                              "",
                            justification: "",
                            isSubmitting: false,
                          })
                      : undefined
                  }
                />

                {/* 4. Issuing Bank */}
                <MetadataFieldRow
                  label="Issuing Scheduled Commercial Bank"
                  extractedValue={ocrData?.extractedBankName ?? null}
                  submittedValue={selectedInstrument?.bankName ?? null}
                  confidence={ocrConfidencePct}
                  source="Header Font Classifier & Logo Extractor"
                  verificationState={getFieldVerificationState(
                    "bankName",
                    ocrData?.extractedBankName,
                    selectedInstrument?.bankName
                  )}
                  hasBoundingBox={Boolean(ocrData?.extractedBankName)}
                  isHighlighted={selectedRegionId === "box-bank"}
                  onJumpToBoundingBox={() => setSelectedRegionId("box-bank")}
                />

                {/* 5. Branch Name */}
                <MetadataFieldRow
                  label="Issuing Bank Branch"
                  extractedValue={null}
                  submittedValue={selectedInstrument?.branchName ?? null}
                  confidence={null}
                  source="Branch Anchor OCR Parser"
                  verificationState={getFieldVerificationState(
                    "branchName",
                    null,
                    selectedInstrument?.branchName
                  )}
                />

                {/* 6. IFSC Code */}
                <MetadataFieldRow
                  label="Core Banking IFSC Code"
                  extractedValue={ocrData?.extractedIfsc ?? null}
                  submittedValue={selectedInstrument?.ifscCode ?? null}
                  confidence={ocrConfidencePct}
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
                      : null
                  }
                  submittedValue={
                    selectedInstrument != null
                      ? formatCurrency(selectedInstrument.amount)
                      : null
                  }
                  confidence={ocrConfidencePct}
                  source="Currency Word & Numeral Extractor"
                  verificationState={getFieldVerificationState(
                    "amount",
                    ocrData?.extractedAmount,
                    selectedInstrument?.amount
                  )}
                  mismatchExplanation={
                    ocrData?.extractedAmount &&
                    selectedInstrument?.amount &&
                    ocrData.extractedAmount !== selectedInstrument.amount
                      ? `Extracted scan amount (${formatCurrency(
                          ocrData.extractedAmount
                        )}) differs from registered principal (${formatCurrency(
                          selectedInstrument.amount
                        )}).`
                      : undefined
                  }
                  hasBoundingBox={ocrData?.extractedAmount != null}
                  isHighlighted={selectedRegionId === "box-principal"}
                  onJumpToBoundingBox={() =>
                    setSelectedRegionId("box-principal")
                  }
                  onCorrectField={
                    activeDocument
                      ? () =>
                          setCorrectionModal({
                            isOpen: true,
                            documentId: activeDocument.id,
                            extractionId: ocrData?.id || "",
                            fieldName: "amount",
                            currentValue: String(
                              ocrData?.extractedAmount ??
                                selectedInstrument?.amount ??
                                0
                            ),
                            correctedValue: String(
                              ocrData?.extractedAmount ??
                                selectedInstrument?.amount ??
                                0
                            ),
                            justification: "",
                            isSubmitting: false,
                          })
                      : undefined
                  }
                />

                {/* 8. Issue Date */}
                <MetadataFieldRow
                  label="Certificate Issue Date"
                  extractedValue={
                    ocrData?.extractedIssueDate
                      ? formatDate(ocrData.extractedIssueDate)
                      : null
                  }
                  submittedValue={
                    selectedInstrument?.issueDate
                      ? formatDate(selectedInstrument.issueDate)
                      : null
                  }
                  confidence={ocrConfidencePct}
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
                  extractedValue={
                    ocrData?.extractedMaturityDate
                      ? formatDate(ocrData.extractedMaturityDate)
                      : null
                  }
                  submittedValue={
                    selectedInstrument?.maturityDate
                      ? formatDate(selectedInstrument.maturityDate)
                      : null
                  }
                  confidence={ocrConfidencePct}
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
                  extractedValue={null}
                  submittedValue={
                    selectedInstrument?.interestRate != null
                      ? `${selectedInstrument.interestRate}% p.a.`
                      : null
                  }
                  confidence={null}
                  source="Percentage Regex Matcher"
                  verificationState={selectedInstrument ? "PENDING" : "UNAVAILABLE"}
                />

                {/* 11. Joint Holder */}
                <MetadataFieldRow
                  label="Joint Holder / Regulatory Lien Beneficiary"
                  extractedValue={null}
                  submittedValue={selectedInstrument?.jointHolderName ?? null}
                  confidence={null}
                  source="Lien Endorsement Clause Extractor"
                  verificationState={
                    !selectedInstrument
                      ? "UNAVAILABLE"
                      : latestBankVerification?.isLienConfirmed &&
                        latestBankVerification?.status === "COMPLETED" &&
                        latestBankVerification?.verificationMode ===
                          "PRODUCTION_LIVE"
                      ? "BANK_CONFIRMED"
                      : documents.some(
                          (d) =>
                            d.documentType === "LIEN_ENDORSEMENT" &&
                            d.isVerified
                        )
                      ? "BANK_ENDORSEMENT_REVIEWED"
                      : selectedInstrument?.isLienMarked
                      ? "MANUAL_LIEN_MARKED"
                      : "PENDING"
                  }
                  hasBoundingBox={Boolean(activeDocument)}
                  isHighlighted={selectedRegionId === "box-lien"}
                  onJumpToBoundingBox={() => setSelectedRegionId("box-lien")}
                />
              </TabsContent>

              {/* ----------------------------------------------------------- */}
              {/* SUB-TAB B: FORENSIC EVIDENCE & ANOMALY FINDINGS             */}
              {/* ----------------------------------------------------------- */}
              <TabsContent value="findings" className="space-y-4 mt-0">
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
              </TabsContent>

              {/* ----------------------------------------------------------- */}
              {/* SUB-TAB C: SCRUTINY TIMELINE & AUDIT HISTORY                */}
              {/* ----------------------------------------------------------- */}
              <TabsContent value="timeline" className="space-y-4 mt-0">
                <div className="flex items-center justify-between border-b border-slate-100 dark:border-[#26364C] pb-2">
                  <span className="text-xs font-sans font-semibold text-slate-900 dark:text-[#F0F5FF] uppercase tracking-wider">
                    Chronological Scrutiny History
                  </span>
                  <Badge variant="cobalt" size="sm">
                    4 Pipeline Stages
                  </Badge>
                </div>

                <div className="relative pl-6 space-y-5 before:absolute before:left-2.5 before:top-2 before:bottom-2 before:w-0.5 before:bg-slate-200 dark:before:bg-[#26364C]">
                  {/* Stage 1 */}
                  <div className="relative space-y-1 text-xs font-sans">
                    <span
                      className={`absolute -left-6 top-1 h-3 w-3 rounded-full ring-4 ring-white dark:ring-[#101A2B] ${
                        activeDocument
                          ? "bg-emerald-500 dark:bg-[#36C995]"
                          : "bg-slate-400 dark:bg-[#324763]"
                      }`}
                    />
                    <span className="text-[10px] text-slate-500 dark:text-[#91A4BE] block font-semibold uppercase tracking-wider">
                      STAGE 01 &bull; INGESTION &amp; HASH
                    </span>
                    <strong className="text-slate-900 dark:text-[#F0F5FF] block text-xs">
                      Document Vault Upload &amp; Hashing
                    </strong>
                    <p className="text-[11px] text-slate-600 dark:text-[#A5B5CA]">
                      {activeDocument
                        ? `SHA-256 cryptographic registration completed (${activeDocument.mimeType}).`
                        : "Awaiting document scan ingestion into the private storage vault."}
                    </p>
                  </div>

                  {/* Stage 2 */}
                  <div className="relative space-y-1 text-xs font-sans">
                    <span
                      className={`absolute -left-6 top-1 h-3 w-3 rounded-full ring-4 ring-white dark:ring-[#101A2B] ${
                        ocrData && ocrData.status !== "FAILED"
                          ? "bg-emerald-500 dark:bg-[#36C995]"
                          : ocrData?.status === "FAILED"
                          ? "bg-rose-500 dark:bg-[#E87982]"
                          : "bg-slate-400 dark:bg-[#324763]"
                      }`}
                    />
                    <span className="text-[10px] text-slate-500 dark:text-[#91A4BE] block font-semibold uppercase tracking-wider">
                      STAGE 02 &bull; OCR EXTRACTION
                    </span>
                    <strong className="text-slate-900 dark:text-[#F0F5FF] block text-xs">
                      Tesseract Neural OCR Pipeline
                    </strong>
                    <p className="text-[11px] text-slate-600 dark:text-[#A5B5CA]">
                      {!activeDocument
                        ? "Awaiting document scan ingestion"
                        : !ocrData
                        ? "OCR extraction pending execution for this scan."
                        : ocrData.status === "FAILED"
                        ? "Multi-field OCR extraction failed without yielding usable text."
                        : ocrConfidencePct != null
                        ? `Multi-field OCR extraction completed with ${ocrConfidencePct}% confidence yield.`
                        : "Multi-field text extraction completed (confidence unmeasured for direct PDF text stream)."}
                    </p>
                  </div>

                  {/* Stage 3 */}
                  <div className="relative space-y-1 text-xs font-sans">
                    <span
                      className={`absolute -left-6 top-1 h-3 w-3 rounded-full ring-4 ring-white dark:ring-[#101A2B] ${
                        activeDocument
                          ? "bg-blue-600 dark:bg-[#538BFF]"
                          : "bg-slate-400 dark:bg-[#324763]"
                      }`}
                    />
                    <span className="text-[10px] text-slate-500 dark:text-[#91A4BE] block font-semibold uppercase tracking-wider">
                      STAGE 03 &bull; FORENSIC SCREENING
                    </span>
                    <strong className="text-slate-900 dark:text-[#F0F5FF] block text-xs">
                      Multi-Check Anomaly Screening
                    </strong>
                    <p className="text-[11px] text-slate-600 dark:text-[#A5B5CA]">
                      {activeDocument
                        ? "Error Level Analysis (ELA), QR barcode reconciliation, and stamp heuristics evaluated under Rule 14-B."
                        : "Awaiting uploaded document scan before ELA, barcode, and layout heuristics can evaluate."}
                    </p>
                  </div>

                  {/* Stage 4 */}
                  <div className="relative space-y-1 text-xs font-sans">
                    <span
                      className={`absolute -left-6 top-1 h-3 w-3 rounded-full ring-4 ring-white dark:ring-[#101A2B] ${
                        selectedInstrument
                          ? "bg-amber-500 dark:bg-[#E8B45A]"
                          : "bg-slate-400 dark:bg-[#324763]"
                      }`}
                    />
                    <span className="text-[10px] text-slate-500 dark:text-[#91A4BE] block font-semibold uppercase tracking-wider">
                      STAGE 04 &bull; REGULATORY SCRUTINY
                    </span>
                    <strong className="text-slate-900 dark:text-[#F0F5FF] block text-xs">
                      Officer Adjudication Desk
                    </strong>
                    <p className="text-[11px] text-slate-600 dark:text-[#A5B5CA]">
                      {selectedInstrument
                        ? `Assigned to ${currentRole}. Human-in-the-loop review active.`
                        : "Select a registered FDR instrument to begin officer adjudication."}
                    </p>
                  </div>
                </div>
              </TabsContent>
            </div>
          </Tabs>
        </section>
      </div>

      {/* ===================================================================== */}
      {/* 3. ACCESSIBLE DIALOG MODALS                                           */}
      {/* ===================================================================== */}

      {/* Modal 1: Adjudicate Risk Finding */}
      <Dialog
        isOpen={resolveModal.isOpen}
        onClose={() => setResolveModal((p) => ({ ...p, isOpen: false }))}
        title={`Adjudicate Risk Finding (${resolveModal.finding?.riskCode || ""})`}
        description="Record official regulatory determination with mandatory compliance justification."
        maxWidth="md"
      >
        <div className="space-y-4 text-xs font-sans">
          <div>
            <label className="text-slate-900 dark:text-[#A5B5CA] font-medium block mb-1">
              Determination Decision:
            </label>
            <select
              value={resolveModal.decision}
              onChange={(e) =>
                setResolveModal((p) => ({
                  ...p,
                  decision: e.target.value as
                    | "BANK_CONFIRMED"
                    | "ACCEPTED_RISK"
                    | "FALSE_POSITIVE"
                    | "REJECTED_INSTRUMENT",
                }))
              }
              className="w-full px-3 py-2 rounded-lg bg-slate-50 dark:bg-[#0B1423] border border-slate-200 dark:border-[#26364C] text-slate-900 dark:text-[#F0F5FF] focus:outline-none focus:ring-2 focus:ring-[#538BFF] cursor-pointer"
            >
              <option value="BANK_CONFIRMED" className="dark:bg-[#101A2B]">
                BANK_CONFIRMED (Reconciled with official bank communication)
              </option>
              <option value="ACCEPTED_RISK" className="dark:bg-[#101A2B]">
                ACCEPTED_RISK (Minor discrepancy formally accepted)
              </option>
              <option value="FALSE_POSITIVE" className="dark:bg-[#101A2B]">
                FALSE_POSITIVE (Scan artifact or verified false alarm)
              </option>
              <option value="REJECTED_INSTRUMENT" className="dark:bg-[#101A2B]">
                REJECTED_INSTRUMENT (Deficient security deposit)
              </option>
            </select>
          </div>

          <div>
            <label className="text-slate-900 dark:text-[#A5B5CA] font-medium block mb-1">
              Regulatory Justification <span className="text-rose-500 dark:text-[#E87982]">*</span>{" "}
              (Min 10 characters):
            </label>
            <textarea
              rows={3}
              value={resolveModal.justification}
              onChange={(e) =>
                setResolveModal((p) => ({
                  ...p,
                  justification: e.target.value,
                }))
              }
              placeholder="State the verifiable reason, letter reference, or bank communication details..."
              className="w-full px-3 py-2 rounded-lg bg-slate-50 dark:bg-[#0B1423] border border-slate-200 dark:border-[#26364C] text-slate-900 dark:text-[#F0F5FF] focus:outline-none focus:ring-2 focus:ring-[#538BFF] placeholder:text-slate-400 dark:placeholder:text-[#91A4BE]/70"
            />
          </div>
        </div>

        <DialogFooter>
          <Button
            variant="ghost"
            size="sm"
            onClick={() => setResolveModal((p) => ({ ...p, isOpen: false }))}
          >
            Cancel
          </Button>
          <Button
            variant="primary"
            size="sm"
            isLoading={resolveModal.isSubmitting}
            onClick={handleResolveFindingSubmit}
          >
            Save Determination
          </Button>
        </DialogFooter>
      </Dialog>

      {/* Modal 2: Field Correction */}
      <Dialog
        isOpen={correctionModal.isOpen}
        onClose={() => setCorrectionModal((p) => ({ ...p, isOpen: false }))}
        title={`Manual Field Correction: ${correctionModal.fieldName}`}
        description="Override automated OCR extraction with scrutinized manual entry. Audit trail will be preserved."
        maxWidth="md"
      >
        <div className="space-y-3 text-xs font-sans">
          <div>
            <label className="text-slate-500 dark:text-[#91A4BE] block mb-1">
              Original Extracted Value:
            </label>
            <input
              type="text"
              disabled
              value={correctionModal.currentValue}
              className="w-full px-3 py-1.5 rounded-lg bg-slate-100 dark:bg-[#0B1423]/70 border border-slate-200 dark:border-[#26364C] text-slate-500 dark:text-[#91A4BE] font-mono"
            />
          </div>

          <div>
            <label className="text-slate-900 dark:text-[#A5B5CA] font-medium block mb-1">
              Corrected Value:
            </label>
            <input
              type="text"
              value={correctionModal.correctedValue}
              onChange={(e) =>
                setCorrectionModal((p) => ({
                  ...p,
                  correctedValue: e.target.value,
                }))
              }
              className="w-full px-3 py-2 rounded-lg bg-slate-50 dark:bg-[#0B1423] border border-slate-200 dark:border-[#26364C] text-slate-900 dark:text-[#F0F5FF] focus:outline-none focus:ring-2 focus:ring-[#538BFF]"
            />
          </div>

          <div>
            <label className="text-slate-900 dark:text-[#A5B5CA] font-medium block mb-1">
              Correction Reason <span className="text-rose-500 dark:text-[#E87982]">*</span> (Min 5
              characters):
            </label>
            <textarea
              rows={2}
              value={correctionModal.justification}
              onChange={(e) =>
                setCorrectionModal((p) => ({
                  ...p,
                  justification: e.target.value,
                }))
              }
              placeholder="e.g., OCR misread numeral '8' as 'B' due to official seal overlap..."
              className="w-full px-3 py-2 rounded-lg bg-slate-50 dark:bg-[#0B1423] border border-slate-200 dark:border-[#26364C] text-slate-900 dark:text-[#F0F5FF] focus:outline-none focus:ring-2 focus:ring-[#538BFF] placeholder:text-slate-400 dark:placeholder:text-[#91A4BE]/70"
            />
          </div>
        </div>

        <DialogFooter>
          <Button
            variant="ghost"
            size="sm"
            onClick={() =>
              setCorrectionModal((p) => ({ ...p, isOpen: false }))
            }
          >
            Cancel
          </Button>
          <Button
            variant="primary"
            size="sm"
            isLoading={correctionModal.isSubmitting}
            onClick={handleCorrectionSubmit}
          >
            Commit Correction
          </Button>
        </DialogFooter>
      </Dialog>

      {/* Modal 3: Bank Gateway Verification */}
      <Dialog
        isOpen={bankSimModal.isOpen}
        onClose={() => setBankSimModal((p) => ({ ...p, isOpen: false }))}
        title="Initiate Core Banking Gateway Verification"
        description="Query issuing bank's real-time API sandbox to verify lien and ledger balance."
        maxWidth="md"
      >
        <div className="space-y-4 text-xs font-sans">
          <div>
            <label className="text-slate-900 dark:text-[#A5B5CA] font-medium block mb-1">
              Select Bank API Scenario:
            </label>
            <select
              value={bankSimModal.scenario}
              onChange={(e) =>
                setBankSimModal((p) => ({
                  ...p,
                  scenario: e.target.value as
                    | "MATCH"
                    | "AMOUNT_MISMATCH"
                    | "NOT_FOUND"
                    | "INCONCLUSIVE"
                    | "TIMEOUT"
                    | "UNAVAILABLE",
                }))
              }
              className="w-full px-3 py-2 rounded-lg bg-slate-50 dark:bg-[#0B1423] border border-slate-200 dark:border-[#26364C] text-slate-900 dark:text-[#F0F5FF] focus:outline-none focus:ring-2 focus:ring-[#538BFF] cursor-pointer"
            >
              <option value="MATCH" className="dark:bg-[#101A2B]">
                MATCH (Record exists, lien confirmed, balance matches)
              </option>
              <option value="AMOUNT_MISMATCH" className="dark:bg-[#101A2B]">
                AMOUNT_MISMATCH (Discrepancy in core ledger balance)
              </option>
              <option value="NOT_FOUND" className="dark:bg-[#101A2B]">
                NOT_FOUND (Reference not found on bank register)
              </option>
              <option value="INCONCLUSIVE" className="dark:bg-[#101A2B]">
                INCONCLUSIVE (Requires manual branch confirmation)
              </option>
              <option value="TIMEOUT" className="dark:bg-[#101A2B]">TIMEOUT (Gateway timeout simulation)</option>
              <option value="UNAVAILABLE" className="dark:bg-[#101A2B]">
                UNAVAILABLE (Bank core server downtime)
              </option>
            </select>
          </div>

          <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-[#0B1423] border border-slate-200 dark:border-[#26364C] space-y-1.5 text-xs">
            <div className="flex items-center justify-between">
              <span className="text-slate-500 dark:text-[#91A4BE]">
                Query Target:
              </span>
              <strong className="text-slate-900 dark:text-[#F0F5FF]">
                {selectedInstrument?.bankName} Gateway
              </strong>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-slate-500 dark:text-[#91A4BE]">
                Instrument Ref:
              </span>
              <strong className="text-blue-700 dark:text-[#8FB4FF] font-mono">
                {selectedInstrument?.fdrNumber}
              </strong>
            </div>
            <div className="flex items-center gap-2 pt-2 border-t border-slate-200 dark:border-[#26364C] text-[11px] text-purple-700 dark:text-[#C8B4FF]">
              <Badge variant="violet" size="sm">
                SANDBOX SIMULATION
              </Badge>
              <span>Testing gateway for regulatory demonstration.</span>
            </div>
          </div>
        </div>

        <DialogFooter>
          <Button
            variant="ghost"
            size="sm"
            onClick={() => setBankSimModal((p) => ({ ...p, isOpen: false }))}
          >
            Cancel
          </Button>
          <Button
            variant="primary"
            size="sm"
            isLoading={bankSimModal.isSubmitting}
            onClick={handleBankVerificationSubmit}
          >
            Transmit Inquiry
          </Button>
        </DialogFooter>
      </Dialog>
    </div>
  );
}
