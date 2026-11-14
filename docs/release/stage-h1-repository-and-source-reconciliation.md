# FDR Guardian AI — Stage H.1: Repository Baseline, Source Reconciliation & Documentation Audit
## SIH 2026 Problem Statement SIH26265 | Release Candidate & Staging Readiness

---

## 1. Executive Summary & Audit Context

**Audit Scope:** Stage H.1 — Repository Baseline, Source Reconciliation & Documentation Audit  
**Authoritative Classification at Audit Start:** `ENGINEERING PROTOTYPE — STAGE G VERIFICATION COMPLETED`  
**Execution Timestamp:** 2026-11-14T13:00:00+05:30  
**Host Environment:** Windows 11, Node.js v22.14.0, PowerShell 5.1

This document provides the definitive, evidence-backed reconciliation between the codebase and all preceding engineering reports (Stages D through G). It establishes the exact repository state, verifies git baseline immutability, inventories all modified and untracked artifacts, traces the canonical 12-field OCR contract, audits the 12 Prisma migrations, and documents environment and infrastructure boundaries.

---

## 2. Git Repository Baseline & Working-Tree State

### 2.1 Core Repository Metrics (Captured Live)
- **Current Working Directory:** `C:\Users\Kishore\OneDrive\Desktop\SIH 2026`
- **Git Repository Root:** `C:/Users/Kishore/OneDrive/Desktop/SIH 2026`
- **Active Git Branch:** `feature/fdr-ocr-ml`
- **Current HEAD Commit SHA:** `fb943fe6607f2e7cec20c6bf06210d5cde96d92b`
- **HEAD Preservation Status:** **VERIFIED UNCHANGED**. HEAD strictly matches the baseline established in Stage F and Stage G. Zero commits, branch checkouts, or resets have occurred.
- **Staged Files:** **0 files staged** (`git diff --cached --name-only` returned empty).

### 2.2 Working-Tree Status (`git status --short`)
The working tree is **intentionally uncommitted** in accordance with user directives. The working tree comprises:
- **19 Tracked Modified Files:**
  - 18 core application source, test, UI, schema, and validation files.
  - 1 configuration file (`.gitignore`) updated with a narrowly scoped rule to exclude the `.next.before-eperm-20261114-113758/` backup directory.
- **15 Untracked Files:**
  - 7 core source, test, and database migration deliverables.
  - 8 engineering audit and stage completion reports in `docs/ml/`.
- **Preserved Environmental Backup:**
  - `.next.before-eperm-20261114-113758/` (Verified ignored by Git via `.gitignore:46`).

### 2.3 Cumulative Tracked Diff Statistics (`git diff --stat`)
```text
 .gitignore                                         |   1 +
 prisma/schema.prisma                               |   3 +-
 src/app/api/fdr/[fdrId]/documents/[documentId]/ocr/route.ts |  40 +-
 src/app/api/fdr/[fdrId]/documents/route.ts         | 302 ++++---
 src/components/fdr/ForensicDocumentViewer.tsx      | 120 +--
 src/lib/fdr/__tests__/bankVerificationProvider.test.ts |  71 +-
 src/lib/fdr/__tests__/e2eForensicPipeline.test.ts  |   4 +-
 src/lib/fdr/__tests__/elaAndLayoutAnalyzer.test.ts |  27 +
 src/lib/fdr/__tests__/ocrEngine.test.ts            |   2 +-
 src/lib/fdr/__tests__/ocrMultiPagePipeline.test.ts | 304 ++++++-
 src/lib/fdr/__tests__/pipelineValidation.test.ts   |   2 +-
 src/lib/fdr/elaAndLayoutAnalyzer.ts                | 157 +++-
 src/lib/fdr/ocrEngine.ts                           | 881 +++------------------
 src/lib/fdr/ocrStructureBuilder.ts                 | 126 ++-
 src/lib/fdr/riskEngine.ts                          |  70 +-
 src/lib/fdr/sealAndSignatureDetector.ts            |   2 +-
 src/lib/fdr/seedData.ts                            |   8 +
 src/lib/fdr/types.ts                               |  49 +-
 src/lib/fdr/validation.ts                          |  95 ++-
 19 files changed, 1170 insertions(+), 1094 deletions(-)
```

---

## 3. Comprehensive Project File Classification & Inventory

