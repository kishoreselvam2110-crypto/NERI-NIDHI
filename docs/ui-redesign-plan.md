# FDR Guardian AI — Phase 1: Bento Grid UI Redesign & Architectural Plan

**Project**: SIH26265 — Streamline of Security Deposit / FDR Portal  
**Platform**: FDR Guardian AI (Sentinel Financial Forensics)  
**Author**: Senior Product Designer & Frontend Architect  
**Date**: October 2026  
**Stack**: Next.js 15 App Router, React 19, TypeScript 5, Tailwind CSS 4, Prisma, PostgreSQL  

---

## Executive Summary

The current FDR Guardian AI control room and scrutiny workflows successfully execute complex forensic validation, dual-engine OCR, Error Level Analysis (ELA), barcode cross-validation, and bank gateway integration. However, the existing interface exhibits severe **information crowding, linear visual stacking, repetitive metric banners, and visual dissonance**.

This document establishes the architectural blueprint for transitioning FDR Guardian AI to a **high-density, asymmetric Bento Grid design system**. The Bento layout will replace "walls of vertically stacked cards" with structured, proportioned cells that establish immediate visual hierarchy, optimize widescreen regulatory scrutiny, and elevate the user experience to an institutional-grade financial intelligence command center.

---

## 1. Current Layout Problems Identified from Actual Code

A detailed inspection of the current codebase (`src/app/fdr/FdrControlRoom.tsx`, `RegulatoryCommandCenter.tsx`, `FdrForensicWorkbench.tsx`, `MaturityRadarView.tsx`, `InstrumentLifecycleExplorer.tsx`, and `ReleaseReadinessView.tsx`) reveals the following structural and visual defects:

### 1.1 Redundant Metric Ribbons & Visual Duplication
- **In `FdrControlRoom.tsx` (lines 839–922)**: An operational metrics ribbon (4 large cards: *Total Pledged Capital*, *Maturity Window 30D*, *Bank Lien Marked*, *Pending Release Petitions*) is rendered whenever tabs `register`, `renewals`, `releases`, or `alerts` are active.
- **In `RegulatoryCommandCenter.tsx` (lines 78–164)**: An almost identical 4-card metric ribbon (*Total Pledged Capital*, *Pending Forensic Review*, *Bank Lien Confirmation*, *Maturity Horizon 30D*) is rendered for the `overview` tab.
- **Impact**: When moving between views or scanning the command center, the user is repeatedly presented with identical metrics in slightly different containers, wasting vertical viewport space and diluting focus.

### 1.2 "Wall of Cards" Linear Stacking
- In `RegulatoryCommandCenter.tsx`, the layout stacks:
  1. Top 4-card metric ribbon (full width).
  2. Multi-stage document scrutiny pipeline card with 4 sub-stages (full width).
  3. A 2-column split (2/3 width Prioritized Investigation Queue + 1/3 width Service Health & Audit Logs).
- On standard 1080p and 1440p displays, this requires extensive scrolling to view service health and audit logs, leaving the bottom-left area unbalanced.
- Information lacks asymmetric hierarchy: a routine service status ping currently occupies the same card weight as a critical ₹50 Lakh unconfirmed bank lien.

### 1.3 Forensic Workbench Vertical Bloat
- In `FdrForensicWorkbench.tsx`:
  - **Left column**: Document repository selector, file list, and multi-file uploader.
  - **Center column**: High-resolution document canvas (`ForensicDocumentViewer.tsx`).
  - **Right column**: Stacks 8 separate content blocks into one extremely tall column:
    1. Instrument metadata overview.
    2. Extracted FDR key fields grid.
    3. Visual regions & stamp status.
    4. ELA compression anomaly status & regulatory disclaimer.
    5. Discrepancy & fraud risk findings list.
    6. Inline resolution modal trigger.
    7. Multi-pipeline execution timeline.
    8. Core bank gateway query action.
- Scrutiny officers must continuously scroll up and down the right panel while trying to keep the center document canvas in view, destroying comparative investigation ergonomics.

