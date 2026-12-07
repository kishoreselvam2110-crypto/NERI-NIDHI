# FDR GUARDIAN AI — PHASE 3D.1
# MATURITY RADAR READ-ONLY AUDIT & ARCHITECTURE REVIEW
## SIH 2026 | SIH26265

- **Project:** FDR Guardian AI — Institutional Security Deposit & Fixed Deposit Lifecycle Platform
- **Phase:** Phase 3D — Stage 3D.1 Maturity Radar Read-Only Audit & Architecture Specification
- **Workspace:** `C:\Users\Kishore\OneDrive\Desktop\SIH 2026`
- **Branch:** `feature/fdr-ocr-ml`
- **Baseline Git HEAD:** `0a23c443705445ae7ea3fd31e6c6c6f925ddcef7`
- **Target Route:** `/fdr?tab=maturity`
- **Primary Component:** `src/components/fdr/MaturityRadarView.tsx` (739 lines)
- **Execution Mode:** **STRICTLY READ-ONLY AUDIT (Zero application code or test modifications)**

---

## 1. Existing Architecture & Component Hierarchy

### 1.1 Architectural Context & Rendering Topology
The Maturity Radar (`/fdr?tab=maturity`) operates as the central temporal surveillance and statutory countdown engine within FDR Guardian AI. While the Command Center (`/fdr?tab=overview`) monitors portfolio-wide health and the Forensic Workbench (`/fdr?tab=workbench`) scrutinizes document physical authenticity, the Maturity Radar tracks tenure progression, statutory lock-in compliance (e.g. AICTE 8-year gestation mandate), approaching maturity horizons, renewal petitions, and post-maturity enforcement actions (show-cause notices, encashment, or forfeiture).

The complete route and component tree is structured as follows:

```
src/app/layout.tsx (Root layout with AppShell, global theme, and design tokens)
  └── src/app/fdr/page.tsx (Server Component, fetches initial CommandCenterMetricsDto)
        └── src/app/fdr/FdrControlRoom.tsx (Client Component, handles URL tab routing & sync)
              └── [currentTab === "maturity"]
                    └── src/components/fdr/MaturityRadarView.tsx (739 lines)
                          │
                          ├── 1. Operational KPI Metric Tiles: 6 Horizon Selectors (Lines 180–355)
                          │     ├── Horizon 1: Expired (≤ 0d) [Broken Lock-in / Overdue]
                          │     ├── Horizon 2: Critical 30D (1–30d) [Urgent Notice Window]
                          │     ├── Horizon 3: Warning 60D (31–60d) [Early Monitor Horizon]
                          │     ├── Horizon 4: Horizon 90D (61–90d) [Statutory Planning Stage]
                          │     ├── Horizon 5: Horizon 180D (91–180d) [Scheduled Audit]
                          │     └── Horizon 6: Beyond 180D (> 180d) [Statutory Compliant]
                          │
                          ├── 2. Statutory Maturity Follow-Up Queue Desk (Lines 357–435)
                          │     ├── Priority badge (HIGH vs MEDIUM)
                          │     ├── Days remaining or MATURED flag
                          │     ├── Institution name & recommended administrative action
                          │     ├── Assigned scrutiny officer (from PostgreSQL / in-memory vault)
                          │     └── Action buttons: "Detail" (Lifecycle tab) & "Assign" (Reviewer modal)
                          │
                          ├── 3. Multi-Faceted Filter Controls Bar (Lines 437–537)
                          │     ├── Search text input (FDR No, Institution, Bank, IFSC)
                          │     ├── Institution dropdown (derived dynamically from instrument dataset)
                          │     ├── Maturity Horizon dropdown (All, Expired, 30D, 60D, 90D, 180D, Beyond 180D)
                          │     ├── Administrative Status dropdown (Pledged Active, Matured, Renewed, Release Pending, Released)
                          │     ├── Verification Status dropdown (Verified, Pending, Deficient, Rejected)
                          │     └── Reviewer Assignment dropdown (All, Assigned, Unassigned)
                          │
                          └── 4. Master Radar Table with Accessible Pagination (Lines 539–736)
                                ├── Table header with live status badge ("Radar Telemetry Active")
                                ├── Data rows with instrument details, lock-in status, lien indicator, and renewal state
                                ├── Predecessor lineage indicator ("↳ Replaced Predecessor")
                                ├── Row actions: "Lifecycle" (Explorer tab), "Workbench" (Forensic tab), "Renew" (Renewal modal)
                                └── Pagination controls (previous/next, page index of total)
```

