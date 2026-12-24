import { describe, it, beforeEach, after } from "node:test";
import assert from "node:assert";
import crypto from "node:crypto";
import prisma from "../../db.ts";
import { hashPassword, verifyPassword, needsRehash } from "../password.ts";
import {
  changeUserPasswordAndRevokeSessions,
  clearSessionStore,
  createClearSessionCookie,
  createSession,
  createSessionCookie,
  createSessionDurable,
  createSignedSessionToken,
  revokeAllUserSessionsDurable,
  revokeSessionDurable,
  rotateSessionDurable,
  SESSION_COOKIE_NAME,
  updateUserRoleAndRevokeSessions,
  verifySessionToken,
  verifySessionTokenDurable,
} from "../session.ts";
import {
  checkRateLimitDurable,
  clearRateLimitStore,
  recordFailedAttemptDurable,
  resetRateLimitDurable,
} from "../rateLimiter.ts";
import {
  clearSecurityEventsInMemory,
  getRecentSecurityEventsInMemory,
} from "../securityAudit.ts";
import {
  authorizeInstitutionAccess,
  authorizeRegulatoryPrivilege,
  CENTRAL_REGULATORY_ROLES,
  resolveAuthContext,
  resolveAuthContextAsync,
  verifyFdrAccess,
} from "../../fdr/auth.ts";
import { authorizeFdrDocumentAccess } from "../../fdr/documentAuthorization.ts";
import { transitionReleaseRequest } from "../../fdr/lifecycleService.ts";
import {
  createAuthorizedStorageAccessUrl,
  generateStorageKey,
} from "../../storage/fdrStorage.ts";

async function isLiveDatabaseReachable(): Promise<boolean> {
  try {
    await prisma.$queryRaw`SELECT 1`;
    return true;
  } catch {
    return false;
  }
}

