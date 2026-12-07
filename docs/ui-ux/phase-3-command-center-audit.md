# FDR GUARDIAN AI — PHASE 3
# COMMAND CENTER & CORE VIEWS AUDIT & ARCHITECTURE SPECIFICATION
## SIH 2026 | SIH26265

- **Project:** FDR Guardian AI — Institutional Security Deposit & Fixed Deposit Lifecycle Platform
- **Phase:** Phase 3 — Stage 3A Forensic Audit & Component Architecture Review
- **Workspace:** `C:\Users\Kishore\OneDrive\Desktop\SIH 2026`
- **Branch:** `feature/fdr-ocr-ml`
- **Baseline Git Commit:** `0a23c443705445ae7ea3fd31e6c6c6f925ddcef7`
- **Scope:** Command Center Overview Screen (`/fdr?tab=overview` via `RegulatoryCommandCenter.tsx`)
- **Status:** Stage 3A Audit Complete — Paused for Architectural Review & User Authorization

---

## 1. Executive Summary & Baseline Context

The FDR Guardian AI Command Center operates as the central operational hub for regulatory officers supervising institutional fixed deposits and statutory security deposits. As established in the Phase 1 Design System Foundation and Phase 2 AppShell Navigation implementations, this interface must represent a **Premium Institutional Financial Intelligence Platform** that balances high information density with exceptional visual clarity, professional contrast, strict regulatory accuracy, and full accessibility.

This forensic audit evaluates the existing implementation of `src/components/fdr/RegulatoryCommandCenter.tsx` against the Phase 1/Phase 2 standards, identifies defects and information architecture bottlenecks, maps every data point to its underlying schema and service lineage, and defines the structural blueprint for Stage 3B implementation.

### Repository Safety & Verification Baseline
- **Git Working Tree State:** Uncommitted working tree contains verified Phase 1 tokens/primitives, Phase 2 AppShell components, and migration scripts.
- **Backend / Engine Integrity:** Zero modifications will be made to Prisma schemas, migrations, `src/lib/fdr/service.ts`, `src/lib/fdr/lifecycleService.ts`, OCR engines (`ocrEngine.ts`), image forensics, or statutory financial calculations.
- **Operational Dev Server:** Next.js Turbopack dev server actively verified on `http://localhost:3000`.

---

## 2. Current Component Architecture & Route Trace

### 2.1 Route Rendering Hierarchy
```
src/app/layout.tsx (AppShell, Providers, Design System CSS variables)
  └── src/app/fdr/page.tsx (Server Component, fetches initial data)
        └── src/app/fdr/FdrControlRoom.tsx (Client Component, handles tabs, sync & modals)
              └── [currentTab === "overview"]
                    └── src/components/fdr/RegulatoryCommandCenter.tsx (Command Center View)
```

### 2.2 Existing Section Anatomy in `RegulatoryCommandCenter.tsx`
The current component spans 1,445 lines of code structured into five primary sections:

1. **Statutory Regulatory Disclaimer Banner (Lines 227–253):**
   - Renders a warning callout reminding officers that administrative risk scores and automated OCR extractions do not constitute definitive bank confirmation.
2. **Section A: Total AICTE Security Deposit Fund Tracking Card (Lines 258–477):**
   - Hero financial card displaying total eligible principal under regulatory lien.
   - Segmented progress bar showing verification distribution (Verified vs. Pending vs. Rejected).
   - Four interactive pillar cards: Verified FDR Capital, Pending/In Scrutiny, Rejected Capital, and Total Custody Fund.
3. **Section B: Four Executive FDR Status Cards (Lines 482–742):**
   - Card 1: Active Deposits (`PLEDGED_ACTIVE`, sum, lien confirmation rate).
   - Card 2: Expiring Soon (`daysToMaturity <= 60`, sum, urgent count `daysToMaturity <= 30`).
   - Card 3: Matured Deposits (`daysToMaturity <= 0`, sum, overdue status).
   - Card 4: Discrepancy Flagged (Total unresolved findings, affected unique FDRs, exposed capital, critical count).
4. **Section C: Institutional FDR Scrutiny Ledger (Lines 747–1210):**
   - 463-line embedded data table with local client-side search, 5 status filter pills, multi-column sorting, and pagination controls.
5. **Section D: Multi-Stage Document Scrutiny Conveyor (Lines 1215–1327):**
   - Four pipeline stages: 01 Ingestion & Hash, 02 OCR Extraction, 03 Forensic Screening, 04 Officer Adjudication.
6. **Section E: Service Health & Recent Audit Trail (Lines 1332–1442):**
   - 2-column grid: Left 2 columns host 4 system health status tiles (PostgreSQL Vault, Tesseract WASM, SFMS Adapter, ELA Analyzer); Right 1 column hosts 4 recent audit events.