### 1.2 Associated Parent Dialogs in `FdrControlRoom.tsx`
`MaturityRadarView.tsx` delegates high-level actions back to its parent container via callbacks:
1. **Renewal Submission Modal (`FdrControlRoom.tsx` lines 120–125, 1754–1825):**
   - Triggered via `onOpenRenewalModal(instrument)`.
   - Allows officers to register a formal renewal petition, specifying requested tenure extension (e.g., 60 months) and officer remarks.
   - Dispatches `submitFdrRenewalAction(inst.id, tenure, remarks)` to update database status to `RENEWAL_REQUESTED`.
2. **Reviewer Assignment Modal (`FdrControlRoom.tsx` lines 172–219, 2158–2220):**
   - Triggered via `onAssignReviewer(fdrId)`.
   - Dispatches `POST /api/fdr/[fdrId]/assignments` which executes `assignReviewerToInstrument` inside an atomic Prisma PostgreSQL transaction.

---

## 2. Route & Navigation Mapping

### 2.1 Navigation Registration
In `src/lib/navigation.ts`, the Maturity Radar is registered under the `MATURITY_RELEASE` section:

```typescript
{
  id: "maturity-radar",
  name: "Maturity Radar",
  href: "/fdr?tab=maturity",
  tabKey: "maturity",
  badge: "14 Due",
  badgeVariant: "amber",
  section: "MATURITY_RELEASE",
  shortcut: "2",
  iconName: "crosshair",
  description: "Early-warning tracking for 30/60/90-day expiry horizons and renewal reminders",
}
```

### 2.2 Route Dispatches & Keyboard Shortcuts
- **URL Route:** `/fdr?tab=maturity`
- **Keyboard Shortcut:** Key `'2'` (via global shortcut listener in `AppShell` / `FdrControlRoom.tsx`).
- **Breadcrumb Hierarchy:** `Institutional Portal > Maturity & Release > Maturity Radar`.
- **Cross-Route Navigation Handlers:**
  - `onSelectInstrument(fdrId)` $\rightarrow$ `router.push('/fdr?tab=lifecycle&fdrId=' + fdrId)`
  - `onOpenWorkbench(fdrId)` $\rightarrow$ `router.push('/fdr?tab=workbench&fdrId=' + fdrId)`
  - Row click on table row $\rightarrow$ `onSelectInstrument(inst.id)` (navigates to Lifecycle tab).
  - Stop propagation is applied on row action buttons to prevent unintentional tab switches.

---

## 3. Data-Source & DTO Mapping

### 3.1 Primary Data Feed & Flow
`MaturityRadarView` receives its data as props from `FdrControlRoom.tsx`, which receives `initialData: CommandCenterMetricsDto` loaded at server render time via `getCommandCenterMetrics()` in `src/lib/fdr/service.ts`.

| Entity / Property | Source File | Authoritative Type | Description / Contract |
| :--- | :--- | :--- | :--- |
| `instruments` | `calculations.ts` / `service.ts` | `FdrInstrumentDto[]` | Filtered list of active security deposits (excludes superseded and released instruments). |
| `followUpTasks` | `lifecycleService.ts` | `MaturityFollowUpTask[]` | Computed dynamically via `evaluateMaturityFollowUpTasks(instruments)`. |
| `horizonStats` | `MaturityRadarView.tsx` | Object with 6 buckets | Aggregates counts and total INR amounts across the 6 maturity horizons. |
| `uniqueInstitutions` | `MaturityRadarView.tsx` | `[string, string][]` | Unique map of `[institutionId, institutionName]` derived from instruments. |
| `assignments` | `lifecycleService.ts` | `inMemoryAssignmentsVault` / `FdrAssignment` | Reviewer assignment details attached to follow-up tasks. |

### 3.2 Key DTO Contracts (`src/lib/fdr/types.ts`)

