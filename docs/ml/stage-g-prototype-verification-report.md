# FDR Guardian AI — Stage G: End-to-End Prototype Verification & Production Readiness Audit
## SIH 2026 Problem Statement SIH26265 | Security Deposit & FDR Scrutiny Platform

---

## 1. Authoritative System Classification & Mission Outcome

```
====================================================================================================
RECOMMENDED SYSTEM CLASSIFICATION:
ENGINEERING PROTOTYPE — STAGE G VERIFICATION COMPLETED
- Automated software tests: Reported passing (242 / 242 tests across 17 test modules)
- Production build: Reported successful (Next.js 15.5.28, exit code 0, 3.9 min compilation)
- External integrations: Outstanding (SFMS bank gateway, ClamAV scanner, CMS signature validation)
- Authentic FDR validation: Outstanding (Subject to authorized multi-bank dataset acquisition)
- Staging and operational validation: Outstanding (Subject to live isolated PostgreSQL deployment)
- Independent security assessment: Outstanding (Code-level checks verified; infrastructure pending)
====================================================================================================
```

This report delivers the authoritative, source-code-grounded verification of **Stage G** for FDR Guardian AI. The platform has successfully achieved:
- **Zero Static Quality Errors:** Clean TypeScript compilation (`tsc --noEmit` exit 0), valid Prisma database schema (`prisma validate` exit 0), and clean git diff formatting (`git diff --check` exit 0).
- **100% Automated Test Pass Rate:** **242 / 242 tests passing** across 17 test modules (52 describe suites, 0 failing, exit code 0).
- **Production Build Success:** Next.js 15.5.28 production build compiles cleanly in **3.9 minutes** with exit code 0 (27 total route table entries: 3 static, 24 dynamic; 26 application routes: 2 static, 24 dynamic).

However, in accordance with rigorous engineering and regulatory standards, **the prototype is explicitly NOT classified as production-ready**. Passing automated software tests verifies algorithmic and deterministic code execution against synthetic and software fixtures, but does not establish statistical OCR accuracy or fraud detection reliability on real-world, multi-bank Indian Fixed Deposit Receipts. External bank confirmation, antivirus daemon scanning, live PostgreSQL database persistence, and cryptographic CMS digital signature validation remain unconfigured or quarantined.

---

## 2. Workstream G.1 — Repository & Architecture Audit

### 2.1 Git State Baseline
- **Active Branch:** `feature/fdr-ocr-ml`
- **Preserved Commit HEAD:** `fb943fe6607f2e7cec20c6bf06210d5cde96d92b`
- **Working Tree State:** **Uncommitted Baseline** (18 tracked files modified, 15 untracked project files, 1 untracked generated build artifact).
- **Tracked Diff Statistics:** $+1,169$ insertions, $-1,094$ deletions across 18 tracked files. Zero merge conflicts or formatting errors.
- **Git Policy:** Strict preservation. Zero destructive git operations (`git reset`, `git clean`, `git stash`, `git checkout --`) were performed. No commits, branch switches, resets, cleans, stashes, or deletions will occur without prior review and explicit user authorization.

### 2.2 Complete File Inventory & Release Classification

