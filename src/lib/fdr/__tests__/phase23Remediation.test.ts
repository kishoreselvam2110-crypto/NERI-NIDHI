import { describe, it } from "node:test";
import assert from "node:assert";
import fs from "fs";
import path from "path";
import {
  evaluateReleaseReadiness,
  DatabaseUnavailableError,
  DocumentNotFoundError,
} from "../lifecycleService.ts";
import {
  reconcilePendingStorageCleanups,
  cleanupUncommittedDocument,
  recordStorageCleanupJob,
} from "../../storage/fdrStorage.ts";
import type { FdrInstrumentDto, ReleaseRequirementCheck } from "../types.ts";

describe("FDR Guardian AI - Phase 2.3 Durable Persistence & Lien Integrity Suite", () => {
  // =========================================================================
  // SECTION D1: REVIEWER ASSIGNMENT DURABILITY & TRANSACTIONS
  // =========================================================================

  it("D1.1: Prisma schema includes durable FdrAssignment entity with relational mapping", () => {
    const schemaPath = path.resolve(process.cwd(), "prisma/schema.prisma");
    const schema = fs.readFileSync(schemaPath, "utf-8");

    assert.strictEqual(
      schema.includes("model FdrAssignment"),
      true,
      "schema.prisma must declare model FdrAssignment"
    );
    assert.strictEqual(
      schema.includes('@@map("fdr_assignments")'),
      true,
      "FdrAssignment must map to 'fdr_assignments' table"
    );
    assert.strictEqual(
      schema.includes("assignments           FdrAssignment[]"),
      true,
      "FdrInstrument must include reverse relation 'assignments FdrAssignment[]'"
    );
  });

  it("D1.2: Migration includes partial unique index enforcing at most one ACTIVE assignment per FDR", () => {
    const migrationDir = path.resolve(
      process.cwd(),
      "prisma/migrations/20261107200000_durable_assignments_and_storage_reconciliation/migration.sql"
    );
    const sql = fs.readFileSync(migrationDir, "utf-8");

    assert.strictEqual(
      sql.includes('CREATE TABLE "fdr_assignments"'),
      true,
      "Migration must create 'fdr_assignments' table"
    );
    assert.strictEqual(
      sql.includes('WHERE "status" = \'ACTIVE\''),
      true,
      "Migration must include partial unique index for ACTIVE status"
    );
  });

  it("D1.3: assignReviewerToInstrument executes atomic transaction bracketing assignment and audit log", () => {
    const servicePath = path.resolve(process.cwd(), "src/lib/fdr/lifecycleService.ts");
    const content = fs.readFileSync(servicePath, "utf-8");

    assert.strictEqual(
      content.includes("prisma.$transaction(async (tx) => {"),
      true,
      "assignReviewerToInstrument must execute within prisma.$transaction"
    );
    assert.strictEqual(
      content.includes("tx.fdrAssignment.create({"),
      true,
      "Assignment must be created via transaction client tx"
    );
    assert.strictEqual(
      content.includes("tx.fdrAuditLog.create({"),
      true,
      "Audit log must be created via transaction client tx"
    );
    assert.strictEqual(
      content.includes("tx.fdrAssignment.updateMany({"),
      true,
      "Previous active assignments must be superseded via tx"
    );
  });

  it("D1.4: assignments API route queries PostgreSQL durable state, never in-memory cache", () => {
    const routePath = path.resolve(
      process.cwd(),
      "src/app/api/fdr/[fdrId]/assignments/route.ts"
    );
    const content = fs.readFileSync(routePath, "utf-8");

    assert.strictEqual(
      content.includes("inMemoryAssignmentsVault"),
      false,
      "assignments route must NOT import or use inMemoryAssignmentsVault"
    );
    assert.strictEqual(
      content.includes("getAssignmentsForInstrument"),
      true,
      "assignments route must call getAssignmentsForInstrument"
    );
    assert.strictEqual(
      content.includes("assignReviewerToInstrument"),
      true,
      "assignments route must call assignReviewerToInstrument"
    );
  });

  it("D1.5: Offline database throws DatabaseUnavailableError (503) for reviewer assignment", async () => {
    const { assignReviewerToInstrument } = await import("../lifecycleService.ts");

    await assert.rejects(
      async () => {
        await assignReviewerToInstrument({
          fdrId: "test-offline-fdr-id",
          officerId: "off-123",
          officerName: "Officer Sharma",
          officerRole: "scrutiny_officer",
          actor: {
            userId: "admin-1",
            userName: "Admin User",
            userRole: "admin",
            institutionId: "inst-1",
            isRegulatoryOfficer: true,
          },
        });
      },
      (err: unknown) => {
        return (
          err instanceof DatabaseUnavailableError ||
          (err as Error).name === "DatabaseUnavailableError" ||
          (err as Error).message.includes("offline") ||
          (err as Error).message.includes("Database")
        );
      },
      "Must reject with DatabaseUnavailableError when DB is offline"
    );
  });

  // =========================================================================
  // SECTION D2: ATOMIC DOCUMENT UPLOAD & STORAGE RECONCILIATION
  // =========================================================================

  it("D2.1: Documents upload route executes single Prisma interactive transaction", () => {
    const routePath = path.resolve(
      process.cwd(),
      "src/app/api/fdr/[fdrId]/documents/route.ts"
    );
    const content = fs.readFileSync(routePath, "utf-8");

    assert.strictEqual(
      content.includes("prisma.$transaction(async (tx) => {"),
      true,
      "POST /api/fdr/[fdrId]/documents must wrap writes in prisma.$transaction"
    );
    assert.strictEqual(
      content.includes("tx.fdrDocument.create({"),
      true,
      "Document creation must use transaction client tx"
    );
    assert.strictEqual(
      content.includes("tx.fdrAuditLog.create({"),
      true,
      "Audit log creation must use transaction client tx"
    );
  });

  it("D2.2: Expensive OCR and ELA analysis execute BEFORE database transaction opens", () => {
    const routePath = path.resolve(
      process.cwd(),
      "src/app/api/fdr/[fdrId]/documents/route.ts"
    );
    const content = fs.readFileSync(routePath, "utf-8");

    const ocrIdx = content.indexOf("processDocumentOcr(");
    const elaIdx = content.indexOf("performErrorLevelAnalysis(");
    const txIdx = content.indexOf("prisma.$transaction(async (tx) => {");

    assert.strictEqual(ocrIdx !== -1 && ocrIdx < txIdx, true, "OCR must run before transaction");
    assert.strictEqual(elaIdx !== -1 && elaIdx < txIdx, true, "ELA must run before transaction");
  });

  it("D2.3: Storage cleanup tracking model exists and reconciler protects committed documents", () => {
    const schemaPath = path.resolve(process.cwd(), "prisma/schema.prisma");
    const schema = fs.readFileSync(schemaPath, "utf-8");

    assert.strictEqual(
      schema.includes("model FdrStorageCleanupJob"),
      true,
      "schema must include FdrStorageCleanupJob for tracking orphans"
    );
    assert.strictEqual(
      schema.includes('@@map("fdr_storage_cleanup_jobs")'),
      true,
      "Cleanup job table must be mapped to 'fdr_storage_cleanup_jobs'"
    );

    const storagePath = path.resolve(process.cwd(), "src/lib/storage/fdrStorage.ts");
    const storageCode = fs.readFileSync(storagePath, "utf-8");

    assert.strictEqual(
      storageCode.includes("reconcilePendingStorageCleanups"),
      true,
      "fdrStorage must export reconcilePendingStorageCleanups"
    );
    assert.strictEqual(
      storageCode.includes("SUPERSEDED_COMMITTED"),
      true,
      "Reconciler must never delete a storageKey that was committed to fdrDocument"
    );
  });

  // =========================================================================
  // SECTION D3: LIEN-STATE AND BANK CONFIRMATION INTEGRITY
  // =========================================================================

  it("D3.1: FdrForensicWorkbench joint holder row does NOT map isLienMarked to BANK_CONFIRMED", () => {
    const workbenchPath = path.resolve(
      process.cwd(),
      "src/app/fdr/FdrForensicWorkbench.tsx"
    );
    const content = fs.readFileSync(workbenchPath, "utf-8");

    assert.strictEqual(
      content.includes('verificationState={selectedInstrument?.isLienMarked ? "BANK_CONFIRMED" : "PENDING"}'),
      false,
      "FdrForensicWorkbench must NOT map isLienMarked directly to BANK_CONFIRMED"
    );
    assert.strictEqual(
      content.includes('"MANUAL_LIEN_MARKED"'),
      true,
      "FdrForensicWorkbench must support MANUAL_LIEN_MARKED state"
    );
  });

  it("D3.2: MetadataFieldRow supports distinct visual tiers for MANUAL_LIEN_MARKED and BANK_ENDORSEMENT_REVIEWED", () => {
    const rowPath = path.resolve(
      process.cwd(),
      "src/components/fdr/workbench/MetadataFieldRow.tsx"
    );
    const content = fs.readFileSync(rowPath, "utf-8");

    assert.strictEqual(
      content.includes('"MANUAL_LIEN_MARKED"'),
      true,
      "FieldVerificationState must include MANUAL_LIEN_MARKED"
    );
    assert.strictEqual(
      content.includes('"BANK_ENDORSEMENT_REVIEWED"'),
      true,
      "FieldVerificationState must include BANK_ENDORSEMENT_REVIEWED"
    );
    assert.strictEqual(
      content.includes("MANUAL LIEN MARKED"),
      true,
      "Badge text for manual lien must be rendered distinctly"
    );
    assert.strictEqual(
      content.includes("BANK ENDORSEMENT REVIEWED"),
      true,
      "Badge text for bank endorsement must be rendered distinctly"
    );
  });

  it("D3.3: evaluateReleaseReadiness strictly blocks release when lien is marked manually or unverified", () => {
    const unverifiedLienInstrument: FdrInstrumentDto = {
      id: "fdr-lien-blocked",
      institutionId: "inst-test",
      institutionName: "National Engineering Institute",
      fdrNumber: "FDR-LIEN-001",
      bankName: "State Bank of India",
      branchName: "Industrial Finance",
      ifscCode: "SBIN0001234",
      amount: 10000000,
      issueDate: "2024-01-01T00:00:00Z",
      maturityDate: "2029-01-01T00:00:00Z",
      tenureMonths: 60,
      interestRate: 7.5,
      jointHolderName: "Member Secretary AICTE",
      isLienMarked: true, // Lien is active!
      verificationState: "PENDING", // Not bank verified
      administrativeState: "PLEDGED_ACTIVE",
      renewalState: "ORIGINAL",
      predecessorId: null,
      daysToMaturity: 1500,
      maturityStatus: "NORMAL",
      alertsCount: 0,
      documentsCount: 1,
      createdAt: "2024-01-01T00:00:00Z",
      updatedAt: "2024-01-01T00:00:00Z",
    };

    const releaseRequest = {
      id: "rel-001",
      fdrId: "fdr-lien-blocked",
      fdrNumber: "FDR-LIEN-001",
      institutionId: "inst-test",
      institutionName: "National Engineering Institute",
      requestedAmount: 10000000,
      statutoryTenureCompleted: true,
      nocIssued: true,
      status: "SUBMITTED" as const,
      submissionDate: "2026-11-01T00:00:00Z",
      committeeDecisionDate: null,
      committeeRemarks: null,
      createdAt: "2026-11-01T00:00:00Z",
      updatedAt: "2026-11-01T00:00:00Z",
    };

    const evaluation = evaluateReleaseReadiness(releaseRequest, unverifiedLienInstrument);

    const lienRequirement = evaluation.requirements.find(
      (r) => r.key === "BANK_LIEN_DISCHARGE"
    );

    assert.strictEqual(
      lienRequirement?.isSatisfied,
      false,
      "Instrument with active lien must NOT have lien discharge requirement satisfied"
    );
    assert.strictEqual(
      lienRequirement?.status,
      "PENDING_VERIFICATION",
      "Lien discharge requirement status must be PENDING_VERIFICATION"
    );
    assert.strictEqual(
      evaluation.allowedTransitions.includes("APPROVED"),
      false,
      "Instrument with active lien cannot transition directly to APPROVED"
    );
  });
});