#### `FdrInstrumentDto`
```typescript
export interface FdrInstrumentDto {
  id: string;
  institutionId: string;
  institutionName: string;
  fdrNumber: string;
  bankName: string;
  branchName: string;
  ifscCode: string;
  amount: number; // in INR
  issueDate: string; // ISO string
  maturityDate: string; // ISO string
  tenureMonths: number;
  interestRate: number; // Percentage
  jointHolderName: string;
  isLienMarked: boolean;
  lienConfirmedAt?: string | null;
  verificationState: FdrVerificationState; // PENDING | VERIFIED | DEFICIENT | REJECTED
  administrativeState: FdrAdministrativeState; // PLEDGED_ACTIVE | MATURED_PENDING_ACTION | RENEWED | RELEASE_PENDING | RELEASED | FORFEITED_ENCASHED
  renewalState: FdrRenewalState; // ORIGINAL | RENEWAL_REQUESTED | RENEWAL_IN_PROGRESS | RENEWED_ACTIVE | REPLACED_SUPERSEDED
  predecessorId?: string | null;
  daysToMaturity: number;
  maturityStatus: "EXPIRED" | "CRITICAL_30D" | "WARNING_60D" | "NORMAL";
  documentsCount: number;
  alertsCount: number;
  createdAt: string;
  updatedAt: string;
}
```

#### `MaturityFollowUpTask`
```typescript
export interface MaturityFollowUpTask {
  id: string;
  fdrId: string;
  fdrNumber: string;
  institutionId: string;
  institutionName: string;
  daysToMaturity: number;
  maturityDate: string;
  maturityStatus: "EXPIRED" | "CRITICAL_30D" | "WARNING_60D" | "NORMAL";
  missingRenewalEvidence: boolean;
  pendingReplacementReview: boolean;
  assignedOfficer: string | null;
  recommendedAction: string;
  priority: "HIGH" | "MEDIUM" | "LOW";
}
```

---

## 4. Exact Maturity Boundary Semantics

### 4.1 Authoritative Boundary Definitions
The codebase enforces strict, deterministic mathematical boundaries for maturity horizons across `src/lib/fdr/calculations.ts`, `src/lib/fdr/service.ts`, `src/lib/fdr/lifecycleService.ts`, and `src/components/fdr/MaturityRadarView.tsx`.

The six mutually exclusive horizon buckets are defined as follows:

| Horizon Name | Code Condition | Math Interval | Priority / Category | Statutory Operational Meaning |
| :--- | :--- | :--- | :--- | :--- |
| **Expired / Overdue** | `daysToMaturity <= 0` | $(-\infty, 0]$ | `HIGH` / Lock-in broken | Instrument has passed its maturity date or is maturing today ($D=0$). Statutory lock-in is broken without approved replacement or release clearance. |
| **Critical 30D** | `daysToMaturity > 0 && daysToMaturity <= 30` | $(0, 30]$ | `HIGH` / Urgent notice | Instrument matures within 30 days. Mandates immediate formal notice to institution registrar requesting renewal advice or rollover certificate. |
| **Warning 60D** | `daysToMaturity > 30 && daysToMaturity <= 60` | $(30, 60]$ | `MEDIUM` / Early monitor | Instrument enters 31–60 day window. Institutional compliance officer is alerted to initiate bank rollover discussions. |
| **Horizon 90D** | `daysToMaturity > 60 && daysToMaturity <= 90` | $(60, 90]$ | Routine / Planning stage | Instrument enters 61–90 day quarterly planning cycle. Scheduled for portfolio rollover review. |
| **Horizon 180D** | `daysToMaturity > 90 && daysToMaturity <= 180` | $(90, 180]$ | Scheduled audit | Instrument matures within semi-annual audit horizon (91–180 days). Verified against institutional annual compliance records. |
| **Beyond 180D** | `daysToMaturity > 180` | $(180, \infty)$ | Statutory compliant | Long-term active deposit (> 180 days remaining). Full statutory compliance with no immediate administrative action needed. |

### 4.2 Invariant Guarantees
1. **Inclusive Upper Bounds & Exclusive Lower Bounds:**
   - In all intervals $(A, B]$, the lower bound $A$ is strictly exclusive ($> A$) and the upper bound $B$ is inclusive ($\le B$).
   - Example: An instrument with exactly 30 days left (`daysToMaturity === 30`) is categorized as **Critical 30D**, NOT Warning 60D.
   - Example: An instrument with exactly 60 days left (`daysToMaturity === 60`) is categorized as **Warning 60D**, NOT Horizon 90D.
2. **Day Zero ($D = 0$) Semantics:**
   - Day zero is evaluated as `daysToMaturity <= 0`. On the exact day of maturity, the instrument has reached tenure completion and is categorized as `EXPIRED` / `MATURED`.
3. **Partition Invariance (Zero Overlap, Zero Gap):**
   - Every active instrument falls into exactly one horizon.
   - The sum of counts across the 6 horizon buckets strictly equals the total count of active instruments:
     $$N_{\text{total}} = N_{\le 0} + N_{1\text{--}30} + N_{31\text{--}60} + N_{61\text{--}90} + N_{91\text{--}180} + N_{> 180}$$
   - The sum of amounts across the 6 horizon buckets strictly equals the total active pledged capital.