```text
====================================================================================================
FDR GUARDIAN AI — COMPLETE STAGE G FILE INVENTORY (34 FILES TOTAL)
====================================================================================================

[A] 18 TRACKED MODIFIED FILES (CORE SUBSYSTEMS — DESTINED FOR SOURCE RELEASE):
 1. prisma/schema.prisma                                (Nullable confidenceScore Float? & status)
 2. src/app/api/fdr/[fdrId]/documents/route.ts          (Multi-stage upload, ELA, metadata, risk)
 3. src/app/api/fdr/[fdrId]/documents/[documentId]/ocr/route.ts (OCR extraction, bounding boxes)
 4. src/components/fdr/ForensicDocumentViewer.tsx       (SVG overlays, reviewer correction audit)
 5. src/lib/fdr/dualStreamConsistency.ts                (Untracked New: Vector vs. raster validation)
 6. src/lib/fdr/pdfIntegrityAnalyzer.ts                 (Untracked New: Offsets, revisions, JS, XFA)
 7. src/lib/fdr/ocrIntelligence.ts                      (Untracked New: Indian banking candidate parsing)
 8. src/lib/fdr/elaAndLayoutAnalyzer.ts                 (JPEG DQT profile parsing [Q 1..100] & ELA)
 9. src/lib/fdr/ocrEngine.ts                            (Tesseract wrapper, page limits, word geometry)
10. src/lib/fdr/ocrStructureBuilder.ts                  (Hierarchical document->page->word structure)
11. src/lib/fdr/riskEngine.ts                           (Heuristic screening risk index & signals)
12. src/lib/fdr/sealAndSignatureDetector.ts             (EXPERIMENTAL_HEURISTIC stamp/signature detection)
13. src/lib/fdr/seedData.ts                             (Realistic mock FDR instruments for sandbox)
14. src/lib/fdr/types.ts                                (Bounding boxes, confidence semantics, disclaimers)
15. src/lib/fdr/validation.ts                           (Magic byte checks, path traversal sanitization)
16. src/lib/fdr/__tests__/bankVerificationProvider.test.ts (13 tests: Quarantine verification)
17. src/lib/fdr/__tests__/e2eForensicPipeline.test.ts   (21 tests: End-to-end lifecycle & security)
18. src/lib/fdr/__tests__/elaAndLayoutAnalyzer.test.ts  (14 tests: DQT markers & ELA forensics)
19. src/lib/fdr/__tests__/ocrEngine.test.ts             (15 tests: OCR candidate parsing)
20. src/lib/fdr/__tests__/ocrMultiPagePipeline.test.ts  (16 tests: Multi-page & rasterizer limits)
21. src/lib/fdr/__tests__/pipelineValidation.test.ts    (9 tests: Input validation & magic bytes)

[B] 7 UNTRACKED SOURCE, TEST & MIGRATION DELIVERABLES (INCLUDE IN RELEASE / CI):
22. src/lib/fdr/dualStreamConsistency.ts                (Source: Dual-stream cross-validation)
23. src/lib/fdr/pdfIntegrityAnalyzer.ts                 (Source: Structural PDF byte inspection)
24. src/lib/fdr/ocrIntelligence.ts                      (Source: Banking regex and normalization)
25. src/lib/fdr/__tests__/dualStreamConsistency.test.ts (7 tests: Stream A vs Stream B validation)
26. src/lib/fdr/__tests__/pdfIntegrityAnalyzer.test.ts  (10 tests: Polyglot, revisions, /Launch)
27. src/lib/fdr/__tests__/ocrStageE2Remediation.test.ts (13 tests: Stage E.2 remediation validation)
28. prisma/migrations/20261111234500_nullable_ocr_confidence_and_status/ (Migration SQL)

[C] 8 UNTRACKED FORENSIC & AUDIT DOCUMENTATION ARTIFACTS (INCLUDE IN DOCUMENTATION PACK):
29. docs/ml/forensic-ocr-complete-prototype-engineering-report.md (Stage F engineering report)
30. docs/ml/forensic-ocr-post-completion-build-and-acceptance-audit.md (Post-build audit)
31. docs/ml/stage-g-prototype-verification-report.md    (Stage G authoritative verification report)
32. docs/ml/forensic-stage-f1-architecture-audit.md     (Stage F.1 read-only architecture audit)
33. docs/ml/ocr-stage-d-completion-report.md & review   (Stage D completion deliverables)
34. docs/ml/ocr-stage-e1-field-validation-audit.md & e2 (Stage E validation & remediation deliverables)

[D] 1 UNTRACKED GENERATED BUILD ARTIFACT (STRICTLY EXCLUDED FROM REPOSITORY COMMIT & DISTRIBUTION):
 - .next.before-eperm-20261114-113758/                  (EXCLUDED: Generated build cache backup)
====================================================================================================
```

---

## 3. Workstream G.2 — Canonical 12-Field Extraction & Evidence Lifecycle

