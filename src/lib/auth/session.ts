import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import prisma, { isDatabaseExpectedOnline } from "../db.ts";
import { hashPassword } from "./password.ts";
import { recordSecurityAuditEvent } from "./securityAudit.ts";

export interface SessionData {
  sessionId: string;
  userId: string;
  email: string;
  role: string;
  institutionId?: string;
  institutionIds?: string[];
  isRegulatoryOfficer: boolean;
  sessionVersion?: number;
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
const FUTURE_CLOCK_SKEW_MS = 60 * 1000;

// In-memory L1 cache for fast lookups + synchronous test compatibility
const activeSessions = new Map<string, SessionData>();
const revokedSessionIds = new Set<string>();
let isInitializedFromDisk = false;

export function getSessionStorePath(): string {
  const customPath = process.env.FDR_SESSION_STORE_PATH;
  if (customPath) return path.resolve(customPath);
  return path.resolve(process.cwd(), "storage", "private", ".fdr-session-revocations.jsonl");
}

/**
 * Loads persisted revocations from the append-only fallback journal file.
 * Includes symlink protection and safely skips corrupted lines.
 */
export function loadPersistedRevocations(): void {
  try {
    const filePath = getSessionStorePath();
    if (!fs.existsSync(filePath)) {
      isInitializedFromDisk = true;
      return;
    }

    const stat = fs.lstatSync(filePath);
    if (stat.isSymbolicLink()) {
      console.error("[SessionStore] Security Alert: Session revocation file is a symlink! Refusing to load.");
      isInitializedFromDisk = true;
      return;
    }

    const content = fs.readFileSync(filePath, "utf-8");
    for (const line of content.split("\n")) {
      const trimmed = line.trim();
      if (!trimmed) continue;
      try {
        const record = JSON.parse(trimmed) as RevocationRecord;
        if (record.sessionId && typeof record.sessionId === "string") {
          revokedSessionIds.add(record.sessionId);
        }
      } catch {
        // Skip malformed lines
      }
    }
    isInitializedFromDisk = true;
  } catch (err) {
    console.warn("[SessionStore] Warning: Unable to read persistent revocations file:", err);
    isInitializedFromDisk = true;
  }
}

function persistRevocationToJournal(record: RevocationRecord): void {
  try {
    const filePath = getSessionStorePath();
    const dir = path.dirname(filePath);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
    }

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
    console.error("[SessionStore] Critical: Failed to persist session revocation to fallback journal:", err);
  }
}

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

export function getAllAuthSecrets(): string[] {
  const primary = getAuthSecret();
  const rotationStr = process.env.AUTH_SECRET_ROTATION || process.env.AUTH_SECRETS || "";
  const rotationKeys = rotationStr
    .split(",")
    .map((s) => s.trim())
    .filter((s) => s.length >= 32);

  return [primary, ...rotationKeys];
}

export function getAuthSecret(): string {
  const secret = process.env.FDR_AUTH_SECRET || process.env.AUTH_SECRET || process.env.NEXTAUTH_SECRET;
  if (!secret) {
    if (process.env.NODE_ENV === "production") {
      throw new Error("FATAL: AUTH_SECRET or FDR_AUTH_SECRET must be configured in production environment.");
    }
    return "fdr_guardian_dev_secret_insecure_min_32_characters_long_key";
  }
  if (secret.length < 32 && process.env.NODE_ENV === "production") {
    throw new Error("FATAL: AUTH_SECRET/FDR_AUTH_SECRET must be at least 32 characters long in production.");
  }
  return secret;
}

function signPayload(payload: string, secret: string): string {
  return crypto.createHmac("sha256", secret).update(payload).digest("base64url");
}

export function createSignedSessionToken(data: SessionData): string {
  const secret = getAuthSecret();
  const payloadStr = JSON.stringify(data);
  const encodedPayload = Buffer.from(payloadStr, "utf-8").toString("base64url");
  const signature = signPayload(encodedPayload, secret);
  return `${encodedPayload}.${signature}`;
}

