import { NextResponse } from "next/server";
import prisma, { markDatabaseReachable } from "@/lib/db";
import { verifyPassword, validatePasswordStrength } from "@/lib/auth/password";
import {
  extractTokenFromRequest,
  verifySessionTokenDurable,
  changeUserPasswordAndRevokeSessions,
  createSessionCookie,
} from "@/lib/auth/session";
import { extractClientIp } from "@/lib/auth/securityAudit";
import { buildAuthServiceErrorResponse } from "@/lib/auth/authHttpErrors";

/**
 * POST /api/auth/change-password
 * Verifies current credentials, upgrades password hash (scrypt v2),
 * globally invalidates all prior sessions for this user across all instances,
 * and issues a fresh rotated session cookie to the caller.
 */
export async function POST(req: Request) {
  try {
    const token = extractTokenFromRequest(req);
    if (!token) {
      return NextResponse.json(
        { error: "Unauthorized", message: "Authentication required." },
        { status: 401, headers: { "Cache-Control": "no-store" } }
      );
    }

    const session = await verifySessionTokenDurable(token);
    if (!session) {
      return NextResponse.json(
        { error: "Unauthorized", message: "Invalid, expired, or revoked session." },
        { status: 401, headers: { "Cache-Control": "no-store" } }
      );
    }

    let body: unknown;
    try {
      body = await req.json();
    } catch {
      return NextResponse.json(
        { error: "Bad Request", message: "Invalid JSON request body." },
        { status: 400 }
      );
    }

    const { currentPassword, newPassword } = (body || {}) as {
      currentPassword?: string;
      newPassword?: string;
    };

    if (
      !currentPassword ||
      !newPassword ||
      typeof currentPassword !== "string" ||
      typeof newPassword !== "string"
    ) {
      return NextResponse.json(
        { error: "Bad Request", message: "currentPassword and newPassword are required." },
        { status: 400 }
      );
    }

    const strength = validatePasswordStrength(newPassword);
    if (!strength.valid) {
      return NextResponse.json(
        { error: "Weak Password", message: strength.reason },
        { status: 400 }
      );
    }

    const dbUser = await prisma.user.findUnique({
      where: { id: session.userId },
      select: { id: true, password_hash: true },
    });
    markDatabaseReachable();

    if (!dbUser || !(await verifyPassword(currentPassword, dbUser.password_hash))) {
      return NextResponse.json(
        { error: "Unauthorized", message: "Current password is incorrect." },
        { status: 401, headers: { "Cache-Control": "no-store" } }
      );
    }

    const clientIp = extractClientIp(req);
    const rotated = await changeUserPasswordAndRevokeSessions({
      userId: dbUser.id,
      newPassword,
      ipAddress: clientIp,
      userAgent: req.headers.get("user-agent") || undefined,
    });

    const isHttps = req.headers.get("x-forwarded-proto") === "https";
    const response = NextResponse.json({
      success: true,
      message: "Password updated and all prior sessions invalidated across instances.",
    });

    response.headers.set(
      "Set-Cookie",
      createSessionCookie(rotated.token, 86400, { forceSecure: isHttps })
    );
    response.headers.set("Cache-Control", "no-store");
    return response;
  } catch (err) {
    return buildAuthServiceErrorResponse(err, "change-password");
  }
}
