# FDR Guardian AI — Priority 1.4D Acceptance Report
## Authenticated Obsidian Acceptance & Document Vault Integration Verification

**Project:** FDR Guardian AI (`SIH 2026` — Problem Statement `SIH26265`)  
**Workspace:** `c:\Users\Kishore\OneDrive\Desktop\SIH 2026`  
**Git Branch / Base HEAD:** `feature/fdr-ocr-ml` @ `fc4df3b`  
**Application URL:** `http://localhost:3000` (Next.js `15.5.29` / React `19.1.0`)  
**Isolated Database Target:** `127.0.0.1:5434/fdr_phase26_test?schema=public` (Docker container `fdr-phase26-postgres-v2`)  
**Verification Date:** December 18, 2026  

---

## Executive Acceptance Verdict

- **Obsidian Visual & Authenticated UX Verdict:** **ACCEPTED (WITH EMPTY-LEDGER & NON-UI READINESS CAVEATS)**
- All 12 navigation workspaces (plus `/admin/dashboard`) render cleanly under the authenticated local administrator session (`local.admin@fdr-guardian.test`) using the dark-first Obsidian design system (`#080E1B` / `#101A2B`, `html.dark` locked, zero large white central surfaces).
- Priority 1.4C fixes — Private Document Vault decoupling (`DocumentVaultView.tsx`), Forensic Workbench data honesty, single-caret `Select` styling, single-line `1366×768` Maturity Radar tiles, guarded Lifecycle Explorer actions, differentiated Renewals Pipeline, filterable Verification & Audit ledger backed by live PostgreSQL events, accessible `Dialog` focus/Escape behavior, and desktop Sidebar Collapse header placement — were directly verified in the authenticated Chrome browser.
- **Boundary honesty:** The local PostgreSQL database (`fdr_phase26_test`) intentionally holds `1` user, `0` institutions, `0` FDR instruments, `0` documents, and `7` persisted audit log entries. No synthetic FDRs or documents were created; therefore, live multi-MB document upload/download round-trips with populated rows remain verified via code inspection, `401`/`404` route probes, and the isolated mocked storage/pipeline suites (`87/88` passing, `1` intentional offline DB skip) rather than against populated local database rows.

---

## 1. Phase A & Phase B — Environment Baseline & Authenticated Session Verification

### Baseline State Preserved
- Active branch confirmed as `feature/fdr-ocr-ml` at `fc4df3b` with Priority 1.4C changes active.
- Zero changes made to `prisma/schema.prisma`, historical migrations, `.env`, `.env.example`, Docker volumes, or shared Supabase configuration.
- Zero new administrators, institutions, synthetic FDRs, or synthetic documents created.

### Live Authenticated Session (`local.admin@fdr-guardian.test`)
- Operator manually authenticated via `http://localhost:3000/login` in a headed Chrome session (`verify_14d_authenticated.mjs`, zero passwords/tokens/cookies extracted or stored).
- **`GET /api/auth/me`:** HTTP `200`, `{ success: true, user: { role: "admin", isRegulatoryOfficer: true } }`.
- **`GET /api/fdr/sync`:** HTTP `200`, `success: true`, `databaseVerified: true`, `syncMode: "CONTROLLED_POLLING"`, `metrics.source: "database"`, `instruments: 0`, `recentAuditEvents: 7`.
- **Header & Obsidian Lock:** TopHeader rendered `"Database Connected"`, `"Obsidian"` dark-status badge, no incomplete theme toggle, and authenticated officer menu (`admin / Scrutiny Desk`). Command Center rendered `Repository Mode: CONNECTED`. *(Playwright assertion `phaseB-header-connected` flagged case-sensitivity because TopHeader uses title-case `"Database Connected"` rather than uppercase `"CONNECTED"`.)*
- **Runtime Hygiene:** `0` uncaught `pageerror` exceptions across the full Playwright sweep. Only the `5` intentional `404` probes in Phase D produced expected `Failed to load resource: 404` console messages.

---

## 2. Phase C — Authenticated Workspace Inspection (All 12 Workspaces + Admin Console)

All screenshots were captured at `1920×1080` (plus `1366×768` for Maturity Radar) into `docs/release/screenshots/fdr-obsidian-authenticated/` and inspected visually. Zero workspaces showed large white panels (`whitePanelCount === 0`) or horizontal overflow (`overflowX === false`).

