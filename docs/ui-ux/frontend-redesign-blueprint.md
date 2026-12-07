# FDR GUARDIAN AI — MASTER FRONTEND REDESIGN BLUEPRINT

**Project:** Smart India Hackathon 2026 | Problem Statement: SIH26265  
**Document:** Master Visual Design System, Information Architecture & Screen Blueprints  
**Design Identity:** Premium Government Financial Intelligence & Compliance Platform  
**Date:** November 14, 2026  
**Status:** Approved Architectural Specification (Pre-Implementation Baseline)  

---

## 1. DESIGN IDENTITY & CORE PHILOSOPHY

FDR Guardian AI serves a high-stakes statutory mission: safeguarding hundreds of crores of rupees in institutional security deposits pledged by technical education institutions to AICTE. 

The design identity must reflect:
- **Institutional Authority:** Serious, calm, credible, and audit-compliant.
- **Fintech Precision:** Tabular alignment, crisp typography, clear reconciliation balances, and real-time ledger fidelity.
- **Cognitive Calm:** Thoughtful whitespace, subdued neutral surfaces, and zero visual clutter. Color is used **strictly for functional communication**, never for random decoration.
- **Total Transparency:** Every automated ML/OCR score is clearly marked as decision-support; mandatory statutory disclaimers are accessible without obstructing core review tasks.

### Anti-Patterns to Eliminate:
- ❌ **No Random Gradients:** Eliminate neon pink/purple/green gradient borders and shiny mesh backgrounds that look like web3/crypto landing pages.
- ❌ **No Emojis in Enterprise Controls:** Replace buttons labeled `Forensic Workbench 🔬` or `Statutory Safeguard 🛡️` with clean semantic Lucide icons and professional microcopy.
- ❌ **No Card-in-Card Nesting:** Replace nested borders with subtle surface tonal elevation and generous padding.
- ❌ **No Rainbow Status Bars:** Replace multi-colored border cards with a cohesive status system.

---

## 2. COLOR ARCHITECTURE & TOKEN SPECIFICATION

The color system is organized into three distinct tiers: **Primary Institutional Identity**, **Analytics & Diagnostic Identity**, and **Statutory Status Identity**.

### 2.1 Color Palette & Contrast Validation (WCAG 2.2 AA)

```
┌──────────────────────────┬──────────────┬──────────────┬──────────────┬───────────────────────────────┐
│ Token Name               │ Hex Code     │ Surface Pair │ Contrast     │ WCAG 2.2 AA Compliance        │
├──────────────────────────┼──────────────┼──────────────┼──────────────┼───────────────────────────────┤
│ Primary Cobalt           │ #1E40AF      │ #FFFFFF      │ 8.6:1        │ PASS (Triple-A Normal Text)   │
│ Deep Navy                │ #0F172A      │ #F8FAFC      │ 15.2:1       │ PASS (Enhanced Enterprise)    │
│ Slate Muted              │ #475569      │ #FFFFFF      │ 5.4:1        │ PASS (AA Normal Text)         │
│ Emerald (Verified)       │ #059669      │ #ECFDF5      │ 6.8:1        │ PASS (AA Status Indicator)    │
│ Amber (Pending/Warning)  │ #D97706      │ #FFFBEB      │ 5.1:1        │ PASS (AA Status Indicator)    │
│ Rose (Critical/Deficient)│ #DC2626      │ #FEF2F2      │ 5.9:1        │ PASS (AA Status Indicator)    │
│ Violet (Forensics/OCR)   │ #7C3AED      │ #F5F3FF      │ 6.2:1        │ PASS (AA Diagnostic Accent)   │
│ Cyan (Gateway Telemetry) │ #0284C7      │ #F0F9FF      │ 5.3:1        │ PASS (AA Network Pill)        │
└──────────────────────────┴──────────────┴──────────────┴──────────────┴───────────────────────────────┘
```

### 2.2 Light & Dark Surface Tokens

