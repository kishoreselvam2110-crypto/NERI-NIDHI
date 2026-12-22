/**
 * PRIORITY 1.5B.3.1 — SYSTEM_ADMIN SCOPE ISOLATION & COMMITTEE EXCEPTION ASSURANCE SUITE
 *
 * Offline / Mocked Test Tier (ZERO connection to shared Supabase or unmigrated local DB):
 * All Prisma calls used by route handlers, server actions, and session validation are
 * cleanly stubbed in memory and restored inside finally blocks.
 */

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { register } from "node:module";
import prisma, { markDatabaseReachable } from "../../db.ts";
import { dispatchHttpRoute } from "../testHarness/httpTestDispatcher.ts";
import {
  authorizeFdrAccess,
  authorizeForensicAccess,
  authorizeInstitutionAccess,
  authorizeJurisdictionAdministration,
  authorizeMembershipAdministration,
  authorizeReleaseAction,
  authorizeSystemAdminAction,
  authorizeVerificationAction,
  buildJurisdictionInstitutionWhereClause,
  type AdminCapability,
  type GovernancePrincipal,
  type InstitutionTarget,
} from "../capabilities.ts";
import {
  authorizeRegulatoryPrivilege,
  CENTRAL_REGULATORY_ROLES,
  REGULATORY_SCRUTINY_WRITE_ROLES,
  resolveAuthorizedCommandCenterScope,
  runWithTestServerActionAuth,
  type AuthContext,
} from "../auth.ts";
import { authorizeFdrDocumentAccess } from "../documentAuthorization.ts";
import {
  createSession,
  hydrateSessionClaimsFromDbUser,
  SESSION_COOKIE_NAME,
  verifySessionTokenDurableResult,
} from "../../auth/session.ts";
import {
  assignReviewerToInstrument,
  transitionReleaseRequest,
} from "../lifecycleService.ts";
import { executeAdministrativeTransition } from "../lifecycleStateMachine.ts";

register("../testHarness/loader.mjs", import.meta.url);

const { POST: postProvisionAdmin } = await import("@/app/api/auth/provision-admin/route");
const { GET: getSync, POST: postSync } = await import("@/app/api/fdr/sync/route");
const { GET: getReportsExport } = await import("@/app/api/fdr/reports/export/route");
const { GET: getReleases } = await import("@/app/api/fdr/releases/route");
const { GET: getReleaseDetail, POST: postReleaseTransition } = await import(
  "@/app/api/fdr/releases/[requestId]/route"
);
const { GET: getAssignments, POST: postAssignment } = await import(
  "@/app/api/fdr/[fdrId]/assignments/route"
);
const { GET: getLifecycle } = await import("@/app/api/fdr/[fdrId]/lifecycle/route");
const { GET: getFindings } = await import("@/app/api/fdr/[fdrId]/findings/route");
const { PATCH: patchFinding } = await import(
  "@/app/api/fdr/[fdrId]/findings/[findingId]/route"
);
const { POST: postVerifyBank } = await import("@/app/api/fdr/[fdrId]/verify-bank/route");
const { fetchApplications, updateApplicationScrutiny } = await import(
  "@/app/admin/dashboard/actions"
);

const TN_SOUTH_INST: InstitutionTarget = {
  id: "inst-assurance-tn-01",
  regionCode: "SOUTH",
  state: "Tamil Nadu",
  district: "Chennai",
  verificationStatus: "VERIFIED",
};

const ACTIVE_GLOBAL_SCOPE = {
  id: "scope-global-rogue",
  scopeType: "GLOBAL" as const,
  status: "ACTIVE" as const,
  effectiveFrom: "2025-01-01T00:00:00.000Z",
  effectiveTo: null,
};

function makeSysAdmin(
  overrides: Partial<GovernancePrincipal> & { userId?: string } = {}
): GovernancePrincipal & AuthContext {
  const userId = overrides.userId ?? "usr-sysadmin-assurance";
  return {
    userId,
    userName: overrides.userName ?? "System Administrator",
    userRole: "admin",
    accountStatus: overrides.accountStatus ?? "ACTIVE",
    regulatoryDesignation: "SYSTEM_ADMIN",
    institutionId: overrides.institutionId,
    institutionIds: overrides.institutionIds ?? [],
    activeMemberships: overrides.activeMemberships,
    hasAnyPersistedMemberships: overrides.hasAnyPersistedMemberships ?? true,
    jurisdictionScopes: overrides.jurisdictionScopes ?? [],
    assignedFdrIds: overrides.assignedFdrIds ?? [],
    isRegulatoryOfficer: false,
    authSource: overrides.authSource ?? "database",
  };
}

function makeDirector(
  userId: string,
  scopes = [ACTIVE_GLOBAL_SCOPE]
): GovernancePrincipal & AuthContext {
  return {
    userId,
    userName: `Director ${userId}`,
    userRole: "scrutiny_officer",
    accountStatus: "ACTIVE",
    regulatoryDesignation: "REGIONAL_DIRECTOR",
    jurisdictionScopes: scopes,
    institutionIds: [],
    hasAnyPersistedMemberships: true,
    assignedFdrIds: [],
    isRegulatoryOfficer: true,
    authSource: "database",
  };
}

