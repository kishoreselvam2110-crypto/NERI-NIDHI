# FDR Guardian AI — Stage H.5: Authentic FDR Data Acquisition & Evaluation Governance Protocol
## SIH 2026 Problem Statement SIH26265 | Release Candidate & Staging Readiness

---

## 1. Executive Summary & Governance Charter

**Protocol Scope:** Stage H.5 — Authentic FDR Data Acquisition, Redaction, Ground-Truth Labeling & Statistical Evaluation Protocol  
**Execution Timestamp:** 2026-11-14T13:12:00+05:30  
**Current Governance Boundary:**  
**`DATASET TARGET IS PROPOSED; DATA COLLECTION HAS NOT BEEN AUTHORIZED; ZERO REAL-DOCUMENT PERFORMANCE CLAIMS ARE CURRENTLY ESTABLISHED`**

This protocol defines the formal governance, statutory compliance, quality assurance, and statistical evaluation frameworks required before any authentic Indian banking instruments can be ingested, annotated, or utilized to calibrate machine learning models or publish real-world OCR accuracy metrics.

> [!CAUTION]
> **Anti-Prejudgment & Anti-Fabrication Rule:**  
> In accordance with institutional scrutiny protocols, software test pass rates (such as 242/242 passing tests on unit fixtures) establish programmatic code correctness only. **They do not establish statistical OCR accuracy or fraud detection performance on authentic Indian bank Fixed Deposit Receipts.** Real-world performance requires statutory institutional clearance and execution of the protocol established herein.

---

## 2. Institutional Authorization & Statutory Compliance (DPDP Act, 2023)

### 2.1 Authorized Acquisition Channels
Authentic Fixed Deposit Receipts may strictly be acquired through authorized regulatory and institutional channels:
1. **Regulatory Data Custodians:** Direct institutional data-sharing agreements with regulatory bodies (e.g., AICTE, UGC, State Higher Education Councils) handling statutory institutional security deposits.
2. **Authorized Participating Banks:** Scheduled commercial banks providing anonymized historical guarantee and deposit records under bilateral research MOUs.
3. **Prohibited Acquisition Sources:** Gathering scans from public internet repositories, unredacted public legal filings, social media, or unauthorized third-party scrapers is strictly prohibited.

### 2.2 Statutory Compliance & Data Protection Controls
In accordance with the **Digital Personal Data Protection Act (DPDP Act, 2023)** and RBI guidelines on customer financial data:
- **Purpose Limitation:** Ingested instruments may strictly be utilized for security deposit verification, document integrity screening, and algorithmic audit-trail evaluation. Secondary use for commercial AI training or unauthorized marketing is legally prohibited.
- **Data Minimization:** Only fields directly necessary for statutory security deposit validation (the 12 canonical FDR fields) are extracted and indexed.
- **Lawful Custody & Chain of Custody:** Every ingested document must be registered with an immutable audit record containing: acquiring institution code, custodial officer ID, statutory authorization reference, ingestion timestamp, and cryptographic SHA-256 fingerprint.

---

## 3. Original Document Preservation & Redaction Architecture

### 3.1 Immutable Master Vault Preservation
1. **Preservation of Untouched Masters:** The raw, uncompressed, original document buffer must be committed directly to the private storage vault (`storage/fdr/masters/`) with an immutable SHA-256 digest before any preprocessing occurs.
2. **Separation of Derivatives:** Redacted copies, contrast-normalized rasters, and visual SVG annotation files must be stored in distinct derivative directories (`storage/fdr/redacted/`, `storage/fdr/derivatives/`). **A derivative file must never overwrite or replace an original master scan.**

### 3.2 Impact of Redaction on Forensic Integrity
Scrutiny officers and researchers must document the forensic distortion introduced by physical or digital redaction:
- **Optical Character Recognition:** Blackout boxes obscure adjacent character ascenders/descenders, artificially elevating Word Error Rates (WER).
- **Error Level Analysis (ELA):** Digital redaction overlays introduce sharp synthetic edges with 100% JPEG compression disparity, triggering false-positive forgery alarms.
- **PDF Structural Integrity:** Redaction software alters cross-reference tables (`/Prev`) and introduces incremental revisions (`%%EOF`), altering structural revision metrics.
- **Policy Mandate:** When training or evaluating forensic models, non-redacted instruments must be evaluated inside air-gapped, high-security enclave environments, with public-facing reports publishing only aggregated statistical metrics without document imagery.

---

## 4. Ground-Truth Double-Annotation Protocol

To establish an authoritative benchmark dataset, every document must undergo double-blind independent annotation:

```mermaid
sequenceDiagram
    autonumber
    participant Master as Master Document Vault
    participant Ann1 as Annotator 1 (Senior Officer)
    participant Ann2 as Annotator 2 (Senior Officer)
    participant Adj as Adjudication Lead (Lead Auditor)
    participant GT as Ground-Truth Gold Registry

    Master->>Ann1: Dispatch Blind Document Scan
    Master->>Ann2: Dispatch Blind Document Scan
    par Independent Annotation
        Ann1->>Ann1: Label 12 Canonical Fields & Draw Spatial Bounding Boxes
        Ann2->>Ann2: Label 12 Canonical Fields & Draw Spatial Bounding Boxes
    end
    Ann1->>Adj: Submit Annotation Set A
    Ann2->>Adj: Submit Annotation Set B
    
    alt Exact Field & Geometry Match (IoU >= 0.85)
        Adj->>GT: Automatically Commit to Gold Benchmark
    else Inter-Annotator Discrepancy
        Adj->>Adj: Conduct Formal Adjudication Review
        Adj->>GT: Commit Adjudicated Label with Provenance Log
    end
```

