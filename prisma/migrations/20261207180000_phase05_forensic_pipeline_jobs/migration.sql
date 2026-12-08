-- Phase 05: Durable Forensic Processing Pipeline & Per-Stage Telemetry

CREATE TABLE IF NOT EXISTS "fdr_forensic_jobs" (
  "id" TEXT NOT NULL,
  "documentId" TEXT NOT NULL,
  "fdrId" TEXT NOT NULL,
  "institutionId" TEXT NOT NULL,
  "requestedByUserId" TEXT NOT NULL,
  "requestedByUserRole" TEXT NOT NULL,
  "documentChecksum" TEXT NOT NULL,
  "pipelineVersion" TEXT NOT NULL DEFAULT '2.0.0-phase05',
  "executionMode" TEXT NOT NULL DEFAULT 'SYNC_BOUNDED',
  "status" TEXT NOT NULL DEFAULT 'QUEUED',
  "idempotencyKey" TEXT NOT NULL,
  "attemptCount" INTEGER NOT NULL DEFAULT 0,
  "maxAttempts" INTEGER NOT NULL DEFAULT 3,
  "lockedByWorkerId" TEXT,
  "lockedAt" TIMESTAMP(3),
  "leaseExpiresAt" TIMESTAMP(3),
  "nextRunAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "startedAt" TIMESTAMP(3),
  "completedAt" TIMESTAMP(3),
  "durationMs" INTEGER,
  "lastErrorCode" TEXT,
  "lastErrorMessage" TEXT,
  "configSnapshotJson" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,

  CONSTRAINT "fdr_forensic_jobs_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "fdr_forensic_jobs_attempts_chk" CHECK ("attemptCount" >= 0 AND "maxAttempts" > 0),
  CONSTRAINT "fdr_forensic_jobs_status_chk" CHECK ("status" IN ('QUEUED', 'RUNNING', 'COMPLETE', 'PARTIAL', 'FAILED'))
);

CREATE UNIQUE INDEX IF NOT EXISTS "fdr_forensic_jobs_idempotencyKey_key" ON "fdr_forensic_jobs"("idempotencyKey");
CREATE INDEX IF NOT EXISTS "fdr_forensic_jobs_documentId_idx" ON "fdr_forensic_jobs"("documentId");
CREATE INDEX IF NOT EXISTS "fdr_forensic_jobs_fdrId_idx" ON "fdr_forensic_jobs"("fdrId");
CREATE INDEX IF NOT EXISTS "fdr_forensic_jobs_status_nextRunAt_idx" ON "fdr_forensic_jobs"("status", "nextRunAt");
CREATE INDEX IF NOT EXISTS "fdr_forensic_jobs_leaseExpiresAt_idx" ON "fdr_forensic_jobs"("leaseExpiresAt");

CREATE TABLE IF NOT EXISTS "fdr_forensic_stages" (
  "id" TEXT NOT NULL,
  "jobId" TEXT NOT NULL,
  "documentId" TEXT NOT NULL,
  "stageName" TEXT NOT NULL,
  "stageOrder" INTEGER NOT NULL,
  "required" BOOLEAN NOT NULL DEFAULT true,
  "status" TEXT NOT NULL DEFAULT 'PENDING',
  "analyzerName" TEXT NOT NULL,
  "analyzerVersion" TEXT NOT NULL,
  "processingConfigJson" TEXT,
  "artifactRef" TEXT,
  "actualResultSummary" TEXT,
  "failureReason" TEXT,
  "startedAt" TIMESTAMP(3),
  "completedAt" TIMESTAMP(3),
  "durationMs" INTEGER,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,

  CONSTRAINT "fdr_forensic_stages_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "fdr_forensic_stages_status_chk" CHECK ("status" IN ('PENDING', 'RUNNING', 'COMPLETED', 'SKIPPED', 'FAILED', 'TIMEOUT', 'UNAVAILABLE', 'NOT_CONFIGURED'))
);

CREATE UNIQUE INDEX IF NOT EXISTS "fdr_forensic_stages_jobId_stageName_key" ON "fdr_forensic_stages"("jobId", "stageName");
CREATE INDEX IF NOT EXISTS "fdr_forensic_stages_documentId_idx" ON "fdr_forensic_stages"("documentId");
CREATE INDEX IF NOT EXISTS "fdr_forensic_stages_status_idx" ON "fdr_forensic_stages"("status");

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'fdr_forensic_jobs_documentId_fkey'
  ) THEN
    ALTER TABLE "fdr_forensic_jobs"
      ADD CONSTRAINT "fdr_forensic_jobs_documentId_fkey"
      FOREIGN KEY ("documentId") REFERENCES "fdr_documents"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'fdr_forensic_jobs_fdrId_fkey'
  ) THEN
    ALTER TABLE "fdr_forensic_jobs"
      ADD CONSTRAINT "fdr_forensic_jobs_fdrId_fkey"
      FOREIGN KEY ("fdrId") REFERENCES "fdr_instruments"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'fdr_forensic_stages_jobId_fkey'
  ) THEN
    ALTER TABLE "fdr_forensic_stages"
      ADD CONSTRAINT "fdr_forensic_stages_jobId_fkey"
      FOREIGN KEY ("jobId") REFERENCES "fdr_forensic_jobs"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;
