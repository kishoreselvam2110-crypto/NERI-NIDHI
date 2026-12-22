/**
 * Authentication and Governance Authorization Bridge for FDR Guardian Operations.
 * SIH26265 - Streamline of Security Deposit / FDR Portal
 *
 * Hardened for Priority 1.5B.3:
 * - Fail-closed durable session revalidation backed by PostgreSQL (zero cookie fallback on DB outage)
 * - Delegates access control cleanly to src/lib/fdr/capabilities.ts (no global isRegulatoryOfficer bypass)
 * - Hydrates accountStatus, regulatoryDesignation, memberships, jurisdictionScopes, and assignedFdrIds
 */

import { AsyncLocalStorage } from "node:async_hooks";
import { NextResponse } from "next/server.js";
import prisma, { DatabaseUnavailableError } from "../db.ts";
import { isAuthDatabaseConnectivityError } from "../auth/dbConnectivityError.ts";
import {
  extractTokenFromCookieHeader,
  extractTokenFromRequest,
  SESSION_COOKIE_NAME,
  verifySessionToken,
  verifySessionTokenDurableResult,
  type SessionData,
} from "../auth/session.ts";
import { extractClientIp, recordSecurityAuditEvent } from "../auth/securityAudit.ts";
import {
  authorizeInstitutionAccess as authorizeInstitutionCapability,
  buildJurisdictionInstitutionWhereClause,
  isJurisdictionScopeActive,
  resolveActiveMembershipsForPrincipal,
  resolveVerifiedIdentity,
  validateRoleDesignationConsistency,
  type GovernancePrincipal,
  type InstitutionCapability,
  type InstitutionTarget,
  type JurisdictionScopeClaim,
  type MembershipClaim,
  type RegulatoryDesignation,
  type UserAccountStatus,
} from "./capabilities.ts";

export interface AuthContext extends GovernancePrincipal {
  userId: string;
  userName: string;
  userRole: string;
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
  authSource?: "database" | "test_headers" | "inline_fixture";
}

export type AuthResolutionResult =
  | { status: "AUTHENTICATED"; auth: AuthContext }
  | { status: "UNAUTHENTICATED"; reason: string }
  | { status: "DATABASE_UNAVAILABLE"; reason: string };

export const CENTRAL_REGULATORY_ROLES = [
  "Regulatory Scrutiny Officer",
  "AICTE Regional Director",
  "Central Audit Inspector",
  "Finance & Bank Liaison Desk",
  "scrutiny_officer",
  "evc_inspector",
];

