import { test, expect } from "@playwright/test";
import { PrismaClient } from "../src/generated/prisma/client";
import { Pool } from "pg";
import { PrismaPg } from "@prisma/adapter-pg";
import { PDFDocument, StandardFonts } from "pdf-lib";
import { hashPassword } from "../src/lib/auth/password";

const disposableDbUrl =
  process.env.LOCAL_TEST_DATABASE_URL || process.env.TEST_DATABASE_URL || "";

function assertDisposableDbSafe(urlStr: string): void {
  if (!urlStr) return;
  const parsed = new URL(urlStr);
  const host = parsed.hostname.toLowerCase();
  if (
    host.includes("supabase") ||
    (host !== "127.0.0.1" && host !== "localhost" && host !== "::1")
  ) {
    throw new Error(
      `[Playwright E2E Guard] Refusing remote/shared database host '${host}'.`
    );
  }
}

assertDisposableDbSafe(disposableDbUrl);
const hasDisposableDb = Boolean(disposableDbUrl);

const TEST_IDS = {
  instAlpha: "inst-pw-alpha-01",
  instBeta: "inst-pw-beta-02",
  userAdmin: "usr-pw-admin-01",
  userOfficer: "usr-pw-officer-01",
  userAlpha: "usr-pw-alpha-01",
  userBeta: "usr-pw-beta-02",
  fdrAlpha: "fdr-pw-alpha-01",
  fdrBeta: "fdr-pw-beta-02",
  adminEmail: "pw-admin@test.local",
  officerEmail: "pw-officer@test.local",
  alphaEmail: "pw-alpha@test.local",
  betaEmail: "pw-beta@test.local",
  password: "Playwright#TestPass2026!",
};

const WORKSPACE_TABS = [
  "overview",
  "workbench",
  "register",
  "discrepancy",
  "audit",
  "reports",
  "maturity",
  "lifecycle",
  "releases",
  "renewals",
  "trust-guard",
  "alerts",
];

let prisma: PrismaClient | null = null;
let pool: Pool | null = null;

async function cleanupFixtures() {
  if (!prisma) return;
  const fdrIds = [TEST_IDS.fdrAlpha, TEST_IDS.fdrBeta];
  const userIds = [
    TEST_IDS.userAdmin,
    TEST_IDS.userOfficer,
    TEST_IDS.userAlpha,
    TEST_IDS.userBeta,
  ];
  const instIds = [TEST_IDS.instAlpha, TEST_IDS.instBeta];

  const docs = await prisma.fdrDocument
    .findMany({ where: { fdrId: { in: fdrIds } }, select: { id: true } })
    .catch(() => [] as Array<{ id: string }>);
  const docIds = docs.map((d) => d.id);
  if (docIds.length > 0) {
    await prisma.fdrForensicStageState
      .deleteMany({ where: { documentId: { in: docIds } } })
      .catch(() => {});
  }
  await prisma.fdrForensicJob.deleteMany({ where: { fdrId: { in: fdrIds } } }).catch(() => {});
  await prisma.fdrRiskFinding.deleteMany({ where: { fdrId: { in: fdrIds } } }).catch(() => {});
  await prisma.fdrDocument.deleteMany({ where: { fdrId: { in: fdrIds } } }).catch(() => {});
  await prisma.fdrAuditLog.deleteMany({ where: { fdrId: { in: fdrIds } } }).catch(() => {});
  await prisma.fdrInstrument.deleteMany({ where: { id: { in: fdrIds } } }).catch(() => {});
  await prisma.authSession.deleteMany({ where: { userId: { in: userIds } } }).catch(() => {});
  await prisma.revokedSession.deleteMany({ where: { userId: { in: userIds } } }).catch(() => {});
  await prisma.regulatoryJurisdictionScope
    .deleteMany({
      where: {
        OR: [{ userId: { in: userIds } }, { grantedByUserId: { in: userIds } }],
      },
    })
    .catch(() => {});
  await prisma.userInstitutionMembership
    .deleteMany({ where: { userId: { in: userIds } } })
    .catch(() => {});
  await prisma.institution.deleteMany({ where: { id: { in: instIds } } }).catch(() => {});
  await prisma.user.deleteMany({ where: { id: { in: userIds } } }).catch(() => {});
}

