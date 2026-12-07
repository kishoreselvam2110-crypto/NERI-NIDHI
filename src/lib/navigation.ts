export interface NavItem {
  id: string;
  name: string;
  href: string;
  tabKey?: string;
  badge?: string;
  badgeVariant?: "brand" | "amber" | "rose" | "neutral" | "emerald";
  section: "CORE_SCRUTINY" | "COMPLIANCE_VERIFICATION" | "MATURITY_RELEASE" | "GOVERNANCE";
  shortcut?: string;
  iconName: string;
  description: string;
  roles?: string[];
}

export interface NavSection {
  id: "CORE_SCRUTINY" | "COMPLIANCE_VERIFICATION" | "MATURITY_RELEASE" | "GOVERNANCE";
  title: string;
  items: NavItem[];
}

export const NAV_ITEMS: NavItem[] = [
  // 1. CORE SCRUTINY
  {
    id: "command-center",
    name: "Command Center",
    href: "/fdr?tab=overview",
    tabKey: "overview",
    badge: "Live",
    badgeVariant: "brand",
    section: "CORE_SCRUTINY",
    shortcut: "1",
    iconName: "layout-dashboard",
    description: "Operational scrutiny overview, fund tracking and prioritized review desk",
  },
  {
    id: "forensic-workbench",
    name: "Forensic Workbench",
    href: "/fdr?tab=workbench",
    tabKey: "workbench",
    badge: "AI Scrutiny",
    badgeVariant: "brand",
    section: "CORE_SCRUTINY",
    shortcut: "3",
    iconName: "microscope",
    description: "Multi-pipeline OCR, ELA compression forensics, QR cross-validation, and findings workbench",
  },
  {
    id: "fdr-register",
    name: "FDR Register",
    href: "/fdr?tab=register",
    tabKey: "register",
    badge: "Master Ledger",
    badgeVariant: "neutral",
    section: "CORE_SCRUTINY",
    iconName: "folder",
    description: "Master ledger of all institutional fixed deposit receipts, bank liens, and principal sums",
  },

  // 2. COMPLIANCE & VERIFICATION
  {
    id: "discrepancy-workbench",
    name: "Discrepancy Workbench",
    href: "/fdr?tab=discrepancies",
    tabKey: "discrepancies",
    badge: "Triangulated",
    badgeVariant: "rose",
    section: "COMPLIANCE_VERIFICATION",
    iconName: "file-diff",
    description: "Three-way comparison matrix: Submitted vs OCR vs Bank Ledger confirmations",
  },
  {
    id: "verification-audit",
    name: "Verification & Audit",
    href: "/fdr?tab=audit",
    tabKey: "audit",
    badge: "Audit Log",
    badgeVariant: "neutral",
    section: "COMPLIANCE_VERIFICATION",
    iconName: "scroll",
    description: "Cryptographically verifiable audit log of scrutiny decisions and verification events",
  },
  {
    id: "reports-statements",
    name: "Reports",
    href: "/fdr?tab=reports",
    tabKey: "reports",
    badge: "PDF / CSV",
    badgeVariant: "neutral",
    section: "COMPLIANCE_VERIFICATION",
    iconName: "file-bar-chart",
    description: "Statutory statements, portfolio digests, and official clearance certificates",
  },

  // 3. MATURITY & RELEASE
  {
    id: "maturity-radar",
    name: "Maturity Radar",
    href: "/fdr?tab=maturity",
    tabKey: "maturity",
    section: "MATURITY_RELEASE",
    shortcut: "2",
    iconName: "crosshair",
    description: "Early-warning tracking for 30/60/90-day expiry horizons and renewal reminders",
  },
  {
    id: "lifecycle-explorer",
    name: "Lifecycle Explorer",
    href: "/fdr?tab=lifecycle",
    tabKey: "lifecycle",
    badge: "Lineage",
    badgeVariant: "brand",
    section: "MATURITY_RELEASE",
    shortcut: "4",
    iconName: "git-fork",
    description: "End-to-end timeline tracing from issuance, verification, tenure progression to encashment",
  },
  {
    id: "release-petitions",
    name: "Release Petitions",
    href: "/fdr?tab=releases",
    tabKey: "releases",
    badge: "2 Review",
    badgeVariant: "emerald",
    section: "MATURITY_RELEASE",
    shortcut: "5",
    iconName: "unlock",
    description: "Institutional security deposit refund dossiers post statutory lock-in clearance",
  },
  {
    id: "renewals-desk",
    name: "Renewal Queue",
    href: "/fdr?tab=renewals",
    tabKey: "renewals",
    badge: "Queue",
    badgeVariant: "amber",
    section: "MATURITY_RELEASE",
    iconName: "refresh-cw",
    description: "Instruments approaching maturity requiring renewal petitions, tenure extensions and lien rollovers",
  },

  // 4. GOVERNANCE
  {
    id: "trust-guard",
    name: "FDR Trust Guard",
    href: "/fdr?tab=trust-guard",
    tabKey: "trust-guard",
    badge: "Guardian",
    badgeVariant: "brand",
    section: "GOVERNANCE",
    iconName: "shield-check",
    description: "Bank branch verification, IFSC validation, lien confirmation checks and duplicate detection",
  },
  {
    id: "alerts-escalations",
    name: "Alerts & Escalations",
    href: "/fdr?tab=alerts",
    tabKey: "alerts",
    badge: "Active",
    badgeVariant: "amber",
    section: "GOVERNANCE",
    iconName: "alert-triangle",
    description: "Overdue renewals, broken lien markers, deficient sums, and non-compliance citations",
  },
];

