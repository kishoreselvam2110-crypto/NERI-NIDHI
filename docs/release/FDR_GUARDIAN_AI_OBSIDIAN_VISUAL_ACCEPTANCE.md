# FDR Guardian AI — Priority 1.4B Authenticated Obsidian Visual Acceptance & Interaction Review

**Project:** SIH 2026 — Problem Statement `SIH26265` (`FDR Guardian AI`)  
**Workspace:** `c:\Users\Kishore\OneDrive\Desktop\SIH 2026`  
**Branch:** `feature/fdr-ocr-ml` (`HEAD`: `7fb15d18455d6049382ac0e3337e8899b7ce98d9`)  
**Reviewed Application:** `http://localhost:3000` (Next.js `15.5.29` Turbopack)  
**Isolated Database Target:** `postgresql://127.0.0.1:5434/fdr_phase26_test?schema=public` (`fdr-phase26-postgres-v2` healthy; shared Supabase untouched)  
**Review Date:** 17 December 2026

---

## 1. Acceptance Verdict (Functional vs. Visual Design Separated)

| Gate | Status | Basis |
|---|---|---|
| **Functional & Connectivity Acceptance** | **PASSED (Empty-Ledger Scope)** | Authenticated administrator sign-in (`local.admin@fdr-guardian.test`, `role: admin`), `GET /api/auth/me` (`200`), `GET /api/fdr/sync` (`200`, `databaseVerified: true`), TopHeader `Database Connected`, `GET /api/fdr/releases` (`200`), `POST /api/auth/logout` (`200` + `401`), CSV export download, all 12 workspace tabs, modal dialogs, theme persistence, and 5-viewport layouts operated with `0` console errors and `0` uncaught page errors. Row-level table/workbench interactions with populated FDR data are **Blocked by Empty Data (`0` instruments)** and remain unverified. |
| **Visual-Design Acceptance** | **NOT ACCEPTED (OPEN ISSUE)** | Operator explicitly reported ongoing dissatisfaction with the dashboard's appearance—specifically citing **large white central content surfaces**—and live review identified empty-state text/control defects, duplicate/repetitive workspace layouts, double `<select>` carets, collapsed empty dropdown widths, and missing `role="dialog"` attributes on two modals. Functional test success is explicitly **not** treated as visual-design acceptance. |

---

## 2. Phase Completion Checklist (Phases A–G)

| Phase | Status | Verification Notes |
|---|---|---|
| **Phase A — Preserve Implementation** | **Completed** | Preserved commit `7fb15d18` (56 UI files); Docker `fdr-phase26-postgres-v2` (`Up`, healthy) and Next.js (`task-10109`) left running cleanly; `.env`, `.env.example`, schema, and migrations untouched. |
| **Phase B — Authenticated Session** | **Completed** | Operator updated local password on existing `local.admin@fdr-guardian.test` row (`0` new accounts) and signed in via `/login` in browser agent `4f2a2474`. Confirmed `/api/auth/me` HTTP `200`, `/api/fdr/sync` HTTP `200` (`databaseVerified: true`), and TopHeader `Database Connected`. |
| **Phase C — Screenshot Capture** | **Partial (In-Sandbox Only; Repo Export Blocked)** | Verified authenticated renders across all 15 targets inside active browser session `4f2a2474`; however, exporting PNGs out of protected `browser_sandbox` into `docs/release/screenshots/fdr-obsidian-acceptance/` is blocked without bypassing sandbox protections or capturing a new authenticated Playwright session. See Section 7. |
| **Phase D — Visual Quality Review** | **Completed (Design Rejected / Open Issues Logged)** | Evaluated all 12 workspaces, modals, overlays, and `/login` (with `0` FDR rows + `6` real audit events). Recorded both operator dissatisfaction regarding large white central surfaces and concrete component defects. See Sections 3 & 8. |
| **Phase E — Interaction Verification** | **Completed (Scope-Bounded)** | Tested navigation, active highlighting, telemetry modal + `Sync Now`, notifications, theme toggle/persistence, shortcuts `?`, `Ctrl+K` filtering, CSV export, Maturity Radar filters/reset, Register filters, Trust Guard/Lifecycle dialogs, sidebar collapse, and Logout -> `/login`. |
| **Phase F — Responsive Review** | **Completed** | Tested `1920×1080`, `1600×900`, `1366×768`, `768×1024`, and `390×844` across `/fdr?tab=overview`, `/register`, `/workbench`, `/audit`, and `/maturity`, plus mobile drawer toggle and desktop sidebar collapse. |
| **Phase G — Acceptance Report** | **Completed** | This document separates functional acceptance from visual-design acceptance and records all verified findings, defects, screenshot availability, and proposed refinements. |

