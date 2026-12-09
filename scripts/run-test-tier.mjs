#!/usr/bin/env node
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const tier = process.argv[2] || "safe";

const PURE_UNIT_TESTS = [
  "src/lib/__tests__/compliance.test.ts",
  "src/lib/auth/__tests__/authentication.test.ts",
  "src/lib/fdr/__tests__/appShellNavigation.test.ts",
  "src/lib/fdr/__tests__/bankVerificationProvider.test.ts",
  "src/lib/fdr/__tests__/barcodeAnalyzer.test.ts",
  "src/lib/fdr/__tests__/elaAndLayoutAnalyzer.test.ts",
  "src/lib/fdr/__tests__/fdrCalculations.test.ts",
  "src/lib/fdr/__tests__/forensicWorkbench.test.ts",
  "src/lib/fdr/__tests__/liveMotionAndInteractions.test.ts",
  "src/lib/fdr/__tests__/metadataAnalyzer.test.ts",
  "src/lib/fdr/__tests__/middlewareSecurityHeaders.test.ts",
  "src/lib/fdr/__tests__/ocrEngine.test.ts",
  "src/lib/fdr/__tests__/ocrIntelligence.test.ts",
  "src/lib/fdr/__tests__/ocrMultiPagePipeline.test.ts",
  "src/lib/fdr/__tests__/ocrResourceGovernance.test.ts",
  "src/lib/fdr/__tests__/ocrStructureBuilder.test.ts",
  "src/lib/fdr/__tests__/ocrTypes.test.ts",
  "src/lib/fdr/__tests__/pdfIntegrityAnalyzer.test.ts",
  "src/lib/fdr/__tests__/pdfRasterizer.test.ts",
  "src/lib/fdr/__tests__/phase3CommandCenter.test.ts",
  "src/lib/fdr/__tests__/phase3ForensicWorkbench.test.ts",
  "src/lib/fdr/__tests__/phase3MaturityRadar.test.ts",
  "src/lib/fdr/__tests__/sealAndSignatureDetector.test.ts",
  "src/lib/fdr/__tests__/stage1RegistryLienIntegrity.test.ts",
  "src/lib/fdr/__tests__/stage3AssignmentConflict.test.ts",
  "src/lib/fdr/__tests__/stage5MigrationReadiness.test.ts",
  "src/lib/fdr/__tests__/testIsolation.test.ts",
];

const MOCKED_SERVICE_TESTS = [
  "src/lib/fdr/__tests__/commandCenterQaAndReadiness.test.ts",
  "src/lib/fdr/__tests__/documentStorage.test.ts",
  "src/lib/fdr/__tests__/dualStreamConsistency.test.ts",
  "src/lib/fdr/__tests__/e2eForensicPipeline.test.ts",
  "src/lib/fdr/__tests__/fdrIntelligenceViews.test.ts",
  "src/lib/fdr/__tests__/lifecycleConfidenceStatus.test.ts",
  "src/lib/fdr/__tests__/mlScreeningIntegration.test.ts",
  "src/lib/fdr/__tests__/ocrRouteConfidenceStatus.test.ts",
  "src/lib/fdr/__tests__/ocrStageE2Remediation.test.ts",
  "src/lib/fdr/__tests__/phase23Remediation.test.ts",
  "src/lib/fdr/__tests__/pipelineValidation.test.ts",
  "src/lib/fdr/__tests__/reactiveSync.test.ts",
  "src/lib/fdr/__tests__/realDataContainment.test.ts",
  "src/lib/fdr/__tests__/riskEngine.test.ts",
  "src/lib/fdr/__tests__/serviceConfidenceStatus.test.ts",
  "src/lib/fdr/__tests__/stage2StorageRecovery.test.ts",
  "src/lib/fdr/__tests__/stage4HttpIntegration.test.ts",
];

const LOCAL_DB_TESTS = [
  "src/lib/fdr/__tests__/stage2dPostgresRuntime.test.ts",
  "src/lib/fdr/__tests__/supabasePostgresIntegration.test.ts",
  "src/lib/auth/__tests__/productionAuthSecurity.test.ts",
  "src/lib/fdr/__tests__/lifecycleIntegrityAndTransactions.test.ts",
  "src/lib/fdr/__tests__/forensicPipelineReliability.test.ts",
  "src/lib/fdr/__tests__/productionCommandCenter.test.ts",
];

const SUPABASE_INTEGRATION_TESTS = [
  "src/lib/fdr/__tests__/supabasePostgresIntegration.test.ts",
  "src/lib/fdr/__tests__/durablePrivateStorage.test.ts",
  "src/lib/auth/__tests__/productionAuthSecurity.test.ts",
  "src/lib/fdr/__tests__/lifecycleIntegrityAndTransactions.test.ts",
  "src/lib/fdr/__tests__/forensicPipelineReliability.test.ts",
  "src/lib/fdr/__tests__/productionCommandCenter.test.ts",
  "src/lib/fdr/__tests__/e2eForensicPipeline.test.ts",
  "src/lib/fdr/__tests__/pipelineValidation.test.ts",
];

