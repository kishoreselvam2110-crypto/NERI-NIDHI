import { NextResponse } from "next/server";
import { Prisma } from "../../../../generated/prisma/client.ts";
import prisma from "@/lib/db";
import { hashPassword, validatePasswordStrength } from "@/lib/auth/password";
import { recordFdrAuditLogTx } from "@/lib/fdr/auditLog";
import { extractClientIp, recordSecurityAuditEvent } from "@/lib/auth/securityAudit";

export async function POST(req: Request) {
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json(
      { error: "Bad Request", message: "Invalid JSON payload." },
      { status: 400 }
    );
  }

  const { email, password, provisioningKey } = (body || {}) as {
    email?: string;
    password?: string;
    provisioningKey?: string;
  };

  const expectedKey = process.env.ADMIN_PROVISIONING_KEY;
  const providedKey = provisioningKey || req.headers.get("x-provisioning-key");

  // 1. Authorization check: Provisioning key must be configured and match
  if (!expectedKey || !providedKey || providedKey !== expectedKey) {
    return NextResponse.json(
      {
        error: "Forbidden",
        message: "Unauthorized provisioning attempt. Valid provisioning key required.",
      },
      { status: 403 }
    );
  }

  // 2. Validate email and password inputs
  if (!email || !password || typeof email !== "string" || typeof password !== "string") {
    return NextResponse.json(
      { error: "Bad Request", message: "Email and password are required." },
      { status: 400 }
    );
  }

  const strength = validatePasswordStrength(password);
  if (!strength.valid) {
    return NextResponse.json(
      { error: "Weak Password", message: strength.reason },
      { status: 400 }
    );
  }

  const normalizedEmail = email.trim().toLowerCase();
  const clientIp = extractClientIp(req);

  try {
    // 3. Securely hash password using scrypt before database transaction
    const hashedPassword = await hashPassword(password);

    // 4. Atomic transaction with Serializable isolation: user + SYSTEM_ADMIN + GLOBAL jurisdiction + chained audit
    const adminUser = await prisma.$transaction(
      async (tx) => {
        const existingAdmin = await tx.user.findFirst({
          where: {
            role: "admin",
          },
        });

        if (existingAdmin) {
          const conflictErr = new Error("PROVISIONING_CLOSED");
          (conflictErr as unknown as { code: string }).code = "PROVISIONING_CLOSED";
          throw conflictErr;
        }

        const created = await tx.user.create({
          data: {
            email: normalizedEmail,
            displayName: "System Bootstrap Administrator",
            password_hash: hashedPassword,
            role: "admin",
            accountStatus: "ACTIVE",
            regulatoryDesignation: "SYSTEM_ADMIN",
          },
        });

        await tx.regulatoryJurisdictionScope.create({
          data: {
            userId: created.id,
            scopeType: "GLOBAL",
            status: "ACTIVE",
            grantedByUserId: created.id,
            grantReason: "Initial system bootstrap SYSTEM_ADMIN provisioning",
          },
        });

        await recordFdrAuditLogTx(tx, {
          actorId: created.id,
          actorName: "Initial Provisioning System",
          actorRole: "admin",
          action: "PROVISION_INITIAL_ADMINISTRATOR",
          entityType: "USER",
          entityId: created.id,
          reason: "Initial SYSTEM_ADMIN bootstrap with explicit GLOBAL jurisdiction scope.",
          details: {
            email: normalizedEmail,
            role: "admin",
            regulatoryDesignation: "SYSTEM_ADMIN",
            scopeType: "GLOBAL",
            timestamp: new Date().toISOString(),
          },
        });

        return created;
      },
      {
        isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
      }
    );

    await recordSecurityAuditEvent({
      eventType: "LOGIN_SUCCESS",
      severity: "INFO",
      userId: adminUser.id,
      email: adminUser.email,
      actorRole: adminUser.role,
      targetResource: `user:${adminUser.id}`,
      ipAddress: clientIp,
      details: {
        action: "PROVISION_INITIAL_ADMINISTRATOR",
        regulatoryDesignation: "SYSTEM_ADMIN",
      },
    });

    return NextResponse.json(
      {
        success: true,
        message: "Initial administrator account provisioned securely.",
        user: {
          id: adminUser.id,
          email: adminUser.email,
          role: adminUser.role,
          accountStatus: adminUser.accountStatus,
          regulatoryDesignation: adminUser.regulatoryDesignation,
        },
      },
      { status: 201 }
    );
  } catch (err: unknown) {
    const error = err as Error & { code?: string };
    if (
      error.message === "PROVISIONING_CLOSED" ||
      error.code === "PROVISIONING_CLOSED" ||
      error.code === "P2034"
    ) {
      return NextResponse.json(
        {
          error: "Provisioning Closed",
          message:
            "Initial administrative provisioning is closed. An active administrator account already exists or another administrative provisioning transaction completed concurrently.",
        },
        { status: 409 }
      );
    }

    if (error.code === "P2002") {
      return NextResponse.json(
        {
          error: "Conflict",
          message: "A user account with this email address already exists.",
        },
        { status: 409 }
      );
    }

    console.error("[Provision Admin Error]:", error);
    return NextResponse.json(
      { error: "Internal Server Error", message: "Failed to provision administrator." },
      { status: 500 }
    );
  }
}
