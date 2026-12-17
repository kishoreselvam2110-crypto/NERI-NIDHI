"use client";

import React, { useState, useTransition, useMemo } from "react";
import {
  updateApplicationScrutiny,
  ScrutinyInspectionPayload,
} from "./actions";
import {
  calculateFacultyStudentRatio,
  validateBuiltUpArea,
  Facility,
} from "@/lib/compliance";

export interface DashboardFacility extends Facility {
  id: string;
}

export interface DashboardFaculty {
  id: string;
  panNumber: string;
  fullName: string;
  cadre: string;
  qualification: string;
}

export interface DashboardInstitution {
  id: string;
  name: string;
  trustName: string;
  landAreaAcres: number;
  contactEmail: string;
  category: string;
  totalIntake: number;
  facilities: DashboardFacility[];
  faculties: DashboardFaculty[];
}

export interface DashboardApplication {
  id: string;
  institutionId: string;
  currentStatus: "submitted" | "under_scrutiny" | "verified" | "deficient";
  terChargesPaid: boolean;
  submissionDate: string;
  institution: DashboardInstitution;
  inspectionNotes?: {
    profile: { status: "verified" | "deficient" | "pending"; remarks: string };
    infrastructure: { status: "verified" | "deficient" | "pending"; remarks: string };
    facultyFSR: { status: "verified" | "deficient" | "pending"; remarks: string };
    terCharges: { status: "verified" | "deficient" | "pending"; remarks: string };
    overallRemarks: string;
  };
}

export interface DashboardClientProps {
  initialApplications?: DashboardApplication[];
}

