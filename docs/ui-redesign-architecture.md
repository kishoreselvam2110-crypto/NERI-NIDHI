# FDR Guardian AI — UI Redesign & Architecture Specification
**Smart India Hackathon 2026 — Problem Statement SIH26265**  
*Document Version: 2.0.0 (Phase 1 Design Specification & Architecture Foundation)*  
*Design Inspiration: TailGrids — File Manager / Cloud File Management Dashboard Template*

---

## 1. Visual Direction & Design Tokens: Light Institutional Dashboard

The primary visual direction for FDR Guardian AI is a **clean, light, high-trust institutional financial dashboard** modeled on the structure and spacing of the TailGrids File Manager template. 

> [!IMPORTANT]
> **Light Interface by Default**: The default visual design is a crisp, light, regulatory-grade console. Dark navy/slate interfaces must NOT be the default. Darker tones are reserved exclusively for primary typography, structural borders, and deep contrast accents.

### 1.1 Color Palette & Token Definitions

| Token Role | CSS Variable | Hex / RGBA Value | Semantic Usage |
| :--- | :--- | :--- | :--- |
| **Primary Brand** | `--color-brand` | `#3758F9` | TailGrids signature blue; primary action buttons, active navigation indicators, key interactive highlights. |
| **Primary Brand Hover** | `--color-brand-hover` | `#2B44C9` | High-contrast hover state for brand buttons and primary links. |
| **Brand Subtle Tint** | `--color-brand-light` | `rgba(55, 88, 249, 0.08)` | Active row highlights, soft chip backgrounds, focus ring glows. |
| **Main Canvas** | `--color-canvas` | `#F4F7FA` | Very light neutral grey; main background canvas behind all cards and sections. |
| **Card / Surface Background** | `--color-surface` | `#FFFFFF` | Pure white; all dashboard metric cards, data tables, dialog containers, and viewer panels. |
| **Sidebar Surface** | `--color-sidebar` | `#FFFFFF` | Clean white or very subtle neutral (`#F9FAFB`) with vertical separator line. |
| **Top Header Surface** | `--color-header` | `#FFFFFF` | Sticky white header surface with bottom hairline divider. |
| **Subtle Neutral Border** | `--color-border-subtle` | `#E5E7EB` | Hairline border dividers for card containers, table cell rows, and panel splitters. |
| **Border Highlight / Hover** | `--color-border-hover` | `#D1D5DB` | Elevated card border on hover or keyboard focus. |
| **Primary Typography** | `--color-text-primary` | `#111827` | Deep dark navy/charcoal for headings, primary numbers, and high-emphasis labels. |
| **Secondary Typography** | `--color-text-muted` | `#64748B` | Balanced neutral grey for supporting descriptions, table headers, and metadata captions. |
| **Success / Verified** | `--color-success` | `#10B981` | Clean emerald green for genuinely bank-confirmed values, verified liens, and active compliance. |
| **Warning / Review Required** | `--color-warning` | `#F59E0B` | Warm amber for upcoming maturities (30–60d), incomplete reviews, and glyph ambiguities. |
| **Danger / Discrepancy** | `--color-danger` | `#EF4444` | Soft accessible red for forensic anomalies, ELA compression disparities, and bank ledger mismatches. |
| **Info / Sandbox** | `--color-info` | `#3B82F6` | Informational blue for sandbox simulation tags, timeline markers, and telemetry status. |

### 1.2 Typography & Numerical Formatting
- **Primary Font Family**: `DM Sans` (with system fallbacks: `-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif`) applied across all headers, cards, navigation items, and body copy.
- **Tabular Numerals**: `font-mono tabular-nums` is strictly required for all financial amounts (`₹`), FDR certificate references, IFSC codes, dates, percentages, and SHA-256 hashes to guarantee strict vertical column alignment across dense financial tables.
- **Restrained Styling**: Avoid heavy box shadows, neon glows, excessive gradients, or playful decorative illustrations. Rely on precise spacing (4px/8px grid), clean 1px borders, subtle surface elevation, and clear typographic hierarchy.

