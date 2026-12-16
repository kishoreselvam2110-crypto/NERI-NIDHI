import { NextResponse } from "next/server";
import prisma, { markDatabaseReachable } from "@/lib/db";
import { verifyPassword, hashPassword, needsRehash } from "@/lib/auth/password";
import { createSessionDurable, createSessionCookie } from "@/lib/auth/session";
import {
  checkRateLimitDurable,
  recordFailedAttemptDurable,
  resetRateLimitDurable,
} from "@/lib/auth/rateLimiter";
import { buildAuthServiceErrorResponse } from "@/lib/auth/authHttpErrors";
import { extractClientIp, recordSecurityAuditEvent } from "@/lib/auth/securityAudit";
import { CENTRAL_REGULATORY_ROLES } from "@/lib/fdr/auth";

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

    // 2. Query user from PostgreSQL with institutional ownership & security state
    const user = await prisma.user.findUnique({
      where: { email: normalizedEmail },
      include: { institutions: true },
    });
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

    // 5. Create durable multi-instance session bound to authoritative DB roles & institutions
    const institutionIds = (user.institutions || []).map((i) => i.id);
    const institutionId = institutionIds[0];
    const isRegulatoryOfficer = CENTRAL_REGULATORY_ROLES.includes(user.role);

    const { token, session } = await createSessionDurable({
      userId: user.id,
      email: user.email,
      role: user.role,
      institutionId,
      institutionIds,
      isRegulatoryOfficer,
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
      details: { sessionIdPrefix: session.sessionId.slice(0, 12), institutionIds },
    });

    // 6. Return response with HttpOnly, SameSite=Lax (+ Secure over HTTPS / production) cookie
    const isHttps = req.headers.get("x-forwarded-proto") === "https";
    const cookieHeader = createSessionCookie(token, 86400, { forceSecure: isHttps });

    const response = NextResponse.json({
      success: true,
      user: {
        id: user.id,
        email: user.email,
        role: user.role,
        institutionId,
        institutionIds,
        isRegulatoryOfficer,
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
