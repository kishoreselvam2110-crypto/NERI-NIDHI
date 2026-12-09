/**
 * Authentication and Institutional Scope Authorization for FDR Guardian Operations.
 * SIH26265 - Streamline of Security Deposit / FDR Portal
 *
 * Hardened for Phase 03:
 * - Eliminates hardcoded default regulatory officer fallback (AUTH-01)
 * - Verifies cryptographically signed server sessions backed by PostgreSQL revocations,
 *   sessionVersion, and tokenValidAfter (multi-instance safe)
 * - Guards isolated test adapter strictly to test runtime & never falls back after invalid tokens
 * - Supports multi-institution ownership (institutionIds[]) & logs suspicious denials
 */

import { AsyncLocalStorage } from "node:async_hooks";
import {
  extractTokenFromCookieHeader,
  extractTokenFromRequest,
  SESSION_COOKIE_NAME,
  verifySessionToken,
  verifySessionTokenDurable,
} from "../auth/session.ts";
import { extractClientIp, recordSecurityAuditEvent } from "../auth/securityAudit.ts";

export interface AuthContext {
  userId: string;
  userName: string;
  userRole: string;
  institutionId?: string;
  institutionIds?: string[];
  isRegulatoryOfficer: boolean;
}

export const CENTRAL_REGULATORY_ROLES = [
  "Regulatory Scrutiny Officer",
  "AICTE Regional Director",
  "Central Audit Inspector",
  "Finance & Bank Liaison Desk",
  "admin",
  "scrutiny_officer",
  "evc_inspector",
];

export const REGULATORY_SCRUTINY_WRITE_ROLES = new Set([
  ...CENTRAL_REGULATORY_ROLES,
  "Scrutiny Officer",
  "SCRUTINY_OFFICER",
  "ADMIN",
  "REVIEWER",
  "reviewer",
  "assigned_reviewer",
]);

export const INSTITUTIONAL_USER_ROLES = new Set([
  "applicant",
  "Institution Nodal Officer",
  "Institution Principal",
  "Institution Admin",
  "Institution Finance Officer",
  "institution_admin",
  "institution_officer",
]);

function isIsolatedTestRuntime(): boolean {
  return (
    process.env.NODE_ENV !== "production" &&
    (process.env.NODE_ENV === "test" ||
      process.env.npm_lifecycle_event === "test" ||
      process.execArgv.some((arg) => arg.includes("--test")) ||
      process.env.ENABLE_TEST_AUTH_ADAPTER === "true")
  );
}

const testServerActionAuthStore = new AsyncLocalStorage<AuthContext | null>();

/**
 * Strictly isolated async-context auth helper for unit/mocked Server Action tests.
 * Always throws in production and never creates a global auth fallback outside its callback scope.
 */
export function runWithTestServerActionAuth<T>(
  actor: AuthContext | null,
  fn: () => Promise<T>
): Promise<T> {
  if (process.env.NODE_ENV === "production" || !isIsolatedTestRuntime()) {
    throw new Error("Test server action auth context is strictly disabled outside isolated test runtimes.");
  }
  return testServerActionAuthStore.run(actor, fn);
}

function normalizeRegulatoryFlag(role: string, claimedFlag: boolean): boolean {
  // Never trust a claimed regulatory flag if role is not an authoritative regulatory role
  return CENTRAL_REGULATORY_ROLES.includes(role) && (claimedFlag || CENTRAL_REGULATORY_ROLES.includes(role));
}

/**
 * Synchronous identity resolver (used by legacy synchronous callers & tests).
 * For multi-instance DB-backed revocation + authoritative DB role/tenancy revalidation,
 * route handlers should prefer `resolveAuthContextAsync(req)`.
 */
export function resolveAuthContext(req: Request): AuthContext | null {
  if (req.headers.get("x-unauthenticated") === "true") {
    return null;
  }

  const token = extractTokenFromRequest(req);
  if (token) {
    const session = verifySessionToken(token);
    if (session) {
      const isRegulatoryOfficer = normalizeRegulatoryFlag(
        session.role,
        session.isRegulatoryOfficer
      );
      const instIds =
        session.institutionIds && session.institutionIds.length > 0
          ? session.institutionIds
          : session.institutionId
          ? [session.institutionId]
          : [];
      return {
        userId: session.userId,
        userName: session.email ? session.email.split("@")[0] : session.userId,
        userRole: session.role,
        institutionId: session.institutionId ?? instIds[0],
        institutionIds: instIds,
        isRegulatoryOfficer,
      };
    }
    // Reject immediately when an explicit token was presented and failed verification
    return null;
  }

  if (isIsolatedTestRuntime()) {
    const testUserId = req.headers.get("x-user-id");
    const testUserRole = req.headers.get("x-user-role");
    const testUserName = req.headers.get("x-user-name");
    const testInstitutionId = req.headers.get("x-institution-id");

    if (testUserId && testUserRole) {
      const isRegulatoryOfficer = CENTRAL_REGULATORY_ROLES.includes(testUserRole);
      return {
        userId: testUserId,
        userName: testUserName || testUserId,
        userRole: testUserRole,
        institutionId: testInstitutionId || undefined,
        institutionIds: testInstitutionId ? [testInstitutionId] : [],
        isRegulatoryOfficer,
      };
    }
  }

  return null;
}