---

## 2. Application Shell Architecture

The application shell provides an institutional workspace framing that preserves all existing Next.js App Router URLs and query parameters.

```
+---------------------------------------------------------------------------------------+
|  TOP HEADER (Sticky, 64px, White Surface, Bottom Border #E5E7EB)                       |
|  [Logo & Badge]  [Breadcrumbs]        [Global Search Input /]   [Alert Bell] [Officer] |
+------------------+--------------------------------------------------------------------+
|  SIDEBAR         |  MAIN CONTENT CANVAS (Flexible, #F4F7FA, Padded)                   |
|  (Fixed 272px,   |                                                                    |
|   White Surface, |  [Tab Router / Dynamic Workspace based on ?tab=]                   |
|   Right Border   |   - Overview / Command Center (Fund Tracker, 4 Cards, Dense Table) |
|   #E5E7EB)       |   - 50/50 Document Intelligence & Forensic Viewer                  |
|                  |   - Maturity Radar & Escalation Ledger                             |
|  [Nav Groups]    |   - Instrument Lifecycle Explorer & Lineage Graph                  |
|  [Active Pills]  |   - Release Readiness & Petitions Console                          |
|  [Capacity Mini] |                                                                    |
|  [Shortcuts 1-5] |                                                                    |
+------------------+--------------------------------------------------------------------+
```

### 2.1 Shell Specifications
1. **Fixed Desktop Sidebar**:
   - Width: **Exactly 272px** on viewports $\ge 1024\text{px}$.
   - Surface: Pure white (`#FFFFFF`) with a right hairline border (`#E5E7EB`).
   - Grouped Navigation: Segmented into *Core Scrutiny*, *Compliance & Verification*, and *Maturity & Release*.
   - Active Pill Styling: Left vertical brand bar (`#3758F9`), subtle brand tint background (`rgba(55,88,249,0.08)`), and bold brand text.
   - Integrated Mini-Meter: Displays live locked deposit capacity in regulatory custody.
   - Keyboard Accelerator Badges: Small muted badges showing keys `1` through `5`.
2. **Sticky Top Header**:
   - Height: 64px, `sticky top-0 z-30 bg-white border-b border-gray-200`.
   - Breadcrumb Navigation: Dynamic hierarchy trail (e.g., `Regulatory Operations > FDR Register > SBI-FDR-2024-99812`).
   - Real Global Search Input:
     - Real-time text input bound to the `searchQuery` state and synced with the `?query=` URL parameter.
     - Filters across FDR certificate numbers, institution names, and issuing banks.
     - Global shortcut trigger: Pressing `/` focuses the search input immediately.
   - Real Notification Control:
     - Directly bound to `CommandCenterMetricsDto.criticalAlerts` and real-time alerts.
     - Unread indicator badge showing count of unresolved statutory alerts.
     - Slide-over notification drawer displaying timestamped alert cards with direct navigation links.
   - Officer Identity & Gateway Badge:
     - Displays logged-in role (`Regulatory Scrutiny Officer`) and SFMS Gateway connectivity status.
3. **Flexible Main Canvas**:
   - `flex-1 min-w-0 bg-[#F4F7FA] p-6 lg:p-8 overflow-y-auto`.
   - Clean spacing with a maximum container boundary (`max-w-[1600px] mx-auto`) to avoid over-stretching on wide monitors.
4. **Responsive Mobile Navigation Drawer**:
   - On screens $< 1024\text{px}$, the 272px sidebar converts to an off-canvas drawer triggered by a top header hamburger button.
   - Includes backdrop overlay, smooth slide transition, and touch/esc dismissal.
5. **Centralized Navigation Configuration**:
   - Maintained in a single structured configuration object (`NAV_ITEMS`) defining routes, query parameters, icons, labels, and authorization levels.
   - Preserves all URL query parameters (`tab`, `fdrId`, `documentId`, `query`, `filter`, `horizon`).