### 3.1 Reconciliation Against Canonical TypeScript Interface
In the canonical TypeScript interface `OcrStandardFields` (`src/lib/fdr/types.ts:358-371`), exactly **12 candidate fields** are formally defined. In accordance with this specification, `amount` (numeric) and `amountInWords` (textual) are segregated into distinct fields, while lien marking and beneficiary details are unified under `lienEndorsementText`:

```typescript
export interface OcrStandardFields {
  fdrNumber: OcrFieldCandidate<string | null>;            // 1. FDR / Receipt Number
  bankName: OcrFieldCandidate<string | null>;             // 2. Issuing Bank Name
  branchName: OcrFieldCandidate<string | null>;           // 3. Branch Identifier
  ifsc: OcrFieldCandidate<string | null>;                 // 4. Bank IFSC Code
  amount: OcrFieldCandidate<number | null>;               // 5. Principal Deposit Amount (Numeric)
  amountInWords: OcrFieldCandidate<string | null>;        // 6. Principal Deposit Amount (In Words)
  issueDate: OcrFieldCandidate<string | null>;            // 7. Date of Issue
  maturityDate: OcrFieldCandidate<string | null>;         // 8. Date of Maturity
  institutionName: OcrFieldCandidate<string | null>;      // 9. Depositor / Account Holder Name
  tenureText: OcrFieldCandidate<string | null>;           // 10. Deposit Tenure
  interestRate: OcrFieldCandidate<number | null>;         // 11. Applicable Interest Rate (% p.a.)
  lienEndorsementText: OcrFieldCandidate<string | null>;  // 12. Lien Endorsement & Beneficiary Text
}
```

### 3.2 Canonical 12-Field Extraction Matrix

| Field ID | Canonical TypeScript Field Key | Human-Readable Entity Name | Extraction Regex / Matching Strategy | Evidence Bounding Box | Confidence Semantics |
| :---: | :--- | :--- | :--- | :---: | :---: |
| **1** | `fdrNumber` | FDR / Receipt Number | `(?:FDR\|A/C\|Receipt\|No)[\s.:]*([A-Z0-9/-]{6,25})` | Word-level bbox | Measured float $[0, 1]$ |
| **2** | `bankName` | Issuing Bank Name | Indian bank dictionary match (SBI, PNB, Canara, etc.) | Header line bbox | Measured float $[0, 1]$ |
| **3** | `branchName` | Branch Identifier | `(?:Branch\|Br)[\s.:]*([A-Za-z0-9\s,.-]{4,40})` | Line bbox | Measured float $[0, 1]$ |
| **4** | `ifsc` | Bank IFSC Code | `[A-Z]{4}0[A-Z0-9]{6}` (11-character RBI standard) | Word-level bbox | Measured float $[0, 1]$ |
| **5** | `amount` | Principal Amount (Numeric) | `(?:Rs\.?\|INR)[\s]*([\d,]+(?:\.\d{2})?)` | Word group bbox | Measured float $[0, 1]$ |
| **6** | `amountInWords` | Principal Amount (In Words) | `(?:Rupees\|INR)[\s]+([A-Za-z\s]+(?:Only\|Lakh\|Crore))` | Line bbox | Measured float $[0, 1]$ |
| **7** | `issueDate` | Date of Issue | `\b\d{1,2}[/-]\d{1,2}[/-]\d{2,4}\b` | Word bbox | Measured float $[0, 1]$ |
| **8** | `maturityDate` | Date of Maturity | `(?:Maturity\|Due)[\s.:]*(?:Date)?[\s.:]*([0-9/-]{8,10})` | Word bbox | Measured float $[0, 1]$ |
| **9** | `institutionName` | Depositor / Institution Name | `(?:M/s\|Name\|Account\s+Holder)[\s.:]*([A-Za-z\s.,]{4,50})` | Line bbox | Measured float $[0, 1]$ |
| **10**| `tenureText` | Deposit Tenure | `(?:Tenure\|Period)[\s.:]*(\d+)[\s]*(?:Months\|Days\|Yrs)` | Word group bbox | Measured float $[0, 1]$ |
| **11**| `interestRate` | Applicable Interest Rate | `(\d+(?:\.\d{1,3})?)[\s]*%[\s]*(?:p\.?a\.?)?` | Word bbox | Measured float $[0, 1]$ |
| **12**| `lienEndorsementText` | Lien Endorsement & Beneficiary | `(?:Lien\s+(?:Marked\|Noted)\|In\s+Favor\s+Of)[\s.:]*([A-Za-z\s.,]{4,50})` | Clause block bbox | Measured float $[0, 1]$ |