/**
 * Authoritative async session resolver backed by PostgreSQL (`revoked_sessions`,
 * `auth_sessions`, and `users` sessionVersion/tokenValidAfter/role/institutions).
 */
export async function resolveAuthContextAsync(req: Request): Promise<AuthContext | null> {
  if (req.headers.get("x-unauthenticated") === "true") {
    return null;
  }

  const clientIp = extractClientIp(req);
  const token = extractTokenFromRequest(req);

  if (token) {
    const session = await verifySessionTokenDurable(token, {
      regulatoryRoles: CENTRAL_REGULATORY_ROLES,
    });
    if (session) {
      const isRegulatoryOfficer = normalizeRegulatoryFlag(
        session.role,
        session.isRegulatoryOfficer
      );
      const instIds =
        session.institutionIds && session.institutionIds.length > 0
          ? session.institutionIds
          : session.institutionId
          ? [session.institutionId]
          : [];
      return {
        userId: session.userId,
        userName: session.email ? session.email.split("@")[0] : session.userId,
        userRole: session.role,
        institutionId: session.institutionId ?? instIds[0],
        institutionIds: instIds,
        isRegulatoryOfficer,
      };
    }

    await recordSecurityAuditEvent({
      eventType: "FORGED_CREDENTIALS_DENIED",
      severity: "WARNING",
      ipAddress: clientIp,
      targetResource: new URL(req.url, "http://localhost").pathname,
      details: { reason: "INVALID_EXPIRED_OR_REVOKED_SESSION_TOKEN" },
    });
    return null;
  }

  if (isIsolatedTestRuntime()) {
    const testUserId = req.headers.get("x-user-id");
    const testUserRole = req.headers.get("x-user-role");
    const testUserName = req.headers.get("x-user-name");
    const testInstitutionId = req.headers.get("x-institution-id");

    if (testUserId && testUserRole) {
      const isRegulatoryOfficer = CENTRAL_REGULATORY_ROLES.includes(testUserRole);
      return {
        userId: testUserId,
        userName: testUserName || testUserId,
        userRole: testUserRole,
        institutionId: testInstitutionId || undefined,
        institutionIds: testInstitutionId ? [testInstitutionId] : [],
        isRegulatoryOfficer,
      };
    }
  } else if (
    req.headers.get("x-user-id") ||
    req.headers.get("x-user-role")
  ) {
    // Log spoofed header attempt in non-test environments
    await recordSecurityAuditEvent({
      eventType: "FORGED_CREDENTIALS_DENIED",
      severity: "CRITICAL",
      ipAddress: clientIp,
      actorRole: req.headers.get("x-user-role"),
      targetResource: new URL(req.url, "http://localhost").pathname,
      details: { reason: "SPOOFED_IDENTITY_HEADERS_REJECTED" },
    });
  }

  return null;
}

/**
 * Resolves authenticated server session inside Next.js Server Actions and Server Components.
 * Never falls back to an administrative user.
 */