---

## 5. Date and Timezone Behavior

### 5.1 Date Parsing & Countdown Formula
The authoritative date difference calculation is defined in `src/lib/fdr/calculations.ts` (lines 10–13):

```typescript
export function calculateDaysDifference(targetDate: Date, baseDate: Date = new Date()): number {
  const diffTime = targetDate.getTime() - baseDate.getTime();
  return Math.ceil(diffTime / (1000 * 60 * 60 * 24));
}
```

### 5.2 Millisecond Precision & `Math.ceil` Rounding
- The difference in epoch milliseconds is divided by $86,400,000$ ($1000 \times 60 \times 60 \times 24$).
- `Math.ceil` ensures that any remaining fractional day counts towards the remaining horizon:
  - If target date is tomorrow at 00:00:00 UTC and `baseDate` is today at 12:00:00 UTC, diff is $+0.5$ days $\rightarrow$ `Math.ceil(0.5) = 1` day.
  - If target date was yesterday at 00:00:00 UTC and `baseDate` is today at 12:00:00 UTC, diff is $-1.5$ days $\rightarrow$ `Math.ceil(-1.5) = -1` day (overdue by 1 day).
  - If target date is today at 00:00:00 UTC and `baseDate` is today at 12:00:00 UTC, diff is $-0.5$ days $\rightarrow$ `Math.ceil(-0.5) = -0` (evaluated as $\le 0$).

### 5.3 Timezone Handling & Single-Source Precomputation
- In PostgreSQL (`prisma/schema.prisma`), dates are stored as `DateTime` (`TIMESTAMP(3) WITHOUT TIME ZONE`).
- In `src/lib/fdr/service.ts` (lines 102–108), `daysToMaturity` and `maturityStatus` are precomputed on the server during database mapping.
- This prevents client-side timezone skew: the client UI consumes the authoritative integer `daysToMaturity` from `FdrInstrumentDto`, ensuring identical countdowns across all officer workstations regardless of local browser timezone.
- For date formatting, `formatDate(val: string)` safely wraps `new Date(val).toLocaleDateString("en-IN", ...)` inside a `try / catch` block, gracefully falling back to the raw string if corrupted.

---

## 6. Lifecycle & Replacement Lineage

### 6.1 State Machine Transitions
An FDR instrument traverses three orthogonal lifecycle state machines:

```mermaid
stateDiagram-v2
    direction LR
    [*] --> ORIGINAL: New FDR Created
    ORIGINAL --> RENEWAL_REQUESTED: Renewal Submitted
    RENEWAL_REQUESTED --> RENEWAL_IN_PROGRESS: Scrutiny Underway
    RENEWAL_IN_PROGRESS --> RENEWED_ACTIVE: Renewal Confirmed
    RENEWED_ACTIVE --> REPLACED_SUPERSEDED: Rollover Instrument Issued
    REPLACED_SUPERSEDED --> [*]

    state AdministrativeState {
        direction LR
        PLEDGED_ACTIVE --> MATURED_PENDING_ACTION: D <= 0 Reached
        MATURED_PENDING_ACTION --> RENEWED: Extension Granted
        MATURED_PENDING_ACTION --> RELEASE_PENDING: Lock-in Cleared
        RELEASE_PENDING --> RELEASED: Scrutiny Board Approval
        MATURED_PENDING_ACTION --> FORFEITED_ENCASHED: Statutory Default
    }
```

### 6.2 Predecessor / Successor Lineage Invariant
In accordance with AICTE institutional governance regulations:
- **Historical Immutability:** Historical FDR certificates and records are **NEVER overwritten or deleted**.
- **Lineage Pointer:** When an FDR reaches maturity and the institution submits a replacement FDR certificate, a new instrument record is created in PostgreSQL with `predecessorId` pointing to the old instrument (`prisma/schema.prisma` lines 180–184).
- **Archival State:** The original predecessor transitions to `renewalState: "REPLACED_SUPERSEDED"`.
- **UI Representation:** `MaturityRadarView.tsx` identifies successor instruments via `inst.predecessorId` and renders a prominent badge: `↳ Replaced Predecessor` (lines 594–598).
- **Navigation to Lineage Graph:** Clicking "Lifecycle" on any row directly routes to `/fdr?tab=lifecycle&fdrId=${fdrId}`, where `InstrumentLifecycleExplorer.tsx` renders the full graphical lineage tree (predecessors, current, successors).

