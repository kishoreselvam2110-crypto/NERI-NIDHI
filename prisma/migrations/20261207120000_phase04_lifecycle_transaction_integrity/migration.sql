-- Phase 04: FDR Lifecycle, Transaction Safety, Optimistic Concurrency, Idempotency & Integrity Constraints

-- 1. FdrInstrument optimistic concurrency, currency boundary, and predecessor index
ALTER TABLE "fdr_instruments"
ADD COLUMN "currency" TEXT NOT NULL DEFAULT 'INR',
ADD COLUMN "version" INTEGER NOT NULL DEFAULT 1;

CREATE INDEX "fdr_instruments_predecessorId_idx" ON "fdr_instruments"("predecessorId");

-- Strictly enforce 1:1 replacement lineage (at most one replacement per predecessor)
CREATE UNIQUE INDEX "fdr_instruments_predecessorId_unique_idx"
ON "fdr_instruments"("predecessorId")
WHERE "predecessorId" IS NOT NULL;

-- Monetary, tenure, currency, and self-cycle CHECK constraints
ALTER TABLE "fdr_instruments"
ADD CONSTRAINT "fdr_instruments_amount_positive_chk" CHECK ("amount" > 0),
ADD CONSTRAINT "fdr_instruments_tenure_positive_chk" CHECK ("tenureMonths" > 0),
ADD CONSTRAINT "fdr_instruments_interest_nonnegative_chk" CHECK ("interestRate" >= 0),
ADD CONSTRAINT "fdr_instruments_currency_inr_chk" CHECK ("currency" = 'INR'),
ADD CONSTRAINT "fdr_instruments_no_self_predecessor_chk" CHECK ("predecessorId" IS NULL OR "predecessorId" <> "id");

-- 2. FdrVerificationEvent idempotency & correlation
ALTER TABLE "fdr_verification_events"
ADD COLUMN "correlationId" TEXT,
ADD COLUMN "reasonCode" TEXT,
ADD COLUMN "idempotencyKey" TEXT;

CREATE UNIQUE INDEX "fdr_verification_events_idempotencyKey_key" ON "fdr_verification_events"("idempotencyKey");
CREATE INDEX "fdr_verification_events_correlationId_idx" ON "fdr_verification_events"("correlationId");

-- 3. FdrRenewalRequest idempotency & replacement pointer
ALTER TABLE "fdr_renewal_requests"
ADD COLUMN "idempotencyKey" TEXT,
ADD COLUMN "replacementFdrId" TEXT;

CREATE UNIQUE INDEX "fdr_renewal_requests_idempotencyKey_key" ON "fdr_renewal_requests"("idempotencyKey");
ALTER TABLE "fdr_renewal_requests"
ADD CONSTRAINT "fdr_renewal_requests_tenure_positive_chk" CHECK ("requestedTenureMonths" > 0);

-- 4. FdrReleaseRequest optimistic concurrency, idempotency & monetary CHECK
ALTER TABLE "fdr_release_requests"
ADD COLUMN "version" INTEGER NOT NULL DEFAULT 1,
ADD COLUMN "idempotencyKey" TEXT;

CREATE UNIQUE INDEX "fdr_release_requests_idempotencyKey_key" ON "fdr_release_requests"("idempotencyKey");
ALTER TABLE "fdr_release_requests"
ADD CONSTRAINT "fdr_release_requests_amount_positive_chk" CHECK ("requestedAmount" > 0);

-- 5. FdrAlert & FdrRiskFinding optimistic concurrency versions
ALTER TABLE "fdr_alerts" ADD COLUMN "version" INTEGER NOT NULL DEFAULT 1;
ALTER TABLE "fdr_risk_findings" ADD COLUMN "version" INTEGER NOT NULL DEFAULT 1;

-- 6. FdrAuditLog correlation, reason, before/after state & SHA-256 tamper-detection chain
ALTER TABLE "fdr_audit_logs"
ADD COLUMN "correlationId" TEXT,
ADD COLUMN "reason" TEXT,
ADD COLUMN "beforeStateJson" TEXT,
ADD COLUMN "afterStateJson" TEXT,
ADD COLUMN "previousHash" TEXT,
ADD COLUMN "entryHash" TEXT;

CREATE INDEX "fdr_audit_logs_correlationId_idx" ON "fdr_audit_logs"("correlationId");
CREATE INDEX "fdr_audit_logs_entryHash_idx" ON "fdr_audit_logs"("entryHash");