export function verifySessionToken(token: string): SessionData | null {
  if (!token || typeof token !== "string" || !token.includes(".")) {
    return null;
  }

  const parts = token.split(".");
  if (parts.length !== 2 || !parts[0] || !parts[1]) {
    return null;
  }

  const [encodedPayload, signature] = parts;
  const secrets = getAllAuthSecrets();
  const signatureBuffer = Buffer.from(signature);
  let isSignatureValid = false;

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
    const now = Date.now();

    if (!data.expiresAt || data.expiresAt <= now) {
      return null;
    }

    if (data.createdAt && data.createdAt > now + FUTURE_CLOCK_SKEW_MS) {
      return null;
    }

    if (isSessionRevoked(data.sessionId)) {
      return null;
    }

    return data;
  } catch {
    return null;
  }
}

/**
 * Multi-instance durable verification backed by PostgreSQL `revoked_sessions`,
 * `auth_sessions`, and `users` (`sessionVersion`, `tokenValidAfter`, `role`, `institutions`).
 */
export async function verifySessionTokenDurable(
  token: string,
  options?: {
    regulatoryRoles?: readonly string[];
  }
): Promise<SessionData | null> {
  const parsed = verifySessionToken(token);
  if (!parsed) {
    return null;
  }

  if (!isDatabaseExpectedOnline()) {
    return parsed;
  }

  try {
    // 1. Check multi-instance persistent revocation table
    const revokedRecord = await prisma.revokedSession.findUnique({
      where: { sessionId: parsed.sessionId },
      select: { sessionId: true },
    });

    if (revokedRecord) {
      revokedSessionIds.add(parsed.sessionId);
      return null;
    }

    // 2. Check registered session state if recorded in auth_sessions
    const dbSession = await prisma.authSession.findUnique({
      where: { sessionId: parsed.sessionId },
      select: {
        revokedAt: true,
        expiresAt: true,
        sessionVersion: true,
        roleSnapshot: true,
      },
    });

    if (dbSession) {
      if (dbSession.revokedAt !== null || dbSession.expiresAt.getTime() <= Date.now()) {
        revokedSessionIds.add(parsed.sessionId);
        return null;
      }
    }

    // 3. Revalidate user authority, sessionVersion, and tokenValidAfter from DB
    const dbUser = await prisma.user.findUnique({
      where: { id: parsed.userId },
      select: {
        id: true,
        email: true,
        role: true,
        sessionVersion: true,
        tokenValidAfter: true,
        institutions: { select: { id: true } },
      },
    });

    if (!dbUser) {
      return null;
    }

    // Reject if user-wide revocation (password reset / privilege change) occurred after token issuance
    if (
      typeof parsed.createdAt === "number" &&
      parsed.createdAt < dbUser.tokenValidAfter.getTime()
    ) {
      return null;
    }

    if (
      typeof parsed.sessionVersion === "number" &&
      parsed.sessionVersion !== dbUser.sessionVersion
    ) {
      return null;
    }

    // Reject stale/escalated role mismatch against DB truth
    if (parsed.role !== dbUser.role) {
      return null;
    }

    const dbInstitutionIds = dbUser.institutions.map((i) => i.id);
    const regulatorySet = new Set(
      options?.regulatoryRoles || [
        "Regulatory Scrutiny Officer",
        "AICTE Regional Director",
        "Central Audit Inspector",
        "Finance & Bank Liaison Desk",
        "admin",
        "scrutiny_officer",
        "evc_inspector",
      ]
    );
    const isRegulatoryOfficer = regulatorySet.has(dbUser.role);

    return {
      ...parsed,
      email: dbUser.email,
      role: dbUser.role,
      sessionVersion: dbUser.sessionVersion,
      institutionId: dbInstitutionIds[0] || undefined,
      institutionIds: dbInstitutionIds,
      isRegulatoryOfficer,
    };
  } catch {
    // If DB temporarily unreachable while already flagged in L1/journal, still denied above.
    return parsed;
  }
}

