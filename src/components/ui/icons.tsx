"use client";

import React from "react";
import {
  LayoutDashboard,
  Microscope,
  FolderArchive,
  FileDiff,
  ScrollText,
  FileBarChart2,
  Crosshair,
  GitFork,
  GitMerge,
  Unlock,
  ShieldCheck,
  AlertTriangle,
  Search,
  Filter,
  Download,
  Upload,
  ExternalLink,
  ChevronRight,
  ChevronDown,
  ChevronLeft,
  ChevronUp,
  Eye,
  EyeOff,
  Check,
  CheckCircle2,
  X,
  XCircle,
  AlertCircle,
  Copy,
  Plus,
  ArrowUpRight,
  ArrowDownRight,
  ArrowRight,
  RefreshCw,
  Loader2,
  Lock,
  KeyRound,
  QrCode,
  FileCheck,
  FileWarning,
  FileText,
  Hash,
  Database,
  Building2,
  Landmark,
  User,
  Users,
  Bell,
  Sun,
  Moon,
  Laptop,
  HelpCircle,
  ClockAlert,
  Clock,
  MoreVertical,
  MoreHorizontal,
  Maximize2,
  Minimize2,
  ZoomIn,
  ZoomOut,
  RotateCcw,
  Sliders,
  Layers,
  Sparkles,
  Fingerprint,
  Calendar,
  Menu,
  Keyboard,
  type LucideIcon,
  type LucideProps,
} from "lucide-react";
import { cn } from "@/lib/utils";

/**
 * Standard Default Icon Props for Institutional Fintech Visual Language
 */
export const DEFAULT_ICON_SIZE = 20;
export const DEFAULT_ICON_STROKE = 1.75;

/**
 * Semantic Map of Navigation & System Domain Icons
 */
export const ICONS = {
  // Navigation
  dashboard: LayoutDashboard,
  workbench: Microscope,
  register: FolderArchive,
  discrepancies: FileDiff,
  audit: ScrollText,
  reports: FileBarChart2,
  maturity: Crosshair,
  lifecycle: GitFork,
  releases: Unlock,
  trustGuard: ShieldCheck,
  alerts: AlertTriangle,

  // Status & Outcomes
  verified: CheckCircle2,
  warning: AlertTriangle,
  critical: XCircle,
  info: AlertCircle,
  pending: ClockAlert,
  clock: Clock,
  locked: Lock,
  unlocked: Unlock,

  // Core Actions
  search: Search,
  filter: Filter,
  download: Download,
  upload: Upload,
  externalLink: ExternalLink,
  refresh: RefreshCw,
  spinner: Loader2,
  plus: Plus,
  close: X,
  check: Check,
  copy: Copy,
  eye: Eye,
  eyeOff: EyeOff,

  // Navigation arrows
  chevronRight: ChevronRight,
  chevronLeft: ChevronLeft,
  chevronDown: ChevronDown,
  chevronUp: ChevronUp,
  arrowUpRight: ArrowUpRight,
  arrowDownRight: ArrowDownRight,
  arrowRight: ArrowRight,

  // Forensic & Security
  qrCode: QrCode,
  fingerprint: Fingerprint,
  fileCheck: FileCheck,
  fileWarning: FileWarning,
  fileText: FileText,
  hash: Hash,
  database: Database,
  bank: Landmark,
  institution: Building2,
  key: KeyRound,
  layers: Layers,
  sliders: Sliders,
  sparkles: Sparkles,

  // UI Chrome & Shell
  bell: Bell,
  user: User,
  users: Users,
  sun: Sun,
  moon: Moon,
  laptop: Laptop,
  help: HelpCircle,
  moreVertical: MoreVertical,
  moreHorizontal: MoreHorizontal,
  maximize: Maximize2,
  minimize: Minimize2,
  zoomIn: ZoomIn,
  zoomOut: ZoomOut,
  resetZoom: RotateCcw,
  calendar: Calendar,
} as const;

export type IconKey = keyof typeof ICONS;

/**
 * Semantic Tone Color Categories for Icon Badges & Containers
 */
export type IconContainerTone =
  | "cobalt"
  | "navy"
  | "indigo"
  | "teal"
  | "cyan"
  | "violet"
  | "emerald"
  | "amber"
  | "rose"
  | "slate";