---

## 3. Data-Source & Metric Lineage Mapping

Every single KPI and metric rendered in the Command Center originates from `CommandCenterMetricsDto` passed via `FdrControlRoom` (populated by `getCommandCenterData` in `src/lib/fdr/service.ts` and calculated in `src/lib/fdr/calculations.ts`):

| UI Metric / Card | Source Field in `CommandCenterMetricsDto` | Calculation / Derivation Logic | Integrity Assessment |
| :--- | :--- | :--- | :--- |
| **Total Eligible Capital** | `data.instruments` | `filter(i => i.renewalState !== 'REPLACED_SUPERSEDED' && i.administrativeState !== 'RELEASED').reduce((acc, curr) => acc + curr.amount, 0)` | Accurate. Strictly avoids double-counting rolled-over or discharged instruments. |
| **Verified Capital & %** | `data.instruments` | `eligibleInstruments.filter(i => i.verificationState === 'VERIFIED')` | Accurate. Guarded against division-by-zero. |
| **Pending / Deficient Capital** | `data.instruments` | `eligibleInstruments.filter(i => i.verificationState === 'PENDING' \|\| i.verificationState === 'DEFICIENT')` | Accurate. Groups instruments requiring officer adjudication. |
| **Rejected Capital & %** | `data.instruments` | `eligibleInstruments.filter(i => i.verificationState === 'REJECTED')` | Accurate. Reflects disqualified deposits. |
| **Rollover Lineage Count** | `data.instruments` | `data.instruments.filter(i => i.renewalState === 'REPLACED_SUPERSEDED').length` | Accurate. Identifies historical predecessor records. |
| **Pledged Active Capital** | `data.instruments` | `eligibleInstruments.filter(i => i.administrativeState === 'PLEDGED_ACTIVE')` | Accurate. Reflects currently operational deposits. |
| **Lien Confirmation Rate** | `data.overview.lienConfirmationRate` | Calculated in `calculations.ts` as `(confirmedLienCount / totalCount) * 100` | Accurate. |
| **Expiring Soon Capital** | `data.instruments` | `eligibleInstruments.filter(i => i.daysToMaturity > 0 && i.daysToMaturity <= 60)` | Accurate. Standard 60-day regulatory notice window. |
| **Urgent Maturities (&le;30d)** | `data.overview.upcomingMaturitiesCount30D` | Precalculated in `calculations.ts` | Accurate. Standard 30-day escalation window. |
| **Matured Capital & Count** | `data.instruments` | `eligibleInstruments.filter(i => i.daysToMaturity <= 0 && i.administrativeState !== 'RELEASED' && i.renewalState !== 'REPLACED_SUPERSEDED')` | Accurate. Identifies overdue instruments awaiting formal action. |
| **Discrepancy Findings** | `data.unresolvedDiscrepancies` | Direct count of unresolved findings; unique `fdrId` count; exposed capital sum | Accurate. Clearly distinguishes finding counts from affected FDR counts. |
| **Pipeline Stage 1 (Ingest)** | `data.instruments` | Sum of `documentsCount` across eligible instruments | Accurate. Reflects real uploaded files. |
| **Pipeline Stage 2 (Yield)** | Hardcoded string (Line 1277) | **`98.2% Accurate` (HARDCODED DEFECT)** | **VIOLATION: Fabricated accuracy metric.** Must be replaced with real data. |
| **Pipeline Stage 3 (Forensic)**| `data.unresolvedDiscrepancies.length` | Count of anomaly findings | Accurate. |
| **Pipeline Stage 4 (Cleared)** | `data.instruments` | Count of verified instruments with `isLienMarked === true` | Accurate. |
| **Database Vault Health** | `data.source` | Checks whether source is `"database"` or fallback `"synthetic_seed"` | Accurate. Correctly indicates database connectivity. |
| **SFMS Banking Adapter** | Static tile | Marked as `NOT CONFIGURED` | Acceptable as an unconfigured integration flag. |
| **Tesseract / ELA Status** | Static tiles | Marked as `ONLINE` / `OPERATIONAL` | Needs truthful operational labeling. |
| **Recent Audit Events** | `data.recentAuditEvents` | Sliced to top 4 events | Accurate. Directly reflects recorded audit log entries. |

---

## 4. Key Defects, Clutter Factors & Architectural Issues

### Defect 1: Fabricated Accuracy Claim in Scrutiny Conveyor (Critical Compliance Violation)
- **Location:** `src/components/fdr/RegulatoryCommandCenter.tsx`, line 1277.
- **Issue:** The conveyor card displays:
  ```tsx
  <div className="pt-2 border-t border-teal-100 dark:border-slate-800 flex items-center justify-between text-[11px] font-mono text-slate-600 dark:text-slate-400">
    <span className="font-medium">Yield:</span>
    <strong className="text-teal-800 dark:text-teal-300 font-extrabold">98.2% Accurate</strong>
  </div>
  ```
