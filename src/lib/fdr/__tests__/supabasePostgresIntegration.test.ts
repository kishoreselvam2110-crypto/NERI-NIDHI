/**
 * FDR GUARDIAN AI — PHASE 01: LIVE SUPABASE / POSTGRESQL INTEGRATION SUITE
 *
 * Executes directly against the configured PostgreSQL DATABASE_URL without
 * mocks, synthetic fallbacks, or swallowed connection errors.
 * Fails loudly whenever PostgreSQL is unavailable or misconfigured.
 */

import { describe, it, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { PrismaClient } from "../../../generated/prisma/client.ts";
import { Pool } from "pg";
import { PrismaPg } from "@prisma/adapter-pg";

function ensureDatabaseUrlFromEnvFile(): string {
  if (!process.env.DATABASE_URL) {
    const envPath = path.resolve(process.cwd(), ".env");
    if (fs.existsSync(envPath)) {
      const lines = fs.readFileSync(envPath, "utf8").split(/\r?\n/);
      for (const line of lines) {
        const match = line.match(/^\s*DATABASE_URL\s*=\s*(.+)$/);
        if (match) {
          process.env.DATABASE_URL = match[1].trim().replace(/^["']|["']$/g, "");
          break;
        }
      }
    }
  }
  if (!process.env.DATABASE_URL) {
    throw new Error("DATABASE_URL is not configured; PostgreSQL integration tests cannot run.");
  }
  return process.env.DATABASE_URL;
}

const databaseUrl = ensureDatabaseUrlFromEnvFile();

describe("Phase 01 — Live PostgreSQL / Supabase Integration & Persistence", () => {
  const stamp = `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
  const ids = {
    userId: `p01_user_${stamp}`,
    instId: `p01_inst_${stamp}`,
    fdrId: `p01_fdr_${stamp}`,
    fdrNumber: `FDR-P01-${stamp}`,
    docId: `p01_doc_${stamp}`,
    metaId: `p01_meta_${stamp}`,
    extId: `p01_ext_${stamp}`,
    findingId: `p01_find_${stamp}`,
    auditId: `p01_aud_${stamp}`,
    assign1Id: `p01_asgn1_${stamp}`,
    assign2Id: `p01_asgn2_${stamp}`,
    rollbackUserId: `p01_rb_user_${stamp}`,
  };

  let prismaSession1: PrismaClient;
  let poolSession1: Pool;

  before(async () => {
    poolSession1 = new Pool({ connectionString: databaseUrl });
    prismaSession1 = new PrismaClient({
      adapter: new PrismaPg(poolSession1),
    });
    await prismaSession1.$connect();
  });

  after(async () => {
    try {
      await prismaSession1.fdrAuditLog.deleteMany({
        where: { id: { in: [ids.auditId] } },
      });
      await prismaSession1.user.deleteMany({
        where: { id: { in: [ids.userId, ids.rollbackUserId] } },
      });
    } finally {
      await prismaSession1.$disconnect();
      await poolSession1.end().catch(() => {});
    }
  });

  it("1. Connects to PostgreSQL and verifies all 24 tables and 13 applied migrations", async () => {
    const tables = await prismaSession1.$queryRawUnsafe<Array<{ tablename: string }>>(
      "SELECT tablename FROM pg_tables WHERE schemaname = 'public'"
    );
    const migrations = await prismaSession1.$queryRawUnsafe<
      Array<{ migration_name: string; finished_at: Date | null }>
    >("SELECT migration_name, finished_at FROM _prisma_migrations");

    assert.ok(tables.length >= 24, `Expected at least 24 public tables, got ${tables.length}`);
    assert.ok(migrations.length >= 13, `Expected at least 13 migrations, got ${migrations.length}`);
    assert.ok(
      migrations.every((m) => m.finished_at !== null),
      "All applied migrations must have non-null finished_at"
    );
  });

  it("2. Rolls back interactive $transaction completely on error without leaving orphan rows", async () => {
    await assert.rejects(
      async () => {
        await prismaSession1.$transaction(async (tx) => {
          await tx.user.create({
            data: {
              id: ids.rollbackUserId,
              email: `${ids.rollbackUserId}@verify.local`,
              password_hash: "scrypt$v2$32768$8$1$00$00",
              role: "scrutiny_officer",
              regulatoryDesignation: "SCRUTINY_OFFICER",
              accountStatus: "ACTIVE",
            },
          });
          throw new Error("INTENTIONAL_TRANSACTION_ROLLBACK");
        });
      },
      /INTENTIONAL_TRANSACTION_ROLLBACK/
    );

    const found = await prismaSession1.user.findUnique({
      where: { id: ids.rollbackUserId },
    });
    assert.strictEqual(found, null, "Rolled-back user must not persist in PostgreSQL");
  });

  it("3. Persists Institution, FDR, Document, Metadata, Extraction, Finding, AuditLog, and enforces partial unique index", async () => {
    await prismaSession1.$transaction(async (tx) => {
      await tx.user.create({
        data: {
          id: ids.userId,
          email: `${ids.userId}@verify.local`,
          password_hash: "scrypt$v2$32768$8$1$00$00",
          role: "applicant",
        },
      });
      await tx.institution.create({
        data: {
          id: ids.instId,
          userId: ids.userId,
          name: "Phase 01 Live Test Institution",
          trustName: "Phase 01 Trust",
          landAreaAcres: 12.0,
        },
      });
      await tx.fdrInstrument.create({
        data: {
          id: ids.fdrId,
          institutionId: ids.instId,
          fdrNumber: ids.fdrNumber,
          bankName: "State Bank of India",
          branchName: "Main Branch",
          ifscCode: "SBIN0000001",
          amount: 1500000.75,
          issueDate: new Date("2025-02-01T00:00:00Z"),
          maturityDate: new Date("2028-02-01T00:00:00Z"),
          tenureMonths: 36,
          interestRate: 7.1,
          jointHolderName: "AICTE Regional Officer",
          isLienMarked: true,
        },
      });
      await tx.fdrDocument.create({
        data: {
          id: ids.docId,
          fdrId: ids.fdrId,
          documentType: "FDR_CERTIFICATE_SCAN",
          fileName: "p01_cert.pdf",
          fileSizeBytes: 2048,
          mimeType: "application/pdf",
          storageKey: `p01_storage_${stamp}`,
          sha256Checksum: "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855",
        },
      });
      await tx.documentMetadata.create({
        data: {
          id: ids.metaId,
          documentId: ids.docId,
          software: "Phase01Scanner",
          pageCount: 1,
        },
      });
      await tx.documentExtraction.create({
        data: {
          id: ids.extId,
          documentId: ids.docId,
          extractedFdrNumber: ids.fdrNumber,
          extractedAmount: 1500000.75,
          confidenceScore: null,
          confidenceStatus: "UNMEASURED",
        },
      });
      await tx.fdrRiskFinding.create({
        data: {
          id: ids.findingId,
          fdrId: ids.fdrId,
          documentId: ids.docId,
          riskCode: "PHASE01_TEST_FINDING",
          severity: "INFO",
          description: "Verified finding persistence",
        },
      });
      await tx.fdrAuditLog.create({
        data: {
          id: ids.auditId,
          fdrId: ids.fdrId,
          institutionId: ids.instId,
          actorId: ids.userId,
          actorName: "Phase 01 Tester",
          actorRole: "scrutiny_officer",
          action: "PHASE01_INTEGRATION_CHECK",
          entityType: "FDR_INSTRUMENT",
          entityId: ids.fdrId,
        },
      });
      await tx.fdrAssignment.create({
        data: {
          id: ids.assign1Id,
          fdrId: ids.fdrId,
          reviewerId: "off-p01-1",
          reviewerName: "Officer Alpha",
          reviewerRole: "scrutiny_officer",
          assignedBy: ids.userId,
          status: "ACTIVE",
        },
      });
    });

    await assert.rejects(
      async () => {
        await prismaSession1.fdrAssignment.create({
          data: {
            id: ids.assign2Id,
            fdrId: ids.fdrId,
            reviewerId: "off-p01-2",
            reviewerName: "Officer Beta",
            reviewerRole: "scrutiny_officer",
            assignedBy: ids.userId,
            status: "ACTIVE",
          },
        });
      },
      (err: unknown) => {
        assert.strictEqual((err as { code?: string })?.code, "P2002");
        return true;
      }
    );
  });

  it("4. Retrieves persisted records cleanly from a fresh PrismaClient session", async () => {
    const poolSession2 = new Pool({ connectionString: databaseUrl });
    const prismaSession2 = new PrismaClient({
      adapter: new PrismaPg(poolSession2),
    });
    try {
      const institution = await prismaSession2.institution.findUnique({
        where: { id: ids.instId },
        include: {
          fdrInstruments: {
            include: {
              documents: {
                include: { metadata: true, extractions: true },
              },
              riskFindings: true,
              auditLogs: true,
              assignments: true,
            },
          },
        },
      });

      assert.ok(institution, "Institution record must survive across client sessions");
      assert.strictEqual(institution.fdrInstruments.length, 1);
      const instFdr = institution.fdrInstruments[0];
      assert.strictEqual(Number(instFdr.amount), 1500000.75);
      assert.strictEqual(instFdr.documents[0].metadata?.software, "Phase01Scanner");
      assert.strictEqual(instFdr.documents[0].extractions[0].confidenceScore, null);
      assert.strictEqual(instFdr.documents[0].extractions[0].confidenceStatus, "UNMEASURED");
      assert.strictEqual(instFdr.riskFindings.length, 1);
      assert.strictEqual(instFdr.auditLogs.length, 1);
      assert.strictEqual(instFdr.assignments.length, 1);
    } finally {
      await prismaSession2.$disconnect();
      await poolSession2.end().catch(() => {});
    }
  });
});