```css
/* Light Theme (Default Institutional Canvas) */
:root {
  --canvas-bg: #F4F7FA;          /* Neutral institutional background */
  --surface-elevated: #FFFFFF;    /* Clean white cards */
  --surface-subtle: #F8FAFC;      /* Light table headers and secondary cards */
  --border-subtle: #E2E8F0;       /* Calm 1px dividers */
  --border-medium: #CBD5E1;       /* Focused inputs and active cards */
  --text-primary: #0F172A;        /* Deep slate-900 for high readability */
  --text-secondary: #475569;      /* Slate-600 for descriptions and metadata */
  --text-muted: #64748B;          /* Slate-500 for timestamps and captions */
  --brand-primary: #1E40AF;       /* AICTE Cobalt Blue */
  --brand-hover: #1D4ED8;
  --brand-subtle: #EFF6FF;
}

/* Dark Theme (Night Shift & High-Focus Audit) */
.dark {
  --canvas-bg: #090D16;          /* Deepest blue-black */
  --surface-elevated: #0F172A;    /* Slate-900 card surface */
  --surface-subtle: #1E293B;      /* Slate-800 table headers */
  --border-subtle: #1E293B;       /* Dark dividers */
  --border-medium: #334155;       /* Focused border */
  --text-primary: #F8FAFC;        /* Slate-50 high contrast text */
  --text-secondary: #94A3B8;      /* Slate-400 supporting labels */
  --text-muted: #64748B;          /* Slate-500 captions */
  --brand-primary: #3B82F6;       /* Luminous blue for dark background */
  --brand-hover: #60A5FA;
  --brand-subtle: rgba(59, 130, 246, 0.12);
}
```

---

## 3. TYPOGRAPHY ARCHITECTURE

The typography scale enforces absolute visual consistency across all dashboard cards, tables, and document inspectors.

```
┌────────────────────┬──────────┬──────────┬──────────┬────────────────────────┬──────────────────────┐
│ Text Role          │ Size     │ Weight   │ Tracking │ Font Family            │ Example Usage        │
├────────────────────┼──────────┼──────────┼──────────┼────────────────────────┼──────────────────────┤
│ Display Hero       │ 32px     │ 800 Bold │ -0.025em │ DM Sans / Inter        │ Fund Capital Total   │
│ Page Title         │ 22px     │ 700 Bold │ -0.02em  │ DM Sans / Inter        │ Page Header Titles   │
│ Section Heading    │ 16px     │ 700 Bold │ -0.015em │ DM Sans / Inter        │ Card & Table Headers │
│ Subheading / Label │ 13px     │ 600 Semi │ -0.01em  │ DM Sans / Inter        │ Field Titles, Tabs   │
│ Body Text          │ 13px     │ 400 Reg  │ normal   │ DM Sans / Inter        │ Descriptions, Notes  │
│ Table Header       │ 11px     │ 700 Bold │ +0.05em  │ JetBrains Mono / Sans  │ Table Column Labels  │
│ Table Data         │ 12px     │ 500 Med  │ normal   │ DM Sans / Inter        │ Bank, Institution    │
│ Tabular Currency   │ 14px     │ 700 Bold │ -0.01em  │ JetBrains Mono         │ ₹ 1,20,00,000        │
│ Hash / ID Code     │ 11px     │ 600 Semi │ normal   │ JetBrains Mono         │ FDR-2026-X8129       │
└────────────────────┴──────────┴──────────┴──────────┴────────────────────────┴──────────────────────┘
```

> [!TIP]
> **Zero Micro-Fonts Rule:**  
> The redesign strictly prohibits fonts below `11px`. Text previously set to `text-[9px]` or `text-[10px]` will be elevated to minimum `11px font-mono` or `12px font-sans` to guarantee legibility and WCAG 2.2 compliance.

---

## 4. SEMANTIC ICONOGRAPHY ARCHITECTURE

All raw SVGs and emojis will be replaced with **Lucide React**. Every icon is mapped to a strict semantic concept, standard size, and restrained color container:

