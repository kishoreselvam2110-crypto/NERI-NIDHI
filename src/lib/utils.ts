import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

/**
 * Standard utility to conditionally combine Tailwind CSS class names
 * with automatic conflict resolution.
 */
export function cn(...inputs: ClassValue[]): string {
  return twMerge(clsx(inputs));
}

/**
 * Consistent date formatting for Indian regulatory ledger (DD MMM YYYY)
 */
export function formatDate(date: Date | string | number): string {
  if (!date) return "-";
  const d = typeof date === "object" ? date : new Date(date);
  if (isNaN(d.getTime())) return "-";
  return new Intl.DateTimeFormat("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  }).format(d);
}

/**
 * Standard Indian Rupee (INR) currency formatting with symbol (₹)
 * and correct crore/lakh grouping with no float precision artifacts.
 */
export function formatCurrencyINR(amount: number): string {
  if (typeof amount !== "number" || isNaN(amount)) return "₹0";
  return new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    maximumFractionDigits: 0,
  }).format(amount);
}
