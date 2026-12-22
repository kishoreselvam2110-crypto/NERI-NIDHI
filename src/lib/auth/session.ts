import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import prisma, {
  DatabaseUnavailableError,
  isDatabaseExpectedOnline,
  markDatabaseUnreachable,
} from "../db.ts";
import { isAuthDatabaseConnectivityError } from "./dbConnectivityError.ts";
import { hashPassword } from "./password.ts";
import { recordSecurityAuditEvent } from "./securityAudit.ts";
import {
  isJurisdictionScopeActive,
  isWithinEffectiveWindow,
  validateRoleDesignationConsistency,
  type JurisdictionScopeClaim,
  type MembershipClaim,
  type RegulatoryDesignation,
  type Role,
  type UserAccountStatus,
} from "../fdr/capabilities.ts";

export interface SessionData {
  sessionId: string;
  userId: string;
  email: string;
  displayName?: string | null;
  role: string;
  accountStatus?: UserAccountStatus | string;
  regulatoryDesignation?: RegulatoryDesignation | null;
  institutionId?: string;
  institutionIds?: string[];
  activeMemberships?: MembershipClaim[];
  hasAnyPersistedMemberships?: boolean;
  jurisdictionScopes?: JurisdictionScopeClaim[];
  assignedFdrIds?: string[];
  isRegulatoryOfficer: boolean;
  sessionVersion?: number;
  createdAt: number;
  expiresAt: number;
  revoked: boolean;
}

export type DurableSessionVerificationResult =
  | { status: "AUTHENTICATED"; session: SessionData }
  | { status: "UNAUTHENTICATED"; reason: string }
  | { status: "DATABASE_UNAVAILABLE"; reason: string; error?: unknown };

export const SESSION_USER_AUTHORITY_SELECT = {
  id: true,
  email: true,
  displayName: true,
  role: true,
  accountStatus: true,
  regulatoryDesignation: true,
  sessionVersion: true,
  tokenValidAfter: true,
  institutions: {
    select: { id: true, verificationStatus: true },
  },
  memberships: {
    select: {
      institutionId: true,
      membershipRole: true,
      status: true,
      isPrimary: true,
      effectiveFrom: true,
      effectiveTo: true,
    },
  },
  jurisdictionScopes: {
    select: {
      id: true,
      scopeType: true,
      regionCode: true,
      state: true,
      district: true,
      institutionId: true,
      status: true,
      effectiveFrom: true,
      effectiveTo: true,
      revokedAt: true,
    },
  },
  assignedFdrReviews: {
    where: { status: "ACTIVE" },
    select: { fdrId: true },
  },
} as const;

export interface DbAuthorityUserRecord {
  id: string;
  email: string;
  displayName?: string | null;
  role: Role | string;
  accountStatus: UserAccountStatus | string;
  regulatoryDesignation: RegulatoryDesignation | null;
  sessionVersion: number;
  tokenValidAfter: Date;
  institutions: Array<{ id: string; verificationStatus?: string | null }>;
  memberships?: Array<{
    institutionId: string;
    membershipRole: MembershipClaim["membershipRole"];
    status: MembershipClaim["status"];
    isPrimary: boolean;
    effectiveFrom: Date;
    effectiveTo: Date | null;
  }>;
  jurisdictionScopes?: Array<{
    id: string;
    scopeType: JurisdictionScopeClaim["scopeType"];
    regionCode: string | null;
    state: string | null;
    district: string | null;
    institutionId: string | null;
    status: JurisdictionScopeClaim["status"];
    effectiveFrom: Date;
    effectiveTo: Date | null;
    revokedAt: Date | null;
  }>;
  assignedFdrReviews?: Array<{ fdrId: string }>;
}

/**
 * Hydrates authoritative institution memberships (with zero-row legacy ownership
 * fallback precedence), active within-window jurisdiction scopes, and ACTIVE FDR
 * reviewer assignments from the persisted PostgreSQL User graph.
 */
