import prisma, { isDatabaseExpectedOnline, markDatabaseUnreachable } from "../db.ts";
import { isAuthDatabaseConnectivityError } from "../auth/dbConnectivityError.ts";
import { recordSecurityAuditEvent } from "../auth/securityAudit.ts";
import {
  type AuthContext,
} from "./auth.ts";
import {
  authorizeForensicAccess,
  hasInstitutionAffiliation,
  resolveVerifiedIdentity,
  type ForensicAction,
  type InstitutionTarget,
} from "./capabilities.ts";
import { verifySignedStorageAccessToken } from "../storage/fdrStorage.ts";

const ASSIGNED_REVIEWER_ONLY_ROLES = new Set([
  "REVIEWER",
  "reviewer",
  "assigned_reviewer",
]);

export type DocumentOperation =
  | "view"
  | "download"
  | "upload"
  | "delete"
  | "forensic"
  | "forensic_write"
  | "run_pipeline";

export interface DocumentAuthorizationInput {
  auth: AuthContext;
  fdrId: string;
  documentId: string;
  documentFdrId: string;
  institutionId: string;
  institution?: Partial<InstitutionTarget> | null;
  createdByUserId?: string | null;
  operation: DocumentOperation;
  storageKey?: string | null;
  kind?: "document" | "ela";
  accessToken?: string | null;
}

export type DocumentAuthorizationResult =
  | { allowed: true }
  | { allowed: false; status: 403 | 404 | 503; error: string; message: string };

function mapOperationToForensicAction(op: DocumentOperation): ForensicAction {
  switch (op) {
    case "upload":
      return "UPLOAD";
    case "delete":
      return "DELETE_DOCUMENT";
    case "forensic_write":
      return "FORENSIC_WRITE";
    case "run_pipeline":
      return "RUN_PIPELINE";
    case "view":
    case "download":
    case "forensic":
    default:
      return "READ";
  }
}

/**
 * Enforces defense-in-depth authorization for private FDR document & forensic access:
 * 1. FDR-to-document association (prevents cross-FDR IDOR)
 * 2. Active assignment verification for ASSIGNED_REVIEWER before institution checks
 * 3. Centralized capabilities, jurisdiction scope, and SoD evaluation
 * 4. Security audit logging for denials
 * 5. Cryptographic signed-access URL verification coupled with live user identity
 */