### 1.4 Filter Control Crowding in Maturity Radar
- In `MaturityRadarView.tsx` (lines 354–453):
  - A search input and **5 separate native `<select>` dropdowns** (*Institution*, *Maturity Horizon*, *Administrative State*, *Verification State*, *Reviewer Assignment*) are placed in a single `flex flex-wrap` container.
  - On viewports below 1600px width, these dropdowns wrap awkwardly into two uneven rows, creating visual clutter and misalignment above the master data table.

### 1.5 Residual Legacy Styling & Surface Dissonance
- While `FdrControlRoom.tsx`, `RegulatoryCommandCenter.tsx`, `FdrForensicWorkbench.tsx`, and `MaturityRadarView.tsx` have been migrated to Sentinel tokens (`#0B1220`, `#101A2B`, `#162238`, `#1E2D4A`), older components such as `InstrumentLifecycleExplorer.tsx` and `ReleaseReadinessView.tsx` still contain legacy classes (`bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 text-teal-800`).
- Switching to `lifecycle` or `releases` creates an immediate visual break in contrast and theme consistency.

### 1.6 Banner Clutter at Page Top
- In `FdrControlRoom.tsx` (lines 773–836), the page stacks:
  1. TopHeader bar.
  2. Offline / connection recovery banner (when applicable).
  3. Full-width Data Source & Polling Telemetry banner.
  4. Full-width Critical Alerts banner (when applicable).
- Before reaching actual operational data, up to 320px of vertical space is consumed by stacked banners.

---

## 2. Proposed Bento Grid Layout for the Command Center (Page 1)

The redesigned Command Center will adopt a **12-column responsive Bento Grid system** with fixed row rhythm and asymmetric tile sizing.

```
+---------------------------------------------------------------------------------------------------+
| Top Telemetry & Scope Bar (Slim, Integrated single row: Live State | Scope | Freshness | Actions) |
+---------------------------------------------------------------------------------------------------+
| [Tile A: Hero Liquidity Radar]                    | [Tile B: Threat Pulse]  | [Tile C: Gateways]  |
| col-span-12 lg:col-span-6 row-span-2              | col-span-6 lg:col-span-3| col-span-6 lg:col-3 |
| - ₹XX.XX Cr Total Capital Pledged                 | - Open Anomaly Count    | - SFMS Bank Gateway |
| - Active Instruments & Lien Protection %          | - High-Risk Escalations | - WASM OCR Engine   |
| - Circular/Arc Progress Ring of Lien Coverage     | - ELA Disparities       | - ELA Analyzer      |
+---------------------------------------------------+-------------------------+---------------------+
| [Tile D: Scrutiny Pipeline Conveyor]                                                              |
| col-span-12 lg:col-span-6                                                                         |
| - 4-stage interactive micro-stepper (Ingestion -> OCR -> Multi-Screen -> Adjudication)             |
+---------------------------------------------------------------------------------------------------+
| [Tile E: Prioritized Focus Desk]                  | [Tile F: Live Regulatory Audit Chronostream]  |
| col-span-12 lg:col-span-7                         | col-span-12 lg:col-span-5                     |
| - Ranked scrutiny targets (Risk Score >= 40)      | - Tamper-evident officer action ledger        |
| - Quick action drawer triggers                    | - Timestamped event cards with filter pills   |
+---------------------------------------------------------------------------------------------------+
```

### Tile Specifications:
1. **Tile A — Master Liquidity & Lien Protection Radar (`col-span-12 lg:col-span-6 row-span-2`)**:
   - **Hero Metric**: Total Pledged Capital (`₹XX,XX,XXX`) in oversized tabular numbers.
   - **Integrated Visual Radial**: SVG circular gauge showing the Bank-Lien Confirmation Rate (`83% Verified`), eliminating the need for a separate lien metric card.
   - **Sub-metrics Bar**: Total active instruments, joint AICTE lien endorsement count, and institutional coverage count.
2. **Tile B — Forensic Threat Pulse (`col-span-12 sm:col-span-6 lg:col-span-3`)**:
   - Active count of open risk findings requiring scrutiny officer adjudication.
   - Micro tag breakdown: *ELA Disparities*, *QR Amount Mismatch*, *Missing Renewal Evidence*.
   - Direct CTA pill: `Scrutinize Queue →`.
