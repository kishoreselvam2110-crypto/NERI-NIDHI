# FDR GUARDIAN AI — FRONTEND TECHNOLOGY STACK RECOMMENDATION

**Project:** Smart India Hackathon 2026 | Problem Statement: SIH26265  
**Document:** Technology Stack Strategy, Open-Source Evaluation & Freemium Infrastructure  
**Author:** Principal Frontend Architect & Senior Design Systems Engineer  
**Date:** November 14, 2026  
**Status:** Architecture Recommendation (Pre-Implementation Baseline)  

---

## 1. CURRENT STACK INVENTORY & ARCHITECTURAL BASELINE

The current FDR Guardian AI frontend repository relies on a lean set of core web technologies:

| Layer | Current Technology | Version | Evaluation & Status |
|---|---|---|---|
| **Framework** | Next.js (App Router) | `15.5.28` | **Keep.** Modern React 19 support, Turbopack, Server Actions, route handlers. |
| **UI Library** | React & React DOM | `19.1.0` | **Keep.** Concurrent rendering, `useActionState`, `useTransition`, Server Components. |
| **Language** | TypeScript | `^5.0.0` | **Keep.** Strict type safety across all DTOs and API contracts. |
| **CSS & Design Tokens** | Tailwind CSS v4 | `@tailwindcss/postcss ^4` | **Keep & Modernize.** Zero-runtime CSS, `@theme` token blocks, container queries. |
| **ORM & Database** | Prisma Client | `^6.19.3` | **Keep.** Type-safe PostgreSQL queries and statutory transactions. |
| **Database** | PostgreSQL | `15+` | **Keep.** Authoritative relational data persistence. |
| **Icon System** | Hand-rolled SVGs & Emojis | *Ad-hoc* | **REPLACE IMMEDIATELY.** Inconsistent stroke weights, visual clutter, emoji reliance. |
| **Data Tables** | Raw HTML `<table>` | *Ad-hoc* | **REPLACE IMMEDIATELY.** Duplicated pagination, sorting, and filter logic across files. |
| **Charts & Visualization** | CSS flex progress bar | *Ad-hoc* | **REPLACE IMMEDIATELY.** Zero real charting capability for institutional analytics. |
| **UI Primitives / Accessibility** | Custom unstyled divs | *Ad-hoc* | **ENHANCE WITH SHADCN/RADIX.** Incomplete ARIA dialogs, focus traps, and accessible popovers. |

---

## 2. RECOMMENDED FRONTEND TECHNOLOGY STACK

To transform FDR Guardian AI into a **premium government financial intelligence platform** without introducing licensing liabilities, vendor lock-in, or bloatware, we recommend a **100% Free and Open-Source Software (FOSS)** architecture centered around the modern Next.js ecosystem.

### Target Technology Matrix

```
┌────────────────────────────────────────────────────────────────────────────────────────┐
│                              FDR GUARDIAN AI TARGET STACK                              │
├──────────────────────────┬──────────────────────┬─────────────┬────────────────────────┤
│ Technology               │ Role in Architecture │ License     │ Cost / Tier            │
├──────────────────────────┼──────────────────────┼─────────────┼────────────────────────┤
│ Next.js 15.5 App Router  │ Full-Stack Framework │ MIT         │ 100% Free Open Source  │
│ React 19                 │ Core Component Model │ MIT         │ 100% Free Open Source  │
│ Tailwind CSS v4          │ Styling & Tokens     │ MIT         │ 100% Free Open Source  │
│ Lucide React             │ Universal Icon Suite │ ISC / MIT   │ 100% Free Open Source  │
│ shadcn/ui (Radix Primitives) Accessible UI Layer│ MIT         │ 100% Free Copy-Paste   │
│ @tanstack/react-table    │ Headless Data Tables │ MIT         │ 100% Free Open Source  │
│ Recharts                 │ Data Visualization   │ MIT         │ 100% Free Open Source  │
│ next/font (DM Sans)      │ Self-Hosted Fonts    │ SIL OFL 1.1 │ 100% Free Open Source  │
│ Prisma 6 + PostgreSQL    │ Relational Storage   │ Apache 2.0  │ 100% Free Open Source  │
└──────────────────────────┴──────────────────────┴─────────────┴────────────────────────┘
```

---

## 3. IN-DEPTH EVALUATION OF RECOMMENDED CANDIDATES