### 6.3 Crucial Workflow Distinctions
The interface must maintain crystal-clear semantic distinctions:
1. **Matured vs Overdue:**
   - *Matured ($D \le 0$):* Tenure has elapsed. If a renewal request is already registered (`RENEWAL_REQUESTED`), it is actively being processed.
   - *Overdue ($D \le 0$ with no renewal):* Flagged with `missingRenewalEvidence: true`, requiring immediate show-cause notice.
2. **Expiring vs Already Matured:**
   - *Expiring ($0 < D \le 30$):* Advance statutory 30-day notice period.
   - *Already Matured ($D \le 0$):* Post-tenure compliance breach.
3. **Renewed Active vs Replaced Superseded:**
   - *Renewed Active (`RENEWED_ACTIVE`):* Current valid pledge under joint lien.
   - *Replaced Superseded (`REPLACED_SUPERSEDED`):* Archived predecessor. Must be excluded from active capital aggregation.
4. **Released vs Pending Release:**
   - *Pending Release (`RELEASE_PENDING`):* Petition under committee review; funds remain under lien.
   - *Released (`RELEASED`):* Formal NOC issued, lien revoked, funds disbursed.

---

## 7. Show-Cause Workflow Analysis

### 7.1 Automated Follow-Up Task Generation
In `src/lib/fdr/lifecycleService.ts` (lines 61–120), `evaluateMaturityFollowUpTasks` automatically analyzes all active instruments and generates prioritized regulatory tasks:

```typescript
const isExpired = inst.daysToMaturity <= 0;
const isCritical30D = inst.daysToMaturity > 0 && inst.daysToMaturity <= 30;
const isWarning60D = inst.daysToMaturity > 30 && inst.daysToMaturity <= 60;
const missingRenewalEvidence = (isExpired || isCritical30D) && inst.renewalState !== "RENEWED_ACTIVE";
const pendingReplacementReview = inst.renewalState === "RENEWAL_REQUESTED" || !!inst.predecessorId;
```

### 7.2 Priority and Recommended Actions
- **Expired ($D \le 0$):**
  - Priority: `HIGH`
  - Action: `"Dispatch immediate encashment or forfeiture show-cause notice; request renewal certificate."`
- **Critical ($0 < D \le 30$):**
  - Priority: `HIGH`
  - Action: `"Issue statutory 30-day renewal deadline notice to institution registrar."`
- **Warning ($30 < D \le 60$):**
  - Priority: `MEDIUM`
  - Action: `"Alert institutional compliance officer of upcoming maturity horizon."`
- **Replacement Review Pending (`RENEWAL_REQUESTED` or `predecessorId`):**
  - Priority: `MEDIUM`
  - Action: `"Scrutinize uploaded renewal advice or replacement certificate against master ledger."`

### 7.3 Existing Workflow Gaps
1. **Notice Dispatch Action Missing:** While the follow-up task card highlights the recommendation (e.g. "Dispatch immediate encashment or forfeiture show-cause notice"), there is no direct CTA button to dispatch or preview a statutory notice template.
2. **Reviewer Assignment Feedback:** Officers can click "Assign" to assign a colleague, but the modal is rendered in the parent page using raw markup.
3. **Queue Truncation:** The current view uses `followUpTasks.slice(0, 3)` (line 373), arbitrarily hiding tasks beyond the first three without a "View all" toggle or pagination.

---

## 8. Financial Aggregation & Double-Counting Assessment

### 8.1 Authoritative Capital Under Custody
In `src/lib/fdr/calculations.ts` (lines 29–35), `compileMetricsPayload` establishes the strict rule for portfolio capital:

```typescript
// Exclude superseded/archived historical instruments from active counts
const activeInstruments = instruments.filter(
  (i) => i.renewalState !== "REPLACED_SUPERSEDED" && i.administrativeState !== "RELEASED"
);

const totalPledgedCapital = activeInstruments.reduce((acc, curr) => acc + curr.amount, 0);
```