| # | Workspace | Route | Screenshot | Status | Visual & Functional Notes |
|---|---|---|---|---|---|
| 1 | Command Center | `/fdr?tab=overview` | `01_command_center.png` | **PASS** | Renders `LEDGER INITIALIZED • 0 DEPOSITS`, `₹0`, `Repository Mode: CONNECTED`, `Query 7 Chained Audit Events`, quick-launch cards, and live recent audit feed from PostgreSQL. |
| 2 | Forensic Workbench | `/fdr?tab=workbench` | `02_forensic_workbench.png` | **PASS** | Disabled `"No registered FDR instruments"` selector; `+ Ingest Scan`, `Bank Liaison Gateway`, and `Refresh` disabled; statutory ledger fields show `UNAVAILABLE` / `"Not extracted from document"`. Zero `99%` / `unmeasured%` / `7.5% p.a.` fabrications. |
| 3 | FDR Register | `/fdr?tab=register` | `03_fdr_register.png` | **PASS** | Displays `₹0`, `0 Deposits`, `0%`, `0 Requests`, `0 records`, and `"No ledger instruments match this view"`. |
| 4 | Document Vault | `/fdr?tab=documents` | `04_document_vault.png` | **PASS** | Renders dedicated `DocumentVaultView` (`Private Document Vault & Checksum Custody`, `OPAQUE STORAGE KEYS`, `0` telemetry counts, disabled instrument select & upload/matrix/sync buttons, `"No Registered FDR Instruments in Scope"`). Decoupled from Discrepancy Workbench. |
| 5 | Discrepancy Workbench | `/fdr?tab=discrepancies` | `05_discrepancy_workbench.png` | **PASS** | Truthful empty state: `"No Fixed Deposit Instruments in Scope"`. |
| 6 | Maturity Radar | `/fdr?tab=maturity` | `06_maturity_radar.png`, `18_maturity_1366x768.png` | **PASS** | All 6 horizon cards (`Expired`, `Critical`, `Warning`, `Horizon 61–90d`, `Horizon 91–180d`, `Beyond (>180d)`) stay single-line (`16.5px` height on `Beyond (>180d)`) at `1366×768`; all 6 `<Select>` elements render single carets (`appearance: none`). |
| 7 | Lifecycle Explorer | `/fdr?tab=lifecycle` | `07_lifecycle_explorer.png` | **PASS** | Selector width `397.6px` displaying `"No registered FDR instruments available for lifecycle inspection."`, `Forensic Workbench` & `+ Upload Document` disabled, `0` unguarded `fdrId=` links. |
| 8 | Release Petitions | `/fdr?tab=releases` | `08_release_petitions.png` | **PASS** | `/api/fdr/releases` returned HTTP `200`; clean Lucide iconography (zero raw OS emojis); truthful `"No Active Security Deposit Release Petitions"` empty state. |
| 9 | Renewals Pipeline | `/fdr?tab=renewals` | `09_renewals_pipeline.png` | **PASS** | Distinct 4-stage interactive pipeline layout (`Elapsed Overdue`, `60-Day Notice Window`, `In Renewal Petition`, `Superseded Archive`), non-overwriting lineage rule note, and clean empty queue state. |
| 10 | FDR Trust Guard | `/fdr?tab=trust-guard` | `10_trust_guard.png` | **PASS** | Canonical tab key `trust-guard` renders `Composite Risk Index: 0 / 100` (`LOW TIER`), `Duplicate Scan: No Instruments`, `IFSC Syntax Check: No Data`, `Unconfirmed Liens: 0 Unverified`, statutory non-prejudgment notice, and `Bank Gateway Sandbox` trigger. |
| 11 | Alerts & Escalations | `/fdr?tab=alerts` | `11_alerts_escalations.png` | **PASS** | Renders `"No Active Escalations"` backed by DB query. |
| 12 | Verification & Audit | `/fdr?tab=audit` | `12_verification_audit.png`, `15_audit_filtered.png` | **PASS** | Renders `7 Chained Audit Events` and `Showing 7 of 7 loaded audit records` directly from persisted `fdr_audit_logs` rows. |
| 13 | Reports (Secondary Nav) | `/fdr?tab=reports` | `13_reports_exports.png` | **PASS** | Authenticated state surfaces `"Source: Live PostgreSQL"` and active CSV/PDF export buttons rather than the unauthenticated warning block. |
| 14 | Admin Scrutiny Console | `/admin/dashboard` | `19_admin_dashboard.png` | **PASS** | Obsidian styling (`htmlDark=true`, `rgb(8, 14, 27)`); truthful `"Institution not configured"` / `"Zero verified applications loaded"` state. |

