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
      styleClasses = "bg-emerald-50 text-emerald-700 border-emerald-200";
      dotColor = "bg-emerald-500";
      defaultLabel = label || "Active & Verified";
      break;

    case "pending_verification":
    case "pending":
    case "under_scrutiny":
    case "submitted":
      styleClasses = "bg-blue-50 text-[#3758F9] border-blue-200";
      dotColor = "bg-[#3758F9]";
      defaultLabel = label || "In Scrutiny";
      break;

    case "maturing_soon":
    case "warning":
    case "renewal_requested":
      styleClasses = "bg-amber-50 text-amber-700 border-amber-200";
      dotColor = "bg-amber-500";
      defaultLabel = label || (normalized === "maturing_soon" ? "Maturing Soon" : "Renewal Requested");
      break;

    case "release_requested":
    case "released":
      styleClasses = "bg-blue-50 text-blue-700 border-blue-200";
      dotColor = "bg-blue-500";
      defaultLabel = label || (normalized === "released" ? "Released" : "Release Requested");
      break;

    case "deficient":
    case "failed":
    case "forfeited":
    case "matured":
      styleClasses = "bg-rose-50 text-rose-700 border-rose-200";
      dotColor = "bg-rose-500";
      defaultLabel = label || (normalized === "deficient" ? "Deficient" : normalized.toUpperCase());
      break;

    default:
      styleClasses = "bg-[#F3F4F6] text-[#4B5563] border-[#E5E7EB]";
      dotColor = "bg-[#6B7280]";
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
          className={`h-1.5 w-1.5 rounded-full shrink-0 ${dotColor}`}
          aria-hidden="true"
        />
      )}
      <span>{defaultLabel}</span>
    </span>
  );
}
