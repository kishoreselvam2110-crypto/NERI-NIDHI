import { describe, it, beforeEach } from "node:test";
import assert from "node:assert";
import crypto from "node:crypto";
import {
  hashPassword,
  verifyPassword,
  needsRehash,
  validatePasswordStrength,
} from "../password.ts";
import {
  createSession,
  verifySessionToken,
  revokeSession,
  clearSessionStore,
  loadPersistedRevocations,
  extractTokenFromRequest,
  createSessionCookie,
  createClearSessionCookie,
  SESSION_COOKIE_NAME,
} from "../session.ts";
import {
  checkRateLimit,
  recordFailedAttempt,
  resetRateLimit,
  clearRateLimitStore,
} from "../rateLimiter.ts";
import { resolveAuthContext, verifyFdrAccess } from "../../fdr/auth.ts";
import { isAuthDatabaseConnectivityError } from "../dbConnectivityError.ts";

describe("FDR Guardian AI — Phase 2.7 Stage 1: Core IAM & Authentication Security Suite", () => {
  beforeEach(() => {
    clearSessionStore();
    clearRateLimitStore();
  });

  // =========================================================================
  // 1. PASSWORD HASHING & CONSTANT-TIME VERIFICATION
  // =========================================================================

  it("1.1: hashPassword generates versioned scrypt hash (v2, N=32768) and verifyPassword confirms genuine secret", async () => {
    const rawSecret = "Secur3_Statutory_P@ssword2026!";
    const hash = await hashPassword(rawSecret);

    assert.ok(hash.startsWith("scrypt$v2$32768$8$1$"), "Hash format must use versioned v2 scrypt with N=32768, r=8, p=1");

    const isMatch = await verifyPassword(rawSecret, hash);
    assert.strictEqual(isMatch, true, "Valid password must verify successfully");

    const isBadMatch = await verifyPassword("WrongPassword123!", hash);
    assert.strictEqual(isBadMatch, false, "Incorrect password must be rejected");

    // Rehash-on-login detection: v2 hash does not need rehash
    assert.strictEqual(needsRehash(hash), false, "Current v2 hash must not trigger rehash");

    // Backward compatibility: Legacy unversioned N=16384 hash must verify AND trigger needsRehash
    const legacySalt = "a1b2c3d4e5f67890a1b2c3d4e5f67890";
    const legacyDerivedKey = await new Promise<string>((res) => {
      import("node:crypto").then((c) => {
        c.scrypt(rawSecret, legacySalt, 64, { cost: 16384, blockSize: 8, parallelization: 1, maxmem: 64 * 1024 * 1024 }, (_, dk) => {
          res(dk.toString("hex"));
        });
      });
    });
    const legacyHash = `scrypt$16384$8$1$${legacySalt}$${legacyDerivedKey}`;
    const legacyMatch = await verifyPassword(rawSecret, legacyHash);
    assert.strictEqual(legacyMatch, true, "Legacy N=16384 hash must still verify successfully for credential preservation");
    assert.strictEqual(needsRehash(legacyHash), true, "Legacy hash must trigger needsRehash for transparent credential upgrade");
  });

  it("1.2: validatePasswordStrength enforces institutional password complexity", () => {
    assert.strictEqual(validatePasswordStrength("short").valid, false);
    assert.strictEqual(validatePasswordStrength("alllowercase1!").valid, false);
    assert.strictEqual(validatePasswordStrength("ALLUPPERCASE1!").valid, false);
    assert.strictEqual(validatePasswordStrength("NoDigitsOrSpecial").valid, false);
    assert.strictEqual(validatePasswordStrength("ValidPassword123!").valid, true);
  });

  // =========================================================================
  // 2. CRYPTOGRAPHIC SESSIONS & REVOCATION
  // =========================================================================

  it("2.1: createSession produces signed token that resolves to server identity", () => {
    const { token, session } = createSession({
      userId: "usr-test-01",
      email: "officer.test@regulatory.gov.in",
      role: "scrutiny_officer",
      institutionId: "inst-test-01",
      isRegulatoryOfficer: true,
    });

    assert.ok(token.includes("."), "Signed token must contain payload and HMAC signature");
    assert.strictEqual(session.userId, "usr-test-01");

    const resolved = verifySessionToken(token);
    assert.ok(resolved, "Session token must verify successfully");
    assert.strictEqual(resolved?.userId, "usr-test-01");
    assert.strictEqual(resolved?.email, "officer.test@regulatory.gov.in");
    assert.strictEqual(resolved?.isRegulatoryOfficer, true);
  });

  it("2.2: rejects tampered session signatures", () => {
    const { token } = createSession({
      userId: "usr-legit",
      email: "legit@test.gov.in",
      role: "applicant",
      isRegulatoryOfficer: false,
    });

    const [payload, sig] = token.split(".");
    // Tamper with payload (e.g. elevate role to admin)
    const tamperedPayload = Buffer.from(
      JSON.stringify({
        sessionId: "fake",
        userId: "usr-attacker",
        email: "attacker@evil.com",
        role: "admin",
        isRegulatoryOfficer: true,
        expiresAt: Date.now() + 100000,
      })
    ).toString("base64url");

    const tamperedToken = `${tamperedPayload}.${sig}`;
    const result = verifySessionToken(tamperedToken);
    assert.strictEqual(result, null, "Tampered signature must be rejected");
  });

  it("2.3: rejects expired sessions", () => {
    const { token } = createSession({
      userId: "usr-expired",
      email: "expired@test.gov.in",
      role: "applicant",
      isRegulatoryOfficer: false,
      durationMs: -1000, // already expired
    });

    const result = verifySessionToken(token);
    assert.strictEqual(result, null, "Expired session token must be rejected");
  });

  it("2.4: rejects revoked sessions (logout behavior)", () => {
    const { token, session } = createSession({
      userId: "usr-logout",
      email: "logout@test.gov.in",
      role: "scrutiny_officer",
      isRegulatoryOfficer: true,
    });

    // Valid prior to revocation
    assert.ok(verifySessionToken(token));

    // User logs out
    const revoked = revokeSession(session.sessionId);
    assert.strictEqual(revoked, true);

    // Reuse attempt must fail
    const reused = verifySessionToken(token);
    assert.strictEqual(reused, null, "Revoked session must be rejected upon reuse");
  });

  it("2.5: durable session persistence: revocations survive cold process restart via journal", () => {
    const { token, session } = createSession({
      userId: "usr-restart-test",
      email: "restart@test.gov.in",
      role: "scrutiny_officer",
      isRegulatoryOfficer: true,
    });

    assert.ok(verifySessionToken(token), "Token should be valid initially");

    // Revoke the session
    revokeSession(session.sessionId, "LOGOUT_BEFORE_RESTART");

    // Re-initialize from persistent journal (simulating process restart)
    loadPersistedRevocations();

    // Verify that the token remains revoked
    const resultAfterRestart = verifySessionToken(token);
    assert.strictEqual(
      resultAfterRestart,
      null,
      "Revocation must persist across cold process restart"
    );
  });

  it("2.6: key rotation: token signed with previous rotation key verifies successfully", () => {
    const rotationKey = "secondary_rotation_secret_minimum_32_characters_long_123";
    const origRotation = process.env.AUTH_SECRET_ROTATION;
    try {
      process.env.AUTH_SECRET_ROTATION = rotationKey;

      // Construct a token signed with rotationKey
      const data = {
        sessionId: "sess-rotation-01",
        userId: "usr-rot-01",
        email: "rot@test.gov.in",
        role: "applicant",
        isRegulatoryOfficer: false,
        createdAt: Date.now(),
        expiresAt: Date.now() + 60000,
        revoked: false,
      };
      const payloadB64 = Buffer.from(JSON.stringify(data)).toString("base64url");
      const sig = crypto.createHmac("sha256", rotationKey).update(payloadB64).digest("base64url");
      const rotationToken = `${payloadB64}.${sig}`;

      const verified = verifySessionToken(rotationToken);
      assert.ok(verified, "Token signed with previous rotation key must verify in constant time");
      assert.strictEqual(verified?.userId, "usr-rot-01");
    } finally {
      process.env.AUTH_SECRET_ROTATION = origRotation;
    }
  });

  it("2.7: simultaneous logout and authenticated verification concurrency", async () => {
    const { token, session } = createSession({
      userId: "usr-concurrent-test",
      email: "concurrent@test.gov.in",
      role: "scrutiny_officer",
      isRegulatoryOfficer: true,
    });

    assert.ok(verifySessionToken(token), "Token must initially be valid");

    // Launch 20 concurrent requests interleaved with a logout
    const requests = Array.from({ length: 20 }, async (_, i) => {
      if (i === 10) {
        revokeSession(session.sessionId, "CONCURRENT_LOGOUT");
      }
      return verifySessionToken(token);
    });

    const results = await Promise.all(requests);
    assert.strictEqual(results.length, 20);

    // Final state must strictly be revoked
    assert.strictEqual(verifySessionToken(token), null, "Token must be revoked after concurrent logout");
  });

  // =========================================================================
  // 3. ELIMINATE DEFAULT FALLBACK & REJECT FORGED HEADERS (AUTH-01 & AUTH-02)
  // =========================================================================

  it("3.1: AUTH-01 FIX: Anonymous request with empty headers returns null (NO Dr. Ramanathan fallback)", () => {
    const emptyReq = new Request("http://localhost:3000/api/fdr/test-fdr/documents", {
      headers: {},
    });

    const auth = resolveAuthContext(emptyReq);
    assert.strictEqual(auth, null, "Anonymous request must NEVER default to regulatory officer");
  });

  it("3.2: AUTH-02 FIX: Forged role headers in production mode are completely rejected", () => {
    const originalEnv = process.env.NODE_ENV;
    try {
      // Simulate production environment
      (process.env as Record<string, string | undefined>).NODE_ENV = "production";

      const spoofedReq = new Request("http://localhost:3000/api/fdr/test-fdr/documents", {
        headers: {
          "x-user-id": "attacker-999",
          "x-user-role": "Regulatory Scrutiny Officer",
          "x-user-name": "Fake Inspector",
        },
      });

      const auth = resolveAuthContext(spoofedReq);
      assert.strictEqual(auth, null, "Spoofed headers in production must be ignored and return null");
    } finally {
      (process.env as Record<string, string | undefined>).NODE_ENV = originalEnv;
    }
  });

  it("3.3: Resolves authenticated identity from verified HttpOnly cookie", () => {
    const { token } = createSession({
      userId: "usr-cookie-officer",
      email: "reg.officer@aicte.gov.in",
      role: "scrutiny_officer",
      regulatoryDesignation: "SCRUTINY_OFFICER",
      accountStatus: "ACTIVE",
      institutionId: undefined,
      jurisdictionScopes: [
        {
          scopeType: "GLOBAL",
          status: "ACTIVE",
          effectiveFrom: new Date(Date.now() - 60_000).toISOString(),
        },
      ],
      isRegulatoryOfficer: true,
    });

    const cookieReq = new Request("http://localhost:3000/api/fdr/test-fdr/assignments", {
      headers: {
        cookie: `${SESSION_COOKIE_NAME}=${token}`,
      },
    });

    const auth = resolveAuthContext(cookieReq);
    assert.ok(auth, "Must resolve valid AuthContext from verified session cookie");
    assert.strictEqual(auth?.userId, "usr-cookie-officer");
    assert.strictEqual(auth?.regulatoryDesignation, "SCRUTINY_OFFICER");
    assert.strictEqual(auth?.isRegulatoryOfficer, true);
  });

  // =========================================================================
  // 4. RATE LIMITING & BRUTE FORCE PROTECTION
  // =========================================================================

  it("4.1: Enforces rate limiting on repeated failed authentication attempts", () => {
    const testIp = "192.168.1.100:test@aicte.gov.in";

    // 4 attempts allowed
    for (let i = 0; i < 4; i++) {
      const check = checkRateLimit(testIp, { maxAttempts: 5 });
      assert.strictEqual(check.allowed, true);
      recordFailedAttempt(testIp, { maxAttempts: 5 });
    }

    // 5th attempt
    const fifthCheck = checkRateLimit(testIp, { maxAttempts: 5 });
    assert.strictEqual(fifthCheck.allowed, true);
    const failInfo = recordFailedAttempt(testIp, { maxAttempts: 5 });
    assert.strictEqual(failInfo.blocked, true);

    // 6th attempt blocked with HTTP 429 semantics
    const blockedCheck = checkRateLimit(testIp, { maxAttempts: 5 });
    assert.strictEqual(blockedCheck.allowed, false);
    assert.ok((blockedCheck.retryAfterSeconds ?? 0) > 0);

    // Reset allows access immediately
    resetRateLimit(testIp);
    const resetCheck = checkRateLimit(testIp, { maxAttempts: 5 });
    assert.strictEqual(resetCheck.allowed, true);
  });

  // =========================================================================
  // 5. OBJECT-LEVEL AUTHORIZATION & TENANCY BOUNDARY (RBAC)
  // =========================================================================

  it("5.1: Regulatory officers require explicit jurisdiction scope for cross-institution oversight", () => {
    const scopedOfficer = {
      userId: "usr-reg-01",
      userName: "Officer Raman",
      userRole: "scrutiny_officer",
      regulatoryDesignation: "SCRUTINY_OFFICER" as const,
      jurisdictionScopes: [
        {
          scopeType: "GLOBAL" as const,
          status: "ACTIVE" as const,
          effectiveFrom: new Date(Date.now() - 60_000).toISOString(),
        },
      ],
      isRegulatoryOfficer: true,
    };

    const check = verifyFdrAccess(scopedOfficer, "inst-target-999");
    assert.strictEqual(check.allowed, true);

    const unscopedOfficer = {
      ...scopedOfficer,
      jurisdictionScopes: [],
    };
    const denied = verifyFdrAccess(unscopedOfficer, "inst-target-999");
    assert.strictEqual(denied.allowed, false);
    assert.strictEqual(denied.code, "JURISDICTION_DENIED");
  });

  it("5.2: Institutional applicant is permitted access only to their own institution", () => {
    const applicant = {
      userId: "usr-app-01",
      userName: "College Nodal Officer",
      userRole: "applicant",
      institutionId: "inst-col-101",
      isRegulatoryOfficer: false,
    };

    // Access own institution
    const ownCheck = verifyFdrAccess(applicant, "inst-col-101");
    assert.strictEqual(ownCheck.allowed, true);

    // Attempt cross-institution access (BOLA attack)
    const rivalCheck = verifyFdrAccess(applicant, "inst-col-999");
    assert.strictEqual(rivalCheck.allowed, false);
    assert.ok(rivalCheck.reason?.includes("Access Denied"));
  });

  // =========================================================================
  // 6. AUTH DATABASE CONNECTIVITY CLASSIFICATION (JSON 503 vs HTTP 500)
  // =========================================================================

  it("6.1: Classifies Prisma/pg connectivity errors without swallowing non-DB errors", () => {
    assert.strictEqual(isAuthDatabaseConnectivityError({ code: "P1001" }), true);
    assert.strictEqual(
      isAuthDatabaseConnectivityError({
        name: "AggregateError",
        errors: [{ code: "ECONNREFUSED", message: "connect ECONNREFUSED 127.0.0.1:59999" }],
      }),
      true
    );
    assert.strictEqual(
      isAuthDatabaseConnectivityError({
        cause: new Error("timeout exceeded when trying to connect"),
      }),
      true
    );
    assert.strictEqual(
      isAuthDatabaseConnectivityError({
        meta: { driverAdapterError: { name: "DatabaseNotReachable" } },
      }),
      true
    );
    assert.strictEqual(isAuthDatabaseConnectivityError({ code: "P2022", message: "The column does not exist" }), false);
    assert.strictEqual(isAuthDatabaseConnectivityError({ code: "P2002", message: "Unique constraint failed" }), false);
    assert.strictEqual(isAuthDatabaseConnectivityError(new Error("Missing configuration key")), false);
  });
});