---

## 3. Phase D — Document Vault Backend & Authorization Verification

### Architectural & Route Audit
Inspected `src/components/fdr/DocumentVaultView.tsx`, `src/lib/fdr/documentAuthorization.ts`, `src/app/fdr/FdrControlRoom.tsx`, and all document routes under `src/app/api/fdr/[fdrId]/documents/`:
- **Strict Auth Before Query:** `GET/POST /api/fdr/[fdrId]/documents`, `GET .../download`, `GET .../access-url`, and `GET .../pipeline` invoke `resolveAuthContextAsync(req)` before touching Prisma or storage.
- **Defense-in-Depth Authorization (`authorizeFdrDocumentAccess`):**
  1. Verifies strict FDR-to-document linkage (`documentFdrId === fdrId`, returning `404` on cross-FDR IDOR attempts).
  2. Enforces role capability allowlists (`upload`/`delete` rejected for dedicated reviewer roles; `forensic_write` rejected for institutional roles).
  3. Enforces institutional ownership via `authorizeInstitutionAccess`.
  4. Checks active `prisma.fdrAssignment` rows for reviewer-scoped roles.
  5. Binds optional `accessToken` checks to `storageKey`, `fdrId`, `documentId`, `actorUserId`, and `kind` (`NEVER` treats signed URL possession as standalone authorization).
