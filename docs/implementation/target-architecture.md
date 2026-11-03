# FDR Guardian AI — Target Architecture & Verified Implementation Plan
**Document Version**: 1.0.0  
**Target Completion Horizon**: SIH 2026 Problem Statement SIH26265  
**System Target**: Production-Grade Hybrid Regulatory Document-AI & Forensic Auditing Platform  

---

## 1. Architectural Blueprint & System Topology

The target architecture for **FDR Guardian AI** bridges high-throughput web operations, explainable rule heuristics, external bank verification boundaries, and deep-learning visual forensics across a clean, decoupled service topology.

```mermaid
flowchart TD
    subgraph ClientLayer ["Client & Operations Tier"]
        UI["Next.js 15 App Router Frontend (React 19)"]
        ScrutinyDesk["Scrutiny Officer Forensic Workbench"]
        AdminPortal["Institutional Compliance Portal"]
    end

    subgraph SecurityGateway ["Security & Access Tier"]
        MW["Next.js Edge Middleware (src/middleware.ts)"]
        Auth["Supabase Auth / Session Token Validator"]
        RBAC["Role-Based Scoping & Tenant Isolation"]
    end

    subgraph AppTier ["Next.js Application Core (TypeScript / Node.js)"]
        UploadAPI["/api/fdr/[fdrId]/documents"]
        IngestEngine["Magic Bytes & MIME Security Sanitizer"]
        StorageAdapter["Private Document Store (FS / Supabase Storage)"]
        OcrEngine["Tesseract.js Engine & Multi-word Envelope Calculator"]
        Heuristics["EXIF Metadata, ZXing Barcode, ELA Engine"]
        RiskEngine["Deterministic Weighted Risk Engine (0-100)"]
        AuditService["Immutable Audit Trail & Officer Overrides"]
    end

    subgraph AIService ["Python Forensic & Semantic Microservice (FastAPI)"]
        FastAPIApp["FastAPI Service (Port 8000)"]
        MLTriage["Random Forest Review Prioritizer (predict.py)"]
        VisionSegmenter["Deep-Learning Stamp/Signature Model (YOLO/Torch)"]
        RDFStore["rdflib Knowledge Graph & SPARQL Endpoint"]
        SHACLValidator["pySHACL Regulatory Compliance Validator"]
    end

    subgraph DataTier ["Persistence & Banking Tier"]
        Postgres["PostgreSQL / Supabase Transactional DB (Prisma)"]
        BankGateway["Bank Verification Provider Boundary"]
        Sandbox["Deterministic Bank Sandbox Gateway"]
        ProdSFMS["SFMS / CBS Direct API (Strictly Staged)"]
    end

    UI --> MW
    ScrutinyDesk --> MW
    AdminPortal --> MW
    MW --> Auth --> RBAC --> AppTier

    UploadAPI --> IngestEngine --> StorageAdapter
    IngestEngine --> OcrEngine
    IngestEngine --> Heuristics

    AppTier -->|Async HTTP / JSON RPC| FastAPIApp
    FastAPIApp --> MLTriage
    FastAPIApp --> VisionSegmenter
    FastAPIApp --> RDFStore
    FastAPIApp --> SHACLValidator

    OcrEngine & Heuristics & FastAPIApp --> RiskEngine
    RiskEngine --> AuditService
    AuditService --> Postgres

    AppTier --> BankGateway
    BankGateway --> Sandbox
    BankGateway -.->|Secure mTLS / IP Whitelist| ProdSFMS
```

---

## 2. Core Architectural Subsystems