export async function resolveServerActionAuth(): Promise<AuthContext | null> {
  if (isIsolatedTestRuntime()) {
    const scopedAuth = testServerActionAuthStore.getStore();
    if (scopedAuth !== undefined) {
      return scopedAuth;
    }
  }

  try {
    const { cookies, headers } = await import("next/headers.js");
    const headerStore = await headers();
    if (headerStore.get("x-unauthenticated") === "true") {
      return null;
    }

    const cookieStore = await cookies();
    const cookieToken = cookieStore.get(SESSION_COOKIE_NAME)?.value;
    const authHeader = headerStore.get("authorization");
    const bearerToken =
      authHeader && authHeader.toLowerCase().startsWith("bearer ")
        ? authHeader.substring(7).trim()
        : null;
    const rawCookieHeader = headerStore.get("cookie");
    const token =
      cookieToken ||
      bearerToken ||
      extractTokenFromCookieHeader(rawCookieHeader);

    if (token) {
      const session = await verifySessionTokenDurable(token, {
        regulatoryRoles: CENTRAL_REGULATORY_ROLES,
      });
      if (!session) return null;
      const isRegulatoryOfficer = normalizeRegulatoryFlag(
        session.role,
        session.isRegulatoryOfficer
      );
      const instIds =
        session.institutionIds && session.institutionIds.length > 0
          ? session.institutionIds
          : session.institutionId
          ? [session.institutionId]
          : [];
      return {
        userId: session.userId,
        userName: session.email ? session.email.split("@")[0] : session.userId,
        userRole: session.role,
        institutionId: session.institutionId ?? instIds[0],
        institutionIds: instIds,
        isRegulatoryOfficer,
      };
    }

    if (isIsolatedTestRuntime()) {
      const testUserId = headerStore.get("x-user-id");
      const testUserRole = headerStore.get("x-user-role");
      const testUserName = headerStore.get("x-user-name");
      const testInstitutionId = headerStore.get("x-institution-id");
      if (testUserId && testUserRole) {
        return {
          userId: testUserId,
          userName: testUserName || testUserId,
          userRole: testUserRole,
          institutionId: testInstitutionId || undefined,
          institutionIds: testInstitutionId ? [testInstitutionId] : [],
          isRegulatoryOfficer: CENTRAL_REGULATORY_ROLES.includes(testUserRole),
        };
      }
    }
  } catch {
    // Next.js async request context unavailable (e.g., direct Node test call)
  }

  return null;
}

/**
 * Authorizes whether an authenticated actor has permission to view or act on an institution's resources.
 * Central regulatory officers have universal oversight authority.
 * Institutional users must match the target institution in their authoritative ownership list.
 */
export function verifyFdrAccess(
  actor: AuthContext,
  fdrInstitutionId: string
): { allowed: boolean; reason?: string } {
  if (!actor || !actor.userRole || !actor.userId) {
    return { allowed: false, reason: "Access Denied: Invalid or missing actor context." };
  }

  // 1. Central regulatory officers have universal oversight authority
  if (actor.isRegulatoryOfficer && CENTRAL_REGULATORY_ROLES.includes(actor.userRole)) {
    return { allowed: true };
  }

  // 2. Institutional users must strictly match one of their owned institutions
  if (
    fdrInstitutionId &&
    ((actor.institutionIds && actor.institutionIds.includes(fdrInstitutionId)) ||
      (actor.institutionId && actor.institutionId === fdrInstitutionId))
  ) {
    return { allowed: true };
  }

  return {
    allowed: false,
    reason: `Access Denied: Actor '${actor.userId}' with role '${actor.userRole}' and institution '${actor.institutionId || "NONE"}' is not authorized for target institution '${fdrInstitutionId}'.`,
  };
}

export async function authorizeInstitutionAccess(
  actor: AuthContext,
  targetInstitutionId: string,
  targetResource?: string
): Promise<{ allowed: boolean; reason?: string }> {
  const res = verifyFdrAccess(actor, targetInstitutionId);
  if (!res.allowed) {
    await recordSecurityAuditEvent({
      eventType: "CROSS_TENANT_DENIED",
      severity: "WARNING",
      userId: actor?.userId,
      actorRole: actor?.userRole,
      targetResource: targetResource || `institution:${targetInstitutionId}`,
      details: {
        actorInstitutionId: actor?.institutionId || null,
        targetInstitutionId,
      },
    });
  }
  return res;
}

export async function authorizeRegulatoryPrivilege(
  actor: AuthContext,
  allowedRoles: ReadonlySet<string> | readonly string[] = CENTRAL_REGULATORY_ROLES,
  targetResource?: string
): Promise<{ allowed: boolean; reason?: string }> {
  const roleSet = allowedRoles instanceof Set ? allowedRoles : new Set(allowedRoles);
  const allowed =
    Boolean(actor?.userId && actor?.userRole) &&
    (roleSet.has(actor.userRole) ||
      (actor.isRegulatoryOfficer &&
        CENTRAL_REGULATORY_ROLES.includes(actor.userRole) &&
        allowedRoles === CENTRAL_REGULATORY_ROLES));

  if (!allowed) {
    await recordSecurityAuditEvent({
      eventType: "PRIVILEGE_ESCALATION_DENIED",
      severity: "CRITICAL",
      userId: actor?.userId,
      actorRole: actor?.userRole,
      targetResource: targetResource || "regulatory_operation",
      details: { attemptedRole: actor?.userRole },
    });
    return {
      allowed: false,
      reason: `Forbidden: Role '${actor?.userRole || "UNKNOWN"}' lacks required regulatory authorization.`,
    };
  }

  return { allowed: true };
}