describe("PRIORITY 1.5B.3.1 — SYSTEM_ADMIN Isolation & Committee Exception Assurance", () => {
  // =========================================================================
  // 1. BOOTSTRAP PROVISIONING CREATES ZERO GLOBAL JURISDICTION SCOPES
  // =========================================================================
  it("1.1: Bootstrap /api/auth/provision-admin creates SYSTEM_ADMIN with zero RegulatoryJurisdictionScope rows", async () => {
    const origKey = process.env.ADMIN_PROVISIONING_KEY;
    const origTx = prisma.$transaction;
    const origSecCreate = prisma.securityAuditEvent.create;

    let scopeCreateCalls = 0;
    let recordedAuditReason = "";
    let recordedAuditDetails: Record<string, unknown> | null = null;
    let recordedSecurityDetails: Record<string, unknown> | null = null;

    try {
      process.env.ADMIN_PROVISIONING_KEY = "assurance-bootstrap-key-32bytes-minimum";
      prisma.securityAuditEvent.create = (async ({ data }: { data: { detailsJson?: string } }) => {
        recordedSecurityDetails = data.detailsJson ? JSON.parse(data.detailsJson) : null;
        return { id: "sec-prov-1" };
      }) as unknown as typeof prisma.securityAuditEvent.create;

      prisma.$transaction = (async (fn: (tx: unknown) => Promise<unknown>) =>
        fn({
          user: {
            findFirst: async () => null,
            create: async ({ data }: { data: Record<string, unknown> }) => ({
              id: "usr-bootstrap-admin-1",
              email: data.email,
              displayName: data.displayName,
              role: data.role,
              accountStatus: data.accountStatus,
              regulatoryDesignation: data.regulatoryDesignation,
            }),
          },
          regulatoryJurisdictionScope: {
            create: async () => {
              scopeCreateCalls++;
              return { id: "unexpected-global-scope" };
            },
          },
          fdrAuditLog: {
            findFirst: async () => null,
            create: async ({ data }: { data: { reason?: string; detailsJson?: string } }) => {
              recordedAuditReason = data.reason || "";
              recordedAuditDetails = data.detailsJson ? JSON.parse(data.detailsJson) : null;
              return { id: "aud-prov-1" };
            },
          },
        })) as unknown as typeof prisma.$transaction;

      const res = await dispatchHttpRoute(
        postProvisionAdmin,
        "POST",
        "http://127.0.0.1:3000/api/auth/provision-admin",
        {
          email: "bootstrap.admin@fdr-guardian.test",
          password: "StrongAdmin#Password2026!",
          provisioningKey: "assurance-bootstrap-key-32bytes-minimum",
        }
      );

      assert.strictEqual(res.status, 201);
      assert.strictEqual(scopeCreateCalls, 0);
      assert.strictEqual(
        (res.data as { user: { regulatoryDesignation: string } }).user.regulatoryDesignation,
        "SYSTEM_ADMIN"
      );
      assert.strictEqual(
        (recordedAuditDetails as Record<string, unknown> | null)?.regulatoryJurisdictionCount,
        0
      );
      assert.strictEqual(
        (recordedAuditDetails as Record<string, unknown> | null)?.scopeType,
        undefined
      );
      assert.strictEqual(
        (recordedSecurityDetails as Record<string, unknown> | null)?.regulatoryJurisdictionCount,
        0
      );
      assert.ok(recordedAuditReason.includes("zero automatic"));
    } finally {
      if (origKey === undefined) delete process.env.ADMIN_PROVISIONING_KEY;
      else process.env.ADMIN_PROVISIONING_KEY = origKey;
      prisma.$transaction = origTx;
      prisma.securityAuditEvent.create = origSecCreate;
    }
  });

  // =========================================================================
  // 2. ZERO-JURISDICTION SYSTEM_ADMIN ADMINISTRATIVE CAPABILITIES WORK CLEANLY
  // =========================================================================
  it("1.2: Zero-jurisdiction SYSTEM_ADMIN retains explicit administrative capabilities & clean login/session claims", async () => {
    const hydrated = hydrateSessionClaimsFromDbUser({
      id: "usr-sysadmin-zero",
      email: "admin@fdr-guardian.test",
      displayName: "System Administrator",
      role: "admin",
      accountStatus: "ACTIVE",
      regulatoryDesignation: "SYSTEM_ADMIN",
      sessionVersion: 1,
      tokenValidAfter: new Date("2025-01-01T00:00:00.000Z"),
      institutions: [],
      memberships: [],
      jurisdictionScopes: [],
      assignedFdrReviews: [],
    });

    assert.strictEqual(hydrated.jurisdictionScopes.length, 0);
    assert.strictEqual(hydrated.isRegulatoryOfficer, false);
    assert.strictEqual(hydrated.regulatoryDesignation, "SYSTEM_ADMIN");

    const zeroAdmin = makeSysAdmin({ jurisdictionScopes: [] });
    const caps: AdminCapability[] = [
      "MANAGE_ACCOUNTS",
      "MANAGE_MEMBERSHIPS",
      "MANAGE_JURISDICTIONS",
      "MANAGE_SECURITY_SETTINGS",
      "VIEW_SECURITY_AUDIT",
      "ADMINISTER_INSTITUTION_GOVERNANCE",
    ];
    for (const cap of caps) {
      const dec = authorizeSystemAdminAction(zeroAdmin, cap);
      assert.strictEqual(dec.allowed, true, `Zero-jurisdiction SYSTEM_ADMIN must execute ${cap}`);
      assert.strictEqual(dec.accessVia, "SYSTEM_ADMIN");
    }

    assert.strictEqual(authorizeJurisdictionAdministration(zeroAdmin).allowed, true);
    assert.strictEqual(
      authorizeMembershipAdministration(zeroAdmin, TN_SOUTH_INST).allowed,
      true
    );
    assert.strictEqual(
      authorizeInstitutionAccess(zeroAdmin, TN_SOUTH_INST, "MANAGE_MEMBERSHIPS").allowed,
      true
    );
    assert.strictEqual(
      authorizeInstitutionAccess(zeroAdmin, TN_SOUTH_INST, "ADMINISTER_INSTITUTION").allowed,
      true
    );

    // Non-SYSTEM_ADMIN and suspended SYSTEM_ADMIN denied admin capabilities
    const suspendedAdmin = makeSysAdmin({ accountStatus: "SUSPENDED" });
    assert.strictEqual(
      authorizeSystemAdminAction(suspendedAdmin, "MANAGE_ACCOUNTS").code,
      "ACCOUNT_NOT_ACTIVE"
    );
    const director = makeDirector("usr-dir-no-sysadmin");
    assert.strictEqual(
      authorizeSystemAdminAction(director, "MANAGE_ACCOUNTS").code,
      "CAPABILITY_DENIED"
    );
    assert.strictEqual(
      authorizeJurisdictionAdministration(director).code,
      "CAPABILITY_DENIED"
    );

    // Durable session revalidation preserves zero jurisdiction scopes cleanly
    const { token } = createSession({
      userId: "usr-sysadmin-zero",
      email: "admin@fdr-guardian.test",
      displayName: "System Administrator",
      role: "admin",
      accountStatus: "ACTIVE",
      regulatoryDesignation: "SYSTEM_ADMIN",
      jurisdictionScopes: [],
      isRegulatoryOfficer: false,
      sessionVersion: 1,
    });
    const origRev = prisma.revokedSession.findUnique;
    const origAuthSess = prisma.authSession.findUnique;
    const origUser = prisma.user.findUnique;
    const origSecEvt = prisma.securityAuditEvent.create;
    try {
      markDatabaseReachable();
      prisma.securityAuditEvent.create = (async () => ({ id: "sec-cookie-1" })) as unknown as typeof prisma.securityAuditEvent.create;
      prisma.revokedSession.findUnique = (async () => null) as unknown as typeof prisma.revokedSession.findUnique;
      prisma.authSession.findUnique = (async () => ({
        revokedAt: null,
        expiresAt: new Date(Date.now() + 60_000),
        sessionVersion: 1,
        roleSnapshot: "admin",
        designationSnapshot: "SYSTEM_ADMIN",
      })) as unknown as typeof prisma.authSession.findUnique;
      prisma.user.findUnique = (async () => ({
        id: "usr-sysadmin-zero",
        email: "admin@fdr-guardian.test",
        displayName: "System Administrator",
        role: "admin",
        accountStatus: "ACTIVE",
        regulatoryDesignation: "SYSTEM_ADMIN",
        sessionVersion: 1,
        tokenValidAfter: new Date("2025-01-01T00:00:00.000Z"),
        institutions: [],
        memberships: [],
        jurisdictionScopes: [],
        assignedFdrReviews: [],
      })) as unknown as typeof prisma.user.findUnique;

      const verified = await verifySessionTokenDurableResult(token);
      assert.strictEqual(verified.status, "AUTHENTICATED");
      if (verified.status === "AUTHENTICATED") {
        assert.strictEqual(verified.session.jurisdictionScopes?.length, 0);
        assert.strictEqual(verified.session.isRegulatoryOfficer, false);
      }

      const cookieSyncRes = await dispatchHttpRoute(
        getSync,
        "GET",
        "http://127.0.0.1:3000/api/fdr/sync",
        undefined,
        {
          headers: {
            cookie: `${SESSION_COOKIE_NAME}=${token}`,
          },
        }
      );
      assert.strictEqual(cookieSyncRes.status, 403);
      assert.strictEqual((cookieSyncRes.data as { code: string }).code, "SOD_VIOLATION");
    } finally {
      prisma.revokedSession.findUnique = origRev;
      prisma.authSession.findUnique = origAuthSess;
      prisma.user.findUnique = origUser;
      prisma.securityAuditEvent.create = origSecEvt;
    }
  });

  // =========================================================================
  // 3. SYSTEM_ADMIN STRICTLY ISOLATED FROM ALL FINANCIAL / FDR / FORENSIC DATA
  // =========================================================================
  it("1.3: Rejects SYSTEM_ADMIN (with zero OR GLOBAL jurisdiction) across every financial, FDR, forensic, export, assignment, and dashboard path", async () => {
    const adminVariants = [
      makeSysAdmin({ userId: "usr-admin-0", jurisdictionScopes: [] }),
      makeSysAdmin({ userId: "usr-admin-g", jurisdictionScopes: [ACTIVE_GLOBAL_SCOPE] }),
    ];
    const fdrTarget = {
      id: "fdr-assure-1",
      institutionId: TN_SOUTH_INST.id,
      createdByUserId: "usr-maker-1",
      institution: TN_SOUTH_INST,
    };
    const relTarget = {
      id: "rel-assure-1",
      fdrId: fdrTarget.id,
      institutionId: TN_SOUTH_INST.id,
      status: "COMMITTEE_REVIEW",
      governanceVersion: 2,
      submittedByUserId: "usr-maker-1",
      scrutinizedByUserId: "usr-scrut-1",
    };

    assert.strictEqual(CENTRAL_REGULATORY_ROLES.includes("admin"), false);
    assert.strictEqual(REGULATORY_SCRUTINY_WRITE_ROLES.has("ADMIN"), false);

    const origAuditCreate = prisma.securityAuditEvent.create;
    try {
      markDatabaseReachable();
      prisma.securityAuditEvent.create = (async () => ({ id: "sec-iso-1" })) as unknown as typeof prisma.securityAuditEvent.create;

      for (const adminActor of adminVariants) {
        assert.deepStrictEqual(buildJurisdictionInstitutionWhereClause(adminActor), {
          id: { in: [] },
        });
        assert.strictEqual(
          authorizeInstitutionAccess(adminActor, TN_SOUTH_INST, "READ").code,
          "SOD_VIOLATION"
        );
        assert.strictEqual(
          authorizeInstitutionAccess(adminActor, TN_SOUTH_INST, "EXPORT_REPORT").code,
          "SOD_VIOLATION"
        );
        assert.strictEqual(
          authorizeInstitutionAccess(adminActor, TN_SOUTH_INST, "CREATE_FDR").code,
          "SOD_VIOLATION"
        );
        assert.strictEqual(
          authorizeInstitutionAccess(adminActor, TN_SOUTH_INST, "UPLOAD_DOCUMENT").code,
          "SOD_VIOLATION"
        );

        for (const fdrCap of ["READ", "ASSIGN_REVIEWER", "SUBMIT_RENEWAL", "CONFIRM_LIEN"] as const) {
          assert.strictEqual(authorizeFdrAccess(adminActor, fdrTarget, fdrCap).code, "SOD_VIOLATION");
        }

        for (const forenOp of [
          "READ",
          "UPLOAD",
          "FORENSIC_WRITE",
          "RUN_PIPELINE",
          "RESOLVE_FINDING",
          "DELETE_DOCUMENT",
        ] as const) {
          assert.strictEqual(
            authorizeForensicAccess(adminActor, fdrTarget, forenOp).code,
            "SOD_VIOLATION"
          );
        }

        for (const verOp of [
          "SCRUTINY_REVIEW",
          "BANK_VERIFY",
          "HUMAN_VERIFY",
          "MARK_DEFICIENT",
          "REJECT",
        ] as const) {
          assert.strictEqual(
            authorizeVerificationAction(adminActor, fdrTarget, verOp).code,
            "SOD_VIOLATION"
          );
        }

        for (const relOp of [
          "READ",
          "SUBMIT",
          "UNDER_SCRUTINY",
          "COMMITTEE_REVIEW",
          "APPROVED",
          "REJECTED",
          "DISBURSED",
        ] as const) {
          assert.strictEqual(
            authorizeReleaseAction(adminActor, relTarget, fdrTarget, relOp).code,
            "SOD_VIOLATION"
          );
        }

        const docRes = await authorizeFdrDocumentAccess({
          auth: adminActor,
          fdrId: fdrTarget.id,
          documentId: "doc-assure-1",
          documentFdrId: fdrTarget.id,
          institutionId: TN_SOUTH_INST.id,
          institution: TN_SOUTH_INST,
          operation: "download",
        });
        assert.strictEqual(docRes.allowed, false);
        if (!docRes.allowed) assert.strictEqual(docRes.status, 403);

        const scopeAll = await resolveAuthorizedCommandCenterScope(adminActor, undefined, "/api/fdr/sync");
        assert.strictEqual(scopeAll.allowed, false);
        if (!scopeAll.allowed) {
          assert.strictEqual(scopeAll.status, 403);
          assert.strictEqual(scopeAll.code, "SOD_VIOLATION");
        }

        const scopeInst = await resolveAuthorizedCommandCenterScope(
          adminActor,
          TN_SOUTH_INST.id,
          "/api/fdr/sync"
        );
        assert.strictEqual(scopeInst.allowed, false);
        if (!scopeInst.allowed) assert.strictEqual(scopeInst.status, 403);

        const legacyPriv = await authorizeRegulatoryPrivilege(adminActor, CENTRAL_REGULATORY_ROLES);
        assert.strictEqual(legacyPriv.allowed, false);
      }

      // HTTP Route assertions with forged/present GLOBAL header scope for SYSTEM_ADMIN
      const adminHeaders = {
        "x-user-id": "usr-admin-http",
        "x-user-role": "admin",
        "x-regulatory-designation": "SYSTEM_ADMIN",
        "x-jurisdiction-scopes": "GLOBAL",
      };

      const origInstFindUnique = prisma.institution.findUnique;
      const origFdrFindUnique = prisma.fdrInstrument.findUnique;
      const origFindingFindUnique = prisma.fdrRiskFinding.findUnique;
      const origRelFindUnique = prisma.fdrReleaseRequest.findUnique;

      try {
        prisma.institution.findUnique = (async () => TN_SOUTH_INST) as unknown as typeof prisma.institution.findUnique;
        prisma.fdrInstrument.findUnique = (async () => ({
          id: fdrTarget.id,
          institutionId: TN_SOUTH_INST.id,
          createdByUserId: "usr-maker-1",
          fdrNumber: "FDR-ISO-001",
          amount: 1000000,
          bankName: "SBI",
          branchName: "Chennai",
          ifscCode: "SBIN0000800",
          issueDate: new Date("2025-01-01T00:00:00.000Z"),
          maturityDate: new Date("2028-01-01T00:00:00.000Z"),
          tenureMonths: 36,
          interestRate: 7.1,
          jointHolderName: "AICTE",
          isLienMarked: true,
          lienConfirmedAt: new Date("2025-01-02T00:00:00.000Z"),
          verificationState: "VERIFIED",
          administrativeState: "RELEASE_PENDING",
          renewalState: "ORIGINAL",
          predecessorId: null,
          predecessor: null,
          successors: [],
          createdAt: new Date(),
          updatedAt: new Date(),
          institution: TN_SOUTH_INST,
          documents: [],
          alerts: [],
          riskFindings: [],
          verificationEvents: [],
          bankVerifications: [],
          renewalRequests: [],
          releaseRequests: [],
          bankVerificationRequests: [],
          auditLogs: [],
          assignments: [],
        })) as unknown as typeof prisma.fdrInstrument.findUnique;

        prisma.fdrRiskFinding.findUnique = (async () => ({
          id: "fnd-iso-1",
          fdrId: fdrTarget.id,
          riskCode: "FONT_VARIANCE_TEST",
          fdr: {
            id: fdrTarget.id,
            institutionId: TN_SOUTH_INST.id,
            createdByUserId: "usr-maker-1",
            institution: TN_SOUTH_INST,
          },
        })) as unknown as typeof prisma.fdrRiskFinding.findUnique;

        prisma.fdrReleaseRequest.findUnique = (async () => ({
          ...relTarget,
          fdr: fdrTarget,
          institution: TN_SOUTH_INST,
          requestedAmount: 1000000,
          statutoryTenureCompleted: true,
          nocIssued: true,
          submissionDate: new Date(),
        })) as unknown as typeof prisma.fdrReleaseRequest.findUnique;

        const rSync = await dispatchHttpRoute(getSync, "GET", "http://127.0.0.1:3000/api/fdr/sync", undefined, {
          headers: adminHeaders,
        });
        assert.strictEqual(rSync.status, 403);

        const rSyncPost = await dispatchHttpRoute(
          postSync,
          "POST",
          "http://127.0.0.1:3000/api/fdr/sync",
          { action: "RESOLVE_ALL_ALERTS" },
          { headers: adminHeaders }
        );
        assert.strictEqual(rSyncPost.status, 403);

        const rExport = await dispatchHttpRoute(
          getReportsExport,
          "GET",
          "http://127.0.0.1:3000/api/fdr/reports/export?format=csv",
          undefined,
          { headers: adminHeaders }
        );
        assert.strictEqual(rExport.status, 403);

        const rRelList = await dispatchHttpRoute(
          getReleases,
          "GET",
          "http://127.0.0.1:3000/api/fdr/releases",
          undefined,
          { headers: adminHeaders }
        );
        assert.strictEqual(rRelList.status, 403);

        const rRelGet = await dispatchHttpRoute(
          getReleaseDetail,
          "GET",
          "http://127.0.0.1:3000/api/fdr/releases/rel-assure-1",
          undefined,
          { headers: adminHeaders, params: { requestId: "rel-assure-1" } }
        );
        assert.strictEqual(rRelGet.status, 403);

        const rRelPost = await dispatchHttpRoute(
          postReleaseTransition,
          "POST",
          "http://127.0.0.1:3000/api/fdr/releases/rel-assure-1",
          { newStatus: "APPROVED", remarks: "Admin override" },
          { headers: adminHeaders, params: { requestId: "rel-assure-1" } }
        );
        assert.strictEqual(rRelPost.status, 403);

        const rAssignGet = await dispatchHttpRoute(
          getAssignments,
          "GET",
          `http://127.0.0.1:3000/api/fdr/${fdrTarget.id}/assignments`,
          undefined,
          { headers: adminHeaders, params: { fdrId: fdrTarget.id } }
        );
        assert.strictEqual(rAssignGet.status, 403);

        const rAssignPost = await dispatchHttpRoute(
          postAssignment,
          "POST",
          `http://127.0.0.1:3000/api/fdr/${fdrTarget.id}/assignments`,
          { officerId: "usr-scrut-1", officerName: "Officer", officerRole: "SCRUTINY_OFFICER" },
          { headers: adminHeaders, params: { fdrId: fdrTarget.id } }
        );
        assert.strictEqual(rAssignPost.status, 403);

        await assert.rejects(
          () =>
            assignReviewerToInstrument({
              fdrId: fdrTarget.id,
              officerId: "usr-scrut-1",
              officerName: "Officer",
              officerRole: "SCRUTINY_OFFICER",
              actor: adminVariants[1],
            }),
          /SYSTEM_ADMIN is isolated from FDR instruments/
        );

        const rLifecycle = await dispatchHttpRoute(
          getLifecycle,
          "GET",
          `http://127.0.0.1:3000/api/fdr/${fdrTarget.id}/lifecycle`,
          undefined,
          { headers: adminHeaders, params: { fdrId: fdrTarget.id } }
        );
        assert.strictEqual(rLifecycle.status, 403);

        const rFindings = await dispatchHttpRoute(
          getFindings,
          "GET",
          `http://127.0.0.1:3000/api/fdr/${fdrTarget.id}/findings`,
          undefined,
          { headers: adminHeaders, params: { fdrId: fdrTarget.id } }
        );
        assert.strictEqual(rFindings.status, 403);

        const rPatchFinding = await dispatchHttpRoute(
          patchFinding,
          "PATCH",
          `http://127.0.0.1:3000/api/fdr/${fdrTarget.id}/findings/fnd-iso-1`,
          { decision: "FALSE_POSITIVE", justification: "Admin resolving forensic finding" },
          { headers: adminHeaders, params: { fdrId: fdrTarget.id, findingId: "fnd-iso-1" } }
        );
        assert.strictEqual(rPatchFinding.status, 403);

        const rVerifyBank = await dispatchHttpRoute(
          postVerifyBank,
          "POST",
          `http://127.0.0.1:3000/api/fdr/${fdrTarget.id}/verify-bank`,
          { simulationScenario: "MATCH" },
          { headers: adminHeaders, params: { fdrId: fdrTarget.id } }
        );
        assert.strictEqual(rVerifyBank.status, 403);

        // Server Actions on /admin/dashboard block SYSTEM_ADMIN
        const dashApps = await runWithTestServerActionAuth(adminVariants[1], () =>
          fetchApplications()
        );
        assert.strictEqual(dashApps.success, false);
        assert.strictEqual(dashApps.source, "forbidden");
        assert.deepStrictEqual(dashApps.data, []);

        const dashUpdate = await runWithTestServerActionAuth(adminVariants[1], () =>
          updateApplicationScrutiny({
            applicationId: "app-1",
            status: "verified",
            inspectionItems: {
              institutionalProfile: { status: "verified", remarks: "ok" },
              infrastructure: { status: "verified", remarks: "ok" },
              facultyFSR: { status: "verified", remarks: "ok" },
              terCharges: { status: "verified", remarks: "ok" },
            },
            overallRemarks: "Admin attempt",
          })
        );
        assert.strictEqual(dashUpdate.success, false);
        assert.strictEqual(dashUpdate.error, "Forbidden");
      } finally {
        prisma.institution.findUnique = origInstFindUnique;
        prisma.fdrInstrument.findUnique = origFdrFindUnique;
        prisma.fdrRiskFinding.findUnique = origFindingFindUnique;
        prisma.fdrReleaseRequest.findUnique = origRelFindUnique;
      }
    } finally {
      prisma.securityAuditEvent.create = origAuditCreate;
    }
  });

  // =========================================================================
  // 4. COMMITTEE EXCEPTION FAIL-CLOSED POSTURE & UI CLEANUP VERIFICATION
  // =========================================================================
  it("2.1: Disables committee exception fail-closed across capability, transaction, HTTP API, and UI", async () => {
    const scrutDir = makeDirector("usr-scrut-dir");
    const indepDir = makeDirector("usr-indep-dir");
    const fdrTarget = {
      id: "fdr-ce-1",
      institutionId: TN_SOUTH_INST.id,
      createdByUserId: "usr-maker-1",
      institution: TN_SOUTH_INST,
    };
    const relTarget = {
      id: "rel-ce-1",
      fdrId: fdrTarget.id,
      institutionId: TN_SOUTH_INST.id,
      status: "COMMITTEE_REVIEW",
      governanceVersion: 2,
      submittedByUserId: "usr-maker-1",
      scrutinizedByUserId: "usr-scrut-dir",
    };

    // Any forged/arbitrary committee payload fails closed (even for distinct director if committeeException requested)
    const maliciousPayloads = [
      {
        committeeException: true,
        committeeReference: "REF-STRING-ONLY",
        committeeExceptionJustification: "Arbitrary committee minute string without real quorum validation.",
      },
      {
        committeeException: true,
        committeeQuorumIds: ["nonexistent-user-id", "usr-applicant-id", "usr-sysadmin-id"],
        committeeExceptionJustification: "Single forged quorum array with non-eligible user IDs.",
      },
      {
        committeeException: true,
        committeeQuorumIds: ["usr-scrut-dir", "usr-scrut-dir"],
        committeeExceptionJustification: "Self-padding duplicate committee IDs attempting bypass.",
      },
      {
        committeeException: false,
        committeeReference: "SIDE-CHANNEL-REF",
        committeeExceptionJustification: "Attempting reference injection without boolean flag.",
      },
    ];

    for (const payload of maliciousPayloads) {
      const decSame = authorizeReleaseAction(scrutDir, relTarget, fdrTarget, "APPROVED", payload);
      assert.strictEqual(decSame.allowed, false);
      assert.strictEqual(decSame.code, "COMMITTEE_EXCEPTION_INVALID");
      assert.strictEqual(decSame.committeeExceptionApplied, undefined);

      const decOther = authorizeReleaseAction(indepDir, relTarget, fdrTarget, "APPROVED", payload);
      assert.strictEqual(decOther.allowed, false);
      assert.strictEqual(decOther.code, "COMMITTEE_EXCEPTION_INVALID");
    }

    // Bare scrutinizer === approver denied with SOD_VIOLATION
    const sameActor = authorizeReleaseAction(scrutDir, relTarget, fdrTarget, "APPROVED");
    assert.strictEqual(sameActor.allowed, false);
    assert.strictEqual(sameActor.code, "SOD_VIOLATION");

    // Distinct Regional Director without committeeException succeeds cleanly
    const cleanApprove = authorizeReleaseAction(indepDir, relTarget, fdrTarget, "APPROVED");
    assert.strictEqual(cleanApprove.allowed, true);
    assert.strictEqual(cleanApprove.committeeExceptionApplied, undefined);

    // Transactional & HTTP guard blocks committeeException atomically without emitting approval audit logs
    const origRelFind = prisma.fdrReleaseRequest.findUnique;
    const origTx = prisma.$transaction;
    const origSecCreate = prisma.securityAuditEvent.create;
    let txUpdateCount = 0;
    let txAuditCount = 0;

    try {
      markDatabaseReachable();
      prisma.securityAuditEvent.create = (async () => ({ id: "sec-ce-1" })) as unknown as typeof prisma.securityAuditEvent.create;
      prisma.fdrReleaseRequest.findUnique = (async () => ({
        ...relTarget,
        fdr: fdrTarget,
        institution: TN_SOUTH_INST,
        requestedAmount: 1000000,
        statutoryTenureCompleted: true,
        nocIssued: true,
        submissionDate: new Date(),
      })) as unknown as typeof prisma.fdrReleaseRequest.findUnique;
      prisma.$transaction = (async (fn: (tx: unknown) => Promise<unknown>) =>
        fn({
          fdrReleaseRequest: {
            findUnique: async () => ({
              ...relTarget,
              version: 1,
              scrutinizedAt: new Date("2026-05-01T10:00:00.000Z"),
            }),
            updateMany: async () => {
              txUpdateCount++;
              return { count: 1 };
            },
          },
          fdrInstrument: {
            findUnique: async () => ({
              id: fdrTarget.id,
              institutionId: TN_SOUTH_INST.id,
              administrativeState: "RELEASE_PENDING",
              verificationState: "VERIFIED",
              renewalState: "ORIGINAL",
              version: 1,
              createdByUserId: "usr-maker-1",
              institution: TN_SOUTH_INST,
            }),
          },
          fdrAuditLog: {
            findFirst: async () => null,
            create: async () => {
              txAuditCount++;
              return { id: "aud-ce" };
            },
          },
        })) as unknown as typeof prisma.$transaction;

      const httpCeAttempt = await dispatchHttpRoute(
        postReleaseTransition,
        "POST",
        "http://127.0.0.1:3000/api/fdr/releases/rel-ce-1",
        {
          newStatus: "APPROVED",
          remarks: "Attempting disabled committee exception",
          committeeException: true,
          committeeReference: "AICTE-COMMITTEE-01",
          committeeQuorumIds: ["usr-q1", "usr-q2"],
          committeeExceptionJustification:
            "Arbitrary quorum claim submitted to API endpoint for bypass verification.",
        },
        {
          headers: {
            "x-user-id": "usr-scrut-dir",
            "x-user-role": "scrutiny_officer",
            "x-regulatory-designation": "REGIONAL_DIRECTOR",
            "x-jurisdiction-scopes": "GLOBAL",
          },
          params: { requestId: "rel-ce-1" },
        }
      );
      assert.strictEqual(httpCeAttempt.status, 403);
      assert.strictEqual(
        (httpCeAttempt.data as { code: string }).code,
        "COMMITTEE_EXCEPTION_INVALID"
      );

      await assert.rejects(
        () =>
          transitionReleaseRequest({
            requestId: "rel-ce-1",
            newStatus: "APPROVED",
            actor: scrutDir,
            remarks: "Service layer committee exception attempt",
            committeeException: true,
            committeeReference: "AICTE-COMMITTEE-01",
            committeeExceptionJustification:
              "Service call attempting committee exception bypass directly.",
            releaseRequest: {
              id: relTarget.id,
              fdrId: fdrTarget.id,
              fdrNumber: "FDR-CE-1",
              institutionId: TN_SOUTH_INST.id,
              institutionName: "TN Inst",
              requestedAmount: 1000000,
              statutoryTenureCompleted: true,
              nocIssued: true,
              status: "COMMITTEE_REVIEW",
              submissionDate: "2026-01-01T00:00:00.000Z",
              governanceVersion: 2,
              submittedByUserId: "usr-maker-1",
              scrutinizedByUserId: "usr-scrut-dir",
              scrutinizedAt: "2026-05-01T10:00:00.000Z",
            },
            instrument: {
              id: fdrTarget.id,
              institutionId: TN_SOUTH_INST.id,
              institutionName: "TN Inst",
              fdrNumber: "FDR-CE-1",
              bankName: "SBI",
              branchName: "Chennai",
              ifscCode: "SBIN0000800",
              amount: 1000000,
              issueDate: "2020-01-01T00:00:00.000Z",
              maturityDate: "2025-01-01T00:00:00.000Z",
              tenureMonths: 60,
              interestRate: 7.2,
              jointHolderName: "AICTE",
              isLienMarked: true,
              lienConfirmedAt: "2020-01-10T00:00:00.000Z",
              verificationState: "VERIFIED",
              administrativeState: "RELEASE_PENDING",
              renewalState: "ORIGINAL",
              predecessorId: null,
              daysToMaturity: -5,
              maturityStatus: "EXPIRED",
              documentsCount: 1,
              alertsCount: 0,
              createdAt: "2020-01-01T00:00:00.000Z",
              updatedAt: "2026-01-01T00:00:00.000Z",
            },
            findings: [],
          }),
        /Committee governance exception override is disabled/
      );

      assert.strictEqual(txUpdateCount, 0);
      assert.strictEqual(txAuditCount, 0);
    } finally {
      prisma.fdrReleaseRequest.findUnique = origRelFind;
      prisma.$transaction = origTx;
      prisma.securityAuditEvent.create = origSecCreate;
    }

    // UI verification: ReleaseReadinessView must NOT expose committeeException submission controls
    const viewPath = path.resolve(
      process.cwd(),
      "src/components/fdr/ReleaseReadinessView.tsx"
    );
    const viewSource = fs.readFileSync(viewPath, "utf-8");
    assert.strictEqual(viewSource.includes("committeeException: true"), false);
    assert.strictEqual(viewSource.includes("release-committee-ref"), false);
    assert.strictEqual(viewSource.includes("Dual-Control Separation Enforced"), true);
  });

  // =========================================================================
  // 5. PRIORITY 1.5B.3.2 — DTO HARDENING, LEGACY EQUALITY BLOCKS, DB 23514 & ADMIN ISOLATION
  // =========================================================================
  it("2.2: Rejects non-boolean committee overrides, historical equality disbursements, DB 23514 trigger rollbacks, and early SYSTEM_ADMIN release probing", async () => {
    const liaison: GovernancePrincipal & AuthContext = {
      userId: "usr-liaison-pre",
      userName: "Treasury Liaison",
      userRole: "scrutiny_officer",
      accountStatus: "ACTIVE",
      regulatoryDesignation: "FINANCE_BANK_LIAISON",
      jurisdictionScopes: [ACTIVE_GLOBAL_SCOPE],
      institutionIds: [],
      hasAnyPersistedMemberships: true,
      assignedFdrIds: [],
      isRegulatoryOfficer: true,
      authSource: "database",
    };
    const fdrTarget = {
      id: "fdr-ce-pre",
      institutionId: TN_SOUTH_INST.id,
      createdByUserId: "usr-maker-1",
      institution: TN_SOUTH_INST,
    };

    // A) Legacy APPROVED release row that historically carried scrutinizedByUserId === approvedByUserId
    // MUST NOT advance to DISBURSED across authorizeReleaseAction, transitionReleaseRequest, or executeAdministrativeTransition
    const legacyEqualityApproved = {
      id: "rel-legacy-eq",
      fdrId: fdrTarget.id,
      institutionId: TN_SOUTH_INST.id,
      status: "APPROVED",
      governanceVersion: 1,
      submittedByUserId: null,
      scrutinizedByUserId: "usr-legacy-same",
      approvedByUserId: "usr-legacy-same",
      rejectedByUserId: null,
      disbursedByUserId: null,
    };
    const legacyDisburseAuthz = authorizeReleaseAction(
      liaison,
      legacyEqualityApproved,
      fdrTarget,
      "DISBURSED"
    );
    assert.strictEqual(legacyDisburseAuthz.allowed, false);
    assert.strictEqual(legacyDisburseAuthz.code, "SOD_VIOLATION");

    const origRelFind = prisma.fdrReleaseRequest.findUnique;
    const origTx = prisma.$transaction;
    const origSecCreate = prisma.securityAuditEvent.create;
    const recordedSecTypes: string[] = [];
    let relFindQueriesBySysAdmin = 0;

    try {
      markDatabaseReachable();
      prisma.securityAuditEvent.create = (async ({ data }: { data: { eventType: string } }) => {
        recordedSecTypes.push(data.eventType);
        return { id: `sec-pre-${recordedSecTypes.length}` };
      }) as unknown as typeof prisma.securityAuditEvent.create;

      // B) SYSTEM_ADMIN GET / POST /api/fdr/releases/[requestId] fails closed BEFORE querying DB (prevents existence probing)
      prisma.fdrReleaseRequest.findUnique = (async () => {
        relFindQueriesBySysAdmin++;
        return null;
      }) as unknown as typeof prisma.fdrReleaseRequest.findUnique;

      const sysHeaders = {
        "x-user-id": "usr-sysadmin-probe",
        "x-user-role": "admin",
        "x-regulatory-designation": "SYSTEM_ADMIN",
      };
      const sysGet = await dispatchHttpRoute(
        getReleaseDetail,
        "GET",
        "http://127.0.0.1:3000/api/fdr/releases/nonexistent-or-secret-id",
        undefined,
        { headers: sysHeaders, params: { requestId: "nonexistent-or-secret-id" } }
      );
      assert.strictEqual(sysGet.status, 403);
      assert.strictEqual((sysGet.data as { code: string }).code, "SOD_VIOLATION");

      const sysPost = await dispatchHttpRoute(
        postReleaseTransition,
        "POST",
        "http://127.0.0.1:3000/api/fdr/releases/nonexistent-or-secret-id",
        { newStatus: "APPROVED", remarks: "Admin trying transition" },
        { headers: sysHeaders, params: { requestId: "nonexistent-or-secret-id" } }
      );
      assert.strictEqual(sysPost.status, 403);
      assert.strictEqual((sysPost.data as { code: string }).code, "SOD_VIOLATION");
      assert.strictEqual(
        relFindQueriesBySysAdmin,
        0,
        "SYSTEM_ADMIN must be rejected before probing fdrReleaseRequest existence in DB"
      );

      // Verify ADMINISTER_INSTITUTION_GOVERNANCE capability alone never confers FDR / forensic / verify / release access
      const sysAdminPrincipal = makeSysAdmin({ userId: "usr-sysadmin-gov" });
      assert.strictEqual(
        authorizeSystemAdminAction(sysAdminPrincipal, "ADMINISTER_INSTITUTION_GOVERNANCE").allowed,
        true
      );
      assert.strictEqual(authorizeFdrAccess(sysAdminPrincipal, fdrTarget, "READ").code, "SOD_VIOLATION");
      assert.strictEqual(
        authorizeForensicAccess(sysAdminPrincipal, fdrTarget, "FORENSIC_WRITE").code,
        "SOD_VIOLATION"
      );
      assert.strictEqual(
        authorizeVerificationAction(sysAdminPrincipal, fdrTarget, "HUMAN_VERIFY").code,
        "SOD_VIOLATION"
      );
      assert.strictEqual(
        authorizeReleaseAction(sysAdminPrincipal, legacyEqualityApproved, fdrTarget, "APPROVED").code,
        "SOD_VIOLATION"
      );

      // C) Non-boolean / justification-only / malformed DTO inputs to POST /api/fdr/releases/[requestId]
      prisma.fdrReleaseRequest.findUnique = (async () => ({
        id: "rel-dto-1",
        fdrId: fdrTarget.id,
        institutionId: TN_SOUTH_INST.id,
        requestedAmount: 1000000,
        statutoryTenureCompleted: true,
        nocIssued: true,
        status: "COMMITTEE_REVIEW",
        governanceVersion: 2,
        submissionDate: new Date("2026-01-01T00:00:00.000Z"),
        submittedByUserId: "usr-maker-1",
        scrutinizedByUserId: "usr-scrut-1",
        scrutinizedAt: new Date("2026-05-01T10:00:00.000Z"),
        approvedByUserId: null,
        rejectedByUserId: null,
        disbursedByUserId: null,
        institution: { ...TN_SOUTH_INST, name: "TN Inst" },
        fdr: { id: fdrTarget.id, institutionId: TN_SOUTH_INST.id, createdByUserId: "usr-maker-1" },
      })) as unknown as typeof prisma.fdrReleaseRequest.findUnique;

      const dirHeaders = {
        "x-user-id": "usr-indep-dir",
        "x-user-role": "scrutiny_officer",
        "x-regulatory-designation": "REGIONAL_DIRECTOR",
        "x-jurisdiction-scopes": "GLOBAL",
      };

      // Coerced truthy string committeeException="true" must trigger 403 COMMITTEE_EXCEPTION_INVALID (never bypass === true)
      const coercedOverrideRes = await dispatchHttpRoute(
        postReleaseTransition,
        "POST",
        "http://127.0.0.1:3000/api/fdr/releases/rel-dto-1",
        {
          newStatus: "APPROVED",
          remarks: "Testing coerced string override",
          committeeException: "true",
        },
        { headers: dirHeaders, params: { requestId: "rel-dto-1" } }
      );
      assert.strictEqual(coercedOverrideRes.status, 403);
      assert.strictEqual(
        (coercedOverrideRes.data as { code: string }).code,
        "COMMITTEE_EXCEPTION_INVALID"
      );

      // Malformed status DTO returns 400
      const badStatusRes = await dispatchHttpRoute(
        postReleaseTransition,
        "POST",
        "http://127.0.0.1:3000/api/fdr/releases/rel-dto-1",
        { newStatus: "FAKE_STATUS", remarks: "invalid" },
        { headers: dirHeaders, params: { requestId: "rel-dto-1" } }
      );
      assert.strictEqual(badStatusRes.status, 400);

      // D) Simulate PostgreSQL trigger/CHECK SQLSTATE 23514 inside $transaction -> POST maps to 403 SOD_VIOLATION + audit event
      let instUpdates = 0;
      let auditWrites = 0;
      prisma.$transaction = (async (fn: (tx: unknown) => Promise<unknown>) =>
        fn({
          fdrReleaseRequest: {
            findUnique: async () => ({
              id: "rel-dto-1",
              fdrId: fdrTarget.id,
              institutionId: TN_SOUTH_INST.id,
              status: "COMMITTEE_REVIEW",
              version: 1,
              governanceVersion: 2,
              submittedByUserId: "usr-maker-1",
              scrutinizedByUserId: "usr-scrut-1",
              scrutinizedAt: new Date("2026-05-01T10:00:00.000Z"),
              approvedByUserId: null,
              approvedAt: null,
              rejectedByUserId: null,
              rejectedAt: null,
              disbursedByUserId: null,
              disbursedAt: null,
            }),
            updateMany: async () => {
              const pgErr = new Error(
                "Release SoD violation: scrutinizedByUserId cannot equal approvedByUserId"
              ) as Error & { code?: string };
              pgErr.code = "23514";
              throw pgErr;
            },
          },
          fdrInstrument: {
            findUnique: async () => ({
              id: fdrTarget.id,
              institutionId: TN_SOUTH_INST.id,
              administrativeState: "RELEASE_PENDING",
              verificationState: "VERIFIED",
              renewalState: "ORIGINAL",
              version: 1,
              createdByUserId: "usr-maker-1",
              institution: TN_SOUTH_INST,
              fdrNumber: "FDR-CE-PRE",
              maturityDate: new Date("2020-01-01T00:00:00.000Z"),
              amount: 1000000,
              bankName: "SBI",
              branchName: "Chennai",
              ifscCode: "SBIN0000800",
              issueDate: new Date("2015-01-01T00:00:00.000Z"),
              tenureMonths: 60,
              interestRate: 7.2,
              jointHolderName: "AICTE",
              isLienMarked: true,
              lienConfirmedAt: new Date("2015-01-10T00:00:00.000Z"),
              predecessorId: null,
              createdAt: new Date("2015-01-01T00:00:00.000Z"),
              updatedAt: new Date("2026-01-01T00:00:00.000Z"),
              documents: [],
              alerts: [],
            }),
            updateMany: async () => {
              instUpdates++;
              return { count: 1 };
            },
          },
          fdrRiskFinding: { findMany: async () => [] },
          fdrAuditLog: {
            findFirst: async () => null,
            create: async () => {
              auditWrites++;
              return { id: "aud-never" };
            },
          },
        })) as unknown as typeof prisma.$transaction;

      // Also mock outer prisma lookups used in transitionReleaseRequest before tx
      const origInstFind = prisma.fdrInstrument.findUnique;
      const origFindingFind = prisma.fdrRiskFinding.findMany;
      try {
        prisma.fdrInstrument.findUnique = (async () => ({
          id: fdrTarget.id,
          institutionId: TN_SOUTH_INST.id,
          fdrNumber: "FDR-CE-PRE",
          bankName: "SBI",
          branchName: "Chennai",
          ifscCode: "SBIN0000800",
          amount: 1000000,
          issueDate: new Date("2015-01-01T00:00:00.000Z"),
          maturityDate: new Date("2020-01-01T00:00:00.000Z"),
          tenureMonths: 60,
          interestRate: 7.2,
          jointHolderName: "AICTE",
          isLienMarked: true,
          lienConfirmedAt: new Date("2015-01-10T00:00:00.000Z"),
          verificationState: "VERIFIED",
          administrativeState: "RELEASE_PENDING",
          renewalState: "ORIGINAL",
          predecessorId: null,
          createdByUserId: "usr-maker-1",
          createdAt: new Date("2015-01-01T00:00:00.000Z"),
          updatedAt: new Date("2026-01-01T00:00:00.000Z"),
          institution: { ...TN_SOUTH_INST, name: "TN Inst" },
          documents: [{ id: "doc-1" }],
          alerts: [],
        })) as unknown as typeof prisma.fdrInstrument.findUnique;
        prisma.fdrRiskFinding.findMany = (async () => []) as unknown as typeof prisma.fdrRiskFinding.findMany;

        const dbRejectedPost = await dispatchHttpRoute(
          postReleaseTransition,
          "POST",
          "http://127.0.0.1:3000/api/fdr/releases/rel-dto-1",
          { newStatus: "APPROVED", remarks: "Simulated DB 23514 trigger test" },
          { headers: dirHeaders, params: { requestId: "rel-dto-1" } }
        );
        assert.strictEqual(dbRejectedPost.status, 403);
        assert.strictEqual((dbRejectedPost.data as { code: string }).code, "SOD_VIOLATION");
        assert.strictEqual(instUpdates, 0);
        assert.strictEqual(auditWrites, 0);

        // E) executeAdministrativeTransition("RELEASED") blocks historical equal scrutinizer/approver or direct approver transition
        prisma.$transaction = (async (fn: (tx: unknown) => Promise<unknown>) =>
          fn({
            fdrInstrument: {
              findUnique: async () => ({
                id: fdrTarget.id,
                institutionId: TN_SOUTH_INST.id,
                fdrNumber: "FDR-CE-PRE",
                verificationState: "VERIFIED",
                administrativeState: "RELEASE_PENDING",
                renewalState: "ORIGINAL",
                version: 1,
                createdByUserId: "usr-maker-1",
                institution: TN_SOUTH_INST,
              }),
            },
            fdrReleaseRequest: {
              findUnique: async () => legacyEqualityApproved,
            },
          })) as unknown as typeof prisma.$transaction;

        await assert.rejects(
          () =>
            executeAdministrativeTransition({
              fdrId: fdrTarget.id,
              targetState: "RELEASED",
              actor: liaison,
              reason: "Attempt releasing legacy equality petition directly",
              releaseRequestId: legacyEqualityApproved.id,
            }),
          /equal scrutinizer and approver identity/
        );
      } finally {
        prisma.fdrInstrument.findUnique = origInstFind;
        prisma.fdrRiskFinding.findMany = origFindingFind;
      }
    } finally {
      prisma.fdrReleaseRequest.findUnique = origRelFind;
      prisma.$transaction = origTx;
      prisma.securityAuditEvent.create = origSecCreate;
    }
  });
});
