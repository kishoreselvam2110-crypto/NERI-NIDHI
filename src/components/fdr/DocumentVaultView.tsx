"use client";

import React, { useState, useEffect, useMemo, useCallback } from "react";
import type { DocumentDto, FdrDocumentType, FdrInstrumentDto } from "@/lib/fdr/types";
import {
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  EmptyState,
  SearchInput,
  Select,
  Dialog,
  DialogFooter,
} from "@/components/ui";
import {
  FileText,
  Upload,
  Download,
  ShieldCheck,
  Lock,
  RefreshCw,
  Microscope,
  FileDiff,
  CheckCircle2,
  Clock,
  Copy,
  Activity,
} from "lucide-react";

interface PipelineStageStatusDto {
  id: string;
  stageOrder: number;
  stageName: string;
  status: string;
  reason?: string | null;
  durationMs?: number | null;
}

interface PipelineJobStatusDto {
  id: string;
  status: string;
  attempts: number;
  maxAttempts: number;
  startedAt?: string | null;
  completedAt?: string | null;
  lastError?: string | null;
  stages?: PipelineStageStatusDto[];
}

export interface DocumentVaultViewProps {
  instruments: FdrInstrumentDto[];
  initialFdrId?: string;
  recentUploads?: DocumentDto[];
  isAuthBlocked?: boolean;
  isDatabaseOffline?: boolean;
  onOpenUploadModal: (fdrId: string) => void;
  onOpenWorkbench: (fdrId: string) => void;
  onOpenDiscrepancies: (fdrId: string) => void;
  onSelectInstrument?: (fdrId: string) => void;
  showToast: (toast: {
    title: string;
    message: string;
    type: "success" | "info" | "warning" | "error";
  }) => void;
}

const DOC_TYPE_LABELS: Record<FdrDocumentType, string> = {
  FDR_CERTIFICATE_SCAN: "FDR Certificate Scan",
  BANK_CONFIRMATION_LETTER: "Bank Confirmation Letter",
  LIEN_ENDORSEMENT: "Lien Endorsement",
  TRIPARTITE_AGREEMENT: "Tripartite Agreement",
  RENEWAL_ADVICE: "Renewal Advice",
  NOC_RELEASE_ORDER: "NOC Release Order",
};