### 8.2 Double-Counting Prevention
- When an FDR matures and is replaced by a successor instrument of equal or higher value, the predecessor is updated to `renewalState = "REPLACED_SUPERSEDED"`.
- If both the predecessor and successor were counted, the institution's pledged capital would appear doubled (e.g., ₹35 Lakhs + ₹35 Lakhs = ₹70 Lakhs instead of ₹35 Lakhs).
- **Protection in Parent:** `FdrControlRoom.tsx` receives `data.instruments` where `compileMetricsPayload` has already filtered out `REPLACED_SUPERSEDED` and `RELEASED` records.
- **Protection in MaturityRadarView:** In `MaturityRadarView.tsx`, the 6 horizon metrics calculate sums using `instruments.filter(...)`. Because `instruments` is pre-filtered, double-counting is prevented.
- **Stage 3D.2 Defensive Guard:** In the modernized view, we will maintain explicit defensive filtering to ensure that even if raw instrument lists are passed, superseded or released instruments cannot distort horizon capital totals.

---

## 9. Officer Workflow & Usability Findings

### 9.1 Officer Personas & Key Questions
An institutional regulatory scrutiny officer opening the Maturity Radar needs immediate, low-friction answers to five operational questions:
1. *Which FDRs have already broken statutory lock-in today?* (Immediate show-cause / encashment candidates).
2. *Which instruments expire within the 30-day statutory notice horizon?* (Registrar reminder notices).
3. *Which institutions have submitted renewal petitions that require scrutiny?*
4. *Are any high-value instruments unassigned to a scrutiny officer?*
5. *Can I filter instantly by bank, institution, or urgency level without page reloading?*

### 9.2 Current Strengths
- The 6 interactive horizon metric tiles serve dual purposes: high-level KPI telemetry and one-click table filters.
- Immediate visual indicators (`Overdue (Xd)`, `d left`) give clear temporal context.
- Predecessor indicator (`↳ Replaced Predecessor`) provides traceability to historical lineage.

### 9.3 Current Weaknesses & UX Friction
1. **Raw Tailwind Gradients & Arbitrary Colors:**
   - Uses hardcoded styles like `bg-gradient-to-br from-rose-100 via-white to-red-100`, `border-[#3758F9]`, `border-amber-300/80` instead of Phase 1 design tokens.
2. **Missing Phase 1 Primitives:**
   - Does not use `MetricCard`, `Badge`, `Button`, `Table`, `Select`, or `SearchInput` from `@/components/ui`.
3. **Cluttered Filter Bar:**
   - Five raw `<select>` elements and one `<input>` are packed horizontally without cohesive design token styling or mobile responsiveness.
4. **Follow-Up Queue Bottleneck:**
   - Only 3 tasks are shown (`slice(0, 3)`), hiding remaining critical tasks.
5. **Abrupt Scrolling:**
   - Clicking a horizon tile executes `scrollToTable()`, causing an abrupt jump that disorients officers on smaller laptop screens.

---

## 10. Responsive & Accessibility Findings

### 10.1 Responsive Behavior Breakdown
| Viewport Width | Device Target | Current Behavior | Issues & Audit Findings |
| :--- | :--- | :--- | :--- |
| **1440px / 1280px** | High-Res Desktop / Laptop | 6-column grid for horizon tiles; wide master table. | Displays well, but lacks Phase 1 token consistency and focus ring standards. |
| **1024px** | iPad Pro / Small Laptop | 3-column grid for horizon tiles (`md:grid-cols-3`); 2-column follow-up desk. | Filter bar begins wrapping awkwardly; table cells compress bank and institution names. |
| **768px** | iPad / Tablet Portrait | 3-column grid for horizon tiles; stacked follow-up tasks. | Filter bar drops to multiple uneven rows. Table requires horizontal scroll. |
| **390px / 360px** | Modern Mobile (iPhone/Pixel) | 2-column grid (`grid-cols-2`). | Horizon cards become cramped; currency formatting (`₹35.00 Lakh`) wraps awkwardly; buttons have insufficient touch padding. |
| **320px** | Small Mobile (SE / Folded) | 2-column grid; elements overflow. | High risk of text clipping; table overflows with substantial horizontal panning. |

### 10.2 Accessibility & WCAG AA Deficiencies
1. **Interactive Buttons Missing Accessible Semantics:**
   - The 6 horizon metric selector tiles are `<button type="button">`, but lack `aria-pressed={horizonFilter === "..."}`. Screen readers cannot tell which horizon is actively filtering the table.
2. **Unlabeled Color Dots:**
   - The urgency indicators (`bg-rose-500 animate-pulse`, `bg-amber-500`) convey state via color alone without textual equivalents or `aria-label`.
3. **Table Headers Lack Scope:**
   - `<th>` elements lack `scope="col"`, hindering screen reader table traversal.
4. **Pagination Button Semantics:**
   - "Previous" and "Next" buttons lack `aria-label="Go to previous page"` and rely on disabled opacity without `aria-disabled`.