- **Violation:** Directly violates the mandatory prompt requirement: *"Do not fabricate verification statistics or accuracy claims (e.g. hardcoded '98.2% Accurate')"*.
- **Remediation:** Replace this hardcoded claim with verifiable operational metrics, such as the actual count of OCR-extracted instruments, the confidence breakdown (`HIGH_CONFIDENCE` vs. `NEEDS_REVIEW`), or field extraction completion rate.

### Defect 2: Redundant Embedded Master Ledger & Cognitive Overload
- **Location:** `src/components/fdr/RegulatoryCommandCenter.tsx`, lines 747–1210.
- **Issue:** Section C embeds a 463-line full master table with search inputs, filter pills, sorting headers, and pagination controls directly within the Overview tab. At the same time, the primary navigation and AppShell already feature a dedicated, high-capability **Master Register** tab (`/fdr?tab=register`).
- **Impact:**
  - Creates massive visual clutter and vertical scroll fatigue in the Command Center overview.
  - Duplicates UI logic, state management, and DOM elements between Overview and Register tabs.
  - Officers visiting the Command Center need an **actionable executive triage queue** (what needs attention right now), not a full 1,000-row database browser.
- **Remediation:** Transform Section C into a sleek, prioritized **Operational Scrutiny Queue / Action Required** widget that displays instruments requiring immediate officer intervention (e.g., Deficient, Discrepant, Pending Review, or Expiring &le;30 Days) with direct deep-links to the Forensic Workbench, accompanied by an explicit header link: `View Full Register (N Records) →`.

### Defect 3: Complete Bypass of Phase 1 Design Tokens & UI Primitives
- **Location:** Throughout `RegulatoryCommandCenter.tsx`.
- **Issue:** The file contains zero imports from `@/components/ui`. Instead, it uses:
  - Ad-hoc arbitrary hex classes: `text-[#3758F9]`, `bg-[#3758F9]`, `hover:bg-[#2B47DB]`, `text-[#111827]`, `bg-[#F9FAFB]`.
  - Over 15 inline raw SVG paths that duplicate icons already defined in `src/components/ui/icons.tsx`.
  - Raw unstyled `<select>` elements and bespoke button implementations rather than Phase 1 `Select`, `Button`, `Badge`, `Card`, and `MetricCard`.
- **Remediation:** Refactor the entire component using Phase 1 primitives (`Card`, `MetricCard`, `Badge`, `Button`, `StatusIndicator`, `DynamicIcon`, and semantic tokens).

### Defect 4: Asymmetric Grid Proportions & Compressed Audit Stream
- **Location:** Lines 1332–1442.
- **Issue:** The bottom section dedicates 2 full columns to static service status indicators (which change infrequently) and compresses the dynamic, high-value institutional audit stream into a cramped 1-column sliver.
- **Remediation:** Balance the layout with a dedicated 2-column or full-width responsive timeline for Recent Audit Events, and integrate system status into a clean, compact operational telemetry bar.

### Defect 5: Missing Dynamic Accessibility & Keyboard Focus States
- **Location:** Status cards and conveyor tiles.
- **Issue:** While some cards have `role="button"`, they lack comprehensive ARIA attributes (`aria-expanded`, clear `aria-label` descriptions of navigation destination, and standard focus rings conforming to Phase 1 token specifications `focus-visible:ring-2 focus-visible:ring-brand-500`).

---

## 5. Proposed Stage 3B Modernization Blueprint

The modernized Command Center will be structured into five cohesive, high-contrast, accessible layers:

