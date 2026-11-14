import React from "react";

export type RegulatoryStatus =
  | "ACTIVE_VERIFIED"
  | "PENDING_VERIFICATION"
  | "DEFICIENT"
  | "MATURING_SOON"
  | "MATURED"
  | "RELEASE_REQUESTED"
  | "RELEASED"
  | "FORFEITED"
  | "RENEWAL_REQUESTED"
  | "UNDER_SCRUTINY"
  | "SUBMITTED"
  | "VERIFIED"
  | "FAILED"
  | "WARNING"
  | "SUCCESS"
  | string;

interface StatusBadgeProps {
  status: RegulatoryStatus;
  label?: string;
  size?: "sm" | "md";
  showDot?: boolean;
  className?: string;
}

export function StatusBadge({
  status,
  label,
  size = "md",
  showDot = true,
  className = "",
}: StatusBadgeProps) {
  const normalized = status.toLowerCase().replace(/[\s-]+/g, "_");

  let styleClasses = "";
  let dotColor = "";
  let defaultLabel = label || status.replace(/_/g, " ").toUpperCase();

  switch (normalized) {
    case "active_verified":
    case "verified":
    case "success":
      styleClasses = "bg-emerald-500/10 text-emerald-800 dark:bg-emerald-500/20 dark:text-emerald-300 border-emerald-300/80 dark:border-emerald-500/50 font-bold shadow-2xs";
      dotColor = "bg-emerald-500 shadow-xs shadow-emerald-500/50 dark:shadow-emerald-400";
      defaultLabel = label || "Active & Verified";
      break;

    case "pending_verification":
    case "pending":
    case "under_scrutiny":
    case "submitted":
      styleClasses = "bg-blue-500/10 text-blue-800 dark:bg-blue-500/20 dark:text-blue-300 border-blue-300/80 dark:border-blue-500/50 font-bold shadow-2xs";
      dotColor = "bg-blue-600 shadow-xs shadow-blue-500/50 dark:bg-blue-400";
      defaultLabel = label || "In Scrutiny";
      break;

    case "maturing_soon":
    case "warning":
    case "renewal_requested":
      styleClasses = "bg-amber-500/10 text-amber-900 dark:bg-amber-500/20 dark:text-amber-300 border-amber-300/80 dark:border-amber-500/50 font-bold shadow-2xs";
      dotColor = "bg-amber-500 shadow-xs shadow-amber-500/50 dark:shadow-amber-400";
      defaultLabel = label || (normalized === "maturing_soon" ? "Maturing Soon" : "Renewal Requested");
      break;

    case "release_requested":
    case "released":
      styleClasses = "bg-indigo-500/10 text-indigo-800 dark:bg-indigo-500/20 dark:text-indigo-300 border-indigo-300/80 dark:border-indigo-500/50 font-bold shadow-2xs";
      dotColor = "bg-indigo-600 shadow-xs shadow-indigo-500/50 dark:bg-indigo-400";
      defaultLabel = label || (normalized === "released" ? "Released" : "Release Requested");
      break;

    case "deficient":
    case "failed":
    case "forfeited":
    case "matured":
      styleClasses = "bg-rose-500/10 text-rose-800 dark:bg-rose-500/20 dark:text-rose-300 border-rose-300/80 dark:border-rose-500/50 font-bold shadow-2xs";
      dotColor = "bg-rose-600 shadow-xs shadow-rose-500/50 dark:bg-rose-400";
      defaultLabel = label || (normalized === "deficient" ? "Deficient" : normalized.toUpperCase());
      break;

    default:
      styleClasses = "bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300 border-slate-300 dark:border-slate-700 font-semibold shadow-2xs";
      dotColor = "bg-slate-500 dark:bg-slate-400";
      defaultLabel = label || status.replace(/_/g, " ").toUpperCase();
      break;
  }

  const sizeClasses =
    size === "sm"
      ? "text-[10px] px-2 py-0.5 rounded-full"
      : "text-[11px] px-2.5 py-1 font-semibold rounded-full";

  return (
    <span
      className={`inline-flex items-center gap-1.5 border tracking-wide uppercase font-mono ${sizeClasses} ${styleClasses} ${className}`}
    >
      {showDot && (
        <span
          className={`h-1.5 w-1.5 rounded-full shrink-0 ${dotColor} ${
            normalized === "active_verified" || normalized === "verified" || normalized === "under_scrutiny" || normalized === "maturing_soon"
              ? "animate-pulse"
              : ""
          }`}
        />
      )}
      <span>{defaultLabel}</span>
    </span>
  );
}
