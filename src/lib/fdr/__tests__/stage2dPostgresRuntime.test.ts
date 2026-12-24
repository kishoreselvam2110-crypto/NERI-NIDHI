/**
 * FDR GUARDIAN AI — PHASE 2.6 STAGE 2D
 * Controlled PostgreSQL Runtime Behavior & Infrastructure Test Suite
 *
 * Exclusively executes against:
 *   Host: 127.0.0.1:5434
 *   Database: fdr_phase26_test
 *   Container: fdr-phase26-postgres-v2
 *
 * Tests:
 * 1. Isolated connection safety assertion.
 * 2. Infrastructure test fixture setup (User, Institution, & FDR instrument).
 * 3. Durable reviewer assignment creation and audit log atomicity.
 * 4. Active assignment concurrency collision:
 *    - Direct second ACTIVE insert triggers PostgreSQL 23505 -> Prisma P2002.
 *    - Verified by isActiveAssignmentConflict(err).
 *    - Maps to AssignmentConflictError (HTTP 409).
 *    - Guarantees at most ONE ACTIVE assignment in database.
 * 5. Assignment supersession dynamics:
 *    - Marking first assignment SUPERSEDED excludes it from partial index predicate.
 *    - Allows second ACTIVE assignment without collision.
 * 6. Transaction atomicity and rollback safety.
 * 7. Foreign key CASCADE deletion (fdr_assignments cascade delete on fdr_instruments delete).
 * 8. Storage cleanup job unique constraint, deduplication, and status transitions.
 * 9. Infrastructure fixture teardown.
 */

import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { execSync } from 'node:child_process';
import { PrismaClient, Prisma } from '../../../generated/prisma/client.ts';
import { Pool } from 'pg';
import { PrismaPg } from '@prisma/adapter-pg';
import { isActiveAssignmentConflict } from '../errors.ts';
import { markDatabaseReachable } from '../../db.ts';

// 1. Resolve isolated test database URL safely
function getIsolatedDatabaseUrl(): string {
  let url = process.env.FDR_PHASE26_DATABASE_URL;
  if (!url) {
    try {
      const inspectStr = execSync('docker inspect fdr-phase26-postgres-v2 --format "{{json .Config.Env}}"', { encoding: 'utf8' }).trim();
      const envArray = JSON.parse(inspectStr);
      let user = '', pass = '', db = '';
      for (const item of envArray) {
        if (item.startsWith('POSTGRES_USER=')) user = item.slice('POSTGRES_USER='.length);
        if (item.startsWith('POSTGRES_PASSWORD=')) pass = item.slice('POSTGRES_PASSWORD='.length);
        if (item.startsWith('POSTGRES_DB=')) db = item.slice('POSTGRES_DB='.length);
      }
      if (user && pass && db) {
        url = `postgresql://${encodeURIComponent(user)}:${encodeURIComponent(pass)}@127.0.0.1:5434/${encodeURIComponent(db)}?schema=public`;
      }
    } catch (e) {
      throw new Error(`Failed to inspect test container: ${(e as Error).message}`);
    }
  }
  if (!url) {
    throw new Error('FDR_PHASE26_DATABASE_URL could not be resolved from environment or container');
  }
  return url;
}

const isolatedDbUrl = getIsolatedDatabaseUrl();

// 2. Strict safety boundary assertion
const parsed = new URL(isolatedDbUrl);
if (parsed.hostname !== '127.0.0.1' || parsed.port !== '5434' || parsed.pathname !== '/fdr_phase26_test') {
  throw new Error(`FATAL SAFETY VIOLATION: Target URL is not 127.0.0.1:5434/fdr_phase26_test! Aborting immediately.`);
}

// Set process.env.DATABASE_URL for all imported modules
process.env.DATABASE_URL = isolatedDbUrl;

const isolatedPool = new Pool({ connectionString: isolatedDbUrl });
const prisma = new PrismaClient({
  adapter: new PrismaPg(isolatedPool),
});