---

## 3. Workspace-by-Workspace Visual & Functional Review (15 Targets)

All checks below ran under the authenticated `local.admin@fdr-guardian.test` session on `http://localhost:3000` at `1920×1080`:

| # | Route / Overlay | Verified Controls & State | Visual Assessment & Weaknesses | Status |
|---|---|---|---|---|
| **1** | **Command Center** (`/fdr?tab=overview`) | Verified statutory guidance banner, `Total AICTE Security Deposit Fund` (`₹0`, 4 breakdown cards), 4 KPI cards, `Priority Scrutiny & Action Queue`, `Multi-Stage Scrutiny Conveyor`, `Recent Operational Audit Trail` (`4` sliced rows from `6` DB audit logs), and `System Readiness & Gateways` (`PostgreSQL Vault: CONNECTED`, `Tesseract WASM OCR: ONLINE`, `ELA: OPERATIONAL`, `SFMS Gateway: NOT CONFIGURED`). | Visually structured card hierarchy and dark Obsidian surfaces inspected cleanly in host-verified `final_step_24.png`; however, with `0` instruments, zeroed ₹0 pillars appear sparse/repetitive vertically, and operator remains dissatisfied with central panel visual styling/white-surface risk in light preference. | **Functionally Verified; Visual Issues Open** |
| **2** | **Forensic Workbench** (`/fdr?tab=workbench`) | Switched cleanly across `Extracted Ledger`, `Forensic Evidence`, and `Scrutiny Timeline` tabs (`aria-selected` verified). `Bank Liaison Gateway` modal opened & closed (`Cancel`). `+ Ingest Scan` button enabled but no-op. | **4 Visual/UX Defects (`0` instruments):** (1) literal `"• () • IFSC:"` broken template text below toolbar; (2) empty `Instrument:` `<select>` with `0` options & no placeholder; (3) static placeholder `99%/97%/95%/94%/98% OCR` pills, `7.5% p.a.`, and `Member Secretary, AICTE` shown despite `0 scans in vault`; (4) Stage 02 timeline shows `"unmeasured% confidence yield."`. | **Functionally Verified; UX Defects Logged** |
| **3** | **FDR Register** (`/fdr?tab=register`) | TopHeader & sidebar active highlight verified; search box accepted & cleared `"TEST"`; 8-option dropdown (`All Statuses`..`Pending Verification`) & 5 filter pills (`Action Required (0)` etc.) toggled and reset cleanly; `0` table headers rendered (`empty state` replaces table). | Balanced card framing; empty table interactions (`sorting`, `row drawers`) cannot be exercised at `0` FDR rows. | **Functionally Verified (Empty State)** |
| **4** | **Documents** (`/fdr?tab=documents`) | Breadcrumb displays `Document Repository`, zero sidebar item highlighted active. | **Architectural/Visual Gap:** Page renders `Evidence Discrepancy Workbench` (`"No Fixed Deposit Instruments in Scope"`) verbatim instead of a dedicated Documents repository view. | **Misrouted / Fallback Rendering** |
| **5** | **Discrepancy Workbench** (`/fdr?tab=discrepancies`) | Sidebar `Discrepancy Workbench` highlighted; breadcrumb updated. | Identical empty-state block to `/fdr?tab=documents`; `0` controls inside `main` when `0` instruments exist. | **Functionally Verified (Empty State)** |
| **6** | **Trust Guard** (`/fdr?tab=trust-guard`) | `Composite Risk Index` (`0 / 100`), 3 metric cards, `Statutory Non-Prejudgment & Anti-Forgery Notice`, and `Unified Forensic Findings` (`0 Active`) rendered cleanly; `Bank Gateway Sandbox` modal opened & closed cleanly via `✕`. | Structured dashboard card layout; **a11y defect:** `External Bank Verification Gateway` overlay lacks `role="dialog"`. | **Functionally Verified; Minor A11y Gap** |
| **7** | **Verification & Audit** (`/fdr?tab=audit`) | Rendered **all `6` real persisted PostgreSQL audit rows** (`PROVISION_INITIAL_ADMINISTRATOR` on `17/12/2026`, `5` historical `REVIEWER_ASSIGNED` rows on `07/11/2026`–`14/11/2026`) cleanly inside `Regulatory Audit Trail Ledger`. | Clean spacing and readable timestamps; **0 search/filter/sort controls** (`mainInputs: 0`, `mainButtons: []`), and uses a flat card list rather than a filterable audit table. | **Verified Live DB Rows; Missing Controls** |
| **8** | **Reports** (`/fdr?tab=reports`) | Rendered `Statutory Regulatory Reports & Export Engine` (`Source: Live PostgreSQL`, `1,000 CSV / 200 PDF` bounds), Portfolio Digest (`0` records), and Maturity Escalation cards. Clicking `Download Digest (CSV)` downloaded `fdr-portfolio-digest-2026-12-17.csv` (`324 B`) and displayed confirmation toast. | Clean two-card layout; PDF/populated schedule content untested due to `0` instruments (`PDF` button enabled). | **CSV Export Verified; Populated Pending** |
| **9** | **Maturity Radar** (`/fdr?tab=maturity`) | Verified 6 horizon selector tiles (`Expired`..`Beyond 180d`), distribution bar, Follow-Up Queue (`0 Active Tasks`), search input, and 6 `<select>` filters. Tile click set `aria-pressed="true"`, revealed `Reset Filters`, synced horizon `<select>`, and `Reset Filters` cleared all filters cleanly. | **Visual Defect:** All 6 `<select>` dropdowns display **double carets** (native browser `▼` + custom chevron `⌄`). Tile titles look crisp at `1920×1080`, wrap on `Beyond 180d` at `1366×768`. | **Functionally Verified; Select Caret Bug** |
| **10** | **Lifecycle Explorer** (`/fdr?tab=lifecycle`) | Verified `+ Upload Document` modal (`Ingest Document into Private Storage Vault`, upload button disabled without file, closed via `Cancel`) and `Forensic Workbench` navigation trigger. | **2 Defects:** Empty `<select>` collapses to a tiny `43.51px × 33.59px` square with no placeholder; `Forensic Workbench` button navigates to empty query `/fdr?tab=workbench&fdrId=`. Upload modal lacks `role="dialog"`. | **Partially Working; Selector Bug** |
| **11** | **Renewals** (`/fdr?tab=renewals`) | Sidebar `Renewal Queue` highlighted; `0 Certificates Requiring Renewal` badge displayed. | **Repetitive Composition:** Reuses identical 4 top KPI cards and identical `"No ledger instruments match this view"` empty container as FDR Register, with `0` desk controls. | **Functionally Verified; Repetitive Layout** |
| **12** | **Releases** (`/fdr?tab=releases`) | Confirmed authenticated `GET /api/fdr/releases` returned **HTTP `200`** (zero `401` errors); rendered `Statutory Decision Authority Safeguard` banner and `"No active security deposit release petitions currently on file."` | Good empty state; reuses identical 4 top KPI cards and uses raw OS emojis (`🛡️` / `📄`) instead of Lucide icons. | **Functionally Verified (Authenticated 200)** |
| **13** | **System Telemetry Modal** | Opened from TopHeader `Database Connected` pill; showed `PostgreSQL Database Repository: CONNECTED`, `RBI / SFMS Core Banking Gateway: STANDBY (UNCONFIGURED)`, `Polling State: 30s Interval (Active)`, `Data Environment: PostgreSQL Live Schema`. Clicking `Sync Now` triggered `GET /api/fdr/sync` (`200`) and updated timestamp (`9:47:47 pm` -> `9:48:11 pm`). Closed cleanly. | Clean contrast, backdrop blur, and concise status separation. | **Working and Verified** |
| **14** | **Global Command Palette** | Opened via `Control+k` (`openedViaShortcut = true`); displayed 12 navigation items; filtered accurately for `"maturity"` (`2` items) and `"audit"` (`1` item); cleared cleanly back to `12` items and closed on `Escape`. | Sharp overlay card framing, shortcut badges (`1`–`5`), high contrast. | **Working and Verified** |
| **15** | **Login Page** (`/login`) | Accessed after clicking `Sign Out` (`POST /api/auth/logout` HTTP `200`, subsequent `GET /api/auth/me` HTTP `401`). Rendered `"Regulatory & Institutional Sign In"` at `1920×1080` (`html.dark` active) cleanly. | Clean, centered dark card; `latest_screenshot` withheld by host on sensitive `/login` page. | **Working and Verified** |