export function hydrateSessionClaimsFromDbUser(
  dbUser: DbAuthorityUserRecord,
  now: Date = new Date()
) {
  const allMemberships = dbUser.memberships || [];
  const hasAnyPersistedMemberships = allMemberships.length > 0;

  const dereggedInstitutionIds = new Set(
    (dbUser.institutions || [])
      .filter((i) => i.verificationStatus === "DEREGISTERED")
      .map((i) => i.id)
  );

  const activeMemberships: MembershipClaim[] = allMemberships
    .filter(
      (m) =>
        m.status === "ACTIVE" &&
        !dereggedInstitutionIds.has(m.institutionId) &&
        isWithinEffectiveWindow(m.effectiveFrom, m.effectiveTo, now)
    )
    .map((m) => ({
      institutionId: m.institutionId,
      membershipRole: m.membershipRole,
      status: m.status,
      isPrimary: m.isPrimary,
      effectiveFrom: m.effectiveFrom.toISOString(),
      effectiveTo: m.effectiveTo ? m.effectiveTo.toISOString() : null,
    }));

  // Zero-row legacy fallback: ONLY grant Institution.userId access if the user has zero rows in user_institution_memberships.
  const institutionIds = hasAnyPersistedMemberships
    ? Array.from(new Set(activeMemberships.map((m) => m.institutionId)))
    : (dbUser.institutions || [])
        .filter((i) => i.verificationStatus !== "DEREGISTERED")
        .map((i) => i.id);

  const jurisdictionScopes: JurisdictionScopeClaim[] = (
    dbUser.jurisdictionScopes || []
  )
    .map((s) => ({
      id: s.id,
      scopeType: s.scopeType,
      regionCode: s.regionCode,
      state: s.state,
      district: s.district,
      institutionId: s.institutionId,
      status: s.status,
      effectiveFrom: s.effectiveFrom.toISOString(),
      effectiveTo: s.effectiveTo ? s.effectiveTo.toISOString() : null,
      revokedAt: s.revokedAt ? s.revokedAt.toISOString() : null,
    }))
    .filter((s) => isJurisdictionScopeActive(s, now));

  const assignedFdrIds = Array.from(
    new Set((dbUser.assignedFdrReviews || []).map((a) => a.fdrId))
  );

  const rolePair = validateRoleDesignationConsistency(
    dbUser.role,
    dbUser.regulatoryDesignation
  );
  const isRegulatoryOfficer =
    dbUser.role !== "applicant" &&
    dbUser.role !== "admin" &&
    dbUser.regulatoryDesignation !== "SYSTEM_ADMIN" &&
    rolePair.valid &&
    Boolean(dbUser.regulatoryDesignation);

  return {
    displayName: dbUser.displayName ?? null,
    accountStatus: dbUser.accountStatus,
    regulatoryDesignation: dbUser.regulatoryDesignation ?? null,
    institutionId: institutionIds[0] || undefined,
    institutionIds,
    activeMemberships,
    hasAnyPersistedMemberships,
    jurisdictionScopes,
    assignedFdrIds,
    isRegulatoryOfficer,
  };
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
 * Fail-closed durable session verifier distinguishing UNAUTHENTICATED (401)
 * from DATABASE_UNAVAILABLE (503). Never returns unverified cookie permissions when
 * PostgreSQL is unavailable or when user governance/revocation state mismatches.
 */
export async function verifySessionTokenDurableResult(
  token: string,
  options?: {
    regulatoryRoles?: readonly string[];
  }
): Promise<DurableSessionVerificationResult> {
  void options;
  const parsed = verifySessionToken(token);
  if (!parsed) {
    return { status: "UNAUTHENTICATED", reason: "INVALID_EXPIRED_OR_REVOKED_TOKEN" };
  }

  if (!isDatabaseExpectedOnline()) {
    return {
      status: "DATABASE_UNAVAILABLE",
      reason: "Database cooldown active; failing closed without trusting offline session claims.",
    };
  }

  try {
    // 1. Check multi-instance persistent revocation table
    const revokedRecord = await prisma.revokedSession.findUnique({
      where: { sessionId: parsed.sessionId },
      select: { sessionId: true },
    });

    if (revokedRecord) {
      revokedSessionIds.add(parsed.sessionId);
      return { status: "UNAUTHENTICATED", reason: "SESSION_REVOKED" };
    }

    // 2. Check registered session state if recorded in auth_sessions
    const dbSession = await prisma.authSession.findUnique({
      where: { sessionId: parsed.sessionId },
      select: {
        revokedAt: true,
        expiresAt: true,
        sessionVersion: true,
        roleSnapshot: true,
        designationSnapshot: true,
      },
    });

    if (dbSession) {
      if (dbSession.revokedAt !== null || dbSession.expiresAt.getTime() <= Date.now()) {
        revokedSessionIds.add(parsed.sessionId);
        return { status: "UNAUTHENTICATED", reason: "AUTH_SESSION_EXPIRED_OR_REVOKED" };
      }
    }

    // 3. Revalidate user authority, accountStatus, designation, sessionVersion, and scopes from DB
    const dbUser = (await prisma.user.findUnique({
      where: { id: parsed.userId },
      select: SESSION_USER_AUTHORITY_SELECT,
    })) as DbAuthorityUserRecord | null;

    if (!dbUser) {
      return { status: "UNAUTHENTICATED", reason: "USER_NOT_FOUND" };
    }

    if (dbUser.accountStatus !== "ACTIVE") {
      return {
        status: "UNAUTHENTICATED",
        reason: `USER_ACCOUNT_${String(dbUser.accountStatus || "INACTIVE")}`,
      };
    }

    const rolePair = validateRoleDesignationConsistency(
      dbUser.role,
      dbUser.regulatoryDesignation
    );
    if (!rolePair.valid) {
      return {
        status: "UNAUTHENTICATED",
        reason: "INVALID_DB_ROLE_DESIGNATION_PAIR",
      };
    }

    if (
      typeof parsed.createdAt === "number" &&
      parsed.createdAt < dbUser.tokenValidAfter.getTime()
    ) {
      return { status: "UNAUTHENTICATED", reason: "TOKEN_ISSUED_BEFORE_VALID_AFTER" };
    }

    if (
      typeof parsed.sessionVersion === "number" &&
      parsed.sessionVersion !== dbUser.sessionVersion
    ) {
      return { status: "UNAUTHENTICATED", reason: "SESSION_VERSION_STALE" };
    }

    if (dbSession && dbSession.sessionVersion !== dbUser.sessionVersion) {
      return { status: "UNAUTHENTICATED", reason: "DB_SESSION_VERSION_STALE" };
    }

    if (parsed.role !== dbUser.role) {
      return { status: "UNAUTHENTICATED", reason: "ROLE_MISMATCH_AGAINST_DB" };
    }

    const dbDesignation = dbUser.regulatoryDesignation ?? null;
    if (
      parsed.regulatoryDesignation !== undefined &&
      (parsed.regulatoryDesignation ?? null) !== dbDesignation
    ) {
      return { status: "UNAUTHENTICATED", reason: "DESIGNATION_MISMATCH_AGAINST_DB" };
    }

    if (
      dbSession &&
      (dbSession.roleSnapshot !== dbUser.role ||
        (dbSession.designationSnapshot ?? null) !== dbDesignation)
    ) {
      return { status: "UNAUTHENTICATED", reason: "SESSION_SNAPSHOT_STALE" };
    }

    const hydrated = hydrateSessionClaimsFromDbUser(dbUser);

    return {
      status: "AUTHENTICATED",
      session: {
        ...parsed,
        email: dbUser.email,
        displayName: hydrated.displayName,
        role: dbUser.role,
        accountStatus: hydrated.accountStatus,
        regulatoryDesignation: hydrated.regulatoryDesignation,
        sessionVersion: dbUser.sessionVersion,
        institutionId: hydrated.institutionId,
        institutionIds: hydrated.institutionIds,
        activeMemberships: hydrated.activeMemberships,
        hasAnyPersistedMemberships: hydrated.hasAnyPersistedMemberships,
        jurisdictionScopes: hydrated.jurisdictionScopes,
        assignedFdrIds: hydrated.assignedFdrIds,
        isRegulatoryOfficer: hydrated.isRegulatoryOfficer,
      },
    };
  } catch (err) {
    if (isAuthDatabaseConnectivityError(err)) {
      markDatabaseUnreachable();
    }
    return {
      status: "DATABASE_UNAVAILABLE",
      reason: "PostgreSQL unavailable while revalidating durable session authority.",
      error: err,
    };
  }
}

/**
 * Multi-instance durable verification backed by PostgreSQL. Throws
 * DatabaseUnavailableError when PostgreSQL cannot be queried (never falls back
 * to trusting offline cookies). Returns null for invalid/expired/revoked sessions.
 */
export async function verifySessionTokenDurable(
  token: string,
  options?: {
    regulatoryRoles?: readonly string[];
  }
): Promise<SessionData | null> {
  const result = await verifySessionTokenDurableResult(token, options);
  if (result.status === "DATABASE_UNAVAILABLE") {
    throw new DatabaseUnavailableError(result.reason);
  }
  return result.status === "AUTHENTICATED" ? result.session : null;
}

export function createSession(params: {
  userId: string;
  email: string;
  displayName?: string | null;
  role: string;
  accountStatus?: UserAccountStatus | string;
  regulatoryDesignation?: RegulatoryDesignation | null;
  institutionId?: string;
  institutionIds?: string[];
  activeMemberships?: MembershipClaim[];
  hasAnyPersistedMemberships?: boolean;
  jurisdictionScopes?: JurisdictionScopeClaim[];
  assignedFdrIds?: string[];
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
    displayName: params.displayName ?? null,
    role: params.role,
    accountStatus: params.accountStatus ?? "ACTIVE",
    regulatoryDesignation: params.regulatoryDesignation ?? null,
    institutionId: params.institutionId ?? instIds[0],
    institutionIds: instIds,
    activeMemberships: params.activeMemberships,
    hasAnyPersistedMemberships: params.hasAnyPersistedMemberships,
    jurisdictionScopes: params.jurisdictionScopes,
    assignedFdrIds: params.assignedFdrIds,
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
  displayName?: string | null;
  role: string;
  accountStatus?: UserAccountStatus | string;
  regulatoryDesignation?: RegulatoryDesignation | null;
  institutionId?: string;
  institutionIds?: string[];
  activeMemberships?: MembershipClaim[];
  hasAnyPersistedMemberships?: boolean;
  jurisdictionScopes?: JurisdictionScopeClaim[];
  assignedFdrIds?: string[];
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
          designationSnapshot: session.regulatoryDesignation ?? null,
          sessionVersion: session.sessionVersion ?? 1,
          ipAddress: params.ipAddress || null,
          userAgent: params.userAgent ? params.userAgent.slice(0, 255) : null,
          createdAt: new Date(session.createdAt),
          lastRotatedAt: new Date(session.createdAt),
          expiresAt: new Date(session.expiresAt),
        },
      });
    } catch (err) {
      if (isAuthDatabaseConnectivityError(err)) {
        markDatabaseUnreachable();
      }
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
    displayName: current.displayName,
    role: current.role,
    accountStatus: current.accountStatus,
    regulatoryDesignation: current.regulatoryDesignation ?? null,
    institutionId: current.institutionId,
    institutionIds: current.institutionIds,
    activeMemberships: current.activeMemberships,
    hasAnyPersistedMemberships: current.hasAnyPersistedMemberships,
    jurisdictionScopes: current.jurisdictionScopes,
    assignedFdrIds: current.assignedFdrIds,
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

  const updated = (await prisma.$transaction(async (tx) => {
    const user = await tx.user.update({
      where: { id: params.userId },
      data: {
        password_hash: newHash,
        sessionVersion: { increment: 1 },
        tokenValidAfter: now,
      },
      select: SESSION_USER_AUTHORITY_SELECT,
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
  })) as DbAuthorityUserRecord;

  await recordSecurityAuditEvent({
    eventType: "PASSWORD_CHANGED",
    severity: "WARNING",
    userId: updated.id,
    email: updated.email,
    actorRole: updated.role,
    ipAddress: params.ipAddress,
    details: { sessionVersion: updated.sessionVersion },
  });

  const hydrated = hydrateSessionClaimsFromDbUser(updated);

  return createSessionDurable({
    userId: updated.id,
    email: updated.email,
    displayName: hydrated.displayName,
    role: updated.role,
    accountStatus: hydrated.accountStatus,
    regulatoryDesignation: hydrated.regulatoryDesignation,
    institutionId: hydrated.institutionId,
    institutionIds: hydrated.institutionIds,
    activeMemberships: hydrated.activeMemberships,
    hasAnyPersistedMemberships: hydrated.hasAnyPersistedMemberships,
    jurisdictionScopes: hydrated.jurisdictionScopes,
    assignedFdrIds: hydrated.assignedFdrIds,
    isRegulatoryOfficer: hydrated.isRegulatoryOfficer,
    sessionVersion: updated.sessionVersion,
    ipAddress: params.ipAddress,
    userAgent: params.userAgent,
  });
}

/**
 * Updates user role/designation and revokes ALL existing sessions across instances immediately.
 */
export async function updateUserRoleAndRevokeSessions(params: {
  userId: string;
  newRole: Role;
  newDesignation?: RegulatoryDesignation | null;
  actorId: string;
  ipAddress?: string;
}): Promise<{ newSessionVersion: number }> {
  const defaultDesignation: RegulatoryDesignation | null =
    params.newDesignation !== undefined
      ? params.newDesignation
      : params.newRole === "admin"
      ? "SYSTEM_ADMIN"
      : params.newRole === "evc_inspector"
      ? "EVC_FIELD_INSPECTOR"
      : params.newRole === "applicant"
      ? null
      : "SCRUTINY_OFFICER";

  const consistency = validateRoleDesignationConsistency(
    params.newRole,
    defaultDesignation
  );
  if (!consistency.valid) {
    throw new Error(consistency.reason || "Invalid role and regulatoryDesignation combination.");
  }

  const updated = await prisma.user.update({
    where: { id: params.userId },
    data: {
      role: params.newRole,
      regulatoryDesignation: defaultDesignation,
    },
    select: { id: true, email: true, role: true, regulatoryDesignation: true, sessionVersion: true },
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
    details: {
      changedBy: params.actorId,
      newRole: params.newRole,
      newDesignation: updated.regulatoryDesignation,
      newSessionVersion: finalVersion,
    },
  });

  return { newSessionVersion: finalVersion };
}

/**
 * Updates user account status (ACTIVE | SUSPENDED | LOCKED) and revokes ALL
 * existing sessions across instances immediately when suspended or locked.
 */
export async function updateUserAccountStatusAndRevokeSessions(params: {
  userId: string;
  newStatus: UserAccountStatus;
  actorId: string;
  reason: string;
  ipAddress?: string;
}): Promise<{ newSessionVersion: number; accountStatus: UserAccountStatus }> {
  const updated = await prisma.user.update({
    where: { id: params.userId },
    data: { accountStatus: params.newStatus },
    select: { id: true, email: true, role: true, accountStatus: true, sessionVersion: true },
  });

  const revRes = await revokeAllUserSessionsDurable(
    params.userId,
    `ACCOUNT_STATUS_${params.newStatus}`,
    { ipAddress: params.ipAddress }
  );

  const finalVersion = revRes.newSessionVersion ?? updated.sessionVersion;

  await recordSecurityAuditEvent({
    eventType: "ACCOUNT_STATUS_REVOCATION",
    severity: "CRITICAL",
    userId: params.userId,
    email: updated.email,
    actorRole: updated.role,
    targetResource: `user:${params.userId}`,
    ipAddress: params.ipAddress,
    details: {
      changedBy: params.actorId,
      newStatus: params.newStatus,
      reason: params.reason,
      newSessionVersion: finalVersion,
    },
  });

  return {
    newSessionVersion: finalVersion,
    accountStatus: updated.accountStatus as UserAccountStatus,
  };
}

/**
 * Revokes all user sessions on institutional membership or regulatory jurisdiction mutations.
 */
export async function revokeUserGovernanceSessions(params: {
  userId: string;
  trigger: "MEMBERSHIP_CHANGE" | "JURISDICTION_CHANGE";
  actorId: string;
  targetResource: string;
  ipAddress?: string;
  details?: Record<string, unknown>;
}): Promise<{ invalidatedSessions: number; newSessionVersion: number | null }> {
  const rev = await revokeAllUserSessionsDurable(params.userId, params.trigger, {
    ipAddress: params.ipAddress,
  });

  await recordSecurityAuditEvent({
    eventType:
      params.trigger === "MEMBERSHIP_CHANGE"
        ? "MEMBERSHIP_CHANGE_REVOCATION"
        : "JURISDICTION_CHANGE_REVOCATION",
    severity: "WARNING",
    userId: params.userId,
    targetResource: params.targetResource,
    ipAddress: params.ipAddress,
    details: {
      changedBy: params.actorId,
      trigger: params.trigger,
      newSessionVersion: rev.newSessionVersion,
      ...params.details,
    },
  });

  return rev;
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