5. **Color Contrast:**
   - Light-mode text such as `text-yellow-700` on `bg-yellow-50` fails WCAG AA 4.5:1 contrast requirements. Must migrate to tokenized semantic colors (`text-amber-800 dark:text-amber-300`).

---

## 11. Proposed Component Architecture

The modernized `MaturityRadarView.tsx` will be refactored into a cohesive, modular architecture leveraging Phase 1 UI primitives:

```
src/components/fdr/MaturityRadarView.tsx
  │
  ├── 1. Header & Live Telemetry Strip
  │     ├── Title: "Maturity Radar & Early-Warning Register"
  │     ├── Subtitle: "Institutional tenure monitoring & statutory lock-in compliance"
  │     └── StatusIndicator (Phase 1) with "Live Telemetry Active"
  │
  ├── 2. Operational KPI Metric Tiles (6 Horizon Selectors)
  │     ├── Reusable HorizonTile using Phase 1 Card & design tokens
  │     ├── Explicit aria-pressed state & ring-brand-500 active indicator
  │     ├── Tokenized status badges: rose (Expired), amber (Critical), yellow/orange (Warning), blue (Horizon 90), indigo (Horizon 180), emerald (Beyond 180)
  │     └── Accessible numeric formatting via tabular-nums
  │
  ├── 3. Statutory Maturity Follow-Up Queue Desk
  │     ├── Phase 1 Card with border-amber-200 dark:border-amber-900/40
  │     ├── Header with task count badge and priority distribution
  │     ├── Expandable / paginated task card deck (showing all active tasks with toggle)
  │     ├── TaskCard with Phase 1 Badge (HIGH / MEDIUM priority)
  │     ├── Institutional metadata and recommended action
  │     └── Action buttons using Phase 1 Button ("Lifecycle Dossier" & "Assign Reviewer")
  │
  ├── 4. Multi-Faceted Filter Controls Bar
  │     ├── Phase 1 SearchInput for unified text query
  │     ├── Phase 1 Select controls for Institution, Horizon, Administrative State, Verification State, Assignment
  │     └── "Reset Filters" action button when non-default filters are active
  │
  └── 5. Master Radar Table with Accessible Pagination
        ├── Phase 1 Table (TableHeader, TableRow, TableHead, TableBody, TableCell)
        ├── Clear column prioritization with scope="col"
        ├── Predecessor lineage pill (Phase 1 Badge variant="brand")
        ├── Lien & Verification status badges (Phase 1 StatusIndicator & Badge)
        ├── Action buttons using Phase 1 Button / IconButton
        └── Phase 1 pagination with accessible page count and disabled states
```

---

## 12. Files Proposed for Stage 3D.2 Implementation

| File Path | Nature of Change | Preservation Requirement |
| :--- | :--- | :--- |
| `src/components/fdr/MaturityRadarView.tsx` | **Primary Implementation:** Full modernization with Phase 1 primitives (`Card`, `MetricCard`, `Badge`, `Button`, `Table`, `Select`, `SearchInput`). | Preserve all existing filter logic, calculation invariants, horizon boundaries, and callback interfaces. |
| `src/app/fdr/FdrControlRoom.tsx` | **Targeted Dialog Polish:** Modernize the Renewal Modal and Assign Reviewer Modal to use Phase 1 `Dialog` and `Button` primitives. | Preserve all existing server actions (`submitFdrRenewalAction`, `/api/fdr/[fdrId]/assignments`), state hooks, and tab routing. |
| `src/lib/fdr/__tests__/phase3MaturityRadar.test.ts` | **New Test Suite:** Author dedicated unit and integration tests covering horizon boundaries, filter logic, follow-up priority, and double-counting prevention. | Zero modification to existing tests. |

---

## 13. Protected Files & Contracts

The following files and contracts are strictly protected and **must not be modified** during Stage 3D.2:

1. **Calculations & Math Logic:**
   - `src/lib/fdr/calculations.ts` — `calculateDaysDifference` and `compileMetricsPayload` must remain identical.
2. **Lifecycle Service & API Contracts:**
   - `src/lib/fdr/lifecycleService.ts` — `evaluateMaturityFollowUpTasks`, `assignReviewerToInstrument`, and assignment vault logic must remain untouched.
   - `src/lib/fdr/service.ts` — `getCommandCenterMetrics` and `submitFdrRenewalAction` must remain untouched.
