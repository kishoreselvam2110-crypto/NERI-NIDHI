import { describe, it, after } from "node:test";
import assert from "node:assert";
import crypto from "node:crypto";
import prisma from "../../db.ts";
import {
  assertInrCurrency,
  compareInrAmounts,
  CurrencyBoundaryError,
  formatInr,
  MonetaryValidationError,
  sumInrAmounts,
  toInrDecimal,
} from "../money.ts";
import { calculateDaysDifference, compileMetricsPayload } from "../calculations.ts";
import {
  ConcurrencyConflictError,
  createReleaseRequestAtomic,
  detectLineageCycleInMap,
  evaluateVerifiedRegisterEligibility,
  executeAdministrativeTransition,
  executeFdrRenewalReplacement,
  executeVerificationTransition,
  isValidAdministrativeTransition,
  isValidRenewalTransition,
  isValidVerificationTransition,
  LineageIntegrityError,
  StateTransitionError,
  VerifiedRegisterPolicyError,
} from "../lifecycleStateMachine.ts";
import {
  AUDIT_CHAIN_LIMITATION_NOTICE,
  computeAuditEntryHash,
  recordFdrAuditLogTx,
  verifyAuditHashChain,
} from "../auditLog.ts";
import { resolveRiskFinding } from "../riskEngine.ts";
import { transitionReleaseRequest } from "../lifecycleService.ts";

async function isLiveDatabaseReachable(): Promise<boolean> {
  try {
    await prisma.$queryRaw`SELECT 1`;
    return true;
  } catch {
    return false;
  }
}

