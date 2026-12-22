"use client";

import React, { useState, useTransition } from "react";
import { useSearchParams, useRouter } from "next/navigation";
import { AppShell } from "@/components/shell/AppShell";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { DataTable, Column } from "@/components/ui/DataTable";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { Dialog } from "@/components/ui/Dialog";
import { DialogFooter } from "@/components/ui/Dialog";
import { Button } from "@/components/ui/Button";
import { useToast } from "@/components/ui/Toast";
import type {
  CommandCenterMetricsDto,
  FdrInstrumentDto,
  DocumentDto,
  FdrDocumentType,
  RiskFindingDto,
  BankVerificationResponseDto,
  BankVerificationMode,
} from "@/lib/fdr/types";
import {
  confirmBankLienAction,
  submitFdrRenewalAction,
  resolveRiskFindingServerAction,
  requestBankVerificationAction,
} from "@/lib/fdr/service";
import {
  calculateCompositeFdrRisk,
} from "@/lib/fdr/riskCalculator";
import { useFdrSync } from "@/lib/fdr/useFdrSync";
import { FdrForensicWorkbench } from "./FdrForensicWorkbench";
import { MaturityRadarView } from "@/components/fdr/MaturityRadarView";
import { InstrumentLifecycleExplorer } from "@/components/fdr/InstrumentLifecycleExplorer";
import { ReleaseReadinessView } from "@/components/fdr/ReleaseReadinessView";
import { EvidenceDiscrepancyWorkbench } from "@/components/fdr/EvidenceDiscrepancyWorkbench";
import { DocumentVaultView } from "@/components/fdr/DocumentVaultView";
import { RenewalsPipelineView } from "@/components/fdr/RenewalsPipelineView";
import { VerificationAuditView } from "@/components/fdr/VerificationAuditView";
import { InstrumentQuickDetailDrawer } from "@/components/fdr/InstrumentQuickDetailDrawer";
import { RegulatoryCommandCenter } from "@/components/fdr/RegulatoryCommandCenter";

interface FdrControlRoomProps {
  initialData: CommandCenterMetricsDto;
  initialStatus?: "ONLINE" | "DATABASE_UNAVAILABLE" | "UNAUTHENTICATED" | "ACCESS_DENIED";
  initialError?: string | null;
  currentUser?: {
    userId: string;
    userName: string;
    userRole: string;
    regulatoryDesignation?: string | null;
    accountStatus?: string;
    isRegulatoryOfficer: boolean;
  } | null;
  syntheticDemoMode?: boolean;
}

