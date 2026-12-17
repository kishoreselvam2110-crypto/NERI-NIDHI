# FDR Guardian AI — Priority 1.4A Obsidian UI Redesign Report

**Project:** SIH 2026 — Problem Statement `SIH26265` (`FDR Guardian AI`)  
**Workspace:** `c:\Users\Kishore\OneDrive\Desktop\SIH 2026`  
**Branch:** `feature/fdr-ocr-ml`  
**Framework / Runtime:** Next.js `15.5.29` (React `19`), Tailwind CSS v4, Prisma `7.10.1`  
**Target Local Database (Runtime Server):** `postgresql://127.0.0.1:5434/fdr_phase26_test?schema=public` (isolated Docker PostgreSQL; shared Supabase untouched)  
**Design System Identity:** **OBSIDIAN — REGULATORY INTELLIGENCE**

---

## 1. Executive Summary

Priority 1.4A replaced the previous mixed dark-navigation / bright-white-panel dashboard styling with a unified, dark-first **Obsidian Regulatory Intelligence** design system while preserving all domain rules, Role-Based Access Control (RBAC), tenant isolation boundaries, CSP nonce protections, forensic disclaimers, and existing light/dark theme toggle support.

Key outcomes verified after the final UI edits:

- **Default Dark-First Theme:** `<html className="dark ...">` + CSP-nonce inline initializer in `src/app/layout.tsx` and `ThemeProvider` (`src/components/ui/ThemeProvider.tsx`) default to `dark` unless `localStorage['fdr-guardian-theme'] === 'light'`.
- **Zero Large Light Panels Across All Inspected Routes:** Automated Playwright DOM inspection across all `15` captured routes confirmed `isDarkClass: true`, canvas background `rgb(8, 14, 27)` (`#080E1B`), and `lightPanels: 0` (down from `6–19` bright panels >= `120x48` px on every `/fdr` route before the redesign).
- **Responsive Integrity & Zero Page Errors:** All `15` desktop routes (`1920x1080`) and `12` responsive checks (`1600x900`, `1366x768`, `768x1024`, `390x844`) reported `overflowX: false` and `totalPageErrors: 0`.
- **Quality Gates:**
  - `npm run test:unit`: **358 passed, 0 failed, 0 skipped** (`78` suites).
  - `npm run lint`: **0 errors** (`194` pre-existing warnings).
  - `npx tsc --noEmit`: **0 errors in application UI/runtime modules** (exited `1` solely due to `17` pre-existing deferred Prisma 7 migration test errors in `e2e/fdr.spec.ts`, `src/lib/fdr/__tests__/stage2dPostgresRuntime.test.ts`, and `src/lib/fdr/__tests__/supabasePostgresIntegration.test.ts`).
  - `npm run build`: **Exited 0** (`Compiled successfully`, all routes built cleanly with an isolated offline `DATABASE_URL` placeholder).

---

## 2. Obsidian Design Tokens & Typography

Defined in `src/app/globals.css` (`:root` and `.dark` token blocks) and applied consistently via semantic surface utilities and component dark variants:

| Token / Role | Obsidian Hex | RGB / Usage |
|---|---|---|
| Application Canvas | `#080E1B` | `rgb(8, 14, 27)` — root body / viewport background |
| Shell Sidebar & Header | `#0D1728` | `272px` / `72px` sidebar chrome, sticky header, table headers |
| Primary Card Surface | `#101A2B` | Metric cards, register panels, modals, inspector panes |
| Raised Hover / Selected Surface | `#142136` | Hover rows, active navigation items, elevated banners |
| Inset Input / Empty Surface | `#0B1423` | Search/filter inputs, inset table shells, code/empty states |
| Borders & Hairlines | `#26364C` / `#324763` | Primary crisp borders and strong hover/focus dividers |
| Text Hierarchy | `#F0F5FF` / `#A5B5CA` / `#91A4BE` | Primary headings/values, secondary body copy, muted metadata |
| Primary CTA & Link Accent | `#2F68E8` / `#4178F6` / `#538BFF` | Buttons, active focus rings, interactive ledger identifiers |
| Intelligence & Semantic Status | `#23B8C8`, `#36C995`, `#E8B45A`, `#E87982`, `#B59AFF` | Cyan telemetry, verified emerald, amber review, rose danger, analytical violet |

### Typography Modernization