```
┌────────────────────────────────────────────────────────────────────────┐
│ 1. STATUTORY REGULATORY SCRUTINY BANNER                                │
│    - Semantic Alert styling using Phase 1 tokens (Amber/Navy)          │
│    - Legal caveat: Automated screening is decision-support only        │
└────────────────────────────────────────────────────────────────────────┘
┌────────────────────────────────────────────────────────────────────────┐
│ 2. TOTAL AICTE SECURITY DEPOSIT FUND TRACKING HERO CARD                │
│    - Big-number eligible capital under regulatory lien                 │
│    - Segmented progress bar (Verified vs. Pending vs. Deficient/Reject)│
│    - 4 interactive breakdown pills (Verified, Pending, Rejected, Total)│
│    - Rollover lineage counter & statutory custody badge                │
└────────────────────────────────────────────────────────────────────────┘
┌────────────────────────────────────────────────────────────────────────┐
│ 3. EXECUTIVE STATUS METRIC CARDS (4-Column Grid)                       │
│    - Pledged Active (Cobalt/Emerald, Lien confirmation rate)           │
│    - Expiring Soon (Amber/Orange, Urgent ≤30d callout)                 │
│    - Matured Elapsed (Rose/Red, Action overdue callout)                │
│    - Discrepancy Flagged (Purple/Fuchsia, Unique FDRs & Capital)       │
│    - Built with Phase 1 MetricCard & semantic token variants           │
└────────────────────────────────────────────────────────────────────────┘
┌──────────────────────────────────┬─────────────────────────────────────┐
│ 4. OPERATIONAL SCRUTINY QUEUE    │ 5. MULTI-STAGE DOCUMENT SCRUTINY    │
│    (Action Required Triage)      │    CONVEYOR                         │
│    - Prioritized actionable items│    - 01 Cryptographic Ingestion     │
│      (Deficient, Flagged, Due)   │    - 02 OCR Extraction (REAL count) │
│    - Quick Inspect CTA to        │    - 03 Forensic Screening (Anomal.)│
│      Workbench                   │    - 04 Officer Adjudication        │
│    - Link to Master Register →   │    - Real operational throughput    │
└──────────────────────────────────┴─────────────────────────────────────┘
┌────────────────────────────────────────────────────────────────────────┐
│ 6. INSTITUTIONAL AUDIT TRAIL & SYSTEM READINESS BAR                    │
│    - Chronological operational audit trail with role/action badges     │
│    - Compact, truthful system readiness indicators (DB / OCR / ELA)    │
└────────────────────────────────────────────────────────────────────────┘
```

---

## 6. Detailed Data Lineage & Mathematical Formulations

To ensure strict compliance with institutional accounting standards:

1. **Eligible Capital Balance:**
   $$\text{Eligible Instruments} = \{ i \in \text{Instruments} \mid i.\text{renewalState} \neq \text{'REPLACED\_SUPERSEDED'} \land i.\text{administrativeState} \neq \text{'RELEASED'} \}$$
   $$\text{Total Capital} = \sum_{i \in \text{Eligible}} i.\text{amount}$$

2. **Distribution Percentages (Guarded against division-by-zero):**
   $$\text{Verified \%} = \begin{cases} \frac{\sum_{i \in \text{Verified}} i.\text{amount}}{\text{Total Capital}} \times 100 & \text{if Total Capital} > 0 \\ 0 & \text{otherwise} \end{cases}$$

3. **Discrepancy Capital at Risk:**
   $$\text{Affected FDRs} = \{ i \in \text{Eligible} \mid i.\text{id} \in \text{unresolvedDiscrepancies.fdrId} \}$$
   $$\text{Capital Exposed} = \sum_{i \in \text{Affected FDRs}} i.\text{amount}$$

---

## 7. Responsiveness & Accessibility Specification

| Breakpoint | Layout Behavior | Focus & Touch Targets |
| :--- | :--- | :--- |
| **Mobile (<640px)** | Single column stack for all cards, pills, and queue items. Table replaced with rich action cards. | Minimum touch target 44×44px. Full visible focus rings. |
| **Tablet (640px–1023px)**| 2-column grid for status cards; 2-column split for Scrutiny Queue and Conveyor. | Tab navigation with visible outlines (`focus-visible:ring-2`). |
| **Desktop (&ge;1024px)** | 4-column hero status grid; 7:5 or 6:6 split for Scrutiny Queue and Conveyor; full audit stream. | Skip links, keyboard shortcuts, full semantic ARIA landmarks. |

---

## 8. Exact Implementation Boundaries & Safety Protocol

### Target File for Modification in Stage 3B
- `src/components/fdr/RegulatoryCommandCenter.tsx` (Refactor to use Phase 1 tokens, primitives, fix accuracy claims, and streamline layout).
- Optional focused auxiliary component: `src/components/fdr/OperationalScrutinyQueue.tsx` (if modular separation is beneficial).

### Strictly Protected Files (ZERO modifications permitted)
- `src/lib/fdr/service.ts`
- `src/lib/fdr/lifecycleService.ts`
- `src/lib/fdr/calculations.ts`
- `src/lib/fdr/ocrEngine.ts`
- `prisma/schema.prisma`
- All database migrations
- All API route handlers (`src/app/api/...`)

---

## 9. Stage 3A Conclusion & Approval Gate

The forensic audit is complete. All architectural risks, data lineages, UI/UX clutter factors, and compliance requirements have been established with zero disruption to the repository.

**STOPPING POINT:** In accordance with the execution protocol, implementation in Stage 3B is held pending explicit user review and authorization of this Stage 3A Audit and Architecture Specification.
