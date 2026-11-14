import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

export interface SessionData {
  sessionId: string;
  userId: string;
  email: string;
  role: string;
  institutionId?: string;
  isRegulatoryOfficer: boolean;
  createdAt: number;
  expiresAt: number;
  revoked: boolean;
}

export interface RevocationRecord {
  sessionId: string;
  userId?: string;
  revokedAt: number;
  reason?: string;
}

export const SESSION_COOKIE_NAME = "fdr_session";
export const DEFAULT_SESSION_DURATION_MS = 24 * 60 * 60 * 1000; // 24 hours

// In-memory cache for fast O(1) synchronous validation
const activeSessions = new Map<string, SessionData>();
const revokedSessionIds = new Set<string>();
let isInitializedFromDisk = false;

/**
 * Resolves the persistent revocation journal file path.
 * Survives server restarts and provides local crash recovery on persistent volumes.
 *
 * ARCHITECTURAL DEPLOYMENT RESTRICTION:
 * This local JSONL revocation journal is designed for single-node / container deployments
 * with persistent storage volumes. In horizontally autoscaled multi-node clusters across separate
 * ephemeral compute instances, session revocation state must be backed by a shared distributed
 * store (e.g. Redis or PostgreSQL session table) for sub-second cross-node synchronization.
 */
export function getSessionStorePath(): string {
  const customPath = process.env.FDR_SESSION_STORE_PATH;
  if (customPath) return path.resolve(customPath);
  return path.resolve(process.cwd(), "storage", "private", ".fdr-session-revocations.jsonl");
}

/**
 * Loads persisted revocations from the append-only journal file.
 * Includes symlink protection and safely skips corrupted lines without throwing.
 */
export function loadPersistedRevocations(): void {
  try {
    const filePath = getSessionStorePath();
    if (!fs.existsSync(filePath)) {
      isInitializedFromDisk = true;
      return;
    }

    // Symlink attack defense: refuse to read if file is a symlink
    const stat = fs.lstatSync(filePath);
    if (stat.isSymbolicLink()) {
      console.error("[SessionStore] Security Alert: Session revocation file is a symlink! Refusing to load.");
      isInitializedFromDisk = true;
      return;
    }

    const content = fs.readFileSync(filePath, "utf-8");
    const lines = content.split("\n");
    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed) continue;
      try {
        const record = JSON.parse(trimmed) as RevocationRecord;
        if (record.sessionId && typeof record.sessionId === "string") {
          revokedSessionIds.add(record.sessionId);
        }
      } catch {
        // Skip malformed records safely
      }
    }
    isInitializedFromDisk = true;
  } catch (err) {
    console.warn("[SessionStore] Warning: Unable to read persistent revocations file:", err);
    isInitializedFromDisk = true;
  }
}

/**
 * Appends a revocation record to the durable persistent journal.
 * Defends against symlink traversal and sets restrictive 0o600 file permissions.
 */
function persistRevocation(record: RevocationRecord): void {
  try {
    const filePath = getSessionStorePath();
    const dir = path.dirname(filePath);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
    }

    // Symlink attack defense: refuse to write if destination exists and is a symlink
    if (fs.existsSync(filePath)) {
      const stat = fs.lstatSync(filePath);
      if (stat.isSymbolicLink()) {
        console.error("[SessionStore] Security Alert: Target revocation file is a symlink! Refusing to append.");
        return;
      }
    }

    fs.appendFileSync(filePath, JSON.stringify(record) + "\n", {
      encoding: "utf-8",
      mode: 0o600,
    });
  } catch (err) {
    console.error("[SessionStore] Critical: Failed to persist session revocation to disk:", err);
  }
}

/**
 * Checks whether a given sessionId has been marked revoked.
 */
export function isSessionRevoked(sessionId: string): boolean {
  if (!isInitializedFromDisk) {
    loadPersistedRevocations();
  }
  if (revokedSessionIds.has(sessionId)) {
    return true;
  }
  const session = activeSessions.get(sessionId);
  return !!session?.revoked;
}

