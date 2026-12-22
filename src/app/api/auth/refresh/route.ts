import { NextResponse } from "next/server";
import {
  extractTokenFromRequest,
  rotateSessionDurable,
  createSessionCookie,
} from "@/lib/auth/session";
import { extractClientIp } from "@/lib/auth/securityAudit";
import { buildAuthServiceErrorResponse } from "@/lib/auth/authHttpErrors";

/**
 * POST /api/auth/refresh
 * Rotates a valid session cookie: revokes the previous sessionId durably
 * and issues a fresh signed session token bound to authoritative DB permissions.
 */
export async function POST(req: Request) {
  try {
    const token = extractTokenFromRequest(req);
    if (!token) {
      return NextResponse.json(
        { error: "Unauthorized", message: "Authentication required to rotate session." },
        { status: 401, headers: { "Cache-Control": "no-store" } }
      );
    }

    const clientIp = extractClientIp(req);
    const rotated = await rotateSessionDurable(token, {
      ipAddress: clientIp,
      userAgent: req.headers.get("user-agent") || undefined,
    });

    if (!rotated) {
      return NextResponse.json(
        { error: "Unauthorized", message: "Session is invalid, expired, or revoked." },
        { status: 401, headers: { "Cache-Control": "no-store" } }
      );
    }

    const isHttps = req.headers.get("x-forwarded-proto") === "https";
    const response = NextResponse.json({
      success: true,
      user: {
        id: rotated.session.userId,
        email: rotated.session.email,
        displayName: rotated.session.displayName ?? null,
        role: rotated.session.role,
        accountStatus: rotated.session.accountStatus ?? "ACTIVE",
        regulatoryDesignation: rotated.session.regulatoryDesignation ?? null,
        institutionId: rotated.session.institutionId || null,
        institutionIds: rotated.session.institutionIds || [],
        activeMemberships: rotated.session.activeMemberships || [],
        jurisdictionScopes: rotated.session.jurisdictionScopes || [],
        assignedFdrIds: rotated.session.assignedFdrIds || [],
        isRegulatoryOfficer: rotated.session.isRegulatoryOfficer,
      },
      message: "Session rotated successfully.",
    });

    response.headers.set(
      "Set-Cookie",
      createSessionCookie(rotated.token, 86400, { forceSecure: isHttps })
    );
    response.headers.set("Cache-Control", "no-store");
    return response;
  } catch (err) {
    return buildAuthServiceErrorResponse(err, "refresh");
  }
}
