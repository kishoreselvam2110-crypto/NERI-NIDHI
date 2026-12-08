import { NextResponse } from "next/server";
import {
  extractTokenFromRequest,
  verifySessionTokenDurable,
  revokeSessionDurable,
  createClearSessionCookie,
} from "@/lib/auth/session";
import { extractClientIp, recordSecurityAuditEvent } from "@/lib/auth/securityAudit";

export async function POST(req: Request) {
  const token = extractTokenFromRequest(req);
  const clientIp = extractClientIp(req);

  if (token) {
    const session = await verifySessionTokenDurable(token);
    if (session && session.sessionId) {
      await revokeSessionDurable(session.sessionId, "USER_LOGOUT", {
        userId: session.userId,
        expiresAt: session.expiresAt,
        ipAddress: clientIp,
      });

      await recordSecurityAuditEvent({
        eventType: "LOGOUT",
        severity: "INFO",
        userId: session.userId,
        email: session.email,
        actorRole: session.role,
        ipAddress: clientIp,
        targetResource: "/api/auth/logout",
      });
    }
  }

  const isHttps = req.headers.get("x-forwarded-proto") === "https";
  const response = NextResponse.json({
    success: true,
    message: "Session terminated successfully.",
  });

  response.headers.set("Set-Cookie", createClearSessionCookie({ forceSecure: isHttps }));
  response.headers.set("Cache-Control", "no-store");
  return response;
}