### 3.1 Lucide React (`lucide-react`)
- **Purpose:** Standardize all 150+ visual icons across navigation, table actions, document status, audit states, and search across the entire application.
- **License:** ISC / MIT (Completely free for commercial and government use).
- **Bundle Impact:** Extremely lightweight (~2KB per imported icon with full ES tree-shaking).
- **Why It Wins Over Alternatives:**
  - *Vs. FontAwesome:* FontAwesome requires paid "Pro" tiers for essential duotone/sharp icons and introduces heavy font files.
  - *Vs. Material Symbols:* Lucide provides cleaner, sharper 24px strokes with configurable `strokeWidth` (default 1.75–2.0), perfectly matching fintech and institutional software.
  - *Vs. Raw SVGs:* Eliminates over 600 lines of duplicated SVG markup in `Sidebar.tsx`, `TopHeader.tsx`, and `ForensicDocumentViewer.tsx`.
- **Adoption Recommendation:** **Standardize immediately as the sole icon package.**

### 3.2 shadcn/ui & Radix Primitives
- **Purpose:** Accessible headless primitives for Modals (`Dialog`), Drawers (`Sheet`), Tabs, Tooltips, Dropdown Menus, and Command Palettes.
- **License:** MIT.
- **Bundle Impact:** Zero runtime overhead beyond minimal unstyled Radix primitives. Code lives directly in `src/components/ui/` as standard React components styled with Tailwind CSS.
- **Why It Wins Over Alternatives:**
  - *Vs. MUI (Material UI) / Ant Design:* Traditional component libraries introduce heavy runtime CSS-in-JS engines, rigid opinionated styles, and breaking changes with React 19 Server Components.
  - *Vs. Hand-rolled Modals:* Eliminates modal stacking bugs, missing Escape key handlers, focus ring inconsistencies, and ARIA screen reader deficiencies currently present in `KeyboardShortcutsModal.tsx`, `NotificationDrawer.tsx`, and `ConfirmDialog.tsx`.
- **Adoption Recommendation:** **Adopt for accessible overlay components (Dialog, Drawer, Tooltip, DropdownMenu).**

### 3.3 TanStack Table (`@tanstack/react-table`)
- **Purpose:** Headless table state manager powering the Master FDR Register, Discrepancy Matrix, and Maturity Radar table.
- **License:** MIT.
- **Bundle Impact:** ~14KB minified, zero CSS dependencies.
- **Why It Wins Over Alternatives:**
  - *Vs. AG Grid / Syncfusion:* AG Grid Enterprise costs $1,200+ per developer/year and adds 300KB+ to bundle size. TanStack Table is 100% free, headless, and gives 100% control over Tailwind styling.
  - *Vs. Custom Table Logic:* Currently, `RegulatoryCommandCenter.tsx`, `MaturityRadarView.tsx`, and `DataTable.tsx` maintain three completely separate implementations of sorting, pagination, multi-field filtering, and row selection. TanStack Table consolidates this into a single reusable hook.
- **Adoption Recommendation:** **Adopt for complex multi-column sorting and filtering across all registers.**

### 3.4 Recharts (`recharts`)
- **Purpose:** Deliver institutional data visualization (Segmented Capital Donut Charts, 6-Horizon Maturity Area Charts, Monthly Rollover Bar Charts, and Bank Concentration Treemaps).
- **License:** MIT.
- **Bundle Impact:** ~45KB, pure SVG rendering, fully responsive via `ResponsiveContainer`.
- **Why It Wins Over Alternatives:**
  - *Vs. Chart.js:* Chart.js relies on HTML5 Canvas, which blurs on high-DPI retina displays, complicates dark-mode styling, and creates accessibility hurdles for screen readers. Recharts renders native SVG nodes inspectable in the DOM.
  - *Vs. D3.js:* D3 has an aggressive learning curve and directly mutates the DOM, frequently conflicting with React 19's virtual DOM reconciliation.
- **Adoption Recommendation:** **Adopt for Section A Fund Breakdown and Section B Horizon Radar.**

### 3.5 Native Font Bundling (`next/font/google`)
- **Purpose:** Self-host `DM Sans` (primary typography) and `JetBrains Mono` (tabular numbers and certificate hashes) at build time.
- **License:** SIL Open Font License 1.1.
- **Impact:** Zero external network latency; **100% air-gap compliance**.
- **Current Defect Resolved:** `src/app/layout.tsx` currently downloads DM Sans at runtime from `fonts.googleapis.com`. This violates strict government intranet deployment standards and causes layout shifts (CLS) on slow connections.
- **Adoption Recommendation:** **Implement immediately in `src/app/layout.tsx`.**

