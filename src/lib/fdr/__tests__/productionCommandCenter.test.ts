import { after, beforeEach, describe, it } from "node:test";
import assert from "node:assert";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { register } from "node:module";
import prisma, { markDatabaseReachable, markDatabaseUnreachable } from "../../db.ts";
import { createSignedSessionToken, SESSION_COOKIE_NAME } from "../../auth/session.ts";
import { NAV_ITEMS } from "../../navigation.ts";
import { compileMetricsPayload } from "../calculations.ts";
import {
  buildSyntheticDemoCommandCenterData,
  isSyntheticDemoModeEnabled,
} from "../demoMode.ts";
import {
  buildFdrReportCsv,
  buildFdrReportPdfBuffer,
  MAX_CSV_EXPORT_ROWS,
  sanitizeCsvCell,
} from "../reportExport.ts";
import { DatabaseUnavailableError, getCommandCenterData } from "../service.ts";
import { CONTROLLED_POLLING_DISCLOSURE, type FdrInstrumentDto } from "../types.ts";

// Register Next.js @/ path resolver for direct Route Handler execution
register("../testHarness/loader.mjs", import.meta.url);

const { GET: getSyncHandler, POST: postSyncHandler } = await import("@/app/api/fdr/sync/route");
const { GET: getReportExportHandler } = await import("@/app/api/fdr/reports/export/route");

async function isLiveDatabaseReachable(): Promise<boolean> {
  try {
    await prisma.$queryRaw`SELECT 1`;
    return true;
  } catch {
    return false;
  }
}

