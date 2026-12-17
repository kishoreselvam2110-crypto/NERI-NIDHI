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
    container: "bg-blue-50 dark:bg-[#538BFF]/12 border-blue-200 dark:border-[#538BFF]/30 text-blue-700 dark:text-[#8FB4FF]",
    icon: "text-blue-700 dark:text-[#538BFF]",
  },
  navy: {
    container: "bg-slate-100 dark:bg-[#142136] border-slate-300 dark:border-[#26364C] text-slate-800 dark:text-[#F0F5FF]",
    icon: "text-slate-800 dark:text-[#A5B5CA]",
  },
  indigo: {
    container: "bg-indigo-50 dark:bg-[#B59AFF]/12 border-indigo-200 dark:border-[#B59AFF]/30 text-indigo-700 dark:text-[#C8B4FF]",
    icon: "text-indigo-700 dark:text-[#B59AFF]",
  },
  teal: {
    container: "bg-teal-50 dark:bg-[#23B8C8]/12 border-teal-200 dark:border-[#23B8C8]/30 text-teal-700 dark:text-[#4ED2E0]",
    icon: "text-teal-700 dark:text-[#23B8C8]",
  },
  cyan: {
    container: "bg-cyan-50 dark:bg-[#23B8C8]/12 border-cyan-200 dark:border-[#23B8C8]/30 text-cyan-700 dark:text-[#4ED2E0]",
    icon: "text-cyan-700 dark:text-[#23B8C8]",
  },
  violet: {
    container: "bg-purple-50 dark:bg-[#B59AFF]/12 border-purple-200 dark:border-[#B59AFF]/30 text-purple-700 dark:text-[#C8B4FF]",
    icon: "text-purple-700 dark:text-[#B59AFF]",
  },
  emerald: {
    container: "bg-emerald-50 dark:bg-[#36C995]/12 border-emerald-200 dark:border-[#36C995]/30 text-emerald-700 dark:text-[#4ADBA6]",
    icon: "text-emerald-700 dark:text-[#36C995]",
  },
  amber: {
    container: "bg-amber-50 dark:bg-[#E8B45A]/12 border-amber-200 dark:border-[#E8B45A]/30 text-amber-700 dark:text-[#F0C473]",
    icon: "text-amber-700 dark:text-[#E8B45A]",
  },
  rose: {
    container: "bg-rose-50 dark:bg-[#E87982]/12 border-rose-200 dark:border-[#E87982]/30 text-rose-700 dark:text-[#F29199]",
    icon: "text-rose-700 dark:text-[#E87982]",
  },
  slate: {
    container: "bg-slate-100 dark:bg-[#142136] border-slate-200 dark:border-[#26364C] text-slate-700 dark:text-[#A5B5CA]",
    icon: "text-slate-600 dark:text-[#91A4BE]",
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