### 4.1 Annotation Quality Metrics
- **Spatial Precision:** Bounding boxes must achieve an Intersection-over-Union (IoU) $\ge 0.85$ against character glyph boundaries.
- **Unreadable / Ambiguous Tokens:** If a character is illegible due to physical stamp ink or severe tearing, it must be annotated as `UNREADABLE_TOKEN` rather than guessed, preventing spurious ground-truth contamination.
- **Fact Provenance Separation:** Annotators must maintain strict separation between **Issuer-Confirmed Facts** (verified via bank seal/record) and **Visually Inferred Facts** (heuristically read from degraded print).

---

## 5. Dataset Diversity, Target Qualification & Leakage Prevention

### 5.1 Proposed Pilot Dataset Target (~5,000 Instruments)
> [!NOTE]
> The target of **~5,000 authentic multi-bank FDR instruments** is an **engineering planning target**, not an absolute universal statistical minimum.  
> Dataset utility is governed primarily by distribution entropy and diversity rather than raw volume alone.

### 5.2 Mandatory Stratification Dimensions
To guarantee robust model generalization across India's banking sector, the dataset must span:

```text
====================================================================================================
PILOT DATASET STRATIFICATION MATRIX (~5,000 PROPOSED TARGET)
====================================================================================================
1. INSTITUTIONAL BANK DIVERSITY (Minimum 15 Banks):
   - Public Sector Banks (>= 50%): SBI, PNB, Canara, BoB, Bank of India, Union Bank
   - Private Commercial Banks (>= 35%): HDFC, ICICI, Axis, Kotak Mahindra, IndusInd, Federal
   - Regional Rural & Cooperative Banks (>= 15%): Multi-state cooperative and rural bank templates

2. PHYSICAL CAPTURE & SCANNING CHANNELS:
   - High-Resolution Flatbed Scans (300 - 600 DPI, Grayscale & Full Color): ~40%
   - Mobile Camera Photographed Scans (Perspective Skew, Shadows, Vignetting): ~35%
   - Degraded Photostat Copies (Low Contrast, Toner Streaks, < 150 DPI Equivalent): ~25%

3. TEMPLATE & CHRONOLOGICAL SPREAD:
   - Modern System-Generated Electronic FDRs (Machine-printed barcodes, clean fonts): ~45%
   - Legacy Pre-Printed Continuous Stationery (Dot-matrix impact print, pre-printed borders): ~35%
   - Hand-Signed / Stamped Teller Counter Receipts: ~20%
====================================================================================================
```

### 5.3 Partitioning & Data Leakage Guardrails
1. **Strict Partitioning Split:** 70% Training, 15% Validation, 15% Independent Test.
2. **Zero-Leakage Enforcement:** No two instruments from the same institutional account or physical branch receipt book may be split across training and test partitions.
3. **Held-Out Bank Generalization Test:** At least 3 complete banks (1 public, 1 private, 1 cooperative) must be completely held out from training sets to measure zero-shot template adaptation.

---

## 6. Real-World Model Evaluation & Calibration Metrics

When authentic datasets are cleared for benchmarking, performance must be measured and reported across standard statistical evaluation criteria:

### 6.1 OCR Field Extraction Evaluation Metrics
1. **Character Error Rate (CER):** $\text{CER} = \frac{S + D + I}{N}$ across all extracted text tokens.
2. **Word Error Rate (WER):** $\text{WER} = \frac{S_w + D_w + I_w}{N_w}$ across document words.
3. **Field-Level Exact Match (EM):** Percentage of fields where normalized extracted text matches ground truth exactly (target: $\ge 95\%$ on clean scans, $\ge 88\%$ on degraded photostats).
4. **Amount & Date Precision:** Critical zero-tolerance fields (`amount`, `issueDate`, `maturityDate`) evaluated with strict precision; errors classified by financial deviation magnitude.
5. **Expected Calibration Error (ECE):** Evaluates whether optical confidence scores reflect true accuracy probabilities:
   $$\text{ECE} = \sum_{m=1}^{M} \frac{|B_m|}{N} |\text{acc}(B_m) - \text{conf}(B_m)|$$

### 6.2 Forensic Fraud Detection Evaluation Metrics
1. **Precision & Recall:** Evaluated separately for patch attacks, incremental PDF modifications, and ELA recompression anomalies.
2. **False Positive Rate (FPR):** Must not exceed $2.5\%$ on legitimate, messy physical instruments (e.g., preventing legitimate bank teller stamps from being flagged as malicious forgeries).
3. **Reviewer Workload Impact:** Average time required per scrutiny officer to adjudicate flagged anomalies vs. baseline manual review.

---
*Authored by:* Lead Forensic Data Architect & Compliance Officer  
*Timestamp:* 2026-11-14T13:12:00+05:30  
*Deliverable:* `docs/release/stage-h5-authentic-fdr-evaluation-governance-protocol.md`