---

## 4. TECHNOLOGIES EXPLICITLY EVALUATED AND REJECTED

| Technology | Evaluated For | Decision | Justification |
|---|---|---|---|
| **AG Grid Enterprise** | Complex data grids | **REJECTED** | Prohibitive commercial license costs ($1,200/dev); massive bundle size; closed-source enterprise modules. |
| **Material UI (MUI)** | Full UI component library | **REJECTED** | Incompatible with Tailwind v4 `@theme` architecture; heavy emotion/styled-engine runtime overhead; non-fintech aesthetic. |
| **TanStack Query (React Query)** | Client-side server cache | **REJECTED FOR NOW** | Next.js App Router already provides native Server Components, `revalidatePath`, Server Actions, and router cache. Adding React Query for a 3-page dashboard introduces redundant state caching layers. |
| **Framer Motion (`framer-motion`)** | UI animations | **SELECTIVE / DEFERRED** | Tailwind CSS 4 transitions (`transition-all duration-200`) and CSS `@keyframes` are sufficient for 95% of dashboard micro-interactions without loading a 35KB animation library. |
| **Redux / Zustand** | Global state store | **REJECTED** | URL search parameters (`useSearchParams`, `router.replace`) combined with React context (`ThemeProvider`, `ToastProvider`) provide clean, shareable, bookmarkable state without global store complexity. |

---

## 5. PERSISTENCE ARCHITECTURE & FREEMIUM INFRASTRUCTURE

### 5.1 Strict Separation of Presentation vs. Data Authority
A critical principle of institutional engineering: **The frontend redesign must never degrade data integrity or replace server-side authoritative records with client-side localStorage mocks.**

```
┌────────────────────────────────────────────────────────────────────────┐
│                     AUTHORITATIVE DATA FLOW PIPELINE                   │
├────────────────────────────────────────────────────────────────────────┤
│                                                                        │
│   [ Client Browser ]                                                   │
│          │                                                             │
│          ▼ (Server Actions / Authenticated Fetch)                      │
│   [ Next.js Server Components ]                                        │
│          │                                                             │
│          ▼ (Statutory Access Control & Role Checks)                    │
│   [ Prisma ORM & Service Layer ]                                       │
│          │                                                             │
│          ▼ (ACID Transactional Ledger & SHA-256 Hashing)               │
│   [ PostgreSQL Database ] + [ Private Filesystem Storage Vault ]       │
│                                                                        │
└────────────────────────────────────────────────────────────────────────┘
```

- **PostgreSQL:** The single source of truth for all FDR instruments, institutional profiles, verification logs, and audit trails.
- **Private Storage:** Uploaded PDF and image certificates are stored strictly outside the web root (`private-storage/`) with SHA-256 integrity checks. The frontend streams them solely through authorized `/api/fdr/[fdrId]/documents/[documentId]/download` routes.
- **LocalStorage Usage Policy:** Strictly restricted to non-sensitive user display preferences:
  - `fdr-guardian-theme`: `"light"` | `"dark"`
  - `fdr-sidebar-collapsed`: `true` | `false`
  - Under no circumstances will FDR certificates, financial figures, or officer decisions be cached in browser storage.

### 5.2 Freemium Database & Cloud Hosting Strategy

For hackathon demonstration, staging, and prototype evaluation, cloud providers offer free/freemium tiers. However, each has specific constraints that must be handled gracefully:

| Provider / Tier | Tier Details | Free Quota | Critical Limitations | Mitigation Strategy |
|---|---|---|---|---|
| **Supabase Free Tier** | Managed PostgreSQL 15 | 500 MB DB storage, 1 GB file storage | **Inactivity Pause:** Projects pause automatically after 7 days of inactivity. | Automated database health check in service layer; local SQLite/Docker fallback when remote connection pauses. |
| **Neon.tech Free Tier** | Serverless PostgreSQL | 0.5 GB storage, auto-scaling compute | **Cold Starts:** Serverless compute sleeps after 5 minutes of idle time (~1.5s wake latency). | Cache warmers; connection pooling via PgBouncer. |
| **Vercel Hobby Tier** | Serverless Next.js Hosting | 100 GB bandwidth, Serverless functions | **Execution Timeouts:** 10s maximum execution limit on free tier serverless routes. | Heavy OCR parsing (Tesseract WASM) runs client-side in Web Workers or background jobs; API routes handle orchestration only. |
| **Railway / Render** | Containerized Web App | 512 MB RAM, free compute hours | **Compute limits:** May terminate if memory exceeds 512MB during heavy PDF rasterization. | PDF processing uses chunked streams (`pdf-lib`) rather than loading entire buffers into memory. |

