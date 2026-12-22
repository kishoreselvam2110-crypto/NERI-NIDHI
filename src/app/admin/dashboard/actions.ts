"use server";

import prisma, { DatabaseUnavailableError } from "@/lib/db";
import { revalidatePath } from "next/cache";
import {
  authorizeInstitutionAccess,
  resolveAuthorizedCommandCenterScope,
  resolveServerActionAuth,
} from "@/lib/fdr/auth";
import { resolveVerifiedIdentity } from "@/lib/fdr/capabilities";
import { recordFdrAuditLogTx } from "@/lib/fdr/auditLog";

export interface ScrutinyInspectionPayload {
  applicationId: string;
  status: "submitted" | "under_scrutiny" | "verified" | "deficient";
  inspectionItems: {
    institutionalProfile: { status: "verified" | "deficient" | "pending"; remarks: string };
    infrastructure: { status: "verified" | "deficient" | "pending"; remarks: string };
    facultyFSR: { status: "verified" | "deficient" | "pending"; remarks: string };
    terCharges: { status: "verified" | "deficient" | "pending"; remarks: string };
  };
  overallRemarks: string;
}

const APPLICATION_SCRUTINY_DESIGNATIONS = new Set([
  "SCRUTINY_OFFICER",
  "REGIONAL_DIRECTOR",
  "CENTRAL_AUDIT_INSPECTOR",
  "EVC_FIELD_INSPECTOR",
]);

/**
 * Server action to update the Application model directly in the database.
 * Enforces verified server-session authentication, capability, and jurisdiction scope.
 */
export async function updateApplicationScrutiny(payload: ScrutinyInspectionPayload) {
  let auth;
  try {
    auth = await resolveServerActionAuth();
  } catch (err) {
    if (err instanceof DatabaseUnavailableError) {
      return {
        success: false,
        error: "DATABASE_UNAVAILABLE",
        message: "Database unavailable while verifying session authority.",
        data: null,
      };
    }
    throw err;
  }

  if (!auth) {
    return {
      success: false,
      error: "Unauthorized",
      message: "Authentication required to update scrutiny status.",
      data: null,
    };
  }

  const identity = resolveVerifiedIdentity(auth);
  if (
    !identity.valid ||
    identity.role === "applicant" ||
    !identity.designation ||
    !APPLICATION_SCRUTINY_DESIGNATIONS.has(identity.designation)
  ) {
    return {
      success: false,
      error: "Forbidden",
      message:
        identity.reason ||
        `Designation '${identity.designation ?? "NONE"}' lacks regulatory application scrutiny privileges.`,
      data: null,
    };
  }

  try {
    const existingApp = await prisma.application.findUnique({
      where: { id: payload.applicationId },
      include: {
        institution: {
          select: {
            id: true,
            regionCode: true,
            state: true,
            district: true,
            verificationStatus: true,
          },
        },
      },
    });

    if (!existingApp) {
      return {
        success: false,
        error: "Not Found",
        message: `Application '${payload.applicationId}' was not found.`,
        data: null,
      };
    }

    const jurisdictionCheck = await authorizeInstitutionAccess(
      auth,
      existingApp.institution,
      `application:${payload.applicationId}`,
      "READ"
    );
    if (!jurisdictionCheck.allowed) {
      return {
        success: false,
        error: "Forbidden",
        message:
          jurisdictionCheck.reason ||
          "Jurisdiction Denied: Officer does not cover this institution.",
        data: null,
      };
    }

    const updated = await prisma.$transaction(async (tx) => {
      const app = await tx.application.update({
        where: { id: payload.applicationId },
        data: {
          currentStatus: payload.status,
        },
        include: {
          institution: true,
        },
      });

      await recordFdrAuditLogTx(tx, {
        institutionId: app.institutionId,
        actorId: auth.userId,
        actorName: auth.userName,
        actorRole: auth.userRole,
        action: "APPLICATION_SCRUTINY_UPDATED",
        entityType: "APPLICATION",
        entityId: app.id,
        reason: payload.overallRemarks || `Updated application scrutiny status to ${payload.status}`,
        beforeState: { currentStatus: existingApp.currentStatus },
        afterState: { currentStatus: payload.status },
        details: {
          status: payload.status,
          overallRemarks: payload.overallRemarks,
          designation: identity.designation,
        },
      });

      return app;
    });

    revalidatePath("/admin/dashboard");
    return {
      success: true,
      source: "database" as const,
      message: `Application ${payload.applicationId} successfully updated to '${payload.status}'.`,
      application: updated,
      inspectionDetails: payload,
    };
  } catch (err: unknown) {
    return {
      success: false,
      error: "DATABASE_UNAVAILABLE",
      message: `Database unavailable: cannot persist scrutiny update (${err instanceof Error ? err.message : String(err)}).`,
      data: null,
    };
  }
}

/**
 * Fetch applications scoped strictly by authenticated server session, memberships,
 * and regulatory jurisdiction scopes (fail-closed on empty scopes or outages).
 */
export async function fetchApplications() {
  let auth;
  try {
    auth = await resolveServerActionAuth();
  } catch (err) {
    if (err instanceof DatabaseUnavailableError) {
      return {
        success: false,
        error: "DATABASE_UNAVAILABLE",
        source: "database" as const,
        data: [],
      };
    }
    throw err;
  }

  if (!auth) {
    return {
      success: false,
      error: "Unauthorized",
      source: "unauthorized" as const,
      data: [],
    };
  }

  const scope = await resolveAuthorizedCommandCenterScope(
    auth,
    null,
    "/admin/dashboard"
  );
  if (!scope.allowed) {
    return {
      success: false,
      error: scope.error,
      source: scope.status === 503 ? ("database" as const) : ("forbidden" as const),
      data: [],
    };
  }

  if (scope.mode === "ASSIGNED_FDRS") {
    return {
      success: true,
      source: "database" as const,
      data: [],
    };
  }

  const whereClause =
    scope.mode === "INSTITUTION_FILTER"
      ? {
          institutionId: Array.isArray(scope.institutionFilter)
            ? { in: scope.institutionFilter }
            : scope.institutionFilter,
        }
      : { institution: scope.institutionWhereClause };

  try {
    const apps = await prisma.application.findMany({
      where: whereClause,
      include: {
        institution: {
          include: {
            facilities: true,
            faculties: true,
          },
        },
      },
      orderBy: { createdAt: "desc" },
    });

    return { success: true, source: "database" as const, data: apps || [] };
  } catch {
    return {
      success: false,
      error: "DATABASE_UNAVAILABLE",
      source: "database" as const,
      data: [],
    };
  }
}
