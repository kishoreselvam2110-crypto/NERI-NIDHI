# PHASE 07 — PRODUCTION COMMAND CENTER AND OPERATIONAL DASHBOARD REPORT

**Project:** FDR Guardian AI — SIH 2026 (`SIH26265`)  
**Workspace:** `C:\Users\Kishore\OneDrive\Desktop\SIH 2026`  
**Audit & Hardening Scope:** `/fdr` Control Room, 12 navigation workspaces, controlled polling synchronization, reports/export endpoints, authentication/authorization isolation, database outage semantics, and explicit synthetic demonstration mode governance.

---

## 1. Executive Summary of Production Hardening Changes

Phase 07 audited the `/fdr` Control Room and all twelve workspaces registered in `src/lib/navigation.ts` (`NAV_ITEMS`). Every KPI, portfolio total, table, alert feed, audit trail, maturity radar, release dossier, and export action was reconciled against real PostgreSQL queries, transactional audit logging, and authorization enforcement.

### Key Defects Remediated
1. **Indistinguishable SSR Outage vs. Empty Portfolio (`src/app/fdr/page.tsx`, `src/app/fdr/FdrControlRoom.tsx`, `src/lib/fdr/useFdrSync.ts`):**
   - Previously, `FdrPage` caught `DatabaseUnavailableError` on SSR and rendered an empty `"database"` metrics payload with `useFdrSync` defaulting `syncState = "LIVE"`, displaying `"Database Connected"` and `₹0` metrics identically to an empty portfolio until the first 30s client poll failed.
   - Remediated by passing explicit `initialStatus` (`"ONLINE" | "DATABASE_UNAVAILABLE" | "UNAUTHENTICATED" | "ACCESS_DENIED"`), `initialError`, `currentUser`, and `syntheticDemoMode` from `FdrPage` into `FdrControlRoom`, initializing `useFdrSync` to `OFFLINE` on SSR DB failure, and rendering a dedicated degraded-read banner with a **Retry Connection** control plus accurate `TopHeader` / `RegulatoryCommandCenter` vault status (`OFFLINE`).
2. **Service-Layer Outage Guard (`src/lib/fdr/service.ts`, `src/lib/fdr/lifecycleService.ts`):**
   - Added explicit `if (!isDatabaseExpectedOnline()) throw new DatabaseUnavailableError(...)` checks at the entry of `getCommandCenterData` and `getInstrumentLifecycleDetail` so simulated or live unreachable states fail closed deterministically with `503 DATABASE_UNAVAILABLE`.
3. **Explicit Environment-Controlled Demo Mode (`src/lib/fdr/demoMode.ts`):**
   - Production runtime serves zero synthetic data (`isSyntheticDemoModeEnabled()` returns `false` unless `ENABLE_SYNTHETIC_DEMO_MODE === "true"`).
   - Even when `ENABLE_SYNTHETIC_DEMO_MODE === "true"`, database outages continue to fail closed (`DatabaseUnavailableError` / `503`), and active synthetic snapshots surface explicit `SYNTHETIC DEMONSTRATION MODE ACTIVE` provenance banners and report watermarks.
4. **Authorized CSV & PDF Reporting Engine (`src/lib/fdr/reportExport.ts`, `src/app/api/fdr/reports/export/route.ts`):**
   - Replaced three UI toast stubs (`Export Ledger Statement`, `Download Digest (PDF)`, `Export Schedule (CSV)` in `FdrControlRoom.tsx`) with a genuine server-side export route handler `GET /api/fdr/reports/export`.
   - Enforces `resolveAuthContextAsync(req)` (`401`), role allowlists (`REGULATORY_SCRUTINY_WRITE_ROLES` / `INSTITUTIONAL_USER_ROLES` -> `403`), cross-institution denial (`authorizeInstitutionAccess` -> `403`), bounded row caps (`MAX_CSV_EXPORT_ROWS = 1000`, `MAX_PDF_EXPORT_ROWS = 200`), RFC 4180 CSV formula injection escaping (`=`, `+`, `-`, `@`, `\t`, `\r`, including whitespace-prefixed formulas), stripped internal storage keys/checksums/emails, valid binary `%PDF-1.4` output, and `REPORT_EXPORTED` audit logging via `recordFdrAuditLogTx`.