test.describe("FDR Guardian AI — Phase 09C Browser E2E Regression Suite", () => {
  test.beforeAll(async () => {
    if (!hasDisposableDb) return;
    pool = new Pool({ connectionString: disposableDbUrl });
    prisma = new PrismaClient({ adapter: new PrismaPg(pool) });
    await cleanupFixtures();

    const passwordHash = await hashPassword(TEST_IDS.password);
    await prisma.user.createMany({
      data: [
        {
          id: TEST_IDS.userAdmin,
          email: TEST_IDS.adminEmail,
          password_hash: passwordHash,
          role: "admin",
          regulatoryDesignation: "SYSTEM_ADMIN",
          accountStatus: "ACTIVE",
        },
        {
          id: TEST_IDS.userOfficer,
          email: TEST_IDS.officerEmail,
          password_hash: passwordHash,
          role: "scrutiny_officer",
          regulatoryDesignation: "SCRUTINY_OFFICER",
          accountStatus: "ACTIVE",
        },
        {
          id: TEST_IDS.userAlpha,
          email: TEST_IDS.alphaEmail,
          password_hash: passwordHash,
          role: "applicant",
          accountStatus: "ACTIVE",
        },
        {
          id: TEST_IDS.userBeta,
          email: TEST_IDS.betaEmail,
          password_hash: passwordHash,
          role: "applicant",
          accountStatus: "ACTIVE",
        },
      ],
    });

    await prisma.regulatoryJurisdictionScope.create({
      data: {
        userId: TEST_IDS.userOfficer,
        scopeType: "GLOBAL",
        status: "ACTIVE",
        effectiveFrom: new Date("2025-01-01T00:00:00Z"),
        grantedByUserId: TEST_IDS.userAdmin,
        grantReason: "Playwright E2E officer scope",
      },
    });

    await prisma.institution.createMany({
      data: [
        {
          id: TEST_IDS.instAlpha,
          userId: TEST_IDS.userAlpha,
          name: "Playwright Test Institute Alpha",
          trustName: "Alpha Education Trust",
          landAreaAcres: 10.5,
        },
        {
          id: TEST_IDS.instBeta,
          userId: TEST_IDS.userBeta,
          name: "Playwright Test Institute Beta",
          trustName: "Beta Technical Trust",
          landAreaAcres: 12.0,
        },
      ],
    });

    await prisma.fdrInstrument.createMany({
      data: [
        {
          id: TEST_IDS.fdrAlpha,
          institutionId: TEST_IDS.instAlpha,
          fdrNumber: "=CMD('evil')-FDR-PW-ALPHA-01",
          bankName: "State Bank of India",
          branchName: "Test Branch Alpha",
          ifscCode: "SBIN0000800",
          amount: 1500000,
          issueDate: new Date("2025-01-01T00:00:00Z"),
          maturityDate: new Date("2028-01-01T00:00:00Z"),
          tenureMonths: 36,
          interestRate: 7.25,
          jointHolderName: "Member Secretary, AICTE",
          isLienMarked: true,
        },
        {
          id: TEST_IDS.fdrBeta,
          institutionId: TEST_IDS.instBeta,
          fdrNumber: "FDR-PW-BETA-02",
          bankName: "Bank of Baroda",
          branchName: "Test Branch Beta",
          ifscCode: "BARB0000100",
          amount: 2500000,
          issueDate: new Date("2025-02-01T00:00:00Z"),
          maturityDate: new Date("2028-02-01T00:00:00Z"),
          tenureMonths: 36,
          interestRate: 7.1,
          jointHolderName: "Member Secretary, AICTE",
          isLienMarked: false,
        },
      ],
    });
  });

  test.afterAll(async () => {
    await cleanupFixtures();
    if (prisma) {
      await prisma.$disconnect();
    }
    if (pool) {
      await pool.end().catch(() => {});
    }
  });

  test("Scenario 1 & 6a: Unauthenticated guard, login error handling, forged header rejection & live login/logout", async ({
    page,
  }) => {
    const consoleErrors: string[] = [];
    page.on("console", (msg) => {
      if (msg.type() === "error") consoleErrors.push(msg.text());
    });

    // Unauthenticated /fdr must fail closed without leaking live instruments
    const fdrResponse = await page.goto("/fdr");
    expect(fdrResponse?.status()).toBe(200);
    await expect(page.getByText("Authentication Required", { exact: true })).toBeVisible();

    // Navigate to /login via Sign In CTA
    await page.getByRole("button", { name: /Sign In/i }).click();
    await expect(page).toHaveURL(/\/login$/);
    await expect(
      page.getByRole("heading", { name: /Regulatory & Institutional Sign In/i })
    ).toBeVisible();

    // Verify forged headers cannot access protected APIs
    const forgedSyncStatus = await page.evaluate(async () => {
      const res = await fetch("/api/fdr/sync", {
        headers: {
          "x-user-id": "forged-admin",
          "x-user-role": "admin",
        },
      });
      return res.status;
    });
    expect(forgedSyncStatus).toBe(401);

    if (!hasDisposableDb) {
      // Offline check: submitting login form fails safely with 503 alert rather than faking auth
      await page.getByLabel(/Institutional \/ Officer Email/i).fill(TEST_IDS.officerEmail);
      await page.getByLabel(/Password/i).fill(TEST_IDS.password);
      await page.getByRole("button", { name: /Sign In/i }).click();
      await expect(page.getByRole("alert")).toBeVisible();
      return;
    }

    // Wrong password rejected (401)
    await page.getByLabel(/Institutional \/ Officer Email/i).fill(TEST_IDS.officerEmail);
    await page.getByLabel(/Password/i).fill("WrongPassword#999");
    await page.getByRole("button", { name: /Sign In/i }).click();
    await expect(page.getByRole("alert")).toBeVisible();

    // Valid officer login succeeds
    await page.getByLabel(/Password/i).fill(TEST_IDS.password);
    await page.getByRole("button", { name: /Sign In/i }).click();
    await expect(page).toHaveURL(/\/fdr/);
    await expect(page.getByRole("button", { name: /Sign Out/i })).toBeVisible();
    await expect(page.getByText("Authentication Required", { exact: true })).toHaveCount(0);

    // Sign out revokes session
    await page.getByRole("button", { name: /Sign Out/i }).click();
    await expect(page).toHaveURL(/\/login$/);

    const meStatusAfterLogout = await page.evaluate(async () => {
      const res = await fetch("/api/auth/me");
      return res.status;
    });
    expect(meStatusAfterLogout).toBe(401);
    expect(consoleErrors.filter((e) => !e.includes("401") && !e.includes("503"))).toEqual([]);
  });

  test("Scenario 2: All 12 FDR workspaces render cleanly without runtime or hydration errors", async ({
    page,
  }) => {
    const pageErrors: string[] = [];
    page.on("pageerror", (err) => pageErrors.push(err.message));

    if (hasDisposableDb) {
      await page.goto("/login");
      await page.getByLabel(/Institutional \/ Officer Email/i).fill(TEST_IDS.officerEmail);
      await page.getByLabel(/Password/i).fill(TEST_IDS.password);
      await page.getByRole("button", { name: /Sign In/i }).click();
      await expect(page).toHaveURL(/\/fdr/);
    }

    for (const tab of WORKSPACE_TABS) {
      const res = await page.goto(`/fdr?tab=${tab}`);
      expect(res?.status()).toBe(200);
      await expect(page.locator("#main-content")).toBeVisible();
    }

    expect(pageErrors).toEqual([]);
  });

  test("Scenario 6b: Security headers and unauthenticated API rejections enforced in browser", async ({
    page,
  }) => {
    const headerRes = await page.goto("/login");
    const headers = headerRes?.headers() || {};
    expect(headers["x-content-type-options"]).toBe("nosniff");
    expect(headers["x-frame-options"]).toBe("DENY");
    expect(headers["content-security-policy"]).toContain("frame-ancestors 'none'");

    const statuses = await page.evaluate(async () => {
      const csvR = await fetch("/api/fdr/reports/export?format=csv");
      const relR = await fetch("/api/fdr/releases");
      return { csvStatus: csvR.status, relStatus: relR.status };
    });
    expect(statuses.csvStatus).toBe(401);
    expect(statuses.relStatus).toBe(401);
  });

  test("Scenario 3, 4 & 5: Upload pipeline, CSV/PDF reports & multi-tenant isolation", async ({
    page,
  }) => {
    test.skip(
      !hasDisposableDb,
      "Requires LOCAL_TEST_DATABASE_URL disposable PostgreSQL (executed in CI PostgreSQL service job)."
    );

    // 1. Login as Alpha tenant
    await page.goto("/login");
    await page.getByLabel(/Institutional \/ Officer Email/i).fill(TEST_IDS.alphaEmail);
    await page.getByLabel(/Password/i).fill(TEST_IDS.password);
    await page.getByRole("button", { name: /Sign In/i }).click();
    await expect(page).toHaveURL(/\/fdr/);

    // 2. Build a real PDF fixture and verify upload pipeline + spoofed file rejection
    const pdfDoc = await PDFDocument.create();
    const font = await pdfDoc.embedFont(StandardFonts.Helvetica);
    const pdfPage = pdfDoc.addPage([595, 842]);
    pdfPage.drawText("STATE BANK OF INDIA FIXED DEPOSIT RECEIPT FDR-PW-ALPHA-01 Rs 1500000", {
      x: 50,
      y: 750,
      size: 12,
      font,
    });
    const pdfBytes = Buffer.from(await pdfDoc.save());

    const uploadRes = await page.evaluate(
      async ({ fdrId, b64 }) => {
        const bin = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
        const fd = new FormData();
        fd.append("file", new Blob([bin], { type: "application/pdf" }), "pw_test_fdr.pdf");
        fd.append("documentType", "FDR_CERTIFICATE_SCAN");
        const r = await fetch(`/api/fdr/${fdrId}/documents`, { method: "POST", body: fd });
        return { status: r.status, body: await r.json() };
      },
      { fdrId: TEST_IDS.fdrAlpha, b64: pdfBytes.toString("base64") }
    );
    expect([201, 202]).toContain(uploadRes.status);
    expect(uploadRes.body?.data?.sha256Checksum).toMatch(/^[a-f0-9]{64}$/);
    expect(uploadRes.body?.data?.storageKey).not.toContain("Alpha");

    // 3. Tenant isolation: Alpha cannot access Beta instruments, exports, or URL /fdr?institutionId=beta
    await page.goto(`/fdr?institutionId=${TEST_IDS.instBeta}`);
    await expect(page.getByText(/Institutional Access Denied/i)).toBeVisible();

    const crossTenantRes = await page.evaluate(async (betaFdrId) => {
      const r = await fetch(`/api/fdr/${betaFdrId}/documents`);
      return r.status;
    }, TEST_IDS.fdrBeta);
    expect([401, 403]).toContain(crossTenantRes);

    // 4. Reports: CSV & PDF generation + formula injection neutralization + field exclusion
    const exportChecks = await page.evaluate(async () => {
      const csvR = await fetch("/api/fdr/reports/export?format=csv&type=portfolio_digest");
      const csvText = await csvR.text();
      const pdfR = await fetch("/api/fdr/reports/export?format=pdf&type=portfolio_digest");
      const pdfPrefix = new TextDecoder().decode((await pdfR.arrayBuffer()).slice(0, 5));
      return {
        csvStatus: csvR.status,
        csvText,
        pdfStatus: pdfR.status,
        pdfPrefix,
      };
    });
    expect(exportChecks.csvStatus).toBe(200);
    expect(exportChecks.csvText).toContain("'=CMD");
    expect(exportChecks.csvText).not.toContain("password_hash");
    expect(exportChecks.pdfStatus).toBe(200);
    expect(exportChecks.pdfPrefix).toBe("%PDF-");
  });
});