export function createSession(params: {
  userId: string;
  email: string;
  role: string;
  institutionId?: string;
  institutionIds?: string[];
  isRegulatoryOfficer: boolean;
  sessionVersion?: number;
  durationMs?: number;
}): { token: string; session: SessionData } {
  const now = Date.now();
  const duration = params.durationMs ?? DEFAULT_SESSION_DURATION_MS;
  const sessionId = `${crypto.randomUUID()}_${crypto.randomBytes(16).toString("hex")}`;
  const instIds =
    params.institutionIds && params.institutionIds.length > 0
      ? params.institutionIds
      : params.institutionId
      ? [params.institutionId]
      : [];

  const session: SessionData = {
    sessionId,
    userId: params.userId,
    email: params.email,
    role: params.role,
    institutionId: params.institutionId ?? instIds[0],
    institutionIds: instIds,
    isRegulatoryOfficer: params.isRegulatoryOfficer,
    sessionVersion: params.sessionVersion ?? 1,
    createdAt: now,
    expiresAt: now + duration,
    revoked: false,
  };

  activeSessions.set(sessionId, session);
  const token = createSignedSessionToken(session);

  return { token, session };
}

export async function createSessionDurable(params: {
  userId: string;
  email: string;
  role: string;
  institutionId?: string;
  institutionIds?: string[];
  isRegulatoryOfficer: boolean;
  sessionVersion?: number;
  durationMs?: number;
  ipAddress?: string;
  userAgent?: string;
}): Promise<{ token: string; session: SessionData }> {
  const { token, session } = createSession(params);

  if (isDatabaseExpectedOnline()) {
    try {
      await prisma.authSession.create({
        data: {
          sessionId: session.sessionId,
          userId: session.userId,
          roleSnapshot: session.role,
          sessionVersion: session.sessionVersion ?? 1,
          ipAddress: params.ipAddress || null,
          userAgent: params.userAgent ? params.userAgent.slice(0, 255) : null,
          createdAt: new Date(session.createdAt),
          lastRotatedAt: new Date(session.createdAt),
          expiresAt: new Date(session.expiresAt),
        },
      });
    } catch (err) {
      console.warn("[SessionStore] Could not record AuthSession row:", err);
    }
  }

  return { token, session };
}

