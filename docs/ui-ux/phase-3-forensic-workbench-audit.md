# FDR GUARDIAN AI — PHASE 3C.1
# FORENSIC WORKBENCH READ-ONLY AUDIT & ARCHITECTURE SPECIFICATION
## SIH 2026 | SIH26265

- **Project:** FDR Guardian AI — Institutional Security Deposit & Fixed Deposit Lifecycle Platform
- **Phase:** Phase 3C — Stage 3C.1 Forensic Workbench Forensic Audit & Component Architecture Review
- **Workspace:** `C:\Users\Kishore\OneDrive\Desktop\SIH 2026`
- **Branch:** `feature/fdr-ocr-ml`
- **Baseline Git HEAD:** `0a23c443705445ae7ea3fd31e6c6c6f925ddcef7`
- **Target Route:** `/fdr?tab=workbench`
- **Primary Container Component:** `src/app/fdr/FdrForensicWorkbench.tsx`
- **Status:** **STAGE 3C.1 COMPLETED — STRICTLY READ-ONLY AUDIT**

---

## 1. Executive Summary & Audit Mission

The Forensic Workbench operates as the primary investigative and verification environment for regulatory scrutiny officers inspecting Fixed Deposit Receipts (FDRs). While the Command Center (`/fdr?tab=overview`) provides executive portfolio surveillance and triage, the Forensic Workbench (`/fdr?tab=workbench`) provides deep, evidentiary scrutiny where automated AI extractions, computer-vision forensics, and external bank communications intersect with human regulatory judgement.

This audit evaluates the current implementation across:
- `src/app/fdr/FdrForensicWorkbench.tsx` (1,106 lines)
- `src/components/fdr/ForensicDocumentViewer.tsx` (608 lines)
- `src/components/fdr/workbench/MetadataFieldRow.tsx` (214 lines)
- `src/components/fdr/workbench/ForensicEvidenceCard.tsx` (346 lines)
- `src/components/fdr/EvidenceDiscrepancyWorkbench.tsx` (484 lines)

The objective is to establish how officers currently inspect documents, OCR extractions, confidence metrics, and forensic findings, identify UX and accessibility defects, and architect an institutional modernization roadmap without compromising evidence integrity, chain of custody, or statutory non-misrepresentation rules.

---

## 2. Existing Architecture & Component Hierarchy

### 2.1 Route Trace & Parent-Child Composition
```
src/app/layout.tsx (AppShell, Providers, Design System CSS variables)
  └── src/app/fdr/page.tsx (Server Component, fetches initial CommandCenterMetricsDto)
        └── src/app/fdr/FdrControlRoom.tsx (Client Component, handles route tab dispatch & sync)
              └── [currentTab === "workbench"]
                    └── src/app/fdr/FdrForensicWorkbench.tsx (Main Workbench Container, 1,106 lines)
                          │
                          ├── 1. Header & Instrument Switcher (Lines 393–524)
                          │     ├── FDR selector dropdown & "Return to Register" CTA
                          │     ├── Ingest Scan trigger & Bank Gateway Liaison launcher
                          │     └── Primary instrument identity strip (FDR No, Inst, Bank, Lien, Status)
                          │
                          ├── 2. Left Panel (50% Column): ForensicDocumentViewer.tsx (Lines 533–547)
                          │     ├── Document canvas toolbar (Zoom -/+, 1:1, Fit, Page navigator, Download)
                          │     ├── Layer toggles (⛶ Bounding Boxes, 🔬 ELA Overlay)
                          │     ├── Interactive drag-and-pan canvas (<object>/<iframe>/<img>)
                          │     └── SVG/Div Bounding Box overlay layer (word, seal, signature, field)
                          │
                          ├── 3. Right Panel (50% Column): Extracted Intelligence Ledger (Lines 552–900)
                          │     ├── Sub-Tab A: "Extracted Ledger" (11 MetadataFieldRow.tsx instances)
                          │     ├── Sub-Tab B: "Forensic Evidence" (ForensicEvidenceCard.tsx)
                          │     │     ├── Composite Forensic Risk Score Hero & Rule 14-B Notice
                          │     │     ├── Analyzer Diagnostics Matrix (OCR, QR, ELA, Seal/Sig)
                          │     │     ├── QR Cross-Validation Ledger (ZXing table)
                          │     │     ├── Document Metadata & EXIF Integrity
                          │     │     └── Active Forensic Findings List with Adjudicate CTAs
                          │     └── Sub-Tab C: "Scrutiny Timeline" (Stage 01–04 chronological history)
                          │
                          └── 4. Three Operational Modals (Lines 904–1104)
                                ├── Modal 1: Adjudicate Risk Finding (Decision, Justification >= 10 chars)
                                ├── Modal 2: Manual Field Correction (Override OCR, Justification >= 5 chars)
                                └── Modal 3: Bank Gateway Inquiry Simulation (MATCH, MISMATCH, TIMEOUT, etc.)
```