> [!IMPORTANT]
> **Production Deployment Reality:**  
> While free-tier cloud services are excellent for SIH 2026 demonstrations and staging audits, permanent institutional deployment for AICTE requires **dedicated sovereign on-premise infrastructure or National Informatics Centre (NIC) cloud hosting** with automated WAL-E backups, database encryption at rest, and strict air-gapped network compliance.

---

## 6. TARGET CODE SPLITTING & PERFORMANCE BLUEPRINT

Currently, `FdrControlRoom.tsx` statically imports all sub-views, causing a heavy initial JavaScript bundle. The recommended refactoring adopts **Dynamic Code Splitting** with Next.js:

```tsx
// Target Architecture: src/app/fdr/FdrControlRoom.tsx
import dynamic from 'next/dynamic';
import { LoadingState } from '@/components/ui/LoadingState';

// 1. Eagerly load primary overview (Command Center)
import { RegulatoryCommandCenter } from '@/components/fdr/RegulatoryCommandCenter';

// 2. Lazily load heavy specialized scrutiny modules
const FdrForensicWorkbench = dynamic(
  () => import('./FdrForensicWorkbench').then((mod) => mod.FdrForensicWorkbench),
  { loading: () => <LoadingState message="Loading Forensic Inspection Workbench..." /> }
);

const MaturityRadarView = dynamic(
  () => import('@/components/fdr/MaturityRadarView').then((mod) => mod.MaturityRadarView),
  { loading: () => <LoadingState message="Loading Maturity Radar Ledger..." /> }
);

const InstrumentLifecycleExplorer = dynamic(
  () => import('@/components/fdr/InstrumentLifecycleExplorer').then((mod) => mod.InstrumentLifecycleExplorer),
  { loading: () => <LoadingState message="Loading Lineage & Replacement Graph..." /> }
);

const ReleaseReadinessView = dynamic(
  () => import('@/components/fdr/ReleaseReadinessView').then((mod) => mod.ReleaseReadinessView),
  { loading: () => <LoadingState message="Evaluating Statutory Release Checklist..." /> }
);

const EvidenceDiscrepancyWorkbench = dynamic(
  () => import('@/components/fdr/EvidenceDiscrepancyWorkbench').then((mod) => mod.EvidenceDiscrepancyWorkbench),
  { loading: () => <LoadingState message="Synthesizing 3-Way Evidence Matrix..." /> }
);
```

### Expected Performance Gains:
1. **Initial Page Load Reduction:** ~55% reduction in initial JavaScript execution time on `/fdr`.
2. **First Contentful Paint (FCP):** Decreases from ~1.8s to <0.8s on standard broadband.
3. **Memory Footprint:** Heavy PDF viewing canvases and OCR overlays load into memory only when the user explicitly clicks into the Forensic Workbench.

---

## 7. DEPENDENCY RECONCILIATION SUMMARY

### Dependencies to Add:
1. `lucide-react` (`^0.475.0` or latest) — Universal semantic icon system.
2. `@tanstack/react-table` (`^8.20.0`) — Headless table state for all master registers.
3. `recharts` (`^2.15.0`) — SVG charts for fund capacity, bank exposure, and maturity horizons.
4. `@radix-ui/react-dialog`, `@radix-ui/react-dropdown-menu`, `@radix-ui/react-tooltip` — Headless accessible primitives.

### Dependencies to Keep:
- `next`, `react`, `react-dom`, `tailwindcss`, `@tailwindcss/postcss`, `typescript`, `@prisma/client`, `prisma`.
- `tesseract.js`, `pdf-lib`, `pdf-parse`, `pngjs`, `jpeg-js`, `exifr`, `qrcode`, `jsqr`, `@zxing/library`.

### Dependencies to Avoid / Reject:
- `ag-grid-community` / `ag-grid-enterprise` (Rejected: heavy, proprietary).
- `material-ui` / `antd` (Rejected: incompatible with Tailwind v4 tokens).
- `framer-motion` (Deferred: CSS transitions are sufficient and zero-bundle).
