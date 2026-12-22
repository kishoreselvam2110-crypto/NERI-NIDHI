/**
 * PRIORITY 1.5B.3 — DURABLE RUNTIME GOVERNANCE, CAPABILITIES, JURISDICTION,
 * AND SEPARATION-OF-DUTIES (SoD) TEST SUITE
 *
 * Offline / Mocked Test Tier (ZERO connection to shared Supabase or unmigrated local DB):
 * All DB delegates touched inside HTTP or transaction tests are cleanly stubbed in-memory
 * and restored inside `finally` blocks so other parallel/sequential test suites remain isolated.
 */

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { register } from "node:module";
import prisma, { markDatabaseReachable, markDatabaseUnreachable } from "../../db.ts";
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
  matchesJurisdictionScope,
  resolveActiveMembershipsForPrincipal,
  resolveVerifiedIdentity,
  validateRoleDesignationConsistency,
  type GovernancePrincipal,
  type InstitutionTarget,
} from "../capabilities.ts";
import {
  resolveAuthContext,
  resolveAuthContextResult,
  type AuthContext,
} from "../auth.ts";
import {
  createSession,
  SESSION_COOKIE_NAME,
  verifySessionTokenDurableResult,
} from "../../auth/session.ts";
import {
  createFdrInstrumentAtomic,
  createReleaseRequestAtomic,
  evaluateVerifiedRegisterEligibility,
  executeFdrRenewalReplacement,
  executeVerificationTransition,
} from "../lifecycleStateMachine.ts";
import {
  assignReviewerToInstrument,
  transitionReleaseRequest,
} from "../lifecycleService.ts";
import {
  getCachedSyncResponse,
  setCachedSyncResponse,
} from "../syncCache.ts";

register("../testHarness/loader.mjs", import.meta.url);

const { GET: getSync, POST: postSync } = await import("@/app/api/fdr/sync/route");
const { POST: postReleaseTransition } = await import(
  "@/app/api/fdr/releases/[requestId]/route"
);
const { GET: getReportsExport } = await import("@/app/api/fdr/reports/export/route");

const ACTIVE_WINDOW = {
  status: "ACTIVE" as const,
  effectiveFrom: "2025-01-01T00:00:00.000Z",
  effectiveTo: null,
};

const GLOBAL_SCOPE = {
  id: "scope-global-1",
  scopeType: "GLOBAL" as const,
  ...ACTIVE_WINDOW,
};

const TN_SOUTH_INST: InstitutionTarget = {
  id: "inst-tn-south-01",
  regionCode: "SOUTH",
  state: "Tamil Nadu",
  district: "Chennai",
  verificationStatus: "VERIFIED",
};

const MH_WEST_INST: InstitutionTarget = {
  id: "inst-mh-west-02",
  regionCode: "WEST",
  state: "Maharashtra",
  district: "Pune",
  verificationStatus: "VERIFIED",
};

function makeOfficer(
  overrides: Partial<GovernancePrincipal> & Pick<GovernancePrincipal, "userId">
): GovernancePrincipal & AuthContext {
  return {
    userName: overrides.userName ?? overrides.userId,
    userRole: overrides.userRole ?? "scrutiny_officer",
    accountStatus: overrides.accountStatus ?? "ACTIVE",
    regulatoryDesignation:
      overrides.regulatoryDesignation === undefined
        ? "SCRUTINY_OFFICER"
        : overrides.regulatoryDesignation,
    jurisdictionScopes: overrides.jurisdictionScopes ?? [GLOBAL_SCOPE],
    assignedFdrIds: overrides.assignedFdrIds ?? [],
    isRegulatoryOfficer: overrides.isRegulatoryOfficer ?? true,
    institutionId: overrides.institutionId,
    institutionIds: overrides.institutionIds ?? [],
    activeMemberships: overrides.activeMemberships,
    hasAnyPersistedMemberships: overrides.hasAnyPersistedMemberships,
    authSource: overrides.authSource ?? "database",
    ...overrides,
  };
}