---

## 3. Command Center Specification

The primary overview dashboard must be organized into a high-density, institutional layout comprising three mandatory sections:

### 3.1 Section A: Total AICTE Security Deposit Fund Tracking Card
A signature high-visibility summary card tracking all eligible funds encumbered under regulatory custody:
- **Total Tracked Eligible FDR Amount**: Sum of all active, non-superseded, non-released deposits.
- **Verified FDR Amount**: Total sum of instruments where `verificationState === 'VERIFIED'`.
- **Unverified FDR Amount**: Total sum of instruments in `PENDING` or `DEFICIENT` state.
- **Dynamic Dual-Tone Progress Bar**:
  - Green segment (`#10B981`): Proportional width representing verified deposit capital.
  - Amber / Neutral segment (`#F59E0B` / `#E2E8F0`): Proportional width representing capital awaiting verification.
- **Dynamic Percentage Calculations**: Real-time calculated ratios:
  $$\text{Verified \%} = \left(\frac{\text{Verified Capital}}{\text{Total Pledged Capital}}\right) \times 100$$
  $$\text{Unverified \%} = 100\% - \text{Verified \%}$$
- **Capital Double-Counting Safeguard**: Instruments with `renewalState === 'REPLACED_SUPERSEDED'` or `administrativeState === 'RELEASED'` must be strictly excluded from active fund sums.

### 3.2 Section B: Four FDR Status Metric Cards
Four white surface cards (`#FFFFFF`, border `#E5E7EB`, shadow `shadow-xs`) providing operational counts and capital volumes:
1. **Active**:
   - Count and total amount of instruments in regulatory custody (`administrativeState === 'PLEDGED_ACTIVE'`).
   - Subtitle: Active institutional security deposits under formal custody.
2. **Expiring Soon**:
   - Count and total amount of instruments maturing within 30 to 60 days (`daysToMaturity > 0 && daysToMaturity <= 60`).
   - Subtitle: Requires renewal advice or re-investment petition notices.
3. **Matured**:
   - Count and total amount of overdue deposits (`daysToMaturity <= 0`).
   - Subtitle: Statutory lock-in period expired; awaiting rollover or NOC encashment clearance.
4. **Discrepancy Flagged**:
   - Count of open forensic risk findings (`FdrRiskFinding.isResolved === false`).
   - Subtitle: Unresolved OCR, ELA, QR reference, or bank ledger discrepancies.

### 3.3 Section C: Dense Institutional FDR Master Data Table
A high-density financial table designed for fast scrutiny officer workflows:
- **Mandatory Columns**:
  1. `Institution ID`: AICTE permanent institute ID (e.g., `INST-DL-2024-001`).
  2. `Institution Name`: Full legal name of affiliating college or trust.
  3. `Issuing Bank & Branch`: Bank name and branch IFSC.
  4. `FDR Reference ID`: Unique certificate string in `font-mono tabular-nums`.
  5. `Deposit Amount (₹)`: Formatted currency sum with monospaced decimal alignment.
  6. `Maturity Status`: Status badge based on days remaining (`NORMAL`, `WARNING_60D`, `CRITICAL_30D`, `EXPIRED`).
  7. `Verification State`: Formal verification pill (`VERIFIED`, `PENDING`, `DEFICIENT`, `REJECTED`).
  8. `Action`: Quick "Inspect Document" trigger linking directly to the 50/50 Document Viewer.
- **Visual Design**:
  - Container: White card (`#FFFFFF`) with subtle border (`#E5E7EB`).
  - Header Row: Subtle neutral grey background (`#F8FAFC`), uppercase muted text (`#64748B`), 11px font size, semi-bold.
  - Rows: White background with subtle hover state (`#F8FAFC`), 1px bottom divider (`#E5E7EB`), compact cell padding (`py-3 px-4`).

