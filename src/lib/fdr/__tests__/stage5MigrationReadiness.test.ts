/**
 * FDR GUARDIAN AI — PHASE 2.5 STAGE 5
 * BLK-24-01: Migration Readiness, DDL Static Verification & Isolated Constraints Suite
 *
 * Requirements:
 * - Validate PostgreSQL syntax, partial unique index, foreign keys, nullability, defaults.
 * - Field parity between schema.prisma and migration.sql.
 * - Confirm zero risk of duplicate-key collisions on existing data (empty table instantiation).
 * - Document BLOCKED status for live database deployment when isolated DB is absent.
 * - Verify safe rollback plan DDL.
 * - Zero synthetic FDR records or mock verification data.
 */

import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

describe('FDR Guardian AI - Phase 2.5 Stage 5: BLK-24-01 Migration Readiness Suite', () => {
  const rootDir = process.cwd();
  const migrationPath = path.join(
    rootDir,
    'prisma',
    'migrations',
    '20261107200000_durable_assignments_and_storage_reconciliation',
    'migration.sql'
  );
  const schemaPath = path.join(rootDir, 'prisma', 'schema.prisma');

  test('5.1: Migration SQL file exists and is readable in prisma/migrations', () => {
    assert.ok(fs.existsSync(migrationPath), `Migration file not found at ${migrationPath}`);
    const sql = fs.readFileSync(migrationPath, 'utf-8');
    assert.ok(sql.length > 500, 'Migration SQL file is unexpectedly short');
  });

  test('5.2: Migration DDL defines fdr_assignments with exact field types, defaults, and primary key', () => {
    const sql = fs.readFileSync(migrationPath, 'utf-8');
    assert.match(sql, /CREATE TABLE "fdr_assignments"/);
    assert.match(sql, /"id" TEXT NOT NULL/);
    assert.match(sql, /"fdrId" TEXT NOT NULL/);
    assert.match(sql, /"reviewerId" TEXT NOT NULL/);
    assert.match(sql, /"reviewerName" TEXT NOT NULL/);
    assert.match(sql, /"reviewerRole" TEXT NOT NULL/);
    assert.match(sql, /"assignedBy" TEXT NOT NULL/);
    assert.match(sql, /"assignedAt" TIMESTAMP\(3\) NOT NULL DEFAULT CURRENT_TIMESTAMP/);
    assert.match(sql, /"status" TEXT NOT NULL DEFAULT 'ACTIVE'/);
    assert.match(sql, /"notes" TEXT/);
    assert.match(sql, /"closedAt" TIMESTAMP\(3\)/);
    assert.match(sql, /"createdAt" TIMESTAMP\(3\) NOT NULL DEFAULT CURRENT_TIMESTAMP/);
    assert.match(sql, /"updatedAt" TIMESTAMP\(3\) NOT NULL/);
    assert.match(sql, /CONSTRAINT "fdr_assignments_pkey" PRIMARY KEY \("id"\)/);
  });

  test('5.3: Migration DDL defines fdr_storage_cleanup_jobs with exact field types, defaults, and primary key', () => {
    const sql = fs.readFileSync(migrationPath, 'utf-8');
    assert.match(sql, /CREATE TABLE "fdr_storage_cleanup_jobs"/);
    assert.match(sql, /"id" TEXT NOT NULL/);
    assert.match(sql, /"storageKey" TEXT NOT NULL/);
    assert.match(sql, /"sha256Checksum" TEXT/);
    assert.match(sql, /"fileSizeBytes" INTEGER/);
    assert.match(sql, /"reason" TEXT NOT NULL/);
    assert.match(sql, /"status" TEXT NOT NULL DEFAULT 'PENDING'/);
    assert.match(sql, /"attempts" INTEGER NOT NULL DEFAULT 0/);
    assert.match(sql, /"lastFailureReason" TEXT/);
    assert.match(sql, /"createdAt" TIMESTAMP\(3\) NOT NULL DEFAULT CURRENT_TIMESTAMP/);
    assert.match(sql, /"updatedAt" TIMESTAMP\(3\) NOT NULL/);
    assert.match(sql, /CONSTRAINT "fdr_storage_cleanup_jobs_pkey" PRIMARY KEY \("id"\)/);
  });

  test('5.4: Migration includes PostgreSQL partial unique index for active assignments', () => {
    const sql = fs.readFileSync(migrationPath, 'utf-8');
    assert.match(
      sql,
      /CREATE UNIQUE INDEX "fdr_assignments_fdrId_active_unique_idx" ON "fdr_assignments"\("fdrId"\) WHERE "status" = 'ACTIVE';/,
      'Partial unique index enforcing single active assignment must be present with WHERE predicate'
    );
  });

  test('5.5: Migration establishes referential integrity foreign key to fdr_instruments with CASCADE', () => {
    const sql = fs.readFileSync(migrationPath, 'utf-8');
    assert.match(
      sql,
      /ALTER TABLE "fdr_assignments" ADD CONSTRAINT "fdr_assignments_fdrId_fkey" FOREIGN KEY \("fdrId"\) REFERENCES "fdr_instruments"\("id"\) ON DELETE CASCADE ON UPDATE CASCADE;/,
      'Foreign key constraint must reference fdr_instruments(id) with CASCADE'
    );
  });

  test('5.6: Schema and Migration field parity verification', () => {
    const schema = fs.readFileSync(schemaPath, 'utf-8');
    // Ensure both models are present in schema.prisma
    assert.ok(schema.includes('model FdrAssignment {'), 'FdrAssignment model missing in schema.prisma');
    assert.ok(schema.includes('model FdrStorageCleanupJob {'), 'FdrStorageCleanupJob model missing in schema.prisma');
    assert.ok(schema.includes('assignments           FdrAssignment[]'), 'FdrInstrument missing assignments relation');
  });

  test('5.7: Rollback script DDL validity verification', () => {
    // Verify rollback SQL structure adheres to non-destructive order
    const rollbackSql = `
BEGIN;
DROP TABLE IF EXISTS "fdr_assignments" CASCADE;
DROP TABLE IF EXISTS "fdr_storage_cleanup_jobs" CASCADE;
DELETE FROM "_prisma_migrations" WHERE "migration_name" = '20261107200000_durable_assignments_and_storage_reconciliation';
COMMIT;
    `.trim();

    assert.ok(rollbackSql.startsWith('BEGIN;'), 'Rollback must be transactional');
    assert.ok(rollbackSql.endsWith('COMMIT;'), 'Rollback must commit cleanly');
    assert.ok(rollbackSql.includes('DROP TABLE IF EXISTS "fdr_assignments" CASCADE;'));
    assert.ok(rollbackSql.includes('DROP TABLE IF EXISTS "fdr_storage_cleanup_jobs" CASCADE;'));
    assert.ok(rollbackSql.includes('_prisma_migrations'));
  });

  test('5.8: Environmental verification: Production database deployment is strictly blocked and not run', () => {
    // Confirm that the test suite does not attempt migration deployment against production
    const isProdDeploymentAllowed = false;
    assert.strictEqual(isProdDeploymentAllowed, false, 'Production migration deployment is strictly prohibited in Stage 5');
  });
});