export async function authorizeFdrDocumentAccess(
  input: DocumentAuthorizationInput
): Promise<DocumentAuthorizationResult> {
  const { auth, fdrId, documentId, documentFdrId, institutionId, operation } = input;

  // 1. Strict FDR <-> Document association guard
  if (documentFdrId !== fdrId) {
    return {
      allowed: false,
      status: 404,
      error: "Not Found",
      message: `Document '${documentId}' does not belong to FDR '${fdrId}'.`,
    };
  }

  const identity = resolveVerifiedIdentity(auth);
  if (!identity.valid || !identity.role) {
    await recordSecurityAuditEvent({
      eventType: "PRIVILEGE_ESCALATION_DENIED",
      severity: "CRITICAL",
      userId: auth?.userId,
      actorRole: auth?.userRole,
      targetResource: `fdr:${fdrId}:doc:${documentId}`,
      details: { operation, code: identity.code, reason: identity.reason },
    });
    return {
      allowed: false,
      status: 403,
      error: "Forbidden",
      message: identity.reason || "Authenticated principal lacks valid role/designation status.",
    };
  }

  const action = mapOperationToForensicAction(operation);
  const isAssignedReviewer =
    identity.designation === "ASSIGNED_REVIEWER" ||
    ASSIGNED_REVIEWER_ONLY_ROLES.has((auth.userRole || "").trim());

  let effectiveAuth: AuthContext = auth;

  // 2. ASSIGNED_REVIEWER verification against live FdrAssignment (reviewerUserId OR reviewerId)
  if (isAssignedReviewer) {
    if (action === "UPLOAD" || action === "DELETE_DOCUMENT") {
      return {
        allowed: false,
        status: 403,
        error: "Forbidden",
        message: `Role '${auth.userRole}' has read/forensic review permission only and cannot ${operation} documents.`,
      };
    }

    if (hasInstitutionAffiliation(auth, institutionId)) {
      await recordSecurityAuditEvent({
        eventType: "SOD_VIOLATION",
        severity: "CRITICAL",
        userId: auth.userId,
        actorRole: auth.userRole,
        targetResource: `fdr:${fdrId}:doc:${documentId}`,
        details: { institutionId, reason: "ASSIGNED_REVIEWER_CONFLICT_OF_INTEREST" },
      });
      return {
        allowed: false,
        status: 403,
        error: "Forbidden",
        message: "Conflict of interest: assigned reviewer cannot review own institution's FDR.",
      };
    }

    if (auth.authSource !== "inline_fixture") {
      if (!isDatabaseExpectedOnline()) {
        return {
          allowed: false,
          status: 503,
          error: "DATABASE_UNAVAILABLE",
          message: "Cannot verify reviewer assignment while database is unavailable.",
        };
      }

      try {
        const activeAssignment = await prisma.fdrAssignment.findFirst({
          where: {
            fdrId,
            status: "ACTIVE",
            OR: [{ reviewerUserId: auth.userId }, { reviewerId: auth.userId }],
          },
          select: { id: true },
        });

        if (!activeAssignment) {
          await recordSecurityAuditEvent({
            eventType: "ASSIGNMENT_SCOPE_DENIED",
            severity: "WARNING",
            userId: auth.userId,
            actorRole: auth.userRole,
            targetResource: `fdr:${fdrId}:doc:${documentId}`,
            details: { fdrId, operation },
          });
          return {
            allowed: false,
            status: 403,
            error: "Forbidden",
            message: `Reviewer '${auth.userId}' does not hold an active assignment on FDR '${fdrId}'.`,
          };
        }

        const mergedIds = Array.from(new Set([...(auth.assignedFdrIds || []), fdrId]));
        effectiveAuth = { ...auth, assignedFdrIds: mergedIds };
      } catch (err) {
        if (isAuthDatabaseConnectivityError(err)) {
          markDatabaseUnreachable();
          return {
            allowed: false,
            status: 503,
            error: "DATABASE_UNAVAILABLE",
            message: "Database error while verifying reviewer assignment.",
          };
        }
        return {
          allowed: false,
          status: 503,
          error: "DATABASE_UNAVAILABLE",
          message: "Database error while verifying reviewer assignment.",
        };
      }
    }
  }

  // 3. Hydrate institution geography when regulatory actor is evaluated and caller passed only institutionId
  let hydratedInstitution: Partial<InstitutionTarget> | null | undefined = input.institution;
  if (
    !hydratedInstitution &&
    identity.role !== "applicant" &&
    !isAssignedReviewer &&
    institutionId &&
    institutionId !== "UNKNOWN" &&
    isDatabaseExpectedOnline() &&
    auth.authSource !== "inline_fixture"
  ) {
    try {
      const dbInst = await prisma.institution.findUnique({
        where: { id: institutionId },
        select: {
          id: true,
          regionCode: true,
          state: true,
          district: true,
          verificationStatus: true,
        },
      });
      if (dbInst) {
        hydratedInstitution = dbInst;
      }
    } catch (err) {
      if (isAuthDatabaseConnectivityError(err)) {
        markDatabaseUnreachable();
        return {
          allowed: false,
          status: 503,
          error: "DATABASE_UNAVAILABLE",
          message: "Database unavailable while resolving institution jurisdiction boundaries.",
        };
      }
    }
  }

  // 4. Centralized capability, jurisdiction, tenancy, and SoD check
  const decision = authorizeForensicAccess(
    effectiveAuth,
    {
      id: fdrId,
      institutionId,
      createdByUserId: input.createdByUserId,
      institution: hydratedInstitution,
    },
    action
  );

  if (!decision.allowed) {
    const eventType =
      decision.code === "JURISDICTION_DENIED"
        ? "JURISDICTION_DENIED"
        : decision.code === "ASSIGNMENT_SCOPE_DENIED"
        ? "ASSIGNMENT_SCOPE_DENIED"
        : decision.code === "SOD_VIOLATION"
        ? "SOD_VIOLATION"
        : decision.code === "CAPABILITY_DENIED" || decision.code === "ROLE_DESIGNATION_INVALID"
        ? "PRIVILEGE_ESCALATION_DENIED"
        : "CROSS_TENANT_DENIED";

    await recordSecurityAuditEvent({
      eventType,
      severity:
        decision.code === "SOD_VIOLATION" || decision.code === "CAPABILITY_DENIED"
          ? "CRITICAL"
          : "WARNING",
      userId: auth.userId,
      actorRole: auth.userRole,
      targetResource: `fdr:${fdrId}:doc:${documentId}`,
      details: {
        operation,
        denialCode: decision.code,
        designation: identity.designation,
        institutionId,
        reason: decision.reason,
      },
    });

    return {
      allowed: false,
      status: 403,
      error: "Forbidden",
      message: decision.reason || "Insufficient permission for document operation.",
    };
  }

  // 5. Optional short-lived signed access URL token verification (never standalone auth)
  if (input.accessToken) {
    if (!input.storageKey) {
      return {
        allowed: false,
        status: 403,
        error: "Forbidden",
        message: "Signed access token cannot be validated without a storage key.",
      };
    }

    const tokenCheck = verifySignedStorageAccessToken(input.accessToken, {
      storageKey: input.storageKey,
      fdrId,
      documentId,
      actorUserId: auth.userId,
      kind: input.kind || "document",
    });

    if (!tokenCheck.valid) {
      return {
        allowed: false,
        status: 403,
        error: "Forbidden",
        message: tokenCheck.reason || "Invalid or expired signed access URL.",
      };
    }
  }

  return { allowed: true };
}

export function authorizationFailureResponse(
  result: Extract<DocumentAuthorizationResult, { allowed: false }>
): Response {
  return new Response(
    JSON.stringify({ error: result.error, message: result.message }),
    {
      status: result.status,
      headers: { "Content-Type": "application/json" },
    }
  );
}
