import { defineConfig, devices } from "@playwright/test";

const port = Number(process.env.E2E_PORT || 3219);
const baseURL = `http://127.0.0.1:${port}`;
const isolatedDbUrl =
  process.env.LOCAL_TEST_DATABASE_URL ||
  process.env.TEST_DATABASE_URL ||
  "postgresql://fdr_offline_unit:isolated@127.0.0.1:59999/fdr_unit_isolated?schema=public";

export default defineConfig({
  testDir: "./e2e",
  timeout: 60_000,
  expect: {
    timeout: 10_000,
  },
  fullyParallel: false,
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  reporter: [["list"], ["html", { open: "never", outputFolder: "playwright-report" }]],
  use: {
    baseURL,
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
  projects: [
    {
      name: "chromium",
      use: {
        ...devices["Desktop Chrome"],
        channel: process.env.CI ? undefined : "chrome",
      },
    },
  ],
  webServer:
    process.env.E2E_SKIP_WEBSERVER === "1"
      ? undefined
      : {
          command: `node ./node_modules/next/dist/bin/next start --port ${port} --hostname 127.0.0.1`,
          url: `${baseURL}/login`,
          reuseExistingServer: false,
          timeout: 90_000,
          env: {
            NODE_ENV: "production",
            DATABASE_URL: isolatedDbUrl,
            FDR_STORAGE_PROVIDER: "local",
            FDR_AUTH_SECRET:
              process.env.FDR_AUTH_SECRET ||
              "playwright-isolated-test-auth-secret-never-used-in-prod-32bytes",
            AUTH_SECRET:
              process.env.AUTH_SECRET ||
              process.env.FDR_AUTH_SECRET ||
              "playwright-isolated-test-auth-secret-never-used-in-prod-32bytes",
            ENABLE_SYNTHETIC_DEMO_MODE: "false",
            ML_SCREENING_ENABLED: "false",
          },
        },
});