```text
====================================================================================================
STAGE H.1 COMPLETE PROJECT FILE INVENTORY & CLASSIFICATION
====================================================================================================

[1. APPLICATION CONFIGURATION & BUILD (TRACKED)]
 - .gitignore                                      (Tracked Modified: +1 rule for build backup)
 - package.json                                    (Tracked: sih-2026@0.1.0, dependencies)
 - tsconfig.json                                   (Tracked: TypeScript compiler settings)
 - next.config.ts                                  (Tracked: Security headers, ESLint settings)

[2. DATABASE SCHEMA & MIGRATIONS]
 - prisma/schema.prisma                            (Tracked Modified: Nullable confidenceScore Float?)
 - prisma/migrations/20261027000000_init           (Tracked Migration 1)
 - prisma/migrations/20261027130000_fdr_guardian_foundation (Tracked Migration 2)
 - prisma/migrations/20261027140000_fdr_document_storage (Tracked Migration 3)
 - prisma/migrations/20261027150000_document_metadata_forensics (Tracked Migration 4)
 - prisma/migrations/20261027160000_document_barcodes (Tracked Migration 5)
 - prisma/migrations/20261027170000_ocr_extractions (Tracked Migration 6)
 - prisma/migrations/20261027180000_ela_and_layout_forensics (Tracked Migration 7)
 - prisma/migrations/20261027190000_seal_and_signature_analysis (Tracked Migration 8)
 - prisma/migrations/20261027200000_unified_risk_findings (Tracked Migration 9)
 - prisma/migrations/20261027210000_bank_verification_provider (Tracked Migration 10)
 - prisma/migrations/20261107200000_durable_assignments_and_storage_reconciliation (Tracked Migration 11)
 - prisma/migrations/20261111234500_nullable_ocr_confidence_and_status (Untracked Migration 12)
 - prisma/migrations/migration_lock.toml           (Tracked Lockfile)

[3. CORE OCR & FORENSIC PROCESSING ENGINES]
 - src/lib/fdr/types.ts                            (Tracked Modified: Canonical 12 fields, nullable conf)
 - src/lib/fdr/ocrEngine.ts                        (Tracked Modified: Tesseract wrapper, 3-page cap)
 - src/lib/fdr/ocrStructureBuilder.ts              (Tracked Modified: Document->page->word hierarchy)
 - src/lib/fdr/ocrIntelligence.ts                  (Untracked New: Banking regex extraction)
 - src/lib/fdr/dualStreamConsistency.ts            (Untracked New: Vector vs. raster validation)
 - src/lib/fdr/pdfIntegrityAnalyzer.ts             (Untracked New: Offsets, revisions, JS, XFA)
 - src/lib/fdr/elaAndLayoutAnalyzer.ts             (Tracked Modified: DQT Q-profile & ELA disparity)
 - src/lib/fdr/sealAndSignatureDetector.ts         (Tracked Modified: EXPERIMENTAL_HEURISTIC detection)
 - src/lib/fdr/riskEngine.ts                       (Tracked Modified: Heuristic screening risk index)
 - src/lib/fdr/validation.ts                       (Tracked Modified: Magic bytes, path sanitization)
 - src/lib/fdr/seedData.ts                         (Tracked Modified: Test mock instruments)

[4. API & ROUTE HANDLERS]
 - src/app/api/fdr/[fdrId]/documents/route.ts      (Tracked Modified: Multi-stage ingestion & risk)
 - src/app/api/fdr/[fdrId]/documents/[documentId]/ocr/route.ts (Tracked Modified: OCR extraction endpoint)

[5. REVIEWER USER INTERFACE]
 - src/components/fdr/ForensicDocumentViewer.tsx   (Tracked Modified: SVG overlays, no fake evidence)

[6. AUTOMATED TEST SUITES (17 SUITES — 242 TESTS TOTAL)]
 - src/lib/__tests__/compliance.test.ts            (Tracked: 13 tests)
 - src/lib/fdr/__tests__/bankVerificationProvider.test.ts (Tracked Modified: 13 tests - quarantine)
 - src/lib/fdr/__tests__/barcodeAnalyzer.test.ts   (Tracked: 15 tests)
 - src/lib/fdr/__tests__/dualStreamConsistency.test.ts (Untracked New: 7 tests - dual stream)
 - src/lib/fdr/__tests__/e2eForensicPipeline.test.ts (Tracked Modified: 21 tests - lifecycle & security)
 - src/lib/fdr/__tests__/elaAndLayoutAnalyzer.test.ts (Tracked Modified: 14 tests - DQT & ELA)
 - src/lib/fdr/__tests__/metadataAnalyzer.test.ts  (Tracked: 11 tests)
 - src/lib/fdr/__tests__/ocrEngine.test.ts         (Tracked Modified: 15 tests)
 - src/lib/fdr/__tests__/ocrMultiPagePipeline.test.ts (Tracked Modified: 16 tests)
 - src/lib/fdr/__tests__/ocrResourceGovernance.test.ts (Tracked: 18 tests)
 - src/lib/fdr/__tests__/ocrStageE2Remediation.test.ts (Untracked New: 13 tests)
 - src/lib/fdr/__tests__/ocrStructureBuilder.test.ts (Tracked: 20 tests)
 - src/lib/fdr/__tests__/ocrTypes.test.ts          (Tracked: 27 tests)
 - src/lib/fdr/__tests__/pdfIntegrityAnalyzer.test.ts (Untracked New: 10 tests)
 - src/lib/fdr/__tests__/pipelineValidation.test.ts (Tracked Modified: 9 tests)
 - src/lib/fdr/__tests__/riskEngine.test.ts        (Tracked Modified: 12 tests)
 - src/lib/fdr/__tests__/sealAndSignatureDetector.test.ts (Tracked Modified: 8 tests)

[7. UNTRACKED AUDIT & ENGINEERING REPORTS (DOCS/ML/)]
 - docs/ml/forensic-ocr-complete-prototype-engineering-report.md
 - docs/ml/forensic-ocr-post-completion-build-and-acceptance-audit.md
 - docs/ml/stage-g-prototype-verification-report.md
 - docs/ml/forensic-stage-f1-architecture-audit.md
 - docs/ml/ocr-stage-d-completion-report.md & review
 - docs/ml/ocr-stage-e1-field-validation-audit.md & e2

[8. QUARANTINED BUILD BACKUP (EXCLUDED FROM RELEASE)]
 - .next.before-eperm-20261114-113758/ (Git-ignored directory containing generated build chunks)
====================================================================================================
```

