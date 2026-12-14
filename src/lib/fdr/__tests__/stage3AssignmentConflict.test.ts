import { describe, it } from "node:test";
import assert from "node:assert";
import fs from "fs";
import path from "path";
import {
  AssignmentConflictError,
  DatabaseUnavailableError,
  DocumentNotFoundError,
  isActiveAssignmentConflict,
} from "../errors.ts";

describe("FDR Guardian AI - Phase 2.5 Stage 3: BLK-24-04 Assignment Concurrency Conflict Suite", () => {
  // =========================================================================
  // TEST 1: SPECIFIC ACTIVE-ASSIGNMENT P2002 CONSTRAINT RECOGNITION
  // =========================================================================

  it("3.1: isActiveAssignmentConflict correctly recognizes active-assignment partial unique index P2002 error", () => {
    // Simulated Prisma error for fdr_assignments_fdrId_active_unique_idx
    const activeAssignmentErr = {
      code: "P2002",
      meta: {
        target: ["fdrId"],
        modelName: "FdrAssignment",
      },
      message:
        "Unique constraint failed on the constraint: fdr_assignments_fdrId_active_unique_idx",
    };

    assert.strictEqual(
      isActiveAssignmentConflict(activeAssignmentErr),
      true,
      "Must return true for Prisma P2002 on FdrAssignment fdrId active unique index"
    );
  });

  it("3.1b: isActiveAssignmentConflict recognizes Prisma 7 @prisma/adapter-pg P2002 metadata via constraint.index and constraint.fields", () => {
    const adapterIndexErr = {
      code: "P2002",
      meta: {
        modelName: "FdrAssignment",
        driverAdapterError: {
          name: "DriverAdapterError",
          cause: {
            kind: "UniqueConstraintViolation",
            originalCode: "23505",
            constraint: {
              index: "fdr_assignments_fdrId_active_unique_idx",
            },
            table: "fdr_assignments",
          },
        },
      },
      message: "Unique constraint failed on the constraint: fdr_assignments_fdrId_active_unique_idx",
    };

    const adapterQuotedFieldsErr = {
      code: "P2002",
      meta: {
        modelName: "FdrAssignment",
        driverAdapterError: {
          name: "DriverAdapterError",
          cause: {
            kind: "UniqueConstraintViolation",
            originalCode: "23505",
            constraint: {
              fields: ['"fdrId"'],
            },
            table: "fdr_assignments",
          },
        },
      },
      message: "Unique constraint failed",
    };

    assert.strictEqual(
      isActiveAssignmentConflict(adapterIndexErr),
      true,
      "Must recognize Prisma 7 driverAdapterError.cause.constraint.index"
    );
    assert.strictEqual(
      isActiveAssignmentConflict(adapterQuotedFieldsErr),
      true,
      "Must normalize quoted field names in driverAdapterError.cause.constraint.fields"
    );
  });

  it("3.2: isActiveAssignmentConflict rejects unrelated P2002 unique constraint violations", () => {
    // P2002 on FdrAssignment primary key id collision (legacy & Prisma 7 adapter shapes)
    const assignmentPkIndexErr = {
      code: "P2002",
      meta: {
        modelName: "FdrAssignment",
        driverAdapterError: {
          name: "DriverAdapterError",
          cause: {
            kind: "UniqueConstraintViolation",
            originalCode: "23505",
            constraint: { index: "fdr_assignments_pkey" },
            table: "fdr_assignments",
          },
        },
      },
      message: "Unique constraint failed on the constraint: fdr_assignments_pkey",
    };
    const assignmentPkFieldsErr = {
      code: "P2002",
      meta: {
        modelName: "FdrAssignment",
        driverAdapterError: {
          name: "DriverAdapterError",
          cause: {
            kind: "UniqueConstraintViolation",
            originalCode: "23505",
            constraint: { fields: ["id"] },
            table: "fdr_assignments",
          },
        },
      },
      message: "Unique constraint failed",
    };

    // P2002 on storage cleanup job storageKey (legacy & adapter shapes)
    const storageKeyErr = {
      code: "P2002",
      meta: {
        target: ["storageKey"],
        modelName: "FdrStorageCleanupJob",
      },
      message: "Unique constraint failed on the fields: (`storageKey`)",
    };
    const storageKeyAdapterErr = {
      code: "P2002",
      meta: {
        modelName: "FdrStorageCleanupJob",
        driverAdapterError: {
          cause: {
            kind: "UniqueConstraintViolation",
            constraint: { index: "fdr_storage_cleanup_jobs_storageKey_key" },
            table: "fdr_storage_cleanup_jobs",
          },
        },
      },
      message: "Unique constraint failed",
    };

    // P2002 on user email
    const userEmailErr = {
      code: "P2002",
      meta: {
        target: ["email"],
        modelName: "User",
      },
      message: "Unique constraint failed on the fields: (`email`)",
    };

    assert.strictEqual(
      isActiveAssignmentConflict(assignmentPkIndexErr),
      false,
      "Must reject FdrAssignment primary key index collision"
    );
    assert.strictEqual(
      isActiveAssignmentConflict(assignmentPkFieldsErr),
      false,
      "Must reject FdrAssignment primary key id field collision"
    );
    assert.strictEqual(
      isActiveAssignmentConflict(storageKeyErr),
      false,
      "Must return false for P2002 on storageKey"
    );
    assert.strictEqual(
      isActiveAssignmentConflict(storageKeyAdapterErr),
      false,
      "Must return false for Prisma 7 adapter P2002 on storageKey"
    );
    assert.strictEqual(
      isActiveAssignmentConflict(userEmailErr),
      false,
      "Must return false for P2002 on User email"
    );
  });

  it("3.2b: isActiveAssignmentConflict fails closed on missing or malformed adapter metadata", () => {
    assert.strictEqual(
      isActiveAssignmentConflict({
        code: "P2002",
        meta: { modelName: "FdrAssignment", driverAdapterError: null },
        message: "Unique constraint failed",
      }),
      false,
      "Must fail closed when driverAdapterError is null without target or exact index"
    );
    assert.strictEqual(
      isActiveAssignmentConflict({
        code: "P2002",
        meta: { modelName: "FdrAssignment", driverAdapterError: { cause: { constraint: {} } } },
        message: "Unique constraint failed",
      }),
      false,
      "Must fail closed when adapter constraint object is empty"
    );
    assert.strictEqual(
      isActiveAssignmentConflict({
        code: "P2002",
        meta: {
          driverAdapterError: {
            cause: { constraint: { fields: ["fdrId"] }, table: "other_table" },
          },
        },
        message: "Unique constraint failed",
      }),
      false,
      "Must fail closed when table mismatches fdr_assignments"
    );
  });

  // =========================================================================
  // TEST 2: NON-CONFLICT DATABASE FAILURES (P1001, FOREIGN KEY, UNREACHABLE)
  // =========================================================================

  it("3.3: isActiveAssignmentConflict rejects database connection failure P1001", () => {
    const connectionErr = {
      code: "P1001",
      message: "Can't reach database server at db.djpyafebswcydvexdqzc.supabase.co:5432",
    };

    assert.strictEqual(
      isActiveAssignmentConflict(connectionErr),
      false,
      "Must return false for connection error P1001"
    );
  });

  it("3.4: isActiveAssignmentConflict rejects foreign key violation P2003", () => {
    const foreignKeyErr = {
      code: "P2003",
      meta: {
        field_name: "fdrId",
      },
      message: "Foreign key constraint failed on the field: `fdrId`",
    };

    assert.strictEqual(
      isActiveAssignmentConflict(foreignKeyErr),
      false,
      "Must return false for foreign key failure P2003"
    );
  });

  it("3.5: isActiveAssignmentConflict safely handles non-object, null, and generic errors", () => {
    assert.strictEqual(isActiveAssignmentConflict(null), false);
    assert.strictEqual(isActiveAssignmentConflict(undefined), false);
    assert.strictEqual(isActiveAssignmentConflict("String error"), false);
    assert.strictEqual(isActiveAssignmentConflict(new Error("Generic error")), false);
  });

  // =========================================================================
  // TEST 3: HTTP STATUS CODE MAPPING IN ASSIGNMENTS API ROUTE
  // =========================================================================

  it("3.6: Assignments route source maps AssignmentConflictError specifically to HTTP 409", () => {
    const routePath = path.resolve(
      process.cwd(),
      "src/app/api/fdr/[fdrId]/assignments/route.ts"
    );
    const routeSource = fs.readFileSync(routePath, "utf-8");

    assert.strictEqual(
      routeSource.includes("error instanceof AssignmentConflictError"),
      true,
      "Route must check error instanceof AssignmentConflictError"
    );
    assert.strictEqual(
      routeSource.includes('{ status: 409 }'),
      true,
      "Route must return status: 409 for concurrency conflict"
    );
    assert.strictEqual(
      routeSource.includes('"ASSIGNMENT_CONFLICT"'),
      true,
      "Route must return stable code 'ASSIGNMENT_CONFLICT'"
    );
  });

  it("3.7: Assignments route preserves HTTP 503 for database outages and HTTP 404 for missing FDR", () => {
    const routePath = path.resolve(
      process.cwd(),
      "src/app/api/fdr/[fdrId]/assignments/route.ts"
    );
    const routeSource = fs.readFileSync(routePath, "utf-8");

    assert.strictEqual(
      routeSource.includes("error instanceof DatabaseUnavailableError"),
      true,
      "Route must catch DatabaseUnavailableError"
    );
    assert.strictEqual(
      routeSource.includes('{ status: 503 }'),
      true,
      "Route must return HTTP 503 for database outages"
    );
    assert.strictEqual(
      routeSource.includes("error instanceof DocumentNotFoundError"),
      true,
      "Route must catch DocumentNotFoundError"
    );
    assert.strictEqual(
      routeSource.includes('{ status: 404 }'),
      true,
      "Route must return HTTP 404 for missing FDR"
    );
  });

  // =========================================================================
  // TEST 4: LIFECYCLE SERVICE TRANSACTION & ATOMICITY INSPECTION
  // =========================================================================

  it("3.8: lifecycleService throws AssignmentConflictError without marking database unreachable", () => {
    const servicePath = path.resolve(
      process.cwd(),
      "src/lib/fdr/lifecycleService.ts"
    );
    const serviceSource = fs.readFileSync(servicePath, "utf-8");

    // Must check isActiveAssignmentConflict BEFORE calling markDatabaseUnreachable
    const conflictIdx = serviceSource.indexOf("if (isActiveAssignmentConflict(err))");
    const unreachableIdx = serviceSource.indexOf("markDatabaseUnreachable()", conflictIdx);

    assert.ok(conflictIdx > 0, "lifecycleService must include isActiveAssignmentConflict check");
    assert.ok(
      unreachableIdx > conflictIdx,
      "Conflict check must occur before markDatabaseUnreachable() so conflicts do not take DB offline"
    );
  });

  it("3.9: lifecycleService executes supersession, new assignment, and audit log in same tx", () => {
    const servicePath = path.resolve(
      process.cwd(),
      "src/lib/fdr/lifecycleService.ts"
    );
    const serviceSource = fs.readFileSync(servicePath, "utf-8");

    // All must use tx
    assert.strictEqual(
      serviceSource.includes("await tx.fdrAssignment.updateMany"),
      true,
      "Previous assignment supersession must use tx"
    );
    assert.strictEqual(
      serviceSource.includes("await tx.fdrAssignment.create"),
      true,
      "New assignment creation must use tx"
    );
    assert.strictEqual(
      serviceSource.includes("await tx.fdrAuditLog.create"),
      true,
      "Audit log creation must use tx"
    );
  });
});
