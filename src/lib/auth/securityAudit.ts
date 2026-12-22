import prisma, { isDatabaseExpectedOnline } from "../db.ts";

export type SecurityEventType =
  | "LOGIN_SUCCESS"
  | "LOGIN_FAILED"
  | "LOGIN_RATE_LIMITED"
  | "LOGOUT"
  | "SESSION_ROTATED"
  | "SESSION_REVOKED"
  | "ALL_SESSIONS_REVOKED"
  | "PASSWORD_CHANGED"
  | "PRIVILEGE_CHANGE_REVOCATION"
  | "ACCOUNT_STATUS_REVOCATION"
  | "MEMBERSHIP_CHANGE_REVOCATION"
  | "JURISDICTION_CHANGE_REVOCATION"
  | "CROSS_TENANT_DENIED"
  | "JURISDICTION_DENIED"
  | "ASSIGNMENT_SCOPE_DENIED"
  | "PRIVILEGE_ESCALATION_DENIED"
  | "FORGED_CREDENTIALS_DENIED"
  | "UNAUTHORIZED_RELEASE_DECISION"
  | "SOD_VIOLATION"
  | "COMMITTEE_EXCEPTION_APPROVED";

export type SecurityEventSeverity = "INFO" | "WARNING" | "CRITICAL";

export interface SecurityAuditInput {
  eventType: SecurityEventType;
  severity?: SecurityEventSeverity;
  userId?: string | null;
  email?: string | null;
  actorRole?: string | null;
  targetResource?: string | null;
  ipAddress?: string | null;
  details?: Record<string, unknown>;
}

const MAX_MEMORY_EVENTS = 200;
const recentMemoryEvents: Array<SecurityAuditInput & { createdAt: string }> = [];

/**
 * Extracts sanitized client IP address from reverse-proxy headers.
 */
export function extractClientIp(req: Request): string {
  const realIp = req.headers.get("x-real-ip")?.trim();
  const forwarded = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  const raw = realIp || forwarded || "unknown-ip";
  // Strictly allow IPv4/IPv6/safe token characters to prevent log injection
  return raw.replace(/[^a-zA-Z0-9.:_-]/g, "").slice(0, 64) || "unknown-ip";
}

export async function recordSecurityAuditEvent(
  input: SecurityAuditInput
): Promise<void> {
  const severity = input.severity || "INFO";
  const record = {
    ...input,
    severity,
    createdAt: new Date().toISOString(),
  };

  recentMemoryEvents.unshift(record);
  if (recentMemoryEvents.length > MAX_MEMORY_EVENTS) {
    recentMemoryEvents.length = MAX_MEMORY_EVENTS;
  }

  if (severity === "CRITICAL" || severity === "WARNING") {
    console.warn(
      `[SecurityAudit:${severity}] ${input.eventType} user=${input.userId || "anon"} role=${input.actorRole || "none"} target=${input.targetResource || "n/a"} ip=${input.ipAddress || "unknown"}`
    );
  }

  if (!isDatabaseExpectedOnline()) {
    return;
  }

  try {
    await prisma.securityAuditEvent.create({
      data: {
        eventType: input.eventType,
        severity,
        userId: input.userId || null,
        email: input.email || null,
        actorRole: input.actorRole || null,
        targetResource: input.targetResource || null,
        ipAddress: input.ipAddress || null,
        detailsJson: input.details ? JSON.stringify(input.details) : null,
      },
    });
  } catch {
    // Non-fatal in test/offline mode; never leak secrets or block failure responses
  }
}

export function getRecentSecurityEventsInMemory(): Array<
  SecurityAuditInput & { createdAt: string }
> {
  return [...recentMemoryEvents];
}

export function clearSecurityEventsInMemory(): void {
  recentMemoryEvents.length = 0;
}