3. **Domain Types & Database Schema:**
   - `src/lib/fdr/types.ts` — All DTOs, enums, and interfaces must remain intact.
   - `prisma/schema.prisma` & migrations — Database schema, relations, and enums are frozen.
4. **Core Engines:**
   - `src/lib/fdr/ocrEngine.ts`, `src/lib/fdr/riskEngine.ts`, `src/lib/fdr/auth.ts`.

---

## 14. Risks & Unresolved Questions

### 14.1 Identified Risks & Mitigations
1. **Client/Server Date Boundary Skew:**
   - *Risk:* If `daysToMaturity` were recalculated on the client using local machine time, a client in a different timezone crossing midnight might calculate $D=0$ while the server calculated $D=1$.
   - *Mitigation:* The UI strictly consumes the precomputed `inst.daysToMaturity` from `FdrInstrumentDto`, ensuring 100% deterministic consistency.
2. **Double-Counting Predecessor Capital:**
   - *Risk:* If an instrument dataset contains both predecessor (`REPLACED_SUPERSEDED`) and successor instruments, summing raw amounts would overstate central pledged capital.
   - *Mitigation:* `MaturityRadarView` will enforce a defensive filter: `i.renewalState !== "REPLACED_SUPERSEDED" && i.administrativeState !== "RELEASED"` when aggregating horizon statistics.
3. **Keyboard Navigation & Scroll Jumping:**
   - *Risk:* `scrollToTable()` causes abrupt jumps that fail WCAG motion guidelines and disorient keyboard users.
   - *Mitigation:* Replace abrupt scrolling with smooth, focused scrolling only when triggered by explicit user clicks, respecting `prefers-reduced-motion`.

### 14.2 Unresolved Design Questions for Review
1. *Show-Cause Direct Dispatch:* Should the follow-up queue provide a direct modal to generate a PDF Show-Cause Notice letter, or should it continue linking to the Lifecycle Explorer / Reviewer Assignment modal? *(Recommendation: Keep existing navigation in Stage 3D.2; add notice preview link in a later dedicated compliance phase).*
2. *Follow-Up Queue Pagination:* Should all follow-up tasks be displayed in an expandable accordion / carousel, or paginated in sets of 4? *(Recommendation: Provide a clean 3-card grid with a "View All (N) Tasks" toggle to expand the full queue).*

---

## 15. Recommended Implementation Sequence for Stage 3D.2

Following authorization, Stage 3D.2 will execute in the following disciplined sequence:

1. **Step 1: Workspace & Git Verification:** Verify `feature/fdr-ocr-ml`, HEAD `0a23c443705445ae7ea3fd31e6c6c6f925ddcef7`, and preserve all uncommitted work.
2. **Step 2: Component Refactoring (`MaturityRadarView.tsx`):**
   - Import Phase 1 UI primitives from `@/components/ui` (`Card`, `MetricCard`, `Badge`, `Button`, `Table`, `Select`, `SearchInput`, `StatusIndicator`).
   - Refactor the 6 horizon selector tiles to use tokenized card styling, `aria-pressed`, and accessible contrast colors.
   - Refactor the Statutory Follow-Up Desk to display prioritized cards with Phase 1 `Badge` and `Button`.
   - Refactor the filter controls to use Phase 1 `SearchInput` and accessible select styling.
   - Refactor the master radar table to use Phase 1 `Table` components with `scope="col"`, predecessor lineage indicators, and accessible pagination.
3. **Step 3: Dialog Modernization (`FdrControlRoom.tsx`):**
   - Modernize the Renewal and Reviewer Assignment dialogs using Phase 1 `Dialog` and `Button` primitives without modifying backend server actions.
4. **Step 4: Author Dedicated Test Suite:**
   - Create `src/lib/fdr/__tests__/phase3MaturityRadar.test.ts` to verify horizon boundary mathematical partitioning, filter permutations, predecessor exclusion, and UI rendering.
5. **Step 5: Rigorous Verification:**
   - Run TypeScript typecheck: `npx tsc --noEmit`.
   - Run full test suite: `node --test src/lib/fdr/__tests__/*.test.ts`.
   - Run Next.js production build: `npm run build`.
6. **Step 6: Deliver Implementation Report:**
   - Author `docs/ui-ux/phase-3-maturity-radar-implementation-report.md` documenting completed work and audit verification.

---

## 16. Audit Conclusion & Stop Condition

This audit completes the requirements of **Phase 3D.1**.
Zero application code, tests, database schemas, or API contracts have been modified.
The system is in a clean, fully verified state ready for Stage 3D.2 implementation upon user authorization.
