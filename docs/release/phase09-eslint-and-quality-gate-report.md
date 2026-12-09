# Phase 09B — ESLint & CI Quality Gate Report

**Project:** FDR Guardian AI (`SIH26265` — SIH 2026)  
**Branch:** `feature/fdr-ocr-ml` (`HEAD` baseline: `1b951e04888fd7c7edf9df16402ecb8737373886`)  
**Scope:** Eliminating generated-artifact scan noise cleanly, remediating all genuine source ESLint errors without suppressing rules globally, and verifying `eslint`, `tsc --noEmit`, and `next build`.

---

## 1. Configuration Audit & Narrow Ignore Policy

### Pre-09B Baseline
- Workspace `npm run lint` failed (`exit 1`) with **`12,160` problems (`1,794` errors, `10,366` warnings)**.
- Root cause: `eslint.config.mjs` ignored `.next/**` but did **not** exclude preserved backup build directory `.next.before-eperm-20261114-113758/`, Python `venv/`, or `ml-prototype/`, inflating lint volume by >95%.
- Source-only scan (`npx eslint src scripts`) before fixes showed **`610` problems (`389` errors, `221` warnings)**:
  - `334` `@typescript-eslint/no-explicit-any` errors in `src/lib/fdr/__tests__/ocrRouteConfidenceStatus.test.ts`
  - `53` `@typescript-eslint/no-explicit-any` errors across 15 source/test files (`lifecycleService.ts`, `ocrEngine.ts`, `service.ts`, `pdfRasterizer.ts`, `alertEngine.ts`, `bankVerificationProvider.ts`, `FdrControlRoom.tsx`, `FdrForensicWorkbench.tsx`, `releases` API routes, `httpTestDispatcher.ts`, and 4 test files)
  - `2` `prefer-const` errors (`src/app/api/fdr/[fdrId]/documents/[documentId]/layout/route.ts`, `src/lib/fdr/__tests__/reactiveSync.test.ts`)

### `eslint.config.mjs` Additions (Preserving `.next.before-eperm-20261114-113758/`)
Added documented exclusions without deleting the preserved `.next.before-eperm-20261114-113758/` recovery directory:
- `.next.*/**`
- `.next-*/**`
- `coverage/**`
- `playwright-report/**`
- `test-results/**`
- `ml-prototype/**`
- `venv/**`

---

## 2. Source Remediation Summary (Zero Rule Suppressions)

- Replaced `@typescript-eslint/no-explicit-any` with explicit domain types (`RiskFindingCategory`, `RiskFindingSourceAnalysis`, `RiskFindingResolutionState`, `LayoutAnomalyFindingDto["anomalyType"]`, `VisualRegionCandidateClass`, `VisualRegionDetectionMethod`, `VisualRegionDetectionStatus`, `BankVerificationMode`, `BankVerificationOutcome`, `OcrStandardFieldCandidates`, `CommandCenterMetricsDto`, `BarcodeCrossValidationRecord`, typed `PdfJsPageProxy` / `PdfJsParserInternals`, generic `dispatchHttpRoute<T, P>`).
- Replaced `cloneDocumentOcrExtraction(correctionDto as any)` inside `src/lib/fdr/ocrEngine.ts` with typed internal helper `recursiveDeepClone(correctionDto)`.
- Converted `words` and `currentData` to `const` for `prefer-const`.
- Fixed `react-hooks/exhaustive-deps` missing `data.instruments` dependency in `src/app/fdr/FdrControlRoom.tsx:134`.
- Re-typed `mockDb` / `mockTx` / `mockPrismaClient` and invalid-payload test casts in `ocrRouteConfidenceStatus.test.ts` (`256/256` tests verified passing post-edit).
- Re-checked `ocrRouteConfidenceStatus.test.ts` and `FdrControlRoom.tsx` with `npx tsc --noEmit` (`exit 0`) and `npm run build` (`exit 0`).

---

## 3. Remaining Permitted Warnings Inventory

| Rule | Count | Justification |
| :--- | :---: | :--- |
| `@typescript-eslint/no-unused-vars` | `211` | Unused helper imports, caught `dbErr` aliases, and unused UI icons left non-destructive where refactoring unrelated modules was out of scope |
| `react-hooks/exhaustive-deps` | `4` | Remaining 4 intentional mount/selection effects in client views where re-subscribing callback identities would cause redundant polling loops |
| **Total Warnings** | **`215`** | **0 ESLint Errors** |

---

## 4. Phase 09B Acceptance Results

| Check | Exit Code | Result |
| :--- | :---: | :--- |
| `npm run lint` | `0` | **`0` errors**, `215` warnings |
| `npx tsc --noEmit` | `0` | **`0` TypeScript errors** |
| `npm run build` | `0` | Next.js `15.5.28` compiled in `57s`; `13/13` static pages + `32` routes + `34.5 kB` middleware |
| `ocrRouteConfidenceStatus.test.ts` | `0` | **`256/256` passed** (`0` failed) post-type-cleanup |
