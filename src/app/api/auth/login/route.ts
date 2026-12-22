import { NextResponse } from "next/server";
import prisma, { markDatabaseReachable } from "@/lib/db";
import { verifyPassword, hashPassword, needsRehash } from "@/lib/auth/password";
import {
  createSessionDurable,
  createSessionCookie,
  hydrateSessionClaimsFromDbUser,
  SESSION_USER_AUTHORITY_SELECT,
  type DbAuthorityUserRecord,
} from "@/lib/auth/session";
import { validateRoleDesignationConsistency } from "@/lib/fdr/capabilities";
import {
  checkRateLimitDurable,
  recordFailedAttemptDurable,
  resetRateLimitDurable,
} from "@/lib/auth/rateLimiter";
import { buildAuthServiceErrorResponse } from "@/lib/auth/authHttpErrors";
import { extractClientIp, recordSecurityAuditEvent } from "@/lib/auth/securityAudit";

export async function POST(req: Request) {
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json(
      { error: "Bad Request", message: "Invalid JSON request payload." },
      { status: 400 }
    );
  }

  const { email, password } = (body || {}) as { email?: string; password?: string };

  if (!email || !password || typeof email !== "string" || typeof password !== "string") {
    return NextResponse.json(
      { error: "Bad Request", message: "Email and password are required." },
      { status: 400 }
    );
  }

  const normalizedEmail = email.trim().toLowerCase();
  const clientIp = extractClientIp(req);
  const ipAccountKey = `ip_email:${clientIp}:${normalizedEmail}`;
  const accountWideKey = `acct:${normalizedEmail}`;

  try {
    // 1. Check durable multi-instance rate limits (per IP+account AND account-wide)
    const [ipCheck, acctCheck] = await Promise.all([
      checkRateLimitDurable(ipAccountKey, { maxAttempts: 5, windowMs: 15 * 60 * 1000 }),
      checkRateLimitDurable(accountWideKey, { maxAttempts: 10, windowMs: 15 * 60 * 1000 }),
    ]);

    if (!ipCheck.allowed || !acctCheck.allowed) {
      const retryAfter = Math.max(
        ipCheck.retryAfterSeconds || 0,
        acctCheck.retryAfterSeconds || 0,
        60
      );
      await recordSecurityAuditEvent({
        eventType: "LOGIN_RATE_LIMITED",
        severity: "WARNING",
        email: normalizedEmail,
        ipAddress: clientIp,
        targetResource: "/api/auth/login",
        details: { retryAfterSeconds: retryAfter },
      });

      return NextResponse.json(
        {
          error: "Too Many Requests",
          message: `Too many failed login attempts. Please try again in ${retryAfter} seconds.`,
        },
        {
          status: 429,
          headers: { "Retry-After": String(retryAfter) },
        }
      );
    }

    // 2. Query user from PostgreSQL with memberships, jurisdiction scopes, and assignments
    const user = (await prisma.user.findUnique({
      where: { email: normalizedEmail },
      select: {
        ...SESSION_USER_AUTHORITY_SELECT,
        password_hash: true,
      },
    })) as (DbAuthorityUserRecord & { password_hash: string }) | null;
    markDatabaseReachable();

    // 3. Constant-time password verification
    let isPasswordValid = false;
    if (user && user.password_hash) {
      isPasswordValid = await verifyPassword(password, user.password_hash);
    } else {
      // Timing equalization delay to avoid user-existence enumeration
      await new Promise((resolve) => setTimeout(resolve, 60));
    }

    if (!user || !isPasswordValid) {
      const [ipFail, acctFail] = await Promise.all([
        recordFailedAttemptDurable(ipAccountKey, { maxAttempts: 5, windowMs: 15 * 60 * 1000 }),
        recordFailedAttemptDurable(accountWideKey, { maxAttempts: 10, windowMs: 15 * 60 * 1000 }),
      ]);

      const blocked = ipFail.blocked || acctFail.blocked;
      const retryAfter = Math.max(ipFail.retryAfterSeconds || 0, acctFail.retryAfterSeconds || 0);
      const retryMsg = blocked ? ` Account temporarily locked for ${retryAfter} seconds.` : "";

      await recordSecurityAuditEvent({
        eventType: "LOGIN_FAILED",
        severity: blocked ? "CRITICAL" : "WARNING",
        userId: user?.id || null,
        email: normalizedEmail,
        ipAddress: clientIp,
        targetResource: "/api/auth/login",
        details: { blocked, ipAttempts: ipFail.attempts, accountAttempts: acctFail.attempts },
      });

      return NextResponse.json(
        {
          error: "Unauthorized",
          message: `Invalid email or password.${retryMsg}`,
        },
        { status: 401, headers: { "Cache-Control": "no-store" } }
      );
    }

    // 3a. Enforce accountStatus and role/designation invariants fail-closed
    if (user.accountStatus !== "ACTIVE") {
      await recordSecurityAuditEvent({
        eventType: "LOGIN_FAILED",
        severity: "CRITICAL",
        userId: user.id,
        email: normalizedEmail,
        actorRole: user.role,
        ipAddress: clientIp,
        targetResource: "/api/auth/login",
        details: { accountStatus: user.accountStatus, reason: "ACCOUNT_NOT_ACTIVE" },
      });
      return NextResponse.json(
        {
          error: "Forbidden",
          code: "ACCOUNT_NOT_ACTIVE",
          message: `User account is ${user.accountStatus} and cannot establish a session.`,
        },
        { status: 403, headers: { "Cache-Control": "no-store" } }
      );
    }

    const pairCheck = validateRoleDesignationConsistency(
      user.role,
      user.regulatoryDesignation
    );
    if (!pairCheck.valid) {
      await recordSecurityAuditEvent({
        eventType: "PRIVILEGE_ESCALATION_DENIED",
        severity: "CRITICAL",
        userId: user.id,
        email: normalizedEmail,
        actorRole: user.role,
        ipAddress: clientIp,
        targetResource: "/api/auth/login",
        details: {
          role: user.role,
          regulatoryDesignation: user.regulatoryDesignation,
          reason: pairCheck.reason,
        },
      });
      return NextResponse.json(
        {
          error: "Forbidden",
          code: "ROLE_DESIGNATION_INVALID",
          message: "Account governance metadata is inconsistent; please contact administrator.",
        },
        { status: 403, headers: { "Cache-Control": "no-store" } }
      );
    }

    // 4. Reset rate limiting on successful authentication
    await Promise.all([
      resetRateLimitDurable(ipAccountKey),
      resetRateLimitDurable(accountWideKey),
    ]);

    // 4a. Transparent credential upgrade: rehash on login if using legacy scrypt params
    if (user.password_hash && needsRehash(user.password_hash)) {
      try {
        const upgradedHash = await hashPassword(password);
        await prisma.user.update({
          where: { id: user.id },
          data: { password_hash: upgradedHash },
        });
      } catch (rehashErr) {
        console.warn("[Auth API] Transparent password rehash deferred:", rehashErr);
      }
    }

    // 5. Hydrate authoritative scopes & create durable multi-instance session
    const hydrated = hydrateSessionClaimsFromDbUser(user);

    const { token, session } = await createSessionDurable({
      userId: user.id,
      email: user.email,
      displayName: hydrated.displayName,
      role: user.role,
      accountStatus: hydrated.accountStatus,
      regulatoryDesignation: hydrated.regulatoryDesignation,
      institutionId: hydrated.institutionId,
      institutionIds: hydrated.institutionIds,
      activeMemberships: hydrated.activeMemberships,
      hasAnyPersistedMemberships: hydrated.hasAnyPersistedMemberships,
      jurisdictionScopes: hydrated.jurisdictionScopes,
      assignedFdrIds: hydrated.assignedFdrIds,
      isRegulatoryOfficer: hydrated.isRegulatoryOfficer,
      sessionVersion: user.sessionVersion,
      ipAddress: clientIp,
      userAgent: req.headers.get("user-agent") || undefined,
    });

    await recordSecurityAuditEvent({
      eventType: "LOGIN_SUCCESS",
      severity: "INFO",
      userId: user.id,
      email: user.email,
      actorRole: user.role,
      ipAddress: clientIp,
      targetResource: "/api/auth/login",
      details: {
        sessionIdPrefix: session.sessionId.slice(0, 12),
        regulatoryDesignation: hydrated.regulatoryDesignation,
        institutionIds: hydrated.institutionIds,
        jurisdictionScopeCount: hydrated.jurisdictionScopes.length,
        assignedFdrCount: hydrated.assignedFdrIds.length,
      },
    });

    // 6. Return response with HttpOnly, SameSite=Lax (+ Secure over HTTPS / production) cookie
    const isHttps = req.headers.get("x-forwarded-proto") === "https";
    const cookieHeader = createSessionCookie(token, 86400, { forceSecure: isHttps });

    const response = NextResponse.json({
      success: true,
      user: {
        id: user.id,
        email: user.email,
        displayName: hydrated.displayName,
        role: user.role,
        accountStatus: hydrated.accountStatus,
        regulatoryDesignation: hydrated.regulatoryDesignation,
        institutionId: hydrated.institutionId || null,
        institutionIds: hydrated.institutionIds,
        activeMemberships: hydrated.activeMemberships,
        jurisdictionScopes: hydrated.jurisdictionScopes,
        assignedFdrIds: hydrated.assignedFdrIds,
        isRegulatoryOfficer: hydrated.isRegulatoryOfficer,
      },
      message: "Authentication successful.",
    });

    response.headers.set("Set-Cookie", cookieHeader);
    response.headers.set("Cache-Control", "no-store");
    return response;
  } catch (err) {
    return buildAuthServiceErrorResponse(err, "login");
  }
}