```
┌──────────────────────────┬────────────────────────┬────────┬──────────────┬───────────────────────────────┐
│ Feature / Section        │ Lucide Component       │ Size   │ Stroke Width │ Icon Badge Surface Container  │
├──────────────────────────┼────────────────────────┼────────┼──────────────┼───────────────────────────────┤
│ Command Center           │ `<LayoutDashboard />`  │ 18px   │ 1.75         │ Blue: bg-blue-500/10 text-blue│
│ Master FDR Register      │ `<Landmark />`         │ 18px   │ 1.75         │ Indigo: bg-indigo-500/10      │
│ Forensic Workbench       │ `<ScanEye />`          │ 18px   │ 1.75         │ Violet: bg-violet-500/10      │
│ Discrepancy Matrix       │ `<FileDiff />`         │ 18px   │ 1.75         │ Rose: bg-rose-500/10          │
│ Maturity Radar           │ `<ClockAlert />`       │ 18px   │ 1.75         │ Amber: bg-amber-500/10        │
│ Lifecycle Explorer       │ `<GitBranch />`        │ 18px   │ 1.75         │ Cyan: bg-cyan-500/10          │
│ Release Petitions        │ `<ShieldCheck />`      │ 18px   │ 1.75         │ Emerald: bg-emerald-500/10    │
│ Statutory Audit Trail    │ `<History />`          │ 18px   │ 1.75         │ Slate: bg-slate-500/10        │
│ Compliance Alerts        │ `<AlertTriangle />`    │ 18px   │ 1.75         │ Amber: bg-amber-500/10        │
│ Bank Verification Status │ `<Building2 />`        │ 16px   │ 1.75         │ Teal: bg-teal-500/10          │
│ Document Zoom In/Out     │ `<ZoomIn />, <ZoomOut>`│ 16px   │ 1.75         │ Neutral hover border          │
│ Secure Download          │ `<Download />`         │ 16px   │ 1.75         │ Neutral hover border          │
│ Search Filter Focus      │ `<Search />`           │ 16px   │ 1.75         │ Slate-400 indicator           │
└──────────────────────────┴────────────────────────┴────────┴──────────────┴───────────────────────────────┘
```

---

## 5. RESTRUCTURED INFORMATION ARCHITECTURE

The 12 flat navigation tabs will be organized into **4 logical, task-oriented functional groups**:

```
[ AICTE FDR GUARDIAN AI ]
 │
 ├── 1. WORKSPACE & OVERVIEW
 │    ├── Command Center (Portfolio metrics, fund status, live gateway health)
 │    └── Master FDR Register (Searchable ledger of all institutional deposits)
 │
 ├── 2. FORENSIC INTELLIGENCE
 │    ├── Document Scrutiny Workbench (50/50 Document canvas + OCR inspector)
 │    └── Discrepancy Reconciliation Matrix (3-way Form vs OCR vs Bank Ledger)
 │
 ├── 3. MATURITY & REGULATORY LIFECYCLE
 │    ├── Maturity Horizon Radar (30/60/90/180-day expiry enforcement)
 │    ├── Capital Lineage Explorer (Non-overwriting predecessor/rollover graph)
 │    └── Release-Readiness Console (Statutory lock-in clearance & refunds)
 │
 └── 4. GOVERNANCE & AUDIT
      ├── Immutable Audit Ledger (Cryptographic hash stream of officer actions)
      ├── Compliance Alerts Desk (Remediation of citations and broken liens)
      └── Statutory Reports & Statements (Official clearance certificates)
```

### Dedicated Multi-Role Route Architecture:
- `/` — Institutional Landing Page (AICTE Portal Gateway with dual routing).
- `/apply` — **Applicant Portal** (Restores and polishes `ApplicationWizard.tsx`).
- `/admin/dashboard` — **Affiliation Scrutiny Console** (Hydrates `DashboardClient.tsx`).
- `/fdr` — **FDR Guardian Command Center** (Executive security deposit management).

---

## 6. INDIVIDUAL SCREEN WIREFRAME BLUEPRINTS

