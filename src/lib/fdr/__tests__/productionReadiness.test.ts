import { describe, it } from "node:test";
import assert from "node:assert";
import { evaluateProductionReadiness } from "../../readiness/productionReadiness.ts";

describe("Phase 09F — Production Readiness Guard", () => {
  it("F.1: Fails closed in production if AUTH_SECRET, DATABASE_URL, or demo-mode guard is invalid", async () => {
    const failed = await evaluateProductionReadiness({
      env: {
        NODE_ENV: "production",
        DATABASE_URL: "",
        AUTH_SECRET: "too-short",
        ENABLE_SYNTHETIC_DEMO_MODE: "true",
        FDR_STORAGE_PROVIDER: "local",
        ML_ALLOW_NON_COMMERCIAL_RESEARCH: "true",
      },
      effectiveProductionCsp: "default-src 'self'; script-src 'self' 'unsafe-eval' 'unsafe-inline'",
    });

    assert.strictEqual(failed.readyWithExternalRestrictions, false);
    assert.ok(failed.blockers.some((b) => b.startsWith("DATABASE_URL:")));
    assert.ok(failed.blockers.some((b) => b.startsWith("SESSION_SIGNING_SECRET:")));
    assert.ok(failed.blockers.some((b) => b.startsWith("PRIVATE_STORAGE_CREDENTIALS:")));
    assert.ok(failed.blockers.some((b) => b.startsWith("SYNTHETIC_DEMO_DISABLED:")));
    assert.ok(failed.blockers.some((b) => b.startsWith("CONTENT_SECURITY_POLICY:")));
    assert.ok(failed.blockers.some((b) => b.startsWith("ML_LICENSE_GOVERNANCE:")));
  });

  it("F.2: Accepts valid production secrets/storage/CSP while truthfully flagging external bank & WORM audit restrictions", async () => {
    const report = await evaluateProductionReadiness({
      env: {
        NODE_ENV: "production",
        DATABASE_URL: "postgresql://postgres:placeholder@db.example.invalid:5432/postgres",
        FDR_AUTH_SECRET: "a".repeat(48),
        FDR_STORAGE_PROVIDER: "supabase",
        SUPABASE_URL: "https://example.supabase.co",
        SUPABASE_SERVICE_ROLE_KEY: "service-role-placeholder",
        ENABLE_SYNTHETIC_DEMO_MODE: "false",
      },
      effectiveProductionCsp: "default-src 'self'; script-src 'self' 'nonce-abcdef123456'; frame-ancestors 'none'",
      probeDatabase: async () => ({ reachable: true, migrationsSynchronized: true }),
      probeStorage: async () => ({ available: true, privateBucketsOnly: true }),
    });

    assert.strictEqual(report.blockers.length, 0);
    assert.strictEqual(report.readyWithExternalRestrictions, true);
    assert.strictEqual(report.readyForFullProduction, false);
    assert.ok(report.externalRestrictions.some((r) => r.startsWith("EXTERNAL_BANK_GATEWAY:")));
    assert.ok(report.externalRestrictions.some((r) => r.startsWith("EXTERNAL_AUDIT_WORM_SHIPPING:")));
  });
});
