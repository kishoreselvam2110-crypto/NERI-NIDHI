import prisma, { isDatabaseExpectedOnline } from "../db.ts";
import {
  authorizeInstitutionAccess,
  authorizeRegulatoryPrivilege,
  type AuthContext,
  CENTRAL_REGULATORY_ROLES,
  INSTITUTIONAL_USER_ROLES,
  REGULATORY_SCRUTINY_WRITE_ROLES,
} from "./auth.ts";
import { verifySignedStorageAccessToken } from "../storage/fdrStorage.ts";

const REGULATORY_ADMIN_ROLES = new Set([
  ...CENTRAL_REGULATORY_ROLES,
  "Scrutiny Officer",
  "SCRUTINY_OFFICER",
  "ADMIN",
]);

const ASSIGNED_REVIEWER_ONLY_ROLES = new Set([
  "REVIEWER",
  "reviewer",
  "assigned_reviewer",
]);

export type DocumentOperation = "view" | "download" | "upload" | "delete" | "forensic" | "forensic_write";

export interface DocumentAuthorizationInput {
  auth: AuthContext;
  fdrId: string;
  documentId: string;
  documentFdrId: string;
  institutionId: string;
  operation: DocumentOperation;
  storageKey?: string | null;
  kind?: "document" | "ela";
  accessToken?: string | null;
}

export type DocumentAuthorizationResult =
  | { allowed: true }
  | { allowed: false; status: 403 | 404 | 503; error: string; message: string };

function isRecognizedRoleForOperation(
  auth: AuthContext,
  operation: DocumentOperation
): { ok: boolean; reason?: string } {
  const role = (auth.userRole || "").trim();
  if (!role) {
    return { ok: false, reason: "Missing authenticated user role." };
  }

  if (auth.isRegulatoryOfficer || REGULATORY_ADMIN_ROLES.has(role)) {
    return { ok: true };
  }

  if (ASSIGNED_REVIEWER_ONLY_ROLES.has(role)) {
    if (operation === "upload" || operation === "delete") {
      return {
        ok: false,
        reason: `Role '${role}' has read/forensic review permission only and cannot ${operation} documents.`,
      };
    }
    return { ok: true };
  }

  if (INSTITUTIONAL_USER_ROLES.has(role)) {
    if (operation === "forensic_write") {
      return {
        ok: false,
        reason: `Role '${role}' is institutional and cannot record regulatory forensic overrides.`,
      };
    }
    return { ok: true };
  }

  return {
    ok: false,
    reason: `Role '${role}' is not authorized for private FDR document ${operation} operations.`,
  };
}

/**
 * Enforces defense-in-depth authorization for private FDR document access:
 * 1. FDR-to-document association (prevents cross-FDR IDOR)
 * 2. User role capability validation
 * 3. Institution-level ownership via authorizeInstitutionAccess (logs violations)
 * 4. Active reviewer assignment check for reviewer-scoped roles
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

  // 2. Role allowlist & capability verification
  const roleCheck = isRecognizedRoleForOperation(auth, operation);
  if (!roleCheck.ok) {
    if (operation === "forensic_write") {
      await authorizeRegulatoryPrivilege(
        auth,
        REGULATORY_SCRUTINY_WRITE_ROLES,
        `fdr:${fdrId}:doc:${documentId}`
      );
    }
    return {
      allowed: false,
      status: 403,
      error: "Forbidden",
      message: roleCheck.reason || "Insufficient document permission.",
    };
  }

  // 3. Institution-level tenancy boundary
  const tenancyCheck = await authorizeInstitutionAccess(
    auth,
    institutionId,
    `fdr:${fdrId}:doc:${documentId}`
  );
  if (!tenancyCheck.allowed) {
    return {
      allowed: false,
      status: 403,
      error: "Forbidden",
      message: tenancyCheck.reason || "Institution ownership check failed.",
    };
  }

  // 4. Reviewer assignment enforcement for dedicated reviewer roles
  if (ASSIGNED_REVIEWER_ONLY_ROLES.has((auth.userRole || "").trim())) {
    if (!isDatabaseExpectedOnline()) {
      return {
        allowed: false,
        status: 503,
        error: "DATABASE_UNAVAILABLE",
        message: "Cannot verify reviewer assignment while database is unavailable.",
      };
    }

    const activeAssignment = await prisma.fdrAssignment.findFirst({
      where: {
        fdrId,
        reviewerId: auth.userId,
        status: "ACTIVE",
      },
      select: { id: true },
    });

    if (!activeAssignment) {
      return {
        allowed: false,
        status: 403,
        error: "Forbidden",
        message: `Reviewer '${auth.userId}' does not hold an active assignment on FDR '${fdrId}'.`,
      };
    }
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