---

## 4. Interaction Verification Summary (Phase E)

| Interaction | Classification | Verified Evidence |
|---|---|---|
| Sidebar navigation & active highlighting | **Working and Verified** | Navigated all workspace tabs (`Command Center` through `Release Petitions`); active highlight tracked target correctly (except `/fdr?tab=documents`, which has no sidebar link). |
| Sidebar Collapse / Expand (`272px` ↔ `72px`) | **Partially Working** | Width toggled `272px` -> `72px` -> `272px`; however, dev-mode Next.js `N` badge at bottom-left overlapped the `Expand sidebar` button center (`ELEMENT_OCCLUDED`), requiring clicking its top-right corner. |
| Global search & `Ctrl+K` palette | **Working and Verified** | Shortcut opened palette, live substring filtering worked (`maturity`, `audit`), `Escape` dismissed cleanly. |
| Theme toggle (`Switch to Light/Dark Mode`) & persistence | **Working and Verified** | Removed/restored `.dark` on `<html>`; `dark` persisted across `page.reload()`. *(Note: Light mode retains white central panels, directly linked to the operator's unresolved visual complaint.)* |
| Notification drawer | **Working and Verified** | Bell button (`0 unread`) opened `Regulatory Alerts & Notices` (`0 Active` / `All Notices Resolved`) and closed cleanly. |
| Keyboard shortcuts modal (`?`) | **Working and Verified** | Opened `Regulatory Console Keyboard Shortcuts` dialog (`NAVIGATION`, `OPERATIONS`, `MODALS`) and closed via `Escape`. |
| Register search, dropdown & filter pills | **Working and Verified** | Search input (`TEST`), 8-option dropdown sync, and 5 filter pills (`Action Required (0)` ↔ `All (0)`) updated state cleanly. |
| Maturity Radar horizon tiles, search, dropdowns & Reset Filters | **Working and Verified** | Clicking `Expired (≤ 0d)` toggled `aria-pressed="true"`, synced dropdown, showed `Reset Filters`, and cleared `"HDFC"` + dropdown selection on reset. |
| Forensic Workbench tab switching | **Working and Verified** | Switched cleanly across `Extracted Ledger`, `Forensic Evidence`, and `Scrutiny Timeline` (`aria-selected="true"`). |
| Reports CSV export | **Working and Verified** | `Download Digest (CSV)` downloaded `fdr-portfolio-digest-2026-12-17.csv` (`324 B`) and displayed toast. |
| Reports PDF export & populated schedules | **Blocked by Empty Data** | PDF buttons are enabled (`disabled=false`) but populated rendering was not verified with `0` instruments. |
| Table sorting (`FDR Register`, `Maturity Radar`, `Verification & Audit`) | **Not Implemented / Blocked by Empty Data** | At `0` instruments, `FDR Register` omits `<table/>` (`tableCount=0`, `thCount=0`); `Verification & Audit` renders `6` rows in a list with `0` sort/filter controls. |
| Instrument quick-detail drawers, discrepancy cells, OCR canvas boxes, renewal/release transitions | **Blocked by Empty Data** | Local PostgreSQL contains `0` `fdr_instruments`, `0` `fdr_documents`, and `0` `release_requests`. |
| System Telemetry modal & manual `Sync Now` | **Working and Verified** | Modal opened/closed; `Sync Now` executed `/api/fdr/sync` (`200`) and refreshed snapshot time. |
| Dialog accessibility & `+ Ingest Scan` empty state | **Partially Working** | Trust Guard (`Bank Gateway Sandbox`) and Lifecycle (`+ Upload Document`) modals opened/closed visually but lack `role="dialog"`; Forensic Workbench `+ Ingest Scan` is clickable yet no-op with `0` instruments. |
| Logout (`Sign Out`) | **Working and Verified** | `POST /api/auth/logout` returned HTTP `200`, redirected to `/login`, and revoked session (`GET /api/auth/me` returned HTTP `401`). |

---

## 5. Responsive Viewport Findings (Phase F)

Checked across `/fdr?tab=overview`, `/fdr?tab=register`, `/fdr?tab=workbench`, `/fdr?tab=audit` (6 live rows), and `/fdr?tab=maturity`:

| Viewport | Overflow Status (`htmlW` / `mainW`) | Layout & Readability Findings |
|---|---|---|
| **`1920×1080`** | Pass (`1914.4`–`1920px <= 1920`) | Single-row TopHeader (`64px`), `272px` sidebar, crisp spacing across all columns. |
| **`1600×900`** | Pass (`1594.4`–`1600px <= 1600`) | Single-row TopHeader (`64px`), zero crowding; multi-section views scroll cleanly. |
| **`1366×768`** | Pass with minor subpixel delta (`1360.8`–`1366.4px`) | `+0.4px` subpixel width reported on `register`/`audit` (no visible horizontal scrollbar or clipping). Sidebar nav requires internal scroll to reach `FDR Trust Guard` and `Alerts & Escalations`; `BEYOND 180D (> 180D)` horizon tile header wraps to 2 lines. |
| **`768×1024`** | Pass (`762.4`–`768px <= 768`) | Desktop sidebar hides (`asideVisible: false`); `"Open navigation menu"` hamburger opens/closes mobile drawer cleanly. Breadcrumb collapses (`crumbW: 0` showing `/`) and subtitle truncates with ellipsis. |
| **`390×844`** | Pass (`384.8px <= 390`) | Zero horizontal overflow (`mainW = 384.8px`); mobile drawer opens & closes cleanly; `Search`, `Database Connected`, and `?` hide on mobile; breadcrumb truncates (`"FDR C / Co..."`) and subheader action buttons wrap cleanly onto row 2. |

---

## 6. Console Errors, Hydration Warnings & Browser Logs

- **ConsoleErrors / Uncaught `pageerror`:** **`0` ConsoleErrors** and **`0` uncaught `pageerror` exceptions** observed in browser HUD across authenticated verification (`overview`, all `12` tabs, modals, theme toggle, responsive viewports, and `logout -> /login`). *(Note: Unauthenticated `/fdr?tab=releases` would log 401 if visited unauthenticated; once authenticated, `/api/fdr/releases` returned HTTP `200` cleanly.)*
- **Network Abort Notes (`ERR_ABORTED`):** Next.js client navigation prefetches (`_rsc=...`) logged `net::ERR_ABORTED` during rapid route transitions without impacting rendered views or state.
- **Hydration Warning Audit Limitation:** The sandboxed `webview_browser` runtime disables `page.evaluate`, `page.on('console')`, and `getComputedStyle` introspection; therefore non-fatal React `console.warn` messages could not be programmatically captured inside `4f2a2474`, though no React hydration error overlays occurred.

---

## 7. Visual Evidence Inventory & Screenshot Export Limitation

1. **Repository Target Folder (`docs/release/screenshots/fdr-obsidian-acceptance/`):**
   - **Currently contains `0` PNG files** (the temporary empty folder was removed cleanly so no misleading empty placeholder directory remains in Git). No screenshot files were fabricated.
2. **Browser Sandbox Evidence (`4f2a2474`):**
   - During the live authenticated session, the browser agent reported saving viewport screenshots for the visited tabs and responsive checks inside its isolated sandbox (`4f2a2474-92f7-44a5-bcb2-14ff3fae88c/browser_sandbox/screenshots/step_24_shot_1_...png` through `step_138_shot_1_15_login_page.png`).
   - **Access Control & Technical Limits Observed:**
     - `4f2a2474/browser_sandbox/` is enforced as a protected boundary (`Permission denied` to parent tools) and cannot be copied into `docs/release/`.
     - Host-verified `BROWSER_HOST_FACTS` surfaced `latest_screenshot` `final_step_24.png` (directly inspected by the parent reviewer for **#1 Command Center**, showing genuine `Database Connected`, `admin`, `PostgreSQL Vault: CONNECTED`, and Obsidian styling). Subsequent resumed `final_step_*.png` virtual paths (`34`, `50`, `58`, `83`, `103`) returned `file does not exist` for `read_file`, and `/login` (`final_step_138`) was withheld by host policy (`sensitive page`).
     - The built-in `webview_browser` runtime also does not support `fullPage: true` captures.
3. **Project-Local Playwright (`@playwright/test ^1.65.2`) Investigation:**
   - `@playwright/test ^1.65.2` is installed in `package.json` (`devDependencies`), and was used without modifying dependencies during Priority 1.4A to capture `15` *unauthenticated* screenshots (`phase_14a_screenshots/after/`).
   - Capturing *authenticated* `fullPage: true` PNGs into `docs/release/screenshots/fdr-obsidian-acceptance/` via Playwright would require either signing into an interactive Playwright Chrome window (`headless: false`) with a user-entered password or staging credentials, because reading/exporting `4f2a2474`'s `httpOnly` cookie or provisioning a second account would violate Phase A/B and security boundaries.

---

## 8. Outstanding Visual-Design Issue & Specific Proposed Refinements

### Primary Design Issue Held Open

- **Unresolved Dissatisfaction With Dashboard Appearance / Large White Central Surfaces:** Although dark-first Obsidian tokens (`#080E1B` / `#101A2B`) are active by default on clean browsers (`isDarkClass: true`), the user remains unsatisfied with the visual presentation—specifically highlighting large white central content surfaces (which remain active whenever `light` theme is selected or cached in `localStorage['fdr-guardian-theme']`, alongside sparse/flat empty-state blocks across multiple tabs). **This design issue stays OPEN pending explicit design direction from the operator.**

### Concrete Refinements Identified During Live Review

1. **Address White Surface / Theme Consistency (Design Direction Required):** Determine whether Light Mode should replace pure white (`#FFFFFF`) central register/metric containers with tinted slate/stone surfaces—or whether the regulatory Control Room should standardize exclusively on dark Obsidian surfaces (`#080E1B` / `#101A2B`).
2. **Fix Forensic Workbench Empty-State Placeholders (`src/app/fdr/FdrForensicWorkbench.tsx`, `MetadataFieldRow.tsx`):**
   - Hide or gate the `"• () • IFSC:"` metadata subtitle when `selectedInst` is undefined.
   - Add an explicit placeholder option (`"No registered FDR instruments"`) in the `Instrument:` `<select>` and disable `+ Ingest Scan` with a clear tooltip when `instruments.length === 0`.
   - Remove hardcoded fallback `99%`–`94% OCR`, `7.5% p.a.`, and `Member Secretary, AICTE` text when `0` scans/instruments exist; replace Stage 02 `"unmeasured% confidence yield."` with `"Awaiting document scan ingestion."`.
3. **Implement or Consolidate `/fdr?tab=documents` (`src/app/fdr/FdrControlRoom.tsx`):** Build a dedicated Document Vault index view for `?tab=documents` (and link or surface it in navigation) rather than silently falling back to `Evidence Discrepancy Workbench`.
4. **Eliminate Double `<select>` Carets in Maturity Radar (`src/components/ui/Select.tsx` / `MaturityRadarView.tsx`):** Add `appearance-none` (Tailwind) on `<select>` so the native browser arrow does not double up with the custom chevron icon; allow single-line heading on `Beyond 180d` at `1366×768`.
5. **Fix Empty `<select>` Width in Lifecycle Explorer (`src/components/fdr/InstrumentLifecycleExplorer.tsx`):** Add a minimum width (`min-w-[260px]`) and disabled placeholder `<option>` when `instruments.length === 0`, and guard the `Forensic Workbench` CTA when `selectedFdrId === ""`.
6. **Differentiate `Renewals` vs. `FDR Register` & Add Controls to `Verification & Audit`:** Give `Renewal Queue` dedicated renewal-pipeline context instead of copying `FDR Register`'s empty box, and add actor/action/date filtering and sorting to `Verification & Audit`.
7. **Accessibility & Visual Polish:** Add `role="dialog"` and `aria-modal="true"` to Trust Guard's Bank Gateway modal and Lifecycle's Upload modal; replace raw OS emojis (`🛡️` / `📄`) in `ReleaseReadinessView.tsx` with Lucide icons; adjust collapsed sidebar bottom spacing so Next.js DevTools `N` badge does not cover the expand button in dev mode.