describe("Phase 03 — Production Authentication & Authorization Security Suite", () => {
  const createdUserIds: string[] = [];
  const createdRateLimitKeys: string[] = [];

  beforeEach(() => {
    clearSessionStore();
    clearRateLimitStore();
    clearSecurityEventsInMemory();
  });

  after(async () => {
    for (const key of createdRateLimitKeys) {
      await prisma.authRateLimit.deleteMany({ where: { identifier: key } }).catch(() => {});
    }
    for (const userId of createdUserIds) {
      await prisma.revokedSession.deleteMany({ where: { userId } }).catch(() => {});
      await prisma.authSession.deleteMany({ where: { userId } }).catch(() => {});
      await prisma.securityAuditEvent.deleteMany({ where: { userId } }).catch(() => {});
      await prisma.user.deleteMany({ where: { id: userId } }).catch(() => {});
    }
    await prisma.$disconnect().catch(() => {});
  });

  it("1. Enforces strong scrypt hashing & secure HttpOnly/SameSite/Secure session cookie attributes", async () => {
    const hash = await hashPassword("Valid_Secur3_2026!");
    assert.ok(hash.startsWith("scrypt$v2$32768$8$1$"));
    assert.strictEqual(await verifyPassword("Valid_Secur3_2026!", hash), true);
    assert.strictEqual(await verifyPassword("WrongPassword1!", hash), false);
    assert.strictEqual(needsRehash(hash), false);

    const cookieProd = createSessionCookie("tok.sig", 3600, { forceSecure: true });
    assert.ok(cookieProd.includes(`${SESSION_COOKIE_NAME}=tok.sig`));
    assert.ok(cookieProd.includes("HttpOnly"));
    assert.ok(cookieProd.includes("SameSite=Lax"));
    assert.ok(cookieProd.includes("Secure"));
    assert.ok(cookieProd.includes("Path=/"));

    const clearCookie = createClearSessionCookie({ forceSecure: true });
    assert.ok(clearCookie.includes("Max-Age=0"));
    assert.ok(clearCookie.includes("HttpOnly"));
    assert.ok(clearCookie.includes("SameSite=Lax"));
    assert.ok(clearCookie.includes("Secure"));
  });

  it("2. Rejects unauthorized requests and forged/spoofed headers in production", async () => {
    const anonReq = new Request("http://localhost/api/fdr/sync");
    assert.strictEqual(await resolveAuthContextAsync(anonReq), null);

    const origNodeEnv = process.env.NODE_ENV;
    try {
      (process.env as Record<string, string | undefined>).NODE_ENV = "production";
      const forgedHeaderReq = new Request("http://localhost/api/fdr/verify-bank", {
        headers: {
          "x-user-id": "attacker-admin",
          "x-user-role": "admin",
        },
      });
      const resolved = await resolveAuthContextAsync(forgedHeaderReq);
      assert.strictEqual(resolved, null);
      const events = getRecentSecurityEventsInMemory();
      assert.ok(events.some((e) => e.eventType === "FORGED_CREDENTIALS_DENIED"));
    } finally {
      (process.env as Record<string, string | undefined>).NODE_ENV = origNodeEnv;
    }

    // Even in test runtime, presenting an invalid/forged cookie must NOT fall back to x-user-* headers
    const hybridForgedReq = new Request("http://localhost/api/fdr/sync", {
      headers: {
        cookie: `${SESSION_COOKIE_NAME}=forged.payload`,
        "x-user-id": "fallback-id",
        "x-user-role": "admin",
      },
    });
    assert.strictEqual(await resolveAuthContextAsync(hybridForgedReq), null);
  });

  it("3. Rejects expired sessions and future-dated createdAt clock manipulation", async () => {
    const { token: expired } = createSession({
      userId: "usr-exp",
      email: "exp@inst.edu",
      role: "applicant",
      institutionId: "inst-1",
      isRegulatoryOfficer: false,
      durationMs: -1000,
    });
    assert.strictEqual(verifySessionToken(expired), null);
    assert.strictEqual(await verifySessionTokenDurable(expired), null);

    const futureToken = createSignedSessionToken({
      sessionId: `fut_${crypto.randomUUID()}`,
      userId: "usr-fut",
      email: "fut@inst.edu",
      role: "applicant",
      institutionId: "inst-1",
      institutionIds: ["inst-1"],
      isRegulatoryOfficer: false,
      createdAt: Date.now() + 300_000,
      expiresAt: Date.now() + 900_000,
      revoked: false,
    });
    assert.strictEqual(verifySessionToken(futureToken), null);
  });

  it("4. Blocks privilege escalation & forged isRegulatoryOfficer flags", async () => {
    // Forged claim where role="applicant" but payload claims isRegulatoryOfficer=true
    const escalatedToken = createSignedSessionToken({
      sessionId: `esc_${crypto.randomUUID()}`,
      userId: "usr-esc-1",
      email: "esc@college.edu",
      role: "applicant",
      institutionId: "inst-college-1",
      institutionIds: ["inst-college-1"],
      isRegulatoryOfficer: true, // forged flag!
      createdAt: Date.now(),
      expiresAt: Date.now() + 60_000,
      revoked: false,
    });

    const req = new Request("http://localhost/api/fdr/fdr-1/verify-bank", {
      headers: { cookie: `${SESSION_COOKIE_NAME}=${escalatedToken}` },
    });
    const ctx = resolveAuthContext(req);
    assert.ok(ctx);
    assert.strictEqual(
      ctx?.isRegulatoryOfficer,
      false,
      "Server must strip forged isRegulatoryOfficer flag when role is applicant"
    );

    if (await isLiveDatabaseReachable()) {
      // In live DB mode, nonexistent userId is additionally rejected outright (401)
      assert.strictEqual(await resolveAuthContextAsync(req), null);
    }

    const privRes = await authorizeRegulatoryPrivilege(
      ctx!,
      CENTRAL_REGULATORY_ROLES,
      "fdr:fdr-1:verify-bank"
    );
    assert.strictEqual(privRes.allowed, false);
    assert.ok(
      getRecentSecurityEventsInMemory().some((e) => e.eventType === "PRIVILEGE_ESCALATION_DENIED")
    );

    // Institutional officer cannot perform forensic manual OCR / visual overrides
    const forensicWriteDenial = await authorizeFdrDocumentAccess({
      auth: ctx!,
      fdrId: "fdr-1",
      documentId: "doc-1",
      documentFdrId: "fdr-1",
      institutionId: "inst-college-1",
      operation: "forensic_write",
    });
    assert.strictEqual(forensicWriteDenial.allowed, false);
    if (!forensicWriteDenial.allowed) {
      assert.strictEqual(forensicWriteDenial.status, 403);
    }
  });

  it("5. Enforces strict multi-institution and cross-tenant isolation across documents & signed URLs", async () => {
    const multiTenantTrustee = {
      userId: "usr-trustee-multi",
      userName: "trustee",
      userRole: "applicant",
      institutionId: "inst-owned-1",
      institutionIds: ["inst-owned-1", "inst-owned-2"],
      isRegulatoryOfficer: false,
    };

    assert.strictEqual(verifyFdrAccess(multiTenantTrustee, "inst-owned-1").allowed, true);
    assert.strictEqual(verifyFdrAccess(multiTenantTrustee, "inst-owned-2").allowed, true);

    const rivalAccess = await authorizeInstitutionAccess(
      multiTenantTrustee,
      "inst-rival-99",
      "fdr:rival-fdr"
    );
    assert.strictEqual(rivalAccess.allowed, false);
    assert.ok(getRecentSecurityEventsInMemory().some((e) => e.eventType === "CROSS_TENANT_DENIED"));

    // Signed URL issued for inst-owned-1 document cannot be used by rival institution actor
    const storageKey = generateStorageKey();
    const signed = await createAuthorizedStorageAccessUrl(storageKey, {
      category: "ORIGINAL_FDR",
      expiresInSeconds: 300,
      fdrId: "fdr-owned-1",
      documentId: "doc-owned-1",
      actorUserId: "usr-trustee-multi",
      kind: "document",
    });

    const rivalDownloadAttempt = await authorizeFdrDocumentAccess({
      auth: {
        userId: "usr-rival",
        userName: "rival",
        userRole: "applicant",
        institutionId: "inst-rival-99",
        institutionIds: ["inst-rival-99"],
        isRegulatoryOfficer: false,
      },
      fdrId: "fdr-owned-1",
      documentId: "doc-owned-1",
      documentFdrId: "fdr-owned-1",
      institutionId: "inst-owned-1",
      operation: "download",
      storageKey,
      kind: "document",
      accessToken: signed.token,
    });
    assert.strictEqual(rivalDownloadAttempt.allowed, false);
    if (!rivalDownloadAttempt.allowed) {
      assert.strictEqual(rivalDownloadAttempt.status, 403);
    }
  });

  it("6. Rejects unauthorized release workflow decisions (applicant & junior scrutiny officer)", async () => {
    const mockReq = {
      id: "rel-test-1",
      fdrId: "fdr-rel-1",
      fdrNumber: "FDR-TEST-REL-01",
      institutionId: "inst-rel-1",
      institutionName: "Test Institute",
      requestedAmount: 1000000,
      statutoryTenureCompleted: true,
      nocIssued: true,
      status: "COMMITTEE_REVIEW" as const,
      submissionDate: new Date().toISOString(),
      committeeDecisionDate: null,
      committeeRemarks: null,
    };

    const mockInst = {
      id: "inst-rel-1",
      institutionId: "inst-rel-1",
      institutionName: "Test Institute",
      fdrNumber: "FDR-TEST-REL-01",
      bankName: "SBI",
      branchName: "Main",
      ifscCode: "SBIN0000001",
      amount: 1000000,
      issueDate: new Date(Date.now() - 400 * 86400 * 1000).toISOString(),
      maturityDate: new Date(Date.now() + 200 * 86400 * 1000).toISOString(),
      tenureMonths: 60,
      interestRate: 7.0,
      jointHolderName: "AICTE",
      isLienMarked: true,
      lienConfirmedAt: new Date().toISOString(),
      verificationState: "VERIFIED" as const,
      administrativeState: "RELEASE_PENDING" as const,
      renewalState: "ORIGINAL" as const,
      predecessorId: null,
      daysToMaturity: 200,
      maturityStatus: "NORMAL" as const,
      documentsCount: 1,
      alertsCount: 0,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };

    // Applicant attempting release approval must fail with Permission Denied
    await assert.rejects(
      async () => {
        await transitionReleaseRequest({
          requestId: mockReq.id,
          newStatus: "APPROVED",
          actor: {
            userId: "usr-app",
            userName: "applicant",
            userRole: "applicant",
            institutionId: "inst-rel-1",
            isRegulatoryOfficer: false,
          },
          remarks: "Self-approving release",
          releaseRequest: mockReq,
          instrument: mockInst,
          findings: [],
        });
      },
      /Permission Denied/
    );

    // Junior scrutiny officer attempting final APPROVED must also fail (requires Regional Director / Audit Inspector / admin)
    await assert.rejects(
      async () => {
        await transitionReleaseRequest({
          requestId: mockReq.id,
          newStatus: "APPROVED",
          actor: {
            userId: "usr-scrutiny",
            userName: "scrutiny",
            userRole: "scrutiny_officer",
            isRegulatoryOfficer: true,
          },
          remarks: "Unauthorized approval attempt",
          releaseRequest: mockReq,
          instrument: mockInst,
          findings: [],
        });
      },
      /Permission Denied/
    );

    // Non-finance role attempting DISBURSED must fail
    await assert.rejects(
      async () => {
        await transitionReleaseRequest({
          requestId: mockReq.id,
          newStatus: "DISBURSED",
          actor: {
            userId: "usr-dir",
            userName: "director",
            userRole: "AICTE Regional Director",
            isRegulatoryOfficer: true,
          },
          remarks: "Attempting disbursement",
          releaseRequest: { ...mockReq, status: "APPROVED" },
          instrument: mockInst,
          findings: [],
        });
      },
      /Permission Denied/
    );
  });

  it("7. Verifies durable multi-instance PostgreSQL session revocation, rotation, password change & role change", async (t) => {
    const dbUp = await isLiveDatabaseReachable();
    if (!dbUp) {
      t.skip("PostgreSQL unavailable in offline sandbox; live persistence assertions execute in DB-enabled run.");
      return;
    }

    const uniqueSuffix = `${Date.now()}_${crypto.randomBytes(4).toString("hex")}`;
    const hash = await hashPassword("Initial_Str0ng_Pass!");
    const user = await prisma.user.create({
      data: {
        email: `phase03_sec_${uniqueSuffix}@test.gov.in`,
        password_hash: hash,
        role: "scrutiny_officer",
        regulatoryDesignation: "SCRUTINY_OFFICER",
        accountStatus: "ACTIVE",
      },
    });
    createdUserIds.push(user.id);

    // Mint 2 sessions as if from Instance A
    const sessA = await createSessionDurable({
      userId: user.id,
      email: user.email,
      role: user.role,
      regulatoryDesignation: "SCRUTINY_OFFICER",
      isRegulatoryOfficer: true,
      sessionVersion: user.sessionVersion,
    });
    const sessB = await createSessionDurable({
      userId: user.id,
      email: user.email,
      role: user.role,
      regulatoryDesignation: "SCRUTINY_OFFICER",
      isRegulatoryOfficer: true,
      sessionVersion: user.sessionVersion,
    });

    assert.ok(await verifySessionTokenDurable(sessA.token));
    assert.ok(await verifySessionTokenDurable(sessB.token));

    // Single session logout revocation persists across cold restart / second server instance
    await revokeSessionDurable(sessA.session.sessionId, "USER_LOGOUT", {
      userId: user.id,
      expiresAt: sessA.session.expiresAt,
    });
    clearSessionStore(); // Simulates second server instance with empty L1 cache & no local file

    assert.strictEqual(
      await verifySessionTokenDurable(sessA.token),
      null,
      "Revoked session must remain rejected on a separate instance via PostgreSQL"
    );
    assert.ok(
      await verifySessionTokenDurable(sessB.token),
      "Unrevoked session B must still be accepted"
    );

    // Session rotation invalidates old token B and issues valid token C
    const rotatedC = await rotateSessionDurable(sessB.token);
    assert.ok(rotatedC);
    clearSessionStore();
    assert.strictEqual(await verifySessionTokenDurable(sessB.token), null);
    assert.ok(await verifySessionTokenDurable(rotatedC!.token));

    // Password change revokes ALL previous tokens across instances & bumps sessionVersion
    const rotatedAfterPwd = await changeUserPasswordAndRevokeSessions({
      userId: user.id,
      newPassword: "Updated_Str0ng_Pass_2!",
    });
    clearSessionStore();
    assert.strictEqual(
      await verifySessionTokenDurable(rotatedC!.token),
      null,
      "Pre-password-change token must be invalidated globally"
    );
    assert.ok(await verifySessionTokenDurable(rotatedAfterPwd.token));

    // Role / privilege downgrade immediately invalidates all sessions across instances
    const roleUpdate = await updateUserRoleAndRevokeSessions({
      userId: user.id,
      newRole: "applicant",
      actorId: "system-admin",
    });
    clearSessionStore();
    assert.strictEqual(
      await verifySessionTokenDurable(rotatedAfterPwd.token),
      null,
      "Pre-privilege-change session must be immediately invalidated"
    );

    // Bulk revocation check with current authoritative sessionVersion
    const sessD = await createSessionDurable({
      userId: user.id,
      email: user.email,
      role: "applicant",
      regulatoryDesignation: null,
      isRegulatoryOfficer: false,
      sessionVersion: roleUpdate.newSessionVersion,
    });
    assert.ok(await verifySessionTokenDurable(sessD.token));
    await revokeAllUserSessionsDurable(user.id, "SECURITY_LOCKDOWN");
    clearSessionStore();
    assert.strictEqual(await verifySessionTokenDurable(sessD.token), null);
  });

  it("8. Persists login throttling & lockout counters durably in PostgreSQL across restarts", async (t) => {
    const dbUp = await isLiveDatabaseReachable();
    if (!dbUp) {
      t.skip("PostgreSQL unavailable in offline sandbox; live rate-limit persistence runs in DB-enabled run.");
      return;
    }

    const key = `ip_email:203.0.113.5:phase03_${Date.now()}@test.edu`;
    createdRateLimitKeys.push(key);

    for (let i = 0; i < 4; i++) {
      const check = await checkRateLimitDurable(key, { maxAttempts: 5 });
      assert.strictEqual(check.allowed, true);
      const rec = await recordFailedAttemptDurable(key, { maxAttempts: 5 });
      assert.strictEqual(rec.blocked, false);
    }

    const fifth = await recordFailedAttemptDurable(key, { maxAttempts: 5 });
    assert.strictEqual(fifth.blocked, true);

    // Wipe in-memory rate limit cache to simulate multi-instance or container restart
    clearRateLimitStore();

    const afterRestart = await checkRateLimitDurable(key, { maxAttempts: 5 });
    assert.strictEqual(afterRestart.allowed, false);
    assert.ok((afterRestart.retryAfterSeconds ?? 0) > 0);

    await resetRateLimitDurable(key);
    clearRateLimitStore();
    const afterReset = await checkRateLimitDurable(key, { maxAttempts: 5 });
    assert.strictEqual(afterReset.allowed, true);
  });
});