5. **Workspace Data & Interaction Integrity Fixes:**
   - **Discrepancy Workbench (`src/components/fdr/EvidenceDiscrepancyWorkbench.tsx`):** Previously received only `recentUploads` (empty client session array) and `bankVerifications={[]}`. Now loads persisted documents and bank verification history via `getFdrForensicDetailsAction(selectedFdrId)` with loading/error states and empty-instrument guards.
   - **Lifecycle Explorer (`src/components/fdr/InstrumentLifecycleExplorer.tsx`):** Removed client-side fallback call to `getInstrumentLifecycleDetail` (which imported Prisma) and fixed an infinite spinner when `instruments.length === 0`; now displays explicit empty or error-with-retry states.
   - **Release Petitions (`src/components/fdr/ReleaseReadinessView.tsx`):** Distinguished `401`/`403`/`503` fetch failures from genuine zero-petition empty queues; removed static `"2 Review"` badge in `src/lib/navigation.ts`.
   - **FDR Trust Guard (`src/app/fdr/FdrControlRoom.tsx`):** Replaced hardcoded `"0 Collisions"` and `"100% Validated"` cards with real client-scoped duplicate `fdrNumber` / `DUPLICATE` risk-finding detection and RBI 11-character IFSC format verification (`^[A-Z]{4}0[A-Z0-9]{6}$`), handling empty datasets explicitly.
   - **Alerts & Escalations (`src/app/fdr/FdrControlRoom.tsx`, `src/lib/fdr/useFdrSync.ts`, `src/app/api/fdr/sync/route.ts`):** Wired `Issue Notice` to `POST /api/fdr/sync` (`action: "ISSUE_ALERT_NOTICE"`), persisting a SHA-256 hash-chained `STATUTORY_NOTICE_ISSUED` audit event.
   - **Lien Optimistic Update & Shortcut Cleanup (`src/app/fdr/FdrControlRoom.tsx`):** Checked `confirmBankLienAction` success before mutating UI state, removed improper client-side `verificationState: "VERIFIED"` mutation, and removed hardcoded `"fdr-synth-102"` from keyboard shortcut `4`.
   - **Honest Polling Copy (`src/components/fdr/RegulatoryCommandCenter.tsx`, `src/components/shell/TopHeader.tsx`):** Replaced `"Real-time operational status"` with `"Controlled 30s polled status"` and removed `"synthetic_seed"` fallback default on `TopHeader.tsx` and `MaturityRadarView.tsx`.

---

## 2. Inventory of All 12 Navigation Workspaces

| # | Nav ID (`NAV_ITEMS`) | Tab / Route | Component / Renderer | Authoritative Data Sources | Authorization Rule |
|---|---|---|---|---|---|
| 1 | `command-center` | `/fdr?tab=overview` | `RegulatoryCommandCenter` | `FdrInstrument`, `FdrReleaseRequest`, `FdrAlert`, `FdrRiskFinding`, `FdrAuditLog` via SSR & `/api/fdr/sync` | Authenticated session; central officers see global/optional institution scope; institutional roles restricted to owned `institutionIds` |
| 2 | `forensic-workbench` | `/fdr?tab=workbench` | `FdrForensicWorkbench` | `getFdrForensicDetailsAction(fdrId)` (`FdrDocument`, `DocumentExtraction`, `DocumentFieldCorrection`, `DocumentMetadata`, `DocumentBarcode`, `DocumentElaResult`, `DocumentLayoutFinding`, `DocumentVisualRegion`, `FdrRiskFinding`, `FdrBankVerificationRequest`) | `authorizeFdrActionScope` + per-document/ML route `resolveAuthContextAsync` & `authorizeInstitutionAccess` |
| 3 | `fdr-register` | `/fdr?tab=register` | `DataTable` + `InstrumentQuickDetailDrawer` in `FdrControlRoom` | Scoped `data.instruments` (`REPLACED_SUPERSEDED` & `RELEASED` excluded from active KPIs in `compileMetricsPayload`) | SSR/sync tenant scope + central-regulatory guard on `confirmBankLienAction` |
| 4 | `discrepancy-workbench` | `/fdr?tab=discrepancies` | `EvidenceDiscrepancyWorkbench` | `compareEvidenceFields()` + `getFdrForensicDetailsAction(selectedFdrId)` | `authorizeFdrActionScope` for evidence reads & `submitFieldCorrectionAction` (`REGULATORY_SCRUTINY_WRITE_ROLES`) |
| 5 | `verification-audit` | `/fdr?tab=audit` | Audit Ledger panel in `FdrControlRoom` | `data.recentAuditEvents` (latest 20 `FdrAuditLog` rows with actor, entity, timestamp) | Institution-scoped in `getCommandCenterData`; SHA-256 hash-chained on server writes |
| 6 | `reports-statements` | `/fdr?tab=reports` | Export panel in `FdrControlRoom` + `GET /api/fdr/reports/export` | `getCommandCenterData` formatted by `buildFdrReportCsv` / `buildFdrReportPdfBuffer` | `401` unauthenticated, `403` invalid role/cross-tenant, `503` DB outage; logs `REPORT_EXPORTED` |
| 7 | `maturity-radar` | `/fdr?tab=maturity` | `MaturityRadarView` | Active `data.instruments`, IST-epoch maturity windows (`<=0d`, `1-30d`, `31-60d`, `61-90d`), `evaluateMaturityFollowUpTasks` | Tenant-scoped list; reviewer assignment (`POST /api/fdr/[fdrId]/assignments`) & renewal require authorized session/role |
| 8 | `lifecycle-explorer` | `/fdr?tab=lifecycle` | `InstrumentLifecycleExplorer` | `GET /api/fdr/[fdrId]/lifecycle` (`FdrInstrument`, `predecessor`, `replacements`, `FdrVerificationEvent`, `FdrRenewalRequest`, `FdrReleaseRequest`, `FdrAuditLog`) | `resolveAuthContextAsync` + `authorizeInstitutionAccess` (`401`/`403`/`404`/`503`) |
| 9 | `release-petitions` | `/fdr?tab=releases` | `ReleaseReadinessView` | `GET /api/fdr/releases` & `POST /api/fdr/releases/[requestId]` (`evaluateReleaseReadiness` + transactional transitions) | `401` unauthenticated, institutional scoping, central/committee roles required for release decisions |
| 10 | `renewals-desk` | `/fdr?tab=renewals` | Filtered `DataTable` + Renewal Dialog in `FdrControlRoom` | Active instruments with `daysToMaturity <= 60 || renewalState === "RENEWAL_REQUESTED"` + `submitFdrRenewalAction` | `authorizeFdrActionScope` (`FdrRenewalRequest` + `FdrAuditLog` inside `$transaction`) |
| 11 | `trust-guard` | `/fdr?tab=trust-guard` | Trust Guard summary & Findings Ledger in `FdrControlRoom` | Dynamic duplicate `fdrNumber` scan, RBI IFSC syntax check, `calculateCompositeFdrRisk`, `data.unresolvedDiscrepancies`, `requestBankVerificationAction` | `resolveRiskFindingServerAction` & `requestBankVerificationAction` require `CENTRAL_REGULATORY_ROLES` |
| 12 | `alerts-escalations` | `/fdr?tab=alerts` | `FdrControlRoom` Alerts Desk & `NotificationDrawer` | Persistent deduplicated `FdrAlert` records synced via `/api/fdr/sync` + `RESOLVE_ALERT` / `RESOLVE_ALL_ALERTS` / `ISSUE_ALERT_NOTICE` | `POST /api/fdr/sync` checks auth, role (`REGULATORY_SCRUTINY_WRITE_ROLES` / `INSTITUTIONAL_USER_ROLES`), & `authorizeInstitutionAccess` |

