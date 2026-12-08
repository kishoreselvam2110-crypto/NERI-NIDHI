"use server";

import prisma from "@/lib/db";
import { revalidatePath } from "next/cache";
import {
  authorizeRegulatoryPrivilege,
  CENTRAL_REGULATORY_ROLES,
  resolveServerActionAuth,
} from "@/lib/fdr/auth";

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

/**
 * Server action to update the Application model directly in the database.
 * Enforces verified server-session authentication and regulatory role authorization.
 */
export async function updateApplicationScrutiny(payload: ScrutinyInspectionPayload) {
  const auth = await resolveServerActionAuth();
  if (!auth) {
    return {
      success: false,
      error: "Unauthorized",
      message: "Authentication required to update scrutiny status.",
      data: null,
    };
  }

  const priv = await authorizeRegulatoryPrivilege(
    auth,
    CENTRAL_REGULATORY_ROLES,
    `application:${payload.applicationId}`
  );
  if (!priv.allowed) {
    return {
      success: false,
      error: "Forbidden",
      message: priv.reason || "Regulatory scrutiny privileges required.",
      data: null,
    };
  }

  try {
    const updated = await prisma.application.update({
      where: { id: payload.applicationId },
      data: {
        currentStatus: payload.status,
      },
      include: {
        institution: true,
      },
    });

    await prisma.fdrAuditLog.create({
      data: {
        institutionId: updated.institutionId,
        actorId: auth.userId,
        actorName: auth.userName,
        actorRole: auth.userRole,
        action: "APPLICATION_SCRUTINY_UPDATED",
        entityType: "APPLICATION",
        entityId: updated.id,
        detailsJson: JSON.stringify({
          status: payload.status,
          overallRemarks: payload.overallRemarks,
        }),
      },
    }).catch(() => {});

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
 * Fetch applications scoped strictly by authenticated server session and role.
 */
export async function fetchApplications() {
  const auth = await resolveServerActionAuth();
  if (!auth) {
    return {
      success: false,
      error: "Unauthorized",
      source: "unauthorized" as const,
      data: [],
    };
  }

  const ownedIds =
    auth.institutionIds && auth.institutionIds.length > 0
      ? auth.institutionIds
      : auth.institutionId
      ? [auth.institutionId]
      : [];

  if (!auth.isRegulatoryOfficer && ownedIds.length === 0) {
    return {
      success: false,
      error: "Forbidden",
      source: "forbidden" as const,
      data: [],
    };
  }

  try {
    const apps = await prisma.application.findMany({
      where: auth.isRegulatoryOfficer ? undefined : { institutionId: { in: ownedIds } },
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