export function revokeSession(sessionId: string, reason: string = "USER_LOGOUT"): boolean {
  revokedSessionIds.add(sessionId);
  persistRevocationToJournal({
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

export async function revokeSessionDurable(
  sessionId: string,
  reason: string = "USER_LOGOUT",
  meta?: { userId?: string; expiresAt?: number; ipAddress?: string }
): Promise<boolean> {
  revokeSession(sessionId, reason);

  if (isDatabaseExpectedOnline()) {
    try {
      const now = new Date();
      await prisma.$transaction(async (tx) => {
        await tx.revokedSession.upsert({
          where: { sessionId },
          create: {
            sessionId,
            userId: meta?.userId || null,
            reason,
            expiresAt: meta?.expiresAt ? new Date(meta.expiresAt) : null,
            revokedAt: now,
          },
          update: {
            reason,
            revokedAt: now,
          },
        });

        await tx.authSession.updateMany({
          where: { sessionId, revokedAt: null },
          data: { revokedAt: now, revocationReason: reason },
        });
      });

      await recordSecurityAuditEvent({
        eventType: reason === "SESSION_ROTATION" ? "SESSION_ROTATED" : "SESSION_REVOKED",
        severity: "INFO",
        userId: meta?.userId,
        targetResource: `session:${sessionId.slice(0, 16)}`,
        ipAddress: meta?.ipAddress,
        details: { reason },
      });
    } catch (err) {
      console.warn("[SessionStore] Durable session revocation write warning:", err);
    }
  }

  return true;
}

export function revokeAllUserSessions(userId: string, reason: string = "USER_REVOCATION"): number {
  let count = 0;
  for (const session of activeSessions.values()) {
    if (session.userId === userId && !session.revoked) {
      session.revoked = true;
      revokedSessionIds.add(session.sessionId);
      persistRevocationToJournal({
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
 * Durably invalidates ALL sessions belonging to `userId` across all server instances
 * by incrementing `sessionVersion`, advancing `tokenValidAfter`, and closing all `auth_sessions`.
 */
export async function revokeAllUserSessionsDurable(
  userId: string,
  reason: string = "USER_REVOCATION",
  options?: { ipAddress?: string; exceptSessionId?: string }
): Promise<{ invalidatedSessions: number; newSessionVersion: number | null }> {
  const memCount = revokeAllUserSessions(userId, reason);
  let newSessionVersion: number | null = null;
  let dbClosed = 0;

  if (isDatabaseExpectedOnline()) {
    const now = new Date();
    await prisma.$transaction(async (tx) => {
      const updatedUser = await tx.user.update({
        where: { id: userId },
        data: {
          sessionVersion: { increment: 1 },
          tokenValidAfter: now,
        },
        select: { sessionVersion: true },
      });
      newSessionVersion = updatedUser.sessionVersion;

      const activeRows = await tx.authSession.findMany({
        where: {
          userId,
          revokedAt: null,
          ...(options?.exceptSessionId
            ? { sessionId: { not: options.exceptSessionId } }
            : {}),
        },
        select: { sessionId: true, expiresAt: true },
      });

      if (activeRows.length > 0) {
        await tx.authSession.updateMany({
          where: {
            userId,
            revokedAt: null,
            ...(options?.exceptSessionId
              ? { sessionId: { not: options.exceptSessionId } }
              : {}),
          },
          data: {
            revokedAt: now,
            revocationReason: reason,
          },
        });

        for (const row of activeRows) {
          revokedSessionIds.add(row.sessionId);
          await tx.revokedSession.upsert({
            where: { sessionId: row.sessionId },
            create: {
              sessionId: row.sessionId,
              userId,
              reason,
              expiresAt: row.expiresAt,
              revokedAt: now,
            },
            update: { reason, revokedAt: now },
          });
        }
        dbClosed = activeRows.length;
      }
    });

    await recordSecurityAuditEvent({
      eventType:
        reason.includes("PRIVILEGE") || reason.includes("ROLE")
          ? "PRIVILEGE_CHANGE_REVOCATION"
          : "ALL_SESSIONS_REVOKED",
      severity: "WARNING",
      userId,
      targetResource: `user:${userId}`,
      ipAddress: options?.ipAddress,
      details: { reason, dbClosed, newSessionVersion },
    });
  }

  return {
    invalidatedSessions: Math.max(memCount, dbClosed),
    newSessionVersion,
  };
}

/**
 * Rotates an active session cleanly: revokes the previous sessionId and mints a fresh token.
 */
export async function rotateSessionDurable(
  currentToken: string,
  meta?: { ipAddress?: string; userAgent?: string }
): Promise<{ token: string; session: SessionData } | null> {
  const current = await verifySessionTokenDurable(currentToken);
  if (!current) {
    return null;
  }

  await revokeSessionDurable(current.sessionId, "SESSION_ROTATION", {
    userId: current.userId,
    expiresAt: current.expiresAt,
    ipAddress: meta?.ipAddress,
  });

  return createSessionDurable({
    userId: current.userId,
    email: current.email,
    role: current.role,
    institutionId: current.institutionId,
    institutionIds: current.institutionIds,
    isRegulatoryOfficer: current.isRegulatoryOfficer,
    sessionVersion: current.sessionVersion ?? 1,
    ipAddress: meta?.ipAddress,
    userAgent: meta?.userAgent,
  });
}

/**
 * Updates user password securely and invalidates all prior sessions globally,
 * issuing a single rotated session for the authenticated caller.
 */
export async function changeUserPasswordAndRevokeSessions(params: {
  userId: string;
  newPassword: string;
  ipAddress?: string;
  userAgent?: string;
}): Promise<{ token: string; session: SessionData }> {
  const newHash = await hashPassword(params.newPassword);
  const now = new Date();

  const updated = await prisma.$transaction(async (tx) => {
    const user = await tx.user.update({
      where: { id: params.userId },
      data: {
        password_hash: newHash,
        sessionVersion: { increment: 1 },
        tokenValidAfter: now,
      },
      include: { institutions: { select: { id: true } } },
    });

    const activeRows = await tx.authSession.findMany({
      where: { userId: params.userId, revokedAt: null },
      select: { sessionId: true, expiresAt: true },
    });

    if (activeRows.length > 0) {
      await tx.authSession.updateMany({
        where: { userId: params.userId, revokedAt: null },
        data: { revokedAt: now, revocationReason: "PASSWORD_CHANGED" },
      });
      for (const row of activeRows) {
        revokedSessionIds.add(row.sessionId);
        await tx.revokedSession.upsert({
          where: { sessionId: row.sessionId },
          create: {
            sessionId: row.sessionId,
            userId: params.userId,
            reason: "PASSWORD_CHANGED",
            expiresAt: row.expiresAt,
            revokedAt: now,
          },
          update: { reason: "PASSWORD_CHANGED", revokedAt: now },
        });
      }
    }

    return user;
  });

  await recordSecurityAuditEvent({
    eventType: "PASSWORD_CHANGED",
    severity: "WARNING",
    userId: updated.id,
    email: updated.email,
    actorRole: updated.role,
    ipAddress: params.ipAddress,
    details: { sessionVersion: updated.sessionVersion },
  });

  const instIds = updated.institutions.map((i) => i.id);
  const isRegulatoryOfficer = [
    "Regulatory Scrutiny Officer",
    "AICTE Regional Director",
    "Central Audit Inspector",
    "Finance & Bank Liaison Desk",
    "admin",
    "scrutiny_officer",
    "evc_inspector",
  ].includes(updated.role);

  return createSessionDurable({
    userId: updated.id,
    email: updated.email,
    role: updated.role,
    institutionId: instIds[0],
    institutionIds: instIds,
    isRegulatoryOfficer,
    sessionVersion: updated.sessionVersion,
    ipAddress: params.ipAddress,
    userAgent: params.userAgent,
  });
}

/**
 * Updates user role and revokes ALL existing sessions across instances immediately.
 */
export async function updateUserRoleAndRevokeSessions(params: {
  userId: string;
  newRole: "applicant" | "scrutiny_officer" | "evc_inspector" | "admin";
  actorId: string;
  ipAddress?: string;
}): Promise<{ newSessionVersion: number }> {
  const updated = await prisma.user.update({
    where: { id: params.userId },
    data: {
      role: params.newRole,
    },
    select: { id: true, email: true, role: true, sessionVersion: true },
  });

  const revRes = await revokeAllUserSessionsDurable(params.userId, "PRIVILEGE_CHANGE", {
    ipAddress: params.ipAddress,
  });

  const finalVersion = revRes.newSessionVersion ?? updated.sessionVersion;

  await recordSecurityAuditEvent({
    eventType: "PRIVILEGE_CHANGE_REVOCATION",
    severity: "WARNING",
    userId: params.userId,
    email: updated.email,
    actorRole: params.newRole,
    targetResource: `user:${params.userId}`,
    ipAddress: params.ipAddress,
    details: { changedBy: params.actorId, newRole: params.newRole, newSessionVersion: finalVersion },
  });

  return { newSessionVersion: finalVersion };
}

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
    // Ignore cleanup errors in tests
  }
}

export function extractTokenFromRequest(req: Request): string | null {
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

  const authHeader = req.headers.get("authorization");
  if (authHeader && authHeader.toLowerCase().startsWith("bearer ")) {
    const bearerToken = authHeader.substring(7).trim();
    if (bearerToken) return bearerToken;
  }

  return null;
}

export function extractTokenFromCookieHeader(cookieHeader: string | null | undefined): string | null {
  if (!cookieHeader) return null;
  const cookies = cookieHeader.split(";").map((c) => c.trim());
  for (const cookie of cookies) {
    if (cookie.startsWith(`${SESSION_COOKIE_NAME}=`)) {
      const token = cookie.substring(SESSION_COOKIE_NAME.length + 1);
      if (token) return token;
    }
  }
  return null;
}

export function createSessionCookie(
  token: string,
  maxAgeSeconds: number = 86400,
  options?: { forceSecure?: boolean }
): string {
  const isProd = process.env.NODE_ENV === "production" || options?.forceSecure === true;
  const secureFlag = isProd ? "; Secure" : "";
  return `${SESSION_COOKIE_NAME}=${token}; Path=/; Max-Age=${maxAgeSeconds}; HttpOnly; SameSite=Lax${secureFlag}`;
}

export function createClearSessionCookie(options?: { forceSecure?: boolean }): string {
  const isProd = process.env.NODE_ENV === "production" || options?.forceSecure === true;
  const secureFlag = isProd ? "; Secure" : "";
  return `${SESSION_COOKIE_NAME}=; Path=/; Max-Age=0; Expires=Thu, 01 Jan 1970 00:00:00 GMT; HttpOnly; SameSite=Lax${secureFlag}`;
}