const TONE_STYLES: Record<IconContainerTone, { container: string; icon: string }> = {
  cobalt: {
    container: "bg-blue-50 dark:bg-blue-950/60 border-blue-200 dark:border-blue-800/80 text-blue-700 dark:text-blue-300",
    icon: "text-blue-700 dark:text-blue-400",
  },
  navy: {
    container: "bg-slate-100 dark:bg-slate-800 border-slate-300 dark:border-slate-700 text-slate-800 dark:text-slate-200",
    icon: "text-slate-800 dark:text-slate-300",
  },
  indigo: {
    container: "bg-indigo-50 dark:bg-indigo-950/60 border-indigo-200 dark:border-indigo-800/80 text-indigo-700 dark:text-indigo-300",
    icon: "text-indigo-700 dark:text-indigo-400",
  },
  teal: {
    container: "bg-teal-50 dark:bg-teal-950/60 border-teal-200 dark:border-teal-800/80 text-teal-700 dark:text-teal-300",
    icon: "text-teal-700 dark:text-teal-400",
  },
  cyan: {
    container: "bg-cyan-50 dark:bg-cyan-950/60 border-cyan-200 dark:border-cyan-800/80 text-cyan-700 dark:text-cyan-300",
    icon: "text-cyan-700 dark:text-cyan-400",
  },
  violet: {
    container: "bg-purple-50 dark:bg-purple-950/60 border-purple-200 dark:border-purple-800/80 text-purple-700 dark:text-purple-300",
    icon: "text-purple-700 dark:text-purple-400",
  },
  emerald: {
    container: "bg-emerald-50 dark:bg-emerald-950/60 border-emerald-200 dark:border-emerald-800/80 text-emerald-700 dark:text-emerald-300",
    icon: "text-emerald-700 dark:text-emerald-400",
  },
  amber: {
    container: "bg-amber-50 dark:bg-amber-950/60 border-amber-200 dark:border-amber-800/80 text-amber-700 dark:text-amber-300",
    icon: "text-amber-700 dark:text-amber-400",
  },
  rose: {
    container: "bg-rose-50 dark:bg-rose-950/60 border-rose-200 dark:border-rose-800/80 text-rose-700 dark:text-rose-300",
    icon: "text-rose-700 dark:text-rose-400",
  },
  slate: {
    container: "bg-slate-100 dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300",
    icon: "text-slate-600 dark:text-slate-400",
  },
};

/**
 * Reusable Icon Container for Metric Cards, Headers, and Nav Groups
 */
export interface IconContainerProps extends React.HTMLAttributes<HTMLDivElement> {
  tone?: IconContainerTone;
  size?: "sm" | "md" | "lg" | "xl";
  children: React.ReactNode;
}

export function IconContainer({
  tone = "cobalt",
  size = "md",
  className,
  children,
  ...props
}: IconContainerProps) {
  const sizeClasses = {
    sm: "w-7 h-7 rounded-lg text-xs",
    md: "w-9 h-9 rounded-xl text-sm",
    lg: "w-11 h-11 rounded-xl text-base",
    xl: "w-13 h-13 rounded-2xl text-lg",
  }[size];

  const { container } = TONE_STYLES[tone] || TONE_STYLES.cobalt;

  return (
    <div
      className={cn(
        "inline-flex items-center justify-center shrink-0 border transition-colors duration-150",
        sizeClasses,
        container,
        className
      )}
      {...props}
    >
      {children}
    </div>
  );
}

/**
 * Centralized Dynamic Navigation Icon Dispatcher
 * Maps legacy and current iconName strings from NAV_ITEMS to typed Lucide components.
 */
export interface DynamicIconProps extends LucideProps {
  name: string;
}

export function DynamicIcon({
  name,
  size = DEFAULT_ICON_SIZE,
  strokeWidth = DEFAULT_ICON_STROKE,
  className,
  ...props
}: DynamicIconProps) {
  const iconLookup: Record<string, LucideIcon> = {
    "layout-dashboard": LayoutDashboard,
    "dashboard": LayoutDashboard,
    "microscope": Microscope,
    "workbench": Microscope,
    "folder": FolderArchive,
    "register": FolderArchive,
    "file-diff": FileDiff,
    "discrepancies": FileDiff,
    "scroll": ScrollText,
    "audit": ScrollText,
    "file-bar-chart": FileBarChart2,
    "reports": FileBarChart2,
    "crosshair": Crosshair,
    "maturity": Crosshair,
    "git-fork": GitFork,
    "lifecycle": GitFork,
    "unlock": Unlock,
    "releases": Unlock,
    "refresh-cw": RefreshCw,
    "renewals": RefreshCw,
    "shield-check": ShieldCheck,
    "trust-guard": ShieldCheck,
    "alert-triangle": AlertTriangle,
    "alerts": AlertTriangle,
    "search": Search,
    "filter": Filter,
    "download": Download,
    "upload": Upload,
  };

  const Component = iconLookup[name] || HelpCircle;

  return (
    <Component
      size={size}
      strokeWidth={strokeWidth}
      className={cn("shrink-0", className)}
      aria-hidden="true"
      {...props}
    />
  );
}

// Re-export common icons for direct, tree-shakeable imports
export {
  LayoutDashboard,
  Microscope,
  FolderArchive,
  FileDiff,
  ScrollText,
  FileBarChart2,
  Crosshair,
  GitFork,
  GitMerge,
  Unlock,
  ShieldCheck,
  AlertTriangle,
  Search,
  Filter,
  Download,
  Upload,
  ExternalLink,
  ChevronRight,
  ChevronDown,
  ChevronLeft,
  ChevronUp,
  Eye,
  EyeOff,
  Check,
  CheckCircle2,
  X,
  XCircle,
  AlertCircle,
  Copy,
  Plus,
  ArrowUpRight,
  ArrowDownRight,
  ArrowRight,
  RefreshCw,
  Loader2,
  Lock,
  KeyRound,
  QrCode,
  FileCheck,
  FileWarning,
  FileText,
  Hash,
  Database,
  Building2,
  Landmark,
  User,
  Users,
  Bell,
  Sun,
  Moon,
  Laptop,
  HelpCircle,
  ClockAlert,
  Clock,
  MoreVertical,
  MoreHorizontal,
  Maximize2,
  Minimize2,
  ZoomIn,
  ZoomOut,
  RotateCcw,
  Sliders,
  Layers,
  Sparkles,
  Fingerprint,
  Calendar,
  Menu,
  Keyboard,
};