/**
 * Resolves all active authentication secrets (primary and rotation keys).
 */
export function getAllAuthSecrets(): string[] {
  const primary = getAuthSecret();
  const rotationStr = process.env.AUTH_SECRET_ROTATION || process.env.AUTH_SECRETS || "";
  const rotationKeys = rotationStr
    .split(",")
    .map((s) => s.trim())
    .filter((s) => s.length >= 32);

  return [primary, ...rotationKeys];
}

/**
 * Resolves the authentication secret key.
 * In production, requires a high-entropy secret >= 32 characters.
 */
export function getAuthSecret(): string {
  const secret = process.env.AUTH_SECRET || process.env.NEXTAUTH_SECRET;
  if (!secret) {
    if (process.env.NODE_ENV === "production") {
      throw new Error("FATAL: AUTH_SECRET must be configured in production environment.");
    }
    // Safe development fallback
    return "fdr_guardian_dev_secret_insecure_min_32_characters_long_key";
  }
  if (secret.length < 32 && process.env.NODE_ENV === "production") {
    throw new Error("FATAL: AUTH_SECRET must be at least 32 characters long in production.");
  }
  return secret;
}

/**
 * Computes an HMAC-SHA256 signature for the given payload string.
 */
function signPayload(payload: string, secret: string): string {
  return crypto.createHmac("sha256", secret).update(payload).digest("base64url");
}

/**
 * Creates a cryptographically signed session token.
 * Format: `<base64urlPayload>.<hmacSignature>`
 */
export function createSignedSessionToken(data: SessionData): string {
  const secret = getAuthSecret();
  const payloadStr = JSON.stringify(data);
  const encodedPayload = Buffer.from(payloadStr, "utf-8").toString("base64url");
  const signature = signPayload(encodedPayload, secret);
  return `${encodedPayload}.${signature}`;
}

/**
 * Verifies a signed session token.
 * Validates HMAC signature against primary key and rotation keys in constant time,
 * checks expiration time, and queries revocation state.
 */
export function verifySessionToken(token: string): SessionData | null {
  if (!token || typeof token !== "string" || !token.includes(".")) {
    return null;
  }

  const [encodedPayload, signature] = token.split(".");
  if (!encodedPayload || !signature) {
    return null;
  }

  const secrets = getAllAuthSecrets();
  const signatureBuffer = Buffer.from(signature);
  let isSignatureValid = false;

  // Constant-time check across active secrets to support zero-downtime key rotation
  for (const secret of secrets) {
    const candidateSig = signPayload(encodedPayload, secret);
    const candidateBuffer = Buffer.from(candidateSig);
    if (
      signatureBuffer.length === candidateBuffer.length &&
      crypto.timingSafeEqual(signatureBuffer, candidateBuffer)
    ) {
      isSignatureValid = true;
      break;
    }
  }

  if (!isSignatureValid) {
    return null;
  }

  try {
    const jsonStr = Buffer.from(encodedPayload, "base64url").toString("utf-8");
    const data = JSON.parse(jsonStr) as SessionData;

    // Check expiration
    if (!data.expiresAt || data.expiresAt <= Date.now()) {
      return null;
    }

    // Check server-side revocation registry (both memory cache and persistent journal)
    if (isSessionRevoked(data.sessionId)) {
      return null;
    }

    return data;
  } catch {
    return null;
  }
}

/**
 * Creates and registers a new active user session.
 */