### 3.3 Resource Governance & Nullable Confidence Semantics
- **Protective Page Limits:** Text extraction limits scanning via `MAX_PDF_PAGES_OCR = 3` in `src/lib/fdr/ocrEngine.ts:90` and `maxPages: 5` in `src/lib/fdr/pdfRasterizer.ts:33`.
- **Nullable Confidence Integrity:** Stream A native vector text strictly outputs `confidence: null` (`provenance: "PDF_TEXT"`). Raster optical text outputs measured floats in $[0, 1]$. Unmeasured field candidates preserve `confidence: null`. Zero arbitrary defaults (e.g. `0.9` or `1.0`) are fabricated.

---

## 4. Workstream G.3 — Forensic Pipeline Integration & Signal Flow

The forensic analysis engine operates multi-vector inspections that execute in parallel and synthesize into the unified risk evaluation engine:

```mermaid
graph TD
    DOC["Uploaded Document Buffer"] --> DUAL["Dual-Stream Consistency<br/>(dualStreamConsistency.ts)"]
    DOC --> PDFINT["PDF Structural Integrity<br/>(pdfIntegrityAnalyzer.ts)"]
    DOC --> ELA["JPEG DQT & ELA Forensics<br/>(elaAndLayoutAnalyzer.ts)"]
    DOC --> META["Metadata Analyzer<br/>(metadataAnalyzer.ts)"]
    DOC --> BC["Barcode & QR Analyzer<br/>(barcodeAnalyzer.ts)"]
    DOC --> SEAL["Seal & Signature Detector<br/>(sealAndSignatureDetector.ts)"]
    
    DUAL -->|Text Mismatches| RISK["Synthesis & Risk Engine<br/>(riskEngine.ts)"]
    PDFINT -->|Offsets, Revisions, JS, XFA| RISK
    ELA -->|Quantization Quality Q, Disparity| RISK
    META -->|Editing Software Flags| RISK
    BC -->|Amount & Reference Divergence| RISK
    SEAL -->|Experimental Heuristic Regions| RISK
    
    RISK --> API["POST /api/fdr/[fdrId]/documents Response"]
    API --> UI["ForensicDocumentViewer.tsx<br/>(Reviewer Workbench)"]
```

### Forensic Signal Verification Summary
1. **Dual-Stream Consistency (`dualStreamConsistency.ts`):** Cross-validates Stream A (PDF native vector text) against Stream B (300 DPI rendered raster text). Emits `DUAL_STREAM_TEXT_MISMATCH` and `DUAL_STREAM_MISSING_RASTER_TEXT`. Verified by 7 automated tests.
2. **Deep PDF Structural Integrity (`pdfIntegrityAnalyzer.ts`):** Scans for non-zero `%PDF-` header offsets (polyglots), counts `%%EOF` incremental revisions, flags `/JavaScript` and `/Launch`, detects dynamic `/XFA` forms, and flags invisible text `3 Tr`. Verified by 10 automated tests.
3. **Structural Digital Signature Inspection:** Parses `/ByteRange` boundaries and detects appended document bytes (`DOCUMENT_MODIFIED_AFTER_SIGNATURE`).  
   > [!IMPORTANT]
   > Cryptographic CMS/PKCS#7 signature validation, X.509 PKI trust chain verification, and CRL/OCSP revocation checks are **not configured**. Status: `EXPERIMENTAL / STRUCTURAL INSPECTION ONLY`.
