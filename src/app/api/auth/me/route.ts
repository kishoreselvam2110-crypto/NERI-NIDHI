import { NextResponse } from "next/server";
import {
  extractTokenFromRequest,
  verifySessionTokenDurable,
} from "@/lib/auth/session";

export async function GET(req: Request) {
  const token = extractTokenFromRequest(req);
  if (!token) {
    return NextResponse.json(
      { error: "Unauthorized", message: "Authentication required." },
      { status: 401 }
    );
  }

  const session = await verifySessionTokenDurable(token);
  if (!session) {
    return NextResponse.json(
      { error: "Unauthorized", message: "Invalid, expired, or revoked session. Please log in again." },
      { status: 401 }
    );
  }

  return NextResponse.json(
    {
      success: true,
      user: {
        id: session.userId,
        email: session.email,
        role: session.role,
        institutionId: session.institutionId || null,
        institutionIds: session.institutionIds || (session.institutionId ? [session.institutionId] : []),
        isRegulatoryOfficer: session.isRegulatoryOfficer,
      },
    },
    {
      headers: { "Cache-Control": "private, no-store" },
    }
  );
}