export function FdrControlRoom({
  initialData,
  initialStatus = "ONLINE",
  initialError = null,
  currentUser = null,
  syntheticDemoMode = false,
}: FdrControlRoomProps) {
  const searchParams = useSearchParams();
  const router = useRouter();
  const currentTab = searchParams.get("tab") || "overview";
  const { showToast } = useToast();
  const [isPending, startTransition] = useTransition();
  const [exportingKey, setExportingKey] = useState<string | null>(null);

  const isAuthBlocked =
    initialStatus === "UNAUTHENTICATED" || initialStatus === "ACCESS_DENIED";

  // Phase 4 & 7: Reactive data synchronization with controlled 30s polling, tab visibility pausing & deduplicated alerts
  const {
    data,
    setData,
    alerts: persistentAlerts,
    syncState,
    connectivityStatus,
    lastSyncTime,
    lastSuccessfulSyncTime,
    error: syncError,
    isPaused,
    changedFields,
    intervalSeconds,
    refreshNow,
    isSyncing,
    resolveAlertItem,
    resolveAllAlertsList,
    issueAlertNoticeItem,
    liveAnnouncement,
  } = useFdrSync({
    initialData,
    institutionId: initialData.scope.institutionId,
    pollingIntervalMs: 30000,
    enabled: !isAuthBlocked,
    initialSyncState: initialStatus === "DATABASE_UNAVAILABLE" ? "OFFLINE" : "LIVE",
    initialError: initialStatus === "DATABASE_UNAVAILABLE" ? initialError : null,
    isAuthenticated: !isAuthBlocked && Boolean(currentUser),
    initialStatus,
    initialVerifiedDatabaseCheck: initialStatus === "ONLINE" && initialData.source === "database",
  });

  const isDatabaseOffline =
    connectivityStatus === "UNAVAILABLE" || syncState === "OFFLINE";

  const activeUserRole = currentUser
    ? currentUser.regulatoryDesignation
      ? `${currentUser.userRole} (${currentUser.regulatoryDesignation})`
      : currentUser.userRole
    : data.scope.role || "Unauthenticated Visitor";

  const [searchQuery, setSearchQuery] = useState(searchParams.get("query") || "");
  const [statusFilter, setStatusFilter] = useState<string>(searchParams.get("filter") || "ALL");
  const [drawerInstrument, setDrawerInstrument] = useState<FdrInstrumentDto | null>(null);

  // Keyboard shortcut navigation (1-5 for tabs, R for telemetry sync)
  React.useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      const activeTag = document.activeElement?.tagName?.toLowerCase();
      const isInput = activeTag === "input" || activeTag === "textarea" || activeTag === "select";
      if (isInput) return;

      if (e.key === "1") {
        router.push("/fdr?tab=overview");
      } else if (e.key === "2") {
        router.push("/fdr?tab=maturity");
      } else if (e.key === "3") {
        router.push("/fdr?tab=workbench");
      } else if (e.key === "4") {
        const firstFdrId = data.instruments[0]?.id;
        router.push(firstFdrId ? `/fdr?tab=lifecycle&fdrId=${firstFdrId}` : "/fdr?tab=lifecycle");
      } else if (e.key === "5") {
        router.push("/fdr?tab=releases");
      } else if (e.key === "r" || e.key === "R") {
        refreshNow();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [router, refreshNow, data.instruments]);

  // Confirmation modal state
  const [confirmModal, setConfirmModal] = useState<{
    isOpen: boolean;
    title: string;
    description: string;
    confirmLabel: string;
    variant: "primary" | "danger" | "warning";
    action: () => void;
  }>({
    isOpen: false,
    title: "",
    description: "",
    confirmLabel: "Confirm",
    variant: "primary",
    action: () => {},
  });

  // Renewal submission modal state
  const [renewalModal, setRenewalModal] = useState<{
    isOpen: boolean;
    instrument: FdrInstrumentDto | null;
    tenureMonths: number;
    remarks: string;
  }>({
    isOpen: false,
    instrument: null,
    tenureMonths: 60,
    remarks: "",
  });

  // Secure document upload modal state
  const [uploadModal, setUploadModal] = useState<{
    isOpen: boolean;
    fdrId: string;
    documentType: FdrDocumentType;
    file: File | null;
    isUploading: boolean;
    error: string | null;
  }>({
    isOpen: false,
    fdrId: initialData.instruments[0]?.id || "",
    documentType: "FDR_CERTIFICATE_SCAN",
    file: null,
    isUploading: false,
    error: null,
  });

  const [recentUploads, setRecentUploads] = useState<DocumentDto[]>([]);
  const [elaModalImage, setElaModalImage] = useState<{
    isOpen: boolean;
    url: string;
    fileName: string;
    metrics: string;
  } | null>(null);

  const [resolveFindingModal, setResolveFindingModal] = useState<{
    isOpen: boolean;
    finding: RiskFindingDto | null;
    decision: "ACCEPTED_RISK" | "FALSE_POSITIVE" | "BANK_CONFIRMED" | "REJECTED_INSTRUMENT";
    justification: string;
    isSubmitting: boolean;
  }>({
    isOpen: false,
    finding: null,
    decision: "BANK_CONFIRMED",
    justification: "",
    isSubmitting: false,
  });

  // Reviewer assignment modal state (Phase 5.A)
  const [assignReviewerModal, setAssignReviewerModal] = useState<{
    isOpen: boolean;
    fdrId: string;
    officerId: string;
    officerName: string;
    officerRole: string;
    isSubmitting: boolean;
  }>({
    isOpen: false,
    fdrId: "",
    officerId: "",
    officerName: "",
    officerRole: "Regulatory Scrutiny Officer",
    isSubmitting: false,
  });

  const handleAssignReviewerSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!assignReviewerModal.fdrId) return;

    setAssignReviewerModal((prev) => ({ ...prev, isSubmitting: true }));
    try {
      const res = await fetch(`/api/fdr/${assignReviewerModal.fdrId}/assignments`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          officerId: assignReviewerModal.officerId,
          officerName: assignReviewerModal.officerName,
          officerRole: assignReviewerModal.officerRole,
        }),
      });

      const json = await res.json();
      if (!res.ok) throw new Error(json.message || "Failed to assign reviewer");

      showToast({
        title: "Reviewer Assigned",
        message: `${assignReviewerModal.officerName} assigned to scrutinize instrument.`,
        type: "success",
      });

      setAssignReviewerModal((prev) => ({ ...prev, isOpen: false, isSubmitting: false }));
    } catch (err: unknown) {
      const error = err as Error;
      setAssignReviewerModal((prev) => ({ ...prev, isSubmitting: false }));
      showToast({
        title: "Assignment Failed",
        message: error.message,
        type: "error",
      });
    }
  };

  const handleResolveFindingSubmit = async () => {
    if (!resolveFindingModal.finding) return;
    if (resolveFindingModal.justification.trim().length < 10) {
      showToast({
        title: "Justification Required",
        message: "Mandatory regulatory justification must be at least 10 characters.",
        type: "error",
      });
      return;
    }

    setResolveFindingModal((prev) => ({ ...prev, isSubmitting: true }));
    startTransition(async () => {
      const res = await resolveRiskFindingServerAction({
        findingId: resolveFindingModal.finding!.id,
        fdrId: resolveFindingModal.finding!.fdrId,
        decision: resolveFindingModal.decision,
        justification: resolveFindingModal.justification,
      });

      if (res.success) {
        setData((prev) => ({
          ...prev,
          unresolvedDiscrepancies: prev.unresolvedDiscrepancies.filter(
            (f) => f.id !== resolveFindingModal.finding!.id
          ),
          overview: {
            ...prev.overview,
            unresolvedDiscrepanciesCount: Math.max(0, prev.overview.unresolvedDiscrepanciesCount - 1),
          },
        }));

        setResolveFindingModal({
          isOpen: false,
          finding: null,
          decision: "BANK_CONFIRMED",
          justification: "",
          isSubmitting: false,
        });

        showToast({
          title: "Risk Finding Resolved",
          message: `Finding marked as ${res.finding?.resolutionState}. Regulatory audit log recorded.`,
          type: "success",
        });
      } else {
        setResolveFindingModal((prev) => ({ ...prev, isSubmitting: false }));
        showToast({
          title: "Resolution Failed",
          message: res.error || "Failed to resolve finding.",
          type: "error",
        });
      }
    });
  };

  const [bankVerifyModal, setBankVerifyModal] = useState<{
    isOpen: boolean;
    fdrId: string;
    scenario: "MATCH" | "AMOUNT_MISMATCH" | "NOT_FOUND" | "INCONCLUSIVE" | "UNAVAILABLE" | "TIMEOUT";
    preferMode: BankVerificationMode;
    isSubmitting: boolean;
    latestResult: BankVerificationResponseDto | null;
  }>({
    isOpen: false,
    fdrId: initialData.instruments[0]?.id || "",
    scenario: "MATCH",
    preferMode: "PRODUCTION_LIVE",
    isSubmitting: false,
    latestResult: null,
  });

  const handleBankVerificationSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const inst = data.instruments.find((i) => i.id === bankVerifyModal.fdrId);
    if (!inst) return;

    setBankVerifyModal((prev) => ({ ...prev, isSubmitting: true }));
    startTransition(async () => {
      try {
        const res = await requestBankVerificationAction({
          fdrId: inst.id,
          fdrNumber: inst.fdrNumber,
          amount: inst.amount,
          bankName: inst.bankName,
          ifscCode: inst.ifscCode,
        });

        setBankVerifyModal((prev) => ({
          ...prev,
          isSubmitting: false,
          latestResult: res,
        }));

        showToast({
          title: `Verification Outcome: ${res.outcome.replace(/_/g, " ")}`,
          message: `${res.providerName}: Correlation #${res.correlationId.substring(0, 16)}...`,
          type: res.outcome === "SANDBOX_MATCH" ? "success" : res.outcome === "NOT_CONFIGURED" ? "warning" : "error",
        });
      } catch (err: unknown) {
        const error = err as Error;
        setBankVerifyModal((prev) => ({ ...prev, isSubmitting: false }));
        showToast({
          title: "Verification Request Failed",
          message: error.message,
          type: "error",
        });
      }
    });
  };

  const handleUploadSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!uploadModal.file || !uploadModal.fdrId) {
      setUploadModal((prev) => ({
        ...prev,
        error: "Please select an FDR certificate and attach a supported file.",
      }));
      return;
    }

    setUploadModal((prev) => ({ ...prev, isUploading: true, error: null }));

    const controller = new AbortController();
    const timeoutId = setTimeout(() => {
      controller.abort();
    }, 90000); // 90s safety limit for comprehensive deep forensic analysis on high-res files

    try {
      const formData = new FormData();
      formData.append("file", uploadModal.file);
      formData.append("documentType", uploadModal.documentType);

      const res = await fetch(`/api/fdr/${uploadModal.fdrId}/documents`, {
        method: "POST",
        body: formData,
        signal: controller.signal,
      });

      const json = await res.json();
      clearTimeout(timeoutId);

      if (!res.ok) {
        throw new Error(json.message || json.error || "Upload failed");
      }

      setRecentUploads((prev) => [json.data, ...prev]);

      if (json.data.findings && Array.isArray(json.data.findings)) {
        setData((prev) => {
          const newOpenFindings = json.data.findings.filter((f: RiskFindingDto) => !f.isResolved);
          const combined = [
            ...newOpenFindings,
            ...prev.unresolvedDiscrepancies.filter(
              (p) => !json.data.findings.some((nf: RiskFindingDto) => nf.id === p.id)
            ),
          ];
          return {
            ...prev,
            unresolvedDiscrepancies: combined,
            overview: {
              ...prev.overview,
              unresolvedDiscrepanciesCount: combined.length,
            },
          };
        });
      }
      setUploadModal({
        isOpen: false,
        fdrId: initialData.instruments[0]?.id || "",
        documentType: "FDR_CERTIFICATE_SCAN",
        file: null,
        isUploading: false,
        error: null,
      });

      const effMsg = json.data?.aiEfficiency
        ? ` AI processed in ${json.data.aiEfficiency.pipelineDurationMs}ms (${json.data.aiEfficiency.parallelSpeedupFactor}x parallel speedup). Yield: ${json.data.aiEfficiency.fieldExtractionYield}. Triage: ${json.data.aiEfficiency.mlReviewPriority}.`
        : ` SHA-256: ${json.data.sha256Checksum?.substring(0, 10)}...`;

      showToast({
        title: "AI Analysis & Ingestion Complete",
        message: `${json.data.fileName} (${(json.data.fileSizeBytes / 1024).toFixed(1)} KB).${effMsg}`,
        type: "success",
      });
    } catch (err: unknown) {
      clearTimeout(timeoutId);
      const error = err as Error;
      const isTimeout = error.name === "AbortError";
      const errorMessage = isTimeout
        ? "AI Pipeline Timed Out: Ingestion exceeded 90s safety window. Please ensure document resolution and connection are stable and try again."
        : error.message || "Upload failed";

      setUploadModal((prev) => ({ ...prev, isUploading: false, error: errorMessage }));
      showToast({
        title: isTimeout ? "Analysis Timed Out" : "Ingestion Rejected",
        message: errorMessage,
        type: "error",
      });
    }
  };

  const formatCurrency = (val: number) => {
    return new Intl.NumberFormat("en-IN", {
      style: "currency",
      currency: "INR",
      maximumFractionDigits: 0,
    }).format(val);
  };

  const formatDate = (isoString?: string | null) => {
    if (!isoString) return "N/A";
    try {
      return new Date(isoString).toLocaleDateString("en-IN", {
        day: "2-digit",
        month: "short",
        year: "numeric",
      });
    } catch {
      return isoString;
    }
  };

  const handleExportReport = async (
    reportType: "portfolio_digest" | "maturity_schedule",
    format: "csv" | "pdf"
  ) => {
    const key = `${reportType}:${format}`;
    setExportingKey(key);
    try {
      const query = new URLSearchParams({ type: reportType, format });
      if (data.scope.institutionId) {
        query.set("institutionId", data.scope.institutionId);
      }

      const res = await fetch(`/api/fdr/reports/export?${query.toString()}`);
      if (!res.ok) {
        const errJson = await res.json().catch(() => ({}));
        throw new Error(
          errJson.message || errJson.error || `Export failed with status HTTP ${res.status}`
        );
      }

      const blob = await res.blob();
      const disposition = res.headers.get("Content-Disposition") || "";
      const filenameMatch = disposition.match(/filename="?([^"]+)"?/i);
      const fileName =
        filenameMatch?.[1] ||
        `fdr-${reportType.replace(/_/g, "-")}-${new Date().toISOString().slice(0, 10)}.${format}`;

      const objectUrl = window.URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = objectUrl;
      anchor.download = fileName;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      window.URL.revokeObjectURL(objectUrl);

      const exportedRows = res.headers.get("X-Export-Row-Count") || String(data.instruments.length);
      showToast({
        title: `${format.toUpperCase()} Report Downloaded`,
        message: `${fileName} (${exportedRows} records, ${data.source === "synthetic_seed" ? "SYNTHETIC DEMO" : "Live PostgreSQL"}).`,
        type: "success",
      });
    } catch (err: unknown) {
      showToast({
        title: `${format.toUpperCase()} Export Failed`,
        message: err instanceof Error ? err.message : "Unable to generate regulatory report.",
        type: "error",
      });
    } finally {
      setExportingKey(null);
    }
  };

  // Filter instruments based on search and status
  const filteredInstruments = data.instruments.filter((inst) => {
    const matchesSearch =
      inst.fdrNumber.toLowerCase().includes(searchQuery.toLowerCase()) ||
      inst.institutionName.toLowerCase().includes(searchQuery.toLowerCase()) ||
      inst.bankName.toLowerCase().includes(searchQuery.toLowerCase()) ||
      inst.ifscCode.toLowerCase().includes(searchQuery.toLowerCase());

    if (!matchesSearch) return false;

    if (statusFilter === "ALL") return true;
    if (statusFilter === "ACTION_REQUIRED")
      return !inst.isLienMarked || inst.daysToMaturity <= 60 || inst.alertsCount > 0;
    if (statusFilter === "DUE_SOON" || statusFilter === "MATURING_SOON")
      return inst.daysToMaturity <= 60 && inst.daysToMaturity > 0;
    if (statusFilter === "BLOCKED")
      return inst.alertsCount > 0 || !inst.isLienMarked || inst.daysToMaturity <= 0;
    if (statusFilter === "EXPIRED") return inst.daysToMaturity <= 0;
    if (statusFilter === "PENDING_VERIFICATION")
      return inst.verificationState === "PENDING";
    if (statusFilter === "LIEN_MISSING") return !inst.isLienMarked;
    if (statusFilter === "VERIFIED") return inst.verificationState === "VERIFIED";

    return true;
  });

  const quickFilterCounts = {
    all: data.instruments.length,
    actionRequired: data.instruments.filter(
      (i) => !i.isLienMarked || i.daysToMaturity <= 60 || i.alertsCount > 0
    ).length,
    dueSoon: data.instruments.filter((i) => i.daysToMaturity <= 60 && i.daysToMaturity > 0).length,
    blocked: data.instruments.filter(
      (i) => i.alertsCount > 0 || !i.isLienMarked || i.daysToMaturity <= 0
    ).length,
    verified: data.instruments.filter((i) => i.verificationState === "VERIFIED").length,
  };

  // Handle Bank Lien Confirmation Action
  const handleConfirmLien = (item: FdrInstrumentDto) => {
    setConfirmModal({
      isOpen: true,
      title: `Verify Bank Lien: ${item.fdrNumber}`,
      description: `Confirm that official lien confirmation letter from ${item.bankName} (${item.ifscCode}) has been verified and pledged in favor of the Regulatory Authority.`,
      confirmLabel: "Mark Lien Verified",
      variant: "primary",
      action: () => {
        startTransition(async () => {
          const res = await confirmBankLienAction(
            item.id,
            currentUser?.userName || "Scrutiny Officer",
            "Lien confirmed through branch validation portal"
          );

          setConfirmModal((prev) => ({ ...prev, isOpen: false }));

          if (!res.success) {
            showToast({
              title: "Lien Verification Denied",
              message: res.message || "Unable to verify bank lien.",
              type: "error",
            });
            return;
          }

          // Update local state accurately (verificationState remains decoupled from manual lien marking)
          setData((prev) => {
            const updated = prev.instruments.map((inst) =>
              inst.id === item.id
                ? {
                    ...inst,
                    isLienMarked: true,
                    lienConfirmedAt: new Date().toISOString(),
                  }
                : inst
            );
            const lienCount = updated.filter((i) => i.isLienMarked).length;
            return {
              ...prev,
              instruments: updated,
              overview: {
                ...prev.overview,
                lienConfirmationRate:
                  updated.length === 0 ? 0 : Math.round((lienCount / updated.length) * 100),
              },
            };
          });

          showToast({
            title: "Bank Lien Verified",
            message: `${item.fdrNumber} lien status marked active and recorded in audit ledger (${res.source}).`,
            type: "success",
          });
        });
      },
    });
  };

  // Handle Renewal Submission Action
  const handleRenewalSubmit = async () => {
    if (!renewalModal.instrument) return;
    const inst = renewalModal.instrument;
    const tenure = renewalModal.tenureMonths;
    const remarks = renewalModal.remarks;

    startTransition(async () => {
      const res = await submitFdrRenewalAction(inst.id, tenure, remarks);
      setRenewalModal({ isOpen: false, instrument: null, tenureMonths: 60, remarks: "" });

      if (!res.success) {
        showToast({
          title: "Renewal Submission Failed",
          message: res.message || "Unable to register renewal request.",
          type: "error",
        });
        return;
      }

      setData((prev) => ({
        ...prev,
        instruments: prev.instruments.map((i) =>
          i.id === inst.id
            ? { ...i, renewalState: "RENEWAL_REQUESTED" as const }
            : i
        ),
      }));

      showToast({
        title: "Renewal Petition Registered",
        message: `FDR renewal for ${inst.fdrNumber} submitted for ${tenure} months extension (${res.source}).`,
        type: "success",
      });
    });
  };

  // Table Columns Definition
  const tableColumns: Column<FdrInstrumentDto>[] = [
    {
      key: "fdrNumber",
      header: "FDR Certificate No.",
      render: (item) => (
        <div>
          <span className="font-mono font-semibold text-slate-900 dark:text-[#F0F5FF]">
            {item.fdrNumber}
          </span>
          <p className="text-[11px] text-slate-500 dark:text-[#91A4BE] font-sans truncate max-w-xs">
            {item.institutionName}
          </p>
        </div>
      ),
    },
    {
      key: "bankName",
      header: "Issuing Bank & Branch",
      render: (item) => (
        <div>
          <span className="font-semibold text-slate-800 dark:text-[#F0F5FF]">
            {item.bankName}
          </span>
          <p className="text-[11px] text-slate-500 dark:text-[#91A4BE] font-mono">
            {item.ifscCode} • {item.branchName.split(",")[0]}
          </p>
        </div>
      ),
    },
    {
      key: "amount",
      header: "Principal (INR)",
      align: "right",
      render: (item) => (
        <div>
          <span className="font-semibold text-[#111827] dark:text-[#F0F5FF] font-sans tabular-nums">
            {formatCurrency(item.amount)}
          </span>
          <span className="text-[11px] text-[#6B7280] dark:text-[#91A4BE] block font-sans tabular-nums">
            @{item.interestRate}% p.a.
          </span>
        </div>
      ),
    },
    {
      key: "maturityDate",
      header: "Maturity & Horizon",
      align: "center",
      render: (item) => {
        const isExpired = item.daysToMaturity <= 0;
        const isCritical = item.daysToMaturity > 0 && item.daysToMaturity <= 30;
        const isWarning = item.daysToMaturity > 30 && item.daysToMaturity <= 60;

        let badgeColor = "text-[#6B7280] dark:text-[#91A4BE]";
        if (isExpired) badgeColor = "text-rose-700 dark:text-[#E87982] font-semibold";
        else if (isCritical) badgeColor = "text-amber-700 dark:text-[#E8B45A] font-semibold";
        else if (isWarning) badgeColor = "text-amber-600 dark:text-[#E8B45A]";

        return (
          <div className="text-center">
            <span className="font-sans text-[#374151] dark:text-[#F0F5FF] text-xs font-medium block tabular-nums">
              {formatDate(item.maturityDate)}
            </span>
            <span className={`text-[11px] font-sans block tabular-nums ${badgeColor}`}>
              {isExpired
                ? `Expired ${Math.abs(item.daysToMaturity)}d ago`
                : item.daysToMaturity <= 90
                ? `${item.daysToMaturity} days left`
                : `${Math.round(item.daysToMaturity / 365)}y remaining`}
            </span>
          </div>
        );
      },
    },
    {
      key: "isLienMarked",
      header: "Bank Lien",
      align: "center",
      render: (item) => (
        <span
          className={`text-[11px] font-semibold px-2 py-0.5 rounded-md font-sans border ${
            item.isLienMarked
              ? "bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-[#36C995]/14 dark:text-[#4ADBA6] dark:border-[#36C995]/30"
              : "bg-amber-50 text-amber-700 border-amber-200 dark:bg-[#E8B45A]/14 dark:text-[#F0C473] dark:border-[#E8B45A]/30"
          }`}
        >
          {item.isLienMarked ? "Confirmed" : "Pending"}
        </span>
      ),
    },
    {
      key: "verificationState",
      header: "Regulatory Status",
      align: "center",
      render: (item) => {
        let statusString = item.verificationState.toLowerCase();
        if (item.daysToMaturity <= 0) statusString = "matured";
        else if (item.daysToMaturity <= 30) statusString = "maturing_soon";
        else if (item.renewalState === "RENEWAL_REQUESTED") statusString = "renewal_requested";
        return <StatusBadge status={statusString} size="sm" />;
      },
    },
    {
      key: "id",
      header: "Actions",
      align: "right",
      render: (item) => (
        <div className="flex items-center justify-end gap-1.5 font-sans">
          {!item.isLienMarked && (
            <button
              type="button"
              disabled={isPending}
              onClick={(e) => {
                e.stopPropagation();
                handleConfirmLien(item);
              }}
              className="px-2.5 py-1 text-[11px] font-semibold rounded-lg bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-200 dark:bg-[#E8B45A]/14 dark:hover:bg-[#E8B45A]/22 dark:text-[#F0C473] dark:border-[#E8B45A]/30 transition-colors cursor-pointer"
            >
              Verify Lien
            </button>
          )}

          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              router.push(`/fdr?tab=workbench&fdrId=${item.id}`);
            }}
            className="px-2.5 py-1 text-[11px] font-semibold rounded-lg bg-blue-50 hover:bg-blue-100 text-[#3758F9] border border-blue-200 dark:bg-[#538BFF]/14 dark:hover:bg-[#538BFF]/22 dark:text-[#8FB4FF] dark:border-[#538BFF]/30 transition-colors cursor-pointer"
            title="Open in Forensic Verification Workbench"
          >
            Workbench
          </button>

          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              router.push(`/fdr?tab=documents&fdrId=${item.id}`);
            }}
            className="px-2.5 py-1 text-[11px] font-medium rounded-lg text-[#4B5563] hover:text-[#111827] hover:bg-[#F3F4F6] border border-[#E5E7EB] dark:bg-[#142136] dark:border-[#26364C] dark:text-[#A5B5CA] dark:hover:text-[#F0F5FF] dark:hover:bg-[#1B2C47] transition-colors cursor-pointer"
          >
            Dossier
          </button>
        </div>
      ),
    },
  ];

  const getTabTitleAndSubtitle = (tab: string) => {
    switch (tab) {
      case "overview":
        return {
          title: "Regulatory Command Center",
          subtitle: "Institutional fixed deposit surveillance, capital tracking, and statutory compliance telemetry",
        };
      case "workbench":
        return {
          title: "Forensic Document Workbench",
          subtitle: "Multi-layer forensic document analysis, OCR extraction verification, and discrepancy scrutiny",
        };
      case "maturity":
        return {
          title: "Maturity Radar",
          subtitle: "Surveillance of deposit tenures, approaching maturities, renewal petitions, and post-lock-in actions",
        };
      case "register":
        return {
          title: "Master Security Deposit Register",
          subtitle: "Central statutory ledger of institutional fixed deposit certificates, lien markers, and tenures",
        };
      case "renewals":
        return {
          title: "Renewal & Extension Petition Desk",
          subtitle: "Adjudication of institution renewal petitions, bank confirmation letters, and supersession lineage",
        };
      case "releases":
        return {
          title: "Lien Discharge & Release Authorization Desk",
          subtitle: "Post-lock-in security deposit release petitions, tripartite verification, and committee clearances",
        };
      case "alerts":
        return {
          title: "Regulatory Alerts & Escalations Desk",
          subtitle: "Priority compliance exceptions, unverified deposits, maturity breaches, and forensic findings",
        };
      case "documents":
        return {
          title: "Private Document Vault",
          subtitle: "Authenticated custody of encrypted FDR documents, SHA-256 checksums, and forensic pipeline logs",
        };
      case "discrepancies":
        return {
          title: "Evidence Discrepancy Workbench",
          subtitle: "Three-way comparison matrix: Submitted registry vs. OCR extractions vs. bank verification records",
        };
      case "audit":
        return {
          title: "Verification & Audit Trail Ledger",
          subtitle: "Hash-chained audit log capturing verification decisions, lien confirmations, and workflow transitions",
        };
      case "reports":
        return {
          title: "Statutory Regulatory Reports & Exports",
          subtitle: "Authorized institution-scoped CSV schedules and PDF compliance digests",
        };
      case "lifecycle":
        return {
          title: "Instrument Lifecycle Explorer",
          subtitle: "End-to-end tenure timeline, replacement lineage graph, and release obligations",
        };
      case "trust-guard":
        return {
          title: "FDR Trust Guard",
          subtitle: "Duplicate certificate screening, IFSC validation, bank lien checks, and risk synthesis",
        };
      default:
        return {
          title: "Regulatory Operations Console",
          subtitle: "FDR Guardian AI • Master ledger tracking institutional security deposits and bank lien verifications",
        };
    }
  };

  const { title: currentRouteTitle, subtitle: currentRouteSubtitle } = getTabTitleAndSubtitle(currentTab);

  return (
    <AppShell
      pageTitle={currentRouteTitle}
      pageSubtitle={currentRouteSubtitle}
      searchQuery={searchQuery}
      onSearchChange={(q) => {
        setSearchQuery(q);
        const params = new URLSearchParams(searchParams.toString());
        if (q.trim()) {
          params.set("query", q.trim());
        } else {
          params.delete("query");
        }
        router.replace(`/fdr?${params.toString()}`);
      }}
      alerts={persistentAlerts}
      unreadAlertsCount={persistentAlerts.filter((a) => !a.isResolved).length}
      syncState={syncState}
      connectivityStatus={connectivityStatus}
      syncError={syncError}
      isSyncing={isSyncing}
      dataSource={data.source}
      initialRole={activeUserRole}
      lastSuccessfulSyncTime={lastSuccessfulSyncTime}
      lastSyncTime={lastSyncTime}
      intervalSeconds={intervalSeconds}
      isPaused={isPaused}
      onRefresh={refreshNow}
      isAuthenticated={!isAuthBlocked && Boolean(currentUser)}
      onSignOut={async () => {
        await fetch("/api/auth/logout", { method: "POST" }).catch(() => undefined);
        router.push("/login");
        router.refresh();
      }}
      onSelectAlertInstrument={(fdrNum) => {
        setSearchQuery(fdrNum);
        const params = new URLSearchParams(searchParams.toString());
        params.set("query", fdrNum);
        params.set("tab", "overview");
        router.push(`/fdr?${params.toString()}`);
      }}
      portfolioMetrics={{
        totalPledgedCapital: data.overview.totalPledgedCapital,
        activeInstrumentCount: data.overview.activeInstrumentCount,
        lienConfirmationRate: data.overview.lienConfirmationRate,
      }}
      contextualActions={
        <>
          <button
            type="button"
            onClick={refreshNow}
            disabled={isSyncing || isAuthBlocked}
            className="px-3 py-1.5 text-xs font-semibold rounded-lg border border-slate-200 dark:border-[#26364C] bg-white dark:bg-[#101A2B] hover:bg-slate-50 dark:hover:bg-[#142136] text-slate-700 dark:text-[#A5B5CA] dark:hover:text-[#F0F5FF] transition-colors flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
            title="Refresh Ledger & Metrics"
          >
            <span className={isSyncing ? "animate-spin" : ""}>↻</span>
            <span className="hidden sm:inline">Refresh</span>
          </button>

          <button
            type="button"
            disabled={exportingKey === "portfolio_digest:pdf" || isAuthBlocked || isDatabaseOffline}
            onClick={() => handleExportReport("portfolio_digest", "pdf")}
            className="px-3.5 py-1.5 text-xs font-semibold rounded-lg bg-[#3758F9] dark:bg-[#2F68E8] hover:bg-[#2B44C9] dark:hover:bg-[#4178F6] text-white dark:text-[#F0F5FF] border border-transparent dark:border-[#538BFF]/40 transition-colors flex items-center gap-1.5 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
          >
            <span>
              {exportingKey === "portfolio_digest:pdf" ? "Generating PDF..." : "↓ Export Ledger Statement (PDF)"}
            </span>
          </button>
        </>
      }
    >
      <div className="space-y-6">
        {/* Screen Reader Live Announcement */}
        <div className="sr-only" aria-live="polite" aria-atomic="true">
          {liveAnnouncement}
        </div>

        {/* Operational Integrity & Environment State Banners */}
        {initialStatus === "UNAUTHENTICATED" && (
          <div
            role="alert"
            className="px-4 py-3 rounded-xl border border-amber-300 dark:border-[#E8B45A]/35 bg-amber-50/90 dark:bg-[#151821] text-amber-950 dark:text-[#F0F5FF] flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs"
          >
            <div className="flex items-start gap-3">
              <span className="mt-1 h-2 w-2 rounded-full bg-amber-600 dark:bg-[#E8B45A] shrink-0" />
              <div>
                <p className="font-semibold text-sm text-amber-950 dark:text-[#F0F5FF]">Authentication Required</p>
                <p className="mt-0.5 text-amber-900 dark:text-[#A5B5CA]">
                  {initialError || "Sign in with an authorized institutional or scrutiny officer account to view live FDR records."}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => router.push("/login")}
              className="px-3.5 py-1.5 rounded-lg bg-amber-700 hover:bg-amber-800 dark:bg-[#E8B45A] dark:hover:bg-[#F0C473] text-white dark:text-[#080E1B] font-semibold shrink-0 cursor-pointer transition-colors"
            >
              Sign In →
            </button>
          </div>
        )}

        {initialStatus === "ACCESS_DENIED" && (
          <div
            role="alert"
            className="px-4 py-3 rounded-xl border border-rose-300 dark:border-[#E87982]/40 bg-rose-50/90 dark:bg-[#1A1320] text-rose-950 dark:text-[#F0F5FF] text-xs"
          >
            <p className="font-semibold text-sm dark:text-[#F29199]">Institutional Access Denied (403)</p>
            <p className="mt-0.5 text-rose-900 dark:text-[#A5B5CA]">
              {initialError || "Your authenticated session does not have permission to view this institutional scope."}
            </p>
          </div>
        )}

        {!isAuthBlocked && isDatabaseOffline && (
          <div
            role="alert"
            className="px-4 py-3.5 rounded-xl border border-rose-300 dark:border-[#E87982]/40 bg-rose-50/90 dark:bg-[#1A1320] text-rose-950 dark:text-[#F0F5FF] flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs"
          >
            <div>
              <p className="font-semibold text-sm flex items-center gap-2 dark:text-[#F29199]">
                <span className="h-2 w-2 rounded-full bg-rose-600 dark:bg-[#E87982]" />
                Database Connection Unavailable — Degraded Read State
              </p>
              <p className="mt-0.5 text-rose-900 dark:text-[#A5B5CA]">
                {syncError || initialError || "PostgreSQL repository could not be reached. Live metrics are suspended and zero synthetic fallback data is substituted in production mode."}
              </p>
              {lastSuccessfulSyncTime && (
                <p className="mt-1 font-mono text-[11px] text-rose-800 dark:text-[#91A4BE]">
                  Last verified snapshot retained from: {lastSuccessfulSyncTime.toLocaleTimeString("en-IN")}
                </p>
              )}
            </div>
            <button
              type="button"
              onClick={refreshNow}
              disabled={isSyncing}
              className="px-3.5 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 dark:bg-[#C94853] dark:hover:bg-[#D95964] text-white font-semibold shrink-0 cursor-pointer disabled:opacity-50"
            >
              {isSyncing ? "Reconnecting..." : "Retry Connection"}
            </button>
          </div>
        )}

        {!isAuthBlocked && !isDatabaseOffline && syncState === "STALE" && (
          <div
            role="status"
            className="px-4 py-2.5 rounded-xl border border-amber-300 dark:border-[#E8B45A]/35 bg-amber-50/80 dark:bg-[#151821] text-amber-950 dark:text-[#F0F5FF] flex items-center justify-between gap-3 text-xs"
          >
            <span>
              <strong className="dark:text-[#E8B45A]">Stale Telemetry Notice:</strong>{" "}
              <span className="dark:text-[#A5B5CA]">Snapshot age exceeded 45 seconds. Click Sync Now to refresh from PostgreSQL.</span>
            </span>
            <button
              type="button"
              onClick={refreshNow}
              disabled={isSyncing}
              className="px-3 py-1 rounded-lg bg-amber-600 hover:bg-amber-700 dark:bg-[#E8B45A] dark:hover:bg-[#F0C473] text-white dark:text-[#080E1B] font-semibold shrink-0 cursor-pointer"
            >
              Sync Now
            </button>
          </div>
        )}

        {(data.source === "synthetic_seed" || syntheticDemoMode) && (
          <div
            role="status"
            className="px-4 py-3 rounded-xl border border-amber-300 dark:border-[#E8B45A]/35 bg-amber-50/80 dark:bg-[#151821] text-amber-950 dark:text-[#F0F5FF] text-xs flex items-center justify-between gap-3"
          >
            <span>
              <strong className="dark:text-[#E8B45A]">SYNTHETIC DEMONSTRATION MODE ACTIVE:</strong>{" "}
              <span className="dark:text-[#A5B5CA]">Explicit environment flag <code className="font-mono">ENABLE_SYNTHETIC_DEMO_MODE=true</code> enabled. Metrics marked as synthetic are non-production fixtures.</span>
            </span>
          </div>
        )}

        {/* Operational Metrics Ribbon for Register & Workflow queues */}
        {(currentTab === "register" || currentTab === "releases" || currentTab === "alerts") && (
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
            <div
              className={`p-4 rounded-xl border border-[#E5E7EB] dark:border-[#26364C] bg-white dark:bg-[#101A2B] transition-all duration-300 ${
                changedFields.has("totalPledgedCapital") || changedFields.has("activeInstrumentCount")
                  ? "ring-2 ring-[#538BFF] bg-blue-50/40 dark:bg-[#142136]"
                  : ""
              }`}
            >
              <span className="text-[11px] font-semibold text-[#6B7280] dark:text-[#91A4BE] uppercase tracking-wider block font-sans">
                Total Pledged Capital
              </span>
              <span className="text-2xl font-bold text-[#111827] dark:text-[#F0F5FF] font-sans mt-1.5 block tabular-nums">
                {formatCurrency(data.overview.totalPledgedCapital)}
              </span>
              <span className="text-xs text-[#3758F9] dark:text-[#538BFF] font-medium mt-1 block font-sans">
                {data.overview.activeInstrumentCount} Institutional Deposits
              </span>
            </div>

            <div
              className={`p-4 rounded-xl border border-[#E5E7EB] dark:border-[#26364C] bg-white dark:bg-[#101A2B] transition-all duration-300 ${
                changedFields.has("upcomingMaturitiesCount30D")
                  ? "ring-2 ring-[#E8B45A] bg-amber-50/40 dark:bg-[#142136]"
                  : ""
              }`}
            >
              <span className="text-[11px] font-semibold text-amber-800 dark:text-[#E8B45A] uppercase tracking-wider block font-sans">
                Maturity Window (30D)
              </span>
              <span className="text-2xl font-bold text-amber-900 dark:text-[#F0F5FF] font-sans mt-1.5 block tabular-nums">
                {data.overview.upcomingMaturitiesCount30D} Deposit
                {data.overview.upcomingMaturitiesCount30D === 1 ? "" : "s"}
              </span>
              <span className="text-xs text-[#6B7280] dark:text-[#A5B5CA] font-medium mt-1 block font-sans">
                {data.overview.maturedPendingFollowupCount > 0
                  ? `${data.overview.maturedPendingFollowupCount} overdue for action`
                  : "Next deadline within 30 days"}
              </span>
            </div>

            <div
              className={`p-4 rounded-xl border border-[#E5E7EB] dark:border-[#26364C] bg-white dark:bg-[#101A2B] transition-all duration-300 ${
                changedFields.has("lienConfirmationRate")
                  ? "ring-2 ring-[#36C995] bg-emerald-50/40 dark:bg-[#142136]"
                  : ""
              }`}
            >
              <span className="text-[11px] font-semibold text-emerald-800 dark:text-[#36C995] uppercase tracking-wider block font-sans">
                Bank Lien Marked
              </span>
              <span className="text-2xl font-bold text-emerald-800 dark:text-[#36C995] font-sans mt-1.5 block tabular-nums">
                {data.overview.lienConfirmationRate}%
              </span>
              <span className="text-xs text-[#6B7280] dark:text-[#A5B5CA] font-medium mt-1 block font-sans">
                {data.instruments.filter((i) => i.isLienMarked).length} of{" "}
                {data.overview.activeInstrumentCount} confirmed by bank
              </span>
            </div>

            <div
              className={`p-4 rounded-xl border border-[#E5E7EB] dark:border-[#26364C] bg-white dark:bg-[#101A2B] transition-all duration-300 ${
                changedFields.has("openReleaseRequestsCount")
                  ? "ring-2 ring-[#538BFF] bg-blue-50/40 dark:bg-[#142136]"
                  : ""
              }`}
            >
              <span className="text-[11px] font-semibold text-[#6B7280] dark:text-[#91A4BE] uppercase tracking-wider block font-sans">
                Pending Release Petitions
              </span>
              <span className="text-2xl font-bold text-[#111827] dark:text-[#F0F5FF] font-sans mt-1.5 block tabular-nums">
                {data.overview.openReleaseRequestsCount} Request
                {data.overview.openReleaseRequestsCount === 1 ? "" : "s"}
              </span>
              <span className="text-xs text-[#6B7280] dark:text-[#A5B5CA] font-medium mt-1 block font-sans">
                {data.openReleaseRequests.length > 0
                  ? `${formatCurrency(
                      data.openReleaseRequests.reduce((a, b) => a + b.requestedAmount, 0)
                    )} pending review`
                  : "No active release requests"}
              </span>
            </div>
          </div>
        )}

        {/* Critical Alerts Banner (Display on Alerts desk or Command Center overview only) */}
        {(currentTab === "alerts" || currentTab === "overview") && data.criticalAlerts.length > 0 && (
          <div className="p-4 rounded-xl border border-rose-200 dark:border-[#E87982]/35 bg-rose-50/70 dark:bg-[#1A1320] space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold uppercase tracking-wider text-rose-800 dark:text-[#E87982] flex items-center gap-1.5 font-sans">
                <span className="h-2 w-2 rounded-full bg-rose-600 dark:bg-[#E87982]" />
                Critical Statutory Escalations ({data.criticalAlerts.length})
              </span>
              <button
                type="button"
                onClick={() => router.push("/fdr?tab=alerts")}
                className="text-xs font-semibold text-rose-700 dark:text-[#F29199] hover:underline font-sans cursor-pointer"
              >
                View in Alerts Desk →
              </button>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5 text-xs font-sans">
              {data.criticalAlerts.slice(0, 2).map((alert) => (
                <div
                  key={alert.id}
                  className="p-3 rounded-xl bg-white dark:bg-[#101A2B] border border-rose-200 dark:border-[#E87982]/25"
                >
                  <p className="font-semibold text-rose-950 dark:text-[#F0F5FF]">{alert.title}</p>
                  <p className="text-[11px] text-rose-800 dark:text-[#A5B5CA] mt-0.5">
                    {alert.description}
                  </p>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* PAGE 1: REGULATORY COMMAND CENTER OVERVIEW */}
        {currentTab === "overview" && (
          <RegulatoryCommandCenter
            data={data}
            databaseOffline={isDatabaseOffline}
            connectivityStatus={connectivityStatus}
            onOpenWorkbench={(fdrId) => router.push(`/fdr?tab=workbench&fdrId=${fdrId}`)}
            onNavigateTab={(tab) => router.push(`/fdr?tab=${tab}`)}
            formatCurrency={formatCurrency}
            formatDate={formatDate}
          />
        )}

        {/* PAGE 4: MASTER FDR REGISTER */}
        {currentTab === "register" && (
          <div className="space-y-6">
            <div className="bg-white dark:bg-[#101A2B] border border-[#E5E7EB] dark:border-[#26364C] rounded-xl p-5 space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-[#E5E7EB] dark:border-[#26364C] pb-3.5">
                <div>
                  <h2 className="text-sm font-bold text-[#111827] dark:text-[#F0F5FF] font-sans flex items-center gap-2">
                    <span className="h-2 w-2 rounded-full bg-[#3758F9] dark:bg-[#538BFF]" />
                    <span>Master Security Deposit &amp; FDR Register</span>
                  </h2>
                  <p className="text-xs text-[#6B7280] dark:text-[#A5B5CA] mt-0.5">
                    Searchable ledger of all institutional fixed deposit receipts, bank liens, and principal sums
                  </p>
                </div>

                {/* Search & Filter Toolbar */}
                <div className="flex items-center gap-2 flex-wrap">
                  <input
                    type="text"
                    placeholder="Search certificate, bank, or IFSC..."
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    className="px-3 py-1.5 text-xs rounded-lg border border-[#E5E7EB] dark:border-[#26364C] bg-[#F8FAFC] dark:bg-[#0B1423] text-[#111827] dark:text-[#F0F5FF] placeholder:text-[#9CA3AF] dark:placeholder:text-[#91A4BE]/70 focus:outline-none focus:border-[#538BFF] focus:bg-white dark:focus:bg-[#0B1423] w-64 font-sans"
                  />

                  <select
                    value={statusFilter}
                    onChange={(e) => setStatusFilter(e.target.value)}
                    className="px-2.5 py-1.5 text-xs rounded-lg border border-[#E5E7EB] dark:border-[#26364C] bg-[#F8FAFC] dark:bg-[#0B1423] text-[#374151] dark:text-[#F0F5FF] focus:outline-none focus:border-[#538BFF] font-sans cursor-pointer"
                  >
                    <option value="ALL" className="dark:bg-[#101A2B]">All Statuses</option>
                    <option value="ACTION_REQUIRED" className="dark:bg-[#101A2B]">Action Required</option>
                    <option value="DUE_SOON" className="dark:bg-[#101A2B]">Due Soon (&lt;60D)</option>
                    <option value="BLOCKED" className="dark:bg-[#101A2B]">Blocked</option>
                    <option value="VERIFIED" className="dark:bg-[#101A2B]">Verified Only</option>
                    <option value="EXPIRED" className="dark:bg-[#101A2B]">Expired</option>
                    <option value="LIEN_MISSING" className="dark:bg-[#101A2B]">Missing Lien</option>
                    <option value="PENDING_VERIFICATION" className="dark:bg-[#101A2B]">Pending Verification</option>
                  </select>

                  <span className="text-xs text-[#6B7280] dark:text-[#91A4BE] font-sans ml-1 tabular-nums">
                    {filteredInstruments.length} records
                  </span>
                </div>
              </div>

              {/* Quick Filter Command Pills */}
              <div className="flex items-center gap-2 flex-wrap pt-0.5 font-sans text-xs">
                <button
                  type="button"
                  onClick={() => setStatusFilter("ALL")}
                  className={`px-3 py-1.5 rounded-lg font-medium transition-colors cursor-pointer flex items-center gap-1.5 border ${
                    statusFilter === "ALL"
                      ? "bg-[#3758F9] dark:bg-[#2F68E8] text-white border-transparent dark:border-[#538BFF]/40"
                      : "bg-[#F3F4F6] dark:bg-[#0B1423] text-[#4B5563] dark:text-[#A5B5CA] hover:text-[#111827] dark:hover:text-[#F0F5FF] border-[#E5E7EB] dark:border-[#26364C]"
                  }`}
                >
                  <span>All</span>
                  <span className="opacity-75 tabular-nums text-[11px]">({quickFilterCounts.all})</span>
                </button>

                <button
                  type="button"
                  onClick={() => setStatusFilter("ACTION_REQUIRED")}
                  className={`px-3 py-1.5 rounded-lg font-medium transition-colors cursor-pointer flex items-center gap-1.5 border ${
                    statusFilter === "ACTION_REQUIRED"
                      ? "bg-amber-600 dark:bg-[#E8B45A] text-white dark:text-[#080E1B] border-transparent"
                      : "bg-amber-50 dark:bg-[#0B1423] text-amber-800 dark:text-[#E8B45A] hover:bg-amber-100 dark:hover:bg-[#142136] border-amber-200 dark:border-[#E8B45A]/30"
                  }`}
                >
                  <span className="h-1.5 w-1.5 rounded-full bg-current" />
                  <span>Action Required</span>
                  <span className="opacity-75 tabular-nums text-[11px]">({quickFilterCounts.actionRequired})</span>
                </button>

                <button
                  type="button"
                  onClick={() => setStatusFilter("DUE_SOON")}
                  className={`px-3 py-1.5 rounded-lg font-medium transition-colors cursor-pointer flex items-center gap-1.5 border ${
                    statusFilter === "DUE_SOON" || statusFilter === "MATURING_SOON"
                      ? "bg-amber-600 dark:bg-[#E8B45A] text-white dark:text-[#080E1B] border-transparent"
                      : "bg-[#F3F4F6] dark:bg-[#0B1423] text-[#4B5563] dark:text-[#A5B5CA] hover:text-[#111827] dark:hover:text-[#F0F5FF] border-[#E5E7EB] dark:border-[#26364C]"
                  }`}
                >
                  <span>Due Soon (&lt;60D)</span>
                  <span className="opacity-75 tabular-nums text-[11px]">({quickFilterCounts.dueSoon})</span>
                </button>

                <button
                  type="button"
                  onClick={() => setStatusFilter("BLOCKED")}
                  className={`px-3 py-1.5 rounded-lg font-medium transition-colors cursor-pointer flex items-center gap-1.5 border ${
                    statusFilter === "BLOCKED"
                      ? "bg-rose-600 dark:bg-[#E87982] text-white dark:text-[#080E1B] border-transparent"
                      : "bg-rose-50 dark:bg-[#0B1423] text-rose-700 dark:text-[#E87982] hover:bg-rose-100 dark:hover:bg-[#142136] border-rose-200 dark:border-[#E87982]/30"
                  }`}
                >
                  <span className="h-1.5 w-1.5 rounded-full bg-current" />
                  <span>Blocked</span>
                  <span className="opacity-75 tabular-nums text-[11px]">({quickFilterCounts.blocked})</span>
                </button>

                <button
                  type="button"
                  onClick={() => setStatusFilter("VERIFIED")}
                  className={`px-3 py-1.5 rounded-lg font-medium transition-colors cursor-pointer flex items-center gap-1.5 border ${
                    statusFilter === "VERIFIED"
                      ? "bg-emerald-600 dark:bg-[#36C995] text-white dark:text-[#080E1B] border-transparent"
                      : "bg-emerald-50 dark:bg-[#0B1423] text-emerald-700 dark:text-[#36C995] hover:bg-emerald-100 dark:hover:bg-[#142136] border-emerald-200 dark:border-[#36C995]/30"
                  }`}
                >
                  <span className="h-1.5 w-1.5 rounded-full bg-current" />
                  <span>Verified</span>
                  <span className="opacity-75 tabular-nums text-[11px]">({quickFilterCounts.verified})</span>
                </button>
              </div>

              <div className="transition-opacity duration-200">
                <DataTable
                  columns={tableColumns}
                  data={filteredInstruments}
                  keyExtractor={(item) => item.id}
                  selectedId={drawerInstrument?.id}
                  onRowClick={(item) => setDrawerInstrument(item)}
                />
              </div>
            </div>

            {/* Regulatory Safeguard Mandate */}
            <div className="p-4 rounded-xl border border-blue-200 dark:border-[#538BFF]/30 bg-blue-50/60 dark:bg-[#0D1A2F] flex items-start gap-3 text-xs text-blue-900 dark:text-[#A5B5CA] font-sans">
              <span className="text-[#3758F9] dark:text-[#538BFF] font-bold text-sm mt-0.5">ℹ</span>
              <div className="leading-relaxed">
                <strong className="text-blue-950 dark:text-[#F0F5FF] font-semibold">
                  Regulatory Safeguard Mandate (SIH26265):
                </strong>{" "}
                FDR deposits are held jointly between the Regional Officer and the Institution&apos;s
                Chairman/Secretary. In accordance with statutory norms, no premature encashment or
                lien release may occur without formal clearance from the Regulatory Scrutiny Board.
              </div>
            </div>
          </div>
        )}

        {/* TAB 2: MATURITY RADAR (PHASE 5.A) */}
        {currentTab === "maturity" && (
          <MaturityRadarView
            instruments={data.instruments}
            dataSource={data.source}
            onSelectInstrument={(fdrId) => router.push(`/fdr?tab=lifecycle&fdrId=${fdrId}`)}
            onOpenWorkbench={(fdrId) => router.push(`/fdr?tab=workbench&fdrId=${fdrId}`)}
            onOpenRenewalModal={(instrument) =>
              setRenewalModal({
                isOpen: true,
                instrument,
                tenureMonths: 60,
                remarks: "",
              })
            }
            onAssignReviewer={(fdrId) =>
              setAssignReviewerModal({
                isOpen: true,
                fdrId,
                officerId: "",
                officerName: "",
                officerRole: "Regulatory Scrutiny Officer",
                isSubmitting: false,
              })
            }
            showToast={showToast}
          />
        )}

        {/* TAB 3: RENEWAL & REPLACEMENT */}
        {currentTab === "renewals" && (
          <RenewalsPipelineView
            instruments={data.instruments}
            isAuthBlocked={isAuthBlocked}
            isDatabaseOffline={isDatabaseOffline}
            onOpenRenewalModal={(instrument) =>
              setRenewalModal({
                isOpen: true,
                instrument,
                tenureMonths: 60,
                remarks: "",
              })
            }
            onOpenLifecycle={(fdrId) => router.push(`/fdr?tab=lifecycle&fdrId=${fdrId}`)}
            onOpenWorkbench={(fdrId) => router.push(`/fdr?tab=workbench&fdrId=${fdrId}`)}
            formatCurrency={formatCurrency}
            formatDate={formatDate}
          />
        )}

        {/* TAB 4: RELEASE-READINESS DOSSIER (PHASE 5.D) */}
        {currentTab === "releases" && (
          <ReleaseReadinessView
            currentRole={activeUserRole}
            onOpenWorkbench={(fdrId) => router.push(`/fdr?tab=workbench&fdrId=${fdrId}`)}
            showToast={showToast}
          />
        )}

        {/* TAB 5: ALERTS & ESCALATIONS */}
        {currentTab === "alerts" && (
          <div className="space-y-6">
            <div className="bg-white dark:bg-[#101A2B] border border-[#E5E7EB] dark:border-[#26364C] rounded-xl p-5 space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-[#E5E7EB] dark:border-[#26364C] pb-3.5">
                <div>
                  <h2 className="text-base font-bold text-[#111827] dark:text-[#F0F5FF]">
                    Statutory Escalations &amp; Deficiencies
                  </h2>
                  <p className="text-xs text-[#6B7280] dark:text-[#A5B5CA] mt-0.5">
                    Persistent database-backed compliance alerts with automated deduplication
                  </p>
                </div>
                {persistentAlerts.length > 0 && (
                  <button
                    type="button"
                    onClick={async () => {
                      const ok = await resolveAllAlertsList();
                      if (ok) {
                        showToast({
                          title: "All Alerts Resolved",
                          message: "All open statutory notices marked as resolved.",
                          type: "success",
                        });
                      }
                    }}
                    className="px-3.5 py-1.5 text-xs font-semibold rounded-lg border border-[#E5E7EB] dark:border-[#26364C] bg-[#F8FAFC] dark:bg-[#142136] text-[#374151] dark:text-[#A5B5CA] hover:bg-[#F3F4F6] dark:hover:bg-[#1B2C47] hover:text-[#111827] dark:hover:text-[#F0F5FF] transition-colors cursor-pointer"
                  >
                    Resolve All Alerts
                  </button>
                )}
              </div>

              <div className="space-y-3">
                {persistentAlerts.length === 0 ? (
                  <div className="py-10 px-6 text-center text-[#6B7280] dark:text-[#A5B5CA] font-sans text-xs bg-[#F8FAFC] dark:bg-[#0B1423] rounded-xl border border-dashed border-[#E5E7EB] dark:border-[#26364C] space-y-2">
                    <span className="text-2xl block text-emerald-600 dark:text-[#36C995]">✓</span>
                    <p className="text-sm font-semibold text-slate-900 dark:text-[#F0F5FF]">No Active Escalations</p>
                    <p>All statutory compliance alerts and deficiencies are currently resolved.</p>
                  </div>
                ) : (
                  persistentAlerts.map((alert) => (
                    <div
                      key={alert.id}
                      className={`p-4 rounded-xl border flex flex-col sm:flex-row sm:items-start justify-between gap-4 ${
                        alert.severity === "CRITICAL"
                          ? "border-rose-200 dark:border-[#E87982]/35 bg-rose-50/70 dark:bg-[#1A1320]"
                          : "border-amber-200 dark:border-[#E8B45A]/35 bg-amber-50/70 dark:bg-[#161923]"
                      }`}
                    >
                      <div className="space-y-1">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span
                            className={`text-[10px] font-sans font-semibold px-2 py-0.5 rounded-md ${
                              alert.severity === "CRITICAL"
                                ? "bg-rose-600 dark:bg-[#E87982] text-white dark:text-[#080E1B]"
                                : "bg-amber-600 dark:bg-[#E8B45A] text-white dark:text-[#080E1B]"
                            }`}
                          >
                            {alert.severity}
                          </span>
                          <span className="font-semibold text-[#111827] dark:text-[#F0F5FF] text-xs">
                            {alert.title}
                          </span>
                        </div>
                        <p className="text-xs text-[#374151] dark:text-[#A5B5CA]">
                          {alert.description}
                        </p>
                        <p className="text-[11px] text-[#6B7280] dark:text-[#91A4BE] font-sans">
                          Institution: {alert.institutionName} • Detected:{" "}
                          {formatDate(alert.createdAt)}
                        </p>
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={async () => {
                            const ok = await resolveAlertItem(alert.id);
                            if (ok) {
                              showToast({
                                title: "Alert Resolved",
                                message: `Compliance notice for ${alert.title} resolved.`,
                                type: "success",
                              });
                            }
                          }}
                          className="px-2.5 py-1 text-xs font-semibold rounded-lg border border-[#E5E7EB] dark:border-[#26364C] bg-white dark:bg-[#142136] text-[#374151] dark:text-[#A5B5CA] hover:bg-[#F3F4F6] dark:hover:bg-[#1B2C47] dark:hover:text-[#F0F5FF] cursor-pointer"
                        >
                          Resolve Alert
                        </button>

                        <button
                          type="button"
                          onClick={async () => {
                            const result = await issueAlertNoticeItem(alert.id);
                            if (result.ok) {
                              showToast({
                                title: "Escalation Notice Logged",
                                message: result.message || `Formal regulatory notice recorded for ${alert.institutionName}.`,
                                type: "warning",
                              });
                            } else {
                              showToast({
                                title: "Notice Dispatch Failed",
                                message: result.message || "Unable to persist escalation notice in audit ledger.",
                                type: "error",
                              });
                            }
                          }}
                          className="px-2.5 py-1 text-xs font-semibold rounded-lg bg-[#3758F9] dark:bg-[#2F68E8] hover:bg-[#2B44C9] dark:hover:bg-[#4178F6] text-white cursor-pointer"
                        >
                          Issue Notice
                        </button>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>
        )}

        {/* TAB 6: AUDIT TRAIL */}
        {currentTab === "audit" && (
          <VerificationAuditView
            events={data.recentAuditEvents}
            isAuthBlocked={isAuthBlocked}
            isDatabaseOffline={isDatabaseOffline}
          />
        )}

        {/* TAB 7: TRUST GUARD */}
        {currentTab === "trust-guard" && (() => {
          const compositeRisk = calculateCompositeFdrRisk(
            "global-scope",
            data.unresolvedDiscrepancies
          );

          const fdrNumberSeen = new Map<string, number>();
          for (const inst of data.instruments) {
            const key = inst.fdrNumber.trim().toUpperCase();
            fdrNumberSeen.set(key, (fdrNumberSeen.get(key) || 0) + 1);
          }
          const duplicateNumberCount = Array.from(fdrNumberSeen.values()).filter((c) => c > 1).length;
          const duplicateFindingsCount = data.unresolvedDiscrepancies.filter((rf) =>
            rf.riskCode?.toUpperCase().includes("DUPLICATE")
          ).length;
          const totalCollisions = Math.max(duplicateNumberCount, duplicateFindingsCount);

          const ifscPattern = /^[A-Z]{4}0[A-Z0-9]{6}$/;
          const validIfscCount = data.instruments.filter((i) =>
            ifscPattern.test((i.ifscCode || "").trim().toUpperCase())
          ).length;
          const totalInstCount = data.instruments.length;
          const ifscPct = totalInstCount > 0 ? Math.round((validIfscCount / totalInstCount) * 100) : null;
          const unconfirmedLiensCount = data.instruments.filter((i) => !i.isLienMarked).length;

          const tierColorMap = {
            LOW: "text-emerald-800 dark:text-[#36C995] bg-emerald-50 dark:bg-[#36C995]/12 border-emerald-200 dark:border-[#36C995]/30",
            MEDIUM: "text-amber-800 dark:text-[#E8B45A] bg-amber-50 dark:bg-[#E8B45A]/12 border-amber-200 dark:border-[#E8B45A]/30",
            HIGH: "text-orange-800 dark:text-[#E8B45A] bg-orange-50 dark:bg-[#E8B45A]/16 border-orange-200 dark:border-[#E8B45A]/40",
            CRITICAL: "text-rose-800 dark:text-[#E87982] bg-rose-50 dark:bg-[#E87982]/12 border-rose-200 dark:border-[#E87982]/30",
          };

          return (
            <div className="space-y-6">
              {/* Trust Guard Overview & Forensic Risk Score */}
              <div className="bg-white dark:bg-[#101A2B] border border-[#E5E7EB] dark:border-[#26364C] rounded-xl p-6 space-y-6">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                  <div>
                    <h2 className="text-lg font-bold text-[#111827] dark:text-[#F0F5FF] flex items-center gap-2 flex-wrap">
                      FDR Trust Guard AI • Verification &amp; Explainable Risk Engine
                      <span className="text-[11px] font-sans px-2 py-0.5 rounded-md bg-blue-50 dark:bg-[#538BFF]/14 text-[#3758F9] dark:text-[#8FB4FF] border border-blue-200 dark:border-[#538BFF]/30 font-semibold">
                        Phase 3.7
                      </span>
                    </h2>
                    <p className="text-xs text-[#6B7280] dark:text-[#A5B5CA] mt-0.5">
                      Multi-pipeline forensic synthesis (Metadata, Barcode/QR, OCR, ELA, Layout, Seals &amp; Signatures) with decoupled weights
                    </p>
                  </div>

                  <div className="flex items-center gap-3 flex-wrap">
                    <button
                      type="button"
                      onClick={() => router.push("/fdr?tab=workbench")}
                      className="px-3.5 py-2 rounded-lg text-xs font-semibold bg-[#3758F9] dark:bg-[#2F68E8] hover:bg-[#2B44C9] dark:hover:bg-[#4178F6] text-white flex items-center gap-1.5 transition-colors cursor-pointer"
                    >
                      <span>Forensic Workbench</span>
                    </button>

                    <button
                      type="button"
                      onClick={() =>
                        setBankVerifyModal((prev) => ({
                          ...prev,
                          isOpen: true,
                          fdrId: data.instruments[0]?.id || "",
                          latestResult: null,
                        }))
                      }
                      className="px-3.5 py-2 rounded-lg text-xs font-semibold bg-[#F8FAFC] dark:bg-[#142136] hover:bg-[#F3F4F6] dark:hover:bg-[#1B2C47] text-[#111827] dark:text-[#F0F5FF] border border-[#E5E7EB] dark:border-[#26364C] flex items-center gap-1.5 transition-colors cursor-pointer"
                    >
                      <span>Bank Gateway Sandbox</span>
                    </button>

                    {/* Composite Risk Score Badge */}
                    <div className={`p-3 rounded-xl border flex items-center gap-4 ${tierColorMap[compositeRisk.riskTier]}`}>
                      <div>
                        <span className="text-[10px] uppercase font-semibold tracking-wider block font-sans">
                          Composite Risk Index
                        </span>
                        <div className="flex items-baseline gap-1.5 mt-0.5">
                          <span className="text-2xl font-bold font-sans tabular-nums">
                            {compositeRisk.score}
                          </span>
                          <span className="text-xs font-medium opacity-75">/ 100</span>
                        </div>
                      </div>
                      <div className="border-l pl-3 border-current/20">
                        <span className="text-xs font-bold font-sans uppercase px-2 py-0.5 rounded-md bg-current/10 inline-block">
                          {compositeRisk.riskTier} TIER
                        </span>
                        <span className="text-[11px] block mt-1 font-medium max-w-[160px] truncate" title={compositeRisk.statusLabel}>
                          {compositeRisk.statusLabel}
                        </span>
                      </div>
                    </div>
                  </div>
                </div>

                {/* 3 Metric Pillars (Derived strictly from persisted scoped instruments and risk findings) */}
                <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                  <div className="p-4 rounded-xl border border-[#E5E7EB] dark:border-[#26364C] bg-[#F8FAFC] dark:bg-[#0B1423]">
                    <span className={`text-[11px] font-sans font-semibold uppercase tracking-wider block ${totalCollisions > 0 ? "text-rose-700 dark:text-[#E87982]" : "text-emerald-700 dark:text-[#36C995]"}`}>
                      Duplicate Scan
                    </span>
                    <span className="text-xl font-bold text-[#111827] dark:text-[#F0F5FF] mt-1 block tabular-nums">
                      {totalInstCount === 0
                        ? "No Instruments"
                        : `${totalCollisions} Collision${totalCollisions === 1 ? "" : "s"}`}
                    </span>
                    <span className="text-xs text-[#6B7280] dark:text-[#A5B5CA] mt-0.5 block">
                      {totalInstCount === 0
                        ? "Awaiting registered FDR certificates"
                        : totalCollisions > 0
                        ? "Duplicate FDR certificate pattern flagged across scope"
                        : `Scanned ${totalInstCount} registered instruments in scope`}
                    </span>
                  </div>

                  <div className="p-4 rounded-xl border border-[#E5E7EB] dark:border-[#26364C] bg-[#F8FAFC] dark:bg-[#0B1423]">
                    <span className="text-[11px] font-sans font-semibold uppercase tracking-wider text-[#3758F9] dark:text-[#538BFF] block">
                      IFSC Syntax Check
                    </span>
                    <span className="text-xl font-bold text-[#111827] dark:text-[#F0F5FF] mt-1 block tabular-nums">
                      {ifscPct === null ? "No Data" : `${ifscPct}% Valid Format`}
                    </span>
                    <span className="text-xs text-[#6B7280] dark:text-[#A5B5CA] mt-0.5 block">
                      {totalInstCount === 0
                        ? "No active IFSC records to validate"
                        : `${validIfscCount} of ${totalInstCount} match RBI 11-char IFSC structure`}
                    </span>
                  </div>

                  <div className="p-4 rounded-xl border border-[#E5E7EB] dark:border-[#26364C] bg-[#F8FAFC] dark:bg-[#0B1423]">
                    <span className="text-[11px] font-sans font-semibold uppercase tracking-wider text-amber-800 dark:text-[#E8B45A] block">
                      Unconfirmed Liens
                    </span>
                    <span className="text-xl font-bold text-amber-900 dark:text-[#F0F5FF] mt-1 block tabular-nums">
                      {unconfirmedLiensCount} Unverified
                    </span>
                    <span className="text-xs text-[#6B7280] dark:text-[#A5B5CA] mt-0.5 block">
                      Awaiting branch endorsement certificate
                    </span>
                  </div>
                </div>

                {/* Regulatory Disclaimer Banner */}
                <div className="p-3.5 rounded-xl border border-blue-200 dark:border-[#538BFF]/30 bg-blue-50/70 dark:bg-[#0D1A2F] text-xs text-blue-900 dark:text-[#A5B5CA] flex items-start gap-3">
                  <span className="text-sm text-[#3758F9] dark:text-[#538BFF] font-bold select-none mt-0.5">§</span>
                  <div>
                    <span className="font-semibold text-[#3758F9] dark:text-[#F0F5FF] block">Statutory Non-Prejudgment &amp; Anti-Forgery Notice:</span>
                    <p className="text-[11px] text-blue-800 dark:text-[#A5B5CA] mt-0.5 leading-relaxed">
                      {compositeRisk.disclaimer}
                    </p>
                  </div>
                </div>
              </div>

              {/* Unified Forensic Findings & Discrepancies Table */}
              <div className="bg-white dark:bg-[#101A2B] border border-[#E5E7EB] dark:border-[#26364C] rounded-xl p-6 space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-[#E5E7EB] dark:border-[#26364C] pb-3.5">
                  <div>
                    <h3 className="text-base font-bold text-[#111827] dark:text-[#F0F5FF] flex items-center gap-2 flex-wrap">
                      Unified Forensic Findings &amp; Discrepancy Ledger
                      <span className="text-xs font-sans font-semibold px-2.5 py-0.5 rounded-md bg-[#F3F4F6] dark:bg-[#142136] text-[#4B5563] dark:text-[#A5B5CA] border border-[#E5E7EB] dark:border-[#26364C]">
                        {data.unresolvedDiscrepancies.length} Active
                      </span>
                    </h3>
                    <p className="text-xs text-[#6B7280] dark:text-[#A5B5CA] mt-0.5">
                      Live discrepancy items synthesized across document forensics, barcode validation, OCR, ELA, and layout analysis
                    </p>
                  </div>
                </div>

                {data.unresolvedDiscrepancies.length === 0 ? (
                  <div className="py-10 px-6 text-center rounded-xl border border-dashed border-[#E5E7EB] dark:border-[#26364C] bg-[#F8FAFC] dark:bg-[#0B1423] space-y-2">
                    <p className="text-sm font-semibold text-[#111827] dark:text-[#F0F5FF]">
                      No Active Forensic Discrepancies Found
                    </p>
                    <p className="text-xs text-[#6B7280] dark:text-[#A5B5CA] mt-1 max-w-md mx-auto leading-relaxed">
                      All registered deposits pass automatic screening. Note: &quot;No indicators found&quot; does not imply authentic; direct bank SFMS verification remains statutory requirement.
                    </p>
                  </div>
                ) : (
                  <div className="space-y-3">
                    {data.unresolvedDiscrepancies.map((finding) => {
                      const category = finding.category || "GENERAL_DISCREPANCY";
                      const severity = finding.severity;

                      const categoryBadgeColor: Record<string, string> = {
                        AMOUNT_MISMATCH: "bg-rose-50 text-rose-700 border-rose-200 dark:bg-[#E87982]/14 dark:text-[#F29199] dark:border-[#E87982]/30",
                        QR_REFERENCE_MISMATCH: "bg-rose-50 text-rose-700 border-rose-200 dark:bg-[#E87982]/14 dark:text-[#F29199] dark:border-[#E87982]/30",
                        EXTERNAL_VERIFICATION_MISMATCH: "bg-rose-50 text-rose-700 border-rose-200 dark:bg-[#E87982]/14 dark:text-[#F29199] dark:border-[#E87982]/30",
                        EXTERNAL_VERIFICATION_UNAVAILABLE: "bg-blue-50 text-blue-700 border-blue-200 dark:bg-[#538BFF]/14 dark:text-[#8FB4FF] dark:border-[#538BFF]/30",
                        SEAL_SIGNATURE_ISSUE: "bg-purple-50 text-purple-700 border-purple-200 dark:bg-[#B59AFF]/14 dark:text-[#C8B4FF] dark:border-[#B59AFF]/30",
                        ELA_ANOMALY: "bg-amber-50 text-amber-700 border-amber-200 dark:bg-[#E8B45A]/14 dark:text-[#F0C473] dark:border-[#E8B45A]/30",
                        LAYOUT_INCONSISTENCY: "bg-orange-50 text-orange-700 border-orange-200 dark:bg-[#E8B45A]/14 dark:text-[#F0C473] dark:border-[#E8B45A]/30",
                        DATE_INCONSISTENCY: "bg-yellow-50 text-yellow-800 border-yellow-200 dark:bg-[#E8B45A]/14 dark:text-[#F0C473] dark:border-[#E8B45A]/30",
                        METADATA_REVIEW_INDICATOR: "bg-indigo-50 text-indigo-700 border-indigo-200 dark:bg-[#B59AFF]/14 dark:text-[#C8B4FF] dark:border-[#B59AFF]/30",
                        OCR_UNCERTAINTY: "bg-cyan-50 text-cyan-700 border-cyan-200 dark:bg-[#23B8C8]/14 dark:text-[#4ED2E0] dark:border-[#23B8C8]/30",
                        GENERAL_DISCREPANCY: "bg-gray-50 text-gray-700 border-gray-200 dark:bg-[#142136] dark:text-[#A5B5CA] dark:border-[#26364C]",
                      };

                      return (
                        <div
                          key={finding.id}
                          className="p-4 rounded-xl border border-[#E5E7EB] dark:border-[#26364C] bg-[#F8FAFC] dark:bg-[#0B1423] space-y-2.5 transition-all hover:border-blue-200 dark:hover:border-[#538BFF]/40"
                        >
                          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                            <div className="flex items-center gap-2 flex-wrap">
                              {/* Severity Badge */}
                              <span
                                className={`text-[10px] font-sans font-semibold px-2 py-0.5 rounded-md ${
                                  severity === "CRITICAL"
                                    ? "bg-rose-600 dark:bg-[#E87982] text-white dark:text-[#080E1B]"
                                    : severity === "WARNING"
                                    ? "bg-amber-600 dark:bg-[#E8B45A] text-white dark:text-[#080E1B]"
                                    : "bg-[#3758F9] dark:bg-[#538BFF] text-white dark:text-[#080E1B]"
                                }`}
                              >
                                {severity}
                              </span>

                              {/* Category Badge */}
                              <span
                                className={`text-[10px] font-sans font-semibold px-2 py-0.5 rounded-md border ${
                                  categoryBadgeColor[category] || categoryBadgeColor.GENERAL_DISCREPANCY
                                }`}
                              >
                                {category.replace(/_/g, " ")}
                              </span>

                              {/* Source Analysis */}
                              {finding.sourceAnalysis && (
                                <span className="text-[10px] font-mono text-[#6B7280] dark:text-[#91A4BE] bg-white dark:bg-[#142136] border border-[#E5E7EB] dark:border-[#26364C] px-2 py-0.5 rounded-md">
                                  SRC: {finding.sourceAnalysis.replace(/_/g, " ")}
                                </span>
                              )}

                              {/* Rule Key */}
                              {finding.ruleKey && (
                                <span className="text-[10px] font-mono text-[#9CA3AF] dark:text-[#91A4BE]">
                                  #{finding.ruleKey}
                                </span>
                              )}
                            </div>

                            {/* Action to Scrutinize & Resolve */}
                            <button
                              type="button"
                              onClick={() =>
                                setResolveFindingModal({
                                  isOpen: true,
                                  finding,
                                  decision: "BANK_CONFIRMED",
                                  justification: "",
                                  isSubmitting: false,
                                })
                              }
                              className="px-3 py-1 text-xs font-semibold rounded-lg border border-blue-200 dark:border-[#538BFF]/35 bg-blue-50 dark:bg-[#538BFF]/14 text-[#3758F9] dark:text-[#8FB4FF] hover:bg-blue-100 dark:hover:bg-[#538BFF]/22 transition-colors shrink-0 cursor-pointer"
                            >
                              Scrutinize &amp; Resolve →
                            </button>
                          </div>

                          {/* Description */}
                          <p className="text-xs text-[#111827] dark:text-[#F0F5FF] font-medium">
                            {finding.description}
                          </p>

                          {/* Recommended Action */}
                          {finding.recommendedAction && (
                            <div className="text-[11px] text-blue-900 dark:text-[#A5B5CA] bg-blue-50/80 dark:bg-[#0D1A2F] p-2.5 rounded-lg border border-blue-200 dark:border-[#538BFF]/30">
                              <span className="font-semibold dark:text-[#F0F5FF]">Recommended Regulatory Action: </span>
                              {finding.recommendedAction}
                            </div>
                          )}

                          {/* Lineage footer */}
                          <div className="text-[11px] text-[#6B7280] dark:text-[#91A4BE] font-sans flex items-center justify-between border-t border-[#E5E7EB] dark:border-[#26364C] pt-2">
                            <span>
                              Instrument: <span className="font-mono">{finding.fdrNumber || "FDR Registry"}</span> • {finding.institutionName || "AICTE Registered"}
                            </span>
                            <span className="font-mono">
                              Logged: {new Date(finding.createdAt).toLocaleDateString("en-IN")}
                            </span>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          );
        })()}

        {/* TAB: FORENSIC VERIFICATION WORKBENCH (PHASE 3.9) */}
        {currentTab === "workbench" && (
          <FdrForensicWorkbench
            instruments={data.instruments}
            initialFdrId={searchParams.get("fdrId") || data.instruments[0]?.id}
            currentRole={activeUserRole}
            showToast={showToast}
            onOpenUploadModal={(fdrId) =>
              setUploadModal((prev) => ({
                ...prev,
                isOpen: true,
                fdrId,
                error: null,
              }))
            }
            onNavigateTab={(tab) => router.push(`/fdr?tab=${tab}`)}
          />
        )}

        {/* TAB: INSTRUMENT LIFECYCLE EXPLORER (PHASE 5.C) */}
        {currentTab === "lifecycle" && (
          <InstrumentLifecycleExplorer
            instruments={data.instruments}
            initialFdrId={searchParams.get("fdrId") || data.instruments[0]?.id}
            onOpenWorkbench={(fdrId) =>
              router.push(fdrId ? `/fdr?tab=workbench&fdrId=${fdrId}` : "/fdr?tab=workbench")
            }
            onOpenUploadModal={(fdrId) =>
              fdrId &&
              setUploadModal((prev) => ({
                ...prev,
                isOpen: true,
                fdrId,
                error: null,
              }))
            }
            showToast={showToast}
          />
        )}

        {/* PAGE 3A: PRIVATE DOCUMENT VAULT (/fdr?tab=documents) */}
        {currentTab === "documents" && (
          <DocumentVaultView
            instruments={data.instruments}
            initialFdrId={searchParams.get("fdrId") || data.instruments[0]?.id}
            recentUploads={recentUploads}
            isAuthBlocked={isAuthBlocked}
            isDatabaseOffline={isDatabaseOffline}
            onOpenUploadModal={(fdrId) =>
              setUploadModal((prev) => ({
                ...prev,
                isOpen: true,
                fdrId,
                error: null,
              }))
            }
            onOpenWorkbench={(fdrId) =>
              router.push(fdrId ? `/fdr?tab=workbench&fdrId=${fdrId}` : "/fdr?tab=workbench")
            }
            onOpenDiscrepancies={(fdrId) =>
              router.push(fdrId ? `/fdr?tab=discrepancies&fdrId=${fdrId}` : "/fdr?tab=discrepancies")
            }
            onSelectInstrument={(fdrId) =>
              router.push(fdrId ? `/fdr?tab=documents&fdrId=${fdrId}` : "/fdr?tab=documents")
            }
            showToast={showToast}
          />
        )}

        {/* PAGE 3B: DOCUMENT INTELLIGENCE / DISCREPANCY WORKBENCH (/fdr?tab=discrepancies) */}
        {currentTab === "discrepancies" && (
          <EvidenceDiscrepancyWorkbench
            instruments={data.instruments}
            initialFdrId={searchParams.get("fdrId") || data.instruments[0]?.id}
            documents={recentUploads}
            bankVerifications={[]}
            currentRole={activeUserRole}
            onOpenUploadModal={(fdrId) =>
              setUploadModal((prev) => ({
                ...prev,
                isOpen: true,
                fdrId,
                error: null,
              }))
            }
            showToast={showToast}
            onSelectInstrument={(fdrId) =>
              router.push(`/fdr?tab=discrepancies&fdrId=${fdrId}`)
            }
          />
        )}

        {/* TAB 9: REPORTS */}
        {currentTab === "reports" && (
          <div className="space-y-6">
            <div className="bg-white dark:bg-[#101A2B] border border-[#E5E7EB] dark:border-[#26364C] rounded-xl p-6 space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-[#E5E7EB] dark:border-[#26364C] pb-3.5">
                <div>
                  <h2 className="text-base font-bold text-[#111827] dark:text-[#F0F5FF]">
                    Statutory Regulatory Reports &amp; Export Engine
                  </h2>
                  <p className="text-xs text-[#6B7280] dark:text-[#A5B5CA] mt-0.5">
                    Authorized institution-scoped CSV schedules and PDF compliance digests (capped at 1,000 CSV / 200 PDF rows)
                  </p>
                </div>
                <span className="text-[11px] font-sans font-medium px-2.5 py-1 rounded-md bg-slate-100 dark:bg-[#142136] text-slate-700 dark:text-[#A5B5CA] border border-slate-200 dark:border-[#26364C]">
                  Source: {data.source === "synthetic_seed" ? "SYNTHETIC DEMO MODE" : "Live PostgreSQL"}
                </span>
              </div>

              {isAuthBlocked || isDatabaseOffline ? (
                <div className="p-5 rounded-xl border border-rose-200 dark:border-[#E87982]/35 bg-rose-50/70 dark:bg-[#1A1320] text-rose-900 dark:text-[#F29199] text-xs font-sans">
                  {isAuthBlocked
                    ? "Report exports are unavailable without an authorized session."
                    : "Report exports are suspended while the PostgreSQL repository is offline."}
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2">
                  <div className="p-4 rounded-xl border border-[#E5E7EB] dark:border-[#26364C] bg-[#F8FAFC] dark:bg-[#0B1423] space-y-3">
                    <h3 className="font-semibold text-sm text-[#111827] dark:text-[#F0F5FF]">
                      Comprehensive FDR Portfolio Digest
                    </h3>
                    <p className="text-xs text-[#6B7280] dark:text-[#A5B5CA]">
                      Authorized breakdown of {data.overview.activeInstrumentCount} registered certificates
                      ({formatCurrency(data.overview.totalPledgedCapital)}), principal sums, rates, and lien statuses.
                    </p>
                    <div className="flex items-center gap-2 flex-wrap">
                      <button
                        type="button"
                        disabled={exportingKey === "portfolio_digest:pdf"}
                        onClick={() => handleExportReport("portfolio_digest", "pdf")}
                        className="px-3.5 py-1.5 text-xs font-semibold rounded-lg bg-[#3758F9] dark:bg-[#2F68E8] hover:bg-[#2B44C9] dark:hover:bg-[#4178F6] text-white transition-colors cursor-pointer disabled:opacity-50"
                      >
                        {exportingKey === "portfolio_digest:pdf" ? "Generating PDF..." : "Download Digest (PDF)"}
                      </button>
                      <button
                        type="button"
                        disabled={exportingKey === "portfolio_digest:csv"}
                        onClick={() => handleExportReport("portfolio_digest", "csv")}
                        className="px-3.5 py-1.5 text-xs font-semibold rounded-lg border border-[#E5E7EB] dark:border-[#26364C] bg-white dark:bg-[#142136] hover:bg-[#F3F4F6] dark:hover:bg-[#1B2C47] text-[#111827] dark:text-[#F0F5FF] transition-colors cursor-pointer disabled:opacity-50"
                      >
                        {exportingKey === "portfolio_digest:csv" ? "Exporting CSV..." : "Download Digest (CSV)"}
                      </button>
                    </div>
                  </div>

                  <div className="p-4 rounded-xl border border-[#E5E7EB] dark:border-[#26364C] bg-[#F8FAFC] dark:bg-[#0B1423] space-y-3">
                    <h3 className="font-semibold text-sm text-[#111827] dark:text-[#F0F5FF]">
                      Statutory Maturity Escalation Brief
                    </h3>
                    <p className="text-xs text-[#6B7280] dark:text-[#A5B5CA]">
                      Focused schedule of certificates overdue or expiring within 90 days requiring renewal petitions.
                    </p>
                    <div className="flex items-center gap-2 flex-wrap">
                      <button
                        type="button"
                        disabled={exportingKey === "maturity_schedule:csv"}
                        onClick={() => handleExportReport("maturity_schedule", "csv")}
                        className="px-3.5 py-1.5 text-xs font-semibold rounded-lg bg-[#3758F9] dark:bg-[#2F68E8] hover:bg-[#2B44C9] dark:hover:bg-[#4178F6] text-white transition-colors cursor-pointer disabled:opacity-50"
                      >
                        {exportingKey === "maturity_schedule:csv" ? "Exporting CSV..." : "Export Schedule (CSV)"}
                      </button>
                      <button
                        type="button"
                        disabled={exportingKey === "maturity_schedule:pdf"}
                        onClick={() => handleExportReport("maturity_schedule", "pdf")}
                        className="px-3.5 py-1.5 text-xs font-semibold rounded-lg border border-[#E5E7EB] dark:border-[#26364C] bg-white dark:bg-[#142136] hover:bg-[#F3F4F6] dark:hover:bg-[#1B2C47] text-[#111827] dark:text-[#F0F5FF] transition-colors cursor-pointer disabled:opacity-50"
                      >
                        {exportingKey === "maturity_schedule:pdf" ? "Generating PDF..." : "Export Schedule (PDF)"}
                      </button>
                    </div>
                  </div>
                </div>
              )}
            </div>
          </div>
        )}
      </div>

      {/* Confirmation Modal */}
      <ConfirmDialog
        isOpen={confirmModal.isOpen}
        title={confirmModal.title}
        description={confirmModal.description}
        confirmLabel={confirmModal.confirmLabel}
        variant={confirmModal.variant}
        onConfirm={confirmModal.action}
        onCancel={() => setConfirmModal((prev) => ({ ...prev, isOpen: false }))}
      />

      {/* Renewal Submission Dialog */}
      <Dialog
        isOpen={renewalModal.isOpen}
        onClose={() =>
          setRenewalModal({ isOpen: false, instrument: null, tenureMonths: 60, remarks: "" })
        }
        title="Submit FDR Renewal Petition"
        description={`Certificate: ${renewalModal.instrument?.fdrNumber || ""} (${renewalModal.instrument?.institutionName || ""})`}
        maxWidth="md"
      >
        <div className="space-y-4">
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Mandated tenure extensions to maintain continuous security deposit lock-in under joint lien.
          </p>

          <div className="space-y-3 text-xs">
            <div>
              <label htmlFor="renewal-tenure-select" className="font-semibold text-slate-700 dark:text-[#A5B5CA] block mb-1">
                Requested Extension Tenure
              </label>
              <select
                id="renewal-tenure-select"
                value={renewalModal.tenureMonths}
                onChange={(e) =>
                  setRenewalModal((prev) => ({
                    ...prev,
                    tenureMonths: Number(e.target.value),
                  }))
                }
                className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-[#26364C] bg-white dark:bg-[#0B1423] text-slate-900 dark:text-[#F0F5FF] font-sans focus:border-[#538BFF] focus:outline-none focus:ring-1 focus:ring-[#538BFF]"
              >
                <option value={12} className="dark:bg-[#101A2B]">12 Months (1 Year)</option>
                <option value={36} className="dark:bg-[#101A2B]">36 Months (3 Years)</option>
                <option value={60} className="dark:bg-[#101A2B]">60 Months (5 Years - Standard)</option>
                <option value={96} className="dark:bg-[#101A2B]">96 Months (8 Years - Full Lock-in)</option>
              </select>
            </div>

            <div>
              <label htmlFor="renewal-remarks-textarea" className="font-semibold text-slate-700 dark:text-[#A5B5CA] block mb-1">
                Officer Remarks &amp; Bank Confirmation Note
              </label>
              <textarea
                id="renewal-remarks-textarea"
                rows={3}
                value={renewalModal.remarks}
                onChange={(e) =>
                  setRenewalModal((prev) => ({ ...prev, remarks: e.target.value }))
                }
                placeholder="e.g. Branch confirmation received for reinvestment at revised interest rate..."
                className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-[#26364C] bg-white dark:bg-[#0B1423] text-slate-900 dark:text-[#F0F5FF] placeholder:text-slate-400 dark:placeholder:text-[#91A4BE]/70 focus:border-[#538BFF] focus:outline-none focus:ring-1 focus:ring-[#538BFF]"
              />
            </div>
          </div>

          <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-200 dark:border-[#26364C]">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() =>
                setRenewalModal({ isOpen: false, instrument: null, tenureMonths: 60, remarks: "" })
              }
            >
              Cancel
            </Button>
            <Button
              type="button"
              variant="primary"
              size="sm"
              isLoading={isPending}
              disabled={isPending}
              onClick={handleRenewalSubmit}
            >
              Submit Renewal
            </Button>
          </div>
        </div>
      </Dialog>

      {/* Secure Document Ingestion Upload Dialog */}
      <Dialog
        isOpen={uploadModal.isOpen}
        onClose={() => setUploadModal((prev) => ({ ...prev, isOpen: false, isUploading: false, error: null }))}
        title="Ingest Document into Private Storage Vault"
        description="SIH26265 Secure Intake • Multi-tier binary signature and SHA-256 validation"
        maxWidth="lg"
      >
        <form onSubmit={handleUploadSubmit} className="space-y-4 text-xs">
          {uploadModal.error && (
            <div className="p-3 rounded-lg border border-rose-200 dark:border-[#E87982]/40 bg-rose-50 dark:bg-[#E87982]/12 text-rose-800 dark:text-[#F29199]">
              <p className="font-semibold">Ingestion Error</p>
              <p className="text-[11px] mt-0.5">{uploadModal.error}</p>
            </div>
          )}

          <div>
            <label htmlFor="upload-fdr-select" className="font-medium text-[#374151] dark:text-[#A5B5CA] block mb-1">
              Target Fixed Deposit Instrument
            </label>
            <select
              id="upload-fdr-select"
              value={uploadModal.fdrId}
              disabled={data.instruments.length === 0}
              onChange={(e) => setUploadModal((prev) => ({ ...prev, fdrId: e.target.value }))}
              className="w-full px-3 py-2 rounded-lg border border-[#E5E7EB] dark:border-[#26364C] bg-[#F8FAFC] dark:bg-[#0B1423] text-[#111827] dark:text-[#F0F5FF] font-sans focus:border-[#538BFF] focus:outline-none disabled:opacity-60"
            >
              {data.instruments.length === 0 ? (
                <option value="" disabled className="dark:bg-[#101A2B]">
                  No registered FDR instruments available
                </option>
              ) : (
                data.instruments.map((inst) => (
                  <option key={inst.id} value={inst.id} className="dark:bg-[#101A2B]">
                    {inst.fdrNumber} — {inst.institutionName} ({formatCurrency(inst.amount)})
                  </option>
                ))
              )}
            </select>
          </div>

          <div>
            <label htmlFor="upload-doc-type" className="font-medium text-[#374151] dark:text-[#A5B5CA] block mb-1">
              Document Classification Type
            </label>
            <select
              id="upload-doc-type"
              value={uploadModal.documentType}
              onChange={(e) =>
                setUploadModal((prev) => ({
                  ...prev,
                  documentType: e.target.value as FdrDocumentType,
                }))
              }
              className="w-full px-3 py-2 rounded-lg border border-[#E5E7EB] dark:border-[#26364C] bg-[#F8FAFC] dark:bg-[#0B1423] text-[#111827] dark:text-[#F0F5FF] font-sans focus:border-[#538BFF] focus:outline-none"
            >
              <option value="FDR_CERTIFICATE_SCAN" className="dark:bg-[#101A2B]">FDR Certificate Scan (Primary Deposit Proof)</option>
              <option value="BANK_CONFIRMATION_LETTER" className="dark:bg-[#101A2B]">Bank Confirmation Letter (Manager Endorsement)</option>
              <option value="LIEN_ENDORSEMENT" className="dark:bg-[#101A2B]">Lien Endorsement Letter (Joint Pledged Marker)</option>
              <option value="TRIPARTITE_AGREEMENT" className="dark:bg-[#101A2B]">Tripartite Regulatory Agreement</option>
              <option value="RENEWAL_ADVICE" className="dark:bg-[#101A2B]">Renewal Advice / Reinvestment Deposit Note</option>
              <option value="NOC_RELEASE_ORDER" className="dark:bg-[#101A2B]">NOC Release / Encashment Clearance Order</option>
            </select>
          </div>

          <div>
            <label htmlFor="upload-doc-file" className="font-medium text-[#374151] dark:text-[#A5B5CA] block mb-1">
              Attach Document File (PDF, JPEG, or PNG up to 15 MB)
            </label>
            <input
              id="upload-doc-file"
              type="file"
              accept=".pdf,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png"
              onChange={(e) => {
                const selected = e.target.files?.[0] || null;
                if (selected && selected.size > 15 * 1024 * 1024) {
                  setUploadModal((prev) => ({
                    ...prev,
                    file: null,
                    error: `Selected file exceeds 15 MB limit (${(selected.size / (1024 * 1024)).toFixed(2)} MB).`,
                  }));
                } else {
                  setUploadModal((prev) => ({ ...prev, file: selected, error: null }));
                }
              }}
              className="w-full px-3 py-2 rounded-lg border border-[#E5E7EB] dark:border-[#26364C] bg-[#F8FAFC] dark:bg-[#0B1423] text-[#374151] dark:text-[#A5B5CA] file:mr-3 file:py-1 file:px-2.5 file:rounded-md file:border-0 file:text-xs file:font-semibold file:bg-blue-50 dark:file:bg-[#142136] file:text-[#3758F9] dark:file:text-[#8FB4FF] hover:file:bg-blue-100 dark:hover:file:bg-[#1B2C47] cursor-pointer"
            />
            <p className="text-[11px] text-[#6B7280] dark:text-[#91A4BE] mt-1">
              Files are validated via binary signature magic-bytes and stored outside the public root.
            </p>
          </div>

          {uploadModal.isUploading && (
            <div className="p-3.5 rounded-xl bg-blue-50/70 dark:bg-[#0D1A2F] border border-blue-200 dark:border-[#538BFF]/30 text-xs space-y-1.5 animate-pulse">
              <div className="flex items-center gap-2">
                <span className="w-3.5 h-3.5 rounded-full border-2 border-[#3758F9] dark:border-[#538BFF] border-t-transparent animate-spin"></span>
                <span className="font-semibold text-[#3758F9] dark:text-[#8FB4FF]">Executing Parallel Forensic AI Pipeline...</span>
              </div>
              <p className="text-[11px] text-blue-900 dark:text-[#A5B5CA] leading-relaxed">
                Running concurrent OCR text extraction, ELA compression forensics, QR cross-validation, and ML triage classification.
              </p>
            </div>
          )}

          <DialogFooter>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() =>
                setUploadModal((prev) => ({
                  ...prev,
                  isOpen: false,
                  isUploading: false,
                  error: null,
                }))
              }
            >
              Cancel
            </Button>
            <Button
              type="submit"
              variant="primary"
              size="sm"
              isLoading={uploadModal.isUploading}
              disabled={uploadModal.isUploading || !uploadModal.file || !uploadModal.fdrId}
            >
              {uploadModal.isUploading ? "Analyzing & Storing..." : "Upload & Secure Document"}
            </Button>
          </DialogFooter>
        </form>
      </Dialog>

      {/* Bank Verification Sandbox Gateway Modal */}
      <Dialog
        isOpen={bankVerifyModal.isOpen}
        onClose={() => setBankVerifyModal((prev) => ({ ...prev, isOpen: false }))}
        title="External Bank Verification Gateway (Sandbox Simulation)"
        description="Independent core banking ledger validation via typed provider boundary"
        maxWidth="2xl"
        className="max-h-[90vh] overflow-y-auto"
      >
        <div className="space-y-4">
          <form onSubmit={handleBankVerificationSubmit} className="space-y-4 text-xs">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label htmlFor="bank-verify-fdr" className="block font-medium text-[#374151] dark:text-[#A5B5CA] mb-1">
                  Select FDR Instrument:
                </label>
                <select
                  id="bank-verify-fdr"
                  value={bankVerifyModal.fdrId}
                  disabled={data.instruments.length === 0}
                  onChange={(e) =>
                    setBankVerifyModal((prev) => ({
                      ...prev,
                      fdrId: e.target.value,
                      latestResult: null,
                    }))
                  }
                  className="w-full px-3 py-2 rounded-lg border border-[#E5E7EB] dark:border-[#26364C] bg-[#F8FAFC] dark:bg-[#0B1423] text-[#111827] dark:text-[#F0F5FF] font-medium focus:border-[#538BFF] focus:outline-none disabled:opacity-60"
                >
                  {data.instruments.length === 0 ? (
                    <option value="" disabled className="dark:bg-[#101A2B]">
                      No registered FDR instruments
                    </option>
                  ) : (
                    data.instruments.map((i) => (
                      <option key={i.id} value={i.id} className="dark:bg-[#101A2B]">
                        {i.fdrNumber} • {i.bankName} (₹{(i.amount / 100000).toFixed(1)}L)
                      </option>
                    ))
                  )}
                </select>
              </div>

              <div>
                <label htmlFor="bank-verify-mode" className="block font-medium text-[#374151] dark:text-[#A5B5CA] mb-1">
                  Gateway Provider:
                </label>
                <select
                  id="bank-verify-mode"
                  value={bankVerifyModal.preferMode}
                  onChange={(e) =>
                    setBankVerifyModal((prev) => ({
                      ...prev,
                      preferMode: e.target.value as BankVerificationMode,
                      latestResult: null,
                    }))
                  }
                  className="w-full px-3 py-2 rounded-lg border border-[#E5E7EB] dark:border-[#26364C] bg-[#F8FAFC] dark:bg-[#0B1423] text-[#111827] dark:text-[#F0F5FF] font-medium focus:border-[#538BFF] focus:outline-none"
                >
                  <option value="SANDBOX_SIMULATED" className="dark:bg-[#101A2B]">
                    Sandbox Gateway (Deterministic Fixture Simulation)
                  </option>
                  <option value="PRODUCTION_LIVE" className="dark:bg-[#101A2B]">
                    RBI / SFMS Gateway (Production Adapter — Unconfigured)
                  </option>
                </select>
              </div>
            </div>

            <div className="p-3 rounded-xl bg-amber-50 dark:bg-[#151821] border border-amber-200 dark:border-[#E8B45A]/35 text-amber-800 dark:text-[#F0F5FF] text-xs space-y-1">
              <div className="font-semibold flex items-center gap-1.5 dark:text-[#E8B45A]">
                <span>External Bank API: Not Configured (Live Credentials Required)</span>
              </div>
              <p className="text-[11px] text-amber-700 dark:text-[#A5B5CA]">
                Under strict real-data-only regulatory compliance policy, all simulated or synthetic bank fixtures are permanently disabled. Live verification requires official SFMS / Core Banking credentials.
              </p>
            </div>

            <div className="flex items-center justify-between pt-2 border-t border-[#E5E7EB] dark:border-[#26364C] gap-2 flex-wrap">
              <span className="text-[11px] text-[#6B7280] dark:text-[#91A4BE] font-sans">
                Authorized Role: Scrutiny Officer (Simulated Inquiries Recorded in Audit Log)
              </span>
              <div className="flex items-center gap-2">
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => setBankVerifyModal((prev) => ({ ...prev, isOpen: false }))}
                >
                  Close
                </Button>
                <Button
                  type="submit"
                  variant="primary"
                  size="sm"
                  isLoading={bankVerifyModal.isSubmitting}
                  disabled={bankVerifyModal.isSubmitting || !bankVerifyModal.fdrId}
                >
                  {bankVerifyModal.isSubmitting ? "Querying Gateway..." : "Inquire Bank Gateway →"}
                </Button>
              </div>
            </div>
          </form>

          {/* Verification Result Display */}
          {bankVerifyModal.latestResult && (
            <div className="mt-4 p-4 rounded-xl border border-[#E5E7EB] dark:border-[#26364C] bg-[#F8FAFC] dark:bg-[#0B1423] space-y-3">
              <div className="flex items-center justify-between border-b border-[#E5E7EB] dark:border-[#26364C] pb-2">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="font-semibold text-[#374151] dark:text-[#A5B5CA]">
                    Outcome:
                  </span>
                  <span
                    className={`font-sans text-xs font-semibold px-2.5 py-0.5 rounded-md ${
                      bankVerifyModal.latestResult.outcome === "SANDBOX_MATCH"
                        ? "bg-emerald-600 dark:bg-[#36C995] text-white dark:text-[#080E1B]"
                        : bankVerifyModal.latestResult.outcome === "NOT_CONFIGURED"
                        ? "bg-[#3758F9] dark:bg-[#538BFF] text-white dark:text-[#080E1B]"
                        : "bg-rose-600 dark:bg-[#E87982] text-white dark:text-[#080E1B]"
                    }`}
                  >
                    {bankVerifyModal.latestResult.outcome}
                  </span>
                  <span className="text-[10px] font-mono px-2 py-0.5 rounded-md bg-white dark:bg-[#142136] border border-[#E5E7EB] dark:border-[#26364C] text-[#4B5563] dark:text-[#A5B5CA] font-semibold">
                    MODE: {bankVerifyModal.latestResult.verificationMode}
                  </span>
                </div>
                <span className="text-[10px] font-mono text-[#6B7280] dark:text-[#91A4BE]">
                  {bankVerifyModal.latestResult.correlationId}
                </span>
              </div>

              {bankVerifyModal.latestResult.comparisons.length > 0 && (
                <div className="space-y-1.5">
                  <span className="text-[11px] font-semibold text-[#374151] dark:text-[#A5B5CA] block">
                    Field Comparison Ledger:
                  </span>
                  <div className="divide-y divide-[#F3F4F6] dark:divide-[#26364C] rounded-xl border border-[#E5E7EB] dark:border-[#26364C] bg-white dark:bg-[#101A2B] overflow-hidden text-xs">
                    {bankVerifyModal.latestResult.comparisons.map((c, idx) => (
                      <div key={idx} className="p-2.5 flex items-center justify-between gap-2">
                        <div>
                          <span className="font-sans font-semibold uppercase text-[10px] text-[#6B7280] dark:text-[#91A4BE] block">
                            {c.field}
                          </span>
                          <span className="font-semibold text-[#111827] dark:text-[#F0F5FF]">
                            Submitted: {c.submittedValue}
                          </span>
                          {c.providerValue && (
                            <span className="text-[#6B7280] dark:text-[#A5B5CA] block text-[11px]">
                              Verified: {c.providerValue}
                            </span>
                          )}
                        </div>
                        <span
                          className={`font-sans text-[10px] font-semibold px-2 py-0.5 rounded-md ${
                            c.isMatch
                              ? "bg-emerald-50 dark:bg-[#36C995]/14 text-emerald-700 dark:text-[#4ADBA6] border border-emerald-200 dark:border-[#36C995]/30"
                              : "bg-rose-50 dark:bg-[#E87982]/14 text-rose-700 dark:text-[#F29199] border border-rose-200 dark:border-[#E87982]/30"
                          }`}
                        >
                          {c.isMatch ? "MATCH" : "MISMATCH"}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Error/Inconclusive Note */}
              {(bankVerifyModal.latestResult.error || bankVerifyModal.latestResult.inconclusiveReason) && (
                <div className="p-2.5 rounded-lg bg-rose-50 dark:bg-[#1A1320] border border-rose-200 dark:border-[#E87982]/35 text-rose-900 dark:text-[#F29199] text-xs space-y-0.5">
                  <p className="font-semibold">Provider Notice:</p>
                  <p className="text-[11px] dark:text-[#A5B5CA]">
                    {bankVerifyModal.latestResult.error?.message || bankVerifyModal.latestResult.inconclusiveReason}
                  </p>
                </div>
              )}

              {/* Mandatory Sandbox Disclaimer Banner */}
              <div className="p-3 rounded-lg bg-blue-50/70 dark:bg-[#0D1A2F] border border-blue-200 dark:border-[#538BFF]/30 text-blue-900 dark:text-[#A5B5CA] text-[11px] leading-relaxed">
                <span className="font-semibold block dark:text-[#F0F5FF]">Statutory Non-Authentication Disclaimer:</span>
                <p className="mt-0.5">{bankVerifyModal.latestResult.disclaimer}</p>
              </div>
            </div>
          )}
        </div>
      </Dialog>

      {/* Scrutinize & Resolve Risk Finding Dialog (Trust Guard) */}
      <Dialog
        isOpen={resolveFindingModal.isOpen}
        onClose={() =>
          setResolveFindingModal((prev) => ({
            ...prev,
            isOpen: false,
            isSubmitting: false,
          }))
        }
        title={`Scrutinize & Resolve Finding (${resolveFindingModal.finding?.riskCode || ""})`}
        description="Record regulatory adjudication decision with mandatory audit justification."
        maxWidth="md"
      >
        <div className="space-y-4 text-xs">
          <div>
            <label htmlFor="tg-resolve-decision" className="block font-medium text-[#A5B5CA] mb-1">
              Adjudication Decision:
            </label>
            <select
              id="tg-resolve-decision"
              value={resolveFindingModal.decision}
              onChange={(e) =>
                setResolveFindingModal((prev) => ({
                  ...prev,
                  decision: e.target.value as
                    | "ACCEPTED_RISK"
                    | "FALSE_POSITIVE"
                    | "BANK_CONFIRMED"
                    | "REJECTED_INSTRUMENT",
                }))
              }
              className="w-full px-3 py-2 rounded-lg border border-[#26364C] bg-[#0B1423] text-[#F0F5FF] focus:border-[#538BFF] focus:outline-none"
            >
              <option value="BANK_CONFIRMED">BANK_CONFIRMED</option>
              <option value="ACCEPTED_RISK">ACCEPTED_RISK</option>
              <option value="FALSE_POSITIVE">FALSE_POSITIVE</option>
              <option value="REJECTED_INSTRUMENT">REJECTED_INSTRUMENT</option>
            </select>
          </div>

          <div>
            <label htmlFor="tg-resolve-justification" className="block font-medium text-[#A5B5CA] mb-1">
              Justification (Min 10 characters):
            </label>
            <textarea
              id="tg-resolve-justification"
              rows={3}
              value={resolveFindingModal.justification}
              onChange={(e) =>
                setResolveFindingModal((prev) => ({
                  ...prev,
                  justification: e.target.value,
                }))
              }
              className="w-full px-3 py-2 rounded-lg border border-[#26364C] bg-[#0B1423] text-[#F0F5FF] focus:border-[#538BFF] focus:outline-none"
              placeholder="Document official audit rationale..."
            />
          </div>

          <DialogFooter>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() =>
                setResolveFindingModal((prev) => ({ ...prev, isOpen: false, isSubmitting: false }))
              }
            >
              Cancel
            </Button>
            <Button
              type="button"
              variant="primary"
              size="sm"
              isLoading={resolveFindingModal.isSubmitting}
              disabled={resolveFindingModal.isSubmitting}
              onClick={handleResolveFindingSubmit}
            >
              Commit Adjudication
            </Button>
          </DialogFooter>
        </div>
      </Dialog>

      {/* ASSIGN REVIEWER MODAL (PHASE 5.A / GOVERNANCE 1.5B.3) */}
      <Dialog
        isOpen={assignReviewerModal.isOpen}
        onClose={() => setAssignReviewerModal((prev) => ({ ...prev, isOpen: false }))}
        title="Assign Regulatory Scrutiny Officer"
        description="Assign an active verified regulatory user account to conduct FDR scrutiny. Server enforces role/designation, jurisdiction, and institution conflict checks."
        maxWidth="md"
      >
        <form onSubmit={handleAssignReviewerSubmit} className="space-y-4">
          <div>
            <label htmlFor="assign-officer-id" className="block text-xs font-medium text-slate-700 dark:text-[#A5B5CA] mb-1">
              Reviewer User ID (Registry Account ID):
            </label>
            <input
              id="assign-officer-id"
              type="text"
              required
              value={assignReviewerModal.officerId}
              onChange={(e) =>
                setAssignReviewerModal((prev) => ({
                  ...prev,
                  officerId: e.target.value,
                }))
              }
              placeholder="Enter active regulatory User ID (non-institutional account)"
              className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-[#26364C] bg-white dark:bg-[#0B1423] text-slate-900 dark:text-[#F0F5FF] font-mono focus:border-[#538BFF] focus:outline-none focus:ring-1 focus:ring-[#538BFF]"
            />
          </div>

          <div>
            <label htmlFor="assign-officer-name" className="block text-xs font-medium text-slate-700 dark:text-[#A5B5CA] mb-1">
              Reviewer Display Name:
            </label>
            <input
              id="assign-officer-name"
              type="text"
              required
              value={assignReviewerModal.officerName}
              onChange={(e) =>
                setAssignReviewerModal((prev) => ({
                  ...prev,
                  officerName: e.target.value,
                }))
              }
              placeholder="Officer display name"
              className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-[#26364C] bg-white dark:bg-[#0B1423] text-slate-900 dark:text-[#F0F5FF] font-medium focus:border-[#538BFF] focus:outline-none focus:ring-1 focus:ring-[#538BFF]"
            />
          </div>

          <div>
            <label htmlFor="assign-officer-select" className="block text-xs font-medium text-slate-700 dark:text-[#A5B5CA] mb-1">
              Reviewer Statutory Designation:
            </label>
            <select
              id="assign-officer-select"
              value={assignReviewerModal.officerRole}
              onChange={(e) =>
                setAssignReviewerModal((prev) => ({
                  ...prev,
                  officerRole: e.target.value,
                }))
              }
              className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-[#26364C] bg-white dark:bg-[#0B1423] text-slate-900 dark:text-[#F0F5FF] font-medium focus:border-[#538BFF] focus:outline-none focus:ring-1 focus:ring-[#538BFF]"
            >
              <option value="Regulatory Scrutiny Officer" className="dark:bg-[#101A2B]">Regulatory Scrutiny Officer (SCRUTINY_OFFICER)</option>
              <option value="Central Audit Inspector" className="dark:bg-[#101A2B]">Central Audit Inspector (CENTRAL_AUDIT_INSPECTOR)</option>
              <option value="AICTE Regional Director" className="dark:bg-[#101A2B]">AICTE Regional Director (REGIONAL_DIRECTOR)</option>
              <option value="Assigned Scrutiny Reviewer" className="dark:bg-[#101A2B]">Assigned Scrutiny Reviewer (ASSIGNED_REVIEWER)</option>
            </select>
          </div>

          <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-200 dark:border-[#26364C]">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setAssignReviewerModal((prev) => ({ ...prev, isOpen: false }))}
            >
              Cancel
            </Button>
            <Button
              type="submit"
              variant="primary"
              size="sm"
              isLoading={assignReviewerModal.isSubmitting}
              disabled={assignReviewerModal.isSubmitting}
            >
              Confirm Assignment
            </Button>
          </div>
        </form>
      </Dialog>
      {/* Contextual Quick Detail Drawer (Preserves Dashboard State) */}
      <InstrumentQuickDetailDrawer
        instrument={drawerInstrument}
        isOpen={!!drawerInstrument}
        onClose={() => setDrawerInstrument(null)}
        onOpenWorkbench={(fdrId) => router.push(`/fdr?tab=workbench&fdrId=${fdrId}`)}
        onOpenLifecycle={(fdrId) => router.push(`/fdr?tab=lifecycle&fdrId=${fdrId}`)}
        onConfirmLien={handleConfirmLien}
        onOpenRenewalModal={(inst) =>
          setRenewalModal({
            isOpen: true,
            instrument: inst,
            tenureMonths: 60,
            remarks: "",
          })
        }
      />
    </AppShell>
  );
}