### 2.2 Route Discrepancy Note (`workbench` vs `discrepancies`)
- In `src/lib/navigation.ts`, two separate navigation items exist:
  * `id: "forensic-workbench"` (`href: "/fdr?tab=workbench"`, shortcut "3", icon "microscope") -> renders `FdrForensicWorkbench.tsx`.
  * `id: "discrepancy-workbench"` (`href: "/fdr?tab=discrepancies"`, icon "file-diff") -> renders `EvidenceDiscrepancyWorkbench.tsx`.
- While `EvidenceDiscrepancyWorkbench.tsx` offers a tabular comparison view of 5 core fields, `FdrForensicWorkbench.tsx` is the primary high-capability forensic canvas containing physical document rasterization, bounding box overlays, and multi-pipeline diagnostics. The Stage 3C modernization targets `FdrForensicWorkbench.tsx` while ensuring complete consistency with `EvidenceDiscrepancyWorkbench.tsx`.

---

## 3. Data-Source & API Contract Mapping

All forensic data flows through strongly-typed DTOs and authorized server actions:

| Operation | Service / Action | Backend / Database Contract | Return Types / DTOs |
| :--- | :--- | :--- | :--- |
| **Load Forensic Details** | `getFdrForensicDetailsAction(fdrId)` | Calls `getFdrDocuments(fdrId)`, `getFdrRiskEvaluationServerAction(fdrId)`, and `getBankVerificationHistoryAction(fdrId)` | `{ documents: DocumentDto[], findings: RiskFindingDto[], compositeRisk: CompositeRiskScoreDto, bankVerifications: BankVerificationResponseDto[] }` |
| **Physical File Access** | `GET /api/fdr/[fdrId]/documents/[documentId]/download` | Streams document bytes from storage vault; enforces `x-user-role` and `x-user-id` session headers | Binary Stream (`application/pdf`, `image/png`, `image/jpeg`) |
| **Adjudicate Finding** | `resolveRiskFindingServerAction(params)` | Updates `prisma.fdrRiskFinding`, revalidates `/fdr`, logs audit event | `{ success: boolean, finding?: RiskFindingDto, error?: string }` |
| **Field Correction** | `submitFieldCorrectionAction(params)` | Creates `prisma.fieldCorrection`, records audit trail, updates extraction candidate | `{ success: boolean, correction?: FieldCorrectionDto, error?: string }` |
| **Bank Gateway Inquiry** | `requestBankVerificationAction(params)` | Connects to SFMS adapter or simulation provider; records bank inquiry response | `BankVerificationResponseDto` |

---

## 4. Officer Workflow Assessment

### 4.1 The Officer Scrutiny Journey
```
[Select Instrument] ──> [Open Vault Scan] ──> [Inspect OCR Fields] ──> [Compare with Register]
         │
         ├───> [Jump to Bounding Box on Canvas] ──> [Submit Manual Field Correction]
         │
         ├───> [Inspect ELA Compression Anomaly & QR Decoded Payload]
         │
         └───> [Adjudicate Finding] ──> [Bank Gateway Inquiry] ──> [Endorse Statutory Lien]
```