3. **Tile C — Banking Gateways & Service Status (`col-span-12 sm:col-span-6 lg:col-span-3`)**:
   - Compact 2x2 grid of operational indicators (Core Bank SFMS Gateway, Tesseract WASM Engine, ELA Matrix Heuristics, PostgreSQL Encrypted Ledger).
   - Live telemetry status badge (`LIVE` vs. `SANDBOX SEED`).
4. **Tile D — 4-Stage Scrutiny Conveyor (`col-span-12 lg:col-span-6`)**:
   - Horizontal pipeline stepper showing real-time document throughput:
     - `01 Ingestion & Hash`: File count & SHA-256 verification.
     - `02 OCR Extraction`: Yield percentage & character confidence.
     - `03 Forensic Screening`: Flagged anomaly count.
     - `04 Officer Adjudication`: Legally verified instruments.
5. **Tile E — Prioritized Scrutiny Focus Desk (`col-span-12 lg:col-span-7`)**:
   - Dense interactive list of the top 4 highest-risk FDR instruments.
   - Inline risk index score (`XX / 100`), bank name, amount, days to maturity, and one-click `Investigate ↗` trigger that opens the Forensic Workbench directly with that instrument loaded.
6. **Tile F — Regulatory Audit Chronostream (`col-span-12 lg:col-span-5`)**:
   - Compact live stream of recent scrutiny decisions, field corrections, and officer signoffs.
   - Filterable by `All`, `Corrections`, and `Verifications`.

---

## 3. Proposed Layout for the Forensic Workbench (Page 2)

The signature document investigation laboratory is reorganized into a **3-Zone Bento Workbench** that fits within a single widescreen viewport without vertical scrolling desynchronization.

```
+---------------------------------------------------------------------------------------------------+
| Workbench Header: Instrument Selector | Doc Selector | SHA-256 Hash | Quick Actions (Bank / NOC)  |
+---------------------------------------------------------------------------------------------------+
| ZONE 1: INGESTION VAULT   | ZONE 2: FORENSIC CANVAS STAGE            | ZONE 3: ADJUDICATION DECK  |
| (col-span-12 lg:col-3)    | (col-span-12 lg:col-6)                   | (col-span-12 lg:col-3)     |
|                           |                                          |                            |
| [Tile 1.1: Document Vault]| [Tile 2.1: Large Document Stage]         | [Tile 3.1: Extracted Fields|
| - Certificate Scans       | - PDF / Canvas renderer                  |   Matrix with inline edit] |
| - Bank Confirmation       | - Floating inspection overlay            | - FDR No, Bank, Amount     |
| - Tripartite Deeds        | - Zoom / Pan / 100% / Fit toolbar        | - Dates, Lien Endorsement  |
|                           | - Layer toggles:                         +----------------------------+
| [Tile 1.2: Dropzone]      |   * OCR Bounding Boxes                   | [Tile 3.2: Findings & Risk |
| - Compact Drag & Drop     |   * Stamp & Signature Anchors            |   Adjudication Desk]       |
| - File format & hash      |   * ELA Compression Heatmap              | - Anomaly list with        |
|                           |                                          |   severity chips & actions |
| [Tile 1.3: History]       | [Tile 2.2: Statutory Disclaimer Strip]   +----------------------------+
| - Past scrutiny decisions | - Mandatory legal guidance (Rule 14-B)   | [Tile 3.3: Execution Trace]|
|                           |                                          | - Stage duration in ms     |
+---------------------------------------------------------------------------------------------------+
```

### Ergonomic Enhancements:
- **Sticky Viewport Stage**: Center canvas stays locked in view while right-side adjudication controls are organized into tabbed/collapsible Bento cards instead of an infinite vertical stack.
- **Floating HUD (Heads-Up Display)**: Controls for zoom, pan, OCR bounding boxes, seal detection, and ELA heatmap reside in a floating glass pill docked to the bottom-center of the canvas.
- **Synchronized Evidence Highlighting**: Clicking an extracted field in Tile 3.1 highlights its corresponding bounding box on the Center Canvas (Tile 2.1).

---

## 4. Layout Recommendations for Other Views