describe("Phase 04 — FDR Lifecycle, Transaction Safety & Data Integrity Suite", () => {
  const createdFdrIds: string[] = [];
  const createdInstIds: string[] = [];
  const createdUserIds: string[] = [];

  after(async () => {
    for (const fdrId of createdFdrIds) {
      await prisma.fdrAuditLog.deleteMany({ where: { fdrId } }).catch(() => {});
      await prisma.fdrReleaseRequest.deleteMany({ where: { fdrId } }).catch(() => {});
      await prisma.fdrRenewalRequest.deleteMany({ where: { fdrId } }).catch(() => {});
    }
    for (const fdrId of createdFdrIds) {
      await prisma.fdrInstrument.deleteMany({ where: { id: fdrId } }).catch(() => {});
    }
    for (const instId of createdInstIds) {
      await prisma.fdrAuditLog.deleteMany({ where: { institutionId: instId } }).catch(() => {});
      await prisma.institution.deleteMany({ where: { id: instId } }).catch(() => {});
    }
    for (const uid of createdUserIds) {
      await prisma.user.deleteMany({ where: { id: uid } }).catch(() => {});
    }
    await prisma.$disconnect().catch(() => {});
  });

  it("1. Prevents floating-point monetary drift, enforces INR currency boundary & IST day alignment", () => {
    // Classic IEEE-754 drift: 0.1 + 0.2 === 0.30000000000000004
    const exact = sumInrAmounts([0.1, 0.2, 3500000.15]);
    assert.strictEqual(exact.decimalString, "3500000.45");
    assert.strictEqual(exact.numberValue, 3500000.45);
    assert.strictEqual(formatInr(3500000), "₹35,00,000");

    // 1 paise difference must never match
    const cmp = compareInrAmounts("100000.00", "100000.01");
    assert.strictEqual(cmp.equal, false);
    assert.strictEqual(cmp.diffPaise, 1);

    // Non-positive or malformed amounts rejected
    assert.throws(() => toInrDecimal(0), MonetaryValidationError);
    assert.throws(() => toInrDecimal(-500), MonetaryValidationError);
    assert.throws(() => toInrDecimal(Number.NaN), MonetaryValidationError);

    // Foreign currency boundary rejected
    assert.strictEqual(assertInrCurrency("INR"), "INR");
    assert.throws(() => assertInrCurrency("USD"), CurrencyBoundaryError);

    // IST (+05:30) same-day consistency regardless of morning vs late evening UTC timestamp
    const istMorning = new Date("2026-11-15T01:00:00Z"); // 06:30 IST Nov 15
    const istEvening = new Date("2026-11-15T16:30:00Z"); // 22:00 IST Nov 15
    const maturitySameDay = new Date("2026-11-15T00:00:00Z"); // 05:30 IST Nov 15
    assert.strictEqual(calculateDaysDifference(maturitySameDay, istMorning), 0);
    assert.strictEqual(calculateDaysDifference(maturitySameDay, istEvening), 0);

    // Capital aggregation excludes REPLACED_SUPERSEDED & RELEASED while avoiding float drift
    const nowIso = new Date().toISOString();
    const baseDto = {
      institutionId: "inst-c-1",
      institutionName: "Test College",
      bankName: "SBI",
      branchName: "Main",
      ifscCode: "SBIN0000001",
      issueDate: nowIso,
      maturityDate: nowIso,
      tenureMonths: 36,
      interestRate: 7.1,
      jointHolderName: "AICTE",
      isLienMarked: true,
      lienConfirmedAt: nowIso,
      verificationState: "VERIFIED" as const,
      predecessorId: null,
      daysToMaturity: 20,
      maturityStatus: "CRITICAL_30D" as const,
      documentsCount: 1,
      alertsCount: 0,
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    const metrics = compileMetricsPayload(
      [
        {
          ...baseDto,
          id: "fdr-active-1",
          fdrNumber: "FDR-1",
          amount: 1000000.1,
          administrativeState: "PLEDGED_ACTIVE",
          renewalState: "ORIGINAL",
        },
        {
          ...baseDto,
          id: "fdr-active-2",
          fdrNumber: "FDR-2",
          amount: 2000000.2,
          administrativeState: "PLEDGED_ACTIVE",
          renewalState: "RENEWED_ACTIVE",
        },
        {
          ...baseDto,
          id: "fdr-superseded",
          fdrNumber: "FDR-OLD",
          amount: 9999999,
          administrativeState: "RENEWED",
          renewalState: "REPLACED_SUPERSEDED",
        },
        {
          ...baseDto,
          id: "fdr-released",
          fdrNumber: "FDR-REL",
          amount: 5555555,
          administrativeState: "RELEASED",
          renewalState: "ORIGINAL",
        },
      ],
      [],
      [],
      [],
      [],
      "database"
    );

    assert.strictEqual(metrics.overview.activeInstrumentCount, 2);
    assert.strictEqual(metrics.overview.totalPledgedCapital, 3000000.3);
  });

  it("2. Enforces explicit transition matrices & blocks direct jumps to privileged terminal states", () => {
    // Cannot jump PLEDGED_ACTIVE -> RELEASED directly without RELEASE_PENDING
    assert.strictEqual(isValidAdministrativeTransition("PLEDGED_ACTIVE", "RELEASED"), false);
    assert.strictEqual(isValidAdministrativeTransition("MATURED_PENDING_ACTION", "RELEASED"), false);
    assert.strictEqual(isValidAdministrativeTransition("PLEDGED_ACTIVE", "RELEASE_PENDING"), true);
    assert.strictEqual(isValidAdministrativeTransition("RELEASE_PENDING", "RELEASED"), true);

    // Terminal states cannot be reopened
    assert.strictEqual(isValidAdministrativeTransition("RELEASED", "PLEDGED_ACTIVE"), false);
    assert.strictEqual(isValidAdministrativeTransition("FORFEITED_ENCASHED", "PLEDGED_ACTIVE"), false);
    assert.strictEqual(isValidVerificationTransition("REJECTED", "VERIFIED"), false);
    assert.strictEqual(isValidRenewalTransition("REPLACED_SUPERSEDED", "ORIGINAL"), false);
  });

  it("3. Enforces Verified Register Acceptance Policy (blocks AI-only, sandbox bank, open findings & missing docs)", () => {
    const regulatoryActor = {
      userId: "usr-scrutiny-1",
      userName: "Scrutiny Officer",
      userRole: "Regulatory Scrutiny Officer",
      isRegulatoryOfficer: true,
    };

    const validDocs = [
      {
        id: "doc-1",
        documentType: "FDR_CERTIFICATE_SCAN",
        storageKey: "fdr_doc_1793000000000_abcdef0123456789abcdef0123456789",
        sha256Checksum: "a".repeat(64),
      },
    ];
    const baseInstrument = {
      id: "fdr-vr-1",
      verificationState: "PENDING" as const,
      administrativeState: "PLEDGED_ACTIVE" as const,
      renewalState: "ORIGINAL" as const,
      isLienMarked: true,
    };

    // Sandbox bank verification NEVER satisfies verified register
    const sandboxOnly = evaluateVerifiedRegisterEligibility({
      instrument: baseInstrument,
      documents: validDocs,
      riskFindings: [],
      bankVerifications: [
        {
          id: "bv-1",
          providerKey: "SANDBOX_GATEWAY",
          providerMode: "SANDBOX_SIMULATED",
          responseOutcome: "SANDBOX_MATCH",
          isLienConfirmed: true,
        },
      ],
      actor: regulatoryActor,
    });
    assert.strictEqual(sandboxOnly.eligible, false);
    assert.strictEqual(sandboxOnly.hasGenuineExternalBankVerification, false);

    // AI automation cannot authorize approvals
    const genuineBank = [
      {
        id: "bv-live-1",
        providerKey: "NPCI_SFMS_LIVE",
        providerMode: "PRODUCTION_LIVE",
        responseOutcome: "EXTERNAL_VERIFIED",
        isLienConfirmed: true,
      },
    ];
    const aiBlocked = evaluateVerifiedRegisterEligibility({
      instrument: baseInstrument,
      documents: validDocs,
      riskFindings: [],
      bankVerifications: genuineBank,
      actor: regulatoryActor,
      initiatedByAiAutomation: true,
    });
    assert.strictEqual(aiBlocked.eligible, false);

    // Unresolved risk findings block entry
    const openFindingBlocked = evaluateVerifiedRegisterEligibility({
      instrument: baseInstrument,
      documents: validDocs,
      riskFindings: [{ id: "rf-1", isResolved: false, severity: "WARNING" }],
      bankVerifications: genuineBank,
      actor: regulatoryActor,
    });
    assert.strictEqual(openFindingBlocked.eligible, false);

    // Applicant role cannot approve into VERIFIED register
    const applicantBlocked = evaluateVerifiedRegisterEligibility({
      instrument: baseInstrument,
      documents: validDocs,
      riskFindings: [],
      bankVerifications: genuineBank,
      actor: {
        userId: "usr-app",
        userName: "Trustee",
        userRole: "applicant",
        institutionId: "inst-1",
        isRegulatoryOfficer: false,
      },
    });
    assert.strictEqual(applicantBlocked.eligible, false);

    // Valid private evidence + 0 open findings + external verification + human scrutiny officer succeeds
    const allowed = evaluateVerifiedRegisterEligibility({
      instrument: baseInstrument,
      documents: validDocs,
      riskFindings: [{ id: "rf-1", isResolved: true, severity: "WARNING" }],
      bankVerifications: genuineBank,
      actor: regulatoryActor,
    });
    assert.strictEqual(allowed.eligible, true);
  });

  it("4. Detects invalid multi-hop replacement lineage cycles", () => {
    const cycleRes = detectLineageCycleInMap([
      { id: "A", predecessorId: "B" },
      { id: "B", predecessorId: "C" },
      { id: "C", predecessorId: "A" },
    ]);
    assert.strictEqual(cycleRes.hasCycle, true);

    const acyclicRes = detectLineageCycleInMap([
      { id: "C", predecessorId: "B" },
      { id: "B", predecessorId: "A" },
      { id: "A", predecessorId: null },
    ]);
    assert.strictEqual(acyclicRes.hasCycle, false);
  });

  it("5. Verifies application-level audit SHA-256 chain & documents DBA limitation", () => {
    const ts1 = new Date("2026-12-07T10:00:00.000Z");
    const ts2 = new Date("2026-12-07T10:01:00.000Z");

    const h1 = computeAuditEntryHash({
      previousHash: "GENESIS",
      fdrId: "fdr-1",
      institutionId: "inst-1",
      actorId: "usr-1",
      action: "FDR_CREATED",
      entityType: "FDR_INSTRUMENT",
      entityId: "fdr-1",
      correlationId: "corr-1",
      reason: "Initial filing",
      beforeStateJson: null,
      afterStateJson: '{"state":"PENDING"}',
      detailsJson: null,
      createdAtIso: ts1.toISOString(),
    });

    const h2 = computeAuditEntryHash({
      previousHash: h1,
      fdrId: "fdr-1",
      institutionId: "inst-1",
      actorId: "usr-1",
      action: "FDR_VERIFIED",
      entityType: "FDR_INSTRUMENT",
      entityId: "fdr-1",
      correlationId: "corr-2",
      reason: "Confirmed",
      beforeStateJson: '{"state":"PENDING"}',
      afterStateJson: '{"state":"VERIFIED"}',
      detailsJson: null,
      createdAtIso: ts2.toISOString(),
    });

    const rows = [
      {
        id: "a1",
        fdrId: "fdr-1",
        institutionId: "inst-1",
        actorId: "usr-1",
        action: "FDR_CREATED",
        entityType: "FDR_INSTRUMENT",
        entityId: "fdr-1",
        correlationId: "corr-1",
        reason: "Initial filing",
        beforeStateJson: null,
        afterStateJson: '{"state":"PENDING"}',
        detailsJson: null,
        previousHash: "GENESIS",
        entryHash: h1,
        createdAt: ts1,
      },
      {
        id: "a2",
        fdrId: "fdr-1",
        institutionId: "inst-1",
        actorId: "usr-1",
        action: "FDR_VERIFIED",
        entityType: "FDR_INSTRUMENT",
        entityId: "fdr-1",
        correlationId: "corr-2",
        reason: "Confirmed",
        beforeStateJson: '{"state":"PENDING"}',
        afterStateJson: '{"state":"VERIFIED"}',
        detailsJson: null,
        previousHash: h1,
        entryHash: h2,
        createdAt: ts2,
      },
    ];

    const valid = verifyAuditHashChain(rows);
    assert.strictEqual(valid.intact, true);
    assert.ok(valid.limitationNotice.includes("NOT cryptographically immutable against privileged"));

    // Simulated tampering on row 2
    const tampered = [
      rows[0],
      { ...rows[1], afterStateJson: '{"state":"RELEASED"}' },
    ];
    const broken = verifyAuditHashChain(tampered);
    assert.strictEqual(broken.intact, false);
    assert.strictEqual(broken.brokenAtId, "a2");
    assert.strictEqual(broken.limitationNotice, AUDIT_CHAIN_LIMITATION_NOTICE);
  });

  it("6. Verifies live PostgreSQL constraints, non-overwriting replacement, idempotency, concurrency & transactions", async (t) => {
    if (!(await isLiveDatabaseReachable())) {
      t.skip("PostgreSQL unavailable in offline sandbox; live DB lifecycle invariants run with DB online.");
      return;
    }

    const uniq = `${Date.now()}_${crypto.randomBytes(3).toString("hex")}`;
    const applicantUser = await prisma.user.create({
      data: {
        email: `phase04_app_${uniq}@test.edu`,
        password_hash: "scrypt$v2$32768$8$1$salt$hash",
        role: "applicant",
        accountStatus: "ACTIVE",
      },
    });
    createdUserIds.push(applicantUser.id);

    const officerUser = await prisma.user.create({
      data: {
        email: `phase04_officer_${uniq}@aicte.gov.in`,
        password_hash: "scrypt$v2$32768$8$1$salt$hash",
        role: "scrutiny_officer",
        regulatoryDesignation: "REGIONAL_DIRECTOR",
        accountStatus: "ACTIVE",
      },
    });
    createdUserIds.push(officerUser.id);

    const inst = await prisma.institution.create({
      data: {
        userId: applicantUser.id,
        name: `Phase 04 Test Institute ${uniq}`,
        trustName: "Test Educational Trust",
        landAreaAcres: 5.5,
      },
    });
    createdInstIds.push(inst.id);

    const applicantActor = {
      userId: applicantUser.id,
      userName: "Institution Applicant",
      userRole: "applicant",
      regulatoryDesignation: null,
      accountStatus: "ACTIVE" as const,
      institutionId: inst.id,
      institutionIds: [inst.id],
      isRegulatoryOfficer: false,
    };

    const officerActor = {
      userId: officerUser.id,
      userName: "Regional Director",
      userRole: "scrutiny_officer",
      regulatoryDesignation: "REGIONAL_DIRECTOR" as const,
      accountStatus: "ACTIVE" as const,
      isRegulatoryOfficer: true,
      jurisdictionScopes: [
        {
          scopeType: "INSTITUTION" as const,
          institutionId: inst.id,
          status: "ACTIVE" as const,
          effectiveFrom: new Date("2025-01-01T00:00:00Z"),
        },
      ],
    };

    const sysAdminActor = {
      userId: `sysadmin-p04-${uniq}`,
      userName: "System Admin",
      userRole: "admin",
      regulatoryDesignation: "SYSTEM_ADMIN" as const,
      accountStatus: "ACTIVE" as const,
      isRegulatoryOfficer: false,
    };

    const fdrOrig = await prisma.fdrInstrument.create({
      data: {
        institutionId: inst.id,
        fdrNumber: `FDR-P04-ORIG-${uniq}`,
        bankName: "State Bank of India",
        branchName: "Chennai Main",
        ifscCode: "SBIN0000800",
        currency: "INR",
        amount: "2500000.50",
        issueDate: new Date("2022-01-01T00:00:00Z"),
        maturityDate: new Date("2026-12-31T00:00:00Z"),
        tenureMonths: 60,
        interestRate: "7.25",
        jointHolderName: "AICTE",
        isLienMarked: true,
      },
    });
    createdFdrIds.push(fdrOrig.id);

    // A. DB CHECK constraints reject negative amount & self-predecessor
    await assert.rejects(async () => {
      await prisma.fdrInstrument.create({
        data: {
          institutionId: inst.id,
          fdrNumber: `FDR-NEG-${uniq}`,
          bankName: "SBI",
          branchName: "Main",
          ifscCode: "SBIN0000800",
          currency: "INR",
          amount: "-100.00",
          issueDate: new Date("2024-01-01T00:00:00Z"),
          maturityDate: new Date("2027-01-01T00:00:00Z"),
          tenureMonths: 36,
          interestRate: "7.00",
          jointHolderName: "AICTE",
        },
      });
    });

    await assert.rejects(async () => {
      await prisma.fdrInstrument.update({
        where: { id: fdrOrig.id },
        data: { predecessorId: fdrOrig.id },
      });
    });

    // B. SYSTEM_ADMIN remains isolated from verification transitions; Verified-register gate blocks VERIFIED while docs / genuine external bank missing
    await assert.rejects(
      async () => {
        await executeVerificationTransition({
          fdrId: fdrOrig.id,
          targetState: "VERIFIED",
          actor: sysAdminActor,
          reason: "Unauthorized SYSTEM_ADMIN verification attempt",
        });
      },
      /SYSTEM_ADMIN/
    );

    await assert.rejects(
      async () => {
        await executeVerificationTransition({
          fdrId: fdrOrig.id,
          targetState: "VERIFIED",
          actor: officerActor,
          reason: "Attempting premature approval",
        });
      },
      VerifiedRegisterPolicyError
    );

    // Direct jump PLEDGED_ACTIVE -> RELEASED blocked
    await assert.rejects(
      async () => {
        await executeAdministrativeTransition({
          fdrId: fdrOrig.id,
          targetState: "RELEASED",
          actor: officerActor,
          reason: "Skipping committee workflow",
        });
      },
      StateTransitionError
    );

    // C. Attach private doc + external bank verification + unresolved risk finding -> blocked until finding resolved
    const doc = await prisma.fdrDocument.create({
      data: {
        fdrId: fdrOrig.id,
        documentType: "FDR_CERTIFICATE_SCAN",
        fileName: "orig.pdf",
        fileUrl: `/api/fdr/${fdrOrig.id}/documents/doc/download`,
        fileSizeBytes: 1024,
        mimeType: "application/pdf",
        storageKey: `fdr_doc_p04_${uniq}`,
        sha256Checksum: "b".repeat(64),
        uploadedByUserId: applicantUser.id,
        uploadedByRole: "applicant",
      },
    });

    await prisma.fdrBankVerificationRequest.create({
      data: {
        fdrId: fdrOrig.id,
        correlationId: `live_corr_${uniq}`,
        providerKey: "NPCI_SFMS_LIVE",
        providerMode: "PRODUCTION_LIVE",
        requestedFdrNumber: fdrOrig.fdrNumber,
        requestedAmount: "2500000.50",
        requestedBankName: fdrOrig.bankName,
        status: "COMPLETED",
        responseOutcome: "EXTERNAL_VERIFIED",
        isLienConfirmed: true,
        disclaimer: "Live confirmation",
        requestedByUserId: officerUser.id,
        requestedByUserRole: "scrutiny_officer",
      },
    });

    const finding = await prisma.fdrRiskFinding.create({
      data: {
        fdrId: fdrOrig.id,
        documentId: doc.id,
        riskCode: "FONT_VARIANCE_TEST",
        severity: "WARNING",
        description: "Baseline review finding",
      },
    });

    // Simultaneous risk finding resolution race: 2 reviewers race -> 1 wins, 1 hits concurrency conflict
    const [race1, race2] = await Promise.all([
      resolveRiskFinding({
        findingId: finding.id,
        fdrId: fdrOrig.id,
        decision: "BANK_CONFIRMED",
        justification: "Confirmed authentic via official SFMS branch verification.",
        officerId: officerUser.id,
        officerName: "Reviewer 1",
        officerRole: "scrutiny_officer",
        actor: officerActor,
        institutionId: inst.id,
        institution: { id: inst.id },
      }),
      resolveRiskFinding({
        findingId: finding.id,
        fdrId: fdrOrig.id,
        decision: "FALSE_POSITIVE",
        justification: "Competing decision from Reviewer 2 on same finding.",
        officerId: officerUser.id,
        officerName: "Reviewer 2",
        officerRole: "scrutiny_officer",
        actor: officerActor,
        institutionId: inst.id,
        institution: { id: inst.id },
      }),
    ]);
    const wins = [race1, race2].filter((r) => r.success).length;
    const losses = [race1, race2].filter((r) => !r.success).length;
    assert.strictEqual(wins, 1);
    assert.strictEqual(losses, 1);

    // Now enter VERIFIED register with idempotency key & check stale optimistic version guard
    const verifyRes = await executeVerificationTransition({
      fdrId: fdrOrig.id,
      targetState: "VERIFIED",
      actor: officerActor,
      reason: "All prerequisites met: private doc, resolved findings, external bank confirmation.",
      idempotencyKey: `idem_ver_${uniq}`,
    });
    assert.strictEqual(verifyRes.instrument?.verificationState, "VERIFIED");

    // Retry with same idempotencyKey replays without duplicate event
    const verifyReplay = await executeVerificationTransition({
      fdrId: fdrOrig.id,
      targetState: "VERIFIED",
      actor: officerActor,
      reason: "Retry idempotent call",
      idempotencyKey: `idem_ver_${uniq}`,
    });
    assert.strictEqual(verifyReplay.idempotentReplay, true);

    // D. Non-overwriting renewal/replacement + idempotency + 1-replacement-only guard
    const renewIdem = `idem_renew_${uniq}`;
    const replacementRes = await executeFdrRenewalReplacement({
      predecessorId: fdrOrig.id,
      newFdrNumber: `FDR-P04-NEW-${uniq}`,
      bankName: "State Bank of India",
      branchName: "Chennai Main",
      ifscCode: "SBIN0000800",
      amount: "2500000.50",
      issueDate: new Date("2026-12-31T00:00:00Z"),
      maturityDate: new Date("2031-12-31T00:00:00Z"),
      tenureMonths: 60,
      interestRate: "7.50",
      jointHolderName: "AICTE",
      actor: officerActor,
      reason: "Statutory 5-year renewal",
      idempotencyKey: renewIdem,
    });
    createdFdrIds.unshift(replacementRes.replacement.id);

    assert.strictEqual(replacementRes.idempotentReplay, false);
    assert.strictEqual(replacementRes.predecessor.fdrNumber, fdrOrig.fdrNumber); // Original untouched!
    assert.strictEqual(replacementRes.predecessor.renewalState, "REPLACED_SUPERSEDED");
    assert.strictEqual(replacementRes.replacement.predecessorId, fdrOrig.id);
    assert.strictEqual(replacementRes.replacement.renewalState, "RENEWED_ACTIVE");

    // Idempotent retry produces no duplicate replacement
    const replacementReplay = await executeFdrRenewalReplacement({
      predecessorId: fdrOrig.id,
      newFdrNumber: `FDR-P04-NEW-${uniq}`,
      bankName: "State Bank of India",
      branchName: "Chennai Main",
      ifscCode: "SBIN0000800",
      amount: "2500000.50",
      issueDate: new Date("2026-12-31T00:00:00Z"),
      maturityDate: new Date("2031-12-31T00:00:00Z"),
      tenureMonths: 60,
      interestRate: "7.50",
      jointHolderName: "AICTE",
      actor: officerActor,
      reason: "Retry renewal",
      idempotencyKey: renewIdem,
    });
    assert.strictEqual(replacementReplay.idempotentReplay, true);
    assert.strictEqual(replacementReplay.replacement.id, replacementRes.replacement.id);

    // Second distinct replacement for same predecessor blocked (1-to-1 invariant)
    await assert.rejects(
      async () => {
        await executeFdrRenewalReplacement({
          predecessorId: fdrOrig.id,
          newFdrNumber: `FDR-P04-DUP-${uniq}`,
          bankName: "SBI",
          branchName: "Main",
          ifscCode: "SBIN0000800",
          amount: "2500000.50",
          issueDate: new Date("2026-12-31T00:00:00Z"),
          maturityDate: new Date("2031-12-31T00:00:00Z"),
          tenureMonths: 60,
          interestRate: "7.50",
          jointHolderName: "AICTE",
          actor: officerActor,
          reason: "Duplicate replacement attempt",
        });
      },
      LineageIntegrityError
    );

    // E. Idempotent release creation (by applicant) + concurrent scrutiny transition race (by distinct officer)
    const relCreate = await createReleaseRequestAtomic({
      fdrId: replacementRes.replacement.id,
      requestedAmount: "2500000.50",
      statutoryTenureCompleted: true,
      nocIssued: true,
      actor: applicantActor,
      idempotencyKey: `idem_rel_${uniq}`,
    });
    assert.strictEqual(relCreate.idempotentReplay, false);
    const relReplay = await createReleaseRequestAtomic({
      fdrId: replacementRes.replacement.id,
      requestedAmount: "2500000.50",
      statutoryTenureCompleted: true,
      nocIssued: true,
      actor: applicantActor,
      idempotencyKey: `idem_rel_${uniq}`,
    });
    assert.strictEqual(relReplay.idempotentReplay, true);

    const [t1, t2] = await Promise.allSettled([
      transitionReleaseRequest({
        requestId: relCreate.releaseRequest.id,
        newStatus: "UNDER_SCRUTINY",
        actor: officerActor,
        remarks: "Reviewer A starts scrutiny",
      }),
      transitionReleaseRequest({
        requestId: relCreate.releaseRequest.id,
        newStatus: "UNDER_SCRUTINY",
        actor: officerActor,
        remarks: "Reviewer B races on same release petition",
      }),
    ]);
    assert.strictEqual([t1, t2].filter((r) => r.status === "fulfilled").length, 1);
    const rejected = [t1, t2].find((r) => r.status === "rejected") as PromiseRejectedResult;
    assert.ok(rejected.reason instanceof ConcurrencyConflictError);

    // F. Verify persisted audit chain on these test FDRs is intact
    const auditRows = await prisma.fdrAuditLog.findMany({
      where: { fdrId: { in: [fdrOrig.id, replacementRes.replacement.id] } },
      orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    });
    assert.ok(auditRows.length >= 3);
    const chainCheck = verifyAuditHashChain(auditRows);
    assert.strictEqual(chainCheck.intact, true);

    // G. Verify pure-TS SHA-256 matches Node crypto SHA-256 bit-for-bit including UTF-8 INR symbol
    const hashParams = {
      previousHash: "GENESIS",
      fdrId: fdrOrig.id,
      institutionId: fdrOrig.institutionId,
      actorId: officerActor.userId,
      action: "TEST_SHA256_PARITY",
      entityType: "FDR_INSTRUMENT",
      entityId: fdrOrig.id,
      correlationId: "corr-utf8-check",
      reason: "Principal ₹25,00,000.50 verified",
      beforeStateJson: '{"state":"PENDING"}',
      afterStateJson: '{"state":"VERIFIED"}',
      detailsJson: null,
      createdAtIso: "2026-12-07T12:00:00.000Z",
    };
    const expectedCanonical = JSON.stringify({
      previousHash: hashParams.previousHash,
      fdrId: hashParams.fdrId,
      institutionId: hashParams.institutionId,
      actorId: hashParams.actorId,
      action: hashParams.action,
      entityType: hashParams.entityType,
      entityId: hashParams.entityId,
      correlationId: hashParams.correlationId,
      reason: hashParams.reason,
      beforeStateJson: hashParams.beforeStateJson,
      afterStateJson: hashParams.afterStateJson,
      detailsJson: hashParams.detailsJson,
      createdAtIso: hashParams.createdAtIso,
    });
    const nodeSha256 = crypto.createHash("sha256").update(expectedCanonical).digest("hex");
    assert.strictEqual(computeAuditEntryHash(hashParams), nodeSha256);
  });
});