### 3.4 Verification Rigor & Status Distinctions
The redesign must enforce strict domain boundaries between verification states:
1. **Internal Officer Verification**:
   - Represents an operational scrutiny review recorded by an authorized regulatory officer in the UI.
   - Sets `FdrInstrument.verificationState = 'VERIFIED'`.
2. **Sandbox Bank Gateway Result**:
   - Deterministic test simulation on synthetic bank fixtures (`SANDBOX_SIMULATED`).
   - Must be labeled with a distinct sandbox badge; under statutory rules, it must NEVER be represented as legal external confirmation.
3. **Genuine External Bank Confirmation**:
   - Requires live core banking / SFMS gateway integration with production cryptographic credentials (`PRODUCTION_LIVE`).
4. **Lien Marker Distinction**:
   - The boolean flag `isLienMarked` represents an internal regulatory tracking flag. It must NOT be treated as standalone proof of bank confirmation without supporting confirmation documentation or gateway ledger records.

---

## 4. Document Viewer Specification: Responsive 50/50 Layout

The document scrutiny interface will be presented as a balanced **50/50 split workspace** that simplifies review while preserving all underlying forensic analysis engines.

```
+---------------------------------------------------------------------------------------+
|  DOCUMENT SCRUTINY HEADER: SBI-FDR-2024-99812  •  Delhi Inst. of Technology           |
|  [Document Type Dropdown]  [Page 1 of 2]  [Zoom - / +]  [Fit]  [ELA Heatmap] [Boxes]  |
+-------------------------------------------+-------------------------------------------+
|  LEFT PANE (50% Width)                    |  RIGHT PANE (50% Width)                   |
|  Actual Document Preview Canvas           |  Extracted Intelligence & Verification    |
|                                           |                                           |
|  - Rendered PDF page or image preview     |  EXTRACTED METADATA LEDGER:               |
|  - High-resolution pan & zoom controls    |  - FDR Reference ID: SBI-FDR-2024-99812    |
|  - Selectable OCR word bounding boxes     |  - Issuing Bank: State Bank of India      |
|  - ELA compression disparity heatmap      |  - Branch IFSC: SBIN0000691               |
|  - Page navigation controls               |  - Deposit Amount: ₹50,00,000.00          |
|  - Secure file retrieval via storage key  |  - Issue Date: 15-Jan-2024                |
|                                           |  - Maturity Date: 15-Jan-2029 (60 Mo)     |
|                                           |                                           |
|                                           |  STATUS BADGES & EVIDENCE SNIPPETS:       |
|                                           |  [Bank Confirmed: Green Outline]          |
|                                           |  [OCR Confidence: 94.8% (WASM Tesseract)] |
|                                           |  [Mismatch Alert: Soft Red Box]           |
|                                           |                                           |
|                                           |  ACTION BAR:                              |
|                                           |  [Correct Field] [Query Bank] [Verify]    |
+-------------------------------------------+-------------------------------------------+
```

### 4.1 Left Pane: Document Preview Canvas (50%)
- **Source**: Directly displays the uploaded document file via secure storage key retrieval (`/api/fdr/[fdrId]/documents/[documentId]/download`).
- **Interactive Inspection Controls**:
  - High-resolution pan and zoom ($\times 0.5$ to $\times 3.0$).
  - Page switcher for multi-page PDF certificates and tripartite agreements.
  - Interactive OCR Bounding Box overlay toggle (displays coordinate-level word boxes extracted by WASM Tesseract).
  - Error Level Analysis (ELA) toggle (displays recompression disparity heatmap for tamper detection).

### 4.2 Right Pane: Extracted Intelligence & Field Verification (50%)
Structured metadata ledger displaying extracted parameters side-by-side with confidence and evidence:
- **Mandatory Fields**:
  1. `FDR Reference Number`: Extracted string, confidence percentage, raw OCR candidate snippet.
  2. `Issuing Bank & Branch IFSC`: Bank name and IFSC format validation.
  3. `Principal Deposit Amount`: Numeric sum formatted in `₹` with tabular numerals.
  4. `Issue Date & Maturity Date`: Extracted dates with calculated tenure validation.
  5. `Institution / Joint Holder Name`: Confirms AICTE joint custody endorsement.
