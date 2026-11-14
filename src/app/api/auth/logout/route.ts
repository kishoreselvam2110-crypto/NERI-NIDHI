import { NextResponse } from "next/server";
import {
  extractTokenFromRequest,
  verifySessionToken,
  revokeSession,
  createClearSessionCookie,
} from "@/lib/auth/session";

export async function POST(req: Request) {
  const token = extractTokenFromRequest(req);
  if (token) {
    const session = verifySessionToken(token);
    if (session && session.sessionId) {
      revokeSession(session.sessionId);
    }
  }

  const response = NextResponse.json({
    success: true,
    message: "Session terminated successfully.",
  });

  response.headers.set("Set-Cookie", createClearSessionCookie());
  return response;
}
