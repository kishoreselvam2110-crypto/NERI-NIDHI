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

  it("3.1: isActiveAssignmentConflict recognizes valid legacy structured meta.target shapes with assignment context", () => {
    const targetArrayFdrId = {
      code: "P2002",
      meta: {
        target: ["fdrId"],
        modelName: "FdrAssignment",
      },
      message: "Unique constraint failed",
    };

    const targetStringIndex = {
      code: "P2002",
      meta: {
        target: "fdr_assignments_fdrId_active_unique_idx",
        modelName: "FdrAssignment",
      },
      message: "Unique constraint failed",
    };

    const targetArrayIndex = {
      code: "P2002",
      meta: {
        target: ["fdr_assignments_fdrId_active_unique_idx"],
        modelName: "FdrAssignment",
      },
      message: "Unique constraint failed",
    };

    assert.strictEqual(
      isActiveAssignmentConflict(targetArrayFdrId),
      true,
      "Must return true for legacy Prisma P2002 meta.target=['fdrId'] on FdrAssignment"
    );
    assert.strictEqual(
      isActiveAssignmentConflict(targetStringIndex),
      true,
      "Must return true for legacy Prisma P2002 meta.target matching exact unique index on FdrAssignment"
    );
    assert.strictEqual(
      isActiveAssignmentConflict(targetArrayIndex),
      true,
      "Must return true for legacy Prisma P2002 meta.target array matching exact unique index on FdrAssignment"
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

    const adapterIndexStandaloneErr = {
      code: "P2002",
      meta: {
        driverAdapterError: {
          name: "DriverAdapterError",
          cause: {
            kind: "UniqueConstraintViolation",
            constraint: {
              index: '"fdr_assignments_fdrId_active_unique_idx"',
            },
          },
        },
      },
      message: "Unique constraint failed",
    };

    const adapterQuotedFieldsWithModelErr = {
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
          },
        },
      },
      message: "Unique constraint failed",
    };

    const adapterFieldsWithTableErr = {
      code: "P2002",
      meta: {
        driverAdapterError: {
          name: "DriverAdapterError",
          cause: {
            kind: "UniqueConstraintViolation",
            originalCode: "23505",
            constraint: {
              fields: ["fdrId"],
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
      isActiveAssignmentConflict(adapterIndexStandaloneErr),
      true,
      "Must recognize exact adapter constraint.index even without modelName/table"
    );
    assert.strictEqual(
      isActiveAssignmentConflict(adapterQuotedFieldsWithModelErr),
      true,
      "Must normalize quoted field names in driverAdapterError.cause.constraint.fields with modelName context"
    );
    assert.strictEqual(
      isActiveAssignmentConflict(adapterFieldsWithTableErr),
      true,
      "Must recognize constraint.fields=['fdrId'] with fdr_assignments table context"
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
    const assignmentPkLegacyErr = {
      code: "P2002",
      meta: {
        modelName: "FdrAssignment",
        target: ["id"],
      },
      message: "Unique constraint failed on the fields: (`id`)",
    };

    // Other unique indexes on FdrAssignment
    const assignmentOtherIndexErr = {
      code: "P2002",
      meta: {
        modelName: "FdrAssignment",
        driverAdapterError: {
          cause: {
            kind: "UniqueConstraintViolation",
            constraint: { index: "fdr_assignments_reviewer_active_unique_idx" },
            table: "fdr_assignments",
          },
        },
      },
      message: "Unique constraint failed",
    };
    const assignmentCompositeFieldsErr = {
      code: "P2002",
      meta: {
        modelName: "FdrAssignment",
        driverAdapterError: {
          cause: {
            kind: "UniqueConstraintViolation",
            constraint: { fields: ["fdrId", "reviewerId"] },
            table: "fdr_assignments",
          },
        },
      },
      message: "Unique constraint failed",
    };
    const assignmentCompositeTargetErr = {
      code: "P2002",
      meta: {
        modelName: "FdrAssignment",
        target: ["fdrId", "reviewerId"],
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

    // P2002 on user email (legacy & adapter shapes)
    const userEmailErr = {
      code: "P2002",
      meta: {
        target: ["email"],
        modelName: "User",
      },
      message: "Unique constraint failed on the fields: (`email`)",
    };
    const userEmailAdapterErr = {
      code: "P2002",
      meta: {
        modelName: "User",
        driverAdapterError: {
          cause: {
            kind: "UniqueConstraintViolation",
            constraint: { index: "users_email_key" },
            table: "users",
          },
        },
      },
      message: "Unique constraint failed",
    };

    assert.strictEqual(
      isActiveAssignmentConflict(assignmentPkIndexErr),
      false,
      "Must reject FdrAssignment fdr_assignments_pkey index collision"
    );
    assert.strictEqual(
      isActiveAssignmentConflict(assignmentPkFieldsErr),
      false,
      "Must reject FdrAssignment.id primary key adapter field collision"
    );
    assert.strictEqual(
      isActiveAssignmentConflict(assignmentPkLegacyErr),
      false,
      "Must reject FdrAssignment.id legacy primary key target collision"
    );
    assert.strictEqual(
      isActiveAssignmentConflict(assignmentOtherIndexErr),
      false,
      "Must reject other unique index names on FdrAssignment"
    );
    assert.strictEqual(
      isActiveAssignmentConflict(assignmentCompositeFieldsErr),
      false,
      "Must reject composite multi-column adapter fields on FdrAssignment"
    );
    assert.strictEqual(
      isActiveAssignmentConflict(assignmentCompositeTargetErr),
      false,
      "Must reject composite multi-column legacy meta.target on FdrAssignment"
    );
    assert.strictEqual(
      isActiveAssignmentConflict(storageKeyErr),
      false,
      "Must return false for P2002 on FdrStorageCleanupJob.storageKey"
    );
    assert.strictEqual(
      isActiveAssignmentConflict(storageKeyAdapterErr),
      false,
      "Must return false for Prisma 7 adapter P2002 on FdrStorageCleanupJob.storageKey"
    );
    assert.strictEqual(
      isActiveAssignmentConflict(userEmailErr),
      false,
      "Must return false for P2002 on User.email"
    );
    assert.strictEqual(
      isActiveAssignmentConflict(userEmailAdapterErr),
      false,
      "Must return false for Prisma 7 adapter P2002 on User.email"
    );
  });

  it("3.2b: isActiveAssignmentConflict fails closed on missing, ambiguous, or malformed adapter metadata", () => {
    assert.strictEqual(
      isActiveAssignmentConflict({ code: "P2002" }),
      false,
      "Must fail closed when meta is completely absent"
    );
    assert.strictEqual(
      isActiveAssignmentConflict({
        code: "P2002",
        meta: { modelName: "FdrAssignment" },
      }),
      false,
      "Must fail closed when only modelName is present without constraint metadata"
    );
    assert.strictEqual(
      isActiveAssignmentConflict({
        code: "P2002",
        meta: { driverAdapterError: { cause: { table: "fdr_assignments" } } },
      }),
      false,
      "Must fail closed when only table is present without constraint metadata"
    );
    assert.strictEqual(
      isActiveAssignmentConflict({
        code: "P2002",
        meta: { driverAdapterError: { cause: { constraint: { fields: ["fdrId"] } } } },
      }),
      false,
      "Must fail closed when adapter constraint.fields lacks structured FdrAssignment/table context"
    );
    assert.strictEqual(
      isActiveAssignmentConflict({
        code: "P2002",
        meta: { target: ["fdrId"] },
      }),
      false,
      "Must fail closed when legacy meta.target=['fdrId'] lacks structured FdrAssignment/table context"
    );
    assert.strictEqual(
      isActiveAssignmentConflict({
        code: "P2002",
        meta: { target: "fdr_assignments_fdrId_active_unique_idx" },
      }),
      false,
      "Must fail closed when legacy meta.target lacks structured assignment context"
    );
    assert.strictEqual(
      isActiveAssignmentConflict({
        code: "P2002",
        meta: { modelName: "FdrAssignment", driverAdapterError: null },
        message: "Unique constraint failed",
      }),
      false,
      "Must fail closed when driverAdapterError is null"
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
        meta: { modelName: "FdrAssignment", driverAdapterError: { cause: { constraint: { foreignKey: {} } } } },
      }),
      false,
      "Must fail closed when adapter constraint is foreignKey"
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
    assert.strictEqual(
      isActiveAssignmentConflict({
        code: "P2002",
        meta: {
          modelName: "User",
          driverAdapterError: {
            cause: { constraint: { index: "fdr_assignments_fdrId_active_unique_idx" } },
          },
        },
      }),
      false,
      "Must fail closed when modelName contradicts active assignment index"
    );
    assert.strictEqual(
      isActiveAssignmentConflict({
        code: "P2002",
        meta: {
          modelName: "FdrAssignment",
          driverAdapterError: {
            cause: {
              table: "users",
              constraint: { index: "fdr_assignments_fdrId_active_unique_idx" },
            },
          },
        },
      }),
      false,
      "Must fail closed when table contradicts active assignment index"
    );
    assert.strictEqual(
      isActiveAssignmentConflict({
        code: "P2002",
        meta: {
          modelName: "FdrAssignment",
          driverAdapterError: {
            cause: {
              kind: "ForeignKeyConstraintViolation",
              table: "fdr_assignments",
              constraint: { index: "fdr_assignments_fdrId_active_unique_idx" },
            },
          },
        },
      }),
      false,
      "Must fail closed when adapter cause.kind is contradictory"
    );
    assert.strictEqual(
      isActiveAssignmentConflict({
        code: "P2002",
        meta: {
          modelName: "FdrAssignment",
          driverAdapterError: {
            cause: {
              table: "fdr_assignments",
              constraint: { index: "fdr_assignments_fdrId_active_unique_idx", fields: ["id"] },
            },
          },
        },
      }),
      false,
      "Must fail closed when adapter index and fields contradict each other"
    );
    assert.strictEqual(
      isActiveAssignmentConflict({
        code: "P2002",
        meta: {
          modelName: "FdrAssignment",
          target: ["id"],
          driverAdapterError: {
            cause: {
              table: "fdr_assignments",
              constraint: { index: "fdr_assignments_fdrId_active_unique_idx" },
            },
          },
        },
      }),
      false,
      "Must fail closed when legacy target contradicts adapter index"
    );
    assert.strictEqual(
      isActiveAssignmentConflict({
        code: "P2002",
        meta: {
          modelName: "FdrAssignment",
          target: "prefix_fdr_assignments_fdrId_active_unique_idx",
        },
      }),
      false,
      "Must reject substring-only non-exact meta.target string"
    );
  });

  it("3.2c: isActiveAssignmentConflict never classifies errors from message text alone", () => {
    assert.strictEqual(
      isActiveAssignmentConflict({
        code: "P2002",
        message: "Unique constraint failed on fdr_assignments_fdrId_active_unique_idx",
      }),
      false,
      "Must reject message mentioning fdr_assignments_fdrId_active_unique_idx without structured metadata"
    );
    assert.strictEqual(
      isActiveAssignmentConflict({
        code: "P2002",
        meta: {},
        message:
          'Unique constraint failed on table fdr_assignments ("fdr_assignments_fdrId_active_unique_idx")',
      }),
      false,
      "Must reject empty meta even when message names fdr_assignments and active index"
    );
    assert.strictEqual(
      isActiveAssignmentConflict({
        code: "P2002",
        meta: { modelName: "FdrAssignment" },
        message:
          "Unique constraint failed on the constraint: fdr_assignments_fdrId_active_unique_idx / FdrAssignment_fdrId_active_unique",
      }),
      false,
      "Must reject modelName without structured constraint/target even when message mentions index name"
    );
    assert.strictEqual(
      isActiveAssignmentConflict({
        code: "P2002",
        meta: {
          modelName: "FdrAssignment",
          driverAdapterError: {
            cause: {
              table: "fdr_assignments",
              originalMessage:
                'duplicate key value violates unique constraint "fdr_assignments_fdrId_active_unique_idx"',
            },
          },
        },
        message:
          'duplicate key value violates unique constraint "fdr_assignments_fdrId_active_unique_idx"',
      }),
      false,
      "Must reject originalMessage / message when structured constraint.index/fields and target are absent"
    );
    assert.strictEqual(
      isActiveAssignmentConflict({
        code: "P2002",
        meta: {
          target: ["fdrId"],
        },
        message:
          "Unique constraint failed on FdrAssignment (fdr_assignments_fdrId_active_unique_idx)",
      }),
      false,
      "Must reject meta.target=['fdrId'] when assignment context exists only in message text"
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
      serviceSource.includes("await tx.fdrAuditLog.create") ||
        serviceSource.includes("await recordFdrAuditLogTx(tx,"),
      true,
      "Audit log creation must use tx"
    );
  });
});
