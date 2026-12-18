# FDR Guardian AI — Priority 1.5A
## Institutional FDR Operations: Domain Architecture Audit & Workflow Specification

**Project:** FDR Guardian AI (`SIH 2026` — Problem Statement `SIH26265`)  
**Workspace:** `c:\Users\Kishore\OneDrive\Desktop\SIH 2026`  
**Git Branch / HEAD:** `feature/fdr-ocr-ml` @ `9c805eb`  
**Runtime Stack:** Next.js `15.5.29` / React `19.1.0` / Prisma `7.10.1` (`@prisma/adapter-pg` + `pg`)  
**Isolated Local PostgreSQL:** `127.0.0.1:5434/fdr_phase26_test?schema=public` (`16` migrations applied)  
**Audit Scope:** Strictly read-only repository & domain specification (zero code, schema, migration, environment, Docker, or database mutations)  
**Audit Date:** December 18, 2026

---

## Executive Architectural Summary

FDR Guardian AI has completed infrastructure stabilization (Prisma `7.10.1` ESM + `PrismaPg`, durable multi-instance session security, private SHA-256 document storage, hardened 10-stage forensic pipeline orchestrator, Obsidian UI system, and authenticated local PostgreSQL recovery). However, auditing the end-to-end domain model, API surface, lifecycle engine, and UI reveals a fundamental structural split: **downstream forensic processing, release readiness, and read telemetry are heavily engineered, whereas upstream institutional onboarding and primary FDR registration do not yet exist in live APIs or UI**, leaving the local database operational at `1` administrator user, `0` institutions, `0` FDR instruments, `0` documents, and `7` persisted audit log entries.

Key verified architectural findings from direct codebase inspection:

