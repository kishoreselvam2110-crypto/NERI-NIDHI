import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import {
  DatabaseIsolationError,
  parseDatabaseTarget,
  rethrowNonSkippablePrismaFailure,
  validateTestDatabaseTarget,
} from "../../testConfig/databaseIsolation.ts";

describe("Phase 08 — Test Database Isolation & Security Guard", () => {
  it("1. Parses PostgreSQL target identity without leaking credentials", () => {
    const target = parseDatabaseTarget(
      "postgresql://postgres:secret@db.testref.supabase.co:5432/postgres?sslmode=require&schema=custom_schema"
    );
    assert.strictEqual(target.hostname, "db.testref.supabase.co");
    assert.strictEqual(target.port, "5432");
    assert.strictEqual(target.database, "postgres");
    assert.strictEqual(target.schema, "custom_schema");
    assert.strictEqual(target.isSupabaseHost, true);
    assert.strictEqual(target.isLocalHost, false);
  });

  it("2. Rejects shared Supabase URL inside UNIT, MOCKED_SERVICE, and LOCAL_POSTGRES tiers", () => {
    const fakeEnvPath = path.resolve(process.cwd(), ".env");
    const sharedHostUrl = fs.existsSync(fakeEnvPath)
      ? (() => {
          const m = fs
            .readFileSync(fakeEnvPath, "utf8")
            .match(/^\s*DATABASE_URL\s*=\s*(.+)$/m);
          return m ? m[1].trim().replace(/^["']|["']$/g, "") : "postgresql://postgres:pw@db.shared.supabase.co:5432/postgres";
        })()
      : "postgresql://postgres:pw@db.shared.supabase.co:5432/postgres";

    for (const tier of ["UNIT", "MOCKED_SERVICE", "LOCAL_POSTGRES"] as const) {
      assert.throws(
        () => validateTestDatabaseTarget(sharedHostUrl, { tier }),
        (err: unknown) => err instanceof DatabaseIsolationError
      );
    }

    assert.throws(
      () =>
        validateTestDatabaseTarget(sharedHostUrl, {
          tier: "SUPABASE_INTEGRATION",
          allowDestructiveSetup: true,
        }),
      (err: unknown) => err instanceof DatabaseIsolationError
    );
  });

  it("3. Permits isolated disposable localhost database for LOCAL_POSTGRES tier", () => {
    const localTarget = validateTestDatabaseTarget(
      "postgresql://fdr_test:pw@127.0.0.1:5434/fdr_phase26_test?schema=public",
      { tier: "LOCAL_POSTGRES", allowDestructiveSetup: true }
    );
    assert.strictEqual(localTarget.isLocalHost, true);
    assert.strictEqual(localTarget.isSupabaseHost, false);
    assert.strictEqual(localTarget.database, "fdr_phase26_test");
  });

  it("4. Rejects SUPABASE_INTEGRATION without explicit RUN_SUPABASE_INTEGRATION_TESTS=true opt-in", () => {
    const prev = process.env.RUN_SUPABASE_INTEGRATION_TESTS;
    delete process.env.RUN_SUPABASE_INTEGRATION_TESTS;
    try {
      assert.throws(
        () =>
          validateTestDatabaseTarget(
            "postgresql://postgres:pw@db.separatetest.supabase.co:5432/postgres",
            { tier: "SUPABASE_INTEGRATION", allowDestructiveSetup: false }
          ),
        (err: unknown) =>
          err instanceof DatabaseIsolationError &&
          err.code === "SUPABASE_INTEGRATION_NOT_OPTED_IN"
      );
    } finally {
      if (prev !== undefined) process.env.RUN_SUPABASE_INTEGRATION_TESTS = prev;
    }
  });

  it("5. Never swallows Prisma failures inside rethrowNonSkippablePrismaFailure", () => {
    assert.throws(
      () =>
        rethrowNonSkippablePrismaFailure(
          new Error("P1001: Can't reach database server"),
          "pipelineValidation"
        ),
      /Prisma operation failed \(not swallowed\)/
    );
  });
});