- **Storage & Pipeline Integrity:**
  - `POST /api/fdr/[fdrId]/documents` validates magic bytes/MIME (`415`), bounds (`413`/`422`), and stores buffers with opaque keys in private buckets before transactional `fdrDocument` + `forensicJob` registration and compensation cleanup (`cleanupUncommittedDocument`) on rollback.
  - `GET .../download` recomputes and verifies SHA-256 checksums (`StorageChecksumMismatchError` -> HTTP `500`), streams with `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, and `Cache-Control: private, no-cache, no-store, must-revalidate`.
  - `DocumentVaultView.tsx` calls only supported APIs (`GET /api/fdr/${fdrId}/documents`, `/download`, `/pipeline`, and parent upload dialog) without fabricating pipeline job records when `latestJob` is absent.

### Live Probe Outcomes (Unauthenticated vs Authenticated)
- **Unauthenticated isolated context (`verify_14d_authenticated.mjs` & PowerShell probes):**
  - `GET /api/auth/me` → `401`
  - `GET /api/fdr/sync` → `401`
  - `GET /api/fdr/nonexistent-fdr/documents` → `401`
  - `POST /api/fdr/nonexistent-fdr/documents` → `401`
  - `GET /api/fdr/nonexistent-fdr/documents/nonexistent-doc/download` → `401`
  - `GET /api/fdr/nonexistent-fdr/documents/nonexistent-doc/pipeline` → `401`
  - `GET /api/fdr/nonexistent-fdr/documents/nonexistent-doc/access-url` → `401`
- **Authenticated probes (`local.admin`, zero synthetic data written):**
  - `GET /api/fdr/nonexistent-fdr/documents` → `404` (`FDR_NOT_FOUND`)
  - `GET /api/fdr/nonexistent-fdr/documents/nonexistent-doc/download` → `404` (`Not Found`)
  - `GET /api/fdr/nonexistent-fdr/documents/nonexistent-doc/pipeline` → `404` (`DOCUMENT_NOT_FOUND`)
  - `GET /api/fdr/nonexistent-fdr/documents/nonexistent-doc/access-url` → `404` (`Not Found`)
  - `POST /api/fdr/nonexistent-fdr/documents` → `404` (`FDR_NOT_FOUND`)

---

## 4. Phase E & Responsive Interaction Verification

### Targeted Fix Checks (`verify_14d_authenticated.mjs`)
- **Forensic Workbench:** Disabled selector placeholder (`"No registered FDR instruments"`), disabled `+ Ingest Scan` with tooltip `"Register an institutional FDR certificate before ingesting document scans"`, disabled `Bank Liaison Gateway`, zero unsupported OCR metrics or placeholder text.
- **Maturity Radar:** Selecting `Filter by Maturity Horizon` = `"EXPIRED"` revealed `"Reset Filters"`, and clicking `"Reset Filters"` restored value `"ALL"`.
- **Verification & Audit against 7 Persisted PostgreSQL `fdr_audit_logs` Rows:**
  - Baseline loaded: `7` of `7` (`REPORT_EXPORTED` `2026-12-17`, `PROVISION_INITIAL_ADMINISTRATOR` `2026-12-17`, `5× REVIEWER_ASSIGNED` `2026-11-07`/`14`).
  - Action filter (`REVIEWER_ASSIGNED`): filtered cleanly to `5` of `7` (`15_audit_filtered.png`).
  - Actor filter (`Initial Provisioning System`): filtered cleanly to `1` of `7`.
  - Entity filter (`FDR_INSTRUMENT`): filtered cleanly to `5` of `7`.
  - Date filter (`Last 7 Days` / `7D`): filtered cleanly to `2` of `7` (December 17 records only).
  - Search (`"local.admin"`): filtered cleanly to `1` of `7`; expanding `Payload` set `aria-expanded="true"`; sort toggle switched `"Newest First -> Oldest First"`; `Clear all audit filters` restored `7` of `7`.
- **Accessible Dialogs & Sidebar Control:**
  - `Bank Gateway Sandbox` (`20_trust_guard_bank_modal.png`), `System Telemetry & Gateway Connectivity` (`16_telemetry_modal.png`), and Global Command Palette `Ctrl+K` (`17_command_palette.png` — includes `"Document Vault"` and excludes incomplete `"Toggle Light / Dark Mode"`) all exposed `role="dialog"`, `aria-modal="true"`, `aria-labelledby`, focus inside dialog, and dismissed cleanly on `Escape`.
  - Visible desktop Sidebar Collapse control (`aria-controls="main-sidebar-nav"`) measured in top Brand Header (`y = 17.45px` expanded, `y = 60px` collapsed in `14_sidebar_collapsed.png`), clearing the bottom-left Next.js DevTools `N` badge.

### Responsive Sweep (`0` Horizontal Overflow Across All 5 Viewports)

| Viewport | `/fdr?tab=overview` Overflow | `/fdr?tab=audit` Overflow |
|---|---|---|
| `1920×1080` | None (`scrollWidth <= innerWidth + 1`) | None |
| `1600×900` | None | None |
| `1366×768` | None | None (+ single-line Maturity cards verified) |
| `768×1024` | None | None |
| `390×844` | None | None |

---

## 5. Phase F — Screenshot Evidence Inventory (`docs/release/screenshots/fdr-obsidian-authenticated/`)

All `20` authenticated PNG screenshots were written on disk and visually reviewed:
- `01_command_center.png` through `13_reports_exports.png` (all 12 workspaces + Reports)
- `14_sidebar_collapsed.png` (desktop collapsed `72px` rail)
- `15_audit_filtered.png` (Audit filtered by `REVIEWER_ASSIGNED` showing `5 of 7`)
- `16_telemetry_modal.png` (Telemetry dialog showing PostgreSQL Connected / SFMS Standby)
- `17_command_palette.png` (`Ctrl+K` command palette)
- `18_maturity_1366x768.png` (`1366×768` single-line horizon check)
- `19_admin_dashboard.png` (Obsidian admin inspection console empty state)
- `20_trust_guard_bank_modal.png` (Trust Guard External Bank Verification Gateway dialog)

---

## 6. Phase G — Quality Gates & Deferred TypeScript Classification

| Gate | Command | Result | Exact Counts / Notes |
|---|---|---|---|
| Pure Unit Suite | `npm run test:unit` | **PASS** | `358/358` tests across `78` suites (`0` failed, `0` skipped, `47.5s`). |
| Targeted Vault & Pipeline Batch | `node --experimental-strip-types --test` (7 suites, isolated `MOCKED_SERVICE` env) | **PASS** | `87/88` passed across `11` suites (`0` failed, `1` intentional offline DB skip, `30.9s`). Covers `documentStorage.test.ts`, `durablePrivateStorage.test.ts`, `stage2StorageRecovery.test.ts`, `e2eForensicPipeline.test.ts`, `pipelineValidation.test.ts`, `stage4HttpIntegration.test.ts`, `realDataContainment.test.ts`. |
| Mocked Full Tier | `npm run test:mocked` | **2 PRE-EXISTING FAILURES** | `205/208` passed across `44` suites (`1` intentional offline DB skip, `70.2s`). Failures: (1) `ocrRouteConfidenceStatus.test.ts` imports removed Prisma 6 runtime path `node_modules/@prisma/client/runtime/library.js`; (2) `mlScreeningIntegration.test.ts` Test #3 hit `15008.5ms` timeout under parallel CPU load (passes `5/5` in `2.6s` standalone). |
| ESLint | `npm run lint` | **PASS** | Exit `0`, `0` errors (`193` pre-existing warnings). |
| Production Build | `npm run build` | **PASS** | Exit `0`, compiled in `20.8s`, `10/10` static pages + dynamic routes built cleanly. |
| TypeScript Check | `npx tsc --noEmit` | **17 DEFERRED ERRORS** | `0` new errors across `src/app/**`, `src/components/**`, and non-test `src/lib/**`; all `17` errors are pre-existing deferred Prisma 7 test/E2E items listed below. |

### Classification of the 17 Deferred TypeScript Errors
1. `e2e/fdr.spec.ts` (`1` error — Deferred E2E Spec Typing):
   - Line `66:28` (`TS7006`): Parameter `'d'` implicitly has `'any'` type.
2. `src/lib/fdr/__tests__/stage2dPostgresRuntime.test.ts` (`5` errors — Deferred Prisma 7 Test Migration):
   - Lines `158:32`, `170:16`, `284:18` (`TS2339`): `fdrAssignment` / `fdrAuditLog` delegates missing on excluded test transaction client typing against pre-migration `@prisma/client`.
   - Line `226:36` (`TS2339`): Property `'code'` does not exist on `'{}'`.
   - Line `358:24` (`TS18046`): `'dupError'` is of type `'unknown'`.
3. `src/lib/fdr/__tests__/supabasePostgresIntegration.test.ts` (`11` errors — Deferred Prisma 7 Test Migration):
   - Line `87:25` (`TS7006`): Parameter `'m'` implicitly has `'any'` type.
   - Lines `96:20`, `118:16`, `126:16`, `135:16`, `152:16`, `164:16`, `172:16`, `182:16`, `192:16`, `205:16` (`TS2339`): Missing generated transaction delegates (`user`, `institution`, `fdrInstrument`, `fdrDocument`, `documentMetadata`, `documentExtraction`, `fdrRiskFinding`, `fdrAuditLog`, `fdrAssignment`) on un-migrated Prisma test import.

---

## 7. Remaining Defects & Production Readiness Blockers

### Minor Non-Blocking UI / Runtime Defects Observed in 1.4D
1. **Unrecognized `?tab=` fallthrough in `FdrControlRoom.tsx`:** Navigating to an unsupported query parameter (e.g., `?tab=trustguard` instead of canonical `?tab=trust-guard`) renders fallback title `"Regulatory Operations Console"` with an empty `<main>` body instead of redirecting to `overview` or showing an invalid-tab notice.
2. **Label casing inconsistency (`"Database Connected"` vs `"CONNECTED"` and `"localAdmin"` vs `"local.admin"`):** TopHeader telemetry pill uses title-case `"Database Connected"` whereas Command Center displays `"CONNECTED"`; Command Center compact audit preview transforms `"local.admin"` to `"localAdmin"` while Audit Trail displays `"local.admin"`.
3. **Shared summary KPI strip (`FdrControlRoom.tsx` lines 1086–1170):** `FDR Register`, `Release Petitions`, and `Alerts & Escalations` still render the same 4 top KPI cards above their workspace panels.
4. **Harmless `prisma:error` stderr noise on clean login:** `POST /api/auth/login` calls `resetRateLimit` (`prisma.authRateLimit.delete`) without suppressing missing-record noise when zero failed attempts exist (caught safely in `try/catch`; login returns HTTP `200`).

### Remaining Production Readiness Blockers (Outside Priority 1.4D Scope)
1. **Populated FDR & Document Round-Trip Verification:** Local `fdr_phase26_test` contains `0` institutions and `0` FDRs to preserve the non-fabrication constraint; full UI multipart upload (`201`), private bucket storage, SHA-256 download (`200`), and live 10-stage job UI inspection must still be exercised in staging or against a seeded pilot institution.
2. **Deferred Test-Tier Prisma 7 Migration (`17` TS errors + `ocrRouteConfidenceStatus.test.ts`):** Test suites excluded during Step 4 still import pre-migration `@prisma/client` types/runtime.
3. **External Gateway & Audit Compliance Infrastructure:** Live RBI/SFMS PKI bank-verification credentials remain unconfigured (`STANDBY / UNCONFIGURED`), external WORM audit shipping destination is not provisioned, and `mlScreeningIntegration.test.ts` remains sensitive to 15s CPU contention timeouts when run concurrently under `test:mocked`.