### 4.1 Page 4: Maturity Radar & Master Register
- **Bento Horizon Ribbon**: Replace the 6 separate buttons with an asymmetrical 4-cell Bento Horizon:
  - `Cell 1 (Critical Focus)`: Matured & Overdue (<0D) + Critical (<30D) with urgent amber/red alert ring and capital at risk.
  - `Cell 2 (Upcoming Horizon)`: Warning (30–60D) & Planning (60–90D) with early monitoring status.
  - `Cell 3 (Lien & Evidence Gaps)`: Missing Renewal Evidence + Unconfirmed Liens count.
  - `Cell 4 (Queue Velocity)`: Total follow-up tasks & assigned officer distribution.
- **Unified Filter Toolbar**: Replace the 5 separate native `<select>` dropdowns with:
  - Single omni-search input.
  - Quick-filter status chips (`All`, `Critical`, `Missing Lien`, `Unassigned`).
  - Single "Advanced Filters" popover button for secondary filters (`Institution`, `Admin State`, `Verification State`), saving 80px of vertical space.
- **Contextual Inspection Drawer (`InstrumentQuickDetailDrawer.tsx`)**: Keep table scroll position intact by sliding out the detailed instrument inspection drawer from the right.

### 4.2 Instrument Lifecycle Explorer (`InstrumentLifecycleExplorer.tsx`)
- Migrate from white/light-grey cards to Sentinel Surface-1 (`#101A2B`) and Surface-2 (`#162238`).
- **Bento Structure**:
  - `Top Cell (12 cols)`: Instrument identity, joint holding details, and capital sum.
  - `Middle Left (6 cols)`: Financial terms, tenure breakdown, and interest yield.
  - `Middle Right (6 cols)`: Bank lien endorsement, SFMS verification state, and predecessor lineage.
  - `Bottom Cell (12 cols)`: Tabbed lifecycle workbench containing the chronological timeline, lineage DAG graph, attached legal instruments, and regulatory obligations.

### 4.3 Statutory Release Petitions (`ReleaseReadinessView.tsx`)
- Migrate styling to Sentinel palette.
- **Bento Structure**:
  - `Top Cell (12 cols)`: Mandatory AICTE Decision Authority Safeguard banner.
  - `Left Bento Column (4 cols)`: Queue of pending petitions with readiness score indicators (`Complete & Ready`, `Awaiting Decision`, `Blocked Dependency`, `Missing Evidence`).
  - `Right Bento Column (8 cols)`:
    - `Tile A`: Petition dossier summary & requested amount.
    - `Tile B`: 4-point statutory checklist matrix with interactive checkboxes.
    - `Tile C`: Regulatory officer signoff console with mandatory 2-officer authorization.

---

## 5. Component Reuse Plan

To ensure zero regression and 100% preservation of working features:

| Existing Component / Service | Responsibility | Bento Grid Strategy |
| :--- | :--- | :--- |
| `src/lib/fdr/service.ts` | Data queries, Server Actions, API routes | **Preserve 100% unmodified**. All data contracts remain identical. |
| `src/lib/fdr/riskEngine.ts` | Composite risk scoring, rule synthesis | **Preserve 100% unmodified**. Called for risk scores and findings. |
| `src/lib/fdr/lifecycleService.ts`| Evidence comparison, follow-up tasks | **Preserve 100% unmodified**. Provides triangulated matrix & tasks. |
| `src/lib/fdr/useFdrSync.ts` | Telemetry polling, WebSocket sync | **Preserve 100% unmodified**. Drives live data freshness & announcements. |
| `src/components/ui/StatusBadge.tsx` | Status pill badges | **Reuse directly** in all Bento cells. |
| `src/components/ui/DataTable.tsx` | Accessible ledger tables | **Reuse directly** inside Master Register and Radar tiles. |
| `src/components/ui/Toast.tsx` | Toast feedback notifications | **Reuse directly**. |
| `src/components/ui/ConfirmDialog.tsx`| Confirmation dialogs | **Reuse directly**. |
| `src/components/fdr/ForensicDocumentViewer.tsx`| Document canvas, zoom, ELA | **Reuse and dock** inside Center Stage Bento Tile. |
| `src/components/fdr/InstrumentQuickDetailDrawer.tsx`| Contextual slide-out drawer | **Reuse directly** for zero-context-loss scrutiny. |