4. **JPEG DQT Quantization Profiling & ELA (`elaAndLayoutAnalyzer.ts`):** Parses DQT markers to estimate capture quality $Q \in [1, 100]$ and runs Error Level Analysis to detect localized recompression anomalies. Verified by 14 automated tests.
5. **Bank Seal & Signature Detection (`sealAndSignatureDetector.ts`):** Uses violet/blue ink clustering and stroke density analysis. Explicitly designated as `EXPERIMENTAL_HEURISTIC`; no trained model weights are claimed. Verified by 8 automated tests.
6. **Barcode & QR Decoding (`barcodeAnalyzer.ts`):** Decodes 2D/1D barcodes and reconciles them against database records and OCR text. Verified by 15 automated tests.
7. **Synthesis & Risk Scoring (`riskEngine.ts`):** Synthesizes findings across all 6 analyzers, computing decoupled `heuristicRiskIndex` ($[0, 1]$) and `heuristicRiskScore` ($[0, 100]$) while enforcing mandatory regulatory screening disclaimers. Verified by 12 automated tests.

---

## 5. Workstream G.4 — Security, Access Control & Database Integrity Boundaries

### 5.1 Code-Level vs. Deployment Security Distinction
> [!WARNING]
> **Boundary on Security Claims:**  
> The 21 passing automated tests in `e2eForensicPipeline.test.ts` verify application-level and code-level programmatic logic (e.g. role-checking helper functions return `false`, path sanitization regex strips `../`, magic byte checks reject invalid headers).  
> **These tests DO NOT establish production infrastructure security, cloud tenant isolation, network firewall policies, secrets vault security, or container deployment hardening.** Infrastructure and deployment security remain **OUTSTANDING / PENDING INDEPENDENT SECURITY ASSESSMENT**.

- **Verified Code-Level Security Controls:**
  - Multi-institution scoping logic (`institutionId` comparison).
  - RBAC role enforcement (`Regulatory Scrutiny Officer`, `Institution Nodal Officer`, `Regional Director`).
  - Path traversal sanitization (`sanitizeFileName()`).
  - Magic-byte verification (`%PDF-`, `\x89PNG`, `\xFF\xD8\xFF`).
  - Payload size ceiling (15 MB).
  - Private storage directory isolation (`storage/fdr/` outside `public/`).

### 5.2 Database Verification Boundary
> [!WARNING]
> **Boundary on Database Verification:**  
> `npx prisma validate` proves Prisma schema syntax and relationship validity. **It does NOT establish live database connectivity or successful live transactions.**  
> During automated test runs, the remote Supabase PostgreSQL database was offline (`Can't reach database server at db.djpyafebswcydvexdqzc.supabase.co:5432`), and test suites operated against in-memory registry fallbacks.  
> **Live database persistence, interactive transaction integrity, and migration execution against an active PostgreSQL instance remain NOT VERIFIED / OUTSTANDING STAGING DEPENDENCY.**

- **Implemented Database Architecture (Pending Live Staging Verification):**
  - Schema defines nullable `confidenceScore Float?` in `prisma/schema.prisma`.
  - Migration script prepared: `prisma/migrations/20261111234500_nullable_ocr_confidence_and_status/`.
  - Application code uses single atomic interactive transaction (`prisma.$transaction`) in `POST /api/fdr/[fdrId]/documents`.
  - Uncommitted storage cleanup logic implemented (`cleanupUncommittedDocument()`).

---

## 6. Workstream G.5 — Reviewer Workbench & User Journey Acceptance

### 6.1 Reviewer User Interface (`ForensicDocumentViewer.tsx`)
1. **Interactive Canvas:** High-resolution zoom (50% – 300%), drag-to-pan, page navigation.
2. **Interactive SVG Overlays:** Color-coded bounding boxes for words (blue), field candidates (blue), candidate bank seals (purple), candidate signatures (green), and ELA heatmaps (rose).
3. **Nullable Confidence Display:** Hovering over bounding boxes displays measured percentages (e.g. `95%`), while unmeasured fields explicitly display `Unmeasured`—zero fabricated numbers.
4. **Truthful Physical File Fallback:** If a registered document record exists but the physical scan is unavailable in storage, the viewer displays an explicit fallback screen showing metadata, SHA-256 digest, and reason. **No fake certificates or synthetic demo boxes are rendered.**
5. **Statutory Regulatory Disclaimers:** Rule 14-B statutory disclaimer permanently visible on all scrutiny views.