### 4.2 Identified Workflow Bottlenecks & Cognitive Friction
1. **Sub-Tab Cognitive Silos:** Extracted Fields, Forensic Findings, and Audit Timeline are sequestered into three separate sub-tabs in a fixed-height 720px right container. When reviewing a field discrepancy (e.g., Extracted Principal of ₹3,50,000 vs. Registered ₹35,00,000), the officer must click away from the fields tab to the findings tab to inspect the associated risk finding!
2. **Fixed Height Nested Scrolling:** The document viewer and intelligence ledger both enforce `h-[720px]`. On standard laptops (768px–800px vertical viewports), this forces double scrollbars (page scroll + inner panel scroll), resulting in frustrating scroll-trapping.
3. **Cramped Instrument Header:** The instrument selector is a simple HTML `<select>` inside a crowded flex row that lacks clear visual indication of which instruments have critical findings, overdue maturities, or missing liens.
4. **Disconnection Between Canvas & Intelligence:** While clicking "jump to bounding box" highlights a box on the canvas, clicking a box on the canvas does not automatically focus or scroll to the corresponding field in the ledger.

---

## 5. OCR Presentation Assessment

The current workbench compares 11 fields between submitted records and OCR extractions:
1. Institution Legal Name
2. Institution Identification Code (Registry anchor, non-OCR)
3. FDR Certificate / Reference Number
4. Issuing Scheduled Commercial Bank
5. Issuing Bank Branch
6. Core Banking IFSC Code
7. Extracted Security Deposit Amount
8. Certificate Issue Date
9. Statutory Maturity Date
10. Contracted Interest Rate
11. Joint Holder / Regulatory Lien Beneficiary

### Evaluation of Strengths & Gaps
- **Strengths:**
  - Clear side-by-side presentation of Extracted vs. Submitted values.
  - Granular `mismatchExplanation` for value conflicts.
  - Manual field correction modal enforces compliance justifications (&ge;5 chars) and audit lineage.
- **Critical Gaps:**
  - **Confidence Status Absence:** Confidence is rendered only as a raw percentage (`98% OCR`) rather than communicating the authoritative semantic status (`HIGH_CONFIDENCE`, `MEDIUM_CONFIDENCE`, `LOW_CONFIDENCE`, `NEEDS_REVIEW`).
  - **No Character-Level Diffing:** Discrepant values are displayed as plain strings without highlighting exactly which characters or numerals differ.
  - **Non-OCR Field Conflation:** "Institution Identification Code" is an internal regulatory registry key, not an OCR-extracted string; its inclusion alongside OCR fields without clear category labeling causes officer confusion.

---

## 6. Forensic Evidence & Integrity Communication Assessment

In strict accordance with institutional scrutiny principles, the existing workbench establishes clear regulatory guardrails:

| Evidentiary Principle | Current Implementation | Audit Findings & Recommendations |
| :--- | :--- | :--- |
| **SHA-256 Checksum** | Shown in toolbar download tooltip and timeline Stage 01. | Correctly treated as document byte integrity, not proof of bank authenticity. **Recommendation:** Make the 64-char SHA-256 hash explicitly visible with a 1-click copy action in an Evidence Provenance panel. |
| **OCR Confidence** | Displayed as numeric percentage with disclaimer. | Measures extraction accuracy only. Correctly reminds officers that high OCR confidence does not validate document genuineness. |
| **Error Level Analysis (ELA)** | Toggle overlay on canvas; summary metrics in evidence card. | Explicitly labeled: *"Screening heuristic • Not proof of forgery"*. Correctly prevents automated fraud determinations based solely on compression variance. |
| **QR Code Cross-Validation** | ZXing decoding with field comparison table. | Explicitly labeled as cross-validation heuristic. Correctly reflects that a QR code does not prove issuing bank authority. |
| **Seal & Signature Detection** | Visual region candidate boxes with confidence. | Explicitly labeled: *"Experimental heuristic • Non-probative"*. Clarifies that bounding boxes identify graphical shapes, not legal execution. |
| **Bank Gateway Verification** | Simulation modal with 6 scenarios (`MATCH`, `AMOUNT_MISMATCH`, etc.). | Explicitly badged as `SANDBOX` or `SIMULATION NOTICE`. Invariant tests strictly prohibit representing sandbox data as live bank verification. |

---

## 7. Existing UI Defects, Code Smells & Clutter Factors