### 6.1 Screen 1: Regulatory Command Center (`/fdr?tab=overview`)

```
┌────────────────────────────────────────────────────────────────────────────────────────────────────────┐
│ TOP COMMAND BAR: FDR Guardian AI  /  Command Center                   [Search FDR / Inst...] [Theme] [🔔 3]│
├────────────────────────────────────────────────────────────────────────────────────────────────────────┤
│ HERO SECTION: TOTAL AICTE SECURITY DEPOSIT FUND                                                        │
│ ┌───────────────────────────────────────────────────┬────────────────────────────────────────────────┐ │
│ │ Active Eligible Principal Under Regulatory Lien   │ Verification Coverage Breakdown                │ │
│ │ ₹ 124,50,00,000                                   │ [========================------] 82.4% Verified │ │
│ │ 342 Active Instruments Reconciled (100% Balanced) │ 282 Verified • 48 In Scrutiny • 12 Rejected     │ │
│ └───────────────────────────────────────────────────┴────────────────────────────────────────────────┘ │
├────────────────────────────────────────────────────────────────────────────────────────────────────────┤
│ FOUR CALM KPI STATUS CARDS (Subdued Tonal Surfaces, Zero Neon)                                          │
│ ┌──────────────────────┬──────────────────────┬──────────────────────┬───────────────────────────────┐ │
│ │ ACTIVE PLEDGES       │ EXPIRING SOON (<60D) │ MATURED PENDING      │ OPEN DISCREPANCIES            │ │
│ │ 314 Deposits         │ 14 Deposits          │ 6 Deposits           │ 18 Findings                   │ │
│ │ ₹ 112,00,00,000      │ ₹ 4,80,00,000        │ ₹ 2,10,00,000        │ 9 Affected FDRs               │ │
│ │ [✓ 98% Lien Active]  │ [Urgent Renewal Req] │ [Lock-in Overdue]    │ [3 Critical Anomalies]        │ │
│ └──────────────────────┴──────────────────────┴──────────────────────┴───────────────────────────────┘ │
├────────────────────────────────────────────────────────────────────────────────────────────────────────┤
│ MASTER FDR SCRUTINY LEDGER (With @tanstack/react-table Sorting & Quick Filters)                        │
│ ┌────────────────────────────────────────────────────────────────────────────────────────────────────┐ │
│ │ [Search Ref, Inst, Bank...] [All (342)] [Verified (282)] [Pending (48)] [Deficient (12)]  [Rows: 10]│ │
│ ├──────────────┬──────────────────────────┬──────────────┬──────────────┬─────────────┬──────────────┤ │
│ │ Reference    │ Institution Name         │ Issuing Bank │ Pledged Sum  │ Days Left   │ Verification │ │
│ ├──────────────┼──────────────────────────┼──────────────┼──────────────┼─────────────┼──────────────┤ │
│ │ FDR-2026-102 │ Delhi Institute of Tech  │ State Bank   │ ₹ 50,00,000  │ 184d (Safe) │ [✓ VERIFIED] │ │
│ │ FDR-2026-103 │ Mumbai Engineering Acad  │ HDFC Bank    │ ₹ 35,00,000  │  22d (Urgent│ [! REVIEW]   │ │
│ └──────────────┴──────────────────────────┴──────────────┴──────────────┴─────────────┴──────────────┘ │
└────────────────────────────────────────────────────────────────────────────────────────────────────────┘
```

---

### 6.2 Screen 2: 50/50 Document Intelligence Workbench (`/fdr?tab=workbench`)