export const NAV_SECTIONS: NavSection[] = [
  {
    id: "CORE_SCRUTINY",
    title: "Core Scrutiny",
    items: NAV_ITEMS.filter((i) => i.section === "CORE_SCRUTINY"),
  },
  {
    id: "COMPLIANCE_VERIFICATION",
    title: "Compliance & Verification",
    items: NAV_ITEMS.filter((i) => i.section === "COMPLIANCE_VERIFICATION"),
  },
  {
    id: "MATURITY_RELEASE",
    title: "Maturity & Release",
    items: NAV_ITEMS.filter((i) => i.section === "MATURITY_RELEASE"),
  },
  {
    id: "GOVERNANCE",
    title: "Governance & Risk",
    items: NAV_ITEMS.filter((i) => i.section === "GOVERNANCE"),
  },
];

/**
 * Robust, segment-aware active route determination.
 * Accurately matches tab query parameters on `/fdr` and absolute paths on other routes.
 * Avoids accidental prefix matching collisions.
 */
export function isRouteActive(
  item: NavItem,
  currentPathname: string,
  currentTab: string | null
): boolean {
  if (currentPathname === "/fdr") {
    const effectiveTab = currentTab || "overview";
    const itemTab = item.tabKey || (item.href.includes("?tab=") ? item.href.split("?tab=")[1].split("&")[0] : "");
    return itemTab === effectiveTab;
  }

  // Exact matching for standalone routes
  if (currentPathname === item.href) {
    return true;
  }

  // Segment-aware nested route matching
  if (item.href !== "/" && item.href !== "/fdr") {
    const itemPath = item.href.split("?")[0];
    if (currentPathname === itemPath || currentPathname.startsWith(`${itemPath}/`)) {
      return true;
    }
  }

  return false;
}

/**
 * Returns the currently active navigation item given the pathname and search tab
 */
export function getActiveNavItem(
  currentPathname: string,
  currentTab: string | null
): NavItem | undefined {
  return NAV_ITEMS.find((item) => isRouteActive(item, currentPathname, currentTab));
}

// Backward-compatibility alias
export const FDR_NAVIGATION_ITEMS = NAV_ITEMS;