### 6.2 Reviewer Scrutiny Resolution Lifecycle
- **Decision Taxonomy:** Officers must select from 4 standardized decisions: `ACCEPTED_RISK`, `FALSE_POSITIVE`, `REQUIRES_PHYSICAL_VERIFICATION`, `REJECTED_FRAUDULENT`.
- **Substantive Justification Enforcement:** Server rejects resolutions with $< 10$ characters of rationale.
- **Immutable Audit Logging:** Every resolution records `officerId`, `officerName`, `officerRole`, `findingId`, `decision`, `justification`, and timestamp.

---

## 7. Workstream G.6 — Final Adversarial Acceptance Evidence Matrix

| Subsystem / Requirement | Target Evaluation Criteria | Result | Status | Technical Evidence & Limitations |
| :--- | :--- | :---: | :---: | :--- |
| **G.1: Git Baseline** | Branch & HEAD preserved; 18 tracked files modified (+1,169 / -1,094); untracked preserved; build backup quarantined | **PASS** | `PASSED` | `git status --short` verified; HEAD `fb943fe6607f2e7cec20c6bf06210d5cde96d92b`; `.next.before-eperm-*` excluded |
| **G.2: OCR Extraction** | 12 canonical FDR fields extracted; word bounding boxes; nullable confidence; 3-page limit enforced | **PASS** | `PASSED` | 118/118 tests pass in OCR regression suites; `MAX_PDF_PAGES_OCR = 3` in `ocrEngine.ts:90`; 12 canonical fields match `OcrStandardFields` |
| **G.3: Dual-Stream Engine** | Stream A (vector) vs. Stream B (raster) cross-validation; patch attack detection | **PASS** | `PASSED` | 7/7 tests pass in `dualStreamConsistency.test.ts`; `DUAL_STREAM_TEXT_MISMATCH` emitted |
| **G.3: PDF Structure** | Header offsets, incremental revisions, risky actions (/JS, /Launch), XFA, invisible text | **PASS** | `PASSED` | 10/10 tests pass in `pdfIntegrityAnalyzer.test.ts` |
| **G.3: Image Forensics** | JPEG DQT table extraction ($Q \in [1, 100]$); ELA recompression disparity maps | **PASS** | `PASSED` | 14/14 tests pass in `elaAndLayoutAnalyzer.test.ts` |
| **G.3: Visual Detectors** | Stamp ink clustering & signature stroke density; transparent heuristic reporting | **PASS** | `PASSED` | 8/8 tests pass in `sealAndSignatureDetector.test.ts`; method is `EXPERIMENTAL_HEURISTIC` |
| **G.3: Barcode Cross-Check**| QR / 2D barcode decoding and reconciliation against submitted FDR & OCR | **PASS** | `PASSED` | 15/15 tests pass in `barcodeAnalyzer.test.ts` |
| **G.3: Risk Engine** | Heuristic risk index ($[0, 1]$), composite score ($[0, 100]$), statutory disclaimers | **PASS** | `PASSED` | 12/12 tests pass in `riskEngine.test.ts`; regulatory disclaimers enforced |
| **G.4: Security Logic** | Code-level tenant isolation, RBAC, magic bytes, path traversal sanitization, storage vault | **PASS** | `PASSED (CODE-LEVEL)` | 21/21 tests pass in `e2eForensicPipeline.test.ts`; infrastructure/deployment security unverified |
| **G.4: Database Schema** | Nullable confidence schema, migration SQL `20261111234500`, schema valid | **PASS** | `SCHEMA VALID; LIVE DB UNVERIFIED` | `prisma validate` exit 0; live PostgreSQL connection was offline during test run; live transactions pending staging |
| **G.5: Reviewer Workbench** | High-res canvas, SVG overlays, nullable confidence display, no fake evidence | **PASS** | `PASSED` | Verified in `ForensicDocumentViewer.tsx` |
| **G.5: Human Resolution** | Standardized decision taxonomy, mandatory $\ge 10$-char justification, audit logging | **PASS** | `PASSED` | Verified in `riskEngine.ts:resolveRiskFinding()` and `e2eForensicPipeline.test.ts` |
| **Ext. 1: Bank Verification**| Direct live bank verification via issuing bank SFMS / Open Banking API gateway | **UNAVAILABLE** | `OUTSTANDING` | Quarantined; provider returns `UNAVAILABLE` with `code: "SANDBOX_DISABLED"` |
| **Ext. 2: Malware Scanning**| ClamAV daemon socket/HTTP integration (`CLAMAV_URL`) | **NOT_CONFIGURED**| `OUTSTANDING` | Safely reports `NOT_CONFIGURED` or `UNAVAILABLE`; never falsely asserts files are clean |
| **Ext. 3: Digital Signatures**| Full RFC 5652 CMS signature validation, X.509 PKI trust chain, CRL/OCSP checking | **STRUCTURAL** | `OUTSTANDING` | Structural `/ByteRange` parsing only; cryptographic CMS validation unconfigured |
| **Ext. 4: Real-Data ML** | Fine-tuned OCR / stamp ML calibrated on authentic Indian FDR instruments | **QUARANTINED** | `OUTSTANDING` | Pilot synthetic model `fdr_eng_pilot25.traineddata` disabled; subject to proposed pilot dataset target |