- Primary headings, card labels, navigation titles, badges, filters, and buttons use **`DM Sans`** (`--font-sans`), with `tabular-nums` applied to INR principal figures, counters, and maturity day metrics for aligned column readability.
- **`JetBrains Mono`** (`font-mono`) is reserved for technical identifiers (FDR certificate numbers, IFSC codes, SHA-256 digests, audit hashes, and telemetry codes).
- Sidebar navigation item width (`272px` expanded / `72px` collapsed) was preserved while stripping redundant right-aligned category badge pills in `Sidebar.tsx`, resolving truncation on labels such as `Forensic Workbench` and `Discrepancy Workbench`.

---

## 3. Complete Inventory of Modified Files (56 Files)

All Priority 1.4A source edits (`56` tracked UI/styling files in `git diff --name-only`) were strictly scoped to UI styling, theme initialization, and layout consistency (`src/app/**` and `src/components/**`), leaving Prisma schema, SQL migrations, `.env`, auth/RBAC helpers, and API contracts unchanged:

- **Theme Core & Entry Pages (5):**
  `src/app/globals.css`, `src/app/layout.tsx`, `src/app/login/page.tsx`, `src/components/ui/ThemeProvider.tsx`, `src/app/admin/dashboard/page.tsx`
- **Shell & Global Overlays (6):**
  `src/components/shell/AppShell.tsx`, `src/components/shell/Sidebar.tsx`, `src/components/shell/TopHeader.tsx`, `src/components/shell/NotificationDrawer.tsx`, `src/components/shell/GlobalSearchModal.tsx`, `src/components/shell/KeyboardShortcutsModal.tsx`
- **Core UI Primitives (25, excluding `ThemeProvider.tsx` listed above; 26 files modified under `src/components/ui/`):**
  `Badge.tsx`, `Breadcrumb.tsx`, `Button.tsx`, `Card.tsx`, `ConfirmDialog.tsx`, `DataTable.tsx`, `Dialog.tsx`, `Drawer.tsx`, `Dropdown.tsx`, `EmptyState.tsx`, `ErrorState.tsx`, `IconButton.tsx`, `Input.tsx`, `LoadingSkeleton.tsx`, `LoadingState.tsx`, `MetricCard.tsx`, `SearchInput.tsx`, `Select.tsx`, `StatusBadge.tsx`, `StatusIndicator.tsx`, `Table.tsx`, `Tabs.tsx`, `Toast.tsx`, `Tooltip.tsx`, `icons.tsx`
- **Control Room & FDR Domain Workspaces (17):**
  `src/app/fdr/FdrControlRoom.tsx`, `src/app/fdr/FdrForensicWorkbench.tsx`, `src/components/fdr/RegulatoryCommandCenter.tsx`, `src/components/fdr/MaturityRadarView.tsx`, `src/components/fdr/EvidenceDiscrepancyWorkbench.tsx`, `src/components/fdr/ForensicDocumentViewer.tsx`, `src/components/fdr/InstrumentLifecycleExplorer.tsx`, `src/components/fdr/InstrumentQuickDetailDrawer.tsx`, `src/components/fdr/NotificationCenter.tsx`, `src/components/fdr/ReleaseReadinessView.tsx`, `src/components/fdr/SyncStatusIndicator.tsx`, `src/components/fdr/workbench/ForensicEvidenceCard.tsx`, `src/components/fdr/workbench/MetadataFieldRow.tsx`, `src/components/fdr/bento/BentoCard.tsx`, `src/components/fdr/bento/BentoStatTile.tsx`, `src/components/fdr/bento/CategoryFolderCard.tsx`, `src/components/fdr/bento/PortfolioCapacityMeter.tsx`
- **Administrative Console & Shared Legacy Components (3):**
  `src/app/admin/dashboard/DashboardClient.tsx`, `src/components/Header.tsx`, `src/components/StatusCard.tsx`

---

## 4. Before vs. After Visual & DOM Audit (Playwright)

Screenshots and JSON audit summaries were captured against the live Next.js development server (`http://localhost:3000`, Turbopack, backed by local isolated PostgreSQL `127.0.0.1:5434/fdr_phase26_test?schema=public`):

- **Before Artifacts:** `phase_14a_screenshots/before/summary.json` and `00_login.png` – `13_documents.png`
- **After Artifacts:** `phase_14a_screenshots/after/summary.json` and `00_login.png` – `17_light_mode_check.png`