1. **Complete Bypass of Phase 1 UI Primitives:**
   - Zero imports from `@/components/ui`.
   - The file relies entirely on hardcoded hex colors (`#3758F9`, `#111827`, `#6B7280`, `#E5E7EB`, `#F9FAFB`), raw HTML `<select>`, `<button>`, and unstyled `<textarea>` elements.
   - Over 25 raw inline SVG elements duplicate icons already standardized in `src/components/ui/icons.tsx`.
2. **Inaccessible Custom Modals:**
   - Modals use raw `<div>` with `fixed inset-0 z-50` rather than the accessible Phase 1 `Dialog` primitive. They lack keyboard focus trapping, `Escape` key dismissal listeners, and ARIA dialog semantics.
3. **Rigid Viewport Assumptions:**
   - Hardcoded `h-[720px]` creates severe layout breaking on screens smaller than 1440px wide or 900px high.
4. **Toolbar Button Overflow:**
   - In `ForensicDocumentViewer.tsx`, the top viewer toolbar hosts 12 buttons and indicators in a single flex row that wraps chaotically into 3 to 4 lines on mobile/tablet viewports (<1024px).

---

## 8. Responsive & Accessibility Findings

| Viewport Dimension | Current Behavior & Defect | Target Modernization Behavior |
| :--- | :--- | :--- |
| **1440px (Desktop)** | 50/50 split works, but fixed 720px height induces nested inner scrollbars. | Dynamic viewport height (`calc(100vh - 260px)`) with zero nested outer page scroll. |
| **1280px (Laptop)** | Horizontal margins pinch; right panel sub-tabs wrap tightly. | Fluid split (52% canvas / 48% intelligence) with optimized typography. |
| **1024px (Tablet Landscape)** | Stacks vertically into two 720px blocks (1440px+ total height), requiring heavy scrolling. | Collapsible side-by-side or sticky canvas with tabbed bottom drawer. |
| **768px (Tablet Portrait)** | Toolbar wraps into 3 lines; canvas touch-pan conflicts with page scroll. | Responsive toolbar with compact icon buttons; touch gestures isolated with CSS `touch-action: none`. |
| **390px / 360px / 320px (Mobile)** | Viewer controls overflow screen; bounding boxes become misaligned; modals clip. | Mobile-optimized viewer mode; full-screen dialogs; horizontal swipe tabs. |

### Accessibility Compliance Gaps (WCAG 2.2 AA)
- **Keyboard Navigation:** Bounding boxes on the canvas lack keyboard focus rings (`tabindex="0"` and `focus-visible:ring-2`).
- **Color Contrast:** Low-contrast text (`text-[#6B7280]` on `bg-[#F9FAFB]`, ratio ~3.8:1) fails WCAG AA minimum 4.5:1.
- **Screen Reader Announcements:** Dynamic layer toggles (ELA on/off, Bounding Boxes on/off, Zoom level) lack `aria-live="polite"` status updates.

---

## 9. Proposed Component Architecture (Stage 3C.2 Blueprint)

```
┌────────────────────────────────────────────────────────────────────────┐
│ 1. WORKBENCH CONTEXT HEADER & INSTRUMENT SUMMARY (Card variant="elev.") │
│    - FDR Ref & Institution Identity (Big mono font, Bank, Branch, IFSC)│
│    - Eligible Principal under Lien (Big tabular-nums)                  │
│    - Verification State, Lien Endorsement, and Composite Risk Badges   │
│    - Instrument Quick-Switch Selector & "+ Ingest Scan" Primary Action │
└────────────────────────────────────────────────────────────────────────┘
┌──────────────────────────────────┬─────────────────────────────────────┐
│ 2. PHYSICAL DOCUMENT CANVAS      │ 3. INTELLIGENCE & SCRUTINY HUB      │
│    (ForensicDocumentViewer)      │    (Phase 1 Tabs: Fields, Evidence) │
│    - Fluid viewport height       │    ──────────────────────────────── │
│    - Compact Phase 1 toolbar:    │    Tab 1: OCR Field Comparison      │
│      Zoom, 1:1, Fit, Page nav    │      - 11 fields with side-by-side  │
│    - Bounding Boxes & ELA toggle │      - Semantic confidence badge    │
│    - PDF / Image / Empty states  │      - Bounding box jump action     │
│    - Verified SHA-256 vault link │      - Manual correction trigger    │
│    - Touch & pan gesture support │    ──────────────────────────────── │
│                                  │    Tab 2: Forensic Evidence Matrix  │
│                                  │      - Composite risk score & tier  │
│                                  │      - ELA heuristic profile        │
│                                  │      - QR cross-validation ledger   │
│                                  │      - Active findings & Adjudicate │
│                                  │    ──────────────────────────────── │
│                                  │    Tab 3: Provenance & Audit Trail  │
│                                  │      - 64-char SHA-256 with copy    │
│                                  │      - Chronological review history │
└──────────────────────────────────┴─────────────────────────────────────┘
┌────────────────────────────────────────────────────────────────────────┐
│ 4. ACCESSIBLE REGULATORY ACTION DIALOGS (Phase 1 Dialog Primitives)    │
│    - Adjudicate Finding Dialog (4 formal decisions + justification)    │
│    - Manual Field Correction Dialog (Audit logging + justification)    │
│    - Bank Gateway Liaison Dialog (Simulation isolation preserved)      │
└────────────────────────────────────────────────────────────────────────┘
```

