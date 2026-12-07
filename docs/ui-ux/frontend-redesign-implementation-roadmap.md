# FDR Guardian AI — Frontend Redesign Implementation Roadmap & Migration Strategy

**Project**: SIH 2026 | SIH26265  
**Document**: Engineering Migration Roadmap, Component Lifecycle Matrix, and Quality Gate Specification  
**Classification**: Institutional Financial Security Intelligence Platform  
**Target Architecture**: Next.js 15 (App Router) + React 19 + Tailwind CSS + Lucide Icons + TanStack Table v8 + Recharts  
**Baseline Git Commit**: `0a23c443705445ae7ea3fd31e6c6c6f925ddcef7`  
**Test Suite Verification**: 232 / 232 Unit Tests Passing  

---

## 1. Executive Summary

This roadmap defines the execution protocol for transitioning FDR Guardian AI from its current cluttered prototype interface to the premium, institutional-grade financial intelligence platform specified in [frontend-redesign-blueprint.md](file:///c:/Users/Kishore/OneDrive/Desktop/SIH%202026/docs/ui-ux/frontend-redesign-blueprint.md) and [frontend-technology-recommendation.md](file:///c:/Users/Kishore/OneDrive/Desktop/SIH%202026/docs/ui-ux/frontend-technology-recommendation.md).

### Core Migration Principles
1. **Zero Domain Regression**: All 232 Jest unit tests (`npm test`) must pass at every phase boundary. Under no circumstances may statutory calculations, bank verification schemas, or Prisma models be modified.
2. **Incremental Delivery with Zero Downtime**: Changes are delivered in six structured phases. Each phase leaves the application in a compilable, fully operational state.
3. **Component Deprecation Protocol**: Dead and duplicate components are retired cleanly without leaving dangling imports or broken routes.
4. **Strict Type Safety**: Every new and refactored component must pass strict TypeScript compilation (`npm run build` / `tsc --noEmit`) with zero `any` evasions.

```
+---------------------------------------------------------------------------------------------------+
|                                 6-PHASE REDESIGN EXECUTION TIMELINE                               |
+-------------------+--------------------+--------------------+--------------------+----------------+
| Phase 1:          | Phase 2:           | Phase 3:           | Phase 4:           | Phase 5 & 6:   |
| Design Tokens     | Shell & Nav        | Command Center     | Forensic Workbench | Lifecycle,     |
| & Primitives      | Architecture       | & Master Register  | 50/50 Workspace    | Radar & Portal |
| (Days 1 - 2)      | (Days 3 - 5)       | (Days 6 - 8)       | (Days 9 - 11)      | (Days 12 - 15) |
+-------------------+--------------------+--------------------+--------------------+----------------+
```

---

## 2. Phase-by-Phase Migration Blueprint

### Phase 1: Foundation, Design Tokens & Core Primitives
*Target Timeline: Days 1 – 2 | Risk: Low | Prerequisites: None*

#### Objectives
Establish the unified visual foundation, install required FOSS libraries (`lucide-react`, `clsx`, `tailwind-merge`), configure Google Fonts via `next/font/google`, and expand Tailwind color tokens for institutional fintech aesthetics.

#### Concrete Tasks
1. **Package Installation**:
   ```bash
   npm install lucide-react clsx tailwind-merge
   npm install -D @types/node
   ```
2. **Font Optimization (`src/app/layout.tsx`)**:
   - Import `DM_Sans` and `JetBrains_Mono` via `next/font/google` with `display: 'swap'` and CSS variable bindings (`--font-sans`, `--font-mono`).
   - Remove Google Fonts CDN link tags from HTML head to eliminate external DNS blocking and improve initial load latency.
3. **Tailwind Design Token Setup (`tailwind.config.js`)**:
   - Configure semantic colors: `cobalt` (Primary: `#1E40AF`, `#2563EB`, `#3B82F6`), `navy` (Surface dark: `#0A0F1D`, `#0F172A`), `slate` (Neutral borders/text: `#334155`, `#64748B`, `#94A3B8`), `emerald` (Valid: `#059669`), `amber` (Warning: `#D97706`), `rose` (Critical: `#DC2626`).
   - Register custom animations: `pulse-subtle`, `shimmer`, `accordion-down`.
4. **Atomic Primitive Creation**:
   - `src/components/ui/Badge.tsx`: Polymorphic status badge supporting variants (`success`, `warning`, `critical`, `info`, `neutral`) with dot indicators.
   - `src/components/ui/Button.tsx`: Institutional button supporting variants (`primary`, `secondary`, `outline`, `ghost`, `danger`) and loading state with spinner.
   - `src/components/ui/Card.tsx`: Standardized institutional container with consistent padding, border (`border-slate-200 dark:border-slate-800`), and subtle backdrop blur.
   - `src/components/ui/StatCard.tsx`: Unified metric tile replacing the disparate implementations across the codebase.

#### Verification Gate
- `npm run build` succeeds with zero font or CSS errors.
- Dark mode toggle seamlessly switches background from `#F8FAFC` to `#0A0F1D`.
- All 232 unit tests pass.

---

### Phase 2: AppShell & Navigation Architecture
*Target Timeline: Days 3 – 5 | Risk: Medium | Prerequisites: Phase 1 complete*

#### Objectives
Eliminate the duplicate notification bell conflict, replace hardcoded SVG navigation icons with semantic `lucide-react` icons, implement a smooth collapsible sidebar (260px expanded $\to$ 72px collapsed), add global `Ctrl+K` command palette search, and standardize breadcrumb navigation.

#### Concrete Tasks
1. **Consolidate Header Architecture (`src/components/fdr/TopHeader.tsx`)**:
   - Remove the page-level notification bell from `FdrControlRoom.tsx` line 186.
   - Standardize `TopHeader.tsx` as the single authoritative application header:
     - Search input with visual shortcut hint (`Ctrl+K` / `Cmd+K`).
     - Real-time connection badge with live WebSocket/SSE heartbeat indicator.
     - Single notification bell trigger linked to `NotificationDrawer.tsx`.
     - Dark mode theme toggle with sun/moon icon transition.
     - User institutional profile dropdown with role badge (`REGULATOR_ADMIN` / `VERIFIER`).
2. **Modernize Sidebar (`src/components/fdr/Sidebar.tsx`)**:
   - Replace raw inline SVGs with typed `lucide-react` icons:
     - Overview $\to$ `LayoutDashboard`
     - Master Register $\to$ `FileSpreadsheet`
     - Forensic Workbench $\to$ `Microscope`
     - Discrepancy Hub $\to$ `AlertTriangle`
     - Maturity Radar $\to$ `ClockAlert`
     - Lifecycle Lineage $\to$ `GitMerge`
     - Release Readiness $\to$ `ShieldCheck`
     - System Audit $\to$ `History`
     - Trust Guard $\to$ `Fingerprint`
     - Reports $\to$ `BarChart3`
   - Implement stateful collapse/expand (`localStorage` persisted) with tooltip previews when collapsed to 72px.
   - Display real-time badge counts next to "Forensic Workbench" (pending inspections) and "Discrepancy Hub" (unresolved discrepancies).
3. **Integrate Command Palette (`src/components/shell/GlobalSearchModal.tsx`)**:
   - Wire up the orphaned `GlobalSearchModal.tsx` to global keyboard shortcut `Ctrl+K` / `Cmd+K`.
   - Implement fuzzy matching over FDR numbers, institution names, UTR numbers, and bank branches.
4. **Standardize Breadcrumbs (`src/components/fdr/BreadcrumbNav.tsx`)**:
   - Ensure dynamic resolution of active route and entity ID (e.g., `Home > FDR Security Deposit > Forensic Workbench > FDR-2024-SBI-001`).

#### Verification Gate
- No visual or DOM duplicate of the notification bell exists.
- Sidebar collapses and expands smoothly with no layout jitter or text clipping.
- `Ctrl+K` opens the search modal from any route.
- Responsive mobile drawer opens cleanly at $<1024\text{px}$ viewports.
- All 232 unit tests pass.

---

### Phase 3: Command Center & Master Register Redesign
*Target Timeline: Days 6 – 8 | Risk: Medium | Prerequisites: Phase 2 complete*

#### Objectives
Transform the cluttered Command Center (`FdrControlRoom.tsx`) into an institutional intelligence dashboard with Recharts financial visualizers, and upgrade the FDR Master Register (`FdrTable.tsx`) with `@tanstack/react-table` for multi-column sorting, facet filtering, and column visibility management.

#### Concrete Tasks
1. **Command Center Refactor (`src/components/fdr/FdrControlRoom.tsx`)**:
   - Replace hand-coded progress bars with Recharts visual components:
     - **Maturity Horizon Distribution**: Horizontal stacked bar chart or area chart displaying 30d, 60d, 90d, 180d, and >180d capital exposure.
     - **Verification Status Breakdown**: Donut chart with verified, under review, discrepant, and expired capital.
     - **Bank Concentration Treemap**: Bank-wise capital allocation (SBI, PNB, HDFC, Canara).
   - Standardize KPI Metric Cards:
     - Total Guarantee Capital (with ₹ formatting and verified breakdown).
     - Active Instruments count.
     - High-Risk Alerts counter with live pulse indicator.
     - 30-Day Maturing Capital warning card.
   - Implement Dynamic Code Splitting (`next/dynamic`) for secondary tabs to reduce initial bundle from $>450\text{KB}$ to $<150\text{KB}$.
2. **Master Register Upgrade (`src/components/fdr/FdrTable.tsx`)**:
   - Install `@tanstack/react-table` and wrap table logic:
     - Client-side and server-side multi-column sort (FDR Number, Deposit Amount, Maturity Date, Verification Status, Risk Score).
     - Multi-facet filtering (by Bank, Status, Issue Year, Institution Category).
     - Column visibility dropdown toggle (allow reviewers to hide non-essential columns).
     - Row density switcher (`Compact`, `Comfortable`, `Spacious`).
   - Sticky table header (`top-0 z-10 bg-slate-50 dark:bg-slate-900`) preventing header loss during long vertical scrolls.
   - Action menu popover per row: "Inspect in Workbench", "View Lineage", "Verify via SFMS", "Export Audit Certificate".
   - Export tools: Clean CSV and printable PDF export buttons.

#### Verification Gate
- Table renders 500 rows smoothly with zero DOM lag.
- Recharts render smoothly in both light and dark modes with responsive resize.
- Sorting, filtering, and pagination do not lose URL query sync.
- All 232 unit tests pass.

---

### Phase 4: 50/50 Document Intelligence Forensic Workbench
*Target Timeline: Days 9 – 11 | Risk: High | Prerequisites: Phase 3 complete*

#### Objectives
Refactor `FdrForensicWorkbench.tsx` and `ForensicDocumentViewer.tsx` into a synchronized 50/50 dual-canvas workspace. Ensure high-performance document rendering, interactive OCR bounding-box overlays with confidence color-coding, Error Level Analysis (ELA) inspection toggles, and seamless discrepancy resolution.

#### Concrete Tasks
1. **Dual-Canvas Workspace Layout (`src/components/fdr/FdrForensicWorkbench.tsx`)**:
   - Establish rigid split layout: Left 50% Canvas (`ForensicDocumentViewer.tsx`), Right 50% Intelligence Ledger (`ExtractedIntelligenceLedger.tsx`).
   - Add split-view collapse buttons allowing full-screen document inspection (100/0) or full-screen intelligence analysis (0/100).
2. **Document Viewer Canvas (`src/components/fdr/ForensicDocumentViewer.tsx`)**:
   - High-performance canvas with smooth Zoom ($25\% \to 400\%$), Pan, Reset, and Fit-to-Width controls.
   - Interactive SVG Bounding Box Layer:
     - Render extracted field coordinates with confidence stroke styling (Green $\ge 90\%$, Amber $70-89\%$, Red $< 70\%$).
     - Hovering a bounding box highlights the corresponding metadata field in the right ledger.
     - Clicking a metadata field in the right ledger smoothly pans and zooms the canvas to that coordinate.
   - ELA (Error Level Analysis) Heatmap Shader Overlay:
     - Real-time opacity slider ($0\% \to 100\%$) blending original document with ELA anomaly mask to detect digital tampering.
   - Fallback rendering: If private document download is forbidden or missing, display explicit cryptographic certificate verification card instead of blank screen.
3. **Intelligence Ledger & Discrepancy Resolution Panel**:
   - Synchronized accordion cards:
     - Extracted Metadata vs Bank Stored Values (with visual diff highlighting mismatches).
     - Security Features Checklist (Microprinting, Watermark, Bank Hologram, QR Decryption).
     - Real-time Verification Action Bar: "Verify Instrument", "Flag Discrepancy", "Request Resubmission", "Reject Instrument".

#### Verification Gate
- Canvas zooms and pans smoothly at 60 FPS without layout thrashing.
- Bounding box highlight synchronization works bidirectionally.
- ELA opacity slider blends overlays accurately.
- Discrepancy resolution updates state and triggers validation audit logs.
- All 232 unit tests pass.

---

### Phase 5: Maturity Radar, Lifecycle Explorer & Release Readiness
*Target Timeline: Days 12 – 13 | Risk: Medium | Prerequisites: Phase 4 complete*

#### Objectives
Modernize the three remaining regulatory surveillance interfaces with rich interactive visualizations, clear lineage connectors, and actionable statutory compliance checklists.

#### Concrete Tasks
1. **Maturity Radar Modernization (`src/components/fdr/MaturityRadarView.tsx`)**:
   - Visual horizon buckets: `Overdue` (Critical Red), `0–30 Days` (Urgent Amber), `31–60 Days` (Warning Yellow), `61–90 Days` (Notice Blue), `>90 Days` (Normal Slate).
   - Display cumulative capital exposure per horizon bucket.
   - Filterable maturity register with quick actions: "Issue Renewal Demand Notice", "Mark Auto-Rollover", "Trigger Enforcement Lien".
2. **Instrument Lifecycle Explorer (`src/components/fdr/InstrumentLifecycleExplorer.tsx`)**:
   - Replace confusing table trees with an SVG/CSS Node Lineage Graph:
     - `Original FDR` $\to$ `Renewal / Replacement` $\to$ `Current Active Instrument`.
   - Node badges displaying creation dates, interest rollovers, amount adjustments, and approval officer signatures.
   - Safeguard: Clear visual indicator that historical predecessor instruments do not count toward active capital (zero double-counting).
3. **Release Readiness Console (`src/components/fdr/ReleaseReadinessView.tsx`)**:
   - Interactive 5-step statutory clearance checklist:
     1. Mandatory Affiliation Term Completed.
     2. Zero Outstanding Regulatory Penalties.
     3. State Higher Education Department NOC Received.
     4. Bank No-Objection & Lien Release Confirmation.
     5. Competent Authority Digital Signature Applied.
   - Direct clearance action buttons with modal confirmation and cryptographic audit certificate generation.

#### Verification Gate
- Lineage tree renders parent-child relationships with correct non-overlapping SVG connectors.
- Maturity horizon filters update table instantly.
- Release readiness checklist validates prerequisites before enabling release authorization button.
- All 232 unit tests pass.

---

### Phase 6: Applicant Portal Restoration & Production Hardening
*Target Timeline: Days 14 – 15 | Risk: Medium | Prerequisites: Phase 5 complete*

#### Objectives
Reconnect the orphaned applicant onboarding workflow (`ApplicationWizard.tsx`) via `/apply`, unify design tokens across applicant and regulator interfaces, conduct comprehensive WCAG 2.2 AA accessibility audit, and perform production bundle optimization.

#### Concrete Tasks
1. **Applicant Portal Route Integration**:
   - Create dedicated route `src/app/apply/page.tsx` rendering the modern 4-step Affiliation Application Wizard:
     - Step 1: Institutional Profile & Approval Bureau details.
     - Step 2: Course & Seat Intake Specifications.
     - Step 3: Mandatory FDR Security Deposit Upload (with live OCR validation preview).
     - Step 4: Verification, Fee Payment & Submission.
   - Style the wizard with the same Cobalt/Navy design tokens to maintain seamless brand unity.
2. **Accessibility (WCAG 2.2 AA) Audit**:
   - Verify color contrast ratios: All text against backgrounds must exceed $4.5:1$ (normal text) and $3:1$ (large text/badges).
   - Add explicit `aria-label`, `aria-expanded`, and `aria-live` attributes to dynamic elements (notifications, tab switches, drawers).
   - Ensure complete keyboard navigation (Tab, Shift+Tab, Enter, Escape) across all dialogs, tables, and form inputs.
3. **Performance & Bundle Hardening**:
   - Verify initial JS bundle is $<150\text{KB}$ gzipped.
   - Enable Brotli compression and configure strict HTTP caching headers for static assets.
   - Verify zero console errors, zero Hydration mismatches, and zero memory leaks during canvas pan/zoom.

#### Verification Gate
- `/apply` route renders the complete affiliation wizard and submits applications cleanly.
- Lighthouse Accessibility score $\ge 95$.
- Lighthouse Performance score $\ge 90$.
- All 232 unit tests pass.

---

## 3. Comprehensive Component Inventory & Action Matrix

The 28 existing frontend components are mapped into four distinct lifecycle categories: **PRESERVE** (keep intact), **REFACTOR** (redesign and retheme), **RETIRE** (delete dead/redundant code), and **CREATE** (build required primitives).

### Category 1: Components to PRESERVE (Domain Logic & State Intact)
*These components contain core operational logic, security checks, and calculation engines that must not be disrupted.*

| Component Path | Function & Role | Preservation Reason |
| :--- | :--- | :--- |
| `src/components/fdr/FdrStateProvider.tsx` | Central state management context | Houses critical filter state, search queries, active tab switching, and notification hooks. |
| `src/components/fdr/ForensicAuditTimeline.tsx` | Immutable audit trail renderer | Accurately renders blockchain-like chronological tamper-evident logs. |
| `src/components/fdr/DiscrepancyWorkbench.tsx` | Discrepancy management hub | Encapsulates regulatory resolution workflow, sanction tracking, and status transitions. |
| `src/components/fdr/ReleaseReadinessView.tsx` | Statutory clearance validator | Encapsulates AICTE compliance conditions and clearance rules. |
| `src/components/fdr/NotificationDrawer.tsx` | System alerts drawer | Well-structured slide-out drawer; preserve logic, apply Phase 1 styling. |
| `src/components/fdr/ReviewerActionPanel.tsx` | Forensic decision controller | Encapsulates approval/rejection state transitions and audit logging. |

---

### Category 2: Components to REFACTOR (Restyle, Modernize & Optimize)
*These components will be refactored to align with the new design system, replace SVG icons with Lucide, and enhance responsiveness.*

| Component Path | Current Deficiencies | Target Modernization Plan |
| :--- | :--- | :--- |
| `src/components/fdr/Sidebar.tsx` | Hardcoded inline SVGs, fixed 260px width, no collapse state, cramped footer. | Add 72px icon-only collapse mode, install `lucide-react` icons, add real-time badge counters, modernize user profile drawer. |
| `src/components/fdr/TopHeader.tsx` | Duplicate notification bell, raw search input, plain text status indicators. | Consolidate search with `Ctrl+K` shortcut hint, standardize single notification trigger, add dark mode toggle and institutional profile pill. |
| `src/components/fdr/FdrControlRoom.tsx` | Monolithic 450+ line orchestrator, duplicate bell, flexbox progress bar, cramped metrics. | Split with `next/dynamic`, install Recharts maturity/verification visualizers, clean KPI tiles. |
| `src/components/fdr/FdrTable.tsx` | Custom table lacking multi-sort, facet filter drawers, or column visibility controls. | Refactor with `@tanstack/react-table`, add sticky header, density switcher, and export toolbar. |
| `src/components/fdr/ForensicDocumentViewer.tsx` | Fixed canvas sizing, missing interactive coordinate highlighting, basic zoom controls. | Add 50/50 responsive canvas, bidirectional bounding box hover sync, ELA opacity shader overlay. |
| `src/components/fdr/MaturityRadarView.tsx` | Text-heavy table without visual horizon groupings or cumulative exposure charts. | Add colored horizon status tiles, Recharts horizon distribution bar, and urgent demand notice triggers. |
| `src/components/fdr/InstrumentLifecycleExplorer.tsx` | Awkward indented table trying to represent tree structures. | Replace with clean SVG/CSS node lineage visualizer with non-overlapping connectors. |
| `src/components/fdr/MetadataFieldRow.tsx` | Missing dark mode styles (`dark:bg-slate-800`), causing blinding white cards in dark theme. | Apply dark mode CSS classes, add confidence indicator bar and bounding box focus trigger. |
| `src/components/fdr/ForensicEvidenceCard.tsx` | Inconsistent borders, plain text risk flags without visual hierarchy. | Restyle with semantic status badges, risk severity chips, and collapsible evidence accordions. |

---

### Category 3: Components to RETIRE & DELETE (Dead Code & Duplicates)
*These components are verified as unused, unimported, or duplicate and will be safely deleted after verification.*

| Component Path | Lines | Reason for Retirement / Deletion |
| :--- | :--- | :--- |
| `src/components/fdr/bento/BentoCard.tsx` | 52 | **Dead Code**: Verified 0 imports across entire repository. Orphaned experimental design. |
| `src/components/fdr/bento/BentoStatTile.tsx` | 68 | **Dead Code**: Verified 0 imports across entire repository. Superceded by standard StatCard. |
| `src/components/fdr/bento/CategoryFolderCard.tsx` | 84 | **Dead Code**: Verified 0 imports across entire repository. |
| `src/components/fdr/bento/PortfolioCapacityMeter.tsx` | 76 | **Dead Code**: Verified 0 imports across entire repository. |
| `src/components/Header.tsx` | 95 | **Obsolete Prototype**: Ancient teal navbar from early prototype; superseded by `TopHeader.tsx`. |
| `src/components/StatusCard.tsx` | 42 | **Obsolete Prototype**: Replaced by unified `StatCard.tsx`. |
| `src/components/fdr/NotificationCenter.tsx` | 134 | **Duplicate Component**: Redundant inline notification panel in `FdrControlRoom.tsx` duplicating `NotificationDrawer.tsx`. |

---

### Category 4: New Components to CREATE (Design System Primitives)
*These reusable primitives will be created in `src/components/ui/` to guarantee visual consistency.*

| Component Name | File Path | Purpose & Specifications |
| :--- | :--- | :--- |
| `Badge` | `src/components/ui/Badge.tsx` | Institutional status badge with variants (`emerald`, `amber`, `rose`, `cobalt`, `slate`) and dot indicators. |
| `Button` | `src/components/ui/Button.tsx` | Accessible button with sizes (`sm`, `md`, `lg`), variants (`primary`, `secondary`, `outline`, `ghost`), and spinner state. |
| `Card` | `src/components/ui/Card.tsx` | Standardized surface container with border, subtle shadow, and dark mode tokens. |
| `StatCard` | `src/components/ui/StatCard.tsx` | Premium KPI tile featuring Lucide icon container, value, trend indicator, and sparkline slot. |
| `DataTable` | `src/components/ui/DataTable.tsx` | Reusable `@tanstack/react-table` wrapper with sorting, filtering, pagination, and sticky headers. |
| `Modal` | `src/components/ui/Modal.tsx` | Accessible dialog with backdrop blur, focus trapping, and ESC dismissal. |
| `Tabs` | `src/components/ui/Tabs.tsx` | Standardized tab list with animated active pill indicator and keyboard arrow navigation. |
| `Tooltip` | `src/components/ui/Tooltip.tsx` | Lightweight floating tooltip for collapsed sidebar icons and table action buttons. |

---

## 4. Risk Mitigation & Verification Strategy

| Risk Scenario | Probability | Impact | Mitigation & Containment Protocol |
| :--- | :---: | :---: | :--- |
| **Domain Logic Disruption** | Low | High | Run `npm test` before and after every phase. Lock all service files, API routes, and Prisma schemas from edits. |
| **Hydration / SSR Mismatches** | Medium | Medium | Use `next/dynamic` with `{ ssr: false }` for canvas and chart components relying on browser `window` or DOM dimensions. |
| **Visual Regression in Dark Mode** | Medium | Low | Maintain automated visual checks ensuring every `bg-*` has a corresponding `dark:bg-*` and every `text-*` has `dark:text-*`. |
| **Bundle Size Bloat** | Low | Medium | Tree-shake `lucide-react` imports (import specific icons directly). Dynamically load Recharts and PDF canvas modules. |
| **Mobile Layout Breakage** | Medium | Medium | Test at explicit breakpoints: $1440\text{px}$, $1280\text{px}$, $1024\text{px}$, $768\text{px}$, and $390\text{px}$ at every phase sign-off. |

---

## 5. Phase Sign-off Checklist & Acceptance Criteria

Every phase must meet the following non-negotiable quality gates before proceeding to the subsequent phase:

- [ ] **TypeScript Check**: `npx tsc --noEmit` completes with 0 errors.
- [ ] **Linter Check**: `npm run lint` passes with 0 warnings or errors.
- [ ] **Test Suite Check**: `npm test` passes all 232 existing unit tests.
- [ ] **Build Check**: `npm run build` completes successfully and produces optimized bundles.
- [ ] **Contrast Check**: All color pairings meet WCAG 2.2 AA ($4.5:1$ text contrast ratio).
- [ ] **Git History Safety**: Atomic commits created per phase with descriptive conventional commit messages. Zero secret exposure.

---

*Authored by Principal UI/UX Architect & Frontend Engineering Specialist — FDR Guardian AI Redesign Initiative*