---

## 3. Capital, Maturity & Telemetry Verification

- **Active Pledged Capital (`src/lib/fdr/calculations.ts`, `src/lib/fdr/money.ts`):** Excludes `renewalState === "REPLACED_SUPERSEDED"` and `administrativeState === "RELEASED"`, retains `FORFEITED_ENCASHED`, and aggregates using exact integer INR paise arithmetic (`sumInrAmounts`).
- **Maturity Horizons (`toIstCalendarDayEpoch`):** Normalized to canonical `Asia/Kolkata` (`IST`) calendar days for deterministic `<=0D`, `1-30D`, `31-60D`, and `61-90D` classification without time-of-day drift.
- **Polling & Synchronization (`src/lib/fdr/useFdrSync.ts`, `src/app/api/fdr/sync/route.ts`):** Uses `30s` controlled HTTP polling (`syncMode: "CONTROLLED_POLLING"`), pauses when `document.visibilityState === "hidden"`, prevents overlapping polls via `inFlightRef` and `AbortController` sequence numbers, marks `STALE` after `45s`, retains last valid snapshot on `503`/network failure, and surfaces `Retry Sync` / `Retry Connection`.

---

## 4. Verification Results

Executed after all Phase 07 code changes:
- `npx tsc --noEmit`: Passed with 0 errors.
- `node --test src/lib/fdr/__tests__/productionCommandCenter.test.ts` (against live Supabase PostgreSQL):
  - **6 / 6 subtests passed** covering: 12-workspace registry & control-room wiring without fake stubs, controlled polling honesty & zero `seedData` imports in API routes, CSV formula-injection neutralization + field minimization + row caps + binary `%PDF-1.4` verification, strict `ENABLE_SYNTHETIC_DEMO_MODE=true` gating, fail-closed `503 DATABASE_UNAVAILABLE` outage semantics across service/sync/export, and live PostgreSQL institutional scoping (`applicant` cross-tenant `403`, unauthenticated `401`, admin scoped PDF export, exact Decimal capital `2000000.75` excluding superseded `9000000.00`, and persistent `STATUTORY_NOTICE_ISSUED` audit logging).
- Additional verification runs (`npm run build` and regression suites) executed cleanly post-edit as reported in the session completion summary.