### New Bento Primitives to Introduce:
1. `src/components/fdr/bento/BentoCard.tsx`:
   - Unified card wrapper with surface colors (`#101A2B`, `#162238`), 1px borders (`#1E2D4A`), hover highlights (`#273A5E`), optional title bar slot, action slot, and status pill slot.
2. `src/components/fdr/bento/BentoStatTile.tsx`:
   - Standardized metric tile with label, tabular value, icon/accent color, micro-trend, and bottom divider.

---

## 6. File-by-File Implementation Plan

### Phase 1: Audit & Architectural Specification (Current Phase)
- [x] Inspect existing `FdrControlRoom.tsx` and all tab views.
- [x] Analyze data sources, API contracts, responsive breakpoints, and styling.
- [x] Document layout problems and propose Bento Grid architectures.
- [x] Author `docs/ui-redesign-plan.md`.

### Phase 2: Bento Grid UI Primitives
- [ ] Create `src/components/fdr/bento/BentoCard.tsx`.
- [ ] Create `src/components/fdr/bento/BentoStatTile.tsx`.
- [ ] Add Bento grid CSS utilities in `src/app/globals.css` if necessary.

### Phase 3: Command Center Bento Grid Redesign
- [ ] Refactor `src/components/fdr/RegulatoryCommandCenter.tsx`:
  - Implement 12-column Bento Grid (Tiles A through F).
  - Embed SVG radial gauge for lien confirmation rate.
  - Streamline Prioritized Focus Desk and Audit Chronostream.
- [ ] In `src/app/fdr/FdrControlRoom.tsx`:
  - Consolidate telemetry and operational metrics to eliminate double banners.
  - Clean up query parameter tab routing.

### Phase 4: Forensic Workbench Bento Optimization
- [ ] Refactor `src/app/fdr/FdrForensicWorkbench.tsx`:
  - Adopt 3-Zone Bento layout (Vault, Stage, Adjudication).
  - Compact right-side controls into structured Bento tabs/cards.
- [ ] Enhance `src/components/fdr/ForensicDocumentViewer.tsx`:
  - Floating HUD toolbar for zoom/pan/layers.
  - Optimized viewport height constraints.

### Phase 5: Workflow Views Harmonization
- [ ] Refactor `src/components/fdr/MaturityRadarView.tsx`:
  - Implement 4-cell Bento Horizon Ribbon.
  - Replace 5 `<select>` dropdowns with compact popover filter bar.
- [ ] Refactor `src/components/fdr/InstrumentLifecycleExplorer.tsx`:
  - Migrate to Sentinel dark tokens (`#101A2B`, `#162238`).
  - Restructure into 3-tier Bento dossier.
- [ ] Refactor `src/components/fdr/ReleaseReadinessView.tsx`:
  - Migrate to Sentinel dark tokens.
  - Implement 2-column Bento queue + dossier checklist.

### Phase 6: Quality Verification & Regression Testing
- [ ] Run `npx tsc --noEmit` to verify strict TypeScript type safety.
- [ ] Run `npm test` to verify all 208 unit and integration tests pass.
- [ ] Run `npm run build` to confirm production static and server assets compile cleanly.

---

## 7. Recommended Implementation Order

To maintain stability and continuous verification, execute in the following sequential order:

```
[Phase 1: Audit & Plan] (Complete)
           │
           ▼
[Phase 2: Bento Primitives] ──> Create BentoCard & BentoStatTile
           │
           ▼
[Phase 3: Command Center] ───> Implement Bento Grid in RegulatoryCommandCenter & deduplicate ribbons
           │
           ▼
[Phase 4: Forensic Workbench] > 3-Zone Bento layout in FdrForensicWorkbench
           │
           ▼
[Phase 5: Workflow Views] ───> Harmonize MaturityRadar, LifecycleExplorer & ReleaseReadiness
           │
           ▼
[Phase 6: Full Verification] ─> tsc --noEmit (0 errors) + npm test (208/208 pass) + npm run build
```

*Note: In accordance with instructions for Phase 1, no application source code files have been modified in this phase.*