```
┌────────────────────────────────────────────────────────────────────────────────────────────────────────┐
│ WORKSPACE HEADER: FDR-2026-102 • Delhi Institute of Technology • State Bank of India • State: VERIFIED  │
├────────────────────────────────────────────────────┬───────────────────────────────────────────────────┤
│ LEFT PANEL: 50% DOCUMENT CANVAS                    │ RIGHT PANEL: 50% STRUCTURED METADATA LEDGER       │
│ ┌────────────────────────────────────────────────┐ │ [ Extracted Ledger ] [ Evidence ] [ History ]     │
│ │ Toolbar: [Page 1/2] [⛶ Bounding Boxes] [Zoom 100%]│ │ ┌───────────────────────────────────────────────┐ │
│ ├────────────────────────────────────────────────┤ │ │ Institution Legal Name                          │ │
│ │                                                │ │ │ Extracted: Delhi Institute of Technology (99%)  │ │
│ │            [ AUTHENTICATED SCAN ]              │ │ │ Submitted: Delhi Institute of Technology        │ │
│ │            State Bank of India                 │ │ │ Status: [✓ BANK CONFIRMED]  [Edit Correction]   │ │
│ │            Fixed Deposit Receipt               │ │ ├───────────────────────────────────────────────┤ │
│ │            Principal: ₹ 50,00,000              │ │ │ Principal Deposit Amount                        │ │
│ │            Lien: Member Secretary, AICTE       │ │ │ Extracted: ₹ 50,00,000 (100% OCR Match)         │ │
│ │            [ Interactive Bounding Box ]        │ │ │ Status: [✓ MATCHED]         [Jump to Box]       │ │
│ │                                                │ │ ├───────────────────────────────────────────────┤ │
│ │                                                │ │ │ Mandatory Statutory Lien Clause                 │ │
│ │                                                │ │ │ Extracted: Pledged to Member Secretary, AICTE   │ │
│ └────────────────────────────────────────────────┘ │ └───────────────────────────────────────────────┘ │
└────────────────────────────────────────────────────┴───────────────────────────────────────────────────┘
```

---

### 6.3 Screen 3: Maturity Horizon Radar (`/fdr?tab=maturity`)

```
┌────────────────────────────────────────────────────────────────────────────────────────────────────────┐
│ MATURITY RADAR CONSOLE                                      [Institution Filter: ALL] [Export Schedule]│
├────────────────────────────────────────────────────────────────────────────────────────────────────────┤
│ SIX UNIFIED HORIZON CARDS (Subdued Institutional Tones, Unified Heights)                                │
│ ┌──────────────┬──────────────┬──────────────┬──────────────┬──────────────┬─────────────────────────┐ │
│ │ OVERDUE (0d) │ CRITICAL 30d │ WARNING 60d  │ PLANNING 90d │ AUDIT 180d   │ HEALTHY (>180d)         │ │
│ │ 6 Deposits   │ 14 Deposits  │ 22 Deposits  │ 45 Deposits  │ 80 Deposits  │ 175 Deposits            │ │
│ │ ₹ 2.1 Cr     │ ₹ 4.8 Cr     │ ₹ 7.2 Cr     │ ₹ 15.0 Cr    │ ₹ 28.5 Cr    │ ₹ 66.9 Cr               │ │
│ └──────────────┴──────────────┴──────────────┴──────────────┴──────────────┴─────────────────────────┘ │
├────────────────────────────────────────────────────────────────────────────────────────────────────────┤
│ MATURITY TIMELINE RADAR & SHOW-CAUSE ACTION DESK                                                       │
│ ┌────────────────────────────────────────────────────────────────────────────────────────────────────┐ │
│ │ 14 Instruments Expiring within 30-Day Statutory Horizon                                           │ │
│ │ [Ref #]        [Institution]           [Expiry Date]  [Days Left]  [Action]                        │ │
│ │ FDR-2026-103   Mumbai Engineering      12 Dec 2026    22 days      [Issue Formal Renewal Citation] │ │
│ │ FDR-2026-109   Bangalore Tech College  18 Dec 2026    28 days      [Request Bank Extension Proof]  │ │
│ └────────────────────────────────────────────────────────────────────────────────────────────────────┘ │
└────────────────────────────────────────────────────────────────────────────────────────────────────────┘
```

---

### 6.4 Screen 4: Applicant Portal (`/apply`)