export function DashboardClient({ initialApplications = [] }: DashboardClientProps) {
  const [applications, setApplications] = useState<DashboardApplication[]>(initialApplications);
  const [selectedAppId, setSelectedAppId] = useState<string>(initialApplications[0]?.id || "");
  const [statusFilter, setStatusFilter] = useState<string>("all");
  const [dataGridTab, setDataGridTab] = useState<"facilities" | "faculty" | "norms">("facilities");
  const [toastMessage, setToastMessage] = useState<{ text: string; type: "success" | "error" } | null>(null);
  const [isPending, startTransition] = useTransition();

  const selectedApp = applications.find((app) => app.id === selectedAppId) || applications[0] || null;

  // Officer Scrutiny form state for currently selected application
  const [profileStatus, setProfileStatus] = useState<"verified" | "deficient" | "pending">(
    selectedApp?.inspectionNotes?.profile.status || "pending"
  );
  const [profileRemarks, setProfileRemarks] = useState<string>(
    selectedApp?.inspectionNotes?.profile.remarks || ""
  );

  const [infraStatus, setInfraStatus] = useState<"verified" | "deficient" | "pending">(
    selectedApp?.inspectionNotes?.infrastructure.status || "pending"
  );
  const [infraRemarks, setInfraRemarks] = useState<string>(
    selectedApp?.inspectionNotes?.infrastructure.remarks || ""
  );

  const [facultyStatus, setFacultyStatus] = useState<"verified" | "deficient" | "pending">(
    selectedApp?.inspectionNotes?.facultyFSR.status || "pending"
  );
  const [facultyRemarks, setFacultyRemarks] = useState<string>(
    selectedApp?.inspectionNotes?.facultyFSR.remarks || ""
  );

  const [terStatus, setTerStatus] = useState<"verified" | "deficient" | "pending">(
    selectedApp?.inspectionNotes?.terCharges.status || "verified"
  );
  const [terRemarks, setTerRemarks] = useState<string>(
    selectedApp?.inspectionNotes?.terCharges.remarks || ""
  );

  const [overallStatus, setOverallStatus] = useState<"submitted" | "under_scrutiny" | "verified" | "deficient">(
    selectedApp?.currentStatus || "submitted"
  );
  const [overallRemarks, setOverallRemarks] = useState<string>(
    selectedApp?.inspectionNotes?.overallRemarks || ""
  );

  // Sync state when selectedApp changes
  const handleSelectApp = (app: DashboardApplication) => {
    setSelectedAppId(app.id);
    setProfileStatus(app.inspectionNotes?.profile.status || "pending");
    setProfileRemarks(app.inspectionNotes?.profile.remarks || "");
    setInfraStatus(app.inspectionNotes?.infrastructure.status || "pending");
    setInfraRemarks(app.inspectionNotes?.infrastructure.remarks || "");
    setFacultyStatus(app.inspectionNotes?.facultyFSR.status || "pending");
    setFacultyRemarks(app.inspectionNotes?.facultyFSR.remarks || "");
    setTerStatus(app.inspectionNotes?.terCharges.status || "verified");
    setTerRemarks(app.inspectionNotes?.terCharges.remarks || "");
    setOverallStatus(app.currentStatus);
    setOverallRemarks(app.inspectionNotes?.overallRemarks || "");
  };

  // Live calculations for selected institution
  const fsrNorm = useMemo(() => {
    return calculateFacultyStudentRatio(
      selectedApp?.institution?.totalIntake || 0,
      selectedApp?.institution?.faculties?.length || 0
    );
  }, [selectedApp]);

  const areaNorm = useMemo(() => {
    return validateBuiltUpArea(selectedApp?.institution?.facilities || [], 1000);
  }, [selectedApp]);

  // Statistics
  const stats = useMemo(() => {
    const total = applications.length;
    const submitted = applications.filter((a) => a.currentStatus === "submitted").length;
    const scrutiny = applications.filter((a) => a.currentStatus === "under_scrutiny").length;
    const verified = applications.filter((a) => a.currentStatus === "verified").length;
    const deficient = applications.filter((a) => a.currentStatus === "deficient").length;
    return { total, submitted, scrutiny, verified, deficient };
  }, [applications]);

  // Filtered applications
  const filteredApps = useMemo(() => {
    if (statusFilter === "all") return applications;
    return applications.filter((app) => app.currentStatus === statusFilter);
  }, [applications, statusFilter]);

  // Submit scrutiny assessment action
  const handleSaveScrutiny = () => {
    const payload: ScrutinyInspectionPayload = {
      applicationId: selectedApp.id,
      status: overallStatus,
      inspectionItems: {
        institutionalProfile: { status: profileStatus, remarks: profileRemarks },
        infrastructure: { status: infraStatus, remarks: infraRemarks },
        facultyFSR: { status: facultyStatus, remarks: facultyRemarks },
        terCharges: { status: terStatus, remarks: terRemarks },
      },
      overallRemarks,
    };

    startTransition(async () => {
      const response = await updateApplicationScrutiny(payload);
      if (response.success) {
        // Update local state
        setApplications((prev) =>
          prev.map((app) =>
            app.id === selectedApp.id
              ? {
                  ...app,
                  currentStatus: overallStatus,
                  inspectionNotes: {
                    profile: { status: profileStatus, remarks: profileRemarks },
                    infrastructure: { status: infraStatus, remarks: infraRemarks },
                    facultyFSR: { status: facultyStatus, remarks: facultyRemarks },
                    terCharges: { status: terStatus, remarks: terRemarks },
                    overallRemarks,
                  },
                }
              : app
          )
        );

        setToastMessage({
          text: `Application ${selectedApp.id} updated to '${overallStatus.toUpperCase()}' in database.`,
          type: "success",
        });

        setTimeout(() => setToastMessage(null), 4000);
      } else {
        setToastMessage({
          text: "Failed to update application database model.",
          type: "error",
        });
      }
    });
  };

  const getStatusBadge = (status: string) => {
    switch (status) {
      case "verified":
        return "bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-[#0F2421] dark:text-[#36C995] dark:border-[#36C995]/30";
      case "deficient":
        return "bg-rose-50 text-rose-700 border-rose-200 dark:bg-[#1E1418] dark:text-[#E87982] dark:border-[#E87982]/30";
      case "under_scrutiny":
        return "bg-amber-50 text-amber-700 border-amber-200 dark:bg-[#151821] dark:text-[#E8B45A] dark:border-[#E8B45A]/30";
      default:
        return "bg-slate-100 text-slate-700 border-slate-200 dark:bg-[#142136] dark:text-[#A5B5CA] dark:border-[#26364C]";
    }
  };

  if (!selectedApp || applications.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center p-16 text-center border border-dashed rounded-xl bg-white dark:bg-[#101A2B] border-zinc-200 dark:border-[#26364C] space-y-4">
        <div className="h-12 w-12 rounded-xl bg-zinc-100 dark:bg-[#0B1423] border border-transparent dark:border-[#26364C] flex items-center justify-center text-xl">
          🏛
        </div>
        <div className="space-y-1">
          <h2 className="text-base font-semibold text-zinc-900 dark:text-[#F0F5FF]">
            Institution not configured
          </h2>
          <p className="text-xs text-zinc-500 dark:text-[#A5B5CA] max-w-sm">
            No verified institution profile or active regulatory applications are currently registered. Real institutional data from an authenticated session or PostgreSQL database is required.
          </p>
        </div>
        <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-full text-[11px] bg-zinc-100 dark:bg-[#0B1423] border border-transparent dark:border-[#26364C] text-zinc-600 dark:text-[#91A4BE] font-medium">
          <span className="h-1.5 w-1.5 rounded-full bg-zinc-400 dark:bg-[#91A4BE]" /> Zero verified applications loaded
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Toast Alert */}
      {toastMessage && (
        <div
          className={`p-4 rounded-xl border flex items-center justify-between text-xs font-semibold shadow-md transition-all ${
            toastMessage.type === "success"
              ? "bg-emerald-500/10 border-emerald-500/30 text-emerald-800 dark:text-emerald-200"
              : "bg-rose-500/10 border-rose-500/30 text-rose-800 dark:text-rose-200"
          }`}
        >
          <div className="flex items-center gap-2">
            <span className="text-base">{toastMessage.type === "success" ? "✓" : "!"}</span>
            <span>{toastMessage.text}</span>
          </div>
          <button
            onClick={() => setToastMessage(null)}
            className="text-slate-400 hover:text-slate-600"
          >
            ✕
          </button>
        </div>
      )}

      {/* KPI Metrics Ribbon */}
      <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
        <div
          onClick={() => setStatusFilter("all")}
          className={`cursor-pointer p-4 rounded-xl border transition-all ${
            statusFilter === "all"
              ? "bg-teal-50/50 border-teal-300 dark:bg-[#142136] dark:border-[#538BFF] ring-2 ring-teal-600/20 dark:ring-[#538BFF]/25"
              : "bg-white dark:bg-[#101A2B] border-slate-200 dark:border-[#26364C] hover:border-slate-300 dark:hover:border-[#324763]"
          }`}
        >
          <span className="text-[11px] font-semibold text-slate-500 dark:text-[#91A4BE] uppercase tracking-wider block">
            All Applications
          </span>
          <span className="text-2xl font-semibold tabular-nums text-slate-900 dark:text-[#F0F5FF] mt-1 block">
            {stats.total}
          </span>
        </div>

        <div
          onClick={() => setStatusFilter("submitted")}
          className={`cursor-pointer p-4 rounded-xl border transition-all ${
            statusFilter === "submitted"
              ? "bg-slate-100 border-slate-400 dark:bg-[#142136] dark:border-[#538BFF] ring-2 ring-slate-500/20 dark:ring-[#538BFF]/25"
              : "bg-white dark:bg-[#101A2B] border-slate-200 dark:border-[#26364C] hover:border-slate-300 dark:hover:border-[#324763]"
          }`}
        >
          <span className="text-[11px] font-semibold text-slate-500 dark:text-[#91A4BE] uppercase tracking-wider block">
            New Submissions
          </span>
          <span className="text-2xl font-semibold tabular-nums text-slate-700 dark:text-[#F0F5FF] mt-1 block">
            {stats.submitted}
          </span>
        </div>

        <div
          onClick={() => setStatusFilter("under_scrutiny")}
          className={`cursor-pointer p-4 rounded-xl border transition-all ${
            statusFilter === "under_scrutiny"
              ? "bg-amber-50 border-amber-400 dark:bg-[#142136] dark:border-[#E8B45A] ring-2 ring-amber-500/20 dark:ring-[#E8B45A]/25"
              : "bg-white dark:bg-[#101A2B] border-slate-200 dark:border-[#26364C] hover:border-slate-300 dark:hover:border-[#324763]"
          }`}
        >
          <span className="text-[11px] font-semibold text-amber-600 dark:text-[#E8B45A] uppercase tracking-wider block">
            Under Scrutiny
          </span>
          <span className="text-2xl font-semibold tabular-nums text-amber-700 dark:text-[#F0F5FF] mt-1 block">
            {stats.scrutiny}
          </span>
        </div>

        <div
          onClick={() => setStatusFilter("verified")}
          className={`cursor-pointer p-4 rounded-xl border transition-all ${
            statusFilter === "verified"
              ? "bg-emerald-50 border-emerald-400 dark:bg-[#142136] dark:border-[#36C995] ring-2 ring-emerald-500/20 dark:ring-[#36C995]/25"
              : "bg-white dark:bg-[#101A2B] border-slate-200 dark:border-[#26364C] hover:border-slate-300 dark:hover:border-[#324763]"
          }`}
        >
          <span className="text-[11px] font-semibold text-emerald-600 dark:text-[#36C995] uppercase tracking-wider block">
            Verified
          </span>
          <span className="text-2xl font-semibold tabular-nums text-emerald-700 dark:text-[#F0F5FF] mt-1 block">
            {stats.verified}
          </span>
        </div>

        <div
          onClick={() => setStatusFilter("deficient")}
          className={`cursor-pointer p-4 rounded-xl border transition-all ${
            statusFilter === "deficient"
              ? "bg-rose-50 border-rose-400 dark:bg-[#142136] dark:border-[#E87982] ring-2 ring-rose-500/20 dark:ring-[#E87982]/25"
              : "bg-white dark:bg-[#101A2B] border-slate-200 dark:border-[#26364C] hover:border-slate-300 dark:hover:border-[#324763]"
          }`}
        >
          <span className="text-[11px] font-semibold text-rose-600 dark:text-[#E87982] uppercase tracking-wider block">
            Deficient
          </span>
          <span className="text-2xl font-semibold tabular-nums text-rose-700 dark:text-[#F0F5FF] mt-1 block">
            {stats.deficient}
          </span>
        </div>
      </div>

      {/* Applications Quick-Select List */}
      <div className="bg-white dark:bg-[#101A2B] border border-slate-200 dark:border-[#26364C] rounded-xl p-4 shadow-xs">
        <div className="flex items-center justify-between mb-3">
          <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-[#91A4BE]">
            Incoming Applications Queue ({filteredApps.length})
          </h3>
          <span className="text-[11px] text-slate-400 dark:text-[#91A4BE]">
            Select an application to open split-screen inspection
          </span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          {filteredApps.map((app) => {
            const isSelected = app.id === selectedApp.id;
            return (
              <div
                key={app.id}
                onClick={() => handleSelectApp(app)}
                className={`cursor-pointer p-3.5 rounded-xl border text-left transition-all ${
                  isSelected
                    ? "border-teal-700 dark:border-[#538BFF] bg-teal-50/40 dark:bg-[#142136] ring-2 ring-teal-600/20 dark:ring-[#538BFF]/25"
                    : "border-slate-200 dark:border-[#26364C] hover:border-slate-300 dark:hover:border-[#324763] bg-white dark:bg-[#0B1423]"
                }`}
              >
                <div className="flex items-center justify-between mb-1.5">
                  <span className="font-mono text-xs font-semibold text-slate-700 dark:text-[#538BFF]">
                    {app.id}
                  </span>
                  <span
                    className={`text-[10px] font-semibold px-2 py-0.5 rounded-full uppercase border ${getStatusBadge(
                      app.currentStatus
                    )}`}
                  >
                    {app.currentStatus.replace("_", " ")}
                  </span>
                </div>
                <h4 className="text-xs font-semibold text-slate-900 dark:text-[#F0F5FF] truncate">
                  {app.institution.name}
                </h4>
                <div className="flex items-center justify-between text-[11px] text-slate-500 dark:text-[#A5B5CA] mt-2 tabular-nums">
                  <span>Intake: {app.institution.totalIntake}</span>
                  <span>{new Date(app.submissionDate).toLocaleDateString()}</span>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* SPLIT-SCREEN INSPECTION INTERFACE */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* LEFT PANEL: Submitted Data Grid (7 Cols) */}
        <div className="lg:col-span-7 bg-white dark:bg-[#101A2B] border border-slate-200 dark:border-[#26364C] rounded-xl p-6 shadow-xs space-y-6">
          {/* Header & Meta */}
          <div className="border-b border-slate-200 dark:border-[#26364C] pb-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div>
                <span className="text-[10px] font-mono uppercase bg-slate-100 dark:bg-[#0B1423] border border-transparent dark:border-[#26364C] px-2 py-0.5 rounded text-slate-600 dark:text-[#A5B5CA]">
                  Application Dossier: {selectedApp.id}
                </span>
                <h2 className="text-xl font-semibold text-slate-900 dark:text-[#F0F5FF] mt-1">
                  {selectedApp.institution.name}
                </h2>
                <p className="text-xs text-slate-500 dark:text-[#A5B5CA] mt-0.5">
                  Trust: {selectedApp.institution.trustName} • Land: {selectedApp.institution.landAreaAcres} Acres
                </p>
              </div>

              <div className="flex flex-col items-end gap-1">
                <span
                  className={`text-[11px] font-semibold px-3 py-1 rounded-full uppercase border ${getStatusBadge(
                    selectedApp?.currentStatus || "submitted"
                  )}`}
                >
                  {selectedApp.currentStatus.replace("_", " ")}
                </span>
                <span className="text-[11px] text-slate-400 dark:text-[#91A4BE]">
                  TER Charges:{" "}
                  <strong className={selectedApp.terChargesPaid ? "text-emerald-600 dark:text-[#36C995]" : "text-rose-600 dark:text-[#E87982]"}>
                    {selectedApp.terChargesPaid ? "Paid ✓" : "Pending ✗"}
                  </strong>
                </span>
              </div>
            </div>
          </div>

          {/* Sub-Tabs: Facilities vs Faculty vs Calculated Norms */}
          <div className="flex items-center gap-2 border-b border-slate-200 dark:border-[#26364C] pb-2">
            <button
              onClick={() => setDataGridTab("facilities")}
              className={`px-3 py-1.5 text-xs font-semibold rounded-lg transition-colors cursor-pointer ${
                dataGridTab === "facilities"
                  ? "bg-slate-900 text-white dark:bg-[#2F68E8] dark:text-white"
                  : "text-slate-600 dark:text-[#A5B5CA] hover:bg-slate-100 dark:hover:bg-[#142136]"
              }`}
            >
              Infrastructure Grid ({selectedApp.institution.facilities.length})
            </button>
            <button
              onClick={() => setDataGridTab("faculty")}
              className={`px-3 py-1.5 text-xs font-semibold rounded-lg transition-colors cursor-pointer ${
                dataGridTab === "faculty"
                  ? "bg-slate-900 text-white dark:bg-[#2F68E8] dark:text-white"
                  : "text-slate-600 dark:text-[#A5B5CA] hover:bg-slate-100 dark:hover:bg-[#142136]"
              }`}
            >
              Faculty Roster ({selectedApp.institution.faculties.length})
            </button>
            <button
              onClick={() => setDataGridTab("norms")}
              className={`px-3 py-1.5 text-xs font-semibold rounded-lg transition-colors cursor-pointer ${
                dataGridTab === "norms"
                  ? "bg-slate-900 text-white dark:bg-[#2F68E8] dark:text-white"
                  : "text-slate-600 dark:text-[#A5B5CA] hover:bg-slate-100 dark:hover:bg-[#142136]"
              }`}
            >
              Engine Norms Evaluation
            </button>
          </div>

          {/* TAB 1: Facilities Data Grid */}
          {dataGridTab === "facilities" && (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-[#26364C] text-slate-500 dark:text-[#91A4BE]">
                    <th className="pb-2 font-semibold">#</th>
                    <th className="pb-2 font-semibold">Room Type</th>
                    <th className="pb-2 font-semibold text-right">Area (sq.m)</th>
                    <th className="pb-2 font-semibold text-right">Seating</th>
                    <th className="pb-2 font-semibold text-center">Barrier-Free</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-[#26364C]">
                  {selectedApp.institution.facilities.map((fac, idx) => (
                    <tr key={fac.id} className="hover:bg-slate-50/50 dark:hover:bg-[#142136]">
                      <td className="py-2.5 tabular-nums text-slate-400 dark:text-[#91A4BE]">{idx + 1}</td>
                      <td className="py-2.5 font-semibold text-slate-800 dark:text-[#F0F5FF]">
                        {fac.roomType}
                      </td>
                      <td className="py-2.5 tabular-nums text-right text-slate-700 dark:text-[#A5B5CA]">
                        {fac.areaSqM}
                      </td>
                      <td className="py-2.5 tabular-nums text-right text-slate-700 dark:text-[#A5B5CA]">
                        {fac.seatingCapacity ?? "-"}
                      </td>
                      <td className="py-2.5 text-center">
                        <span
                          className={`text-[10px] px-2 py-0.5 rounded-full font-semibold ${
                            fac.isBarrierFree
                              ? "bg-emerald-100 text-emerald-700 dark:bg-[#0F2421] dark:text-[#36C995]"
                              : "bg-slate-100 text-slate-500 dark:bg-[#142136] dark:text-[#91A4BE]"
                          }`}
                        >
                          {fac.isBarrierFree ? "Yes" : "No"}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>

              <div className="mt-4 p-3 rounded-xl bg-slate-50 dark:bg-[#0B1423] border border-slate-200 dark:border-[#26364C] text-xs flex justify-between items-center">
                <span className="text-slate-500 dark:text-[#A5B5CA]">Total Valid Built-Up Area:</span>
                <span className="font-semibold text-sm tabular-nums text-slate-900 dark:text-[#F0F5FF]">
                  {areaNorm.totalValidArea} sq.m{" "}
                  <span
                    className={`text-xs ml-1 font-semibold ${
                      areaNorm.isCompliant ? "text-emerald-600 dark:text-[#36C995]" : "text-rose-600 dark:text-[#E87982]"
                    }`}
                  >
                    ({areaNorm.isCompliant ? "Compliant" : "Deficient"})
                  </span>
                </span>
              </div>
            </div>
          )}

          {/* TAB 2: Faculty Roster Grid */}
          {dataGridTab === "faculty" && (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-[#26364C] text-slate-500 dark:text-[#91A4BE]">
                    <th className="pb-2 font-semibold">#</th>
                    <th className="pb-2 font-semibold">Faculty Name</th>
                    <th className="pb-2 font-semibold">PAN Number</th>
                    <th className="pb-2 font-semibold">Cadre</th>
                    <th className="pb-2 font-semibold">Qualification</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-[#26364C]">
                  {selectedApp.institution.faculties.map((f, idx) => (
                    <tr key={f.id} className="hover:bg-slate-50/50 dark:hover:bg-[#142136]">
                      <td className="py-2.5 tabular-nums text-slate-400 dark:text-[#91A4BE]">{idx + 1}</td>
                      <td className="py-2.5 font-semibold text-slate-800 dark:text-[#F0F5FF]">
                        {f.fullName}
                      </td>
                      <td className="py-2.5 font-mono text-slate-600 dark:text-[#A5B5CA]">
                        {f.panNumber}
                      </td>
                      <td className="py-2.5 text-slate-700 dark:text-[#A5B5CA]">
                        {f.cadre}
                      </td>
                      <td className="py-2.5 text-slate-600 dark:text-[#91A4BE]">
                        {f.qualification}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>

              <div className="mt-4 p-3 rounded-xl bg-slate-50 dark:bg-[#0B1423] border border-slate-200 dark:border-[#26364C] text-xs flex justify-between items-center">
                <span className="text-slate-500 dark:text-[#A5B5CA]">
                  FSR Ratio (Intake: {selectedApp.institution.totalIntake} / Faculty: {selectedApp.institution.faculties.length}):
                </span>
                <span className="font-semibold text-sm tabular-nums text-slate-900 dark:text-[#F0F5FF]">
                  1 : {fsrNorm.studentToFacultyRatio ?? "-"}{" "}
                  <span
                    className={`text-xs ml-1 font-semibold ${
                      fsrNorm.isCompliant ? "text-emerald-600 dark:text-[#36C995]" : "text-rose-600 dark:text-[#E87982]"
                    }`}
                  >
                    ({fsrNorm.isCompliant ? "Compliant" : "Deficient"})
                  </span>
                </span>
              </div>
            </div>
          )}

          {/* TAB 3: Calculated Norms Evaluation */}
          {dataGridTab === "norms" && (
            <div className="space-y-4 text-xs">
              <div className="p-4 rounded-xl border border-slate-200 dark:border-[#26364C] bg-slate-50/50 dark:bg-[#0B1423] space-y-2">
                <div className="flex justify-between items-center">
                  <h4 className="font-semibold text-slate-900 dark:text-[#F0F5FF]">
                    Faculty-Student Ratio Assessment
                  </h4>
                  <span
                    className={`font-semibold px-2 py-0.5 rounded text-[10px] uppercase ${
                      fsrNorm.isCompliant ? "bg-emerald-100 text-emerald-700 dark:bg-[#0F2421] dark:text-[#36C995]" : "bg-rose-100 text-rose-700 dark:bg-[#1E1418] dark:text-[#E87982]"
                    }`}
                  >
                    {fsrNorm.isCompliant ? "Norm Satisfied" : "Deficient FSR"}
                  </span>
                </div>
                <p className="text-slate-500 dark:text-[#A5B5CA]">
                  Mandatory threshold: 1:20 (0.05). Current institution ratio: {fsrNorm.ratio} (1:{fsrNorm.studentToFacultyRatio}).
                </p>
                <div className="grid grid-cols-3 gap-2 pt-2 border-t border-slate-200 dark:border-[#26364C] tabular-nums">
                  <div>
                    <span className="text-slate-400 dark:text-[#91A4BE] block">Total Intake:</span>
                    <strong className="text-slate-800 dark:text-[#F0F5FF]">{selectedApp.institution.totalIntake}</strong>
                  </div>
                  <div>
                    <span className="text-slate-400 dark:text-[#91A4BE] block">Current Faculty:</span>
                    <strong className="text-slate-800 dark:text-[#F0F5FF]">{selectedApp.institution.faculties.length}</strong>
                  </div>
                  <div>
                    <span className="text-slate-400 dark:text-[#91A4BE] block">Min. Required:</span>
                    <strong className="text-teal-700 dark:text-[#23B8C8]">
                      {Math.ceil(selectedApp.institution.totalIntake * 0.05)} members
                    </strong>
                  </div>
                </div>
              </div>

              <div className="p-4 rounded-xl border border-slate-200 dark:border-[#26364C] bg-slate-50/50 dark:bg-[#0B1423] space-y-2">
                <div className="flex justify-between items-center">
                  <h4 className="font-semibold text-slate-900 dark:text-[#F0F5FF]">
                    Built-Up Area Assessment
                  </h4>
                  <span
                    className={`font-semibold px-2 py-0.5 rounded text-[10px] uppercase ${
                      areaNorm.isCompliant ? "bg-emerald-100 text-emerald-700 dark:bg-[#0F2421] dark:text-[#36C995]" : "bg-rose-100 text-rose-700 dark:bg-[#1E1418] dark:text-[#E87982]"
                    }`}
                  >
                    {areaNorm.isCompliant ? "Norm Satisfied" : "Deficient Area"}
                  </span>
                </div>
                <p className="text-slate-500 dark:text-[#A5B5CA]">
                  Threshold: 1,000 sq.m. Total instructional & administrative area: {areaNorm.totalValidArea} sq.m.
                </p>
                <div className="grid grid-cols-3 gap-2 pt-2 border-t border-slate-200 dark:border-[#26364C] tabular-nums">
                  <div>
                    <span className="text-slate-400 dark:text-[#91A4BE] block">Instructional:</span>
                    <strong className="text-slate-800 dark:text-[#F0F5FF]">{areaNorm.totalInstructionalArea} sq.m</strong>
                  </div>
                  <div>
                    <span className="text-slate-400 dark:text-[#91A4BE] block">Administrative:</span>
                    <strong className="text-slate-800 dark:text-[#F0F5FF]">{areaNorm.totalAdministrativeArea} sq.m</strong>
                  </div>
                  <div>
                    <span className="text-slate-400 dark:text-[#91A4BE] block">Margin:</span>
                    <strong className={areaNorm.deficitOrSurplus >= 0 ? "text-emerald-600 dark:text-[#36C995]" : "text-rose-600 dark:text-[#E87982]"}>
                      {areaNorm.deficitOrSurplus >= 0 ? `+${areaNorm.deficitOrSurplus}` : areaNorm.deficitOrSurplus} sq.m
                    </strong>
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>

        {/* RIGHT PANEL: Officer Scrutiny & Assessment Station (5 Cols) */}
        <div className="lg:col-span-5 bg-white dark:bg-[#101A2B] border border-slate-200 dark:border-[#26364C] rounded-xl p-6 shadow-xs space-y-5 lg:sticky lg:top-6">
          <div className="border-b border-slate-200 dark:border-[#26364C] pb-3">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-semibold text-slate-900 dark:text-[#F0F5FF]">
                Scrutiny Officer Inspection Station
              </h3>
              <span className="text-[10px] uppercase bg-teal-50 dark:bg-[#102633] text-teal-800 dark:text-[#23B8C8] border border-transparent dark:border-[#23B8C8]/30 px-2 py-0.5 rounded font-semibold">
                DB Connected
              </span>
            </div>
            <p className="text-xs text-slate-500 dark:text-[#A5B5CA] mt-1">
              Mark checklist criteria as &apos;Verified&apos; or &apos;Deficient&apos; and record remarks for institutional compliance.
            </p>
          </div>

          <div className="space-y-4">
            {/* Checklist Item 1: Profile & Land */}
            <div className="p-3.5 rounded-xl border border-slate-200 dark:border-[#26364C] bg-slate-50/50 dark:bg-[#0B1423] space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-slate-800 dark:text-[#F0F5FF]">
                  1. Institutional Profile & Land Norms
                </span>
                <div className="flex gap-1">
                  <button
                    type="button"
                    onClick={() => setProfileStatus("verified")}
                    className={`px-2.5 py-1 text-[11px] font-semibold rounded cursor-pointer ${
                      profileStatus === "verified"
                        ? "bg-emerald-600 dark:bg-[#36C995] text-white dark:text-[#080E1B]"
                        : "bg-slate-200 dark:bg-[#142136] text-slate-700 dark:text-[#A5B5CA] hover:bg-slate-300 dark:hover:bg-[#192842]"
                    }`}
                  >
                    Verified
                  </button>
                  <button
                    type="button"
                    onClick={() => setProfileStatus("deficient")}
                    className={`px-2.5 py-1 text-[11px] font-semibold rounded cursor-pointer ${
                      profileStatus === "deficient"
                        ? "bg-rose-600 dark:bg-[#E87982] text-white dark:text-[#080E1B]"
                        : "bg-slate-200 dark:bg-[#142136] text-slate-700 dark:text-[#A5B5CA] hover:bg-slate-300 dark:hover:bg-[#192842]"
                    }`}
                  >
                    Deficient
                  </button>
                </div>
              </div>
              <input
                type="text"
                placeholder="Officer remarks on land documents / society deed..."
                value={profileRemarks}
                onChange={(e) => setProfileRemarks(e.target.value)}
                className="w-full px-2.5 py-1.5 text-xs rounded border border-slate-300 dark:border-[#26364C] bg-white dark:bg-[#101A2B] text-slate-800 dark:text-[#F0F5FF] outline-none focus:border-[#538BFF]"
              />
            </div>

            {/* Checklist Item 2: Infrastructure & Built-Up Area */}
            <div className="p-3.5 rounded-xl border border-slate-200 dark:border-[#26364C] bg-slate-50/50 dark:bg-[#0B1423] space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-slate-800 dark:text-[#F0F5FF]">
                  2. Built-Up Area & Infrastructure
                </span>
                <div className="flex gap-1">
                  <button
                    type="button"
                    onClick={() => setInfraStatus("verified")}
                    className={`px-2.5 py-1 text-[11px] font-semibold rounded cursor-pointer ${
                      infraStatus === "verified"
                        ? "bg-emerald-600 dark:bg-[#36C995] text-white dark:text-[#080E1B]"
                        : "bg-slate-200 dark:bg-[#142136] text-slate-700 dark:text-[#A5B5CA] hover:bg-slate-300 dark:hover:bg-[#192842]"
                    }`}
                  >
                    Verified
                  </button>
                  <button
                    type="button"
                    onClick={() => setInfraStatus("deficient")}
                    className={`px-2.5 py-1 text-[11px] font-semibold rounded cursor-pointer ${
                      infraStatus === "deficient"
                        ? "bg-rose-600 dark:bg-[#E87982] text-white dark:text-[#080E1B]"
                        : "bg-slate-200 dark:bg-[#142136] text-slate-700 dark:text-[#A5B5CA] hover:bg-slate-300 dark:hover:bg-[#192842]"
                    }`}
                  >
                    Deficient
                  </button>
                </div>
              </div>
              <input
                type="text"
                placeholder="Officer remarks on laboratories, barrier-free access..."
                value={infraRemarks}
                onChange={(e) => setInfraRemarks(e.target.value)}
                className="w-full px-2.5 py-1.5 text-xs rounded border border-slate-300 dark:border-[#26364C] bg-white dark:bg-[#101A2B] text-slate-800 dark:text-[#F0F5FF] outline-none focus:border-[#538BFF]"
              />
            </div>

            {/* Checklist Item 3: Faculty Roster & FSR Ratio */}
            <div className="p-3.5 rounded-xl border border-slate-200 dark:border-[#26364C] bg-slate-50/50 dark:bg-[#0B1423] space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-slate-800 dark:text-[#F0F5FF]">
                  3. Faculty Cadre & 1:20 FSR Norm
                </span>
                <div className="flex gap-1">
                  <button
                    type="button"
                    onClick={() => setFacultyStatus("verified")}
                    className={`px-2.5 py-1 text-[11px] font-semibold rounded cursor-pointer ${
                      facultyStatus === "verified"
                        ? "bg-emerald-600 dark:bg-[#36C995] text-white dark:text-[#080E1B]"
                        : "bg-slate-200 dark:bg-[#142136] text-slate-700 dark:text-[#A5B5CA] hover:bg-slate-300 dark:hover:bg-[#192842]"
                    }`}
                  >
                    Verified
                  </button>
                  <button
                    type="button"
                    onClick={() => setFacultyStatus("deficient")}
                    className={`px-2.5 py-1 text-[11px] font-semibold rounded cursor-pointer ${
                      facultyStatus === "deficient"
                        ? "bg-rose-600 dark:bg-[#E87982] text-white dark:text-[#080E1B]"
                        : "bg-slate-200 dark:bg-[#142136] text-slate-700 dark:text-[#A5B5CA] hover:bg-slate-300 dark:hover:bg-[#192842]"
                    }`}
                  >
                    Deficient
                  </button>
                </div>
              </div>
              <input
                type="text"
                placeholder="Officer remarks on faculty credentials & cadre..."
                value={facultyRemarks}
                onChange={(e) => setFacultyRemarks(e.target.value)}
                className="w-full px-2.5 py-1.5 text-xs rounded border border-slate-300 dark:border-[#26364C] bg-white dark:bg-[#101A2B] text-slate-800 dark:text-[#F0F5FF] outline-none focus:border-[#538BFF]"
              />
            </div>

            {/* Checklist Item 4: Statutory Affiliation Fees */}
            <div className="p-3.5 rounded-xl border border-slate-200 dark:border-[#26364C] bg-slate-50/50 dark:bg-[#0B1423] space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-slate-800 dark:text-[#F0F5FF]">
                  4. Statutory TER Charges & Fees
                </span>
                <div className="flex gap-1">
                  <button
                    type="button"
                    onClick={() => setTerStatus("verified")}
                    className={`px-2.5 py-1 text-[11px] font-semibold rounded cursor-pointer ${
                      terStatus === "verified"
                        ? "bg-emerald-600 dark:bg-[#36C995] text-white dark:text-[#080E1B]"
                        : "bg-slate-200 dark:bg-[#142136] text-slate-700 dark:text-[#A5B5CA] hover:bg-slate-300 dark:hover:bg-[#192842]"
                    }`}
                  >
                    Verified
                  </button>
                  <button
                    type="button"
                    onClick={() => setTerStatus("deficient")}
                    className={`px-2.5 py-1 text-[11px] font-semibold rounded cursor-pointer ${
                      terStatus === "deficient"
                        ? "bg-rose-600 dark:bg-[#E87982] text-white dark:text-[#080E1B]"
                        : "bg-slate-200 dark:bg-[#142136] text-slate-700 dark:text-[#A5B5CA] hover:bg-slate-300 dark:hover:bg-[#192842]"
                    }`}
                  >
                    Deficient
                  </button>
                </div>
              </div>
              <input
                type="text"
                placeholder="Payment clearance remarks..."
                value={terRemarks}
                onChange={(e) => setTerRemarks(e.target.value)}
                className="w-full px-2.5 py-1.5 text-xs rounded border border-slate-300 dark:border-[#26364C] bg-white dark:bg-[#101A2B] text-slate-800 dark:text-[#F0F5FF] outline-none focus:border-[#538BFF]"
              />
            </div>

            {/* Final Overall Assessment */}
            <div className="pt-2 border-t border-slate-200 dark:border-[#26364C] space-y-3">
              <div>
                <label className="block text-xs font-semibold text-slate-800 dark:text-[#F0F5FF] mb-1">
                  Target Application State (Prisma Model Update)
                </label>
                <select
                  value={overallStatus}
                  onChange={(e) =>
                    setOverallStatus(e.target.value as "submitted" | "under_scrutiny" | "verified" | "deficient")
                  }
                  className="w-full px-3 py-2 text-xs font-semibold rounded-lg border border-slate-300 dark:border-[#26364C] bg-white dark:bg-[#0B1423] text-slate-900 dark:text-[#F0F5FF]"
                >
                  <option value="under_scrutiny">UNDER_SCRUTINY (Inspection In Progress)</option>
                  <option value="verified">VERIFIED (All Norms Approved)</option>
                  <option value="deficient">DEFICIENT (Deficiencies Memo Issued)</option>
                  <option value="submitted">SUBMITTED (Pending Officer Assignment)</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-800 dark:text-[#F0F5FF] mb-1">
                  Overall Scrutiny Summary & Deficiency Memo
                </label>
                <textarea
                  rows={3}
                  placeholder="Summarize the inspection findings, citations, or approval recommendations..."
                  value={overallRemarks}
                  onChange={(e) => setOverallRemarks(e.target.value)}
                  className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-[#26364C] bg-white dark:bg-[#0B1423] text-slate-900 dark:text-[#F0F5FF] outline-none focus:border-[#538BFF]"
                />
              </div>

              <button
                type="button"
                disabled={isPending}
                onClick={handleSaveScrutiny}
                className="w-full py-2.5 px-4 rounded-lg text-xs font-semibold text-white bg-[#2F68E8] hover:bg-[#4178F6] disabled:opacity-60 shadow-xs transition-colors flex items-center justify-center gap-2 cursor-pointer"
              >
                {isPending ? (
                  <>
                    <span className="h-3 w-3 rounded-full border-2 border-white border-t-transparent animate-spin" />
                    <span>Committing to Database...</span>
                  </>
                ) : (
                  <span>Commit Scrutiny Assessment & Update Model</span>
                )}
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