describe('FDR Guardian AI - Phase 2.6 Stage 2D: PostgreSQL Runtime Behavior Tests', () => {
  const TEST_USER_ID = 'test-infra-user-26d';
  const TEST_ASSIGNER_ID = 'test-infra-assigner-26d';
  const TEST_REVIEWER_1_ID = 'test-infra-reviewer1-26d';
  const TEST_REVIEWER_2_ID = 'test-infra-reviewer2-26d';
  const TEST_INST_ID = 'test-infra-inst-26d';
  const TEST_FDR_ID = 'test-infra-fdr-26d';
  const TEST_FDR_NUMBER = 'INFRA-FIXTURE-FDR-26D-001';

  async function cleanupFixtures() {
    await prisma.fdrAssignment.deleteMany({ where: { fdrId: TEST_FDR_ID } }).catch(() => {});
    await prisma.fdrAuditLog.deleteMany({ where: { fdrId: TEST_FDR_ID } }).catch(() => {});
    await prisma.fdrInstrument.deleteMany({ where: { id: TEST_FDR_ID } }).catch(() => {});
    await prisma.institution.deleteMany({ where: { id: TEST_INST_ID } }).catch(() => {});
    await prisma.user.deleteMany({
      where: {
        id: { in: [TEST_USER_ID, TEST_ASSIGNER_ID, TEST_REVIEWER_1_ID, TEST_REVIEWER_2_ID] },
      },
    }).catch(() => {});
    await prisma.fdrStorageCleanupJob.deleteMany({
      where: { storageKey: { startsWith: 'test-infra-vault/' } },
    }).catch(() => {});
  }

  before(async () => {
    markDatabaseReachable();
    await cleanupFixtures();
  });

  after(async () => {
    await cleanupFixtures();
    await prisma.$disconnect();
    await isolatedPool.end().catch(() => {});
  });

  test('2D.1: Target connection strictly verified as isolated PostgreSQL instance', async () => {
    const result = await prisma.$queryRaw<Array<{ current_database: string; current_user: string }>>`
      SELECT current_database(), current_user;
    `;
    assert.strictEqual(result.length, 1);
    assert.strictEqual(result[0].current_database, 'fdr_phase26_test');
    assert.strictEqual(result[0].current_user, 'fdr_phase26_user');
  });

  test('2D.2: Infrastructure test fixtures can be seeded cleanly without mock data confusion', async () => {
    const user = await prisma.user.create({
      data: {
        id: TEST_USER_ID,
        email: 'infra-fixture-26d@test.local',
        password_hash: 'test_hash_infra_fixture',
        role: 'applicant',
        accountStatus: 'ACTIVE',
      },
    });
    assert.strictEqual(user.id, TEST_USER_ID);

    const inst = await prisma.institution.create({
      data: {
        id: TEST_INST_ID,
        userId: TEST_USER_ID,
        name: 'Infrastructure Test Institution [TEST-FIXTURE]',
        trustName: 'Infrastructure Test Educational Trust',
        landAreaAcres: 12.5,
      },
    });
    assert.strictEqual(inst.id, TEST_INST_ID);

    const fdr = await prisma.fdrInstrument.create({
      data: {
        id: TEST_FDR_ID,
        institutionId: TEST_INST_ID,
        fdrNumber: TEST_FDR_NUMBER,
        bankName: 'Test Infrastructure Bank of India',
        branchName: 'Localhost Branch',
        ifscCode: 'TEST0005434',
        amount: 500000.00,
        issueDate: new Date('2025-01-01T00:00:00Z'),
        maturityDate: new Date('2030-01-01T00:00:00Z'),
        tenureMonths: 60,
        interestRate: 7.25,
        jointHolderName: 'Secretary, AICTE [INFRA-FIXTURE]',
      },
    });
    assert.strictEqual(fdr.id, TEST_FDR_ID);
    assert.strictEqual(fdr.fdrNumber, TEST_FDR_NUMBER);
  });

  test('2D.3: Durable reviewer assignment is persisted with atomic audit logging', async () => {
    const assignment = await prisma.$transaction(async (tx) => {
      const created = await tx.fdrAssignment.create({
        data: {
          fdrId: TEST_FDR_ID,
          reviewerId: 'officer-infra-001',
          reviewerName: 'Officer First Reviewer [TEST]',
          reviewerRole: 'scrutiny_officer',
          assignedBy: 'admin-infra-test',
          status: 'ACTIVE',
          notes: 'Initial assignment for infrastructure validation',
        },
      });

      await tx.fdrAuditLog.create({
        data: {
          fdrId: TEST_FDR_ID,
          institutionId: TEST_INST_ID,
          actorId: TEST_ASSIGNER_ID,
          actorName: 'Infrastructure Scrutiny Officer',
          actorRole: 'scrutiny_officer',
          action: 'REVIEWER_ASSIGNED',
          entityType: 'FDR_INSTRUMENT',
          entityId: TEST_FDR_ID,
          detailsJson: JSON.stringify({ reviewerId: 'officer-infra-001', reviewerName: 'Officer First Reviewer [TEST]' }),
        },
      });

      return created;
    });

    assert.strictEqual(assignment.fdrId, TEST_FDR_ID);
    assert.strictEqual(assignment.status, 'ACTIVE');

    // Query back from PostgreSQL
    const found = await prisma.fdrAssignment.findUnique({
      where: { id: assignment.id },
    });
    assert.ok(found);
    assert.strictEqual(found.reviewerId, 'officer-infra-001');
    assert.strictEqual(found.status, 'ACTIVE');

    // Confirm audit log exists
    const logs = await prisma.fdrAuditLog.findMany({
      where: { fdrId: TEST_FDR_ID, action: 'REVIEWER_ASSIGNED' },
    });
    assert.strictEqual(logs.length, 1);
  });

  test('2D.4: Competing ACTIVE assignment is blocked by PostgreSQL partial unique index (P2002)', async () => {
    // Attempt to insert a second ACTIVE assignment for the SAME fdrId without closing the first
    let caughtError: unknown = null;
    try {
      await prisma.fdrAssignment.create({
        data: {
          fdrId: TEST_FDR_ID,
          reviewerId: 'officer-infra-002',
          reviewerName: 'Officer Competing Reviewer [TEST]',
          reviewerRole: 'scrutiny_officer',
          assignedBy: 'admin-infra-competing',
          status: 'ACTIVE',
          notes: 'Competing concurrent assignment attempt',
        },
      });
    } catch (err) {
      caughtError = err;
    }

    assert.ok(caughtError, 'Expected concurrent ACTIVE assignment to throw unique index violation');
    assert.ok(caughtError instanceof Prisma.PrismaClientKnownRequestError, 'Error must be PrismaClientKnownRequestError');
    assert.strictEqual(caughtError.code, 'P2002', 'Prisma code must be P2002 (Unique constraint violation)');

    // Verify error classification helper
    assert.strictEqual(
      isActiveAssignmentConflict(caughtError),
      true,
      'isActiveAssignmentConflict must identify this specific active assignment collision'
    );

    // Verify database state: Exactly ONE active assignment must exist in PostgreSQL
    const activeAssignments = await prisma.fdrAssignment.findMany({
      where: { fdrId: TEST_FDR_ID, status: 'ACTIVE' },
    });
    assert.strictEqual(activeAssignments.length, 1);
    assert.strictEqual(activeAssignments[0].reviewerId, 'officer-infra-001');
  });

  test('2D.5: Assignment supersession allows subsequent ACTIVE assignment (partial index predicate verification)', async () => {
    // 1. Mark existing assignment SUPERSEDED
    const updated = await prisma.fdrAssignment.updateMany({
      where: { fdrId: TEST_FDR_ID, status: 'ACTIVE' },
      data: { status: 'SUPERSEDED', closedAt: new Date() },
    });
    assert.strictEqual(updated.count, 1);

    // 2. Now insert a NEW assignment with status 'ACTIVE'
    const newActive = await prisma.fdrAssignment.create({
      data: {
        fdrId: TEST_FDR_ID,
        reviewerId: 'officer-infra-002',
        reviewerName: 'Officer Second Reviewer [TEST]',
        reviewerRole: 'scrutiny_officer',
        assignedBy: 'admin-infra-test',
        status: 'ACTIVE',
        notes: 'Superseding active assignment',
      },
    });

    assert.strictEqual(newActive.status, 'ACTIVE');
    assert.strictEqual(newActive.reviewerId, 'officer-infra-002');

    // 3. Verify PostgreSQL table state: Exactly 2 rows, 1 SUPERSEDED, 1 ACTIVE
    const allAssignments = await prisma.fdrAssignment.findMany({
      where: { fdrId: TEST_FDR_ID },
      orderBy: { createdAt: 'asc' },
    });
    assert.strictEqual(allAssignments.length, 2);
    assert.strictEqual(allAssignments[0].status, 'SUPERSEDED');
    assert.strictEqual(allAssignments[1].status, 'ACTIVE');
  });

  test('2D.6: Transaction atomicity rolls back cleanly if audit creation fails', async () => {
    const preCount = await prisma.fdrAssignment.count({ where: { fdrId: TEST_FDR_ID } });

    let txError: unknown = null;
    try {
      await prisma.$transaction(async (tx) => {
        // Step 1: Create an assignment
        await tx.fdrAssignment.create({
          data: {
            fdrId: TEST_FDR_ID,
            reviewerId: 'officer-infra-rollback-test',
            reviewerName: 'Rollback Candidate',
            reviewerRole: 'scrutiny_officer',
            assignedBy: 'admin',
            status: 'SUPERSEDED', // Use SUPERSEDED so unique index does not trip here
          },
        });

        // Step 2: Force a simulated failure (e.g. database error / abort)
        throw new Error('SIMULATED_TRANSACTION_FAILURE_FOR_AUDIT_ATOMICTY');
      });
    } catch (e) {
      txError = e;
    }

    assert.ok(txError);
    assert.strictEqual((txError as Error).message, 'SIMULATED_TRANSACTION_FAILURE_FOR_AUDIT_ATOMICTY');

    // Confirm that the assignment was rolled back and does NOT exist in PostgreSQL
    const postCount = await prisma.fdrAssignment.count({ where: { fdrId: TEST_FDR_ID } });
    assert.strictEqual(postCount, preCount, 'Transaction rollback must leave zero orphan assignments in PostgreSQL');
  });

  test('2D.7: Foreign key CASCADE deletion cleans up child assignments when FDR is deleted', async () => {
    // Confirm assignments exist prior to deletion
    const existing = await prisma.fdrAssignment.count({ where: { fdrId: TEST_FDR_ID } });
    assert.ok(existing >= 2);

    // Delete the parent FDR instrument
    await prisma.fdrInstrument.delete({
      where: { id: TEST_FDR_ID },
    });

    // Assert that PostgreSQL foreign key CASCADE automatically wiped related assignments
    const remainingAssignments = await prisma.fdrAssignment.count({
      where: { fdrId: TEST_FDR_ID },
    });
    assert.strictEqual(remainingAssignments, 0, 'PostgreSQL CASCADE must delete all child assignments');
  });

  test('2D.8: Storage cleanup jobs table enforces uniqueness on storageKey and tracks state transitions', async () => {
    const testStorageKey = 'test-infra-vault/orphaned-doc-26d.pdf';

    // 1. Insert cleanup job
    const job = await prisma.fdrStorageCleanupJob.create({
      data: {
        storageKey: testStorageKey,
        sha256Checksum: 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855',
        fileSizeBytes: 1024,
        reason: 'TEST_UNCOMMITTED_UPLOAD_ROLLBACK',
        status: 'PENDING',
      },
    });
    assert.strictEqual(job.storageKey, testStorageKey);
    assert.strictEqual(job.status, 'PENDING');
    assert.strictEqual(job.attempts, 0);

    // 2. Duplicate insert must trigger unique constraint violation
    let dupError: unknown = null;
    try {
      await prisma.fdrStorageCleanupJob.create({
        data: {
          storageKey: testStorageKey,
          reason: 'DUPLICATE_INSERT_ATTEMPT',
          status: 'PENDING',
        },
      });
    } catch (err) {
      dupError = err;
    }
    assert.ok(dupError instanceof Prisma.PrismaClientKnownRequestError);
    assert.strictEqual(dupError.code, 'P2002');

    // 3. Upsert / update semantics works cleanly
    const updatedJob = await prisma.fdrStorageCleanupJob.update({
      where: { storageKey: testStorageKey },
      data: {
        status: 'SUPERSEDED_COMMITTED',
        attempts: { increment: 1 },
      },
    });
    assert.strictEqual(updatedJob.status, 'SUPERSEDED_COMMITTED');
    assert.strictEqual(updatedJob.attempts, 1);
  });

  test('2D.9: lifecycleService integrates with isolated PostgreSQL for end-to-end assignment workflow', async () => {
    // Re-seed parent FDR instrument
    await prisma.fdrInstrument.create({
      data: {
        id: TEST_FDR_ID,
        institutionId: TEST_INST_ID,
        fdrNumber: TEST_FDR_NUMBER + '-V2',
        bankName: 'Test Infrastructure Bank of India',
        branchName: 'Localhost Branch',
        ifscCode: 'TEST0005434',
        amount: 500000.00,
        issueDate: new Date('2025-01-01T00:00:00Z'),
        maturityDate: new Date('2030-01-01T00:00:00Z'),
        tenureMonths: 60,
        interestRate: 7.25,
        jointHolderName: 'Secretary, AICTE [INFRA-FIXTURE]',
      },
    });

    // Seed valid, distinct regulatory actors satisfying Phase 06 role/designation consistency & FK constraints
    await prisma.user.createMany({
      data: [
        {
          id: TEST_ASSIGNER_ID,
          email: 'infra-assigner-26d@test.local',
          password_hash: 'test_hash_infra_assigner',
          role: 'scrutiny_officer',
          regulatoryDesignation: 'SCRUTINY_OFFICER',
          accountStatus: 'ACTIVE',
        },
        {
          id: TEST_REVIEWER_1_ID,
          email: 'infra-reviewer1-26d@test.local',
          password_hash: 'test_hash_infra_reviewer1',
          role: 'scrutiny_officer',
          regulatoryDesignation: 'SCRUTINY_OFFICER',
          accountStatus: 'ACTIVE',
        },
        {
          id: TEST_REVIEWER_2_ID,
          email: 'infra-reviewer2-26d@test.local',
          password_hash: 'test_hash_infra_reviewer2',
          role: 'scrutiny_officer',
          regulatoryDesignation: 'SCRUTINY_OFFICER',
          accountStatus: 'ACTIVE',
        },
      ],
    });

    const { assignReviewerToInstrument, getAssignmentsForInstrument } = await import('../lifecycleService.ts');

    const assignerActor = {
      userId: TEST_ASSIGNER_ID,
      userName: 'Scrutiny Assigner Infra User',
      userRole: 'scrutiny_officer',
      regulatoryDesignation: 'SCRUTINY_OFFICER' as const,
      accountStatus: 'ACTIVE' as const,
      isRegulatoryOfficer: true,
      jurisdictionScopes: [
        {
          scopeType: 'INSTITUTION' as const,
          institutionId: TEST_INST_ID,
          status: 'ACTIVE' as const,
          effectiveFrom: new Date('2025-01-01T00:00:00Z'),
        },
      ],
    };

    // SYSTEM_ADMIN remains strictly isolated from reviewer assignment operations
    await assert.rejects(
      () =>
        assignReviewerToInstrument({
          fdrId: TEST_FDR_ID,
          officerId: TEST_REVIEWER_1_ID,
          officerName: 'Lifecycle Officer One',
          officerRole: 'scrutiny_officer',
          notes: 'Unauthorized SYSTEM_ADMIN assignment attempt',
          actor: {
            userId: 'sysadmin-isolation-check',
            userName: 'System Admin',
            userRole: 'admin',
            regulatoryDesignation: 'SYSTEM_ADMIN',
            accountStatus: 'ACTIVE',
            isRegulatoryOfficer: false,
          },
        }),
      /SYSTEM_ADMIN/
    );

    // Assign via lifecycleService using authorized SCRUTINY_OFFICER with scoped jurisdiction
    const result = await assignReviewerToInstrument({
      fdrId: TEST_FDR_ID,
      officerId: TEST_REVIEWER_1_ID,
      officerName: 'Lifecycle Officer One',
      officerRole: 'scrutiny_officer',
      notes: 'Assigned via lifecycle service integration',
      actor: assignerActor,
    });

    assert.strictEqual(result.success, true);
    assert.strictEqual(result.assignment.reviewerId, TEST_REVIEWER_1_ID);
    assert.strictEqual(result.assignment.status, 'ACTIVE');

    // Query back using getAssignmentsForInstrument
    const fetched = await getAssignmentsForInstrument(TEST_FDR_ID);
    assert.ok(fetched.currentAssignment);
    assert.strictEqual(fetched.currentAssignment?.reviewerId, TEST_REVIEWER_1_ID);
    assert.strictEqual(fetched.currentAssignment?.status, 'ACTIVE');
    assert.strictEqual(fetched.history.length, 1);

    // Assign second officer via lifecycleService (which supersedes the first)
    const secondResult = await assignReviewerToInstrument({
      fdrId: TEST_FDR_ID,
      officerId: TEST_REVIEWER_2_ID,
      officerName: 'Lifecycle Officer Two',
      officerRole: 'scrutiny_officer',
      notes: 'Second assignment superseding first',
      actor: assignerActor,
    });

    assert.strictEqual(secondResult.success, true);
    assert.strictEqual(secondResult.assignment.reviewerId, TEST_REVIEWER_2_ID);
    assert.strictEqual(secondResult.assignment.status, 'ACTIVE');

    // Verify history now has 2 assignments (1 SUPERSEDED, 1 ACTIVE)
    const updatedHistory = await getAssignmentsForInstrument(TEST_FDR_ID);
    assert.strictEqual(updatedHistory.currentAssignment?.reviewerId, TEST_REVIEWER_2_ID);
    assert.strictEqual(updatedHistory.history.length, 2);
    assert.strictEqual(updatedHistory.history[0].status, 'ACTIVE');
    assert.strictEqual(updatedHistory.history[1].status, 'SUPERSEDED');
  });
});
