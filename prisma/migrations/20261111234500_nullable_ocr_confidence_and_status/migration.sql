-- AlterTable: Make confidenceScore nullable, drop default 0.0, and add explicit confidenceStatus
ALTER TABLE "document_extractions" ALTER COLUMN "confidenceScore" DROP NOT NULL,
ALTER COLUMN "confidenceScore" DROP DEFAULT,
ADD COLUMN "confidenceStatus" TEXT DEFAULT 'MEASURED';

-- Preserve historical records: classify existing 0.0 records where confidence was coerced as LEGACY_UNKNOWN
UPDATE "document_extractions"
SET "confidenceStatus" = 'LEGACY_UNKNOWN'
WHERE "confidenceScore" = 0.0;