1. **Zero Primary Registration Entry Points:** There are **zero** `/api/institutions/**` or `/api/applications/**` routes and **zero** `POST /api/fdr` routes or primary creation actions. [ApplicationWizard.tsx](file:///c:/Users/Kishore/OneDrive/Desktop/SIH%202026/src/components/ApplicationWizard.tsx) (`870` lines) has zero importers anywhere in `src/`, and `FdrInstrument` records can currently only be created programmatically via renewal replacement (`executeFdrRenewalReplacement`, which requires an existing `predecessorId`) or out-of-band scripts.
2. **Rigid Institution Schema & Identity Coupling:** `Institution` (`institutions`) contains only `{ id, userId, name, trustName, landAreaAcres, createdAt, updatedAt }` with a `1:N` `User -> Institution` ownership key, no institutional identifier (AICTE Permanent ID / AISHE code), no verification status, no contact/address metadata, and no N:M user-institution membership table.
3. **Database `Role` Enum vs. Application Policy Role Drift:** `prisma/schema.prisma` defines `enum Role` with only `4` values (`applicant | scrutiny_officer | evc_inspector | admin`), whereas `src/lib/fdr/auth.ts`, `src/lib/fdr/lifecycleStateMachine.ts`, `src/lib/fdr/documentAuthorization.ts`, and `src/lib/fdr/lifecycleService.ts` enforce granular role strings (`"AICTE Regional Director"`, `"Central Audit Inspector"`, `"Finance & Bank Liaison Desk"`, `"REVIEWER"`, `"Institution Nodal Officer"`, etc.) that cannot be persisted into `users.role`. Meanwhile, [Sidebar.tsx](file:///c:/Users/Kishore/OneDrive/Desktop/SIH%202026/src/components/shell/Sidebar.tsx) renders a UI `"Switch"` role modal stored solely in React local state inside [AppShell.tsx](file:///c:/Users/Kishore/OneDrive/Desktop/SIH%202026/src/components/shell/AppShell.tsx) with zero server effect.
4. **Disconnected Hardened Lifecycle Engine:** [lifecycleStateMachine.ts](file:///c:/Users/Kishore/OneDrive/Desktop/SIH%202026/src/lib/fdr/lifecycleStateMachine.ts) implements optimistic concurrency, idempotency keys, replacement cycle checks, hash-chained audit logs, and strict `evaluateVerifiedRegisterEligibility()` gates—**none of its four mutation entry points are wired to any API route or UI action**. Conversely, live mutation paths either bypass state-machine verification (`POST /api/fdr/releases/[requestId]` via `transitionReleaseRequest()`), only handle partial transitions (`submitFdrRenewalAction` stalls at `RENEWAL_REQUESTED`), or write unchained `FdrAuditLog` rows (`confirmBankLienAction`).
5. **UI Parameter & Audit-Chain Gaps:** `FdrControlRoom.tsx` drops `preferMode` and `simulationScenario` when calling `requestBankVerificationAction()`, workbench Server Action calls pass hardcoded placeholder display strings (`"usr-officer-01"` / `"Dr. R. Ramanathan"`) that server code overrides via session lookup, `evaluateReleaseReadiness()` hardcodes Check 5 (`bufferPreserved = true`), and `getCommandCenterData()` caps `recentAuditLogs` at `20` rows with no paginated audit API.

---

## 1. Complete Domain Model Inventory (`29` Models, `8` Enums)

Verified directly from [schema.prisma](file:///c:/Users/Kishore/OneDrive/Desktop/SIH%202026/prisma/schema.prisma) and database-level SQL constraints in [20261107200000_durable_assignments_and_storage_reconciliation](file:///c:/Users/Kishore/OneDrive/Desktop/SIH%202026/prisma/migrations/20261107200000_durable_assignments_and_storage_reconciliation/migration.sql), [20261207000000_phase03_auth_security_persistence](file:///c:/Users/Kishore/OneDrive/Desktop/SIH%202026/prisma/migrations/20261207000000_phase03_auth_security_persistence/migration.sql), [20261207120000_phase04_lifecycle_transaction_integrity](file:///c:/Users/Kishore/OneDrive/Desktop/SIH%202026/prisma/migrations/20261207120000_phase04_lifecycle_transaction_integrity/migration.sql), and [20261207180000_phase05_forensic_pipeline_jobs](file:///c:/Users/Kishore/OneDrive/Desktop/SIH%202026/prisma/migrations/20261207180000_phase05_forensic_pipeline_jobs/migration.sql).

### 1.1 Prisma Enum Inventory (`8` Enums)

| Enum Name | Defined Values | Consumed By | Architectural / Validation Notes |
|---|---|---|---|
| `Role` | `applicant`, `scrutiny_officer`, `evc_inspector`, `admin` | `User.role` | Severely narrower than app policy role sets; missing dedicated reviewer/director/finance/institution-admin roles. |
| `FdrVerificationState` | `PENDING`, `VERIFIED`, `DEFICIENT`, `REJECTED` | `FdrInstrument.verificationState`, `FdrVerificationEvent` (`previousState`, `newState`) | Dimension 1 of 3. Terminal quarantine state: `REJECTED`. |
| `FdrAdministrativeState` | `PLEDGED_ACTIVE`, `MATURED_PENDING_ACTION`, `RENEWED`, `RELEASE_PENDING`, `RELEASED`, `FORFEITED_ENCASHED` | `FdrInstrument.administrativeState` | Dimension 2 of 3. `RENEWED`, `RELEASED`, `FORFEITED_ENCASHED` are terminal. |
| `FdrRenewalState` | `ORIGINAL`, `RENEWAL_REQUESTED`, `RENEWAL_IN_PROGRESS`, `RENEWED_ACTIVE`, `REPLACED_SUPERSEDED` | `FdrInstrument.renewalState` | Dimension 3 of 3. `REPLACED_SUPERSEDED` permanently excludes capital from totals. |
| `FdrDocumentType` | `FDR_CERTIFICATE_SCAN`, `BANK_CONFIRMATION_LETTER`, `LIEN_ENDORSEMENT`, `TRIPARTITE_AGREEMENT`, `RENEWAL_ADVICE`, `NOC_RELEASE_ORDER` | `FdrDocument.documentType` | Drives private bucket routing (`documents` vs `correspondence` / `evidence`) in `fdrStorage.ts`. |
| `AlertSeverity` | `CRITICAL`, `WARNING`, `INFO` | `FdrAlert.severity`, `FdrRiskFinding.severity`, `DocumentLayoutFinding.severity` | Shared across compliance alerts, layout anomalies, and unified risk findings. |
| `AlertType` | `MATURITY_CRITICAL_30D`, `MATURITY_WARNING_60D`, `EXPIRED_NO_RENEWAL`, `LIEN_MISSING`, `STATUTORY_DEFICIT`, `UNRESOLVED_DISCREPANCY`, `RENEWAL_EVIDENCE_MISSING` | `FdrAlert.alertType` | Synced idempotently by `alertEngine.ts`. |
| `ReleaseRequestStatus` | `SUBMITTED`, `UNDER_SCRUTINY`, `COMMITTEE_REVIEW`, `APPROVED`, `REJECTED`, `DISBURSED` | `FdrReleaseRequest.status` | 6-state petition workflow evaluated by `evaluateReleaseReadiness()`. |

### 1.2 Domain Model Catalog (`29` Models across `5` Bounded Areas)

#### A. Affiliation, User & Institution Core (`5` Models)

| Model (`@@map`) | Purpose & Lifecycle Relevance | Key Attributes | Relationships & Foreign Keys | Unique / SQL Constraints & Indexes | Ownership, Role Access & Service Consumers |
|---|---|---|---|---|---|
| `User` (`users`) | Authenticated principal identity and session security anchor. | `id` (UUID), `email`, `password_hash`, `role` (`Role`), `tokenValidAfter`, `sessionVersion`, `createdAt`, `updatedAt` | Parent to `Institution[]`, `AuthSession[]`, `RevokedSession[]` | `@unique(email)` (`User.email` -> SQL unique index) | Global system identity; self-readable (`/api/auth/me`); provisioned via `/api/auth/provision-admin` (one-time `admin` lock); consumed by `login`, `change-password`, `refresh`, `session.ts`. |
| `Institution` (`institutions`) | Educational institution entity anchoring compliance & pledged FDR custody. | `id` (UUID), `userId`, `name`, `trustName`, `landAreaAcres` (`Float`), `createdAt`, `updatedAt` | FK `userId -> users.id` (`Cascade`); parent to `Facility[]`, `Faculty[]`, `Application[]`, `FdrInstrument[]`, `FdrReleaseRequest[]`, `FdrAlert[]`, `FdrAuditLog[]` | PK `id`; no unique code, no permanent ID, no status column | Owned by single `User` (`userId`); cross-tenant checked in `verifyFdrAccess()`; queried via `Application.institution` in `/admin/dashboard/actions.ts` and `include: { institution: true }` across FDR routes. **No creation API.** |
| `Facility` (`facilities`) | Institutional infrastructure & room area compliance records. | `id`, `institutionId`, `roomType`, `areaSqM` (`Float`), `seatingCapacity` (`Int`), `isBarrierFree`, timestamps | FK `institutionId -> institutions.id` (`Cascade`) | PK `id` | Scoped to parent `Institution`; read via `fetchApplications()` for `validateBuiltUpArea()`. **No write API.** |
| `Faculty` (`faculties`) | Institutional teaching staff records used for FSR compliance. | `id`, `institutionId`, `panNumber`, `fullName`, `cadre`, `qualification`, timestamps | FK `institutionId -> institutions.id` (`Cascade`) | PK `id`; no unique `(institutionId, panNumber)` | Scoped to parent `Institution`; read via `fetchApplications()` for `calculateFacultyStudentRatio()`. **No write API.** |
| `Application` (`applications`) | Institutional affiliation/scrutiny dossier record. | `id`, `institutionId`, `currentStatus` (`String` default `"submitted"`), `terChargesPaid`, `submissionDate`, timestamps | FK `institutionId -> institutions.id` (`Cascade`) | PK `id`; `currentStatus` untyped string (not an enum) | Read via `fetchApplications()` (tenant-scoped or regulatory); updated via `updateApplicationScrutiny()` (`CENTRAL_REGULATORY_ROLES` only). **No creation API.** |

#### B. FDR Core & Private Document Custody (`2` Models)

| Model (`@@map`) | Purpose & Lifecycle Relevance | Key Attributes | Relationships & Foreign Keys | Unique / SQL Constraints & Indexes | Ownership, Role Access & Service Consumers |
|---|---|---|---|---|---|
| `FdrInstrument` (`fdr_instruments`) | Core financial security deposit certificate and 3-dimension state machine root. | `id`, `institutionId`, `fdrNumber`, `bankName`, `branchName`, `ifscCode`, `currency` (`"INR"`), `amount` (`Decimal(15,2)`), `issueDate`, `maturityDate`, `tenureMonths`, `interestRate` (`Decimal(5,2)`), `jointHolderName`, `isLienMarked`, `lienConfirmedAt`, `verificationState`, `administrativeState`, `renewalState`, `version` (`Int`), `predecessorId` | FK `institutionId -> institutions.id` (`Cascade`); self-relation `"FdrReplacements"` `predecessorId -> fdr_instruments.id` (`SetNull`); parent to `FdrDocument[]`, `DocumentBarcode[]`, `FdrAssignment[]`, `FdrVerificationEvent[]`, `FdrBankVerificationRequest[]`, `FdrRenewalRequest[]`, `FdrReleaseRequest[]`, `FdrAlert[]`, `FdrRiskFinding[]`, `FdrForensicJob[]`, `FdrAuditLog[]` | `@unique(fdrNumber)`; SQL partial unique index `fdr_instruments_predecessorId_unique_idx` (`WHERE predecessorId IS NOT NULL`); 5 SQL CHECKs (`amount > 0`, `tenureMonths > 0`, `interestRate >= 0`, `currency = 'INR'`, `predecessorId IS NULL OR predecessorId <> id`); indexes on `institutionId`, `maturityDate`, `verificationState`, `administrativeState`, `predecessorId` | Strictly isolated by `institutionId`. Institutions & assigned reviewers read; regulatory officers write scrutiny/lien/bank checks/assignments; privileged director/finance/admin roles authorize `RELEASED`/`FORFEITED_ENCASHED`. Consumed by `service.ts`, `lifecycleService.ts`, `lifecycleStateMachine.ts`, and nearly all `/api/fdr/**` handlers. |
| `FdrDocument` (`fdr_documents`) | Encrypted/private file metadata linked to an FDR instrument. | `id`, `fdrId`, `documentType`, `fileName`, `fileUrl` (legacy default `""`), `fileSizeBytes`, `mimeType`, `storageKey`, `sha256Checksum`, `uploadedByUserId`, `uploadedByRole`, `processingStatus`, `isVerified`, `verifiedAt`, timestamps | FK `fdrId -> fdr_instruments.id` (`Cascade`); children `DocumentExtraction[]`, `DocumentMetadata?`, `DocumentBarcode[]`, `DocumentElaResult?`, `DocumentLayoutFinding[]`, `DocumentVisualRegion[]`, `FdrRiskFinding[]`, `FdrForensicJob[]` | `@unique(storageKey)`; indexes `fdrId`, `storageKey` | Inherits `institutionId` via `fdr`; governed by `authorizeFdrDocumentAccess()` (ownership + role capability + assignment + signed access token). Consumed by `/documents`, `/download`, `/access-url`, `/pipeline`, and `service.ts`. |

#### C. Document Forensics & Extraction Telemetry (`7` Models)

| Model (`@@map`) | Purpose & Lifecycle Relevance | Key Attributes | Relationships & Foreign Keys | Unique / Indexes | Ownership, Role Access & Service Consumers |
|---|---|---|---|---|---|
| `DocumentExtraction` (`document_extractions`) | OCR/PDF extracted text and structured candidate fields + provenance. | `id`, `documentId`, `extractedFdrNumber`, `extractedAmount` (`Decimal(15,2)?`), `extractedBankName`, `extractedIfsc`, `extractedIssueDate`, `extractedMaturityDate`, `extractedInstitutionName`, `confidenceScore` (`Float?`), `confidenceStatus`, `ocrEngine`, `ocrVersion`, `processingDurationMs`, `rawExtractionJson`, `provenanceJson`, `status` | FK `documentId -> fdr_documents.id` (`Cascade`); parent to `DocumentFieldCorrection[]` | `@@index([documentId])` (1:N allows extraction history, though code commonly queries `[0]` / `take: 1`) | Scoped via `document.fdr.institutionId`; read (`forensic` op) via `/ocr` & `getFdrDocuments()`. Consumed by `ocrEngine.ts`, `forensicPipelineOrchestrator.ts`. |
| `DocumentFieldCorrection` (`document_field_corrections`) | Non-overwriting human corrections to extracted candidate fields. | `id`, `extractionId`, `fieldName`, `originalValue`, `correctedValue`, `correctedByUserId`, `correctedByUserName`, `correctedByUserRole`, `justification`, `createdAt` | FK `extractionId -> document_extractions.id` (`Cascade`) | `@@index([extractionId])` | Requires `forensic_write` (`REGULATORY_SCRUTINY_WRITE_ROLES`); blocked for `applicant` / institutional roles. Written via `POST .../corrections` and `submitFieldCorrectionAction()`. |
| `DocumentMetadata` (`document_metadata`) | EXIF / PDF XMP producer, software, timestamp & geometry inspection. | `id`, `documentId`, `software`, `producer`, `creator`, `cameraMake`, `cameraModel`, `creationDate`, `modificationDate`, `pageCount`, `imageWidth`, `imageHeight`, `analyzerVersion`, `rawMetadataJson`, `findingsJson`, `status`, `analyzedAt` | FK `documentId -> fdr_documents.id` (`Cascade`) | `@unique(documentId)` (`1:1`), `@@index([documentId])` | Scoped via `document.fdr.institutionId`; read via `GET .../metadata` & `ml-screening`. Persisted by `metadataAnalyzer.ts`. |
| `DocumentBarcode` (`document_barcodes`) | Decoded QR/1D barcode payloads & cross-validation comparisons vs. FDR ledger. | `id`, `documentId`, `fdrId`, `barcodeType`, `rawPayload`, `pageNumber`, `schemaType`, `extractedFdrNumber`, `extractedAmount` (`Decimal(15,2)?`), `extractedBankName`, `extractedIssueDate`, `extractedMaturityDate`, `parsedFieldsJson`, `comparisonsJson`, `validationStatus`, `hasMismatch`, `riskFindingCreated`, `analyzerVersion`, `analyzedAt` | FK `documentId -> fdr_documents.id` (`Cascade`); FK `fdrId -> fdr_instruments.id` (`Cascade`) | `@@index([documentId])`, `@@index([fdrId])`, `@@index([validationStatus])` | Dual FK to both `FdrDocument` and `FdrInstrument`. Read via `GET .../barcodes`, `ml-screening`, `getFdrDocuments()`. Persisted by `barcodeAnalyzer.ts`. |
| `DocumentElaResult` (`document_ela_results`) | JPEG/PNG/Raster Error Level Analysis metrics & private heatmap key. | `id`, `documentId`, `recompressionQuality`, `averageErrorLevel`, `peakError`, `highDiscrepancyRatio`, `diagnosticStorageKey`, `formatType`, `status`, `findingsJson`, `analyzerVersion`, `analyzedAt` | FK `documentId -> fdr_documents.id` (`Cascade`) | `@unique(documentId)` (`1:1`), `@@index([documentId])` | Heatmaps stored in private diagnostics bucket keyed by `diagnosticStorageKey`, streamed via authorized `GET .../ela/image` and `GET .../ela`. Persisted by `elaAndLayoutAnalyzer.ts`. |
| `DocumentLayoutFinding` (`document_layout_findings`) | OCR bounding-box geometric anomalies (baseline tilt, font jump, collisions). | `id`, `documentId`, `anomalyType`, `pageNumber`, `severity` (`AlertSeverity`), `fieldName`, `observedValue`, `thresholdApplied`, `boundingBoxJson`, `explanation`, `recommendedAction`, `analyzerVersion`, `analyzedAt` | FK `documentId -> fdr_documents.id` (`Cascade`) | `@@index([documentId])`, `@@index([anomalyType])` | Read via `GET .../layout`, `ml-screening`, `getFdrDocuments()`. Persisted by `elaAndLayoutAnalyzer.ts`. |
| `DocumentVisualRegion` (`document_visual_regions`) | Experimental heuristic seal/signature candidate bounding boxes + manual review state. | `id`, `documentId`, `candidateClass`, `detectionMethod`, `detectionStatus`, `pageNumber`, `confidenceScore`, `boundingBoxJson`, `anchorText`, `inkCharacteristics`, `limitations`, `isVerifiedByReviewer`, `reviewerRemarks`, `reviewedByUserId`, `reviewedAt`, `analyzerVersion` | FK `documentId -> fdr_documents.id` (`Cascade`) | `@@index([documentId])`, `@@index([candidateClass])`, `@@index([detectionStatus])` | Read via `GET .../visual-regions`; reviewed via `PATCH .../visual-regions/[regionId]` (`forensic_write` only). Persisted by `sealAndSignatureDetector.ts`. |

#### D. Workflow, Governance & Compliance Lifecycle (`8` Models)

| Model (`@@map`) | Purpose & Lifecycle Relevance | Key Attributes | Relationships & Foreign Keys | Unique / SQL Constraints & Indexes | Ownership, Role Access & Service Consumers |
|---|---|---|---|---|---|
| `FdrVerificationEvent` (`fdr_verification_events`) | Immutable record of human verification transitions (`PENDING -> VERIFIED/DEFICIENT/REJECTED`). | `id`, `fdrId`, `officerUserId`, `officerName`, `officerRole`, `actionTaken`, `previousState`, `newState`, `remarks`, `correlationId`, `reasonCode`, `idempotencyKey`, `createdAt` | FK `fdrId -> fdr_instruments.id` (`Cascade`) | `@unique(idempotencyKey)`, `@@index([fdrId])`, `@@index([correlationId])` | Written ONLY by `executeVerificationTransition()` (`lifecycleStateMachine.ts`) — **currently zero HTTP/UI callers**! Returned in `getInstrumentLifecycleDetail()`. |
| `FdrBankVerificationRequest` (`fdr_bank_verification_requests`) | Log of bank gateway / sandbox verification inquiries and outcomes. | `id`, `fdrId`, `correlationId`, `providerKey`, `providerMode`, `requestedFdrNumber`, `requestedAmount` (`Decimal(15,2)`), `requestedBankName`, `requestedIfsc`, `status`, `responseOutcome`, `comparedFieldsJson`, `verifiedAmount` (`Decimal(15,2)?`), `verifiedBankName`, `verifiedAccountStatus`, `isLienConfirmed`, `disclaimer`, `inconclusiveReason`, `errorCode`, `errorMessage`, `requestedByUserId`, `requestedByUserName`, `requestedByUserRole`, `durationMs` | FK `fdrId -> fdr_instruments.id` (`Cascade`) | `@unique(correlationId)`, indexes on `fdrId`, `correlationId`, `responseOutcome`, `providerMode` | Initiated by `CENTRAL_REGULATORY_ROLES` (`POST /api/fdr/[fdrId]/verify-bank` or `requestBankVerificationAction`); read by tenant-authorized users via `GET .../verify-bank`. Consumed by `bankVerificationProvider.ts`. |
| `FdrRenewalRequest` (`fdr_renewal_requests`) | Institution/officer renewal petitions & replacement lineage linkage. | `id`, `fdrId`, `requestedTenureMonths`, `proposedMaturityDate`, `proposedAmount` (`Decimal(15,2)?`), `status` (untyped String default `"PENDING"`), `officerRemarks`, `idempotencyKey`, `replacementFdrId`, timestamps | FK `fdrId -> fdr_instruments.id` (`Cascade`); **NOTE: `replacementFdrId` has no Prisma `@relation` FK!** | `@unique(idempotencyKey)`, `@@index([fdrId])`, SQL CHECK `requestedTenureMonths > 0` | Created in `PENDING` by `submitFdrRenewalAction()`; completed in `executeFdrRenewalReplacement()` (unwired to HTTP/UI!). |
| `FdrReleaseRequest` (`fdr_release_requests`) | Security deposit release petition workflow with optimistic concurrency. | `id`, `fdrId`, `institutionId`, `requestedAmount` (`Decimal(15,2)`), `statutoryTenureCompleted`, `nocIssued`, `status` (`ReleaseRequestStatus`), `version` (`Int`), `idempotencyKey`, `submissionDate`, `committeeDecisionDate`, `committeeRemarks` | FK `fdrId -> fdr_instruments.id` (`Cascade`); FK `institutionId -> institutions.id` (`Cascade`) | `@unique(idempotencyKey)`, indexes `fdrId`, `institutionId`, SQL CHECK `requestedAmount > 0` | Read via `GET /api/fdr/releases` & `GET /api/fdr/releases/[requestId]`; transitioned via `POST /api/fdr/releases/[requestId]` (`transitionReleaseRequest`). **No creation API wired to UI (`createReleaseRequestAtomic` unwired).** |
| `FdrAlert` (`fdr_alerts`) | Operational compliance alerts (maturities, missing liens, discrepancies). | `id`, `fdrId?`, `institutionId`, `alertType` (`AlertType`), `severity` (`AlertSeverity`), `title`, `description`, `isResolved`, `version`, `resolvedAt`, `createdAt` | FK `fdrId -> fdr_instruments.id` (`Cascade`); FK `institutionId -> institutions.id` (`Cascade`) | `@@index([institutionId])`, `@@index([fdrId])`, `@@index([isResolved])` | Synced during `GET /api/fdr/sync` via `syncPersistentAlerts()`; resolved/noticed via `POST /api/fdr/sync` (`REGULATORY_SCRUTINY_WRITE_ROLES` + `INSTITUTIONAL_USER_ROLES` within institution scope). |
| `FdrRiskFinding` (`fdr_risk_findings`) | Provenance-linked automated compliance/forensic risk findings and adjudications. | `id`, `fdrId`, `documentId?`, `riskCode`, `category`, `sourceAnalysis`, `evidenceJson`, `ruleKey`, `ruleVersion`, `severity`, `description`, `recommendedAction`, `resolutionState` (default `"OPEN"`), `isResolved`, `version`, `reviewerDecision`, `reviewerJustification`, `resolvedByUserId`, `resolvedAt` | FK `fdrId -> fdr_instruments.id` (`Cascade`); FK `documentId -> fdr_documents.id` (`Cascade`) | Indexes `fdrId`, `documentId`, `category`, `resolutionState` | Read via `GET /api/fdr/[fdrId]/findings` & `getCommandCenterData()`; adjudicated via `PATCH .../findings/[findingId]` or `resolveRiskFindingServerAction()` (`CENTRAL_REGULATORY_ROLES` only). |
| `FdrAuditLog` (`fdr_audit_logs`) | Ledger of domain actions, before/after JSON snapshots & SHA-256 hash chain. | `id`, `fdrId?`, `institutionId?`, `actorId`, `actorName`, `actorRole`, `action`, `entityType`, `entityId`, `correlationId`, `reason`, `beforeStateJson`, `afterStateJson`, `previousHash`, `entryHash`, `detailsJson`, `createdAt` | FK `fdrId -> fdr_instruments.id` (`SetNull`); FK `institutionId -> institutions.id` (`SetNull`) | Indexes `institutionId`, `fdrId`, `correlationId`, `entryHash`, `createdAt` | Preserves history even if parent FDR/Institution deleted (`SetNull`); written by `recordFdrAuditLogTx()` (hash-chained) or unchained `create()`. Read via `getCommandCenterData()` (`take: 20`!) & `/api/fdr/[fdrId]/lifecycle`. |
| `FdrAssignment` (`fdr_assignments`) | Reviewer-to-FDR assignment table enforcing 1 active reviewer per FDR. | `id`, `fdrId`, `reviewerId`, `reviewerName`, `reviewerRole`, `assignedBy`, `assignedAt`, `status` (`ACTIVE \| SUPERSEDED \| CLOSED`), `notes`, `closedAt`, timestamps | FK `fdrId -> fdr_instruments.id` (`Cascade`) | SQL partial unique index `fdr_assignments_fdrId_active_unique_idx` (`ON fdr_assignments(fdrId) WHERE status = 'ACTIVE'`); indexes `fdrId`, `status`, `reviewerId` | Written via `POST /api/fdr/[fdrId]/assignments` (`CENTRAL_REGULATORY_ROLES`, returns `409` on active P2002 collision); enforced by `authorizeFdrDocumentAccess()` for reviewer-scoped roles. |

#### E. Infrastructure: Storage Cleanup, Auth Security & Forensic Pipeline (`7` Models)

| Model (`@@map`) | Purpose & Lifecycle Relevance | Key Attributes | Relationships & Foreign Keys | Unique / SQL Constraints & Indexes | Ownership, Role Access & Service Consumers |
|---|---|---|---|---|---|
| `FdrStorageCleanupJob` (`fdr_storage_cleanup_jobs`) | Durable retry queue for orphaned private storage blobs after DB rollback. | `id`, `storageKey`, `sha256Checksum`, `fileSizeBytes`, `reason`, `status`, `attempts`, `lastFailureReason`, timestamps | Standalone operational queue | `@unique(storageKey)`, indexes `status`, `storageKey` | Internal server recovery via `fdrStorage.ts` (`cleanupUncommittedDocument`, journal reconciliation). |
| `AuthSession` (`auth_sessions`) | Multi-instance persistent session store enabling rotation & revocation. | `id`, `sessionId`, `userId`, `roleSnapshot`, `sessionVersion`, `ipAddress`, `userAgent`, `createdAt`, `lastRotatedAt`, `expiresAt`, `revokedAt`, `revocationReason` | FK `userId -> users.id` (`Cascade`) | `@unique(sessionId)`, indexes `userId`, `expiresAt`, `revokedAt` | Managed strictly server-side by `src/lib/auth/session.ts` (`/login`, `/me`, `/refresh`, `/logout`, `/change-password`). |
| `RevokedSession` (`revoked_sessions`) | Multi-instance durable blocklist for explicitly logged-out or rotated sessions. | `id`, `sessionId`, `userId?`, `reason`, `expiresAt`, `revokedAt` | FK `userId -> users.id` (`SetNull`) | `@unique(sessionId)`, indexes `userId`, `expiresAt` | Checked in `verifySessionTokenDurable()` prior to trusting HMAC session tokens. |
| `AuthRateLimit` (`auth_rate_limits`) | Durable multi-instance sliding-window throttling store for login defense. | `identifier` (`PK`), `attempts`, `firstAttemptAt`, `blockedUntil`, `updatedAt` | Standalone keyed by `ip_email:...` and `acct:...` | PK `identifier`, `@@index([blockedUntil])` | Enforced in `POST /api/auth/login` (`5` IP+email attempts / `15m`, `10` account attempts / `15m`) via `rateLimiter.ts`. |
| `SecurityAuditEvent` (`security_audit_events`) | Immutable security telemetry for failed logins, forged tokens, cross-tenant denials & unauthorized releases. | `id`, `eventType`, `severity`, `userId`, `email`, `actorRole`, `targetResource`, `ipAddress`, `detailsJson`, `createdAt` | Standalone security sink | Indexes `eventType`, `userId`, `createdAt` | Written by `securityAudit.ts` across `auth.ts`, `login/route.ts`, `releases/[requestId]/route.ts`, `reports/export/route.ts`, `sync/route.ts`. *(Note: no UI view exposes security audit events.)* |
| `FdrForensicJob` (`fdr_forensic_jobs`) | Lease-locked background/sync pipeline job per document checksum with retry/backoff. | `id`, `documentId`, `fdrId`, `institutionId`, `requestedByUserId`, `requestedByUserRole`, `documentChecksum`, `pipelineVersion`, `executionMode` (`SYNC_BOUNDED \| ASYNC_DURABLE`), `status` (`QUEUED \| RUNNING \| COMPLETE \| PARTIAL \| FAILED`), `idempotencyKey`, `attemptCount`, `maxAttempts`, `lockedByWorkerId`, `lockedAt`, `leaseExpiresAt`, `nextRunAt`, `startedAt`, `completedAt`, `durationMs`, `lastErrorCode`, `lastErrorMessage`, `configSnapshotJson` | FK `documentId -> fdr_documents.id` (`Cascade`); FK `fdrId -> fdr_instruments.id` (`Cascade`); parent to `FdrForensicStageState[]` | `@unique(idempotencyKey)`; SQL CHECKs (`attemptCount >= 0 AND maxAttempts > 0`, `status IN (...)`); indexes `documentId`, `fdrId`, `(status, nextRunAt)`, `leaseExpiresAt` | Created during `POST /documents` and reprocessed via `POST .../pipeline`; read by `GET .../pipeline`. Orchestrated by `forensicPipelineOrchestrator.ts`. |
| `FdrForensicStageState` (`fdr_forensic_stages`) | Per-stage provenance & execution state (`1..10`) guaranteeing honest partial/failed aggregation. | `id`, `jobId`, `documentId`, `stageName`, `stageOrder`, `required`, `status`, `analyzerName`, `analyzerVersion`, `processingConfigJson`, `artifactRef`, `actualResultSummary`, `failureReason`, `startedAt`, `completedAt`, `durationMs` | FK `jobId -> fdr_forensic_jobs.id` (`Cascade`) | `@unique([jobId, stageName])`; SQL CHECK `status IN ('PENDING','RUNNING','COMPLETED','SKIPPED','FAILED','TIMEOUT','UNAVAILABLE','NOT_CONFIGURED')`; indexes `documentId`, `status` | Updated atomically as each stage runs; evaluated by `computeDocumentCompletionStatus()`. |

### 1.3 Duplicate Concepts, Incomplete Relationships & Missing Validation Identified

1. **Dual Audit Logs without Unified Read Surface:** `FdrAuditLog` (workflow audit) and `SecurityAuditEvent` (security/access denials) coexist cleanly in intent, **but** no API or dashboard workspace queries `SecurityAuditEvent`, and `FdrAuditLog` mixes hash-chained writes (`recordFdrAuditLogTx`) with legacy unchained writes (`confirmBankLienAction`, `submitFdrRenewalAction`, `requestAdditionalEvidenceAction`, `provision-admin`, `updateApplicationScrutiny`) leaving `entryHash = null` rows that break contiguous chain expectations unless filtered (`where: { entryHash: { not: null } }`).
2. **Untyped String States Instead of Schema Enums:** `Application.currentStatus`, `FdrAssignment.status`, `FdrRenewalRequest.status`, `FdrRiskFinding.resolutionState`, `FdrDocument.processingStatus`, `FdrBankVerificationRequest.status/responseOutcome`, `FdrForensicJob.status`, and `FdrForensicStageState.status` rely on raw `String` columns (only `FdrForensicJob`/`StageState` add PostgreSQL `CHECK` constraints).
3. **Missing Foreign Keys & Links:**
   - `FdrRenewalRequest.replacementFdrId` stores a UUID without a Prisma relation/FK to `FdrInstrument.id`.
   - `FdrDocument.uploadedByUserId`, `FdrVerificationEvent.officerUserId`, `DocumentFieldCorrection.correctedByUserId`, `DocumentVisualRegion.reviewedByUserId`, `FdrRiskFinding.resolvedByUserId`, `FdrAssignment.reviewerId` / `assignedBy`, and `FdrAuditLog.actorId` are stored as unvalidated strings rather than FKs to `User.id` (which allowed UI placeholders like `"usr-officer-01"` historically before server session overrides).
   - `FdrForensicStageState.documentId` and `FdrForensicJob.institutionId` carry denormalized IDs without direct FK constraints.
4. **Institution Modeling Gaps (`institutions`):** Single-owner `User -> Institution` (`userId`) cannot model multiple institutional officers (Principal + Finance Officer + Trustee) on one institution, nor can `Institution` store statutory identifiers (`aictePermanentId` / `aisheCode`), registration/approval status, bank mandate contact details, or territorial jurisdiction (`state`, `region`).
5. **Unbounded Single-Row `institutions` Float Field:** `Institution.landAreaAcres` uses IEEE-754 `Float` (acceptable for land area, unlike `amount`/`interestRate` which correctly use `Decimal(15,2)` / `Decimal(5,2)`), and `DocumentFieldCorrection` stores `originalValue`/`correctedValue` as strings without field-specific numeric/date parsing validation on write beyond non-emptiness.

---

## 2. Institutional Workflow Audit & Architecture Diagram

### Current State Audit

- **Initial Admin Creation Only:** `POST /api/auth/provision-admin` creates the sole `admin` user when guarded by `ADMIN_PROVISIONING_KEY` and zero existing `admin` users (`Serializable` transaction). There is **no** user registration route, **no** officer/applicant account provisioning endpoint, **no** user management UI, and **no** institution binding endpoint.
- **Orphaned Affiliation Wizard:** `src/components/ApplicationWizard.tsx` provides a multi-step form (`InstitutionProfile` -> `Facilities` -> `Faculty` -> Review & Submit) backed by `src/lib/compliance.ts` (`calculateFacultyStudentRatio`, `validateBuiltUpArea`), **but it has zero imports across `src/`**, zero submit API/Server Action, and uses local placeholder defaults (`INITIAL_FACILITIES`, `INITIAL_FACULTY`).
- **Admin Dashboard Read-Only + Partial Mutation:** `/admin/dashboard` ([page.tsx](file:///c:/Users/Kishore/OneDrive/Desktop/SIH%202026/src/app/admin/dashboard/page.tsx) + [DashboardClient.tsx](file:///c:/Users/Kishore/OneDrive/Desktop/SIH%202026/src/app/admin/dashboard/DashboardClient.tsx) + [actions.ts](file:///c:/Users/Kishore/OneDrive/Desktop/SIH%202026/src/app/admin/dashboard/actions.ts)) correctly authenticates via `resolveServerActionAuth()`, scopes `fetchApplications()` cleanly (`isRegulatoryOfficer ? all : institutionId IN ownedIds`), and lets central regulatory roles update `Application.currentStatus` (`submitted | under_scrutiny | verified | deficient`), though per-item inspection remarks (`inspectionItems`, `overallRemarks`) are serialized only into an unchained `FdrAuditLog` entry (`detailsJson` stores `{ status, overallRemarks }`, discarding item-level remarks on reload).
- **Root Entry Redirection:** `src/app/page.tsx` immediately calls `redirect("/fdr")`; `/admin/dashboard` is not linked in `src/lib/navigation.ts` (`NAV_ITEMS`).

```mermaid
flowchart TD
    U0["Operator Bootstrap: POST /api/auth/provision-admin"] -->|"Creates single admin user"| DBUser["users (role: admin)"]
    U1["Applicant / Institution Onboarding"] -->|"MISSING: No user invite or register API"| GapUser["GAP: Cannot create applicant or officer accounts via UI/API"]
    U2["ApplicationWizard.tsx (Orphaned Component, 0 Callers)"] -->|"MISSING: No form action or API route"| GapInst["GAP: No POST /api/institutions or POST /api/applications"]
    DBInst["institutions (Empty: 0 rows) - Single userId FK, no AICTE ID/status"] -->|"Pre-existing records only"| AdminLoad["/admin/dashboard -> fetchApplications()"]
    AdminLoad -->|"Scoped by auth.institutionIds or Regulatory role"| AdminUI["DashboardClient.tsx (FSR & Area Norm Checks)"]
    AdminUI -->|"updateApplicationScrutiny() - CENTRAL_REGULATORY_ROLES"| AppUpdate["UPDATE applications.currentStatus + unchained FdrAuditLog"]
    DBInst -.->|"Missing link from Institutional Affiliation Approval"| FdrPrompt["Requirement: Only verified/active institutions should onboard pledged FDRs"]
```

---

## 3. FDR Registration Workflow Audit & Architecture Diagram

### Current State Audit

- **Hard Blocker — Zero Primary FDR Registration Path:** Searching `src/app/api/**` and `src/lib/**` confirms there is **no `POST /api/fdr` route, no `registerFdr` / `createFdrInstrument` service function, and no `"Register New FDR"` UI modal/button** anywhere in [FdrControlRoom.tsx](file:///c:/Users/Kishore/OneDrive/Desktop/SIH%202026/src/app/fdr/FdrControlRoom.tsx), `DocumentVaultView`, or `FdrForensicWorkbench`. Users see helpful guard tooltips such as `"Register an institutional FDR certificate before ingesting document scans"`, yet have no mechanism in the UI to register one.
- **Database Constraints Already Enforced:** When `FdrInstrument` records *are* inserted (currently only possible via `executeFdrRenewalReplacement` or seed/SQL), PostgreSQL enforces `@unique(fdrNumber)`, `currency = 'INR'`, `amount > 0`, `tenureMonths > 0`, `interestRate >= 0`, `predecessorId <> id`, partial unique `predecessorId`, and `Decimal(15,2)` / `Decimal(5,2)` exact types. Monetary helpers (`src/lib/fdr/money.ts`) provide `assertInrCurrency`, `toInrDecimal`, `toPaise`, `sumInrAmounts` with exact integer paise math.
- **Gap in Initial Registration Validation:** IFSC format validation (listed in FDR Trust Guard description), duplicate `(bankName, fdrNumber)` or fuzzy-duplicate screening, `maturityDate > issueDate` enforcement, mandatory initial certificate upload (`FDR_CERTIFICATE_SCAN`) linkage, and institution verification status check need an explicit transactional registration service (`POST /api/fdr` -> `registerFdrInstrumentTx`).

```mermaid
flowchart TD
    Actor["Authenticated Applicant or Regulatory Admin"] -->|"Step 1: Open /fdr Register"| NoUI["CURRENT GAP: No 'Register FDR' UI Modal or Form"]
    NoUI -->|"Would submit POST /api/fdr"| NoAPI["CURRENT GAP: No POST /api/fdr Route or Service"]
    NoAPI -->|"Target Server Validation (Needs Implementation)"| ValChecks["1. Authorize institutionId ownership\n2. Validate IFSC syntax, maturityDate > issueDate\n3. Parse exact INR Decimal(15,2) via money.ts\n4. Check unique fdrNumber & active tenure >= 0"]
    ValChecks -->|"Target Transactional Persist"| TxCreate["prisma.$transaction:\n- INSERT fdr_instruments (PENDING / PLEDGED_ACTIVE / ORIGINAL)\n- Optional atomic FDR_CERTIFICATE_SCAN intake\n- recordFdrAuditLogTx (SHA-256 chained)"]
    ExistingPath["ONLY EXISTING CREATION PATH: executeFdrRenewalReplacement()"] -->|"Requires existing predecessorId (Currently UNWIRED to UI/API)"| TxCreate
    TxCreate -->|"Triggers Private Vault Upload"| UploadRoute["POST /api/fdr/[fdrId]/documents -> 10-Stage Forensic Pipeline"]
```

---

## 4. Scrutiny, Lifecycle & Release Authorization Workflow Audit

### Dual Engine Split & Three-Dimension State Machine

FDR Guardian AI explicitly separates instrument lifecycle into **three independent enum dimensions** on `FdrInstrument` plus a **fourth petition state machine** on `FdrReleaseRequest`, backed by `lifecycleStateMachine.ts`:

1. **Verification Dimension (`FdrVerificationState`)**: `PENDING` -> `VERIFIED` | `DEFICIENT` | `REJECTED` (human-gated entry into Verified Register; `REJECTED` is terminal quarantine; `VERIFIED` can only move to `DEFICIENT`/`REJECTED`, never back to `PENDING`).
2. **Administrative Dimension (`FdrAdministrativeState`)**: `PLEDGED_ACTIVE` -> `MATURED_PENDING_ACTION` | `RENEWED` | `RELEASE_PENDING` | `FORFEITED_ENCASHED`. Direct jump from `PLEDGED_ACTIVE` to `RELEASED` is prohibited; `RELEASED` requires entering via `RELEASE_PENDING` and referencing an `APPROVED` or `DISBURSED` `FdrReleaseRequest` (`PRIVILEGED_RELEASE_ROLES` only).
3. **Renewal Lineage Dimension (`FdrRenewalState`)**: `ORIGINAL` -> `RENEWAL_REQUESTED` -> `RENEWAL_IN_PROGRESS` -> `RENEWED_ACTIVE` | `REPLACED_SUPERSEDED`. Non-overwriting lineage links successor via `predecessorId` (`assertNoReplacementCycle()` + DB partial unique index `fdr_instruments_predecessorId_unique_idx` + `predecessorId <> id`), preserving historical instruments while excluding `REPLACED_SUPERSEDED` and `RELEASED` from active pledged capital (`calculations.ts:58-60`).
4. **Release Petition Workflow (`ReleaseRequestStatus`)**: `SUBMITTED` -> `UNDER_SCRUTINY` -> `COMMITTEE_REVIEW` -> `APPROVED` -> `DISBURSED` (or `REJECTED` at scrutiny/committee steps).

```mermaid
stateDiagram-v2
    state "Dimension 1: Verification State (FdrVerificationState)" as Dim1 {
        [*] --> PENDING
        PENDING --> VERIFIED: "evaluateVerifiedRegisterEligibility() = true (UNWIRED in UI/API)"
        PENDING --> DEFICIENT: "Human Scrutiny"
        PENDING --> REJECTED: "Human Quarantine"
        DEFICIENT --> PENDING: "Re-submitted"
        DEFICIENT --> VERIFIED: "Policy Gate Met"
        DEFICIENT --> REJECTED: "Human Quarantine"
        VERIFIED --> DEFICIENT: "Audit Re-scrutiny"
        VERIFIED --> REJECTED: "Audit Revocation"
    }

    state "Dimension 2: Administrative State (FdrAdministrativeState)" as Dim2 {
        [*] --> PLEDGED_ACTIVE
        PLEDGED_ACTIVE --> MATURED_PENDING_ACTION: "Maturity Elapsed"
        PLEDGED_ACTIVE --> RENEWED: "Rollover"
        PLEDGED_ACTIVE --> RELEASE_PENDING: "Release Petition Opened"
        PLEDGED_ACTIVE --> FORFEITED_ENCASHED: "Privileged Forfeiture"
        MATURED_PENDING_ACTION --> RENEWED: "Rollover"
        MATURED_PENDING_ACTION --> RELEASE_PENDING: "Release Petition Opened"
        MATURED_PENDING_ACTION --> FORFEITED_ENCASHED: "Privileged Forfeiture"
        RELEASE_PENDING --> RELEASED: "APPROVED/DISBURSED Request + Privileged Role"
        RELEASE_PENDING --> PLEDGED_ACTIVE: "Petition Rejected (Unmatured)"
        RELEASE_PENDING --> MATURED_PENDING_ACTION: "Petition Rejected (Matured)"
        RELEASE_PENDING --> FORFEITED_ENCASHED: "Privileged Forfeiture"
    }

    state "Dimension 3: Renewal & Replacement Lineage (FdrRenewalState)" as Dim3 {
        [*] --> ORIGINAL
        ORIGINAL --> RENEWAL_REQUESTED: "submitFdrRenewalAction (UI Wired)"
        RENEWAL_REQUESTED --> RENEWAL_IN_PROGRESS: "Scrutiny"
        RENEWAL_REQUESTED --> RENEWED_ACTIVE: "Direct Rollover"
        RENEWAL_REQUESTED --> REPLACED_SUPERSEDED: "Successor Linked (UNWIRED)"
        RENEWAL_IN_PROGRESS --> RENEWED_ACTIVE: "Rollover"
        RENEWAL_IN_PROGRESS --> REPLACED_SUPERSEDED: "Successor Linked (UNWIRED)"
        RENEWED_ACTIVE --> RENEWAL_REQUESTED: "Subsequent Cycle"
        RENEWED_ACTIVE --> REPLACED_SUPERSEDED: "Successor Linked (UNWIRED)"
    }
```

### Verified Register Gate & Critical Disconnection Findings

- **Verified Register Policy (`evaluateVerifiedRegisterEligibility()` in `lifecycleStateMachine.ts:183`):** Requires ALL 5 conditions before transitioning to `VERIFIED`:
  1. `initiatedByAiAutomation !== true` (AI/OCR/ELA cannot approve).
  2. Actor holds a role in `HUMAN_VERIFICATION_APPROVAL_ROLES`.
  3. Instrument is neither `REPLACED_SUPERSEDED` nor `REJECTED`.
  4. At least one `FDR_CERTIFICATE_SCAN` document exists with non-null `storageKey` and `sha256Checksum`.
  5. `0` unresolved `FdrRiskFinding` rows (`!isResolved`) AND at least one `FdrBankVerificationRequest` with `providerKey !== "SANDBOX_GATEWAY"`, `providerMode !== "SANDBOX_SIMULATED"`, and `responseOutcome === "EXTERNAL_VERIFIED"`.
- **Disconnected Implementation Defects Verified:**
  1. `executeVerificationTransition()`, `executeAdministrativeTransition()`, `executeFdrRenewalReplacement()`, and `createReleaseRequestAtomic()` exist solely inside `lifecycleStateMachine.ts` and are **only executed by tests** (`lifecycleIntegrityAndTransactions.test.ts`). Zero API routes or UI buttons invoke them.
  2. `POST /api/fdr/releases/[requestId]` invokes `transitionReleaseRequest()` (`lifecycleService.ts:1051`), which directly updates `FdrInstrument.administrativeState` in the transaction without calling `executeAdministrativeTransition()` or checking `verificationState === "VERIFIED"`.
  3. `evaluateReleaseReadiness()` (`lifecycleService.ts:947`) hardcodes Check 5: `const bufferPreserved = true; // In demo portfolio, capital reserve is audited`.
  4. `FdrControlRoom.tsx:346-356` renders a provider selector (`SANDBOX_SIMULATED` vs `PRODUCTION_LIVE`) but calls `requestBankVerificationAction(...)` **without passing `preferMode` or `simulationScenario`**, always falling back to default `PRODUCTION_LIVE` (`NOT_CONFIGURED`). Meanwhile, `SandboxBankVerificationProvider` is quarantined (`UNAVAILABLE`).
  5. UI provides **no modal/route to file a new `FdrReleaseRequest`** (`createReleaseRequestAtomic` unwired) and **no UI/route to promote a `PENDING` renewal request into a linked successor FDR** (`executeFdrRenewalReplacement` unwired).

---

## 5. Document Ingestion & 10-Stage Forensic Pipeline Architecture

Implemented across [documents/route.ts](file:///c:/Users/Kishore/OneDrive/Desktop/SIH%202026/src/app/api/fdr/[fdrId]/documents/route.ts), [fdrStorage.ts](file:///c:/Users/Kishore/OneDrive/Desktop/SIH%202026/src/lib/storage/fdrStorage.ts), [validation.ts](file:///c:/Users/Kishore/OneDrive/Desktop/SIH%202026/src/lib/fdr/validation.ts), [forensicPipelineOrchestrator.ts](file:///c:/Users/Kishore/OneDrive/Desktop/SIH%202026/src/lib/fdr/forensicPipelineOrchestrator.ts), [riskCalculator.ts](file:///c:/Users/Kishore/OneDrive/Desktop/SIH%202026/src/lib/fdr/riskCalculator.ts), and [mlScreeningService.ts](file:///c:/Users/Kishore/OneDrive/Desktop/SIH%202026/src/lib/fdr/mlScreeningService.ts).

```mermaid
flowchart TD
    Upload["POST /api/fdr/[fdrId]/documents"] --> Auth["1. resolveAuthContextAsync + authorizeFdrDocumentAccess (upload)"]
    Auth --> Valid["2. Magic-Byte, MIME & Bounds Check\n(<=15MB, <=4096px/axis, <=36MP, <=20 PDF pages)"]
    Valid --> Store["3. Private Storage Write (fdrStorage.ts)\nOpaque key fdr_doc_<ts>_<uuid> + SHA-256 checksum"]
    Store -->|"Rollback compensation via FdrStorageCleanupJob"| JobTx["4. Prisma Tx: Create FdrDocument + Idempotent FdrForensicJob\n+ 10 FdrForensicStageState rows + recordFdrAuditLogTx"]
    JobTx -->|"Execution mode"| ModeCheck{"SYNC_BOUNDED vs ASYNC_DURABLE"}
    ModeCheck -->|"ASYNC_DURABLE"| Ret202["HTTP 202 QUEUED + statusUrl /pipeline"]
    ModeCheck -->|"SYNC_BOUNDED"| Exec["executeForensicJobById (Concurrency<=2, RSS<=1GiB, Lease=120s)"]

    Exec --> S1["Stage 1: FILE_VALIDATION (5s) + malware adapter"]
    S1 --> S2["Stage 2: PDF_PROCESSING (Rasterizer, PDF only)"]
    S2 --> Parallel["Parallel Sub-Stages (Reusing prefetchedRaster)"]
    Parallel --> S3["Stage 3: OCR (Tesseract/Native PDF)"]
    Parallel --> S4["Stage 4: BARCODE_EXTRACTION (10s QR/1D)"]
    Parallel --> S5["Stage 5: METADATA_ANALYSIS (8s EXIF/XMP)"]
    Parallel --> S6["Stage 6: PDF_STRUCTURAL_SIGNATURE (10s, PDF only)"]
    Parallel --> S7["Stage 7: ELA (15s Heatmap -> diagnostics bucket)"]
    S3 --> S8["Stage 8: LAYOUT_ANALYSIS (8s Word Box Geometry)"]
    S3 --> S9["Stage 9: VISUAL_REGION_SCREENING (12s Heuristic + Dual-Stream)"]
    S4 --> S10["Stage 10: RISK_SYNTHESIS (Unified Deduplicated Score + 9-Field Provenance)"]
    S5 --> S10
    S6 --> S10
    S7 --> S10
    S8 --> S10
    S9 --> S10

    S10 -->|"All required COMPLETED"| Comp["computeDocumentCompletionStatus():\nCOMPLETE / PARTIAL / FAILED"]
    S3 -.->|"Strictly Decoupled Advisory API"| MLSvc["GET .../ml-screening -> Python Worker\nfdr_review_prioritizer ONLY; never alters riskEngine or eligibility"]
```

### Pipeline Correctness & Resource Bounds Verified

- **Validation & DoS Ceilings (`validation.ts:17-21`, `forensicPipelineOrchestrator.ts:91-115`):** `MAX_FILE_SIZE_BYTES = 15 MB` (`413`), `MAX_IMAGE_DIMENSION_PX = 4096` (`422`), `MAX_SAFE_IMAGE_PIXELS = 36,000,000` (`422`), `MAX_PDF_PAGE_COUNT = 20`, binary magic-byte enforcement (`PDF`, `JPEG`, `PNG`; mismatched MIME rejected with `415`), `MAX_UNTRUSTED_TEXT_CHARS = 250,000`, worker semaphore `maxConcurrentJobsPerWorker = 2`, soft heap/RSS guard `maxWorkerRssBytes = 1 GiB`, lease duration `120,000 ms`, max attempts `3` with exponential backoff, per-stage timeouts `5,000–15,000 ms` (`OCR = MAX_OCR_EXECUTION_TIMEOUT_MS + 5_000`).
- **Honest Stage Roll-Up (`computeDocumentCompletionStatus`):** Never marks `COMPLETE` if any required stage (`requiredForMime(mimeType) === true`) is `PENDING`, `RUNNING`, `FAILED`, `TIMEOUT`, or `UNAVAILABLE`. Vector PDFs cleanly mark `ELA` `SKIPPED`; non-PDFs mark `PDF_PROCESSING` and `PDF_STRUCTURAL_SIGNATURE` `SKIPPED`. Failure of `FILE_VALIDATION`, `RISK_SYNTHESIS`, or all required stages marks the job `FAILED`; partial extractor failure marks `PARTIAL`.
- **Single-Target Risk Deduplication (`riskCalculator.ts:55-127`):** `deriveObservationTarget()` collapses correlated findings (`TARGET_AMOUNT`, `TARGET_FDR_NUMBER`, `TARGET_BANK_NAME`, `TARGET_DATE`, `TARGET_STATUTORY_VERIFICATION`) and keeps only the highest-severity finding per observation target so multi-pipeline hits cannot artificially inflate `CompositeRiskScoreDto`.
- **Private Vault Isolation (`fdrStorage.ts`):** `getActiveStorageProviderKind()` selects `"supabase"` automatically when `SUPABASE_URL` & `SUPABASE_SERVICE_ROLE_KEY` are set (or explicit `"local"` via `FDR_STORAGE_PROVIDER`). Keys follow `fdr_doc_<ts>_<uuid>`; SHA-256 checksums are verified on every download (`StorageChecksumMismatchError -> HTTP 500`), and `access-url` tokens are bound to `{ storageKey, fdrId, documentId, actorUserId, kind }` and never bypass server route authorization.
- **ML Governance Boundary (`mlScreeningService.ts:48-117`):** Only `fdr_review_prioritizer` (`RandomForestClassifier` trained on `1,200` synthetic rows) is connected (`connectedToLivePipeline: true`) as a **strictly advisory** signal via `GET .../ml-screening` (`isAdvisoryOnly: true`, `canApproveOrRejectFdr: false`). Research models (`kriyam_img_tamper_screener`, `kriyam_text_tamper_screener`) are `TRAINED_EVALUATED_RESEARCH_ONLY` under `CC-BY-NC-4.0` (`BLOCKED_BY_LICENSE` unless research flag enabled); `kriyam_resnet18_image_screening` is `NOT_TRAINED`; `doctamper_text_screener` is `NOT_CONFIGURED`.

---

## 6. Exhaustive API-to-Database & Server Action Mapping

Every route file (`29` routes across `src/app/api/`) and exported Server Action (`11` in `src/lib/fdr/service.ts` + `2` in `src/app/admin/dashboard/actions.ts`) verified on disk:

### 6.1 Authentication & Security API Routes (`6` Routes)

| Method & Endpoint | Route File | Auth & Rate Guard | Models Read / Written | Audit / Security Events | UI Callers |
|---|---|---|---|---|---|
| `POST /api/auth/login` | `api/auth/login/route.ts` | Public; `AuthRateLimit` (`5/15m` IP+email, `10/15m` account) | `User`, `Institution` (ownership), `AuthSession`, `AuthRateLimit` | `SecurityAuditEvent` (`LOGIN_SUCCESS`, `LOGIN_FAILED`, `LOGIN_RATE_LIMITED`) | `src/app/login/page.tsx` |
| `POST /api/auth/logout` | `api/auth/logout/route.ts` | Reads token (soft no-op if invalid) | `AuthSession`, `RevokedSession` | `SecurityAuditEvent` (`LOGOUT`) | `FdrControlRoom.tsx` |
| `GET /api/auth/me` | `api/auth/me/route.ts` | `verifySessionTokenDurable()` | `AuthSession`, `RevokedSession`, `User`, `Institution` | None on read | Test/session verification probes |
| `POST /api/auth/refresh` | `api/auth/refresh/route.ts` | `rotateSessionDurable()` | `AuthSession`, `RevokedSession`, `User`, `Institution` | Session rotation audit | E2E / API clients (not auto-called in UI) |
| `POST /api/auth/change-password` | `api/auth/change-password/route.ts` | `verifySessionTokenDurable()` + current password check | `User` (`password_hash`, `sessionVersion`, `tokenValidAfter`), `AuthSession`, `RevokedSession` | Security audit + global session invalidation | **No UI page/modal** |
| `POST /api/auth/provision-admin` | `api/auth/provision-admin/route.ts` | `ADMIN_PROVISIONING_KEY` + 0 existing `admin` rows (`Serializable` tx) | `User`, `FdrAuditLog` (unchained `create`) | `FdrAuditLog`: `PROVISION_INITIAL_ADMINISTRATOR` | CLI / initial bootstrap only |

### 6.2 Core FDR Command Center, Lifecycle, Petitions & Reports API Routes (`9` Routes)

| Method & Endpoint | Route File | Auth & RBAC Check | Models Read / Written | Audit / Cache Side Effects | UI Callers |
|---|---|---|---|---|---|
| `GET /api/fdr/sync` | `api/fdr/sync/route.ts` | `resolveAuthContextAsync` + scope (`isRegulatoryOfficer` or `ownedIds`) | Reads all Command Center models; writes `FdrAlert` (`syncPersistentAlerts`) | Uses `syncCache` (`invalidateSyncCache` on mutations) | `useFdrSync.ts` (30s polling + Refresh) |
| `POST /api/fdr/sync` | `api/fdr/sync/route.ts` | `REGULATORY_SCRUTINY_WRITE_ROLES` or `INSTITUTIONAL_USER_ROLES` + `authorizeInstitutionAccess` | Reads/updates `FdrAlert` (`RESOLVE_ALERT`, `RESOLVE_ALL_ALERTS`); reads alert for `ISSUE_ALERT_NOTICE` | `recordFdrAuditLogTx` (`STATUTORY_NOTICE_ISSUED`), `alertEngine` resolution audit, `invalidateSyncCache` | `useFdrSync.ts` -> Alerts & Notification drawer |
| `GET /api/fdr/[fdrId]/lifecycle` | `api/fdr/[fdrId]/lifecycle/route.ts` | `resolveAuthContextAsync` + `authorizeInstitutionAccess` | `FdrInstrument` (predecessor/replacements), `FdrVerificationEvent`, `FdrRenewalRequest`, `FdrReleaseRequest`, `FdrAssignment`, `FdrAuditLog`, `FdrDocument` | Read-only | `InstrumentLifecycleExplorer.tsx` |
| `GET /api/fdr/[fdrId]/assignments` | `api/fdr/[fdrId]/assignments/route.ts` | `resolveAuthContextAsync` + `authorizeInstitutionAccess` | `FdrInstrument`, `FdrAssignment` | Read-only | Available; not polled in `FdrControlRoom` |
| `POST /api/fdr/[fdrId]/assignments` | `api/fdr/[fdrId]/assignments/route.ts` | `CENTRAL_REGULATORY_ROLES` + `authorizeInstitutionAccess` | `FdrAssignment` (supersedes prior + inserts `ACTIVE`; `409` on P2002 `fdr_assignments_fdrId_active_unique_idx`) | `recordFdrAuditLogTx` inside tx | `FdrControlRoom.tsx` (`handleAssignReviewerSubmit`) |
| `GET /api/fdr/[fdrId]/verify-bank` | `api/fdr/[fdrId]/verify-bank/route.ts` | `resolveAuthContextAsync` + `authorizeInstitutionAccess` | `FdrInstrument`, `FdrBankVerificationRequest` | Read-only | Server Actions / Workbench fetch |
| `POST /api/fdr/[fdrId]/verify-bank` | `api/fdr/[fdrId]/verify-bank/route.ts` | `CENTRAL_REGULATORY_ROLES` + `authorizeInstitutionAccess` | `FdrBankVerificationRequest` + `FdrAuditLog` | Writes `recordFdrAuditLogTx` inside `executeBankVerificationRequest` | API only (`FdrControlRoom` uses Server Action instead!) |
| `GET /api/fdr/[fdrId]/findings` | `api/fdr/[fdrId]/findings/route.ts` | `resolveAuthContextAsync` + `authorizeInstitutionAccess` | `FdrInstrument`, `FdrRiskFinding` | Read-only + live `calculateCompositeFdrRisk` | API / E2E callers (`FdrForensicWorkbench` uses Server Action) |
| `PATCH /api/fdr/[fdrId]/findings/[findingId]` | `api/fdr/[fdrId]/findings/[findingId]/route.ts` | `CENTRAL_REGULATORY_ROLES` + `authorizeInstitutionAccess` + cross-FDR check (`findingFdrId === fdrId`) | `FdrRiskFinding`, `FdrAuditLog` | Writes audit + recomputes `calculateCompositeFdrRisk` | API callers (`FdrControlRoom`/`Workbench` call `resolveRiskFindingServerAction`) |
| `GET /api/fdr/releases` | `api/fdr/releases/route.ts` | `resolveAuthContextAsync` + tenant filter (`institutionId IN ownedIds`) | `FdrReleaseRequest` + `FdrInstrument` (`documents`, `riskFindings`, `alerts`) | Runs `evaluateReleaseReadiness()` per request | `ReleaseReadinessView.tsx` |
| `GET /api/fdr/releases/[requestId]` | `api/fdr/releases/[requestId]/route.ts` | `resolveAuthContextAsync` + `authorizeInstitutionAccess` | `FdrReleaseRequest` + `FdrInstrument` + relations | Runs `evaluateReleaseReadiness()` | API / detail lookup |
| `POST /api/fdr/releases/[requestId]` | `api/fdr/releases/[requestId]/route.ts` | Role checks inside `transitionReleaseRequest()` (`APPROVED`: Director/Inspector/admin; `DISBURSED`: Finance/admin; else Regulatory) | `FdrReleaseRequest` (`version` OCC), `FdrInstrument.administrativeState` (`version` OCC), `FdrAuditLog` | `recordFdrAuditLogTx` (`RELEASE_REQUEST_<STATUS>`); `SecurityAuditEvent` (`UNAUTHORIZED_RELEASE_DECISION`) on 403 | `ReleaseReadinessView.tsx` |
| `GET /api/fdr/reports/export` | `api/fdr/reports/export/route.ts` | `REGULATORY_SCRUTINY_WRITE_ROLES` or `INSTITUTIONAL_USER_ROLES` + `authorizeInstitutionAccess` | Reads Command Center scope; writes `FdrAuditLog` (`REPORT_EXPORTED`) | Non-blocking `recordFdrAuditLogTx` + CSV formula-injection neutralization + PDF export | `FdrControlRoom.tsx` (`handleExportReport`) |

### 6.3 Private Document Vault & Forensic Route Group (`14` Routes under `src/app/api/fdr/[fdrId]/documents/**`)

*Route file inventory check: `6` Auth `route.ts` files + `9` Core FDR `route.ts` files (`sync`, `[fdrId]/lifecycle`, `[fdrId]/assignments`, `[fdrId]/verify-bank`, `[fdrId]/findings`, `[fdrId]/findings/[findingId]`, `releases`, `releases/[requestId]`, `reports/export`) + `14` Document & Forensic `route.ts` files = `29` `route.ts` files on disk.*

| Endpoint Path (`/api/fdr/[fdrId]/documents...`) | Methods | Authorization Operation (`authorizeFdrDocumentAccess`) | Models Read / Written | Storage / Pipeline Interaction | UI Callers |
|---|---|---|---|---|---|
| `.../documents` | `GET`, `POST` | `GET`: `view`; `POST`: `upload` (blocks `REVIEWER`) | `GET`: `FdrDocument` + all forensic child models; `POST`: writes `FdrDocument`, `FdrForensicJob`, `FdrForensicStageState[10]`, `FdrAuditLog`, `FdrStorageCleanupJob` (on fail) | `POST` validates magic bytes/limits, writes to private vault (`saveDocument`), runs `executeForensicJobById` (`SYNC_BOUNDED`) or detaches (`ASYNC_DURABLE`) | `FdrControlRoom.tsx` (upload dialog), `DocumentVaultView.tsx` (list) |
| `.../[documentId]/download` | `GET` | `download` (+ optional `accessToken`) | `FdrDocument` | Streams decrypted/private bytes via `retrieveDocument` + strict SHA-256 verification (`500` on mismatch) | `DocumentVaultView.tsx`, `FdrForensicWorkbench.tsx` |
| `.../[documentId]/access-url` | `GET` | `download` (document) or `forensic` (`kind=ela`) | `FdrDocument`, `DocumentElaResult` | Issues HMAC short-lived token URL (`expiresIn` default `300s`, server auth still checked) | API / authorized download callers |
| `.../[documentId]/pipeline` | `GET`, `POST` | `GET`: `forensic`; `POST`: `forensic_write` | `FdrDocument`, `FdrForensicJob`, `FdrForensicStageState`, `FdrAuditLog` | `GET`: calls `recoverStaleForensicJobs()` + returns 10-stage status; `POST`: idempotent create/replay job + execute/enqueue | `DocumentVaultView.tsx` (pipeline stage status panel) |
| `.../[documentId]/ocr` | `GET` | `forensic` | `FdrDocument`, `DocumentExtraction`, `DocumentFieldCorrection` | Lazy-runs OCR if unpersisted when accessed (or returns persisted extraction) | `FdrForensicWorkbench.tsx` / API |
| `.../[documentId]/corrections` | `POST` | `forensic_write` (blocks institutions) | `FdrDocument`, `DocumentExtraction`, `DocumentFieldCorrection` | Preserves `originalValue`, logs justification `>= 5` chars (`recordFieldCorrection`) | API (`Workbench` calls `submitFieldCorrectionAction` Server Action) |
| `.../[documentId]/metadata` | `GET` | `forensic` | `FdrDocument`, `DocumentMetadata` | Returns persisted EXIF/PDF metadata or runs `analyzeDocumentMetadata` | API / Workbench |
| `.../[documentId]/barcodes` | `GET` | `forensic` | `FdrDocument`, `DocumentBarcode` | Returns decoded QR/1D payloads + cross-validation diffs | API / Workbench |
| `.../[documentId]/ela` | `GET` | `forensic` | `FdrDocument`, `DocumentElaResult` | Returns ELA discrepancy ratios & settings (or runs `performErrorLevelAnalysis`) | API / Workbench |
| `.../[documentId]/ela/image` | `GET` | `forensic` (+ optional `accessToken`) | `FdrDocument`, `DocumentElaResult` | Streams ELA diagnostic heatmap PNG from private diagnostics bucket | `FdrControlRoom.tsx` / `FdrForensicWorkbench.tsx` (`<img>` source) |
| `.../[documentId]/layout` | `GET` | `forensic` | `FdrDocument`, `DocumentLayoutFinding` | Returns text geometry / font-jump / collision anomalies | API / Workbench |
| `.../[documentId]/visual-regions` | `GET` | `forensic` | `FdrDocument`, `DocumentVisualRegion` | Returns heuristic seal/signature candidate boxes | API / Workbench |
| `.../[documentId]/visual-regions/[regionId]` | `PATCH` | `forensic_write` (blocks institutions) | `FdrDocument`, `DocumentVisualRegion` | Records manual reviewer flag (`isVerifiedByReviewer`, `remarks`) | `FdrForensicWorkbench.tsx` |
| `.../[documentId]/ml-screening` | `GET` | `forensic` | `FdrDocument` + all 6 forensic children | Invokes Python daemon (`inference_worker.py`); **read-only advisory output** | `FdrForensicWorkbench.tsx` / API |

### 6.4 Server Actions (`src/lib/fdr/service.ts` + `src/app/admin/dashboard/actions.ts`)

| Server Action Function | Authorization Guard (`authorizeFdrActionScope` / `resolveServerActionAuth`) | Database Operations & Audit Provenance Gap | Active UI Callers |
|---|---|---|---|
| `getCommandCenterData()` | Scoped parameter passed from `FdrPage` SSR / `/api/fdr/sync` | Reads `FdrInstrument`, `FdrReleaseRequest`, `FdrAlert(unresolved)`, `FdrRiskFinding(unresolved)`, `FdrAuditLog (take: 20)` | `src/app/fdr/page.tsx`, `/api/fdr/sync`, `/api/fdr/reports/export` |
| `confirmBankLienAction()` | `requireCentralRegulatory: true` | Sets `isLienMarked = true` + **unchained** `auditLogs.create` (`BANK_LIEN_CONFIRMED`); does NOT touch `verificationState` | `FdrControlRoom.tsx` (Register `"Verify Lien"` button) |
| `submitFdrRenewalAction()` | Institution + regulatory (`authorizeFdrActionScope`) | Creates `FdrRenewalRequest(PENDING)`, updates `renewalState = "RENEWAL_REQUESTED"`, writes **unchained** `fdrAuditLog.create` | `FdrControlRoom.tsx` (Renewals modal) |
| `getFdrDocuments()` | `authorizeFdrActionScope` (Read) | Reads `FdrDocument` + all 6 forensic relations | `getFdrForensicDetailsAction()` |
| `resolveRiskFindingServerAction()` | `requireCentralRegulatory: true` | Calls `resolveRiskFinding()` (`riskEngine.ts`) ignoring client-supplied `officerId`/`Role` | `FdrControlRoom.tsx`, `FdrForensicWorkbench.tsx` |
| `getFdrRiskEvaluationServerAction()` | `authorizeFdrActionScope` (Read) | Queries `FdrRiskFinding` + computes `calculateCompositeFdrRisk()` | `getFdrForensicDetailsAction()` |
| `requestBankVerificationAction()` | `requireCentralRegulatory: true` | Calls `executeBankVerificationRequest()` (note: UI drops `preferMode`/`simulationScenario`) | `FdrControlRoom.tsx`, `FdrForensicWorkbench.tsx` |
| `getBankVerificationHistoryAction()` | `authorizeFdrActionScope` (Read) | Queries `FdrBankVerificationRequest` | `getFdrForensicDetailsAction()` |
| `submitFieldCorrectionAction()` | `requireRegulatoryWrite: true` | Calls `recordFieldCorrection()` (`ocrEngine.ts`) preserving `originalValue` | `FdrForensicWorkbench.tsx`, `EvidenceDiscrepancyWorkbench.tsx` |
| `requestAdditionalEvidenceAction()` | `requireCentralRegulatory: true` | Writes **unchained** `prisma.fdrAuditLog.create` (`ADDITIONAL_EVIDENCE_REQUESTED`) | `FdrForensicWorkbench.tsx` / UI callers |
| `getFdrForensicDetailsAction()` | Bundles `getFdrDocuments`, `getFdrRiskEvaluationServerAction`, `getBankVerificationHistoryAction` | Composite read query for Workbench & Discrepancy views | `FdrForensicWorkbench.tsx`, `EvidenceDiscrepancyWorkbench.tsx` |
| `fetchApplications()` | `resolveServerActionAuth` (`isRegulatoryOfficer` or `ownedIds`) | Reads `Application` + `Institution` + `Facility` + `Faculty` | `src/app/admin/dashboard/page.tsx` |
| `updateApplicationScrutiny()` | `CENTRAL_REGULATORY_ROLES` | Updates `Application.currentStatus` + unchained `fdrAuditLog.create` (`APPLICATION_SCRUTINY_UPDATED`) | `DashboardClient.tsx` |

### 6.5 Dead / Unwired Lifecycle Functions & UI Gaps

- **Unwired Hardened State-Machine Functions (`src/lib/fdr/lifecycleStateMachine.ts`):** `executeVerificationTransition()`, `executeAdministrativeTransition()`, `executeFdrRenewalReplacement()`, `createReleaseRequestAtomic()`, and `evaluateVerifiedRegisterEligibility()` have **0** callers outside unit/integration tests.
- **Unmapped HTTP Operations:** Institution registration (`POST /api/institutions`), Application creation (`POST /api/applications`), Primary FDR registration (`POST /api/fdr`), Verification transitions (`POST /api/fdr/[fdrId]/verify` or `.../lifecycle`), Renewal completion/supersession (`POST /api/fdr/[fdrId]/renewals`), Release petition creation (`POST /api/fdr/releases`), Paginated audit trail (`GET /api/fdr/audit`), and Security audit inspection (`GET /api/security/audit`).

---

## 7. Role & Authorization Matrix (`Schema` vs. `Policy Sets` vs. `UI`)

### 7.1 Critical Role Divergence Identified

| Layer | File | Exact Role Strings Accepted | Architectural Effect / Mismatch |
|---|---|---|---|
| **PostgreSQL `enum Role`** | `prisma/schema.prisma:15-20` | `applicant`, `scrutiny_officer`, `evc_inspector`, `admin` | **Only these 4 values can exist in `users.role`.** |
| **`CENTRAL_REGULATORY_ROLES`** | `src/lib/fdr/auth.ts:32-40` | `admin`, `scrutiny_officer`, `evc_inspector`, `"Regulatory Scrutiny Officer"`, `"AICTE Regional Director"`, `"Central Audit Inspector"`, `"Finance & Bank Liaison Desk"` | Grants cross-institution read oversight (`isRegulatoryOfficer = true`) + privilege for finding resolution, bank verification, reviewer assignment, lien confirmation. |
| **`REGULATORY_SCRUTINY_WRITE_ROLES`** | `src/lib/fdr/auth.ts:42-50` | `...CENTRAL_REGULATORY_ROLES`, `"Scrutiny Officer"`, `"SCRUTINY_OFFICER"`, `"ADMIN"`, `"REVIEWER"`, `"reviewer"`, `"assigned_reviewer"` | Grants `forensic_write` (field corrections, visual region review) and alert/report access. Notice lowercase/uppercase variants (`"REVIEWER"`, `"reviewer"`) cannot be stored in `Role` enum. |
| **`ASSIGNED_REVIEWER_ONLY_ROLES`** | `src/lib/fdr/documentAuthorization.ts:19-23` | `"REVIEWER"`, `"reviewer"`, `"assigned_reviewer"` | Restricted to read/forensic review ONLY when holding `FdrAssignment(status="ACTIVE")`; **no persisted DB user can currently have these roles**. |
| **`INSTITUTIONAL_USER_ROLES`** | `src/lib/fdr/auth.ts:52-60` | `applicant`, `"Institution Nodal Officer"`, `"Institution Principal"`, `"Institution Admin"`, `"Institution Finance Officer"`, `"institution_admin"`, `"institution_officer"` | In practice, only `applicant` can exist in PostgreSQL (`users.role`), owning institutions via `institutions.userId`. |
| **`PRIVILEGED_RELEASE_ROLES`** | `src/lib/fdr/lifecycleStateMachine.ts:75-80` | `admin`, `"AICTE Regional Director"`, `"Central Audit Inspector"`, `"Finance & Bank Liaison Desk"` | Required for terminal `RELEASED` and `FORFEITED_ENCASHED` in `executeAdministrativeTransition()`. |
| **`transitionReleaseRequest()` Inline Checks** | `src/lib/fdr/lifecycleService.ts:1192-1204` | `APPROVED`: `["AICTE Regional Director", "Central Audit Inspector", "admin"]`; `DISBURSED`: `["Finance & Bank Liaison Desk", "admin"]` | Excludes `scrutiny_officer` and `evc_inspector` from final approval/disbursement (intentional hierarchy), **but** because only `admin` exists in `Role` enum for directors/finance desks, separation of duties between Approving Director and Disbursing Finance Officer cannot yet be enforced with real user accounts! |
| **UI Role Persona Switcher** | `src/components/shell/Sidebar.tsx:34-40` + `AppShell.tsx:69` | `"Regulatory Scrutiny Officer"`, `"AICTE Regional Director"`, `"Finance & Bank Liaison Desk"`, `"Institution Nodal Officer"`, `"Central Audit Inspector"` | **Cosmetic UI state only.** Mutates React `currentRole` inside `AppShell`; does NOT alter server HTTP-only cookie, RBAC, or API responses (`FdrControlRoom` uses server-verified `currentUser.userRole`). Confuses operators if `"Institution Nodal Officer"` is selected while logged in as `admin`. |

### 7.2 Server-Enforced Capability Matrix (By DB Persistable `Role`)

| Action / Capability | `applicant` (Owned Inst Only) | `scrutiny_officer` (All Insts) | `evc_inspector` (All Insts) | `admin` (All Insts) | Unauthenticated |
|---|---|---|---|---|---|
| View `/fdr` & Sync Own/Global Scope | Read Own `institutionIds` | Read All | Read All | Read All | `401` / SSR unauth banner |
| Upload Private Document (`POST /documents`) | Allowed (Own) | Allowed | Allowed | Allowed | `401` |
| Download Private Doc & Signed Access URL | Allowed (Own) | Allowed | Allowed | Allowed | `401` |
| View Forensic Telemetry (`ocr`, `ela`, `barcodes`, `pipeline`, `ml-screening`) | Allowed (Own) | Allowed | Allowed | Allowed | `401` |
| Field Corrections & Visual Region Review (`forensic_write`) | **Denied (`403`)** | Allowed | Allowed | Allowed | `401` |
| Resolve Risk Findings / Assign Reviewer / Confirm Bank Lien | **Denied (`403`)** | Allowed | Allowed | Allowed | `401` |
| Initiate Bank Gateway Request (`POST /verify-bank`) | **Denied (`403`)** | Allowed | Allowed | Allowed | `401` |
| Submit FDR Renewal Petition (`submitFdrRenewalAction`) | Allowed (Own) | Allowed | Allowed | Allowed | Throws `Unauthorized` |
| Release Petition: `UNDER_SCRUTINY` / `COMMITTEE_REVIEW` / `REJECTED` | **Denied (`403`)** | Allowed | Allowed | Allowed | `401` |
| Release Petition: `APPROVED` / `DISBURSED` | **Denied (`403`)** | **Denied (`403`)** | **Denied (`403`)** | **Allowed** | `401` |
| Update Affiliation Scrutiny (`/admin/dashboard`) | **Denied (`403`)** | Allowed | Allowed | Allowed | `Unauthorized` |
| Bootstrap Initial Admin (`/api/auth/provision-admin`) | N/A | N/A | N/A | Closed once `>= 1` admin exists | `403` without key |
| Export Scoped CSV / PDF Reports (`/reports/export`) | Allowed (Own) | Allowed | Allowed | Allowed | `401` |

---

## 8. Current Implementation Readiness Matrix

This matrix explicitly separates **Empty-Ledger Observations** (`users=1, institutions=0, fdrs=0, documents=0`) from true **Code / Architectural Deficiencies**:

| Workflow / Domain Area | UI | API | Service | Database | Authorization | Tests (`Phase 10F / 1.4D Baseline`) | Current Readiness Status |
|---|---|---|---|---|---|---|---|
| **Authentication, Sessions, Rate Limit & CSP** | `/login` Obsidian UI (`change-password` lacks UI) | `6` routes (`login`, `logout`, `me`, `refresh`, `change-password`, `provision-admin`) | `session.ts`, `password.ts`, `rateLimiter.ts`, `securityAudit.ts` | `AuthSession`, `RevokedSession`, `AuthRateLimit`, `SecurityAuditEvent` | Nonce CSP (`prod`), durable multi-instance session rotation/revocation | Covered in unit/mocked/Playwright Auth tests | **READY (Needs User Invite / Self-Service Password UI)** |
| **Institution Onboarding & User Binding** | Orphaned `ApplicationWizard.tsx`; `/admin/dashboard` displays existing apps | **NONE** (`0` `/api/institutions` or `/api/applications` routes) | **Only** read/update `Application` in `actions.ts` | Rigid `Institution` (`userId` 1:N only, no AICTE ID, no status, no M:N membership) | Cross-tenant isolation implemented via `institutionIds[]` | Zero institution creation E2E | **CRITICAL GAP — NOT IMPLEMENTED** |
| **Primary FDR Registration** | **No** registration form/modal in `/fdr` | **NONE** (`No POST /api/fdr`) | **Only** `executeFdrRenewalReplacement` (unwired, requires `predecessorId`) | `FdrInstrument` hardened (`Decimal`, CHECKs, `version`) | Would use `authorizeInstitutionAccess` | Zero primary creation tests | **CRITICAL GAP — NOT IMPLEMENTED** |
| **Private Document Vault (Upload/Download/Signed URL)** | `DocumentVaultView.tsx` + Upload Dialog (empty-ledger verified `1.4D`) | `GET/POST /documents`, `download`, `access-url`, `ela/image` | `fdrStorage.ts` (`local` & `supabase` private buckets), `validation.ts` | `FdrDocument`, `FdrStorageCleanupJob`, SHA-256 verification | 5-layer `authorizeFdrDocumentAccess` (`401`/`403`/`404` probed `1.4D`) | `pipelineValidation` + Supabase storage integration suites | **IMPLEMENTED (Blocked in live UI until an FDR exists)** |
| **10-Stage Forensic Pipeline & Corrections** | `FdrForensicWorkbench.tsx` + `EvidenceDiscrepancyWorkbench.tsx` | `pipeline`, `ocr`, `corrections`, `metadata`, `barcodes`, `ela`, `layout`, `visual-regions` | `forensicPipelineOrchestrator.ts`, `ocrEngine.ts`, `elaAndLayoutAnalyzer.ts`, `riskEngine.ts` | `FdrForensicJob`, `FdrForensicStageState`, 7 forensic tables | Scoped (`forensic` read vs `forensic_write` regulatory only) | `stage3`/pipeline unit + mocked tests | **IMPLEMENTED (UI has hardcoded placeholder officer metadata overrides on client)** |
| **Controlled Advisory ML Triage** | Integrated in Workbench / AI Efficiency metrics | `GET .../ml-screening` | `mlScreeningService.ts` + Python `inference_worker.py` (`--daemon`) | Telemetry stored via `FdrRiskFinding`/pipeline summaries (no ML DB table) | Scoped (`forensic` op); `CC-BY-NC-4.0` license-gated | `mlScreeningIntegration.test.ts`; synthetic model ONLY | **EXPERIMENTAL ADVISORY ONLY (Not real-FDR fraud calibrated)** |
| **Verification State Machine & Verified Register** | **No** Promote/Verify/Deficient/Reject buttons (`FdrTrustGuard` read-only) | **NONE** (`executeVerificationTransition` unwired) | `lifecycleStateMachine.ts` built (`evaluateVerifiedRegisterEligibility`) | `FdrInstrument.verificationState`, `FdrVerificationEvent` | Policy defines `HUMAN_VERIFICATION_APPROVAL_ROLES` | `lifecycleIntegrityAndTransactions.test.ts` (unit/mocked only) | **PARTIAL — ENGINE BUILT, ZERO API/UI WIRING** |
| **Bank Lien & External Bank / SFMS Gateway** | Register `"Verify Lien"` button + Bank Gateway modal (drops `preferMode` param) | `GET/POST /verify-bank` | `bankVerificationProvider.ts`, `bankGatewayAdapter.ts`, `confirmBankLienAction` | `FdrInstrument.isLienMarked`, `FdrBankVerificationRequest` | `CENTRAL_REGULATORY_ROLES` | External boundary unit tests; SFMS unconfigured (`NOT_CONFIGURED`) | **SANDBOX QUARANTINED / LIVE SFMS UNCONFIGURED** |
| **FDR Renewal & Replacement Lineage** | `RenewalsPipelineView.tsx` + Renewal modal (submits `PENDING` request only) | **NONE** for renewal approval / replacement creation | `submitFdrRenewalAction()` wired; `executeFdrRenewalReplacement()` **UNWIRED** | `FdrRenewalRequest`, `FdrInstrument.predecessorId` partial unique index | `authorizeFdrActionScope` | Lineage cycle & replacement tests exist (`lifecycleStateMachine`) | **PARTIAL — PETITION ONLY (NO ROLLOVER COMPLETION)** |
| **Release Petitions & Readiness Committee** | `ReleaseReadinessView.tsx` (transitions existing petitions only; **no submit button**) | `GET /releases`, `GET/POST /releases/[requestId]` (**no `POST /releases`!**) | `lifecycleService.ts` (`Check 5 bufferPreserved = true` hardcoded; bypasses `lifecycleStateMachine`) | `FdrReleaseRequest` (`version`, `idempotencyKey`, CHECK `> 0`) | Tiered role checks (`Director` approve, `Finance` disburse; `admin` overlaps both) | Release transition tests exist | **PARTIAL — MISSING CREATION UI/API & GENUINE RESERVE CHECK** |
| **Command Center, Alerts, Reports & Audit Trail** | `RegulatoryCommandCenter`, `MaturityRadar`, `VerificationAudit` (`take: 20`!), `Reports` | `GET/POST /api/fdr/sync`, `GET /api/fdr/reports/export` | `service.ts`, `calculations.ts`, `alertEngine.ts`, `reportExport.ts`, `auditLog.ts` | `FdrAlert`, `FdrAuditLog` (`entryHash` mixed with unchained writes) | `authorizeInstitutionAccess`; CSV formula protection; `demoMode` disabled | Sync/export tests + Playwright Chromium `1.4D` UI sweep | **IMPLEMENTED (Audit capped at 20 rows; mixed unchained writes; no WORM archive)** |

---

## 9. Authentic Data-Readiness & Pilot Governance Requirements

Per [stage-h5-authentic-fdr-evaluation-governance-protocol.md](file:///c:/Users/Kishore/OneDrive/Desktop/SIH%202026/docs/release/stage-h5-authentic-fdr-evaluation-governance-protocol.md), [ml-model-governance-and-integration-report.md](file:///c:/Users/Kishore/OneDrive/Desktop/SIH%202026/docs/ml-model-governance-and-integration-report.md), [productionReadiness.ts](file:///c:/Users/Kishore/OneDrive/Desktop/SIH%202026/src/lib/readiness/productionReadiness.ts), and [phase10-controlled-pilot-acceptance.md](file:///c:/Users/Kishore/OneDrive/Desktop/SIH%202026/docs/release/phase10-controlled-pilot-acceptance.md):

1. **Zero Fabricated Metrics & Demo Containment:** `ENABLE_SYNTHETIC_DEMO_MODE` MUST remain `"false"` in production (`evaluateProductionReadiness` marks `"true"` as a blocking `FAIL`). Empty portfolios must render truthful `0` ledgers and disabled downstream actions rather than seeded numbers.
2. **DPDP Act (2023) Custody & Master/Derivative Separation:** Authentic institutional FDRs may enter only through authorized regulatory/bank MOUs (never web-scraped scans). Unmodified original masters remain immutable in private vault storage (`SHA-256` verified) separate from redacted or rasterized ELA derivatives (`documentAuthorization.ts` + `fdrStorage.ts`).
3. **Real-World OCR & Forensic Calibration Prerequisites:** Current test pass rates verify code logic only (`ZERO REAL-DOCUMENT PERFORMANCE CLAIMS ESTABLISHED`). Pilot evaluation requires stratified double-blind ground-truth annotation (`IoU >= 0.85`, strict separation between `Issuer-Confirmed Facts` vs. `Visually Inferred Facts`, held-out bank templates across >= 15 banks, `FPR <= 2.5%`, Expected Calibration Error measurement).
4. **ML Model License & Operational Gate:** Research models (`kriyam_img_tamper_screener`, `kriyam_text_tamper_screener`) carry `CC-BY-NC-4.0` non-commercial restrictions and exhibit `58.33%` FPR on imbalanced whole-image sets (`25` authentic vs `275` tampered); they must stay disabled (`ML_ALLOW_NON_COMMERCIAL_RESEARCH="false"`) in commercial deployments. Only `fdr_review_prioritizer` operates as an **advisory** triage signal, strictly forbidden from gating compliance or release decisions.
5. **External Integration Boundaries Required for Live Legal Sign-Off:**
   - **External Bank / SFMS Gateway (`FDR_BANK_GATEWAY_*`):** Currently `NOT_CONFIGURED`; `SANDBOX_GATEWAY` stays permanently quarantined (`UNAVAILABLE`). Until official bank mTLS certificates, PKI signing keys (`ExternalGatewaySignedEnvelope`), and endpoint authorization are configured, `evaluateVerifiedRegisterEligibility()` correctly blocks automatic external bank confirmation.
   - **External WORM Audit Archive (`externalAuditShipper.ts`):** Currently `NOT_CONFIGURED`. Application-level `SHA-256` hash chaining in `FdrAuditLog` explicitly carries `AUDIT_CHAIN_LIMITATION_NOTICE` — it cannot resist privileged PostgreSQL administrator SQL modification until retention-locked external WORM shipping is provisioned.
   - **Production Database Network Constraint:** Production deployment on IPv4-only app hosts requires verified Supabase Supavisor IPv4 pooler credentials because direct `db.djpyafebswcydvexdqzc.supabase.co:5432` resolves to IPv6 `AAAA` only.

---

## 10. Prioritized Implementation Roadmap (`Priority 1.5B` -> `Priority 1.5G`)

Designed incrementally to transform the verified foundation into a complete institutional scrutiny system **without breaking historical `16` migrations, private storage contracts, or existing tests**:

### Priority 1.5B — Minimal Schema Evolution for Institutional Identity, Membership & Governance Roles
- **Scope:** Author additive SQL migration(s) while preserving all existing tables and data:
  1. Extend `Institution` with statutory fields (`aictePermanentId` optional unique, `institutionCode`, `institutionType`, `state`, `district`, `contactEmail`, `verificationStatus` enum `PENDING | VERIFIED | SUSPENDED`).
  2. Add `UserInstitutionMembership` (`userId`, `institutionId`, `institutionRole`, `isPrimary`, unique `(userId, institutionId)`) so multiple nodal/finance officers can operate cleanly on behalf of an institution without breaking legacy `Institution.userId`.
  3. Reconcile `enum Role` with operational hierarchy (adding explicit values such as `regional_director`, `finance_liaison`, `audit_inspector`, `assigned_reviewer` or mapping `User.role` cleanly + removing unpersistable phantom role strings across `auth.ts` / `lifecycleStateMachine.ts`) and add a FK from `FdrRenewalRequest.replacementFdrId` to `FdrInstrument.id`.
  4. Remove or convert the cosmetic client-only role `"Switch"` modal in [Sidebar.tsx](file:///c:/Users/Kishore/OneDrive/Desktop/SIH%202026/src/components/shell/Sidebar.tsx) into an authenticated user profile/session display (plus optional explicit read-only view-filter for admins) so operators never mistake cosmetic UI state for active server RBAC.

### Priority 1.5C — Institutional Onboarding, Account Management & Affiliation Workflow
- **Scope:** Close the missing entry point before any FDR can exist:
  1. Build authenticated Institution Registration & Profile APIs (`GET/POST /api/institutions`, `GET/PATCH /api/institutions/[institutionId]`) and Officer/Applicant account creation (`POST /api/admin/users` restricted to `admin`, plus user-facing `Change Password` dialog wired to `POST /api/auth/change-password`).
  2. Wire [ApplicationWizard.tsx](file:///c:/Users/Kishore/OneDrive/Desktop/SIH%202026/src/components/ApplicationWizard.tsx) into `POST /api/applications` (persisting `Institution` + `Facility[]` + `Faculty[]` + `Application` atomically via `recordFdrAuditLogTx`) and expose a link between `/admin/dashboard` and `/fdr` in `NAV_ITEMS` (preserving `inspectionItems` JSON on `Application` instead of discarding it).

### Priority 1.5D — Primary FDR Registration, IFSC Validation & Initial Evidence Intake
- **Scope:** Enable authorized institutions and admins to register authentic deposit instruments:
  1. Implement `POST /api/fdr` (`registerFdrInstrumentTx`) with strict Zod/domain validation (`assertInrCurrency`, `toInrDecimal`, `tenureMonths > 0`, `maturityDate > issueDate`, Indian IFSC regex `^[A-Z]{4}0[A-Z0-9]{6}$`, verified `Institution` check, duplicate `fdrNumber` conflict `409`, and chained `FdrAuditLog`).
  2. Add an Obsidian `"Register New FDR"` drawer/modal in [FdrControlRoom.tsx](file:///c:/Users/Kishore/OneDrive/Desktop/SIH%202026/src/app/fdr/FdrControlRoom.tsx) allowing single-flow registration -> direct prompt to upload `FDR_CERTIFICATE_SCAN` to private vault -> automatic 10-stage forensic pipeline execution.

### Priority 1.5E — Wire the Hardened State Machine & End-to-End Adjudication Flows
- **Scope:** Eliminate the dual-engine split (`lifecycleStateMachine.ts` vs `lifecycleService.ts` / `service.ts`) and connect all 4 lifecycle dimensions end-to-end:
  1. Add `POST /api/fdr/[fdrId]/verification` wired to `executeVerificationTransition()` & `evaluateVerifiedRegisterEligibility()`, exposing explicit Verify / Mark Deficient / Quarantine actions in `FdrControlRoom` / `FdrForensicWorkbench` with clear display of any failed policy gates (e.g., pending findings or unconfigured bank gateway).
  2. Wire `POST /api/fdr/[fdrId]/renewals` + officer rollover modal to `executeFdrRenewalReplacement()` so `RENEWAL_REQUESTED` petitions actually create a linked successor `FdrInstrument`, transition predecessor to `REPLACED_SUPERSEDED` without double-counting capital, and close the `FdrRenewalRequest`.
  3. Add `POST /api/fdr/releases` wired to `createReleaseRequestAtomic()` and refactor `transitionReleaseRequest()` in `lifecycleService.ts` to call `executeAdministrativeTransition()` on terminal `DISBURSED -> RELEASED` transitions, replace hardcoded `const bufferPreserved = true` with genuine DB reserve calculation across active non-released/non-superseded deposits vs. institutional intake norms, and remove the stale `inMemoryReleaseRequestsVault` fallback in DB mode.
  4. Migrate all unchained `auditLogs.create` calls (`confirmBankLienAction`, `submitFdrRenewalAction`, `requestAdditionalEvidenceAction`, `provision-admin`, `updateApplicationScrutiny`) to `recordFdrAuditLogTx`, add paginated `GET /api/fdr/audit` (removing the `take: 20` ceiling on `VerificationAuditView`), and fix `FdrControlRoom` dropping `preferMode`/`simulationScenario` in `requestBankVerificationAction` + remove hardcoded client fallback strings like `"usr-officer-01"` / `"Dr. R. Ramanathan"`.

### Priority 1.5F — Security Telemetry, Reviewer Assignments & Workbench Polish
- **Scope:** Complete operational visibility across existing schema tables:
  1. Wire `GET /api/fdr/[fdrId]/assignments` into a visible Assigned Reviewer panel in `InstrumentLifecycleExplorer` / `FdrForensicWorkbench` using real persisted user accounts (`GET /api/admin/reviewers`).
  2. Expose read-only security event telemetry (`GET /api/security/audit-events`, `admin`-only) backed by `SecurityAuditEvent` and an external audit batch readiness status indicator (`externalAuditShipper.ts` / `evaluateProductionReadiness`).

### Priority 1.5G — Controlled Live Pilot Verification & E2E Workflow Acceptance
- **Scope:** Execute end-to-end Playwright + PostgreSQL integration tests covering the complete live lifecycle without synthetic demo fallbacks:
  1. Provision real institutional + scrutiny + director + finance accounts -> register Institution + Affiliation Application -> approve affiliation -> register FDR (`POST /api/fdr`) -> ingest scanned certificate (`POST /documents`) -> verify 10-stage forensic completion & field correction -> assign reviewer -> resolve findings -> submit & complete rollover renewal (`REPLACED_SUPERSEDED` capital check) -> petition release & verify readiness gates -> export scoped CSV/PDF digests.
  2. Keep bank verification truthfully gated on `NOT_CONFIGURED` external gateway / verified bank correspondence evidence until real bank/SFMS PKI onboarding occurs, and execute Stage H.5 double-blind calibration on any cleared institutional corpus before claiming OCR or fraud accuracy metrics.
