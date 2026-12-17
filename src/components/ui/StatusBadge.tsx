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
      styleClasses = "bg-emerald-500/10 text-emerald-800 dark:bg-[#36C995]/14 dark:text-[#4ADBA6] border-emerald-300/80 dark:border-[#36C995]/35 font-semibold";
      dotColor = "bg-emerald-500 dark:bg-[#36C995]";
      defaultLabel = label || "Active & Verified";
      break;

    case "pending_verification":
    case "pending":
    case "under_scrutiny":
    case "submitted":
      styleClasses = "bg-blue-500/10 text-blue-800 dark:bg-[#538BFF]/14 dark:text-[#8FB4FF] border-blue-300/80 dark:border-[#538BFF]/35 font-semibold";
      dotColor = "bg-blue-600 dark:bg-[#538BFF]";
      defaultLabel = label || "In Scrutiny";
      break;

    case "maturing_soon":
    case "warning":
    case "renewal_requested":
      styleClasses = "bg-amber-500/10 text-amber-900 dark:bg-[#E8B45A]/14 dark:text-[#F0C473] border-amber-300/80 dark:border-[#E8B45A]/35 font-semibold";
      dotColor = "bg-amber-500 dark:bg-[#E8B45A]";
      defaultLabel = label || (normalized === "maturing_soon" ? "Maturing Soon" : "Renewal Requested");
      break;

    case "release_requested":
    case "released":
      styleClasses = "bg-indigo-500/10 text-indigo-800 dark:bg-[#B59AFF]/14 dark:text-[#C8B4FF] border-indigo-300/80 dark:border-[#B59AFF]/35 font-semibold";
      dotColor = "bg-indigo-600 dark:bg-[#B59AFF]";
      defaultLabel = label || (normalized === "released" ? "Released" : "Release Requested");
      break;

    case "deficient":
    case "failed":
    case "forfeited":
    case "matured":
      styleClasses = "bg-rose-500/10 text-rose-800 dark:bg-[#E87982]/14 dark:text-[#F29199] border-rose-300/80 dark:border-[#E87982]/35 font-semibold";
      dotColor = "bg-rose-600 dark:bg-[#E87982]";
      defaultLabel = label || (normalized === "deficient" ? "Deficient" : normalized.toUpperCase());
      break;

    default:
      styleClasses = "bg-slate-100 text-slate-700 dark:bg-[#142136] dark:text-[#A5B5CA] border-slate-300 dark:border-[#26364C] font-semibold";
      dotColor = "bg-slate-500 dark:bg-[#91A4BE]";
      defaultLabel = label || status.replace(/_/g, " ").toUpperCase();
      break;
  }

  const sizeClasses =
    size === "sm"
      ? "text-[10px] px-2 py-0.5 rounded-md"
      : "text-[11px] px-2.5 py-0.5 font-semibold rounded-md";

  return (
    <span
      className={`inline-flex items-center gap-1.5 border tracking-wide font-sans ${sizeClasses} ${styleClasses} ${className}`}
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
