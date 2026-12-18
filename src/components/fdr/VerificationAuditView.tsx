"use client";

import React, { useState, useMemo } from "react";
import type { AuditLogDto } from "@/lib/fdr/types";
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
} from "@/components/ui";
import {
  ScrollText,
  RotateCcw,
  ArrowUpDown,
  ShieldCheck,
  ChevronDown,
  ChevronUp,
} from "lucide-react";

export interface VerificationAuditViewProps {
  events: AuditLogDto[];
  isAuthBlocked?: boolean;
  isDatabaseOffline?: boolean;
}

type DateRangeFilter = "ALL" | "24H" | "7D" | "30D";
type SortDirection = "DESC" | "ASC";

export function VerificationAuditView({
  events,
  isAuthBlocked = false,
  isDatabaseOffline = false,
}: VerificationAuditViewProps) {
  const [searchQuery, setSearchQuery] = useState("");
  const [actionFilter, setActionFilter] = useState("ALL");
  const [actorFilter, setActorFilter] = useState("ALL");
  const [entityFilter, setEntityFilter] = useState("ALL");
  const [dateRange, setDateRange] = useState<DateRangeFilter>("ALL");
  const [sortOrder, setSortOrder] = useState<SortDirection>("DESC");
  const [expandedId, setExpandedId] = useState<string | null>(null);

  const uniqueActions = useMemo(() => {
    return Array.from(new Set(events.map((e) => e.action).filter(Boolean))).sort();
  }, [events]);

  const uniqueActors = useMemo(() => {
    return Array.from(new Set(events.map((e) => e.actorName).filter(Boolean))).sort();
  }, [events]);

  const uniqueEntities = useMemo(() => {
    return Array.from(new Set(events.map((e) => e.entityType).filter(Boolean))).sort();
  }, [events]);

  const filteredEvents = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const nowMs = Date.now();
    const windowMs: Record<DateRangeFilter, number> = {
      ALL: Number.POSITIVE_INFINITY,
      "24H": 24 * 60 * 60 * 1000,
      "7D": 7 * 24 * 60 * 60 * 1000,
      "30D": 30 * 24 * 60 * 60 * 1000,
    };

    const filtered = events.filter((evt) => {
      if (actionFilter !== "ALL" && evt.action !== actionFilter) return false;
      if (actorFilter !== "ALL" && evt.actorName !== actorFilter) return false;
      if (entityFilter !== "ALL" && evt.entityType !== entityFilter) return false;

      if (dateRange !== "ALL") {
        const createdMs = new Date(evt.createdAt).getTime();
        if (!Number.isFinite(createdMs) || nowMs - createdMs > windowMs[dateRange]) {
          return false;
        }
      }

      if (!q) return true;
      return (
        evt.action.toLowerCase().includes(q) ||
        evt.actorName.toLowerCase().includes(q) ||
        evt.actorRole.toLowerCase().includes(q) ||
        evt.entityType.toLowerCase().includes(q) ||
        evt.entityId.toLowerCase().includes(q) ||
        (evt.fdrNumber || "").toLowerCase().includes(q) ||
        (evt.institutionName || "").toLowerCase().includes(q)
      );
    });

    return filtered.slice().sort((a, b) => {
      const ta = new Date(a.createdAt).getTime();
      const tb = new Date(b.createdAt).getTime();
      return sortOrder === "DESC" ? tb - ta : ta - tb;
    });
  }, [events, searchQuery, actionFilter, actorFilter, entityFilter, dateRange, sortOrder]);

  const hasActiveFilters =
    searchQuery.trim() !== "" ||
    actionFilter !== "ALL" ||
    actorFilter !== "ALL" ||
    entityFilter !== "ALL" ||
    dateRange !== "ALL" ||
    sortOrder !== "DESC";

  const handleReset = () => {
    setSearchQuery("");
    setActionFilter("ALL");
    setActorFilter("ALL");
    setEntityFilter("ALL");
    setDateRange("ALL");
    setSortOrder("DESC");
  };

  return (
    <div className="space-y-6">
      <Card variant="default">
        <CardHeader className="border-b border-[#26364C] pb-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 w-full">
            <div>
              <CardTitle className="text-base font-bold text-[#F0F5FF] flex items-center gap-2">
                <ScrollText className="w-4 h-4 text-[#538BFF]" aria-hidden="true" />
                <span>Regulatory Audit Trail Ledger</span>
              </CardTitle>
              <CardDescription className="text-xs text-[#A5B5CA] mt-0.5">
                Hash-chained verification, lien confirmation, document custody, and workflow transitions from PostgreSQL
              </CardDescription>
            </div>

            <div className="flex items-center gap-2 flex-wrap">
              <Badge variant="emerald" size="sm" dot>
                {events.length} Chained Audit Event{events.length === 1 ? "" : "s"}
              </Badge>
              <Button
                variant="outline"
                size="xs"
                leftIcon={<ArrowUpDown className="w-3.5 h-3.5" />}
                onClick={() => setSortOrder((s) => (s === "DESC" ? "ASC" : "DESC"))}
              >
                {sortOrder === "DESC" ? "Newest First" : "Oldest First"}
              </Button>
            </div>
          </div>
        </CardHeader>

        <CardContent className="p-4 sm:p-5 space-y-4">
          {/* Structured Filter Bar */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-2.5 items-center">
            <div className="sm:col-span-2 lg:col-span-4">
              <SearchInput
                placeholder="Search action, actor, entity ID, FDR..."
                value={searchQuery}
                onChange={setSearchQuery}
                onClear={() => setSearchQuery("")}
              />
            </div>

            <div className="lg:col-span-2">
              <Select
                aria-label="Filter audit events by Action"
                value={actionFilter}
                onChange={(e) => setActionFilter(e.target.value)}
                options={[
                  { value: "ALL", label: "All Actions" },
                  ...uniqueActions.map((a) => ({ value: a, label: a })),
                ]}
              />
            </div>

            <div className="lg:col-span-2">
              <Select
                aria-label="Filter audit events by Actor"
                value={actorFilter}
                onChange={(e) => setActorFilter(e.target.value)}
                options={[
                  { value: "ALL", label: "All Actors" },
                  ...uniqueActors.map((actor) => ({ value: actor, label: actor })),
                ]}
              />
            </div>

            <div className="lg:col-span-2">
              <Select
                aria-label="Filter audit events by Entity Type"
                value={entityFilter}
                onChange={(e) => setEntityFilter(e.target.value)}
                options={[
                  { value: "ALL", label: "All Entities" },
                  ...uniqueEntities.map((ent) => ({ value: ent, label: ent })),
                ]}
              />
            </div>

            <div className="lg:col-span-2 flex items-center gap-2">
              <div className="flex-1">
                <Select
                  aria-label="Filter audit events by Date Range"
                  value={dateRange}
                  onChange={(e) => setDateRange(e.target.value as DateRangeFilter)}
                  options={[
                    { value: "ALL", label: "All Dates" },
                    { value: "24H", label: "Last 24 Hours" },
                    { value: "7D", label: "Last 7 Days" },
                    { value: "30D", label: "Last 30 Days" },
                  ]}
                />
              </div>
              {hasActiveFilters && (
                <Button
                  variant="outline"
                  size="sm"
                  onClick={handleReset}
                  title="Clear all audit filters"
                  aria-label="Clear all audit filters"
                >
                  <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                </Button>
              )}
            </div>
          </div>

          <div className="flex items-center justify-between text-[11px] text-[#91A4BE] px-1">
            <span>
              Showing <strong className="text-[#F0F5FF] tabular-nums">{filteredEvents.length}</strong> of{" "}
              <strong className="text-[#F0F5FF] tabular-nums">{events.length}</strong> loaded audit records
            </span>
            <span className="flex items-center gap-1.5">
              <ShieldCheck className="w-3.5 h-3.5 text-[#36C995]" aria-hidden="true" />
              <span>Application hash chain recorded per state mutation</span>
            </span>
          </div>

          {isAuthBlocked ? (
            <div className="py-10 px-6 text-center text-[#A5B5CA] font-sans text-xs bg-[#0B1423] rounded-xl border border-dashed border-[#26364C]">
              Audit events are restricted to authenticated operators and scrutiny officers.
            </div>
          ) : isDatabaseOffline ? (
            <div className="py-10 px-6 text-center text-[#F29199] font-sans text-xs bg-[#1A1320] rounded-xl border border-dashed border-[#E87982]/40">
              Audit events unavailable while PostgreSQL connection is offline.
            </div>
          ) : filteredEvents.length === 0 ? (
            <EmptyState
              title={
                events.length === 0
                  ? "No Audit Events Recorded Yet"
                  : "No Audit Events Match Active Filters"
              }
              description={
                events.length === 0
                  ? "No verification, document ingestion, lien confirmation, or workflow transition events have been recorded yet for this institutional scope."
                  : "Try resetting or broadening the action, actor, entity type, or date window filters."
              }
              actionLabel={hasActiveFilters ? "Reset Audit Filters" : undefined}
              onAction={hasActiveFilters ? handleReset : undefined}
              icon={<ScrollText className="w-6 h-6 text-[#91A4BE]" />}
            />
          ) : (
            <div className="divide-y divide-[#26364C] rounded-xl border border-[#26364C] bg-[#0B1423] overflow-hidden text-xs">
              {filteredEvents.map((event) => {
                const isExpanded = expandedId === event.id;
                return (
                  <div key={event.id} className="p-4 hover:bg-[#142136]/55 transition-colors">
                    <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                      <div className="space-y-1 min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <Badge variant="cobalt" size="sm">
                            {event.action}
                          </Badge>
                          <span className="text-[#F0F5FF] font-semibold">{event.actorName}</span>
                          <span className="text-[11px] text-[#91A4BE]">({event.actorRole})</span>
                          {event.fdrNumber && (
                            <span className="font-mono text-[11px] text-[#23B8C8]">
                              FDR: {event.fdrNumber}
                            </span>
                          )}
                        </div>
                        <p className="text-[11px] text-[#A5B5CA]">
                          Entity: <span className="font-semibold text-[#F0F5FF]">{event.entityType}</span> (
                          <span className="font-mono">{event.entityId}</span>) •{" "}
                          {event.institutionName || "Central Authority"}
                        </p>
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        <span className="text-[#91A4BE] font-mono text-[11px] tabular-nums">
                          {new Date(event.createdAt).toLocaleString("en-IN")}
                        </span>
                        {event.details && (
                          <button
                            type="button"
                            onClick={() => setExpandedId(isExpanded ? null : event.id)}
                            className="inline-flex items-center gap-1 px-2 py-1 rounded-md border border-[#26364C] bg-[#101A2B] hover:bg-[#142136] text-[11px] text-[#A5B5CA] hover:text-[#F0F5FF] cursor-pointer"
                            aria-expanded={isExpanded}
                          >
                            <span>Payload</span>
                            {isExpanded ? (
                              <ChevronUp className="w-3 h-3" aria-hidden="true" />
                            ) : (
                              <ChevronDown className="w-3 h-3" aria-hidden="true" />
                            )}
                          </button>
                        )}
                      </div>
                    </div>

                    {isExpanded && event.details && (
                      <pre className="mt-3 p-3 rounded-lg bg-[#080E1B] border border-[#26364C] text-[11px] font-mono text-[#A5B5CA] overflow-x-auto">
                        {JSON.stringify(event.details, null, 2)}
                      </pre>
                    )}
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