---

## 4. Canonical 12-Field OCR Contract Verification

In accordance with Section 1 of the Stage H master directives, the 12-field extraction contract was verified against the canonical TypeScript definitions in `src/lib/fdr/types.ts`:

```typescript
// Location: src/lib/fdr/types.ts (Lines 358-371)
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

### 4.1 End-to-End Contract Traceability

| Field Index | Canonical Field Key | TypeScript Type | Extraction Regex in `ocrIntelligence.ts` | Bounding Box Binding | API Route Output | Reviewer UI Binding |
| :---: | :--- | :--- | :--- | :---: | :---: | :---: |
| **1** | `fdrNumber` | `string \| null` | `(?:FDR\|A/C\|Receipt\|No)[\s.:]*([A-Z0-9/-]{6,25})` | Word bbox | `extractedFdrNumber` | `cand-fdrNumber` |
| **2** | `bankName` | `string \| null` | Indian bank dictionary match (SBI, PNB, Canara, etc.) | Header bbox | `extractedBankName` | `cand-bankName` |
| **3** | `branchName` | `string \| null` | `(?:Branch\|Br)[\s.:]*([A-Za-z0-9\s,.-]{4,40})` | Line bbox | `extractedBranchName` | `cand-branchName` |
| **4** | `ifsc` | `string \| null` | `[A-Z]{4}0[A-Z0-9]{6}` (11-character RBI standard) | Word bbox | `extractedIfsc` | `cand-ifsc` |
| **5** | `amount` | `number \| null` | `(?:Rs\.?\|INR)[\s]*([\d,]+(?:\.\d{2})?)` | Word group | `extractedAmount` | `cand-amount` |
| **6** | `amountInWords` | `string \| null` | `(?:Rupees\|INR)[\s]+([A-Za-z\s]+(?:Only\|Lakh))` | Line bbox | `extractedAmountInWords` | `cand-amountInWords` |
| **7** | `issueDate` | `string \| null` | `\b\d{1,2}[/-]\d{1,2}[/-]\d{2,4}\b` | Word bbox | `extractedIssueDate` | `cand-issueDate` |
| **8** | `maturityDate` | `string \| null` | `(?:Maturity\|Due)[\s.:]*(?:Date)?[\s.:]*([0-9/-]{8,10})`| Word bbox | `extractedMaturityDate`| `cand-maturityDate` |
| **9** | `institutionName`| `string \| null` | `(?:M/s\|Name\|Account\s+Holder)[\s.:]*([A-Za-z\s.,]{4,50})`| Line bbox | `extractedInstitutionName`| `cand-institutionName` |
| **10**| `tenureText` | `string \| null` | `(?:Tenure\|Period)[\s.:]*(\d+)[\s]*(?:Months\|Days\|Yrs)`| Word group | `extractedTenure` | `cand-tenureText` |
| **11**| `interestRate` | `number \| null` | `(\d+(?:\.\d{1,3})?)[\s]*%[\s]*(?:p\.?a\.?)?` | Word bbox | `extractedInterestRate` | `cand-interestRate` |
| **12**| `lienEndorsementText`| `string \| null`| `(?:Lien\s+(?:Marked\|Noted)\|In\s+Favor\s+Of)[\s.:]*([A-Za-z\s.,]{4,50})`| Clause bbox | `extractedLienEndorsement`| `cand-lienEndorsementText` |

**Verification Result:**  
The canonical contract contains exactly **12 keys**. The previous informal ambiguity (where amount was counted once as "Numeric & Words" while beneficiary and lien were split) has been resolved by aligning 1:1 with `OcrStandardFields`.

---

## 5. Prisma Database Migration Inventory

The repository maintains 12 sequential migrations in `prisma/migrations/`:

| Migration Directory | Applied Concept | Status |
| :--- | :--- | :---: |
| `20261027000000_init` | Initial PostgreSQL schema setup | Committed Tracked |
| `20261027130000_fdr_guardian_foundation` | Institutional FDR tables and audit logs | Committed Tracked |
| `20261027140000_fdr_document_storage` | Document storage metadata and SHA-256 hashes | Committed Tracked |
| `20261027150000_document_metadata_forensics` | EXIF/PDF metadata extraction tables | Committed Tracked |
| `20261027160000_document_barcodes` | QR and 1D barcode detection tables | Committed Tracked |
| `20261027170000_ocr_extractions` | OCR word and field candidate tables | Committed Tracked |
| `20261027180000_ela_and_layout_forensics` | Error level analysis and layout anomaly tables | Committed Tracked |
| `20261027190000_seal_and_signature_analysis` | Stamp and signature visual region tables | Committed Tracked |
| `20261027200000_unified_risk_findings` | Synthesized risk findings and scoring tables | Committed Tracked |
| `20261027210000_bank_verification_provider` | Bank verification audit and request tables | Committed Tracked |
| `20261107200000_durable_assignments_and_storage_reconciliation` | Scrutiny officer assignments and storage reconciliations | Committed Tracked |
| `20261111234500_nullable_ocr_confidence_and_status` | Alter `confidenceScore` to drop `NOT NULL`, drop `DEFAULT 0.0`, add `confidenceStatus` | **Untracked Deliverable** |

---

## 6. Real Environment & Package Script Audit

### 6.1 Package Configuration (`package.json`)
```json
{
  "name": "sih-2026",
  "version": "0.1.0",
  "private": true,
  "scripts": {
    "dev": "next dev --turbopack",
    "build": "next build",
    "start": "next start",
    "lint": "eslint",
    "test": "node --experimental-strip-types --test src/lib/__tests__/*.test.ts src/lib/fdr/__tests__/*.test.ts"
  }
}
```
**Supported Commands:**
- Development: `npm run dev`
- Production Build: `npm run build`
- Production Start: `npm run start`
- Linting: `npm run lint`
- Automated Test Suite: Node.js native test runner via `node --experimental-strip-types --test`

**Crucial Finding:**  
The repository does **NOT** use Jest, Vitest, or Mocha. It uses Node.js 22 native test runner with `--experimental-strip-types`.

### 6.2 Existing Infrastructure Limitations
1. **Remote Database:** The remote Supabase endpoint `db.djpyafebswcydvexdqzc.supabase.co:5432` is prohibited from non-production migration testing per directive.
2. **Local Docker Daemon:** Docker is installed on the host (Docker v29.9.2), but the Docker engine daemon is not running (`failed to connect to the docker API at npipe:////./pipe/docker_engine`).
3. **No CI Pipelines:** No `.github/workflows` or `.gitlab-ci.yml` files exist in the repository.

---
*Authored by:* Lead Release-Readiness Engineer & Technical Auditor  
*Timestamp:* 2026-11-14T13:02:00+05:30  
*Deliverable:* `docs/release/stage-h1-repository-and-source-reconciliation.md`