- **Field-Level Status Treatments**:
  - **Green Outlined Treatment (`border-emerald-500 bg-emerald-50 text-emerald-800`)**: Strictly applied when a field is confirmed by core banking ledger verification.
  - **Soft Red Alert Block (`border-rose-300 bg-rose-50 text-rose-800`)**: Displayed when a discrepancy is detected between document text, QR code, and submitted values.
  - **Neutral or Blue Treatment (`border-blue-200 bg-blue-50 text-blue-800` or `border-gray-200 bg-gray-50 text-gray-700`)**: Applied to fields awaiting officer sign-off or external query.
  - **Unavailable / Not Configured State**: Explicit neutral badge when OCR engine or gateway adapter has not processed the field.

### 4.3 Preservation of Forensic Engines
The 50/50 layout is a **presentation redesign**. It strictly preserves the existing underlying forensic pipeline:
- WASM Tesseract OCR extraction with coordinate bounding boxes ([`ocrEngine.ts`](file:///c:/Users/Kishore/OneDrive/Desktop/SIH%202026/src/lib/fdr/ocrEngine.ts)).
- Error Level Analysis image compression disparity analyzer ([`elaAndLayoutAnalyzer.ts`](file:///c:/Users/Kishore/OneDrive/Desktop/SIH%202026/src/lib/fdr/elaAndLayoutAnalyzer.ts)).
- ZXing barcode / QR cross-validation ([`barcodeAnalyzer.ts`](file:///c:/Users/Kishore/OneDrive/Desktop/SIH%202026/src/lib/fdr/barcodeAnalyzer.ts)).
- Bank seal chromatic clustering and signature heuristics ([`sealAndSignatureDetector.ts`](file:///c:/Users/Kishore/OneDrive/Desktop/SIH%202026/src/lib/fdr/sealAndSignatureDetector.ts)).
- Composite risk scoring engine (0–100 scale) with statutory non-forgery disclaimers ([`riskEngine.ts`](file:///c:/Users/Kishore/OneDrive/Desktop/SIH%202026/src/lib/fdr/riskEngine.ts)).

---

## 5. Domain Rules & Canonical Data Contracts

The redesign interfaces strictly with the established Prisma schema and domain contracts. No enum values or types may be altered.

### 5.1 Canonical Enum Dictionaries
- **`FdrVerificationState`**: `PENDING`, `VERIFIED`, `DEFICIENT`, `REJECTED`.
- **`FdrAdministrativeState`**: `PLEDGED_ACTIVE`, `MATURED_PENDING_ACTION`, `RENEWED`, `RELEASE_PENDING`, `RELEASED`, `FORFEITED_ENCASHED`.
- **`FdrRenewalState`**: `ORIGINAL`, `RENEWAL_REQUESTED`, `RENEWAL_IN_PROGRESS`, `RENEWED_ACTIVE`, `REPLACED_SUPERSEDED`.
- **`FdrDocumentType`**: `FDR_CERTIFICATE_SCAN`, `BANK_CONFIRMATION_LETTER`, `LIEN_ENDORSEMENT`, `TRIPARTITE_AGREEMENT`, `RENEWAL_ADVICE`, `NOC_RELEASE_ORDER`.
- **`BankVerificationOutcome`**: `SANDBOX_MATCH`, `SANDBOX_MISMATCH`, `SANDBOX_NOT_FOUND`, `INCONCLUSIVE`, `UNAVAILABLE`, `NOT_CONFIGURED`, `EXTERNAL_VERIFIED`.
- **`RiskTier`**: `LOW` (0–25), `MEDIUM` (26–50), `HIGH` (51–75), `CRITICAL` (76–100).

### 5.2 Capital Double-Counting Prevention Rule
Historical predecessor instruments (`renewalState === 'REPLACED_SUPERSEDED'`) and released deposits (`administrativeState === 'RELEASED'`) must be excluded from active portfolio calculations:
```typescript
const activeInstruments = instruments.filter(
  (i) => i.renewalState !== "REPLACED_SUPERSEDED" && i.administrativeState !== "RELEASED"
);
const totalPledgedCapital = activeInstruments.reduce((acc, curr) => acc + curr.amount, 0);
```

---

## 6. Implementation Roadmap & Verification Baseline

### 6.1 Status Categorization

To maintain strict architectural truth, all project elements are categorized into three distinct states:
1. **Existing Functionality (Confirmed via Repository Audit)**: Working backend routes, Prisma models, forensic analysis pipelines, calculation helpers, and polling sync engines currently resident in the codebase.
2. **Proposed Redesign (Specification Documented Here)**: The light institutional interface, 272px fixed sidebar, Fund Tracking Card, 4 Status Cards, Dense Data Table, and 50/50 Document Viewer.
3. **Future Implementation Phases**: Structured rollout sequence for implementing the proposed redesign.

### 6.2 Phased Implementation Plan

```
+--------------------------------------------------------------------+
| PHASE 1: Baseline Audit & Design Specification (COMPLETED)          |
| - Repository audit, domain mapping, exact enums, calculations      |
| - Architecture & token specification (docs/ui-redesign-architecture)|
+--------------------------------------------------------------------+
                                  |
                                  v
+--------------------------------------------------------------------+
| PHASE 2: Light Application Shell & Navigation Configuration        |
| - Fixed 272px sidebar with TailGrids light theme & active pills    |
| - Sticky top header (64px) with real global search input (/)       |
| - Real notification drawer bound to active application alerts      |
| - Breadcrumb navigation & responsive mobile drawer (<1024px)       |
+--------------------------------------------------------------------+
                                  |
                                  v
+--------------------------------------------------------------------+
| PHASE 3: Command Center Light Bento Redesign                       |
| - Total AICTE Security Deposit Fund Tracking Card (Progress bar)   |
| - 4 Status Cards (Active, Expiring Soon, Matured, Discrepancy)     |
| - High-density institutional FDR master data table                 |
| - Strict capital non-duplication enforcement                       |
+--------------------------------------------------------------------+
                                  |
                                  v
+--------------------------------------------------------------------+
| PHASE 4: 50/50 Document Intelligence & Viewer Redesign             |
| - Balanced 50% Canvas / 50% Extracted Metadata split               |
| - Zoom, pan, page navigation, and ELA/bounding box toggles         |
| - Field-level green outline, soft red alert, and neutral badges    |
+--------------------------------------------------------------------+
                                  |
                                  v
+--------------------------------------------------------------------+
| PHASE 5: Maturity Radar, Lifecycle Explorer & Release Console      |
| - 6-horizon maturity radar & actionable follow-up task queue       |
| - Visual replacement lineage graph (Predecessor -> Replacements)   |
| - 5-point statutory release clearance checklist                    |
+--------------------------------------------------------------------+
                                  |
                                  v
+--------------------------------------------------------------------+
| PHASE 6: End-to-End Verification & Demonstration Hardening         |
| - Full test suite verification across all 232 test cases           |
| - TypeScript zero-error typecheck (`tsc --noEmit`)                 |
| - Next.js production build validation (`npm run build`)            |
+--------------------------------------------------------------------+
```

### 6.3 Verified Test Execution Baseline
The repository baseline has been verified through direct tool execution:
- **TypeScript Strict Compilation**: `npx tsc --noEmit` verified with **0 errors**.
- **Automated Test Suite**: `npm test` verified with **232 passing tests across 60 suites (0 failures)**.
- **Production Build**: Verified that Next.js App Router compiles with all static and dynamic API routes optimized.

---
*FDR Guardian AI — SIH26265 UI Redesign Architecture Specification v2.0.0 is complete and ready to guide Phase 2 implementation.*
