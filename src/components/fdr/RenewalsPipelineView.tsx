"use client";

import React, { useState, useMemo } from "react";
import type { FdrInstrumentDto } from "@/lib/fdr/types";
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
} from "@/components/ui";
import {
  RefreshCw,
  Clock,
  AlertTriangle,
  GitFork,
  ArrowRight,
  CalendarClock,
  CheckCircle2,
  RotateCcw,
} from "lucide-react";

type RenewalStageFilter = "ALL_DUE" | "ELAPSED" | "WINDOW_60D" | "REQUESTED" | "SUPERSEDED";

export interface RenewalsPipelineViewProps {
  instruments: FdrInstrumentDto[];
  isAuthBlocked?: boolean;
  isDatabaseOffline?: boolean;
  onOpenRenewalModal: (instrument: FdrInstrumentDto) => void;
  onOpenLifecycle: (fdrId: string) => void;
  onOpenWorkbench: (fdrId: string) => void;
  formatCurrency: (val: number) => string;
  formatDate: (isoString?: string | null) => string;
}

export function RenewalsPipelineView({
  instruments,
  isAuthBlocked = false,
  isDatabaseOffline = false,
  onOpenRenewalModal,
  onOpenLifecycle,
  onOpenWorkbench,
  formatCurrency,
  formatDate,
}: RenewalsPipelineViewProps) {
  const [stageFilter, setStageFilter] = useState<RenewalStageFilter>("ALL_DUE");
  const [searchQuery, setSearchQuery] = useState("");

  const pipelineBuckets = useMemo(() => {
    const active = instruments.filter(
      (i) => i.renewalState !== "REPLACED_SUPERSEDED" && i.administrativeState !== "RELEASED"
    );
    const elapsed = active.filter((i) => i.daysToMaturity <= 0);
    const window60d = active.filter((i) => i.daysToMaturity > 0 && i.daysToMaturity <= 60);
    const requested = active.filter(
      (i) => i.renewalState === "RENEWAL_REQUESTED" || i.renewalState === "RENEWAL_IN_PROGRESS"
    );
    const superseded = instruments.filter((i) => i.renewalState === "REPLACED_SUPERSEDED");

    const allDue = active.filter(
      (i) =>
        i.daysToMaturity <= 60 ||
        i.renewalState === "RENEWAL_REQUESTED" ||
        i.renewalState === "RENEWAL_IN_PROGRESS"
    );

    return { active, elapsed, window60d, requested, superseded, allDue };
  }, [instruments]);

  const filteredQueue = useMemo(() => {
    let source: FdrInstrumentDto[] = pipelineBuckets.allDue;
    if (stageFilter === "ELAPSED") source = pipelineBuckets.elapsed;
    else if (stageFilter === "WINDOW_60D") source = pipelineBuckets.window60d;
    else if (stageFilter === "REQUESTED") source = pipelineBuckets.requested;
    else if (stageFilter === "SUPERSEDED") source = pipelineBuckets.superseded;

    const q = searchQuery.trim().toLowerCase();
    if (!q) return source;
    return source.filter(
      (i) =>
        i.fdrNumber.toLowerCase().includes(q) ||
        i.institutionName.toLowerCase().includes(q) ||
        i.bankName.toLowerCase().includes(q) ||
        i.ifscCode.toLowerCase().includes(q)
    );
  }, [pipelineBuckets, stageFilter, searchQuery]);

  return (
    <div className="space-y-6">
      {/* 1. RENEWAL PIPELINE STAGE COUNTERS */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <button
          type="button"
          onClick={() => setStageFilter(stageFilter === "ELAPSED" ? "ALL_DUE" : "ELAPSED")}
          className={`p-4 rounded-xl border text-left transition-all cursor-pointer ${
            stageFilter === "ELAPSED"
              ? "bg-[#142136] border-[#E87982] ring-2 ring-[#E87982]/25"
              : "bg-[#101A2B] border-[#26364C] hover:border-[#E87982]/50"
          }`}
        >
          <div className="flex items-center justify-between text-[11px] font-semibold uppercase tracking-wider text-[#E87982]">
            <span>Elapsed Overdue</span>
            <AlertTriangle className="w-3.5 h-3.5" aria-hidden="true" />
          </div>
          <span className="text-2xl font-bold text-[#F0F5FF] tabular-nums mt-1.5 block">
            {pipelineBuckets.elapsed.length}
          </span>
          <span className="text-xs text-[#A5B5CA] mt-1 block">
            Past maturity requiring immediate rollover
          </span>
        </button>

        <button
          type="button"
          onClick={() => setStageFilter(stageFilter === "WINDOW_60D" ? "ALL_DUE" : "WINDOW_60D")}
          className={`p-4 rounded-xl border text-left transition-all cursor-pointer ${
            stageFilter === "WINDOW_60D"
              ? "bg-[#142136] border-[#E8B45A] ring-2 ring-[#E8B45A]/25"
              : "bg-[#101A2B] border-[#26364C] hover:border-[#E8B45A]/50"
          }`}
        >
          <div className="flex items-center justify-between text-[11px] font-semibold uppercase tracking-wider text-[#E8B45A]">
            <span>60-Day Notice Window</span>
            <CalendarClock className="w-3.5 h-3.5" aria-hidden="true" />
          </div>
          <span className="text-2xl font-bold text-[#F0F5FF] tabular-nums mt-1.5 block">
            {pipelineBuckets.window60d.length}
          </span>
          <span className="text-xs text-[#A5B5CA] mt-1 block">
            Maturing within statutory extension threshold
          </span>
        </button>

        <button
          type="button"
          onClick={() => setStageFilter(stageFilter === "REQUESTED" ? "ALL_DUE" : "REQUESTED")}
          className={`p-4 rounded-xl border text-left transition-all cursor-pointer ${
            stageFilter === "REQUESTED"
              ? "bg-[#142136] border-[#538BFF] ring-2 ring-[#538BFF]/25"
              : "bg-[#101A2B] border-[#26364C] hover:border-[#538BFF]/50"
          }`}
        >
          <div className="flex items-center justify-between text-[11px] font-semibold uppercase tracking-wider text-[#538BFF]">
            <span>In Renewal Petition</span>
            <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
          </div>
          <span className="text-2xl font-bold text-[#F0F5FF] tabular-nums mt-1.5 block">
            {pipelineBuckets.requested.length}
          </span>
          <span className="text-xs text-[#A5B5CA] mt-1 block">
            Awaiting successor FDR &amp; bank advice
          </span>
        </button>

        <button
          type="button"
          onClick={() => setStageFilter(stageFilter === "SUPERSEDED" ? "ALL_DUE" : "SUPERSEDED")}
          className={`p-4 rounded-xl border text-left transition-all cursor-pointer ${
            stageFilter === "SUPERSEDED"
              ? "bg-[#142136] border-[#B59AFF] ring-2 ring-[#B59AFF]/25"
              : "bg-[#101A2B] border-[#26364C] hover:border-[#B59AFF]/50"
          }`}
        >
          <div className="flex items-center justify-between text-[11px] font-semibold uppercase tracking-wider text-[#B59AFF]">
            <span>Superseded Archive</span>
            <GitFork className="w-3.5 h-3.5" aria-hidden="true" />
          </div>
          <span className="text-2xl font-bold text-[#F0F5FF] tabular-nums mt-1.5 block">
            {pipelineBuckets.superseded.length}
          </span>
          <span className="text-xs text-[#A5B5CA] mt-1 block">
            Preserved predecessor lineage records
          </span>
        </button>
      </div>

      {/* 2. NON-OVERWRITING ROLLOVER WORKFLOW QUEUE */}
      <Card variant="default">
        <CardHeader className="border-b border-[#26364C] pb-4">
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 w-full">
            <div>
              <CardTitle className="text-base font-bold text-[#F0F5FF] flex items-center gap-2">
                <RefreshCw className="w-4 h-4 text-[#E8B45A]" aria-hidden="true" />
                <span>Tenure Renewal &amp; Rollover Pipeline</span>
              </CardTitle>
              <CardDescription className="text-xs text-[#A5B5CA] mt-0.5">
                Successor-preserving renewal queue for maturing deposits; superseded certificates remain audit-retained
              </CardDescription>
            </div>

            <div className="flex items-center gap-2 flex-wrap">
              <div className="w-full sm:w-64">
                <SearchInput
                  placeholder="Filter FDR, bank, IFSC..."
                  value={searchQuery}
                  onChange={setSearchQuery}
                  onClear={() => setSearchQuery("")}
                />
              </div>

              {(stageFilter !== "ALL_DUE" || searchQuery) && (
                <Button
                  variant="outline"
                  size="sm"
                  leftIcon={<RotateCcw className="w-3.5 h-3.5" />}
                  onClick={() => {
                    setStageFilter("ALL_DUE");
                    setSearchQuery("");
                  }}
                >
                  All Actionable Due
                </Button>
              )}
            </div>
          </div>
        </CardHeader>

        <CardContent className="p-4 sm:p-5 space-y-4">
          {/* Workflow Policy Note */}
          <div className="p-3 rounded-xl border border-[#26364C] bg-[#0B1423] text-[11px] text-[#A5B5CA] flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <span>
              <strong className="text-[#F0F5FF]">Non-Overwriting Lineage Rule:</strong> Renewing an FDR generates a linked successor instrument (<code className="font-mono text-[#23B8C8]">RENEWED_ACTIVE</code>) while transitioning the predecessor to <code className="font-mono text-[#B59AFF]">REPLACED_SUPERSEDED</code> without double-counting capital.
            </span>
            <Badge variant="cobalt" size="sm" className="shrink-0">
              {pipelineBuckets.allDue.length} Due Action
            </Badge>
          </div>

          {isAuthBlocked ? (
            <div className="p-6 rounded-xl border border-[#E8B45A]/30 bg-[#151821] text-xs text-[#A5B5CA] text-center">
              Renewal queue requires an authenticated institutional or regulatory operator session.
            </div>
          ) : isDatabaseOffline ? (
            <div className="p-6 rounded-xl border border-[#E87982]/35 bg-[#1A1320] text-xs text-[#F29199] text-center">
              Renewal pipeline unavailable while PostgreSQL connection is offline.
            </div>
          ) : filteredQueue.length === 0 ? (
            <EmptyState
              title={
                stageFilter === "SUPERSEDED"
                  ? "No Superseded Rollover Records Archived"
                  : "No Renewal or Extension Petitions Pending"
              }
              description={
                stageFilter === "SUPERSEDED"
                  ? "Historical predecessor instruments will appear here automatically once an active FDR undergoes rollover renewal."
                  : "Active Fixed Deposits enter this pipeline automatically within 60 days of maturity, upon tenure expiry, or when an institution files a renewal request."
              }
              icon={<Clock className="w-6 h-6 text-[#E8B45A]" />}
            />
          ) : (
            <div className="space-y-3">
              {filteredQueue.map((inst) => {
                const isElapsed = inst.daysToMaturity <= 0;
                const isSuperseded = inst.renewalState === "REPLACED_SUPERSEDED";
                return (
                  <div
                    key={inst.id}
                    className="p-4 rounded-xl border border-[#26364C] bg-[#0B1423] hover:border-[#324763] transition-colors flex flex-col lg:flex-row lg:items-center justify-between gap-4"
                  >
                    <div className="space-y-1.5 min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-mono text-sm font-bold text-[#F0F5FF]">
                          {inst.fdrNumber}
                        </span>
                        <Badge
                          variant={isSuperseded ? "indigo" : isElapsed ? "rose" : "amber"}
                          size="sm"
                          dot
                        >
                          {isSuperseded
                            ? "SUPERSEDED ARCHIVE"
                            : isElapsed
                            ? `ELAPSED ${Math.abs(inst.daysToMaturity)}D AGO`
                            : `MATURES IN ${inst.daysToMaturity}D`}
                        </Badge>
                        <Badge variant="slate" size="sm">
                          {inst.renewalState.replace(/_/g, " ")}
                        </Badge>
                      </div>

                      <p className="text-xs font-medium text-[#A5B5CA]">
                        <strong className="text-[#F0F5FF]">{inst.institutionName}</strong> • {inst.bankName} (
                        <span className="font-mono text-[#23B8C8]">{inst.ifscCode}</span>) • Principal:{" "}
                        <strong className="text-[#F0F5FF] tabular-nums">{formatCurrency(inst.amount)}</strong> • Matures:{" "}
                        <span className="tabular-nums">{formatDate(inst.maturityDate)}</span>
                      </p>
                    </div>

                    <div className="flex items-center gap-2 shrink-0 flex-wrap">
                      <Button
                        variant="outline"
                        size="xs"
                        leftIcon={<GitFork className="w-3.5 h-3.5" />}
                        onClick={() => onOpenLifecycle(inst.id)}
                      >
                        Lineage
                      </Button>

                      <Button
                        variant="outline"
                        size="xs"
                        onClick={() => onOpenWorkbench(inst.id)}
                      >
                        Workbench
                      </Button>

                      {!isSuperseded && (
                        <Button
                          variant="primary"
                          size="xs"
                          rightIcon={<ArrowRight className="w-3.5 h-3.5" />}
                          onClick={() => onOpenRenewalModal(inst)}
                        >
                          Submit Renewal Petition
                        </Button>
                      )}
                      {isSuperseded && (
                        <Badge variant="emerald" size="sm">
                          <CheckCircle2 className="w-3 h-3" />
                          <span>Lineage Preserved</span>
                        </Badge>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
