import { NextResponse } from "next/server";
import prisma from "@/lib/db";
import { verifyPassword, hashPassword, needsRehash } from "@/lib/auth/password";
import { createSession, createSessionCookie } from "@/lib/auth/session";
import { checkRateLimit, recordFailedAttempt, resetRateLimit } from "@/lib/auth/rateLimiter";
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
  const clientIp = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "unknown-ip";
  const rateLimitKey = `${clientIp}:${normalizedEmail}`;

  // 1. Check rate limit
  const rateCheck = checkRateLimit(rateLimitKey, { maxAttempts: 5, windowMs: 15 * 60 * 1000 });
  if (!rateCheck.allowed) {
    return NextResponse.json(
      {
        error: "Too Many Requests",
        message: `Too many failed login attempts. Please try again in ${rateCheck.retryAfterSeconds} seconds.`,
      },
      {
        status: 429,
        headers: { "Retry-After": String(rateCheck.retryAfterSeconds || 60) },
      }
    );
  }

  // 2. Query user from database
  let user;
  try {
    user = await prisma.user.findUnique({
      where: { email: normalizedEmail },
      include: { institutions: true },
    });
  } catch (dbErr) {
    console.error("[Auth API] Database connection failure during login:", dbErr);
    return NextResponse.json(
      {
        error: "DATABASE_UNAVAILABLE",
        message: "Authentication service is temporarily unavailable. Please retry shortly.",
      },
      { status: 503 }
    );
  }

  // 3. Constant-time password verification
  let isPasswordValid = false;
  if (user && user.password_hash) {
    isPasswordValid = await verifyPassword(password, user.password_hash);
  } else {
    // Artificial delay to prevent timing-based user enumeration
    await new Promise((resolve) => setTimeout(resolve, 50));
  }

  if (!user || !isPasswordValid) {
    const failedInfo = recordFailedAttempt(rateLimitKey);
    const retryMsg = failedInfo.blocked
      ? ` Account locked for ${failedInfo.retryAfterSeconds} seconds.`
      : "";

    return NextResponse.json(
      {
        error: "Unauthorized",
        message: `Invalid email or password.${retryMsg}`,
      },
      { status: 401 }
    );
  }

  // 4. Reset rate limiting on successful login
  resetRateLimit(rateLimitKey);

  // 4a. Transparent credential upgrade: rehash on login if using older parameters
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

  // 5. Create secure session
  const institutionId = user.institutions?.[0]?.id;
  const isRegulatoryOfficer = CENTRAL_REGULATORY_ROLES.includes(user.role);

  const { token, session } = createSession({
    userId: user.id,
    email: user.email,
    role: user.role,
    institutionId,
    isRegulatoryOfficer,
  });

  // 6. Return response with HttpOnly cookie
  const cookieHeader = createSessionCookie(token, 86400);

  const response = NextResponse.json({
    success: true,
    user: {
      id: user.id,
      email: user.email,
      role: user.role,
      institutionId,
      isRegulatoryOfficer,
    },
    message: "Authentication successful.",
  });

  response.headers.set("Set-Cookie", cookieHeader);
  return response;
}