### A. Document Pipeline & Rasterized OCR Geometry
- **Problem Solved**: Digital vector PDFs bypass pixel bounding boxes in simple text-stream parsers, while hand-skewed mobile scans suffer from character drift.
- **Target Design**:
  - Implement a dual-mode ingestion worker:
    1. If image: Pass directly to Tesseract worker pool.
    2. If PDF: Extract vector text streams, but concurrently render Page 1 to high-resolution PNG (300 DPI) using `pdf-lib` / `canvas` to provide unified pixel-coordinate bounding boxes across all document classes.
  - Retain [`findFieldBoundingBox()`](file:///C:/Users/Kishore/OneDrive/Desktop/SIH%202026/src/lib/fdr/ocrEngine.ts#L272) multi-token envelope computation to guarantee downstream visual overlay accuracy.

### B. Python AI Microservice (FastAPI)
- **Problem Solved**: Next.js cannot efficiently execute heavy PyTorch tensor graphs or `pySHACL` RDF graphs inside Node V8 without significant IPC latency or memory bloat.
- **Target Design**:
  - Keep the Next.js app and Python AI service independently buildable, deployable, and testable.
  - Wrap existing `ml-prototype/` into a production-grade FastAPI application exposing:
    - `POST /api/v1/triage/prioritize`: Evaluates the 9-dimensional forensic feature vector via `fdr_review_prioritizer.joblib`.
    - `POST /api/v1/vision/segment`: Runs computer vision segmentation for bank seal ink and authorized signature bounding masks.
    - `POST /api/v1/semantic/validate`: Evaluates FDR RDF graphs against official AICTE / UGC SHACL shapes.
  - Communication: Signed mutual HMAC HTTP requests with a strict 3-second timeout circuit breaker in Next.js.

### C. Semantic Web: W3C RDF Ontology & SHACL Shapes
- **Problem Solved**: Regulatory rules (such as tenure boundaries, joint lien marking, non-negative amounts, and approved commercial bank lists) are currently hardcoded in imperative code.
- **Target Design**:
  - Define the formal FDR Domain Ontology in Turtle format (`fdr-ontology.ttl`) using standard ontologies (`schema.org`, `w3c/org`, and custom `fdr:` namespace).
  - Define SHACL constraint shapes (`fdr-shapes.ttl`):
    - Shape 1: FDR Minimum Value Constraint ($V \ge \text{Mandated Deposit}$).
    - Shape 2: Joint Lien Holder Validation (must name the statutory regulatory council).
    - Shape 3: Auto-Renewal Clause Enforcement.
    - Shape 4: Issuing Bank Eligibility (must belong to RBI Scheduled Commercial Banks list).
  - Validation: Every uploaded and OCR-extracted FDR generates a transient JSON-LD / Turtle graph validated by `pySHACL` returning a standard W3C Validation Report (`sh:conforms`, `sh:resultSeverity`, `sh:resultMessage`).

### D. Bank Core Verification Gateway
- **Problem Solved**: Hackathon environments cannot hit live RBI / SFMS banking core switches, but prototype architectures must reflect actual banking security invariants.
- **Target Design**:
  - Maintain the existing clean provider abstraction:
    - `SandboxBankVerificationProvider`: Fully functional, returns explicit `SANDBOX_MATCH`, `SANDBOX_MISMATCH`, and `INCONCLUSIVE` flags with disclaimer.
    - `ProductionBankVerificationProvider`: Refuses execution with `NOT_CONFIGURED` unless valid production certificates, mTLS keys, and API secrets are provided.
  - Remove/archive legacy duplicate file [`src/lib/fdr/bankVerification.ts`](file:///C:/Users/Kishore/OneDrive/Desktop/SIH%202026/src/lib/fdr/bankVerification.ts) to eliminate the risk of accidental `VERIFIED` status pollution.

### E. Security, Authentication & Tenant Boundary
- **Problem Solved**: Current API endpoints fall back to a mock user session when request headers are omitted.
- **Target Design**:
  - Create [`src/middleware.ts`](file:///C:/Users/Kishore/OneDrive/Desktop/SIH%202026/src/middleware.ts) as the central request interceptor.
  - Verify JWT session signatures from Supabase Auth / NextAuth.
  - Enforce strict role hierarchy:
    1. `REGULATORY_OFFICER` / `ADMIN`: Global read/write and resolution authority.
    2. `APPLICANT_NODAL_OFFICER`: Strictly partitioned to own `institutionId`.
    3. `ANONYMOUS`: Rejected with HTTP 401 across all `/api/fdr/*` routes.
  - Secure Document Storage: Store files in private, authenticated cloud storage buckets (Supabase Private Storage with signed time-limited URLs) replacing local server disk writes.

---

## 3. Subsystem Dependency Map

```mermaid
graph TD
    Phase1["Phase 1: Readiness Audit & Target Architecture"] --> Phase2["Phase 2: OCR Bounding Box & Downstream Geometry"]
    Phase2 --> Phase3["Phase 3: Digital PDF Rasterization & Legacy Cleanup"]
    Phase2 --> Phase4["Phase 4: Python AI Microservice (FastAPI & ML Triage)"]
    Phase3 --> Phase5["Phase 5: W3C RDF Ontology & SHACL Regulatory Validation"]
    Phase4 --> Phase6["Phase 6: Deep Learning Vision Stamp/Signature Segmentation"]
    Phase1 --> Phase7["Phase 7: Production Security, Supabase Auth & Storage Hardening"]
    Phase5 & Phase6 & Phase7 --> Phase8["Phase 8: End-to-End Throughput, Load Testing & Audit Report"]
```

---

## 4. Phase-by-Phase Implementation Checklist

### Phase 1: Read-Only Audit & Verified Implementation Plan *(COMPLETED)*
- [x] Inspect package versions, Prisma schema, migrations, Next.js configuration.
- [x] Trace OCR bounding boxes, forensics, risk engine, and ML code paths.
- [x] Run safe diagnostic tests (208 passing tests, zero failures).
- [x] Deliver `docs/implementation/current-state-audit.md` and `docs/implementation/target-architecture.md`.
- **Completion Check**: Reports generated and verified against repository state.

---

### Phase 2: OCR Bounding Box Propagation & Forensic Linkage *(COMPLETED)*
- [x] Implement multi-token enclosing bounding box calculator (`findFieldBoundingBox()`).
- [x] Update candidate field extraction to attach bounding boxes to `fdrNumber`, `bankName`, `amount`, `dates`, `ifsc`.
- [x] Connect complete raw OCR word tokens to downstream layout and seal/signature analyzers.
- [x] Add regression tests for single/multi-word bounding boxes and downstream linkage.
- **Completion Check**: All 208 unit tests pass; `npx tsc --noEmit` and `npm run build` succeed with exit code 0.

---

### Phase 3: Digital PDF Page Rasterization & Legacy Code Cleanup *(COMPLETED)*
- [x] **Prerequisites**: Phase 2 completed.
- [x] **Technical Scope**:
  1. Add canvas/image rasterization for digital PDFs in `extractPdfTextAndOcr()` via `pdfRasterizer.ts` so born-digital PDFs generate pixel-accurate word bounding boxes identical to scans.
  2. Safely archived legacy duplicate `src/lib/fdr/bankVerification.ts` to `docs/implementation/archive/bankVerification.legacy.ts.txt` and removed it from source tree without altering authoritative `bankVerificationProvider.ts`.
  3. Verified non-regression across all 223 unit and forensic tests.
- [x] **Files Modified / Created**:
  - `src/lib/fdr/pdfRasterizer.ts` (created)
  - `src/lib/fdr/__tests__/pdfRasterizer.test.ts` (created)
  - `docs/implementation/archive/bankVerification.legacy.ts.txt` (created)
  - `src/lib/fdr/bankVerification.ts` (removed)
  - `src/lib/fdr/types.ts` (updated)
  - `src/lib/fdr/ocrEngine.ts` (updated)
  - `src/lib/fdr/elaAndLayoutAnalyzer.ts` (updated)
  - `src/lib/fdr/sealAndSignatureDetector.ts` (updated)
- **Completion Check**: All 15 rasterizer tests pass; total test suite passes 223/223 tests; `npx tsc --noEmit` and `npm run build` succeed with exit code 0.

---

### Phase 4: Python AI Microservice (FastAPI & ML Triage)
- [ ] **Prerequisites**: Phase 1 & 2 completed.
- [ ] **Technical Scope**:
  1. Create `ai-service/` containing a standalone FastAPI application (`app/main.py`).
  2. Implement inference route `POST /api/v1/triage/prioritize` loading `ml-prototype/fdr_review_prioritizer.joblib`.
  3. Implement client caller in Next.js (`src/lib/fdr/mlClient.ts`) with timeout fallback to heuristic risk engine if AI service is offline.
  4. Write standalone pytest tests for FastAPI service.
- [ ] **Files to Create/Modify**:
  - `ai-service/pyproject.toml` or `ai-service/requirements.txt`
  - `ai-service/app/main.py`
  - `ai-service/app/services/triage.py`
  - `ai-service/tests/test_triage.py`
  - `src/lib/fdr/mlClient.ts`
  - `src/lib/fdr/riskEngine.ts`
- **Completion Check**: `pytest ai-service/tests` passes; Next.js route `/api/fdr/[fdrId]/documents` includes advisory `aiReviewPriority` without breaking offline mode.

---

### Phase 5: W3C RDF Ontology & SHACL Regulatory Validation
- [ ] **Prerequisites**: Phase 4 completed (uses Python semantic stack).
- [ ] **Technical Scope**:
  1. Author `ai-service/app/schemas/fdr-ontology.ttl` with formal classes (`fdr:FixedDepositReceipt`, `fdr:IssuingBank`, `fdr:LienHolder`).
  2. Author `ai-service/app/schemas/fdr-shapes.ttl` enforcing AICTE/UGC statutory norms.
  3. Integrate `pySHACL` in FastAPI service (`POST /api/v1/semantic/validate`).
  4. Connect validation report into Next.js risk finding synthesis (`SHACL_VIOLATION` category).
- [ ] **Files to Create/Modify**:
  - `ai-service/app/schemas/fdr-ontology.ttl`
  - `ai-service/app/schemas/fdr-shapes.ttl`
  - `ai-service/app/services/shacl_validator.py`
  - `src/lib/fdr/types.ts`
  - `src/lib/fdr/riskEngine.ts`
- **Completion Check**: An FDR with maturity tenure < 36 months or missing joint lien triggers a structured `sh:ValidationResult` mapped to an explainable regulatory risk finding.

---

### Phase 6: Deep Learning Vision Stamp & Signature Segmentation
- [ ] **Prerequisites**: Phase 4 completed.
- [ ] **Technical Scope**:
  1. Train or wrap a lightweight vision segmentation pipeline (YOLOv8-nano / OpenCV contour segmenter) for official bank round seals and signatures.
  2. Expose `POST /api/v1/vision/segment` returning normalized bounding boxes and ink-density certainty scores.
  3. Integrate into `src/lib/fdr/sealAndSignatureDetector.ts` to replace pure chromatic heuristics with vision model inferences when the AI service is active.
- [ ] **Files to Create/Modify**:
  - `ai-service/app/services/vision_segmenter.py`
  - `src/lib/fdr/sealAndSignatureDetector.ts`
  - `src/lib/fdr/__tests__/sealAndSignatureDetector.test.ts`
- **Completion Check**: Test fixtures verify that complex stamps on textured paper backgrounds are accurately localized without false positive alerts on letterhead logos.

---

### Phase 7: Production Security, Supabase Auth & Storage Hardening
- [ ] **Prerequisites**: Phase 1 completed.
- [ ] **Technical Scope**:
  1. Create `src/middleware.ts` to enforce session validation on `/admin/*` and `/api/fdr/*`.
  2. Replace header-mock fallback in `src/lib/fdr/auth.ts` with Supabase JWT token verification.
  3. Implement Supabase Storage client in `src/lib/storage/fdrStorage.ts` with local filesystem fallback for development.
  4. Configure connection pooler retry parameters in `src/lib/db.ts` to gracefully survive transient Supabase pooler connection resets.
- [ ] **Files to Create/Modify**:
  - `src/middleware.ts`
  - `src/lib/fdr/auth.ts`
  - `src/lib/storage/fdrStorage.ts`
  - `src/lib/db.ts`
- **Completion Check**: Unauthenticated requests receive HTTP 401; authenticated regulatory officers receive time-limited signed download URLs.

---

### Phase 8: Throughput Evaluation, Stress Testing & SIH Final Packaging
- [ ] **Prerequisites**: Phases 1–7 completed.
- [ ] **Technical Scope**:
  1. Run concurrent upload stress test (20 simultaneous multi-page FDR uploads) evaluating OCR queue latency and memory consumption.
  2. Benchmark Tesseract worker pool recycling and V8 heap limits.
  3. Deliver final SIH 2026 executive evaluation summary and demonstration script.
- **Completion Check**: System maintains < 2.5s P95 processing latency for single-page documents with 0 memory leaks across 100 sequential requests.