```
┌────────────────────────────────────────────────────────────────────────────────────────────────────────┐
│ AICTE INSTITUTIONAL PORTAL: Security Deposit & Affiliation Submission                                   │
├────────────────────────────────────────────────────────────────────────────────────────────────────────┤
│ STEP PROGRESS TRACKER:                                                                                 │
│ [ 1. Institution Profile ] ─── [ 2. Infrastructure ] ─── [ 3. Faculty FSR ] ─── [ 4. FDR Deposit ]      │
├────────────────────────────────────────────────────────────────────────────────────────────────────────┤
│ STEP 4: MANDATORY FIXED DEPOSIT SUBMISSION                                                             │
│                                                                                                        │
│ ┌───────────────────────────────────────────────┐ ┌──────────────────────────────────────────────────┐ │
│ │ Form Fields                                   │ │ Document Upload Dropzone                         │ │
│ │ FDR Reference Number: [                    ]  │ │ [ 📄 Drag & Drop FDR Scan Copy (PDF / PNG) ]     │ │
│ │ Issuing Bank Name:    [ Select Bank...   ▼ ]  │ │ Instant Client Pre-Screening:                    │ │
│ │ IFSC Code:            [                    ]  │ │ • SHA-256 Hash Generated                         │ │
│ │ Principal Amount:     [ ₹                  ]  │ │ • Client-side WASM OCR Preview Active            │ │
│ │ Pledged In Favor Of:  Member Secretary, AICTE │ │ • Automatic QR Barcode Extraction                │ │
│ └───────────────────────────────────────────────┘ └──────────────────────────────────────────────────┘ │
└────────────────────────────────────────────────────────────────────────────────────────────────────────┘
```

---

## 7. RESPONSIVE BREAKPOINT SPECIFICATION

The redesigned platform strictly accommodates the **5 core enterprise device viewports**:

| Breakpoint | Target Device | Navigation Mode | Layout Adaptation |
|---|---|---|---|
| **`>= 1440px`** (Desktop) | 27" Executive Monitor | 260px Expanded Sidebar | Full 4-column KPI grid; 50/50 side-by-side Document Workbench; expanded table. |
| **`1280px – 1439px`** (Laptop) | 13"–15" MacBook / ThinkPad | 240px Sidebar | 4-column KPI grid; 50/50 Document Workbench with compact metadata fields. |
| **`1024px – 1279px`** (Tablet Landscape) | iPad Pro / Surface Pro | 64px Collapsed Icon Rail | 2-column KPI grid; 50/50 Workbench with collapsible preview drawer; table with horizontal scroll guard. |
| **`768px – 1023px`** (Tablet Portrait) | iPad Air / Android Tablet | Hidden Mobile Drawer | 2-column KPI grid; Workbench shifts to **Tabbed Mode** (Tab 1: Document Scan, Tab 2: OCR Fields). |
| **`< 768px`** (Mobile) | iPhone 15 / Galaxy S24 | Slide-out Drawer | 1-column stacked cards; table converted into touch-friendly expandable cards. |

---

## 8. LIVE INTERACTIVE FEEDBACK & TELEMETRY RULES

To ensure the platform feels genuinely responsive and alive without misleading the user:

1. **Honest Synchronization Signals:**  
   The `SFMS Gateway • Live` pill in the header must reflect actual network ping state (`ONLINE`, `POLLING`, or `OFFLINE`). If the remote backend is unreachable, the pill transitions to `Offline • Using Local Vault Cache` with a timestamp.
2. **Accessible Toast System:**  
   Toasts display clear, non-cryptic statutory messages (e.g., `Field 'Principal Amount' corrected. Audit trail hash recorded.`) with automatic 4.5s dismiss and keyboard dismiss (`Esc`).
3. **Tabular Number Transitions:**  
   When background sync completes, updated numeric metrics transition smoothly with subtle background color pulse (0.3s) rather than abrupt layout jumping.
4. **Zero Fabricated Activity Feeds:**  
   No fake simulated live tickers. Every item in the Activity Log corresponds to a real database row in `FdrAuditLog`.