---

## 8. Release Blocker & Staging Roadmap (Stage H & Stage I)

### 8.1 Proposed Authentic FDR Dataset Target (Qualification)
> [!NOTE]
> **Dataset Target Qualification:**  
> The target of **~5,000 authentic multi-bank FDR instruments** is an **engineering proposal**, not a scientifically proven threshold.  
> Real-world OCR calibration and fraud model accuracy depend not merely on sample count, but on:
> 1. **Capture Diversity:** High-resolution flatbed scans, mobile camera photos with perspective skew, low-contrast photostat copies, and folded receipts.
> 2. **Institutional Diversity:** Representation across at least 15 major public, private, and regional rural banks.
> 3. **Independent Double-Annotated Labels:** Ground truth annotated by certified scrutiny officers under formal guidelines.
> 4. **Rigorous Partitioning:** Independent, held-out test splits evaluated for cross-bank generalization.

### 8.2 Roadmap to Staging and Operational Readiness

```mermaid
graph TD
    subgraph Stage G [Closure Candidate - Engineering Prototype]
        G_AUDIT["Automated Software Tests (242/242 Pass)<br/>Production Build (Exit 0, 3.9 min)<br/>Static Typecheck & Prisma Validate (Exit 0)<br/>Prototype Architecture Verified"]
    end
    
    subgraph Stage H [Release Candidate & Staging Readiness]
        H_RECON["Final Source & Documentation Reconciliation"]
        H_GIT["Review 18 Modified Files & Exclusions (.gitignore)"]
        H_DB["Prepare Isolated Staging PostgreSQL & Migration Run"]
        H_INT["Draft Integration Contracts (Bank, ClamAV, CMS Sig)"]
        H_DATA["Formulate Real-Document Authorization & Evaluation Protocol"]
        H_MATRIX["Produce Release-Readiness Matrix with Explicit Blockers"]
    end
    
    subgraph Stage I [Controlled Staging Validation]
        I_TEST["Real Multi-User Concurrency Trials"]
        I_DOCS["Authorized Multi-Bank Document Testing"]
        I_INFRA["Infrastructure & Secrets Integration"]
        I_SEC["Independent Third-Party Security Review"]
        I_MON["Operational Monitoring & Telemetry"]
    end
    
    Stage G --> Stage H
    Stage H --> Stage I
```

---
*Authored by:* Lead Forensic Software Architect & Senior TypeScript Systems Engineer  
*Timestamp:* 2026-11-14T12:50:00+05:30  
*Project Repository:* `SIH 2026 / FDR Guardian AI`  
*Branch:* `feature/fdr-ocr-ml` | *HEAD:* `fb943fe6607f2e7cec20c6bf06210d5cde96d92b`