export function DocumentVaultView({
  instruments,
  initialFdrId,
  recentUploads = [],
  isAuthBlocked = false,
  isDatabaseOffline = false,
  onOpenUploadModal,
  onOpenWorkbench,
  onOpenDiscrepancies,
  onSelectInstrument,
  showToast,
}: DocumentVaultViewProps) {
  const [selectedFdrId, setSelectedFdrId] = useState<string>(
    initialFdrId || instruments[0]?.id || ""
  );
  const [searchQuery, setSearchQuery] = useState("");
  const [docTypeFilter, setDocTypeFilter] = useState<string>("ALL");
  const [statusFilter, setStatusFilter] = useState<string>("ALL");

  const [fetchedDocs, setFetchedDocs] = useState<DocumentDto[]>([]);
  const [isLoading, setIsLoading] = useState<boolean>(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [downloadingId, setDownloadingId] = useState<string | null>(null);

  const [pipelineInspector, setPipelineInspector] = useState<{
    isOpen: boolean;
    document: DocumentDto | null;
    isLoading: boolean;
    error: string | null;
    latestJob: PipelineJobStatusDto | null;
    processingStatus?: string;
  }>({
    isOpen: false,
    document: null,
    isLoading: false,
    error: null,
    latestJob: null,
  });

  useEffect(() => {
    if (!selectedFdrId && instruments.length > 0) {
      setSelectedFdrId(initialFdrId || instruments[0].id);
    }
  }, [instruments, initialFdrId, selectedFdrId]);

  const selectedInstrument = useMemo(() => {
    if (!selectedFdrId) return undefined;
    return instruments.find((i) => i.id === selectedFdrId);
  }, [instruments, selectedFdrId]);

  const loadDocuments = useCallback(async (fdrId: string) => {
    if (!fdrId || isAuthBlocked || isDatabaseOffline) {
      setFetchedDocs([]);
      setIsLoading(false);
      return;
    }

    setIsLoading(true);
    setLoadError(null);
    try {
      const res = await fetch(`/api/fdr/${encodeURIComponent(fdrId)}/documents`);
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json.success) {
        throw new Error(json.message || json.error || `Failed to query documents (HTTP ${res.status})`);
      }

      const rawList = Array.isArray(json.data) ? json.data : [];
      const mapped: DocumentDto[] = rawList.map((d: Record<string, unknown>) => ({
        id: String(d.id),
        fdrId: String(d.fdrId),
        documentType: (d.documentType as FdrDocumentType) || "FDR_CERTIFICATE_SCAN",
        fileName: String(d.fileName || "document"),
        fileUrl: String(d.fileUrl || ""),
        fileSizeBytes: Number(d.fileSizeBytes || 0),
        mimeType: String(d.mimeType || "application/octet-stream"),
        storageKey: d.storageKey ? String(d.storageKey) : null,
        sha256Checksum: d.sha256Checksum ? String(d.sha256Checksum) : null,
        uploadedByUserId: d.uploadedByUserId ? String(d.uploadedByUserId) : null,
        uploadedByRole: d.uploadedByRole ? String(d.uploadedByRole) : null,
        processingStatus: d.processingStatus ? String(d.processingStatus) : "PENDING",
        isVerified: Boolean(d.isVerified),
        verifiedAt: d.verifiedAt ? String(d.verifiedAt) : null,
        createdAt: d.createdAt ? String(d.createdAt) : new Date().toISOString(),
      }));

      setFetchedDocs(mapped);
    } catch (err: unknown) {
      setFetchedDocs([]);
      setLoadError(err instanceof Error ? err.message : "Unable to load private vault records.");
    } finally {
      setIsLoading(false);
    }
  }, [isAuthBlocked, isDatabaseOffline]);

  useEffect(() => {
    if (selectedFdrId && instruments.some((i) => i.id === selectedFdrId)) {
      loadDocuments(selectedFdrId);
    } else {
      setFetchedDocs([]);
      setIsLoading(false);
    }
  }, [selectedFdrId, instruments, loadDocuments]);

  // Merge freshly uploaded documents for the selected instrument without duplicates
  const documents = useMemo(() => {
    if (!selectedFdrId) return [];
    const byId = new Map<string, DocumentDto>();
    for (const d of fetchedDocs) {
      if (d.fdrId === selectedFdrId) byId.set(d.id, d);
    }
    for (const d of recentUploads) {
      if (d.fdrId === selectedFdrId && !byId.has(d.id)) {
        byId.set(d.id, d);
      }
    }
    return Array.from(byId.values()).sort(
      (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
    );
  }, [fetchedDocs, recentUploads, selectedFdrId]);

  const filteredDocuments = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return documents.filter((doc) => {
      if (docTypeFilter !== "ALL" && doc.documentType !== docTypeFilter) return false;
      if (statusFilter !== "ALL" && (doc.processingStatus || "PENDING") !== statusFilter) {
        return false;
      }
      if (!q) return true;
      return (
        doc.fileName.toLowerCase().includes(q) ||
        doc.documentType.toLowerCase().includes(q) ||
        doc.mimeType.toLowerCase().includes(q) ||
        (doc.sha256Checksum || "").toLowerCase().includes(q)
      );
    });
  }, [documents, searchQuery, docTypeFilter, statusFilter]);

  const metrics = useMemo(() => {
    const total = documents.length;
    const shaSealed = documents.filter((d) => Boolean(d.sha256Checksum)).length;
    const pipelineDone = documents.filter((d) => d.processingStatus === "COMPLETED").length;
    const verifiedCount = documents.filter((d) => d.isVerified).length;
    const totalBytes = documents.reduce((acc, d) => acc + (d.fileSizeBytes || 0), 0);
    return { total, shaSealed, pipelineDone, verifiedCount, totalBytes };
  }, [documents]);

  const formatBytes = (bytes: number) => {
    if (!bytes || bytes <= 0) return "0 B";
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  };

  const handleAuthorizedDownload = async (doc: DocumentDto) => {
    setDownloadingId(doc.id);
    try {
      const res = await fetch(
        `/api/fdr/${encodeURIComponent(doc.fdrId)}/documents/${encodeURIComponent(doc.id)}/download`
      );
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.message || err.error || `Download rejected (HTTP ${res.status})`);
      }

      const blob = await res.blob();
      const objectUrl = window.URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = objectUrl;
      anchor.download = doc.fileName || "fdr-document";
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      window.URL.revokeObjectURL(objectUrl);

      showToast({
        title: "Document Stream Verified",
        message: `${doc.fileName} retrieved cleanly from private vault storage.`,
        type: "success",
      });
    } catch (err: unknown) {
      showToast({
        title: "Vault Retrieval Rejected",
        message: err instanceof Error ? err.message : "Failed to download private document.",
        type: "error",
      });
    } finally {
      setDownloadingId(null);
    }
  };

  const handleInspectPipeline = async (doc: DocumentDto) => {
    setPipelineInspector({
      isOpen: true,
      document: doc,
      isLoading: true,
      error: null,
      latestJob: null,
      processingStatus: doc.processingStatus,
    });

    try {
      const res = await fetch(
        `/api/fdr/${encodeURIComponent(doc.fdrId)}/documents/${encodeURIComponent(doc.id)}/pipeline`
      );
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json.success) {
        throw new Error(json.message || json.error || `Pipeline status unavailable (HTTP ${res.status})`);
      }

      setPipelineInspector({
        isOpen: true,
        document: doc,
        isLoading: false,
        error: null,
        latestJob: json.latestJob || null,
        processingStatus: json.processingStatus || doc.processingStatus,
      });
    } catch (err: unknown) {
      setPipelineInspector((prev) => ({
        ...prev,
        isLoading: false,
        error: err instanceof Error ? err.message : "Unable to load 10-stage pipeline job telemetry.",
      }));
    }
  };

  const handleCopySha = async (checksum: string) => {
    try {
      await navigator.clipboard.writeText(checksum);
      showToast({
        title: "SHA-256 Copied",
        message: `${checksum.slice(0, 16)}... copied to clipboard.`,
        type: "info",
      });
    } catch {
      showToast({
        title: "Copy Unavailable",
        message: "Clipboard access restricted in this context.",
        type: "warning",
      });
    }
  };

  return (
    <div className="space-y-6">
      {/* 1. VAULT SECURITY & INTEGRITY STRIP */}
      <div className="rounded-xl border border-[#26364C] bg-[#0B1423] px-4 py-3.5 text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-start gap-3">
          <div className="p-2 rounded-lg bg-[#142136] border border-[#538BFF]/30 text-[#538BFF] shrink-0">
            <Lock className="w-4 h-4" aria-hidden="true" />
          </div>
          <div className="space-y-0.5">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="font-semibold text-[#F0F5FF]">
                Private Document Vault &amp; Checksum Custody
              </span>
              <Badge variant="cobalt" size="sm">
                OPAQUE STORAGE KEYS
              </Badge>
            </div>
            <p className="text-[#A5B5CA] leading-relaxed">
              Original FDR scans, bank endorsements, and release orders are stored outside public roots behind server-enforced RBAC, institutional isolation, and SHA-256 tamper verification.
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0 flex-wrap">
          <Button
            variant="outline"
            size="sm"
            leftIcon={<FileDiff className="w-3.5 h-3.5" />}
            onClick={() => onOpenDiscrepancies(selectedFdrId)}
            disabled={!selectedInstrument}
          >
            Discrepancy Matrix
          </Button>
          <Button
            variant="primary"
            size="sm"
            leftIcon={<Upload className="w-3.5 h-3.5" />}
            disabled={!selectedInstrument || isAuthBlocked || isDatabaseOffline}
            title={
              !selectedInstrument
                ? "Register an FDR certificate before ingesting documents"
                : "Upload document to private storage bucket"
            }
            onClick={() => selectedInstrument && onOpenUploadModal(selectedInstrument.id)}
          >
            + Upload Document
          </Button>
        </div>
      </div>

      {/* 2. VAULT TELEMETRY PILLARS (4 DISTINCT DOCUMENT METRICS) */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <Card variant="default" padding="md">
          <span className="text-[11px] font-semibold uppercase tracking-wider text-[#91A4BE] block">
            Vault Documents
          </span>
          <span className="text-2xl font-bold text-[#F0F5FF] mt-1.5 block tabular-nums">
            {metrics.total}
          </span>
          <span className="text-xs text-[#A5B5CA] mt-1 block tabular-nums">
            {formatBytes(metrics.totalBytes)} encrypted payload
          </span>
        </Card>

        <Card variant="default" padding="md">
          <span className="text-[11px] font-semibold uppercase tracking-wider text-[#538BFF] block">
            SHA-256 Sealed
          </span>
          <span className="text-2xl font-bold text-[#F0F5FF] mt-1.5 block tabular-nums">
            {metrics.shaSealed}
          </span>
          <span className="text-xs text-[#A5B5CA] mt-1 block">
            Cryptographic hash verified
          </span>
        </Card>

        <Card variant="default" padding="md">
          <span className="text-[11px] font-semibold uppercase tracking-wider text-[#23B8C8] block">
            Pipeline Processed
          </span>
          <span className="text-2xl font-bold text-[#F0F5FF] mt-1.5 block tabular-nums">
            {metrics.pipelineDone} / {metrics.total}
          </span>
          <span className="text-xs text-[#A5B5CA] mt-1 block">
            10-stage forensic pipeline
          </span>
        </Card>

        <Card variant="default" padding="md">
          <span className="text-[11px] font-semibold uppercase tracking-wider text-[#36C995] block">
            Verified Exhibits
          </span>
          <span className="text-2xl font-bold text-[#36C995] mt-1.5 block tabular-nums">
            {metrics.verifiedCount}
          </span>
          <span className="text-xs text-[#A5B5CA] mt-1 block">
            Endorsement / officer reviewed
          </span>
        </Card>
      </div>

      {/* 3. FILTER & INSTRUMENT DOSSIER TOOLBAR */}
      <Card variant="default">
        <CardHeader className="border-b border-[#26364C] pb-4">
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 w-full">
            <div>
              <CardTitle className="text-sm font-bold text-[#F0F5FF] flex items-center gap-2">
                <FileText className="w-4 h-4 text-[#538BFF]" aria-hidden="true" />
                <span>Instrument Document Repository</span>
              </CardTitle>
              <CardDescription className="text-xs text-[#A5B5CA] mt-0.5">
                {selectedInstrument
                  ? `${selectedInstrument.fdrNumber} • ${selectedInstrument.institutionName} (${selectedInstrument.bankName})`
                  : "Select an instrument to inspect uploaded scans and forensic job artifacts"}
              </CardDescription>
            </div>

            <div className="flex items-center gap-2 flex-wrap">
              <div className="min-w-[260px]">
                <Select
                  aria-label="Select FDR Instrument Dossier"
                  value={selectedFdrId}
                  disabled={instruments.length === 0}
                  onChange={(e) => {
                    setSelectedFdrId(e.target.value);
                    onSelectInstrument?.(e.target.value);
                  }}
                  options={
                    instruments.length === 0
                      ? [{ value: "", label: "No registered FDR instruments", disabled: true }]
                      : instruments.map((inst) => ({
                          value: inst.id,
                          label: `${inst.fdrNumber} • ${inst.institutionName}`,
                        }))
                  }
                />
              </div>

              <Button
                variant="outline"
                size="sm"
                leftIcon={<RefreshCw className={`w-3.5 h-3.5 ${isLoading ? "animate-spin" : ""}`} />}
                disabled={!selectedInstrument || isLoading || isAuthBlocked || isDatabaseOffline}
                onClick={() => selectedInstrument && loadDocuments(selectedInstrument.id)}
              >
                Sync Vault
              </Button>
            </div>
          </div>
        </CardHeader>

        <CardContent className="p-4 sm:p-5 space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-12 gap-3">
            <div className="md:col-span-6">
              <SearchInput
                placeholder="Search filename, SHA-256 checksum, MIME type..."
                value={searchQuery}
                onChange={setSearchQuery}
                onClear={() => setSearchQuery("")}
              />
            </div>

            <div className="md:col-span-3">
              <Select
                aria-label="Filter by Document Classification"
                value={docTypeFilter}
                onChange={(e) => setDocTypeFilter(e.target.value)}
                options={[
                  { value: "ALL", label: "All Document Types" },
                  ...Object.entries(DOC_TYPE_LABELS).map(([val, label]) => ({
                    value: val,
                    label,
                  })),
                ]}
              />
            </div>

            <div className="md:col-span-3">
              <Select
                aria-label="Filter by Processing Status"
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
                options={[
                  { value: "ALL", label: "All Pipeline States" },
                  { value: "COMPLETED", label: "Completed" },
                  { value: "PENDING", label: "Pending" },
                  { value: "PARTIAL", label: "Partial" },
                  { value: "FAILED", label: "Failed" },
                ]}
              />
            </div>
          </div>

          {isAuthBlocked ? (
            <div className="p-6 rounded-xl border border-[#E8B45A]/30 bg-[#151821] text-xs text-[#A5B5CA] text-center space-y-1">
              <p className="font-semibold text-sm text-[#F0F5FF]">
                Authenticated Session Required for Private Document Access
              </p>
              <p>
                Private document metadata, SHA-256 custody records, and vault binaries are strictly withheld from unauthenticated sessions.
              </p>
            </div>
          ) : isDatabaseOffline ? (
            <div className="p-6 rounded-xl border border-[#E87982]/35 bg-[#1A1320] text-xs text-[#F29199] text-center">
              Private document index is unavailable while PostgreSQL connection is offline.
            </div>
          ) : instruments.length === 0 ? (
            <EmptyState
              title="No Registered FDR Instruments in Scope"
              description="The private document vault contains zero attachments because no institutional Fixed Deposit certificates are currently registered in PostgreSQL."
              icon={<Lock className="w-6 h-6 text-[#538BFF]" />}
            />
          ) : isLoading ? (
            <div className="py-12 text-center text-xs text-[#A5B5CA] bg-[#0B1423] rounded-xl border border-[#26364C]">
              Querying authorized document custody records...
            </div>
          ) : loadError ? (
            <div className="p-5 rounded-xl border border-[#E87982]/35 bg-[#1A1320] text-xs text-[#F29199] flex items-center justify-between gap-3 flex-wrap">
              <span>{loadError}</span>
              <Button
                variant="outline"
                size="xs"
                onClick={() => selectedInstrument && loadDocuments(selectedInstrument.id)}
              >
                Retry Query
              </Button>
            </div>
          ) : filteredDocuments.length === 0 ? (
            <EmptyState
              title={
                documents.length === 0
                  ? "No Documents Stored for Selected FDR"
                  : "No Documents Match Current Filter"
              }
              description={
                documents.length === 0
                  ? `Upload an official FDR scan, bank confirmation letter, or lien endorsement for ${selectedInstrument?.fdrNumber} to store in the private bucket and trigger forensic analysis.`
                  : "Adjust or clear the filename, checksum, type, or pipeline status filters."
              }
              icon={<FileText className="w-6 h-6 text-[#91A4BE]" />}
              actionLabel={
                documents.length === 0
                  ? "+ Upload First Document"
                  : "Clear Vault Filters"
              }
              onAction={() => {
                if (documents.length === 0 && selectedInstrument) {
                  onOpenUploadModal(selectedInstrument.id);
                } else {
                  setSearchQuery("");
                  setDocTypeFilter("ALL");
                  setStatusFilter("ALL");
                }
              }}
            />
          ) : (
            <div className="divide-y divide-[#26364C] rounded-xl border border-[#26364C] bg-[#0B1423] overflow-hidden">
              {filteredDocuments.map((doc) => {
                const statusBadge =
                  doc.processingStatus === "COMPLETED"
                    ? "emerald"
                    : doc.processingStatus === "FAILED"
                    ? "rose"
                    : "amber";

                return (
                  <div
                    key={doc.id}
                    className="p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4 hover:bg-[#142136]/55 transition-colors"
                  >
                    <div className="space-y-1.5 min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-semibold text-xs text-[#F0F5FF] truncate max-w-[280px]">
                          {doc.fileName}
                        </span>
                        <Badge variant="cobalt" size="sm">
                          {DOC_TYPE_LABELS[doc.documentType] || doc.documentType}
                        </Badge>
                        <Badge variant={statusBadge} size="sm" dot>
                          {doc.processingStatus || "PENDING"}
                        </Badge>
                        {doc.isVerified && (
                          <Badge variant="emerald" size="sm">
                            <CheckCircle2 className="w-3 h-3" />
                            <span>Verified Exhibit</span>
                          </Badge>
                        )}
                      </div>

                      <div className="flex items-center gap-3 text-[11px] text-[#A5B5CA] flex-wrap font-sans">
                        <span className="font-mono text-[#91A4BE]">{doc.mimeType}</span>
                        <span>•</span>
                        <span className="tabular-nums">{formatBytes(doc.fileSizeBytes)}</span>
                        <span>•</span>
                        <span className="tabular-nums">
                          Uploaded {new Date(doc.createdAt).toLocaleString("en-IN")}
                        </span>
                        {doc.sha256Checksum && (
                          <>
                            <span>•</span>
                            <button
                              type="button"
                              onClick={() => handleCopySha(doc.sha256Checksum!)}
                              className="inline-flex items-center gap-1 font-mono text-[11px] text-[#23B8C8] hover:text-[#538BFF] cursor-pointer"
                              title={`Copy full SHA-256 checksum: ${doc.sha256Checksum}`}
                            >
                              <span>SHA-256: {doc.sha256Checksum.slice(0, 12)}…</span>
                              <Copy className="w-3 h-3" aria-hidden="true" />
                            </button>
                          </>
                        )}
                      </div>
                    </div>

                    <div className="flex items-center gap-2 shrink-0 flex-wrap">
                      <Button
                        variant="outline"
                        size="xs"
                        leftIcon={<Activity className="w-3.5 h-3.5" />}
                        onClick={() => handleInspectPipeline(doc)}
                      >
                        Pipeline Stages
                      </Button>

                      <Button
                        variant="outline"
                        size="xs"
                        leftIcon={<Microscope className="w-3.5 h-3.5" />}
                        onClick={() => onOpenWorkbench(doc.fdrId)}
                      >
                        Workbench
                      </Button>

                      <Button
                        variant="primary"
                        size="xs"
                        leftIcon={<Download className="w-3.5 h-3.5" />}
                        isLoading={downloadingId === doc.id}
                        disabled={downloadingId === doc.id}
                        onClick={() => handleAuthorizedDownload(doc)}
                      >
                        Secure Download
                      </Button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </CardContent>
      </Card>

      {/* 4. 10-STAGE PIPELINE TELEMETRY DIALOG */}
      <Dialog
        isOpen={pipelineInspector.isOpen}
        onClose={() =>
          setPipelineInspector({
            isOpen: false,
            document: null,
            isLoading: false,
            error: null,
            latestJob: null,
          })
        }
        title={
          pipelineInspector.document
            ? `Forensic Pipeline Execution: ${pipelineInspector.document.fileName}`
            : "Forensic Pipeline Execution"
        }
        description="Per-stage durable orchestrator execution status recorded in PostgreSQL"
        maxWidth="lg"
      >
        {pipelineInspector.isLoading ? (
          <div className="py-8 text-center text-xs text-[#A5B5CA]">
            Fetching persisted forensic pipeline stages...
          </div>
        ) : pipelineInspector.error ? (
          <div className="p-4 rounded-xl border border-[#E87982]/40 bg-[#1A1320] text-xs text-[#F29199]">
            {pipelineInspector.error}
          </div>
        ) : !pipelineInspector.latestJob ? (
          <div className="p-5 rounded-xl border border-[#26364C] bg-[#0B1423] text-xs text-[#A5B5CA] space-y-1.5">
            <div className="flex items-center gap-2 font-semibold text-[#F0F5FF]">
              <Clock className="w-4 h-4 text-[#E8B45A]" />
              <span>No Durable Forensic Job Recorded</span>
            </div>
            <p>
              Processing status: <strong className="text-[#F0F5FF]">{pipelineInspector.processingStatus || "PENDING"}</strong>. Re-open this document in the Forensic Workbench if stage analysis is pending.
            </p>
          </div>
        ) : (
          <div className="space-y-4 text-xs">
            <div className="p-3.5 rounded-xl border border-[#26364C] bg-[#0B1423] flex items-center justify-between gap-2 flex-wrap">
              <div>
                <span className="text-[11px] uppercase tracking-wider text-[#91A4BE] block">
                  Job Status
                </span>
                <span className="font-semibold text-[#F0F5FF] font-mono">
                  {pipelineInspector.latestJob.status} (Attempt {pipelineInspector.latestJob.attempts}/{pipelineInspector.latestJob.maxAttempts})
                </span>
              </div>
              <Badge
                variant={
                  pipelineInspector.latestJob.status === "COMPLETED"
                    ? "emerald"
                    : pipelineInspector.latestJob.status === "FAILED"
                    ? "rose"
                    : "amber"
                }
                size="sm"
              >
                {pipelineInspector.processingStatus || pipelineInspector.latestJob.status}
              </Badge>
            </div>

            {pipelineInspector.latestJob.stages && pipelineInspector.latestJob.stages.length > 0 && (
              <div className="max-h-72 overflow-y-auto divide-y divide-[#26364C] rounded-xl border border-[#26364C] bg-[#0B1423]">
                {pipelineInspector.latestJob.stages.map((st) => (
                  <div key={st.id} className="px-3.5 py-2.5 flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <div className="font-semibold text-[#F0F5FF] truncate">
                        {st.stageOrder}. {st.stageName.replace(/_/g, " ")}
                      </div>
                      {st.reason && (
                        <p className="text-[11px] text-[#A5B5CA] truncate">{st.reason}</p>
                      )}
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      {st.durationMs != null && (
                        <span className="font-mono text-[10px] text-[#91A4BE] tabular-nums">
                          {st.durationMs}ms
                        </span>
                      )}
                      <Badge
                        variant={
                          st.status === "COMPLETED"
                            ? "emerald"
                            : st.status === "FAILED"
                            ? "rose"
                            : "slate"
                        }
                        size="sm"
                      >
                        {st.status}
                      </Badge>
                    </div>
                  </div>
                ))}
              </div>
            )}

            <div className="flex items-center gap-2 text-[11px] text-[#A5B5CA]">
              <ShieldCheck className="w-4 h-4 text-[#538BFF] shrink-0" />
              <span>Private diagnostic outputs stay restricted to authorized institutional and regulatory officers.</span>
            </div>
          </div>
        )}

        <DialogFooter>
          {pipelineInspector.document && (
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                const fId = pipelineInspector.document!.fdrId;
                setPipelineInspector((p) => ({ ...p, isOpen: false }));
                onOpenWorkbench(fId);
              }}
            >
              Open in Forensic Workbench
            </Button>
          )}
          <Button
            variant="primary"
            size="sm"
            onClick={() =>
              setPipelineInspector({
                isOpen: false,
                document: null,
                isLoading: false,
                error: null,
                latestJob: null,
              })
            }
          >
            Close
          </Button>
        </DialogFooter>
      </Dialog>
    </div>
  );
}
