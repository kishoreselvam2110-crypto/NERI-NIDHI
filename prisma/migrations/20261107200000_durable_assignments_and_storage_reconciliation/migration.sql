-- CreateTable
CREATE TABLE "fdr_assignments" (
    "id" TEXT NOT NULL,
    "fdrId" TEXT NOT NULL,
    "reviewerId" TEXT NOT NULL,
    "reviewerName" TEXT NOT NULL,
    "reviewerRole" TEXT NOT NULL,
    "assignedBy" TEXT NOT NULL,
    "assignedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "status" TEXT NOT NULL DEFAULT 'ACTIVE',
    "notes" TEXT,
    "closedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "fdr_assignments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "fdr_storage_cleanup_jobs" (
    "id" TEXT NOT NULL,
    "storageKey" TEXT NOT NULL,
    "sha256Checksum" TEXT,
    "fileSizeBytes" INTEGER,
    "reason" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "lastFailureReason" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "fdr_storage_cleanup_jobs_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "fdr_assignments_fdrId_idx" ON "fdr_assignments"("fdrId");

-- CreateIndex
CREATE INDEX "fdr_assignments_status_idx" ON "fdr_assignments"("status");

-- CreateIndex
CREATE INDEX "fdr_assignments_reviewerId_idx" ON "fdr_assignments"("reviewerId");

-- CreatePartialUniqueIndex for active assignments
CREATE UNIQUE INDEX "fdr_assignments_fdrId_active_unique_idx" ON "fdr_assignments"("fdrId") WHERE "status" = 'ACTIVE';

-- CreateIndex
CREATE UNIQUE INDEX "fdr_storage_cleanup_jobs_storageKey_key" ON "fdr_storage_cleanup_jobs"("storageKey");

-- CreateIndex
CREATE INDEX "fdr_storage_cleanup_jobs_status_idx" ON "fdr_storage_cleanup_jobs"("status");

-- CreateIndex
CREATE INDEX "fdr_storage_cleanup_jobs_storageKey_idx" ON "fdr_storage_cleanup_jobs"("storageKey");

-- AddForeignKey
ALTER TABLE "fdr_assignments" ADD CONSTRAINT "fdr_assignments_fdrId_fkey" FOREIGN KEY ("fdrId") REFERENCES "fdr_instruments"("id") ON DELETE CASCADE ON UPDATE CASCADE;