---

## 10. Files Proposed for Modification (Stage 3C.2)

1. `src/app/fdr/FdrForensicWorkbench.tsx` (Container layout, header, responsive grid, Phase 1 tabs & dialogs).
2. `src/components/fdr/ForensicDocumentViewer.tsx` (Toolbar responsiveness, Phase 1 icon buttons, accessibility).
3. `src/components/fdr/workbench/MetadataFieldRow.tsx` (Phase 1 tokens, semantic confidence badges, contrast).
4. `src/components/fdr/workbench/ForensicEvidenceCard.tsx` (Phase 1 `Card`, `Badge`, `Button`, and diagnostic grid).

---

## 11. Strictly Protected Files & Dependencies (ZERO Changes Permitted)

- `src/lib/fdr/service.ts`
- `src/lib/fdr/lifecycleService.ts`
- `src/lib/fdr/calculations.ts`
- `src/lib/fdr/ocrEngine.ts`
- `src/lib/fdr/riskEngine.ts`
- `prisma/schema.prisma` and database migrations
- All API route handlers (`src/app/api/...`)
- No new external npm packages or dependencies may be added.

---

## 12. Recommended Implementation Sequence for Stage 3C.2

1. **Step 1 — Field Rows & Evidence Cards:** Refactor `MetadataFieldRow.tsx` and `ForensicEvidenceCard.tsx` to adopt Phase 1 tokens, semantic status badges, and accessible contrast.
2. **Step 2 — Document Viewer Toolbar & Canvas:** Refactor `ForensicDocumentViewer.tsx` to use Phase 1 `Button`, `IconButton`, Lucide icons, responsive toolbar wrapping, and accessible bounding box interactions.
3. **Step 3 — Workbench Container & Header:** Modernize `FdrForensicWorkbench.tsx` with high-contrast header summary, fluid viewport height (`calc(100vh - 280px)`), Phase 1 `Tabs`, and Phase 1 `Dialog` modal implementations.
4. **Step 4 — Verification Suite:** Run `npx tsc --noEmit`, `node --test src/lib/fdr/__tests__/forensicWorkbench.test.ts`, `npm run build`, and `git diff --check`.
5. **Step 5 — Implementation Report:** Produce `docs/ui-ux/phase-3-forensic-workbench-implementation-report.md`.

---

## 13. Risks and Unresolved Questions

1. **Storage Availability Limitation:** When running against paused remote databases or sandboxed environments, physical document downloads return `UNAVAILABLE`. The viewer must maintain its truthful empty/fallback state without failing or misrepresenting missing scans.
2. **Canvas Bounding-Box Resizing:** When zooming or panning, SVG bounding box percentages must maintain pixel-perfect coordinate alignment with the underlying document canvas.

---

## 14. Stage 3C.1 Conclusion & Authorization Gate

This completes the Stage 3C.1 Forensic Workbench Read-Only Audit. All existing architectural contracts, UX pain points, evidentiary guardrails, and responsive bottlenecks have been forensically documented.

**STOPPING POINT:** In accordance with the execution protocol, all source code modifications are held pending explicit user review and authorization of this Stage 3C.1 Audit and Architecture Specification.