function loadDotEnvInto(targetEnv) {
  const envPath = path.resolve(process.cwd(), ".env");
  if (!fs.existsSync(envPath)) return;
  for (const line of fs.readFileSync(envPath, "utf8").split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eq = trimmed.indexOf("=");
    if (eq <= 0) continue;
    const key = trimmed.slice(0, eq).trim();
    const val = trimmed.slice(eq + 1).trim().replace(/^["']|["']$/g, "");
    if (!targetEnv[key]) {
      targetEnv[key] = val;
    }
  }
}

function runNodeTests(files, extraEnv, { concurrency = 0 } = {}) {
  const args = ["--experimental-strip-types", "--test"];
  if (concurrency > 0) {
    args.push(`--test-concurrency=${concurrency}`);
  }
  args.push(...files);

  const env = { ...process.env, ...extraEnv };
  const result = spawnSync(process.execPath, args, {
    stdio: "inherit",
    env,
  });
  return result.status ?? 1;
}

if (tier === "unit" || tier === "mocked" || tier === "safe") {
  const selected =
    tier === "unit"
      ? PURE_UNIT_TESTS
      : tier === "mocked"
      ? MOCKED_SERVICE_TESTS
      : [...PURE_UNIT_TESTS, ...MOCKED_SERVICE_TESTS];

  // Isolate child process from .env's shared Supabase PostgreSQL & Storage
  const offlineEnv = {
    FDR_TEST_TIER: tier === "unit" ? "UNIT" : "MOCKED_SERVICE",
    DATABASE_URL:
      "postgresql://fdr_offline_unit:isolated@127.0.0.1:59999/fdr_unit_isolated?schema=public",
    FDR_STORAGE_PROVIDER: "local",
    SUPABASE_URL: "",
    SUPABASE_SERVICE_ROLE_KEY: "",
    RUN_SUPABASE_INTEGRATION_TESTS: "false",
  };
  process.exit(
    runNodeTests(selected, offlineEnv, {
      concurrency: tier === "unit" ? 4 : 2,
    })
  );
}

if (tier === "local-db") {
  const localUrl = process.env.LOCAL_TEST_DATABASE_URL || process.env.TEST_DATABASE_URL || "";
  if (!localUrl) {
    console.error(
      "[Test Isolation] Missing LOCAL_TEST_DATABASE_URL (or TEST_DATABASE_URL). Refusing to run destructive local DB tests against .env shared Supabase."
    );
    process.exit(2);
  }
  const parsed = new URL(localUrl);
  if (
    parsed.hostname.toLowerCase().includes("supabase") ||
    (parsed.hostname !== "127.0.0.1" && parsed.hostname !== "localhost" && parsed.hostname !== "::1")
  ) {
    console.error(
      `[Test Isolation] FATAL: local-db tier refuses remote/shared host '${parsed.hostname}'. Configure a disposable localhost PostgreSQL instance.`
    );
    process.exit(2);
  }
  process.exit(
    runNodeTests(
      LOCAL_DB_TESTS,
      {
        FDR_TEST_TIER: "LOCAL_POSTGRES",
        DATABASE_URL: localUrl,
        FDR_PHASE26_DATABASE_URL: localUrl,
        FDR_STORAGE_PROVIDER: "local",
      },
      { concurrency: 1 }
    )
  );
}

if (tier === "supabase") {
  const childEnv = { ...process.env };
  loadDotEnvInto(childEnv);
  if (childEnv.RUN_SUPABASE_INTEGRATION_TESTS !== "true") {
    console.error(
      "[Test Isolation] Dedicated Supabase integration tier requires RUN_SUPABASE_INTEGRATION_TESTS=true (prevents unintentional writes to shared Supabase during normal runs)."
    );
    process.exit(2);
  }
  childEnv.FDR_TEST_TIER = "SUPABASE_INTEGRATION";
  childEnv.FDR_STORAGE_PROVIDER = childEnv.FDR_STORAGE_PROVIDER || "supabase";
  process.exit(runNodeTests(SUPABASE_INTEGRATION_TESTS, childEnv, { concurrency: 1 }));
}

if (tier === "browser") {
  const hasPlaywright =
    fs.existsSync(path.resolve(process.cwd(), "playwright.config.ts")) ||
    fs.existsSync(path.resolve(process.cwd(), "playwright.config.mjs"));
  if (!hasPlaywright) {
    console.error("[Test Tier: browser] Missing playwright.config.ts.");
    process.exit(1);
  }

  const localUrl = process.env.LOCAL_TEST_DATABASE_URL || process.env.TEST_DATABASE_URL || "";
  if (localUrl) {
    const parsed = new URL(localUrl);
    if (
      parsed.hostname.toLowerCase().includes("supabase") ||
      (parsed.hostname !== "127.0.0.1" && parsed.hostname !== "localhost" && parsed.hostname !== "::1")
    ) {
      console.error(
        `[Test Isolation] FATAL: browser E2E refuses shared/remote host '${parsed.hostname}'. Configure disposable localhost PostgreSQL.`
      );
      process.exit(2);
    }
  }

  const npxCmd = process.platform === "win32" ? "npx.cmd" : "npx";
  const result = spawnSync(npxCmd, ["playwright", "test"], {
    stdio: "inherit",
    shell: process.platform === "win32",
    env: {
      ...process.env,
      FDR_TEST_TIER: "BROWSER_E2E",
      FDR_STORAGE_PROVIDER: "local",
      SUPABASE_URL: "",
      SUPABASE_SERVICE_ROLE_KEY: "",
      RUN_SUPABASE_INTEGRATION_TESTS: "false",
    },
  });
  process.exit(result.status ?? 1);
}

console.error(`Unknown test tier '${tier}'. Supported: safe, unit, mocked, local-db, supabase, browser.`);
process.exit(1);
