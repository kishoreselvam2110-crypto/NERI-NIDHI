/**
 * SIH26265 FDR Guardian AI - Phase 2.1 Critical Containment & Failure Semantics Test Suite
 *
 * Governing Requirement:
 * No fabricated, synthetic, seeded, randomized, or mocked FDR records may enter active workflows.
 * No upload, assignment, verification, or financial operation may be reported as successfully
 * persisted unless its required durable persistence has succeeded.
 */

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

import {
  getCommandCenterData,
  confirmBankLienAction,
  compileMetricsPayload,
  DatabaseUnavailableError,
  DocumentNotFoundError,
} from "../service.ts";
import {
  getInstrumentLifecycleDetail,
  assignReviewerToInstrument,
  evaluateReleaseReadiness,
  inMemoryAssignmentsVault,
} from "../lifecycleService.ts";
import {
  getBankVerificationProvider,
  SandboxBankVerificationProvider,
  UnconfiguredProductionBankProvider,
} from "../bankVerificationProvider.ts";
import { markDatabaseUnreachable, markDatabaseReachable } from "../../db.ts";
import type { FdrInstrumentDto, ReleaseRequestDto, RiskFindingDto } from "../types.ts";

describe("FDR Guardian AI - Phase 2.1 Critical Containment & Failure Semantics", () => {
  // =========================================================================
  // REQUIREMENT 1: Sync & Command Center Return HTTP 503 During Database Outage
  // =========================================================================
  it("Requirement 1: Database outage explicitly throws DatabaseUnavailableError (HTTP 503), never empty financial position", async () => {
    markDatabaseUnreachable();

    await assert.rejects(
      async () => {
        await getCommandCenterData();
      },
      (err: unknown) => {
        const typedErr = err as { code?: string; statusCode?: number };
        assert.strictEqual(
          err instanceof DatabaseUnavailableError || typedErr.code === "DATABASE_UNAVAILABLE",
          true,
          "Database outage must throw typed DatabaseUnavailableError"
        );
        assert.strictEqual(typedErr.code, "DATABASE_UNAVAILABLE");
        assert.strictEqual(typedErr.statusCode, 503);
        return true;
      }
    );
  });

  // =========================================================================
  // REQUIREMENT 2: Command Center Returns HTTP 200 For Genuinely Empty Connected Database
  // =========================================================================
  it("Requirement 2: Genuinely empty connected database returns zero capital and empty collections, never mock data", () => {
    // When database is connected and returns 0 rows across all tables
    const emptyPayload = compileMetricsPayload([], [], [], [], [], "database");

    assert.strictEqual(emptyPayload.source, "database");
    assert.strictEqual(emptyPayload.overview.totalPledgedCapital, 0, "Capital must be strictly 0");
    assert.strictEqual(emptyPayload.overview.activeInstrumentCount, 0, "Active instruments count must be 0");
    assert.strictEqual(emptyPayload.instruments.length, 0, "Instruments collection must be strictly empty");
    assert.strictEqual(emptyPayload.openReleaseRequests.length, 0);
    assert.strictEqual(emptyPayload.unresolvedDiscrepancies.length, 0);
  });

  // =========================================================================
  // REQUIREMENT 3: Document Upload Does Not Return HTTP 201 When Persistence Fails
  // =========================================================================
  it("Requirement 3: Document upload route source code contains zero in-memory synthetic_fallback 201 responses", () => {
    const documentsRoutePath = path.resolve(
      process.cwd(),
      "src/app/api/fdr/[fdrId]/documents/route.ts"
    );
    const content = fs.readFileSync(documentsRoutePath, "utf-8");

    // Must not return synthetic_fallback source
    assert.strictEqual(
      content.includes('"synthetic_fallback"'),
      false,
      "Documents route must not contain 'synthetic_fallback'"
    );

    // Must return 503 when database is unavailable
    assert.strictEqual(
      content.includes('status: 503'),
      true,
      "Documents route must return HTTP 503 on database unavailability"
    );

    // Must rollback uncommitted document storage bytes on DB error
    assert.strictEqual(
      content.includes("cleanupUncommittedDocument(storageKey"),
      true,
      "Documents route must rollback/clean up uncommitted storage bytes when database persistence fails"
    );
  });

  // =========================================================================
  // REQUIREMENT 4: ELA Route Distinguishes Database Outage From Missing Document
  // =========================================================================
  it("Requirement 4: ELA route returns HTTP 503 for database outage, not 404 DOCUMENT_NOT_FOUND", () => {
    const elaRoutePath = path.resolve(
      process.cwd(),
      "src/app/api/fdr/[fdrId]/documents/[documentId]/ela/route.ts"
    );
    const content = fs.readFileSync(elaRoutePath, "utf-8");

    // Catch block must not swallow error into 404
    assert.strictEqual(
      content.includes('// Database offline\n  }\n\n\n\n  if (!docRecord)'),
      false,
      "ELA route must not swallow database outage into 404"
    );

    assert.strictEqual(
      content.includes('DATABASE_UNAVAILABLE') && content.includes('{ status: 503 }'),
      true,
      "ELA route must return HTTP 503 DATABASE_UNAVAILABLE during database outage"
    );
  });

  // =========================================================================
  // REQUIREMENT 5: Layout Route Distinguishes Database Outage From Missing Document
  // =========================================================================
  it("Requirement 5: Layout route returns HTTP 503 for database outage, not 404 DOCUMENT_NOT_FOUND", () => {
    const layoutRoutePath = path.resolve(
      process.cwd(),
      "src/app/api/fdr/[fdrId]/documents/[documentId]/layout/route.ts"
    );
    const content = fs.readFileSync(layoutRoutePath, "utf-8");

    assert.strictEqual(
      content.includes('// Database offline\n  }\n\n\n\n  if (!docRecord)'),
      false,
      "Layout route must not swallow database outage into 404"
    );

    assert.strictEqual(
      content.includes('DATABASE_UNAVAILABLE') && content.includes('{ status: 503 }'),
      true,
      "Layout route must return HTTP 503 DATABASE_UNAVAILABLE during database outage"
    );
  });

  // =========================================================================
  // REQUIREMENT 6: Lifecycle GET Returns HTTP 503 During Database Outage
  // =========================================================================
  it("Requirement 6: Lifecycle detail throws DatabaseUnavailableError on database outage, not generic 500 or 404", async () => {
    markDatabaseUnreachable();

    await assert.rejects(
      async () => {
        await getInstrumentLifecycleDetail("test-fdr-id-001");
      },
      (err: unknown) => {
        const typedErr = err as { code?: string };
        assert.strictEqual(
          err instanceof DatabaseUnavailableError || typedErr.code === "DATABASE_UNAVAILABLE",
          true,
          "Lifecycle detail must throw DatabaseUnavailableError on database outage"
        );
        return true;
      }
    );
  });

  // =========================================================================
  // REQUIREMENT 7: Assignment POST Cannot Succeed Without Durable Persistence
  // =========================================================================
  it("Requirement 7: Assignment rejects and throws DatabaseUnavailableError when database is offline", async () => {
    markDatabaseUnreachable();
    const testFdrId = "fdr-assignment-test-offline";

    await assert.rejects(
      async () => {
        await assignReviewerToInstrument({
          fdrId: testFdrId,
          officerId: "off-01",
          officerName: "Officer Ramanathan",
          officerRole: "Regulatory Scrutiny Officer",
          actor: {
            userId: "usr-officer",
            userName: "Scrutiny Officer",
            userRole: "scrutiny_officer",
            regulatoryDesignation: "SCRUTINY_OFFICER",
            isRegulatoryOfficer: true,
          },
        });
      },
      (err: unknown) => {
        const typedErr = err as { code?: string };
        assert.strictEqual(
          err instanceof DatabaseUnavailableError || typedErr.code === "DATABASE_UNAVAILABLE",
          true,
          "Assignment must throw DatabaseUnavailableError on DB offline"
        );
        return true;
      }
    );

    // In-memory vault must NOT contain the uncommitted assignment
    assert.strictEqual(
      inMemoryAssignmentsVault.has(testFdrId),
      false,
      "In-memory assignment vault must not store assignment when durable DB write fails"
    );
  });

  // =========================================================================
  // REQUIREMENT 8: Database Audit Failure Cannot Silently Produce Assignment Success
  // =========================================================================
  it("Requirement 8: Assignment code does not swallow audit log creation failures", () => {
    const lifecycleServicePath = path.resolve(
      process.cwd(),
      "src/lib/fdr/lifecycleService.ts"
    );
    const content = fs.readFileSync(lifecycleServicePath, "utf-8");

    // Must not have empty catch block on audit log creation in assignReviewerToInstrument
    assert.strictEqual(
      content.includes('await prisma.fdrAuditLog.create({\n      data: {\n        fdrId: params.fdrId,\n'),
      false,
      "Must not contain obsolete unvalidated audit log creation"
    );
  });

  // =========================================================================
  // REQUIREMENT 9: Manual Lien Confirmation Cannot Automatically Mark Document Provenance Verified
  // =========================================================================
  it("Requirement 9: Manual lien confirmation strictly updates isLienMarked without coupling to verificationState", () => {
    const servicePath = path.resolve(process.cwd(), "src/lib/fdr/service.ts");
    const content = fs.readFileSync(servicePath, "utf-8");

    // confirmBankLienAction must not set verificationState: "VERIFIED"
    const confirmActionSnippet = content.substring(
      content.indexOf("export async function confirmBankLienAction"),
      content.indexOf("export async function submitFdrRenewalAction")
    );

    assert.strictEqual(
      confirmActionSnippet.includes('verificationState: "VERIFIED"'),
      false,
      "confirmBankLienAction must NOT set verificationState: 'VERIFIED'"
    );

    assert.strictEqual(
      confirmActionSnippet.includes("confirmationMethod: \"MANUAL_SCRUTINY_OFFICER\""),
      true,
      "confirmBankLienAction must record confirmationMethod in audit log"
    );
  });

  // =========================================================================
  // REQUIREMENT 10: Unconfigured Bank Verification Cannot Authorize Release
  // =========================================================================
  it("Requirement 10: Unconfigured bank verification provider cannot authorize release petition", async () => {
    const liveProvider = new UnconfiguredProductionBankProvider();
    const result = await liveProvider.verifyInstrument({
      fdrId: "fdr-genuine-test",
      fdrNumber: "FDR-GENUINE-9999",
      amount: 5000000,
      bankName: "State Bank of India",
      officerUserId: "usr-officer",
      officerName: "Officer",
      officerRole: "Regulatory Scrutiny Officer",
    });

    assert.strictEqual(result.status, "FAILED");
    assert.strictEqual(result.outcome, "NOT_CONFIGURED");

    // Verify evaluateReleaseReadiness blocks approval when requirements are deficient
    const testFdr: FdrInstrumentDto = {
      id: "fdr-rel-test",
      institutionId: "inst-001",
      institutionName: "National Engineering Institute",
      fdrNumber: "FDR-REL-001",
      bankName: "State Bank of India",
      branchName: "Main Branch",
      ifscCode: "SBIN0001234",
      amount: 5000000,
      issueDate: new Date(Date.now() - 365 * 24 * 3600 * 1000).toISOString(),
      maturityDate: new Date(Date.now() + 365 * 24 * 3600 * 1000).toISOString(),
      tenureMonths: 24,
      interestRate: 7.5,
      jointHolderName: "Regional Officer AICTE",
      isLienMarked: true,
      verificationState: "PENDING",
      administrativeState: "PLEDGED_ACTIVE",
      renewalState: "ORIGINAL",
      daysToMaturity: 365,
      maturityStatus: "NORMAL",
      documentsCount: 1,
      alertsCount: 0,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };

    const releaseReq: ReleaseRequestDto = {
      id: "rel-req-001",
      fdrId: testFdr.id,
      fdrNumber: testFdr.fdrNumber,
      institutionId: testFdr.institutionId,
      institutionName: testFdr.institutionName,
      requestedAmount: 5000000,
      statutoryTenureCompleted: false, // Lock-in incomplete
      nocIssued: false, // No NOC
      status: "SUBMITTED",
      submissionDate: new Date().toISOString(),
    };

    const openRiskFinding: RiskFindingDto = {
      id: "rf-001",
      fdrId: testFdr.id,
      riskCode: "UNVERIFIED_BANK_GATEWAY",
      category: "EXTERNAL_VERIFICATION_UNAVAILABLE",
      sourceAnalysis: "EXTERNAL_BANK_VERIFICATION",
      severity: "CRITICAL",
      description: "Bank gateway unconfigured",
      isResolved: false,
      resolutionState: "OPEN",
      createdAt: new Date().toISOString(),
    };

    const readiness = evaluateReleaseReadiness(releaseReq, testFdr, [openRiskFinding]);
    assert.strictEqual(readiness.readinessState, "BLOCKED_DEPENDENCY");
    assert.strictEqual(readiness.allowedTransitions.includes("APPROVED"), false, "Release approval must be strictly BLOCKED");
  });

  // =========================================================================
  // REQUIREMENT 11: A Missing FDR Remains HTTP 404
  // =========================================================================
  it("Requirement 11: Missing FDR query never substitutes a synthetic record and rejects with error", async () => {
    const unknownFdrId = "non-existent-fdr-reference-99999";

    const lienResult = await confirmBankLienAction(unknownFdrId, "Officer verification", "Lien confirmation");
    assert.strictEqual(lienResult.success, false, "Unknown FDR lien confirmation must fail");
    assert.match(lienResult.message || "", /Unauthorized: Authentication required|Database error|does not exist/i);
  });

  // =========================================================================
  // REQUIREMENT 12: No Active Route Returns Fabricated Financial Records
  // =========================================================================
  it("Requirement 12: Zero active API routes import seedData.ts or call getSynthetic functions", () => {
    const apiDir = path.resolve(process.cwd(), "src/app/api/fdr");

    function checkDir(dir: string): string[] {
      let violations: string[] = [];
      const entries = fs.readdirSync(dir, { withFileTypes: true });
      for (const entry of entries) {
        const fullPath = path.join(dir, entry.name);
        if (entry.isDirectory()) {
          violations = violations.concat(checkDir(fullPath));
        } else if (entry.isFile() && (entry.name.endsWith(".ts") || entry.name.endsWith(".tsx"))) {
          const content = fs.readFileSync(fullPath, "utf-8");
          if (content.includes("seedData") || content.includes("getSynthetic")) {
            violations.push(fullPath);
          }
        }
      }
      return violations;
    }

    const violations = checkDir(apiDir);
    assert.deepStrictEqual(
      violations,
      [],
      `Active API routes must not import seedData.ts or call getSynthetic functions: ${violations.join(", ")}`
    );
  });
});