describe("Priority 1.5B.3 — Runtime Governance, Capabilities, Jurisdiction & SoD", () => {
  // =========================================================================
  // 1. ROLE / DESIGNATION CONSISTENCY & ACCOUNT STATUS VALIDATION
  // =========================================================================
  it("1.1: Enforces exact 2VL role-designation consistency and ACTIVE accountStatus fail-closed", () => {
    assert.strictEqual(validateRoleDesignationConsistency("applicant", null).valid, true);
    assert.strictEqual(validateRoleDesignationConsistency("applicant", undefined).valid, true);
    assert.strictEqual(
      validateRoleDesignationConsistency("applicant", "SCRUTINY_OFFICER").valid,
      false
    );

    assert.strictEqual(validateRoleDesignationConsistency("admin", "SYSTEM_ADMIN").valid, true);
    assert.strictEqual(validateRoleDesignationConsistency("admin", null).valid, false);
    assert.strictEqual(
      validateRoleDesignationConsistency("admin", "REGIONAL_DIRECTOR").valid,
      false
    );

    assert.strictEqual(
      validateRoleDesignationConsistency("evc_inspector", "EVC_FIELD_INSPECTOR").valid,
      true
    );
    assert.strictEqual(
      validateRoleDesignationConsistency("evc_inspector", "SCRUTINY_OFFICER").valid,
      false
    );

    for (const d of [
      "SCRUTINY_OFFICER",
      "REGIONAL_DIRECTOR",
      "CENTRAL_AUDIT_INSPECTOR",
      "FINANCE_BANK_LIAISON",
      "ASSIGNED_REVIEWER",
    ] as const) {
      assert.strictEqual(validateRoleDesignationConsistency("scrutiny_officer", d).valid, true);
    }
    assert.strictEqual(validateRoleDesignationConsistency("scrutiny_officer", null).valid, false);
    assert.strictEqual(
      validateRoleDesignationConsistency("scrutiny_officer", "SYSTEM_ADMIN").valid,
      false
    );

    const suspendedAdmin = resolveVerifiedIdentity(
      makeOfficer({
        userId: "usr-susp",
        userRole: "admin",
        regulatoryDesignation: "SYSTEM_ADMIN",
        accountStatus: "SUSPENDED",
      })
    );
    assert.strictEqual(suspendedAdmin.valid, false);
    assert.strictEqual(suspendedAdmin.code, "ACCOUNT_NOT_ACTIVE");

    const lockedOfficer = resolveVerifiedIdentity(
      makeOfficer({
        userId: "usr-lock",
        accountStatus: "LOCKED",
      })
    );
    assert.strictEqual(lockedOfficer.valid, false);
    assert.strictEqual(lockedOfficer.code, "ACCOUNT_NOT_ACTIVE");
  });

  // =========================================================================
  // 2. FAIL-CLOSED DURABLE SESSION VERIFICATION ON DB OUTAGE & REVOCATIONS
  // =========================================================================
  it("1.2: verifySessionTokenDurableResult fails closed with DATABASE_UNAVAILABLE on outage (zero cookie fallback)", async () => {
    const { token } = createSession({
      userId: "usr-db-outage-1",
      email: "officer.outage@aicte.test",
      role: "scrutiny_officer",
      regulatoryDesignation: "SCRUTINY_OFFICER",
      accountStatus: "ACTIVE",
      jurisdictionScopes: [GLOBAL_SCOPE],
      isRegulatoryOfficer: true,
    });

    const origFindUnique = prisma.user.findUnique;
    const origRevokedFindUnique = prisma.revokedSession.findUnique;
    try {
      markDatabaseReachable();
      prisma.revokedSession.findUnique = (async () => {
        const err = new Error("P1001: Can't reach database server") as Error & { code?: string };
        err.code = "P1001";
        throw err;
      }) as unknown as typeof prisma.revokedSession.findUnique;

      const res = await verifySessionTokenDurableResult(token);
      assert.strictEqual(res.status, "DATABASE_UNAVAILABLE");

      // Also verify HTTP route resolution maps DB outage to 503 via requireApiAuth
      const httpReq = new Request("http://127.0.0.1:3000/api/fdr/sync", {
        headers: { cookie: `${SESSION_COOKIE_NAME}=${token}` },
      });
      const authRes = await resolveAuthContextResult(httpReq);
      assert.strictEqual(authRes.status, "DATABASE_UNAVAILABLE");
    } finally {
      prisma.user.findUnique = origFindUnique;
      prisma.revokedSession.findUnique = origRevokedFindUnique;
      markDatabaseReachable();
    }
  });

  it("1.3: Rejects SUSPENDED DB users, version mismatches, and invalid role/designation DB rows fail-closed", async () => {
    const { token } = createSession({
      userId: "usr-ver-test",
      email: "ver@aicte.test",
      role: "scrutiny_officer",
      regulatoryDesignation: "SCRUTINY_OFFICER",
      accountStatus: "ACTIVE",
      sessionVersion: 3,
      isRegulatoryOfficer: true,
    });

    const origRevokedFindUnique = prisma.revokedSession.findUnique;
    const origAuthSessionFindUnique = prisma.authSession.findUnique;
    const origUserFindUnique = prisma.user.findUnique;
    const origSecCreate = prisma.securityAuditEvent.create;

    try {
      markDatabaseReachable();
      prisma.revokedSession.findUnique = (async () => null) as unknown as typeof prisma.revokedSession.findUnique;
      prisma.authSession.findUnique = (async () => ({
        id: "auth-sess-1",
        expiresAt: new Date(Date.now() + 3600_000),
        revokedAt: null,
        sessionVersion: 3,
        roleSnapshot: "scrutiny_officer",
        designationSnapshot: "SCRUTINY_OFFICER",
      })) as unknown as typeof prisma.authSession.findUnique;
      prisma.securityAuditEvent.create = (async () => ({ id: "sec-1" })) as unknown as typeof prisma.securityAuditEvent.create;

      // Case A: SUSPENDED account in DB
      prisma.user.findUnique = (async () => ({
        id: "usr-ver-test",
        email: "ver@aicte.test",
        displayName: "Suspended Officer",
        role: "scrutiny_officer",
        accountStatus: "SUSPENDED",
        regulatoryDesignation: "SCRUTINY_OFFICER",
        sessionVersion: 3,
        tokenValidAfter: new Date("2025-01-01T00:00:00.000Z"),
        institutions: [],
        memberships: [],
        jurisdictionScopes: [GLOBAL_SCOPE],
        assignedFdrReviews: [],
      })) as unknown as typeof prisma.user.findUnique;

      const suspRes = await verifySessionTokenDurableResult(token);
      assert.strictEqual(suspRes.status, "UNAUTHENTICATED");

      // Case B: Session version incremented after password/role/membership governance revocation
      prisma.user.findUnique = (async () => ({
        id: "usr-ver-test",
        email: "ver@aicte.test",
        displayName: "Active Officer",
        role: "scrutiny_officer",
        accountStatus: "ACTIVE",
        regulatoryDesignation: "SCRUTINY_OFFICER",
        sessionVersion: 4,
        tokenValidAfter: new Date("2025-01-01T00:00:00.000Z"),
        institutions: [],
        memberships: [],
        jurisdictionScopes: [GLOBAL_SCOPE],
        assignedFdrReviews: [],
      })) as unknown as typeof prisma.user.findUnique;

      const staleVerRes = await verifySessionTokenDurableResult(token);
      assert.strictEqual(staleVerRes.status, "UNAUTHENTICATED");

      // Case C: Corrupted DB role/designation pair rejected fail-closed
      prisma.user.findUnique = (async () => ({
        id: "usr-ver-test",
        email: "ver@aicte.test",
        displayName: "Corrupt Role Officer",
        role: "applicant",
        accountStatus: "ACTIVE",
        regulatoryDesignation: "SCRUTINY_OFFICER",
        sessionVersion: 3,
        tokenValidAfter: new Date("2025-01-01T00:00:00.000Z"),
        institutions: [],
        memberships: [],
        jurisdictionScopes: [],
        assignedFdrReviews: [],
      })) as unknown as typeof prisma.user.findUnique;

      const corruptRes = await verifySessionTokenDurableResult(token);
      assert.strictEqual(corruptRes.status, "UNAUTHENTICATED");
    } finally {
      prisma.revokedSession.findUnique = origRevokedFindUnique;
      prisma.authSession.findUnique = origAuthSessionFindUnique;
      prisma.user.findUnique = origUserFindUnique;
      prisma.securityAuditEvent.create = origSecCreate;
      markDatabaseReachable();
    }
  });

  // =========================================================================
  // 3. ZERO-ROW LEGACY OWNERSHIP PRECEDENCE & INSTITUTION MEMBERSHIP WINDOWS
  // =========================================================================
  it("2.1: Enforces zero-row legacy ownership precedence and membership sub-role/status bounds", () => {
    const now = new Date("2026-06-15T12:00:00.000Z");

    // Zero persisted memberships => legacy owner field grants access
    const legacyOwner: GovernancePrincipal = {
      userId: "usr-legacy",
      userRole: "applicant",
      regulatoryDesignation: null,
      accountStatus: "ACTIVE",
      institutionId: "inst-tn-south-01",
      institutionIds: ["inst-tn-south-01"],
      activeMemberships: [],
      hasAnyPersistedMemberships: false,
      isRegulatoryOfficer: false,
      authSource: "database",
    };
    const legacyResolved = resolveActiveMembershipsForPrincipal(legacyOwner, now);
    assert.strictEqual(legacyResolved.legacyFallbackIds.has("inst-tn-south-01"), true);
    assert.strictEqual(
      authorizeInstitutionAccess(legacyOwner, TN_SOUTH_INST, "CREATE_FDR", now).allowed,
      true
    );

    // Non-empty membership history (even REVOKED) completely disables legacy ownership fallback
    const revokedMemberWithLegacyField: GovernancePrincipal = {
      ...legacyOwner,
      hasAnyPersistedMemberships: true,
      activeMemberships: [
        {
          institutionId: "inst-tn-south-01",
          membershipRole: "INSTITUTION_ADMIN",
          status: "REVOKED",
          effectiveFrom: "2025-01-01T00:00:00.000Z",
          effectiveTo: null,
        },
      ],
    };
    const revokedRes = resolveActiveMembershipsForPrincipal(revokedMemberWithLegacyField, now);
    assert.strictEqual(revokedRes.legacyFallbackIds.size, 0);
    assert.strictEqual(revokedRes.activeInstitutionIds.size, 0);
    assert.strictEqual(
      authorizeInstitutionAccess(revokedMemberWithLegacyField, TN_SOUTH_INST, "READ", now).allowed,
      false
    );

    // Active within-window INSTITUTION_FINANCE_OFFICER can READ/CREATE_FDR/EXPORT_REPORT
    // but cannot ADMINISTER_INSTITUTION or MANAGE_MEMBERSHIPS
    const financeMember: GovernancePrincipal = {
      userId: "usr-fin-inst",
      userRole: "applicant",
      regulatoryDesignation: null,
      accountStatus: "ACTIVE",
      hasAnyPersistedMemberships: true,
      activeMemberships: [
        {
          institutionId: "inst-tn-south-01",
          membershipRole: "INSTITUTION_FINANCE_OFFICER",
          status: "ACTIVE",
          effectiveFrom: "2025-01-01T00:00:00.000Z",
          effectiveTo: "2027-01-01T00:00:00.000Z",
        },
      ],
      isRegulatoryOfficer: false,
      authSource: "database",
    };
    assert.strictEqual(
      authorizeInstitutionAccess(financeMember, TN_SOUTH_INST, "CREATE_FDR", now).allowed,
      true
    );
    assert.strictEqual(
      authorizeInstitutionAccess(financeMember, TN_SOUTH_INST, "MANAGE_MEMBERSHIPS", now).allowed,
      false
    );
    assert.strictEqual(
      authorizeMembershipAdministration(financeMember, TN_SOUTH_INST, undefined, now).allowed,
      false
    );

    // Suspended institution blocks CREATE_FDR
    const suspendedInst: InstitutionTarget = { ...TN_SOUTH_INST, verificationStatus: "SUSPENDED" };
    const suspCreate = authorizeInstitutionAccess(financeMember, suspendedInst, "CREATE_FDR", now);
    assert.strictEqual(suspCreate.allowed, false);
    assert.strictEqual(suspCreate.code, "INSTITUTION_STATUS_BLOCKED");
  });

  // =========================================================================
  // 4. REGULATORY JURISDICTION BOUNDARIES & GEOGRAPHIC MATCHING
  // =========================================================================
  it("2.2: Fail-closed jurisdiction checks enforce REGION, STATE, DISTRICT, and effective windows", () => {
    const now = new Date("2026-06-15T12:00:00.000Z");

    const unscopedOfficer = makeOfficer({
      userId: "usr-unscoped",
      jurisdictionScopes: [],
    });
    assert.strictEqual(
      authorizeInstitutionAccess(unscopedOfficer, TN_SOUTH_INST, "READ", now).code,
      "JURISDICTION_DENIED"
    );
    assert.deepStrictEqual(buildJurisdictionInstitutionWhereClause(unscopedOfficer, now), {
      id: { in: [] },
    });

    const southOfficer = makeOfficer({
      userId: "usr-south-only",
      jurisdictionScopes: [
        {
          id: "scope-south",
          scopeType: "REGION",
          regionCode: "SOUTH",
          ...ACTIVE_WINDOW,
        },
        {
          id: "scope-expired-west",
          scopeType: "REGION",
          regionCode: "WEST",
          status: "ACTIVE",
          effectiveFrom: "2024-01-01T00:00:00.000Z",
          effectiveTo: "2025-12-31T00:00:00.000Z",
        },
        {
          id: "scope-revoked-global",
          scopeType: "GLOBAL",
          status: "REVOKED",
          effectiveFrom: "2024-01-01T00:00:00.000Z",
          revokedAt: "2026-01-01T00:00:00.000Z",
        },
      ],
    });

    assert.strictEqual(
      authorizeInstitutionAccess(southOfficer, TN_SOUTH_INST, "READ", now).allowed,
      true
    );
    const westDenied = authorizeInstitutionAccess(southOfficer, MH_WEST_INST, "READ", now);
    assert.strictEqual(westDenied.allowed, false);
    assert.strictEqual(westDenied.code, "JURISDICTION_DENIED");

    assert.strictEqual(
      matchesJurisdictionScope(
        {
          scopeType: "DISTRICT",
          state: "Tamil Nadu",
          district: "Chennai",
          ...ACTIVE_WINDOW,
        },
        TN_SOUTH_INST,
        now
      ),
      true
    );
    assert.strictEqual(
      matchesJurisdictionScope(
        {
          scopeType: "DISTRICT",
          state: "Tamil Nadu",
          district: "Coimbatore",
          ...ACTIVE_WINDOW,
        },
        TN_SOUTH_INST,
        now
      ),
      false
    );
  });

  // =========================================================================
  // 5. ASSIGNED_REVIEWER EXACT FDR BOUNDARY & CONFLICT-OF-INTEREST BLOCK
  // =========================================================================
  it("2.3: Restricts ASSIGNED_REVIEWER strictly to assigned active FDRs and blocks institution COI", () => {
    const reviewer = makeOfficer({
      userId: "usr-ext-rev",
      regulatoryDesignation: "ASSIGNED_REVIEWER",
      jurisdictionScopes: [],
      assignedFdrIds: ["fdr-assigned-01"],
    });

    // Cannot enumerate institution wholesale
    const instAttempt = authorizeInstitutionAccess(reviewer, TN_SOUTH_INST, "READ");
    assert.strictEqual(instAttempt.allowed, false);
    assert.strictEqual(instAttempt.code, "ASSIGNMENT_SCOPE_DENIED");

    // Can read & run forensic pipeline strictly on fdr-assigned-01
    assert.strictEqual(
      authorizeFdrAccess(reviewer, { id: "fdr-assigned-01", institutionId: TN_SOUTH_INST.id }, "READ")
        .allowed,
      true
    );
    assert.strictEqual(
      authorizeForensicAccess(
        reviewer,
        { id: "fdr-assigned-01", institutionId: TN_SOUTH_INST.id },
        "RUN_PIPELINE"
      ).allowed,
      true
    );

    // Sibling FDR in the SAME institution is blocked!
    const siblingAttempt = authorizeFdrAccess(
      reviewer,
      { id: "fdr-sibling-02", institutionId: TN_SOUTH_INST.id },
      "READ"
    );
    assert.strictEqual(siblingAttempt.allowed, false);
    assert.strictEqual(siblingAttempt.code, "ASSIGNMENT_SCOPE_DENIED");

    // ASSIGNED_REVIEWER cannot adjudicate findings, bank-verify, or touch releases
    assert.strictEqual(
      authorizeForensicAccess(
        reviewer,
        { id: "fdr-assigned-01", institutionId: TN_SOUTH_INST.id },
        "RESOLVE_FINDING"
      ).allowed,
      false
    );
    assert.strictEqual(
      authorizeVerificationAction(
        reviewer,
        { id: "fdr-assigned-01", institutionId: TN_SOUTH_INST.id },
        "HUMAN_VERIFY"
      ).allowed,
      false
    );

    // Conflict-of-interest: institutional affiliation blocks assigned FDR access even if in assignedFdrIds
    const conflictedReviewer = makeOfficer({
      userId: "usr-conflicted-rev",
      regulatoryDesignation: "ASSIGNED_REVIEWER",
      jurisdictionScopes: [],
      assignedFdrIds: ["fdr-assigned-01"],
      hasAnyPersistedMemberships: true,
      activeMemberships: [
        {
          institutionId: TN_SOUTH_INST.id,
          membershipRole: "INSTITUTION_FINANCE_OFFICER",
          ...ACTIVE_WINDOW,
        },
      ],
    });
    const coiRes = authorizeFdrAccess(
      conflictedReviewer,
      { id: "fdr-assigned-01", institutionId: TN_SOUTH_INST.id },
      "READ"
    );
    assert.strictEqual(coiRes.allowed, false);
    assert.strictEqual(coiRes.code, "SOD_VIOLATION");
  });

  // =========================================================================
  // 6. SYSTEM_ADMIN & EVC_FIELD_INSPECTOR SEGREGATION + CREATOR SoD
  // =========================================================================
  it("3.1: Segregates SYSTEM_ADMIN and EVC_FIELD_INSPECTOR from verification, forensics, and release decisions", () => {
    const sysAdmin = makeOfficer({
      userId: "usr-sysadmin",
      userRole: "admin",
      regulatoryDesignation: "SYSTEM_ADMIN",
    });
    const evcInspector = makeOfficer({
      userId: "usr-evc",
      userRole: "evc_inspector",
      regulatoryDesignation: "EVC_FIELD_INSPECTOR",
    });
    const fdrTarget = {
      id: "fdr-001",
      institutionId: TN_SOUTH_INST.id,
      createdByUserId: "usr-inst-creator",
      institution: TN_SOUTH_INST,
    };

    // SYSTEM_ADMIN has explicit admin capabilities even with zero jurisdiction scopes,
    // while strictly isolated from institutional financial/FDR reads & assignments.
    const unscopedSysAdmin = { ...sysAdmin, jurisdictionScopes: [] };
    assert.strictEqual(authorizeFdrAccess(sysAdmin, fdrTarget, "READ").allowed, false);
    assert.strictEqual(authorizeFdrAccess(sysAdmin, fdrTarget, "READ").code, "SOD_VIOLATION");
    assert.strictEqual(authorizeFdrAccess(sysAdmin, fdrTarget, "ASSIGN_REVIEWER").allowed, false);
    assert.strictEqual(authorizeFdrAccess(evcInspector, fdrTarget, "READ").allowed, true);
    assert.strictEqual(authorizeJurisdictionAdministration(unscopedSysAdmin).allowed, true);
    assert.strictEqual(
      authorizeSystemAdminAction(unscopedSysAdmin, "MANAGE_ACCOUNTS").allowed,
      true
    );
    assert.strictEqual(
      authorizeMembershipAdministration(unscopedSysAdmin, TN_SOUTH_INST).allowed,
      true
    );
    assert.strictEqual(authorizeJurisdictionAdministration(evcInspector).allowed, false);

    // Financial/forensic/verification write mutations blocked by SoD/capability
    for (const actor of [sysAdmin, evcInspector]) {
      assert.strictEqual(authorizeVerificationAction(actor, fdrTarget, "BANK_VERIFY").allowed, false);
      assert.strictEqual(authorizeVerificationAction(actor, fdrTarget, "HUMAN_VERIFY").allowed, false);
      assert.strictEqual(authorizeForensicAccess(actor, fdrTarget, "RESOLVE_FINDING").allowed, false);
      assert.strictEqual(authorizeForensicAccess(actor, fdrTarget, "FORENSIC_WRITE").allowed, false);
      assert.strictEqual(authorizeForensicAccess(actor, fdrTarget, "DELETE_DOCUMENT").allowed, false);
      assert.strictEqual(authorizeFdrAccess(actor, fdrTarget, "SUBMIT_RENEWAL").allowed, false);
      assert.strictEqual(authorizeFdrAccess(actor, fdrTarget, "CONFIRM_LIEN").allowed, false);
    }

    // Creator SoD: FDR registrar cannot approve or adjudicate their own instrument
    const creatorOfficer = makeOfficer({
      userId: "usr-creator-officer",
      regulatoryDesignation: "SCRUTINY_OFFICER",
    });
    const ownFdr = { ...fdrTarget, createdByUserId: "usr-creator-officer" };
    const selfVerify = authorizeVerificationAction(creatorOfficer, ownFdr, "HUMAN_VERIFY");
    assert.strictEqual(selfVerify.allowed, false);
    assert.strictEqual(selfVerify.code, "SOD_VIOLATION");

    const selfAdjudicate = authorizeForensicAccess(creatorOfficer, ownFdr, "RESOLVE_FINDING");
    assert.strictEqual(selfAdjudicate.allowed, false);
    assert.strictEqual(selfAdjudicate.code, "SOD_VIOLATION");

    const selfEligibility = evaluateVerifiedRegisterEligibility({
      instrument: {
        id: "fdr-001",
        institutionId: TN_SOUTH_INST.id,
        createdByUserId: "usr-creator-officer",
        verificationState: "PENDING",
        administrativeState: "PLEDGED_ACTIVE",
        renewalState: "ORIGINAL",
        isLienMarked: true,
      },
      documents: [
        {
          id: "doc-1",
          documentType: "FDR_CERTIFICATE_SCAN",
          storageKey: "k-1",
          sha256Checksum: "abc123",
        },
      ],
      riskFindings: [],
      bankVerifications: [
        {
          id: "bv-1",
          providerKey: "SBI_CORP",
          providerMode: "PRODUCTION_LIVE",
          responseOutcome: "EXTERNAL_VERIFIED",
          isLienConfirmed: true,
        },
      ],
      actor: creatorOfficer,
    });
    assert.strictEqual(selfEligibility.eligible, false);
    assert.strictEqual(selfEligibility.humanApprovalAuthorized, false);
  });

  // =========================================================================
  // 7. PAIRWISE RELEASE SoD & FORMAL COMMITTEE EXCEPTION GOVERNANCE
  // =========================================================================
  it("3.2: Enforces pairwise release SoD (submitter/scrutinizer/approver/disburser) and committee exception path", () => {
    const instApplicant: GovernancePrincipal = {
      userId: "usr-submitter",
      userRole: "applicant",
      regulatoryDesignation: null,
      accountStatus: "ACTIVE",
      institutionId: TN_SOUTH_INST.id,
      institutionIds: [TN_SOUTH_INST.id],
      isRegulatoryOfficer: false,
      authSource: "database",
    };
    const scrutinizer = makeOfficer({
      userId: "usr-scrutiny-1",
      regulatoryDesignation: "SCRUTINY_OFFICER",
    });
    const directorA = makeOfficer({
      userId: "usr-dir-1",
      regulatoryDesignation: "REGIONAL_DIRECTOR",
    });
    const directorB = makeOfficer({
      userId: "usr-dir-2",
      regulatoryDesignation: "REGIONAL_DIRECTOR",
    });
    const treasury = makeOfficer({
      userId: "usr-treasury-1",
      regulatoryDesignation: "FINANCE_BANK_LIAISON",
    });
    const sysAdmin = makeOfficer({
      userId: "usr-admin-sod",
      userRole: "admin",
      regulatoryDesignation: "SYSTEM_ADMIN",
    });

    const fdrTarget = {
      id: "fdr-rel-1",
      institutionId: TN_SOUTH_INST.id,
      institution: TN_SOUTH_INST,
    };

    // Only institutional applicant can submit release petition
    assert.strictEqual(authorizeReleaseAction(instApplicant, null, fdrTarget, "SUBMIT").allowed, true);
    assert.strictEqual(authorizeReleaseAction(scrutinizer, null, fdrTarget, "SUBMIT").allowed, false);

    // Submitter cannot advance or decide own release
    const submittedRel = {
      id: "rel-1",
      fdrId: fdrTarget.id,
      institutionId: fdrTarget.institutionId,
      status: "SUBMITTED",
      governanceVersion: 2,
      submittedByUserId: "usr-submitter",
    };
    assert.strictEqual(
      authorizeReleaseAction(scrutinizer, submittedRel, fdrTarget, "UNDER_SCRUTINY").allowed,
      true
    );

    // Scrutinizer (even if Regional Director) cannot approve own scrutinized petition;
    // committee exception path fails closed pending an approved quorum specification.
    const scrutinizedByDirA = {
      ...submittedRel,
      status: "COMMITTEE_REVIEW",
      scrutinizedByUserId: "usr-dir-1",
    };
    const selfApproveFail = authorizeReleaseAction(directorA, scrutinizedByDirA, fdrTarget, "APPROVED");
    assert.strictEqual(selfApproveFail.allowed, false);
    assert.strictEqual(selfApproveFail.code, "SOD_VIOLATION");

    // Attempting committee exception override (even with reference & >=20 char justification) must fail closed
    const incompleteException = authorizeReleaseAction(
      directorA,
      scrutinizedByDirA,
      fdrTarget,
      "APPROVED",
      {
        committeeException: true,
        committeeReference: "FC-2026-01",
        committeeExceptionJustification: "Too short",
      }
    );
    assert.strictEqual(incompleteException.allowed, false);
    assert.strictEqual(incompleteException.code, "COMMITTEE_EXCEPTION_INVALID");

    const disabledException = authorizeReleaseAction(
      directorA,
      scrutinizedByDirA,
      fdrTarget,
      "APPROVED",
      {
        committeeException: true,
        committeeReference: "AICTE-EC-2026-09",
        committeeExceptionJustification:
          "Urgent standing committee quorum clearance recorded under minute #AICTE-EC-2026-09.",
      }
    );
    assert.strictEqual(disabledException.allowed, false);
    assert.strictEqual(disabledException.code, "COMMITTEE_EXCEPTION_INVALID");

    // Independent director approves cleanly without exception
    const independentApprove = authorizeReleaseAction(directorB, scrutinizedByDirA, fdrTarget, "APPROVED");
    assert.strictEqual(independentApprove.allowed, true);
    assert.strictEqual(independentApprove.committeeExceptionApplied, undefined);

    // SYSTEM_ADMIN never approves or disburses
    assert.strictEqual(
      authorizeReleaseAction(sysAdmin, scrutinizedByDirA, fdrTarget, "APPROVED").code,
      "SOD_VIOLATION"
    );

    // Approver/Scrutinizer cannot execute treasury disbursement (approvedByUserId !== disbursedByUserId)
    const approvedRel = {
      ...scrutinizedByDirA,
      status: "APPROVED",
      approvedByUserId: "usr-dir-2",
    };
    assert.strictEqual(
      authorizeReleaseAction(directorB, approvedRel, fdrTarget, "DISBURSED").allowed,
      false
    );
    assert.strictEqual(
      authorizeReleaseAction(treasury, approvedRel, fdrTarget, "DISBURSED").allowed,
      true
    );

    // Dual-role liaison who ALSO approved cannot disburse!
    const dualApproverTreasury = makeOfficer({
      userId: "usr-dir-2",
      regulatoryDesignation: "FINANCE_BANK_LIAISON",
    });
    const sameUserDisburse = authorizeReleaseAction(
      dualApproverTreasury,
      approvedRel,
      fdrTarget,
      "DISBURSED"
    );
    assert.strictEqual(sameUserDisburse.allowed, false);
    assert.strictEqual(sameUserDisburse.code, "SOD_VIOLATION");
  });

  it("3.3: transitionReleaseRequest persists committee exception audit logs & enforces missing DB provenance", async () => {
    const directorA = makeOfficer({
      userId: "usr-dir-1",
      regulatoryDesignation: "REGIONAL_DIRECTOR",
    });
    const inst = {
      id: "fdr-comp-1",
      institutionId: TN_SOUTH_INST.id,
      institutionName: "TN Institute",
      fdrNumber: "FDR-TN-2026-001",
      bankName: "SBI",
      branchName: "Chennai",
      ifscCode: "SBIN0000800",
      amount: 1500000,
      issueDate: "2020-01-01T00:00:00.000Z",
      maturityDate: "2025-01-01T00:00:00.000Z",
      tenureMonths: 60,
      interestRate: 7.2,
      jointHolderName: "AICTE",
      isLienMarked: true,
      lienConfirmedAt: "2020-02-01T00:00:00.000Z",
      verificationState: "VERIFIED" as const,
      administrativeState: "RELEASE_PENDING" as const,
      renewalState: "ORIGINAL" as const,
      predecessorId: null,
      daysToMaturity: -10,
      maturityStatus: "EXPIRED" as const,
      documentsCount: 1,
      alertsCount: 0,
      createdAt: "2020-01-01T00:00:00.000Z",
      updatedAt: "2026-01-01T00:00:00.000Z",
    };

    const recordedAuditActions: string[] = [];
    const secAuditEvents: string[] = [];
    let updatedPatch: Record<string, unknown> | null = null;

    const origTx = prisma.$transaction;
    const origSecCreate = prisma.securityAuditEvent.create;
    try {
      markDatabaseReachable();
      prisma.securityAuditEvent.create = (async ({ data }: { data: { eventType: string } }) => {
        secAuditEvents.push(data.eventType);
        return { id: `sec-${secAuditEvents.length}` };
      }) as unknown as typeof prisma.securityAuditEvent.create;

      // Subcase A: v2 request missing scrutinizedByUserId in live DB fails inside transaction
      prisma.$transaction = (async (fn: (tx: unknown) => Promise<unknown>) =>
        fn({
          fdrReleaseRequest: {
            findUnique: async () => ({
              id: "rel-missing-scrutiny",
              fdrId: inst.id,
              institutionId: inst.institutionId,
              status: "COMMITTEE_REVIEW",
              version: 1,
              governanceVersion: 2,
              submittedByUserId: "usr-submitter",
              scrutinizedByUserId: null,
              scrutinizedAt: null,
            }),
          },
          fdrInstrument: {
            findUnique: async () => ({
              id: inst.id,
              institutionId: inst.institutionId,
              administrativeState: "RELEASE_PENDING",
              verificationState: "VERIFIED",
              renewalState: "ORIGINAL",
              version: 1,
              createdByUserId: "usr-submitter",
              institution: TN_SOUTH_INST,
            }),
          },
        })) as unknown as typeof prisma.$transaction;

      await assert.rejects(
        () =>
          transitionReleaseRequest({
            requestId: "rel-missing-scrutiny",
            newStatus: "APPROVED",
            actor: directorA,
            remarks: "Approving without scrutiny provenance",
            releaseRequest: {
              id: "rel-missing-scrutiny",
              fdrId: inst.id,
              fdrNumber: inst.fdrNumber,
              institutionId: inst.institutionId,
              institutionName: inst.institutionName,
              requestedAmount: 1500000,
              statutoryTenureCompleted: true,
              nocIssued: true,
              status: "COMMITTEE_REVIEW",
              submissionDate: "2026-01-01T00:00:00.000Z",
              governanceVersion: 2,
              submittedByUserId: "usr-submitter",
            },
            instrument: inst,
            findings: [],
          }),
        /scrutinizedByUserId/
      );

      // Subcase B: Disabled committee exception & same-scrutinizer approval BOTH fail closed inside transaction
      // while independent Regional Director approval records clean provenance & single audit log without exception events.
      const directorB = makeOfficer({
        userId: "usr-dir-2",
        regulatoryDesignation: "REGIONAL_DIRECTOR",
      });
      prisma.$transaction = (async (fn: (tx: unknown) => Promise<unknown>) =>
        fn({
          fdrReleaseRequest: {
            findUnique: async () => ({
              id: "rel-committee-ok",
              fdrId: inst.id,
              institutionId: inst.institutionId,
              status: "COMMITTEE_REVIEW",
              version: 2,
              governanceVersion: 2,
              submittedByUserId: "usr-submitter",
              scrutinizedByUserId: "usr-dir-1",
              scrutinizedAt: new Date("2026-05-01T10:00:00.000Z"),
            }),
            updateMany: async ({ data }: { data: Record<string, unknown> }) => {
              updatedPatch = data;
              return { count: 1 };
            },
          },
          fdrInstrument: {
            findUnique: async () => ({
              id: inst.id,
              institutionId: inst.institutionId,
              administrativeState: "RELEASE_PENDING",
              verificationState: "VERIFIED",
              renewalState: "ORIGINAL",
              version: 1,
              createdByUserId: "usr-submitter",
              institution: TN_SOUTH_INST,
            }),
          },
          fdrAuditLog: {
            findFirst: async () => null,
            create: async ({ data }: { data: { action: string } }) => {
              recordedAuditActions.push(data.action);
              return { id: `audit-${recordedAuditActions.length}` };
            },
          },
        })) as unknown as typeof prisma.$transaction;

      await assert.rejects(
        () =>
          transitionReleaseRequest({
            requestId: "rel-committee-ok",
            newStatus: "APPROVED",
            actor: directorA,
            remarks: "Attempting disabled committee exception override",
            committeeException: true,
            committeeReference: "AICTE-FC-2026-R42",
            committeeExceptionJustification:
              "Single-director regional quorum authorized approval after scrutinizing documentary NOC.",
            releaseRequest: {
              id: "rel-committee-ok",
              fdrId: inst.id,
              fdrNumber: inst.fdrNumber,
              institutionId: inst.institutionId,
              institutionName: inst.institutionName,
              requestedAmount: 1500000,
              statutoryTenureCompleted: true,
              nocIssued: true,
              status: "COMMITTEE_REVIEW",
              submissionDate: "2026-01-01T00:00:00.000Z",
              governanceVersion: 2,
              submittedByUserId: "usr-submitter",
              scrutinizedByUserId: "usr-dir-1",
              scrutinizedAt: "2026-05-01T10:00:00.000Z",
            },
            instrument: inst,
            findings: [],
          }),
        /Committee governance exception override is disabled/
      );

      assert.strictEqual(recordedAuditActions.length, 0);
      assert.strictEqual(secAuditEvents.includes("COMMITTEE_EXCEPTION_APPROVED"), false);

      const approved = await transitionReleaseRequest({
        requestId: "rel-committee-ok",
        newStatus: "APPROVED",
        actor: directorB,
        remarks: "Independent regional director approval after dual-control scrutiny",
        releaseRequest: {
          id: "rel-committee-ok",
          fdrId: inst.id,
          fdrNumber: inst.fdrNumber,
          institutionId: inst.institutionId,
          institutionName: inst.institutionName,
          requestedAmount: 1500000,
          statutoryTenureCompleted: true,
          nocIssued: true,
          status: "COMMITTEE_REVIEW",
          submissionDate: "2026-01-01T00:00:00.000Z",
          governanceVersion: 2,
          submittedByUserId: "usr-submitter",
          scrutinizedByUserId: "usr-dir-1",
          scrutinizedAt: "2026-05-01T10:00:00.000Z",
        },
        instrument: inst,
        findings: [],
      });

      assert.strictEqual(approved.success, true);
      assert.strictEqual(approved.evaluation.currentStatus, "APPROVED");
      assert.strictEqual((updatedPatch as Record<string, unknown> | null)?.approvedByUserId, "usr-dir-2");
      assert.ok((updatedPatch as Record<string, unknown> | null)?.approvedAt instanceof Date);
      assert.deepStrictEqual(recordedAuditActions, ["RELEASE_REQUEST_APPROVED"]);
      assert.strictEqual(secAuditEvents.includes("COMMITTEE_EXCEPTION_APPROVED"), false);
    } finally {
      prisma.$transaction = origTx;
      prisma.securityAuditEvent.create = origSecCreate;
      markDatabaseReachable();
    }
  });

  // =========================================================================
  // 8. LIFECYCLE STATE MACHINE & ASSIGNMENT ACTOR PROVENANCE WRITES
  // =========================================================================
  it("4.1: Stamps createdByUserId on createFdrInstrumentAtomic / renewal and blocks self-review assignment COI", async () => {
    const instMember: AuthContext = {
      userId: "usr-inst-maker",
      userName: "Registrar TN",
      userRole: "applicant",
      regulatoryDesignation: null,
      accountStatus: "ACTIVE",
      institutionId: TN_SOUTH_INST.id,
      institutionIds: [TN_SOUTH_INST.id],
      isRegulatoryOfficer: false,
      authSource: "database",
    };
    const southOfficer = makeOfficer({
      userId: "usr-south-officer",
      jurisdictionScopes: [{ scopeType: "REGION", regionCode: "SOUTH", ...ACTIVE_WINDOW }],
    });

    const origTx = prisma.$transaction;
    try {
      markDatabaseReachable();
      let createdFdrData: Record<string, unknown> | null = null;
      let replacementFdrData: Record<string, unknown> | null = null;
      let createdRelData: Record<string, unknown> | null = null;

      prisma.$transaction = (async (fn: (tx: unknown) => Promise<unknown>) =>
        fn({
          institution: {
            findUnique: async () => TN_SOUTH_INST,
            findFirst: async ({ where }: { where: { userId: string } }) =>
              where.userId === "usr-coi-owner" ? { id: TN_SOUTH_INST.id } : null,
          },
          fdrInstrument: {
            create: async ({ data }: { data: Record<string, unknown> }) => {
              if (data.predecessorId) replacementFdrData = data;
              else createdFdrData = data;
              return { id: data.predecessorId ? "fdr-rep-1" : "fdr-new-1", ...data };
            },
            findUnique: async () => ({
              id: "fdr-new-1",
              institutionId: TN_SOUTH_INST.id,
              fdrNumber: "FDR-NEW-1",
              amount: "1000000.00",
              administrativeState: "PLEDGED_ACTIVE",
              verificationState: "PENDING",
              renewalState: "ORIGINAL",
              version: 1,
              predecessorId: null,
              createdByUserId: "usr-inst-maker",
              replacements: [],
              institution: TN_SOUTH_INST,
            }),
            updateMany: async () => ({ count: 1 }),
            findUniqueOrThrow: async () => ({
              id: "fdr-new-1",
              fdrNumber: "FDR-NEW-1",
              renewalState: "REPLACED_SUPERSEDED",
              administrativeState: "RENEWED",
            }),
          },
          fdrRenewalRequest: {
            create: async ({ data }: { data: Record<string, unknown> }) => ({ id: "ren-1", ...data }),
          },
          fdrReleaseRequest: {
            create: async ({ data }: { data: Record<string, unknown> }) => {
              createdRelData = data;
              return { id: "rel-created-1", ...data };
            },
          },
          fdrVerificationEvent: {
            create: async ({ data }: { data: Record<string, unknown> }) => ({ id: "ve-1", ...data }),
          },
          fdrAuditLog: {
            findFirst: async () => null,
            create: async () => ({ id: "aud-1" }),
          },
          user: {
            findUnique: async ({ where }: { where: { id: string } }) => ({
              id: where.id,
              role: "scrutiny_officer",
              accountStatus: "ACTIVE",
              regulatoryDesignation: "SCRUTINY_OFFICER",
            }),
          },
          userInstitutionMembership: {
            findFirst: async () => null,
          },
        })) as unknown as typeof prisma.$transaction;

      await createFdrInstrumentAtomic({
        institutionId: TN_SOUTH_INST.id,
        fdrNumber: "FDR-NEW-1",
        bankName: "SBI",
        branchName: "Chennai",
        ifscCode: "SBIN0000800",
        amount: "1000000",
        issueDate: new Date("2026-01-01T00:00:00.000Z"),
        maturityDate: new Date("2029-01-01T00:00:00.000Z"),
        tenureMonths: 36,
        interestRate: "7.10",
        jointHolderName: "AICTE",
        actor: instMember,
      });
      assert.strictEqual((createdFdrData as Record<string, unknown> | null)?.createdByUserId, "usr-inst-maker");

      await executeFdrRenewalReplacement({
        predecessorId: "fdr-new-1",
        newFdrNumber: "FDR-REP-1",
        bankName: "SBI",
        branchName: "Chennai",
        ifscCode: "SBIN0000800",
        amount: "1000000",
        issueDate: new Date("2026-06-01T00:00:00.000Z"),
        maturityDate: new Date("2031-06-01T00:00:00.000Z"),
        tenureMonths: 60,
        interestRate: "7.25",
        jointHolderName: "AICTE",
        actor: southOfficer,
        reason: "Statutory renewal extension",
      });
      assert.strictEqual(
        (replacementFdrData as Record<string, unknown> | null)?.createdByUserId,
        "usr-south-officer"
      );

      await createReleaseRequestAtomic({
        fdrId: "fdr-new-1",
        requestedAmount: "1000000",
        statutoryTenureCompleted: true,
        nocIssued: true,
        actor: instMember,
      });
      assert.strictEqual((createdRelData as Record<string, unknown> | null)?.submittedByUserId, "usr-inst-maker");
      assert.strictEqual((createdRelData as Record<string, unknown> | null)?.governanceVersion, 2);

      // Creator cannot transition own created FDR verification state
      const creatorAsOfficer = makeOfficer({
        userId: "usr-inst-maker",
        regulatoryDesignation: "SCRUTINY_OFFICER",
      });
      await assert.rejects(
        () =>
          executeVerificationTransition({
            fdrId: "fdr-new-1",
            targetState: "DEFICIENT",
            actor: creatorAsOfficer,
            reason: "Attempt creator self-adjudication",
          }),
        /Separation of Duties violation/
      );

      // Independent officer can mark DEFICIENT cleanly
      const verRes = await executeVerificationTransition({
        fdrId: "fdr-new-1",
        targetState: "DEFICIENT",
        actor: southOfficer,
        reason: "Document lien endorsement date clarification required.",
      });
      assert.strictEqual(verRes.idempotentReplay, false);

      // Assigning institution owner as reviewer fails with COI Separation of Duties violation
      await assert.rejects(
        () =>
          assignReviewerToInstrument({
            fdrId: "fdr-new-1",
            officerId: "usr-coi-owner",
            officerName: "Conflicted Owner",
            officerRole: "Regulatory Scrutiny Officer",
            actor: southOfficer,
          }),
        /Separation of Duties violation/
      );
    } finally {
      prisma.$transaction = origTx;
      markDatabaseReachable();
    }
  });

  // =========================================================================
  // 9. SYNC CACHE DISABLED & HTTP API GOVERNANCE INTEGRATION
  // =========================================================================
  it("5.1: Verifies syncCache is strictly disabled and HTTP routes enforce jurisdiction, SoD & 503", async () => {
    setCachedSyncResponse("sync:test", {} as never, 5000);
    assert.strictEqual(getCachedSyncResponse("sync:test"), null);

    // Production mode rejects forged x-user-* headers
    const origNodeEnv = process.env.NODE_ENV;
    const origSecCreate = prisma.securityAuditEvent.create;
    try {
      prisma.securityAuditEvent.create = (async () => ({ id: "sec-h1" })) as unknown as typeof prisma.securityAuditEvent.create;
      (process.env as Record<string, string | undefined>).NODE_ENV = "production";
      const forgedReq = new Request("http://127.0.0.1:3000/api/fdr/sync", {
        headers: {
          "x-user-id": "attacker",
          "x-user-role": "admin",
          "x-regulatory-designation": "SYSTEM_ADMIN",
        },
      });
      assert.strictEqual(resolveAuthContext(forgedReq), null);
    } finally {
      (process.env as Record<string, string | undefined>).NODE_ENV = origNodeEnv;
      prisma.securityAuditEvent.create = origSecCreate;
    }

    // Mock prisma reads for sync & releases routes cleanly
    const origInstFindUnique = prisma.institution.findUnique;
    const origInstFindMany = prisma.institution.findMany;
    const origFdrFindMany = prisma.fdrInstrument.findMany;
    const origDocCount = prisma.fdrDocument.count;
    const origRelFindMany = prisma.fdrReleaseRequest.findMany;
    const origAuditFindMany = prisma.fdrAuditLog.findMany;
    const origAlertFindMany = prisma.fdrAlert.findMany;
    const origFindingFindMany = prisma.fdrRiskFinding.findMany;
    const origRelFindUnique = prisma.fdrReleaseRequest.findUnique;
    const origAuditCreate = prisma.securityAuditEvent.create;

    let capturedFdrWhere: unknown = null;
    try {
      markDatabaseReachable();
      prisma.securityAuditEvent.create = (async () => ({ id: "sec-http" })) as unknown as typeof prisma.securityAuditEvent.create;
      prisma.institution.findUnique = (async () => MH_WEST_INST) as unknown as typeof prisma.institution.findUnique;
      prisma.institution.findMany = (async () => []) as unknown as typeof prisma.institution.findMany;
      prisma.fdrInstrument.findMany = (async (args: { where?: unknown }) => {
        capturedFdrWhere = args?.where ?? null;
        return [];
      }) as unknown as typeof prisma.fdrInstrument.findMany;
      prisma.fdrDocument.count = (async () => 0) as unknown as typeof prisma.fdrDocument.count;
      prisma.fdrReleaseRequest.findMany = (async () => []) as unknown as typeof prisma.fdrReleaseRequest.findMany;
      prisma.fdrAuditLog.findMany = (async () => []) as unknown as typeof prisma.fdrAuditLog.findMany;
      prisma.fdrAlert.findMany = (async () => []) as unknown as typeof prisma.fdrAlert.findMany;
      prisma.fdrRiskFinding.findMany = (async () => []) as unknown as typeof prisma.fdrRiskFinding.findMany;

      // 1) Unscoped regulatory officer querying /api/fdr/sync gets X-Cache: DISABLED and fail-closed empty filter { institution: { id: { in: [] } } }
      const unscopedSync = await dispatchHttpRoute(
        getSync,
        "GET",
        "http://127.0.0.1:3000/api/fdr/sync",
        undefined,
        {
          headers: {
            "x-user-id": "usr-off-empty",
            "x-user-role": "scrutiny_officer",
            "x-regulatory-designation": "SCRUTINY_OFFICER",
          },
        }
      );
      assert.strictEqual(unscopedSync.status, 200);
      assert.strictEqual(unscopedSync.headers.get("X-Cache"), "DISABLED");
      assert.deepStrictEqual(capturedFdrWhere, { institution: { id: { in: [] } } });

      // 2) SOUTH-scoped officer requesting MH_WEST institutionId gets HTTP 403 JURISDICTION_DENIED
      const outOfRegionSync = await dispatchHttpRoute(
        getSync,
        "GET",
        `http://127.0.0.1:3000/api/fdr/sync?institutionId=${MH_WEST_INST.id}`,
        undefined,
        {
          headers: {
            "x-user-id": "usr-south-api",
            "x-user-role": "scrutiny_officer",
            "x-regulatory-designation": "SCRUTINY_OFFICER",
            "x-jurisdiction-scopes": "REGION:SOUTH",
          },
        }
      );
      assert.strictEqual(outOfRegionSync.status, 403);
      assert.strictEqual((outOfRegionSync.data as { code: string }).code, "JURISDICTION_DENIED");

      // 3) Out-of-region reports export denied 403
      const outOfRegionExport = await dispatchHttpRoute(
        getReportsExport,
        "GET",
        `http://127.0.0.1:3000/api/fdr/reports/export?institutionId=${MH_WEST_INST.id}`,
        undefined,
        {
          headers: {
            "x-user-id": "usr-south-api",
            "x-user-role": "scrutiny_officer",
            "x-regulatory-designation": "SCRUTINY_OFFICER",
            "x-jurisdiction-scopes": "REGION:SOUTH",
          },
        }
      );
      assert.strictEqual(outOfRegionExport.status, 403);

      // 4) EVC Inspector denied POST /api/fdr/sync action 403
      const evcSyncPost = await dispatchHttpRoute(
        postSync,
        "POST",
        "http://127.0.0.1:3000/api/fdr/sync",
        { action: "RESOLVE_ALERT", alertId: "alt-1", note: "Attempt EVC override" },
        {
          headers: {
            "x-user-id": "usr-evc-api",
            "x-user-role": "evc_inspector",
            "x-regulatory-designation": "EVC_FIELD_INSPECTOR",
            "x-jurisdiction-scopes": "GLOBAL",
          },
        }
      );
      assert.strictEqual(evcSyncPost.status, 403);

      // 5) POST /api/fdr/releases/[requestId] returns HTTP 403 SOD_VIOLATION for scrutinizer=approver and 403 COMMITTEE_EXCEPTION_INVALID if committeeException requested
      prisma.fdrReleaseRequest.findUnique = (async () => ({
        id: "rel-http-1",
        fdrId: "fdr-http-1",
        institutionId: TN_SOUTH_INST.id,
        status: "COMMITTEE_REVIEW",
        governanceVersion: 2,
        submittedByUserId: "usr-app-http",
        scrutinizedByUserId: "usr-dir-http",
        approvedByUserId: null,
        rejectedByUserId: null,
        disbursedByUserId: null,
        institution: TN_SOUTH_INST,
        fdr: {
          id: "fdr-http-1",
          institutionId: TN_SOUTH_INST.id,
          createdByUserId: "usr-app-http",
        },
      })) as unknown as typeof prisma.fdrReleaseRequest.findUnique;

      const missingExceptionRes = await dispatchHttpRoute(
        postReleaseTransition,
        "POST",
        "http://127.0.0.1:3000/api/fdr/releases/rel-http-1",
        { newStatus: "APPROVED", remarks: "Trying to approve own scrutinized petition" },
        {
          headers: {
            "x-user-id": "usr-dir-http",
            "x-user-role": "scrutiny_officer",
            "x-regulatory-designation": "REGIONAL_DIRECTOR",
            "x-jurisdiction-scopes": "GLOBAL",
          },
          params: { requestId: "rel-http-1" },
        }
      );
      assert.strictEqual(missingExceptionRes.status, 403);
      assert.strictEqual(
        (missingExceptionRes.data as { code: string }).code,
        "SOD_VIOLATION"
      );

      const disabledCommitteeRes = await dispatchHttpRoute(
        postReleaseTransition,
        "POST",
        "http://127.0.0.1:3000/api/fdr/releases/rel-http-1",
        {
          newStatus: "APPROVED",
          remarks: "Trying disabled committee exception",
          committeeException: true,
          committeeReference: "AICTE-FC-2026-99",
          committeeExceptionJustification: "Attempting disabled committee exception override flow.",
        },
        {
          headers: {
            "x-user-id": "usr-dir-http",
            "x-user-role": "scrutiny_officer",
            "x-regulatory-designation": "REGIONAL_DIRECTOR",
            "x-jurisdiction-scopes": "GLOBAL",
          },
          params: { requestId: "rel-http-1" },
        }
      );
      assert.strictEqual(disabledCommitteeRes.status, 403);
      assert.strictEqual(
        (disabledCommitteeRes.data as { code: string }).code,
        "COMMITTEE_EXCEPTION_INVALID"
      );

      // 6) DB unavailability on /api/fdr/reports/export returns truthful 503
      markDatabaseUnreachable();
      const offlineExport = await dispatchHttpRoute(
        getReportsExport,
        "GET",
        "http://127.0.0.1:3000/api/fdr/reports/export",
        undefined,
        {
          headers: {
            "x-user-id": "usr-south-api",
            "x-user-role": "scrutiny_officer",
            "x-regulatory-designation": "SCRUTINY_OFFICER",
            "x-jurisdiction-scopes": "GLOBAL",
          },
        }
      );
      assert.strictEqual(offlineExport.status, 503);
    } finally {
      prisma.institution.findUnique = origInstFindUnique;
      prisma.institution.findMany = origInstFindMany;
      prisma.fdrInstrument.findMany = origFdrFindMany;
      prisma.fdrDocument.count = origDocCount;
      prisma.fdrReleaseRequest.findMany = origRelFindMany;
      prisma.fdrAuditLog.findMany = origAuditFindMany;
      prisma.fdrAlert.findMany = origAlertFindMany;
      prisma.fdrRiskFinding.findMany = origFindingFindMany;
      prisma.fdrReleaseRequest.findUnique = origRelFindUnique;
      prisma.securityAuditEvent.create = origAuditCreate;
      markDatabaseReachable();
    }
  });
});