| Route | Before (`isDarkClass`, Canvas, Light Panels >=120x48) | After (`isDarkClass`, Canvas, Light Panels >=120x48) | Horizontal Overflow | Page Errors |
|---|---|---|---|---|
| `/login` | `false`, `rgb(248, 250, 252)`, `0` | `true`, `rgb(8, 14, 27)`, `0` | `false` | `0` |
| `/fdr?tab=overview` | `false`, `rgb(248, 250, 252)`, `15` | `true`, `rgb(8, 14, 27)`, `0` | `false` | `0` |
| `/fdr?tab=workbench` | `false`, `rgb(248, 250, 252)`, `19` | `true`, `rgb(8, 14, 27)`, `0` | `false` | `0` |
| `/fdr?tab=register` | `false`, `rgb(248, 250, 252)`, `11` | `true`, `rgb(8, 14, 27)`, `0` | `false` | `0` |
| `/fdr?tab=discrepancies` | `false`, `rgb(248, 250, 252)`, `6` | `true`, `rgb(8, 14, 27)`, `0` | `false` | `0` |
| `/fdr?tab=audit` | `false`, `rgb(248, 250, 252)`, `7` | `true`, `rgb(8, 14, 27)`, `0` | `false` | `0` |
| `/fdr?tab=reports` | `false`, `rgb(248, 250, 252)`, `6` | `true`, `rgb(8, 14, 27)`, `0` | `false` | `0` |
| `/fdr?tab=maturity` | `false`, `rgb(248, 250, 252)`, `9` | `true`, `rgb(8, 14, 27)`, `0` | `false` | `0` |
| `/fdr?tab=lifecycle` | `false`, `rgb(248, 250, 252)`, `7` | `true`, `rgb(8, 14, 27)`, `0` | `false` | `0` |
| `/fdr?tab=releases` | `false`, `rgb(248, 250, 252)`, `10` | `true`, `rgb(8, 14, 27)`, `0` | `false` | `0` |
| `/fdr?tab=renewals` | `false`, `rgb(248, 250, 252)`, `11` | `true`, `rgb(8, 14, 27)`, `0` | `false` | `0` |
| `/fdr?tab=trust-guard` | `false`, `rgb(248, 250, 252)`, `12` | `true`, `rgb(8, 14, 27)`, `0` | `false` | `0` |
| `/fdr?tab=alerts` | `false`, `rgb(248, 250, 252)`, `11` | `true`, `rgb(8, 14, 27)`, `0` | `false` | `0` |
| `/fdr?tab=documents` | `false`, `rgb(248, 250, 252)`, `6` | `true`, `rgb(8, 14, 27)`, `0` | `false` | `0` |
| `/admin/dashboard` | Not in baseline | `true`, `rgb(8, 14, 27)`, `0` | `false` | `0` |

### Responsive & Interactive Verification

- **Viewports Tested (`overflowRoutes: []`):** `1920x1080`, `1600x900`, `1366x768`, `768x1024` (tablet drawer layout), and `390x844` (mobile layout) across `/fdr?tab=register`, `/fdr?tab=overview`, and `/login` — zero horizontal overflow on all checks (`scrollWidth === innerWidth`).
- **Global Command Palette (`Ctrl+K`):** Opened cleanly (`passed: true`) with dark Obsidian framing and full workspace navigation results (`16_command_palette.png`).
- **Theme Switcher (`ThemeProvider`):** Started with `initialDark: true`, toggled cleanly to light mode (`toggledLight: true`, verified in `17_light_mode_check.png`), and restored `dark` default (`restoredDark: true`).
- **Console Errors Note:** Total `newPageErrors: 0` across all 15 routes; `1` expected HTTP `401 (Unauthorized)` browser console resource message occurred when unauthenticated `ReleaseReadinessView` queried `/api/fdr/releases` (confirming fail-closed API protection).

---

## 5. Preserved Contracts & Verification Scope Notes

- **Regulatory & Forensic Invariants Preserved:** All `Rule 14-B`, `EXPERIMENTAL`, `Not proof of forgery`, `SANDBOX SIMULATION`, `OFF-SITE VAULT`, `PHYSICAL_FILE_MISSING`, `/api/fdr/reports/export` scoping, and `System Telemetry & Gateway Connectivity` honest readiness states remain intact and verified by `npm run test:unit` (`358/358`).
- **Unauthenticated vs. Authenticated Dataset Coverage:** Live Playwright browser verification exercised `/login`, `/admin/dashboard`, and all `/fdr` routes against the running local PostgreSQL database (`127.0.0.1:5434/fdr_phase26_test?schema=public`) in unauthenticated status (displaying truthful `"Authentication Required"` and zero-record fail-closed states without synthetic fallback). Populated data-table rows, drawers, and modal styles were verified in source/Tailwind classes, unit suites, TypeScript compilation, and production bundle compilation, though not runtime-populated with synthetic FDR records during this visual audit to preserve database hygiene.
- **Unchanged Legacy Demo Wizard:** `src/components/ApplicationWizard.tsx` is unreferenced in active app routes (`0` imports in `src/app/**` and `src/components/**`) and was left unmodified.
