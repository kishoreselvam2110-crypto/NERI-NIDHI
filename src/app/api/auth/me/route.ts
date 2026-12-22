import { NextResponse } from "next/server";
import {
  extractTokenFromRequest,
  verifySessionTokenDurable,
} from "@/lib/auth/session";
import { buildAuthServiceErrorResponse } from "@/lib/auth/authHttpErrors";

export async function GET(req: Request) {
  try {
    const token = extractTokenFromRequest(req);
    if (!token) {
      return NextResponse.json(
        { error: "Unauthorized", message: "Authentication required." },
        { status: 401, headers: { "Cache-Control": "private, no-store" } }
      );
    }

    const session = await verifySessionTokenDurable(token);
    if (!session) {
      return NextResponse.json(
        { error: "Unauthorized", message: "Invalid, expired, or revoked session. Please log in again." },
        { status: 401, headers: { "Cache-Control": "private, no-store" } }
      );
    }

    return NextResponse.json(
      {
        success: true,
        user: {
          id: session.userId,
          email: session.email,
          displayName: session.displayName ?? null,
          role: session.role,
          accountStatus: session.accountStatus ?? "ACTIVE",
          regulatoryDesignation: session.regulatoryDesignation ?? null,
          institutionId: session.institutionId || null,
          institutionIds: session.institutionIds || (session.institutionId ? [session.institutionId] : []),
          activeMemberships: session.activeMemberships || [],
          jurisdictionScopes: session.jurisdictionScopes || [],
          assignedFdrIds: session.assignedFdrIds || [],
          isRegulatoryOfficer: session.isRegulatoryOfficer,
        },
      },
      {
        headers: { "Cache-Control": "private, no-store" },
      }
    );
  } catch (err) {
    return buildAuthServiceErrorResponse(err, "me");
  }
}