describe("Phase 07 — Production Command Center & Operational Dashboard", () => {
  const createdUserIds: string[] = [];
  const createdInstitutionIds: string[] = [];
  const createdFdrIds: string[] = [];
  const createdAlertIds: string[] = [];
  const createdFindingIds: string[] = [];
  const createdAuditLogIds: string[] = [];

  beforeEach(() => {
    markDatabaseReachable();
    delete process.env.ENABLE_SYNTHETIC_DEMO_MODE;
  });

  after(async () => {
    markDatabaseReachable();
    delete process.env.ENABLE_SYNTHETIC_DEMO_MODE;

    if (await isLiveDatabaseReachable()) {
      if (createdAuditLogIds.length > 0) {
        await prisma.fdrAuditLog.deleteMany({ where: { id: { in: createdAuditLogIds } } }).catch(() => {});
      }
      if (createdFindingIds.length > 0) {
        await prisma.fdrRiskFinding.deleteMany({ where: { id: { in: createdFindingIds } } }).catch(() => {});
      }
      if (createdAlertIds.length > 0) {
        await prisma.fdrAlert.deleteMany({ where: { id: { in: createdAlertIds } } }).catch(() => {});
      }
      if (createdFdrIds.length > 0) {
        await prisma.fdrAuditLog.deleteMany({ where: { fdrId: { in: createdFdrIds } } }).catch(() => {});
        await prisma.fdrInstrument.deleteMany({ where: { id: { in: createdFdrIds } } }).catch(() => {});
      }
      if (createdInstitutionIds.length > 0) {
        await prisma.fdrAuditLog.deleteMany({ where: { institutionId: { in: createdInstitutionIds } } }).catch(() => {});
        await prisma.institution.deleteMany({ where: { id: { in: createdInstitutionIds } } }).catch(() => {});
      }
      if (createdUserIds.length > 0) {
        await prisma.regulatoryJurisdictionScope.deleteMany({
          where: {
            OR: [{ userId: { in: createdUserIds } }, { grantedByUserId: { in: createdUserIds } }],
          },
        }).catch(() => {});
        await prisma.user.deleteMany({ where: { id: { in: createdUserIds } } }).catch(() => {});
      }
    }
  });

  it("1. Covers all 12 operational workspaces in NAV_ITEMS & FdrControlRoom with zero static fake stubs", () => {
    const expectedIds = [
      "command-center",
      "fdr-register",
      "forensic-workbench",
      "discrepancy-workbench",
      "maturity-radar",
      "lifecycle-explorer",
      "release-petitions",
      "renewals-desk",
      "trust-guard",
      "alerts-escalations",
      "verification-audit",
      "reports-statements",
    ];
    assert.strictEqual(NAV_ITEMS.length, 12);
    for (const id of expectedIds) {
      assert.ok(
        NAV_ITEMS.some((n) => n.id === id),
        `Missing navigation workspace: ${id}`
      );
    }

    const controlRoomPath = path.resolve(process.cwd(), "src/app/fdr/FdrControlRoom.tsx");
    const controlRoomSrc = fs.readFileSync(controlRoomPath, "utf-8");

    for (const tabKey of [
      'currentTab === "overview"',
      'currentTab === "register"',
      'currentTab === "workbench"',
      'discrepancies',
      'currentTab === "maturity"',
      'currentTab === "lifecycle"',
      'currentTab === "releases"',
      'currentTab === "renewals"',
      'currentTab === "trust-guard"',
      'currentTab === "alerts"',
      'currentTab === "audit"',
      'currentTab === "reports"',
    ]) {
      assert.ok(controlRoomSrc.includes(tabKey), `FdrControlRoom missing tab handling for: ${tabKey}`);
    }

    // Must not hardcode synthetic fdrId, fake collisions, or fake PDF/CSV toast downloads
    assert.strictEqual(controlRoomSrc.includes("fdr-synth-102"), false);
    assert.strictEqual(controlRoomSrc.includes("0 Collisions"), false);
    assert.strictEqual(controlRoomSrc.includes("100% Validated"), false);
    assert.strictEqual(controlRoomSrc.includes("Portfolio Digest PDF downloaded successfully."), false);
    assert.strictEqual(controlRoomSrc.includes("Maturity Briefing CSV downloaded successfully."), false);
    assert.ok(controlRoomSrc.includes("/api/fdr/reports/export"));
  });

  it("2. Eliminates WebSocket/push-realtime claims and keeps explicit controlled polling disclosure", () => {
    assert.ok(CONTROLLED_POLLING_DISCLOSURE.includes("30 seconds"));
    assert.ok(CONTROLLED_POLLING_DISCLOSURE.includes("Does not use high-overhead WebSockets"));

    const cmdCenterSrc = fs.readFileSync(
      path.resolve(process.cwd(), "src/components/fdr/RegulatoryCommandCenter.tsx"),
      "utf-8"
    );
    const topHeaderSrc = fs.readFileSync(
      path.resolve(process.cwd(), "src/components/shell/TopHeader.tsx"),
      "utf-8"
    );
    assert.strictEqual(cmdCenterSrc.includes("Real-time operational status"), false);
    assert.strictEqual(topHeaderSrc.includes('dataSource = "synthetic_seed"'), false);

    // Zero seedData/getSynthetic imports in new export route or sync route
    for (const relRoute of [
      "src/app/api/fdr/reports/export/route.ts",
      "src/app/api/fdr/sync/route.ts",
    ]) {
      const src = fs.readFileSync(path.resolve(process.cwd(), relRoute), "utf-8");
      assert.strictEqual(src.includes("seedData"), false, `${relRoute} must not import seedData`);
      assert.strictEqual(src.includes("getSynthetic"), false, `${relRoute} must not call getSynthetic*`);
    }
  });

  it("3. Validates CSV formula injection protection, field minimization, row caps, and genuine PDF binary output", () => {
    assert.strictEqual(sanitizeCsvCell("=CMD|' /C calc'!A0"), "'=CMD|' /C calc'!A0");
    assert.strictEqual(sanitizeCsvCell("+SUM(1,2)"), "\"'+SUM(1,2)\"");
    assert.strictEqual(sanitizeCsvCell("-1+1"), "'-1+1");
    assert.strictEqual(sanitizeCsvCell("@IMPORTXML()"), "'@IMPORTXML()");
    assert.strictEqual(sanitizeCsvCell("  =1+1"), "'  =1+1");

    const now = new Date("2026-12-08T10:00:00.000Z");
    const instruments: FdrInstrumentDto[] = [
      {
        id: "fdr-p7-1",
        institutionId: "inst-p7-1",
        institutionName: "=HYPERLINK(\"http://evil\",\"Fake College\")",
        fdrNumber: "FDR-001",
        bankName: "State Bank of India",
        branchName: "Main Branch, Chennai",
        ifscCode: "SBIN0001234",
        amount: 2500000.5,
        issueDate: "2025-01-01T00:00:00.000Z",
        maturityDate: "2026-12-20T00:00:00.000Z",
        tenureMonths: 24,
        interestRate: 7.25,
        jointHolderName: "AICTE",
        isLienMarked: true,
        verificationState: "VERIFIED",
        administrativeState: "PLEDGED_ACTIVE",
        renewalState: "ORIGINAL",
        daysToMaturity: 12,
        maturityStatus: "CRITICAL_30D",
        documentsCount: 2,
        alertsCount: 1,
        createdAt: now.toISOString(),
        updatedAt: now.toISOString(),
      },
      {
        id: "fdr-p7-2",
        institutionId: "inst-p7-1",
        institutionName: "Safe College",
        fdrNumber: "FDR-002",
        bankName: "Canara Bank",
        branchName: "Guindy",
        ifscCode: "CNRB0002345",
        amount: 1000000,
        issueDate: "2024-01-01T00:00:00.000Z",
        maturityDate: "2029-01-01T00:00:00.000Z",
        tenureMonths: 60,
        interestRate: 7.0,
        jointHolderName: "AICTE",
        isLienMarked: false,
        verificationState: "PENDING",
        administrativeState: "PLEDGED_ACTIVE",
        renewalState: "ORIGINAL",
        daysToMaturity: 755,
        maturityStatus: "NORMAL",
        documentsCount: 0,
        alertsCount: 0,
        createdAt: now.toISOString(),
        updatedAt: now.toISOString(),
      },
    ];

    const payload = compileMetricsPayload(instruments, [], [], [], [], "database", "inst-p7-1", "admin");
    const csvRes = buildFdrReportCsv({
      reportType: "portfolio_digest",
      payload,
      exportedBy: "Audit Officer",
      exportedRole: "admin",
      generatedAt: now,
      maxRows: 1,
    });
    assert.strictEqual(csvRes.rowCount, 1);
    assert.strictEqual(csvRes.totalMatched, 2);
    assert.strictEqual(csvRes.truncated, true);
    assert.ok(csvRes.csv.includes("'=HYPERLINK("));
    assert.strictEqual(csvRes.csv.includes("storageKey"), false);
    assert.strictEqual(csvRes.csv.includes("sha256"), false);

    // Maturity schedule includes only <= 90D or renewal pending (1 of 2 instruments)
    const matCsv = buildFdrReportCsv({
      reportType: "maturity_schedule",
      payload,
      exportedBy: "Audit Officer",
      exportedRole: "admin",
      generatedAt: now,
    });
    assert.strictEqual(matCsv.rowCount, 1);
    assert.ok(matCsv.csv.includes("FDR-001"));
    assert.strictEqual(matCsv.csv.includes("FDR-002"), false);

    // PDF binary integrity + synthetic notice
    const pdfRes = buildFdrReportPdfBuffer({
      reportType: "portfolio_digest",
      payload: { ...payload, source: "synthetic_seed" },
      exportedBy: "Audit Officer",
      exportedRole: "admin",
      generatedAt: now,
    });
    const pdfStr = pdfRes.buffer.toString("latin1");
    assert.ok(pdfStr.startsWith("%PDF-1.4\n"));
    assert.ok(pdfStr.trimEnd().endsWith("%%EOF"));
    assert.ok(pdfStr.includes("SYNTHETIC DEMONSTRATION DATA ACTIVE"));
    assert.strictEqual(MAX_CSV_EXPORT_ROWS, 1000);
  });

  it("4. Gates synthetic demonstration data strictly behind ENABLE_SYNTHETIC_DEMO_MODE=true", () => {
    assert.strictEqual(isSyntheticDemoModeEnabled(), false);
    assert.throws(() => buildSyntheticDemoCommandCenterData());

    process.env.ENABLE_SYNTHETIC_DEMO_MODE = "true";
    try {
      assert.strictEqual(isSyntheticDemoModeEnabled(), true);
      const scoped = buildSyntheticDemoCommandCenterData("inst-synth-001", "Institution Nodal Officer");
      assert.strictEqual(scoped.source, "synthetic_seed");
      assert.ok(scoped.instruments.length > 0);
      assert.ok(scoped.instruments.every((i) => i.institutionId === "inst-synth-001"));
    } finally {
      delete process.env.ENABLE_SYNTHETIC_DEMO_MODE;
    }
  });

  it("5. Fails closed during database outage on service, sync route (503), and export route (503)", async () => {
    markDatabaseUnreachable();
    await assert.rejects(
      async () => getCommandCenterData(),
      (err: unknown) => err instanceof DatabaseUnavailableError
    );

    const nowMs = Date.now();
    const regToken = createSignedSessionToken({
      sessionId: `sess-outage-${crypto.randomUUID()}`,
      userId: "usr-outage-director",
      email: "outage.director@test.local",
      role: "scrutiny_officer",
      accountStatus: "ACTIVE",
      regulatoryDesignation: "REGIONAL_DIRECTOR",
      jurisdictionScopes: [
        {
          scopeType: "GLOBAL",
          status: "ACTIVE",
          effectiveFrom: new Date("2025-01-01T00:00:00.000Z"),
        },
      ],
      isRegulatoryOfficer: true,
      createdAt: nowMs,
      expiresAt: nowMs + 3600_000,
      revoked: false,
      sessionVersion: 1,
    });

    const syncRes = await getSyncHandler(
      new Request("http://127.0.0.1:3000/api/fdr/sync", {
        headers: { cookie: `${SESSION_COOKIE_NAME}=${regToken}` },
      })
    );
    assert.strictEqual(syncRes.status, 503);
    const syncBody = await syncRes.json();
    assert.strictEqual(syncBody.code, "DATABASE_UNAVAILABLE");

    const exportRes = await getReportExportHandler(
      new Request("http://127.0.0.1:3000/api/fdr/reports/export?type=portfolio_digest&format=csv", {
        headers: { cookie: `${SESSION_COOKIE_NAME}=${regToken}` },
      })
    );
    assert.strictEqual(exportRes.status, 503);
    const exportBody = await exportRes.json();
    assert.strictEqual(exportBody.code, "DATABASE_UNAVAILABLE");
  });

  it("6. Tests live PostgreSQL command center metrics, empty scope, multi-role isolation, alert notices, and real CSV/PDF exports", async (t) => {
    if (!(await isLiveDatabaseReachable())) {
      t.skip("PostgreSQL offline in current runner");
      return;
    }

    const suffix = crypto.randomBytes(4).toString("hex");
    const instAId = `inst-p7-a-${suffix}`;
    const instBId = `inst-p7-b-${suffix}`;
    const userOfficerId = `usr-p7-off-${suffix}`;
    const userBetaId = `usr-p7-bet-${suffix}`;
    const userAdminId = `usr-p7-adm-${suffix}`;
    const userRegDirectorId = `usr-p7-dir-${suffix}`;

    await prisma.user.create({
      data: {
        id: userOfficerId,
        email: `p7.officer.${suffix}@test.local`,
        password_hash: "scrypt$dummyhash",
        role: "applicant",
        accountStatus: "ACTIVE",
        sessionVersion: 1,
      },
    });
    createdUserIds.push(userOfficerId);

    await prisma.user.create({
      data: {
        id: userBetaId,
        email: `p7.beta.${suffix}@test.local`,
        password_hash: "scrypt$dummyhash",
        role: "applicant",
        accountStatus: "ACTIVE",
        sessionVersion: 1,
      },
    });
    createdUserIds.push(userBetaId);

    await prisma.user.create({
      data: {
        id: userAdminId,
        email: `p7.admin.${suffix}@test.local`,
        password_hash: "scrypt$dummyhash",
        role: "admin",
        regulatoryDesignation: "SYSTEM_ADMIN",
        accountStatus: "ACTIVE",
        sessionVersion: 1,
      },
    });
    createdUserIds.push(userAdminId);

    await prisma.user.create({
      data: {
        id: userRegDirectorId,
        email: `p7.director.${suffix}@test.local`,
        password_hash: "scrypt$dummyhash",
        role: "scrutiny_officer",
        regulatoryDesignation: "REGIONAL_DIRECTOR",
        accountStatus: "ACTIVE",
        sessionVersion: 1,
      },
    });
    createdUserIds.push(userRegDirectorId);

    const directorScope = await prisma.regulatoryJurisdictionScope.create({
      data: {
        userId: userRegDirectorId,
        scopeType: "GLOBAL",
        status: "ACTIVE",
        effectiveFrom: new Date("2025-01-01T00:00:00.000Z"),
        grantedByUserId: userAdminId,
        grantReason: "Phase 07 command center integration test scope",
      },
    });

    await prisma.institution.create({
      data: {
        id: instAId,
        userId: userOfficerId,
        name: `Phase07 Institute Alpha ${suffix}`,
        trustName: "Alpha Trust",
        landAreaAcres: 10.5,
      },
    });
    createdInstitutionIds.push(instAId);

    await prisma.institution.create({
      data: {
        id: instBId,
        userId: userBetaId,
        name: `Phase07 Institute Beta ${suffix}`,
        trustName: "Beta Trust",
        landAreaAcres: 8.0,
      },
    });
    createdInstitutionIds.push(instBId);

    const now = new Date();
    const plus20d = new Date(now.getTime() + 20 * 86400000);
    const plus400d = new Date(now.getTime() + 400 * 86400000);

    const fdrA1 = `fdr-p7-a1-${suffix}`;
    const fdrASup = `fdr-p7-asup-${suffix}`;
    const fdrAForfeit = `fdr-p7-aforf-${suffix}`;
    const fdrB1 = `fdr-p7-b1-${suffix}`;
    createdFdrIds.push(fdrA1, fdrASup, fdrAForfeit, fdrB1);

    await prisma.fdrInstrument.createMany({
      data: [
        {
          id: fdrA1,
          institutionId: instAId,
          fdrNumber: `SBI-P7-A1-${suffix}`,
          bankName: "State Bank of India",
          branchName: "Anna Nagar",
          ifscCode: "SBIN0004321",
          amount: "1500000.25",
          issueDate: new Date("2024-01-01T00:00:00.000Z"),
          maturityDate: plus20d,
          tenureMonths: 36,
          interestRate: "7.25",
          jointHolderName: "AICTE",
          isLienMarked: true,
          verificationState: "VERIFIED",
          administrativeState: "PLEDGED_ACTIVE",
          renewalState: "ORIGINAL",
        },
        {
          id: fdrASup,
          institutionId: instAId,
          fdrNumber: `SBI-P7-SUP-${suffix}`,
          bankName: "State Bank of India",
          branchName: "Anna Nagar",
          ifscCode: "SBIN0004321",
          amount: "9000000.00",
          issueDate: new Date("2020-01-01T00:00:00.000Z"),
          maturityDate: plus400d,
          tenureMonths: 60,
          interestRate: "6.50",
          jointHolderName: "AICTE",
          isLienMarked: true,
          verificationState: "VERIFIED",
          administrativeState: "PLEDGED_ACTIVE",
          renewalState: "REPLACED_SUPERSEDED",
        },
        {
          id: fdrAForfeit,
          institutionId: instAId,
          fdrNumber: `PNB-P7-FORF-${suffix}`,
          bankName: "Punjab National Bank",
          branchName: "T Nagar",
          ifscCode: "PUNB0123456",
          amount: "500000.50",
          issueDate: new Date("2023-01-01T00:00:00.000Z"),
          maturityDate: plus400d,
          tenureMonths: 48,
          interestRate: "7.10",
          jointHolderName: "AICTE",
          isLienMarked: false,
          verificationState: "PENDING",
          administrativeState: "FORFEITED_ENCASHED",
          renewalState: "ORIGINAL",
        },
        {
          id: fdrB1,
          institutionId: instBId,
          fdrNumber: `CNB-P7-B1-${suffix}`,
          bankName: "Canara Bank",
          branchName: "Madurai Main",
          ifscCode: "CNRB0007777",
          amount: "2000000.00",
          issueDate: new Date("2025-01-01T00:00:00.000Z"),
          maturityDate: plus400d,
          tenureMonths: 36,
          interestRate: "7.00",
          jointHolderName: "AICTE",
          isLienMarked: true,
          verificationState: "VERIFIED",
          administrativeState: "PLEDGED_ACTIVE",
          renewalState: "ORIGINAL",
        },
      ],
    });

    const alertId = `alert-p7-${suffix}`;
    createdAlertIds.push(alertId);
    await prisma.fdrAlert.create({
      data: {
        id: alertId,
        fdrId: fdrA1,
        institutionId: instAId,
        alertType: "MATURITY_CRITICAL_30D",
        severity: "CRITICAL",
        title: `Critical 30D Maturity Test ${suffix}`,
        description: "Approaching lock-in maturity window",
        isResolved: false,
      },
    });

    // A) Empty institutional dataset returns 0 and source="database" (no synthetic data)
    const emptyScoped = await getCommandCenterData(`nonexistent-inst-${suffix}`);
    assert.strictEqual(emptyScoped.source, "database");
    assert.strictEqual(emptyScoped.overview.totalPledgedCapital, 0);
    assert.strictEqual(emptyScoped.overview.activeInstrumentCount, 0);

    // B) Live Institution A aggregation excludes REPLACED_SUPERSEDED, preserves FORFEITED_ENCASHED, exact Decimal sum
    const scopedA = await getCommandCenterData(instAId, "Institution Nodal Officer");
    assert.strictEqual(scopedA.source, "database");
    assert.strictEqual(scopedA.overview.activeInstrumentCount, 2); // fdrA1 + fdrAForfeit (superseded excluded)
    assert.strictEqual(scopedA.overview.totalPledgedCapital, 2000000.75); // 1500000.25 + 500000.50 exact paise
    assert.strictEqual(scopedA.overview.upcomingMaturitiesCount30D, 1);

    const tokNow = Date.now();
    const officerToken = createSignedSessionToken({
      sessionId: `sess-off-${suffix}`,
      userId: userOfficerId,
      email: `p7.officer.${suffix}@test.local`,
      role: "applicant",
      accountStatus: "ACTIVE",
      regulatoryDesignation: null,
      institutionId: instAId,
      institutionIds: [instAId],
      isRegulatoryOfficer: false,
      createdAt: tokNow,
      expiresAt: tokNow + 3600_000,
      revoked: false,
      sessionVersion: 1,
    });
    const sysAdminToken = createSignedSessionToken({
      sessionId: `sess-adm-${suffix}`,
      userId: userAdminId,
      email: `p7.admin.${suffix}@test.local`,
      role: "admin",
      accountStatus: "ACTIVE",
      regulatoryDesignation: "SYSTEM_ADMIN",
      isRegulatoryOfficer: false,
      createdAt: tokNow,
      expiresAt: tokNow + 3600_000,
      revoked: false,
      sessionVersion: 1,
    });
    const regDirectorToken = createSignedSessionToken({
      sessionId: `sess-dir-${suffix}`,
      userId: userRegDirectorId,
      email: `p7.director.${suffix}@test.local`,
      role: "scrutiny_officer",
      accountStatus: "ACTIVE",
      regulatoryDesignation: "REGIONAL_DIRECTOR",
      jurisdictionScopes: [
        {
          id: directorScope.id,
          scopeType: "GLOBAL",
          status: "ACTIVE",
          effectiveFrom: directorScope.effectiveFrom,
        },
      ],
      isRegulatoryOfficer: true,
      createdAt: tokNow,
      expiresAt: tokNow + 3600_000,
      revoked: false,
      sessionVersion: 1,
    });

    // C) Unauthenticated requests blocked cleanly (401)
    const unauthExport = await getReportExportHandler(
      new Request("http://127.0.0.1:3000/api/fdr/reports/export?format=csv", {
        headers: { "x-unauthenticated": "true" },
      })
    );
    assert.strictEqual(unauthExport.status, 401);

    // D) Institutional officer gets ONLY Institution A on /api/fdr/sync & /api/fdr/reports/export, blocked from Inst B (403)
    const crossTenantSync = await getSyncHandler(
      new Request(`http://127.0.0.1:3000/api/fdr/sync?institutionId=${instBId}`, {
        headers: { cookie: `${SESSION_COOKIE_NAME}=${officerToken}` },
      })
    );
    assert.strictEqual(crossTenantSync.status, 403);

    const officerSync = await getSyncHandler(
      new Request("http://127.0.0.1:3000/api/fdr/sync", {
        headers: { cookie: `${SESSION_COOKIE_NAME}=${officerToken}` },
      })
    );
    assert.strictEqual(officerSync.status, 200);
    const officerSyncJson = await officerSync.json();
    assert.strictEqual(officerSyncJson.syncMode, "CONTROLLED_POLLING");
    assert.strictEqual(officerSyncJson.intervalSeconds, 30);
    assert.strictEqual(officerSyncJson.metrics.overview.activeInstrumentCount, 2);
    assert.strictEqual(officerSyncJson.metrics.overview.totalPledgedCapital, 2000000.75);

    const crossTenantExport = await getReportExportHandler(
      new Request(`http://127.0.0.1:3000/api/fdr/reports/export?institutionId=${instBId}&format=csv`, {
        headers: { cookie: `${SESSION_COOKIE_NAME}=${officerToken}` },
      })
    );
    assert.strictEqual(crossTenantExport.status, 403);

    // E) CSV Export authorized & scoped
    const csvResp = await getReportExportHandler(
      new Request("http://127.0.0.1:3000/api/fdr/reports/export?type=portfolio_digest&format=csv", {
        headers: { cookie: `${SESSION_COOKIE_NAME}=${officerToken}` },
      })
    );
    assert.strictEqual(csvResp.status, 200);
    assert.ok(csvResp.headers.get("Content-Type")?.includes("text/csv"));
    const csvText = await csvResp.text();
    assert.ok(csvText.includes(`SBI-P7-A1-${suffix}`));
    assert.strictEqual(csvText.includes(`CNB-P7-B1-${suffix}`), false);
    assert.strictEqual(csvText.includes(`SBI-P7-SUP-${suffix}`), false);

    // F) SYSTEM_ADMIN remains strictly isolated from financial sync & report exports (403 SOD_VIOLATION),
    //    while authorized REGIONAL_DIRECTOR with GLOBAL scope exports PDF scoped to Inst B
    const sysAdminSync = await getSyncHandler(
      new Request(`http://127.0.0.1:3000/api/fdr/sync?institutionId=${instBId}`, {
        headers: { cookie: `${SESSION_COOKIE_NAME}=${sysAdminToken}` },
      })
    );
    assert.strictEqual(sysAdminSync.status, 403);
    assert.strictEqual((await sysAdminSync.json()).code, "SOD_VIOLATION");

    const sysAdminExport = await getReportExportHandler(
      new Request(`http://127.0.0.1:3000/api/fdr/reports/export?type=portfolio_digest&format=pdf&institutionId=${instBId}`, {
        headers: { cookie: `${SESSION_COOKIE_NAME}=${sysAdminToken}` },
      })
    );
    assert.strictEqual(sysAdminExport.status, 403);
    assert.strictEqual((await sysAdminExport.json()).code, "SOD_VIOLATION");

    const pdfResp = await getReportExportHandler(
      new Request(`http://127.0.0.1:3000/api/fdr/reports/export?type=portfolio_digest&format=pdf&institutionId=${instBId}`, {
        headers: { cookie: `${SESSION_COOKIE_NAME}=${regDirectorToken}` },
      })
    );
    assert.strictEqual(pdfResp.status, 200);
    assert.strictEqual(pdfResp.headers.get("Content-Type"), "application/pdf");
    const pdfBuf = Buffer.from(await pdfResp.arrayBuffer()).toString("latin1");
    assert.ok(pdfBuf.startsWith("%PDF-1.4"));
    assert.ok(pdfBuf.includes(`CNB-P7-B1-${suffix}`));
    assert.strictEqual(pdfBuf.includes(`SBI-P7-A1-${suffix}`), false);

    // G) Applicant cannot issue statutory notices (403); authorized REGIONAL_DIRECTOR persists ISSUE_ALERT_NOTICE audit entry
    const applicantNoticeRes = await postSyncHandler(
      new Request("http://127.0.0.1:3000/api/fdr/sync", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          cookie: `${SESSION_COOKIE_NAME}=${officerToken}`,
        },
        body: JSON.stringify({
          action: "ISSUE_ALERT_NOTICE",
          alertId,
          note: "Unauthorized applicant notice attempt",
        }),
      })
    );
    assert.strictEqual(applicantNoticeRes.status, 403);

    const noticeRes = await postSyncHandler(
      new Request("http://127.0.0.1:3000/api/fdr/sync", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          cookie: `${SESSION_COOKIE_NAME}=${regDirectorToken}`,
        },
        body: JSON.stringify({
          action: "ISSUE_ALERT_NOTICE",
          alertId,
          note: "Phase 07 live DB escalation notice check",
        }),
      })
    );
    assert.strictEqual(noticeRes.status, 200);
    const noticeAudit = await prisma.fdrAuditLog.findFirst({
      where: {
        entityType: "FDR_ALERT",
        entityId: alertId,
        action: "STATUTORY_NOTICE_ISSUED",
      },
    });
    assert.ok(noticeAudit, "Expected STATUTORY_NOTICE_ISSUED audit entry persisted in PostgreSQL");
    createdAuditLogIds.push(noticeAudit.id);
  });
});