export const REGULATORY_SCRUTINY_WRITE_ROLES = new Set([
  ...CENTRAL_REGULATORY_ROLES,
  "Scrutiny Officer",
  "SCRUTINY_OFFICER",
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

export function runWithTestServerActionAuth<T>(
  actor: AuthContext | null,
  fn: () => Promise<T>
): Promise<T> {
  if (process.env.NODE_ENV === "production" || !isIsolatedTestRuntime()) {
    throw new Error("Test server action auth context is strictly disabled outside isolated test runtimes.");
  }
  return testServerActionAuthStore.run(actor, fn);
}

function normalizeRegulatoryFlag(
  role: string,
  designation: RegulatoryDesignation | null | undefined,
  claimedFlag: boolean
): boolean {
  if (role === "applicant" || role === "admin" || designation === "SYSTEM_ADMIN") {
    return false;
  }
  if (designation !== undefined) {
    return (
      role !== "applicant" &&
      validateRoleDesignationConsistency(role, designation).valid &&
      (claimedFlag || role !== "applicant")
    );
  }
  return CENTRAL_REGULATORY_ROLES.includes(role) && (claimedFlag || CENTRAL_REGULATORY_ROLES.includes(role));
}

function buildAuthContextFromSession(
  session: SessionData,
  authSource: AuthContext["authSource"]
): AuthContext {
  const instIds =
    session.institutionIds && session.institutionIds.length > 0
      ? session.institutionIds
      : session.institutionId
      ? [session.institutionId]
      : [];

  return {
    userId: session.userId,
    userName:
      session.displayName ||
      (session.email ? session.email.split("@")[0] : session.userId),
    userRole: session.role,
    accountStatus: session.accountStatus ?? "ACTIVE",
    regulatoryDesignation: session.regulatoryDesignation ?? null,
    institutionId: session.institutionId ?? instIds[0],
    institutionIds: instIds,
    activeMemberships: session.activeMemberships,
    hasAnyPersistedMemberships: session.hasAnyPersistedMemberships,
    jurisdictionScopes: session.jurisdictionScopes ?? [],
    assignedFdrIds: session.assignedFdrIds ?? [],
    isRegulatoryOfficer: normalizeRegulatoryFlag(
      session.role,
      session.regulatoryDesignation,
      session.isRegulatoryOfficer
    ),
    sessionVersion: session.sessionVersion,
    authSource,
  };
}

function parseHeaderJurisdictions(raw: string | null): JurisdictionScopeClaim[] {
  if (!raw) return [];
  const trimmed = raw.trim();
  if (!trimmed) return [];
  if (trimmed.startsWith("[")) {
    try {
      const parsed = JSON.parse(trimmed) as JurisdictionScopeClaim[];
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }
  const nowIso = new Date().toISOString();
  return trimmed.split(",").map((token) => {
    const part = token.trim();
    if (part === "GLOBAL") {
      return { scopeType: "GLOBAL", status: "ACTIVE", effectiveFrom: nowIso };
    }
    const [kind, ...rest] = part.split(":");
    const value = rest.join(":").trim();
    if (kind === "INSTITUTION" && value) {
      return {
        scopeType: "INSTITUTION",
        institutionId: value,
        status: "ACTIVE",
        effectiveFrom: nowIso,
      };
    }
    if (kind === "REGION" && value) {
      return {
        scopeType: "REGION",
        regionCode: value,
        status: "ACTIVE",
        effectiveFrom: nowIso,
      };
    }
    if (kind === "STATE" && value) {
      return {
        scopeType: "STATE",
        state: value,
        status: "ACTIVE",
        effectiveFrom: nowIso,
      };
    }
    return {
      scopeType: "INSTITUTION",
      institutionId: "__INVALID__",
      status: "REVOKED",
      effectiveFrom: nowIso,
    };
  });
}

function parseTestHeadersAuthContext(
  getHeader: (name: string) => string | null
): AuthContext | null {
  const testUserId = getHeader("x-user-id");
  const testUserRole = getHeader("x-user-role");
  if (!testUserId || !testUserRole) return null;

  const testUserName = getHeader("x-user-name");
  const testInstitutionId = getHeader("x-institution-id");
  const testInstitutionIdsRaw = getHeader("x-institution-ids");
  const instIds = testInstitutionIdsRaw
    ? testInstitutionIdsRaw
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean)
    : testInstitutionId
    ? [testInstitutionId]
    : [];

  const testDesignation = getHeader("x-regulatory-designation") as RegulatoryDesignation | null;
  const testAccountStatus = (getHeader("x-account-status") || "ACTIVE") as UserAccountStatus;
  const jurisdictionScopes = parseHeaderJurisdictions(getHeader("x-jurisdiction-scopes"));
  const assignedFdrIdsRaw = getHeader("x-assigned-fdr-ids");
  const assignedFdrIds = assignedFdrIdsRaw
    ? assignedFdrIdsRaw
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean)
    : [];

  return {
    userId: testUserId,
    userName: testUserName || testUserId,
    userRole: testUserRole,
    accountStatus: testAccountStatus,
    regulatoryDesignation: testDesignation ?? null,
    institutionId: testInstitutionId ?? instIds[0],
    institutionIds: instIds,
    jurisdictionScopes,
    assignedFdrIds,
    isRegulatoryOfficer: normalizeRegulatoryFlag(
      testUserRole,
      testDesignation ?? null,
      true
    ),
    authSource: "test_headers",
  };
}

/**
 * Synchronous identity resolver for stateless unit checks on signed tokens or
 * isolated test headers. Server routes MUST use resolveAuthContextAsync or
 * resolveAuthContextResult.
 */
export function resolveAuthContext(req: Request): AuthContext | null {
  if (req.headers.get("x-unauthenticated") === "true") {
    return null;
  }

  const token = extractTokenFromRequest(req);
  if (token) {
    const session = verifySessionToken(token);
    if (session) {
      return buildAuthContextFromSession(session, "inline_fixture");
    }
    return null;
  }

  if (isIsolatedTestRuntime()) {
    return parseTestHeadersAuthContext((name) => req.headers.get(name));
  }

  return null;
}

/**
 * Authoritative async session resolver distinguishing UNAUTHENTICATED vs
 * DATABASE_UNAVAILABLE cleanly without throwing or falling back to offline cookies.
 */
export async function resolveAuthContextResult(req: Request): Promise<AuthResolutionResult> {
  if (req.headers.get("x-unauthenticated") === "true") {
    return { status: "UNAUTHENTICATED", reason: "EXPLICIT_UNAUTHENTICATED_HEADER" };
  }

  const clientIp = extractClientIp(req);
  const token = extractTokenFromRequest(req);

  if (token) {
    const durableRes = await verifySessionTokenDurableResult(token, {
      regulatoryRoles: CENTRAL_REGULATORY_ROLES,
    });
    if (durableRes.status === "AUTHENTICATED") {
      return {
        status: "AUTHENTICATED",
        auth: buildAuthContextFromSession(durableRes.session, "database"),
      };
    }
    if (durableRes.status === "DATABASE_UNAVAILABLE") {
      return {
        status: "DATABASE_UNAVAILABLE",
        reason: durableRes.reason,
      };
    }

    await recordSecurityAuditEvent({
      eventType: "FORGED_CREDENTIALS_DENIED",
      severity: "WARNING",
      ipAddress: clientIp,
      targetResource: new URL(req.url, "http://localhost").pathname,
      details: { reason: durableRes.reason },
    });
    return { status: "UNAUTHENTICATED", reason: durableRes.reason };
  }

  if (isIsolatedTestRuntime()) {
    const testCtx = parseTestHeadersAuthContext((name) => req.headers.get(name));
    if (testCtx) {
      return { status: "AUTHENTICATED", auth: testCtx };
    }
  } else if (
    req.headers.get("x-user-id") ||
    req.headers.get("x-user-role") ||
    req.headers.get("x-regulatory-designation")
  ) {
    await recordSecurityAuditEvent({
      eventType: "FORGED_CREDENTIALS_DENIED",
      severity: "CRITICAL",
      ipAddress: clientIp,
      actorRole: req.headers.get("x-user-role"),
      targetResource: new URL(req.url, "http://localhost").pathname,
      details: { reason: "SPOOFED_IDENTITY_HEADERS_REJECTED" },
    });
  }

  return { status: "UNAUTHENTICATED", reason: "NO_SESSION_TOKEN" };
}

/**
 * Authoritative async session resolver backed by PostgreSQL.
 * Throws DatabaseUnavailableError when PostgreSQL cannot verify session authority.
 */
export async function resolveAuthContextAsync(req: Request): Promise<AuthContext | null> {
  const result = await resolveAuthContextResult(req);
  if (result.status === "DATABASE_UNAVAILABLE") {
    throw new DatabaseUnavailableError(result.reason);
  }
  return result.status === "AUTHENTICATED" ? result.auth : null;
}

/**
 * Resolves authenticated server session inside Next.js Server Actions and Server Components.
 * Propagates DatabaseUnavailableError on database outage rather than swallowing it.
 */
export async function resolveServerActionAuth(): Promise<AuthContext | null> {
  if (isIsolatedTestRuntime()) {
    const scopedAuth = testServerActionAuthStore.getStore();
    if (scopedAuth !== undefined) {
      return scopedAuth;
    }
  }

  let headerStore: Headers | null = null;
  let token: string | null = null;
  try {
    const { cookies, headers } = await import("next/headers.js");
    headerStore = await headers();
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
    token = cookieToken || bearerToken || extractTokenFromCookieHeader(rawCookieHeader);
  } catch {
    return null;
  }

  if (token) {
    const durableRes = await verifySessionTokenDurableResult(token, {
      regulatoryRoles: CENTRAL_REGULATORY_ROLES,
    });
    if (durableRes.status === "DATABASE_UNAVAILABLE") {
      throw new DatabaseUnavailableError(durableRes.reason);
    }
    return durableRes.status === "AUTHENTICATED"
      ? buildAuthContextFromSession(durableRes.session, "database")
      : null;
  }

  if (isIsolatedTestRuntime() && headerStore) {
    return parseTestHeadersAuthContext((name) => headerStore!.get(name));
  }

  return null;
}

export function buildApiAuthFailureResponse(err: unknown): NextResponse | null {
  if (err instanceof DatabaseUnavailableError || isAuthDatabaseConnectivityError(err)) {
    return NextResponse.json(
      {
        error: "DATABASE_UNAVAILABLE",
        message: "Database service unavailable during authorization verification. Failing closed.",
      },
      { status: 503, headers: { "Cache-Control": "no-store" } }
    );
  }
  return null;
}

export async function requireApiAuth(
  req: Request,
  unauthenticatedMessage: string = "Authentication required."
): Promise<
  | { ok: true; auth: AuthContext }
  | { ok: false; response: NextResponse }
> {
  const res = await resolveAuthContextResult(req);
  if (res.status === "DATABASE_UNAVAILABLE") {
    return {
      ok: false,
      response: NextResponse.json(
        {
          error: "DATABASE_UNAVAILABLE",
          code: "DATABASE_UNAVAILABLE",
          message:
            res.reason ||
            "Authentication service unavailable while database is offline.",
        },
        { status: 503, headers: { "Cache-Control": "no-store" } }
      ),
    };
  }
  if (res.status === "UNAUTHENTICATED") {
    return {
      ok: false,
      response: NextResponse.json(
        { error: "Unauthorized", message: unauthenticatedMessage },
        { status: 401, headers: { "Cache-Control": "no-store" } }
      ),
    };
  }
  return { ok: true, auth: res.auth };
}

export type CommandCenterScopeResult =
  | {
      allowed: true;
      mode: "INSTITUTION_FILTER" | "ASSIGNED_FDRS" | "JURISDICTION";
      institutionFilter?: string | string[];
      assignedFdrIds?: string[];
      institutionWhereClause?: Record<string, unknown>;
      auditInstitutionId: string | null;
    }
  | {
      allowed: false;
      status: 403 | 503;
      error: string;
      code: string;
      message: string;
    };

/**
 * Resolves fail-closed query bounds across institutional users (active memberships /
 * zero-row legacy ownership), ASSIGNED_REVIEWER (assignedFdrIds only), and regulatory
 * officers (active within-window RegulatoryJurisdictionScope rows; empty -> zero visibility).
 */
export async function resolveAuthorizedCommandCenterScope(
  auth: AuthContext,
  requestedInstitutionId?: string | null,
  targetResource: string = "/api/fdr/sync"
): Promise<CommandCenterScopeResult> {
  const identity = resolveVerifiedIdentity(auth);
  if (!identity.valid || !identity.role) {
    return {
      allowed: false,
      status: 403,
      error: "Forbidden",
      code: identity.code ?? "ROLE_DESIGNATION_INVALID",
      message: identity.reason || "Authenticated principal lacks valid governance status.",
    };
  }

  const trimmedInstId = requestedInstitutionId?.trim() || undefined;

  if (identity.role === "admin" || identity.designation === "SYSTEM_ADMIN") {
    await recordSecurityAuditEvent({
      eventType: "SOD_VIOLATION",
      severity: "WARNING",
      userId: auth.userId,
      actorRole: auth.userRole,
      targetResource,
      details: {
        designation: identity.designation,
        requestedInstitutionId: trimmedInstId ?? null,
        reason: "SYSTEM_ADMIN_FINANCIAL_PORTFOLIO_SCOPE_ISOLATED",
      },
    });
    return {
      allowed: false,
      status: 403,
      error: "Forbidden",
      code: "SOD_VIOLATION",
      message:
        "Separation of Duties violation: SYSTEM_ADMIN is limited to account, membership, jurisdiction, and security administration and cannot query institutional financial portfolios, releases, or exports.",
    };
  }

  if (identity.role === "applicant") {
    const { activeInstitutionIds, legacyFallbackIds } =
      resolveActiveMembershipsForPrincipal(auth);
    const ownedIds = Array.from(
      new Set([...activeInstitutionIds, ...legacyFallbackIds])
    );

    if (ownedIds.length === 0) {
      await recordSecurityAuditEvent({
        eventType: "CROSS_TENANT_DENIED",
        severity: "WARNING",
        userId: auth.userId,
        actorRole: auth.userRole,
        targetResource,
        details: { reason: "NO_ACTIVE_INSTITUTIONAL_MEMBERSHIP" },
      });
      return {
        allowed: false,
        status: 403,
        error: "Forbidden",
        code: "CROSS_TENANT_DENIED",
        message: "User account lacks active institutional affiliation.",
      };
    }

    if (trimmedInstId) {
      const check = await authorizeInstitutionAccess(
        auth,
        trimmedInstId,
        targetResource,
        "READ"
      );
      if (!check.allowed) {
        return {
          allowed: false,
          status: 403,
          error: "Forbidden",
          code: check.code || "CROSS_TENANT_DENIED",
          message: check.reason || "Cross-institution access denied.",
        };
      }
      return {
        allowed: true,
        mode: "INSTITUTION_FILTER",
        institutionFilter: trimmedInstId,
        auditInstitutionId: trimmedInstId,
      };
    }

    return {
      allowed: true,
      mode: "INSTITUTION_FILTER",
      institutionFilter: ownedIds.length === 1 ? ownedIds[0] : ownedIds,
      auditInstitutionId: ownedIds.length === 1 ? ownedIds[0] : null,
    };
  }

  if (identity.designation === "ASSIGNED_REVIEWER") {
    if (trimmedInstId) {
      await recordSecurityAuditEvent({
        eventType: "ASSIGNMENT_SCOPE_DENIED",
        severity: "WARNING",
        userId: auth.userId,
        actorRole: auth.userRole,
        targetResource,
        details: { requestedInstitutionId: trimmedInstId },
      });
      return {
        allowed: false,
        status: 403,
        error: "Forbidden",
        code: "ASSIGNMENT_SCOPE_DENIED",
        message:
          "ASSIGNED_REVIEWER cannot query whole institutions; access is restricted strictly to actively assigned FDRs.",
      };
    }

    let fdrIds = [...(auth.assignedFdrIds || [])];
    const { isDatabaseExpectedOnline } = await import("../db.ts");
    if (isDatabaseExpectedOnline() && auth.authSource !== "inline_fixture") {
      try {
        const rows = await prisma.fdrAssignment.findMany({
          where: {
            status: "ACTIVE",
            OR: [{ reviewerUserId: auth.userId }, { reviewerId: auth.userId }],
          },
          select: { fdrId: true },
        });
        fdrIds = rows.map((r) => r.fdrId);
      } catch (err) {
        if (isAuthDatabaseConnectivityError(err)) {
          return {
            allowed: false,
            status: 503,
            error: "DATABASE_UNAVAILABLE",
            code: "DATABASE_UNAVAILABLE",
            message: "Database unavailable while resolving reviewer assignment scope.",
          };
        }
      }
    }

    return {
      allowed: true,
      mode: "ASSIGNED_FDRS",
      assignedFdrIds: Array.from(new Set(fdrIds)),
      auditInstitutionId: null,
    };
  }

  // Jurisdiction-scoped regulatory tracks
  const { isDatabaseExpectedOnline } = await import("../db.ts");
  if (trimmedInstId) {
    let targetInst: InstitutionTarget | string = trimmedInstId;
    if (isDatabaseExpectedOnline() && auth.authSource !== "inline_fixture") {
      try {
        const dbInst = await prisma.institution.findUnique({
          where: { id: trimmedInstId },
          select: {
            id: true,
            regionCode: true,
            state: true,
            district: true,
            verificationStatus: true,
          },
        });
        if (dbInst) targetInst = dbInst;
      } catch (err) {
        if (isAuthDatabaseConnectivityError(err)) {
          return {
            allowed: false,
            status: 503,
            error: "DATABASE_UNAVAILABLE",
            code: "DATABASE_UNAVAILABLE",
            message: "Database unavailable while validating regulatory jurisdiction scope.",
          };
        }
      }
    }

    const check = await authorizeInstitutionAccess(
      auth,
      targetInst,
      targetResource,
      "READ"
    );
    if (!check.allowed) {
      return {
        allowed: false,
        status: 403,
        error: "Forbidden",
        code: check.code || "JURISDICTION_DENIED",
        message: check.reason || "Regulatory jurisdiction access denied.",
      };
    }

    return {
      allowed: true,
      mode: "INSTITUTION_FILTER",
      institutionFilter: trimmedInstId,
      auditInstitutionId: trimmedInstId,
    };
  }

  const hasActiveScope = (auth.jurisdictionScopes || []).some((s) =>
    isJurisdictionScopeActive(s)
  );
  if (!hasActiveScope) {
    // Fail-closed: zero active within-window jurisdiction rows yield empty institution set
    return {
      allowed: true,
      mode: "JURISDICTION",
      institutionWhereClause: { id: { in: [] } },
      auditInstitutionId: null,
    };
  }

  return {
    allowed: true,
    mode: "JURISDICTION",
    institutionWhereClause: buildJurisdictionInstitutionWhereClause(auth),
    auditInstitutionId: null,
  };
}

/**
 * Institutional & jurisdiction-aware access check delegated to centralized capabilities.ts.
 * Eliminates the global isRegulatoryOfficer bypass and verifies active memberships,
 * zero-row legacy ownership precedence, and active within-window jurisdiction scopes.
 */
export function verifyFdrAccess(
  actor: AuthContext,
  targetInstitution: InstitutionTarget | string,
  requiredCapability: InstitutionCapability = "READ"
): { allowed: boolean; reason?: string; code?: string } {
  const decision = authorizeInstitutionCapability(
    actor,
    targetInstitution,
    requiredCapability
  );
  return {
    allowed: decision.allowed,
    reason: decision.reason,
    code: decision.code,
  };
}

export async function authorizeInstitutionAccess(
  actor: AuthContext,
  targetInstitution: InstitutionTarget | string,
  targetResource?: string,
  requiredCapability: InstitutionCapability = "READ"
): Promise<{ allowed: boolean; reason?: string; code?: string }> {
  const res = authorizeInstitutionCapability(
    actor,
    targetInstitution,
    requiredCapability
  );
  if (!res.allowed) {
    const instId =
      typeof targetInstitution === "string" ? targetInstitution : targetInstitution.id;
    const eventType =
      res.code === "JURISDICTION_DENIED"
        ? "JURISDICTION_DENIED"
        : res.code === "ASSIGNMENT_SCOPE_DENIED"
        ? "ASSIGNMENT_SCOPE_DENIED"
        : res.code === "SOD_VIOLATION"
        ? "SOD_VIOLATION"
        : res.code === "CAPABILITY_DENIED" || res.code === "ROLE_DESIGNATION_INVALID"
        ? "PRIVILEGE_ESCALATION_DENIED"
        : "CROSS_TENANT_DENIED";

    await recordSecurityAuditEvent({
      eventType,
      severity: res.code === "SOD_VIOLATION" ? "CRITICAL" : "WARNING",
      userId: actor?.userId,
      actorRole: actor?.userRole,
      targetResource: targetResource || `institution:${instId}`,
      details: {
        denialCode: res.code,
        designation: actor?.regulatoryDesignation ?? null,
        actorInstitutionIds: actor?.institutionIds ?? [],
        targetInstitutionId: instId,
        reason: res.reason,
      },
    });
  }
  return {
    allowed: res.allowed,
    reason: res.reason,
    code: res.code,
  };
}

/**
 * Legacy compatibility helper retained strictly for capability assertions that supply
 * explicit allowed role sets; never treats isRegulatoryOfficer as an unconstrained bypass.
 */
export async function authorizeRegulatoryPrivilege(
  actor: AuthContext,
  allowedRoles: ReadonlySet<string> | readonly string[] = CENTRAL_REGULATORY_ROLES,
  targetResource?: string
): Promise<{ allowed: boolean; reason?: string }> {
  const roleSet = allowedRoles instanceof Set ? allowedRoles : new Set(allowedRoles);
  const roleValid =
    Boolean(actor?.userId && actor?.userRole) &&
    actor.userRole !== "applicant" &&
    actor.userRole !== "admin" &&
    actor.regulatoryDesignation !== "SYSTEM_ADMIN" &&
    (actor.accountStatus === undefined || actor.accountStatus === "ACTIVE") &&
    validateRoleDesignationConsistency(
      actor.userRole,
      actor.regulatoryDesignation
    ).valid &&
    (roleSet.has(actor.userRole) ||
      (actor.regulatoryDesignation ? roleSet.has(actor.regulatoryDesignation) : false));

  if (!roleValid) {
    await recordSecurityAuditEvent({
      eventType: "PRIVILEGE_ESCALATION_DENIED",
      severity: "CRITICAL",
      userId: actor?.userId,
      actorRole: actor?.userRole,
      targetResource: targetResource || "regulatory_operation",
      details: {
        attemptedRole: actor?.userRole,
        attemptedDesignation: actor?.regulatoryDesignation ?? null,
      },
    });
    return {
      allowed: false,
      reason: `Forbidden: Role '${actor?.userRole || "UNKNOWN"}' lacks required regulatory authorization.`,
    };
  }

  return { allowed: true };
}