export function createSession(params: {
  userId: string;
  email: string;
  role: string;
  institutionId?: string;
  isRegulatoryOfficer: boolean;
  durationMs?: number;
}): { token: string; session: SessionData } {
  const now = Date.now();
  const duration = params.durationMs ?? DEFAULT_SESSION_DURATION_MS;
  // High-entropy session identifier: UUIDv4 + 128-bit cryptographically secure random entropy
  const sessionId = `${crypto.randomUUID()}_${crypto.randomBytes(16).toString("hex")}`;

  const session: SessionData = {
    sessionId,
    userId: params.userId,
    email: params.email,
    role: params.role,
    institutionId: params.institutionId,
    isRegulatoryOfficer: params.isRegulatoryOfficer,
    createdAt: now,
    expiresAt: now + duration,
    revoked: false,
  };

  activeSessions.set(sessionId, session);
  const token = createSignedSessionToken(session);

  return { token, session };
}

/**
 * Revokes a session by ID (e.g. upon user logout).
 * Persists revocation to durable journal so revocation survives server restarts.
 */
export function revokeSession(sessionId: string, reason: string = "USER_LOGOUT"): boolean {
  revokedSessionIds.add(sessionId);
  persistRevocation({
    sessionId,
    revokedAt: Date.now(),
    reason,
  });

  const session = activeSessions.get(sessionId);
  if (session) {
    session.revoked = true;
    activeSessions.set(sessionId, session);
  }
  return true;
}

/**
 * Revokes all sessions belonging to a specific user (e.g. upon password reset or role change).
 * Persists revocations to durable journal so revocation survives server restarts.
 */
export function revokeAllUserSessions(userId: string, reason: string = "USER_REVOCATION"): number {
  let count = 0;
  for (const session of activeSessions.values()) {
    if (session.userId === userId && !session.revoked) {
      session.revoked = true;
      revokedSessionIds.add(session.sessionId);
      persistRevocation({
        sessionId: session.sessionId,
        userId,
        revokedAt: Date.now(),
        reason,
      });
      count++;
    }
  }
  return count;
}

/**
 * Clears the session store (for test suite isolation).
 */
export function clearSessionStore(): void {
  activeSessions.clear();
  revokedSessionIds.clear();
  isInitializedFromDisk = false;
  try {
    const filePath = getSessionStorePath();
    if (fs.existsSync(filePath)) {
      fs.unlinkSync(filePath);
    }
  } catch {
    // Ignore test cleanup errors
  }
}

/**
 * Extracts a session token from an incoming HTTP Request.
 * Checks Cookie header first (`fdr_session`), then `Authorization: Bearer <token>`.
 */
export function extractTokenFromRequest(req: Request): string | null {
  // 1. Check Cookie header
  const cookieHeader = req.headers.get("cookie");
  if (cookieHeader) {
    const cookies = cookieHeader.split(";").map((c) => c.trim());
    for (const cookie of cookies) {
      if (cookie.startsWith(`${SESSION_COOKIE_NAME}=`)) {
        const token = cookie.substring(SESSION_COOKIE_NAME.length + 1);
        if (token) return token;
      }
    }
  }

  // 2. Check Authorization: Bearer <token> header
  const authHeader = req.headers.get("authorization");
  if (authHeader && authHeader.toLowerCase().startsWith("bearer ")) {
    const bearerToken = authHeader.substring(7).trim();
    if (bearerToken) return bearerToken;
  }

  return null;
}

/**
 * Builds the Set-Cookie string for a session.
 */
export function createSessionCookie(token: string, maxAgeSeconds: number = 86400): string {
  const isProd = process.env.NODE_ENV === "production";
  const secureFlag = isProd ? "; Secure" : "";
  return `${SESSION_COOKIE_NAME}=${token}; Path=/; Max-Age=${maxAgeSeconds}; HttpOnly; SameSite=Lax${secureFlag}`;
}

/**
 * Builds the Set-Cookie string to clear an existing session.
 */
export function createClearSessionCookie(): string {
  const isProd = process.env.NODE_ENV === "production";
  const secureFlag = isProd ? "; Secure" : "";
  return `${SESSION_COOKIE_NAME}=; Path=/; Max-Age=0; Expires=Thu, 01 Jan 1970 00:00:00 GMT; HttpOnly; SameSite=Lax${secureFlag}`;
}
