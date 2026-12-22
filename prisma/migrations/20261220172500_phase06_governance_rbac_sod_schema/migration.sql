-- Priority 1.5B.2 / Phase 06: Additive Institutional Governance, Membership, Jurisdiction & SoD Schema
-- Authoring-only additive migration preserving all 16 historical migrations and existing data.
-- References:
--   - docs/release/FDR_GUARDIAN_AI_PRIORITY_1_5B_1_1_FINAL_GOVERNANCE_SPEC.md
--   - docs/audits/FDR_GUARDIAN_AI_PRIORITY_1_5B_1_2_FINAL_SECURITY_INVARIANT_REVIEW.md
--   - docs/release/FDR_GUARDIAN_AI_PRIORITY_1_5B_1_3_LOCAL_DB_PREFLIGHT.md

-- =========================================================================
-- 1. ADDITIVE ENUMS (8 NEW ENUMS ALONGSIDE 8 EXISTING ENUMS = 16 TOTAL)
-- =========================================================================

CREATE TYPE "UserAccountStatus" AS ENUM ('ACTIVE', 'SUSPENDED', 'LOCKED');

CREATE TYPE "RegulatoryDesignation" AS ENUM (
  'SYSTEM_ADMIN',
  'SCRUTINY_OFFICER',
  'REGIONAL_DIRECTOR',
  'CENTRAL_AUDIT_INSPECTOR',
  'FINANCE_BANK_LIAISON',
  'ASSIGNED_REVIEWER',
  'EVC_FIELD_INSPECTOR'
);

CREATE TYPE "InstitutionMembershipRole" AS ENUM (
  'INSTITUTIONAL_APPLICANT',
  'INSTITUTION_ADMIN',
  'INSTITUTION_NODAL_OFFICER',
  'INSTITUTION_PRINCIPAL',
  'INSTITUTION_FINANCE_OFFICER'
);

CREATE TYPE "MembershipStatus" AS ENUM ('PENDING', 'ACTIVE', 'SUSPENDED', 'REVOKED');

CREATE TYPE "RegulatoryScopeType" AS ENUM ('GLOBAL', 'REGION', 'STATE', 'DISTRICT', 'INSTITUTION');

CREATE TYPE "InstitutionType" AS ENUM (
  'ENGINEERING_TECHNOLOGY',
  'MANAGEMENT',
  'PHARMACY',
  'ARCHITECTURE',
  'APPLIED_ARTS',
  'POLYTECHNIC',
  'UNIVERSITY_DEPARTMENT',
  'OTHER_TECHNICAL'
);

CREATE TYPE "InstitutionVerificationStatus" AS ENUM (
  'DRAFT',
  'PENDING_VERIFICATION',
  'VERIFIED',
  'DEFICIENT',
  'SUSPENDED',
  'DEREGISTERED'
);

CREATE TYPE "InstitutionRegistrationProvenance" AS ENUM (
  'APPLICANT_ONBOARDING',
  'REGULATORY_BACKFILL',
  'ADMIN_PROVISIONED',
  'LEGACY_MIGRATED'
);

-- =========================================================================
-- 2. ADDITIVE COLUMNS ON EXISTING TABLES (NULLABLE / DEFAULTED FOR EXPAND SAFETY)
-- =========================================================================

-- 2a. User governance attributes (preserving existing coarse Role enum values)
ALTER TABLE "users"
  ADD COLUMN "displayName" TEXT,
  ADD COLUMN "accountStatus" "UserAccountStatus" NOT NULL DEFAULT 'ACTIVE',
  ADD COLUMN "regulatoryDesignation" "RegulatoryDesignation";

-- 2b. Institution statutory identity, regional taxonomy & verification provenance
ALTER TABLE "institutions"
  ADD COLUMN "institutionType" "InstitutionType" NOT NULL DEFAULT 'OTHER_TECHNICAL',
  ADD COLUMN "aictePermanentId" TEXT,
  ADD COLUMN "aisheCode" TEXT,
  ADD COLUMN "trustRegistrationNo" TEXT,
  ADD COLUMN "regionCode" TEXT,
  ADD COLUMN "state" TEXT,
  ADD COLUMN "district" TEXT,
  ADD COLUMN "addressLine" TEXT,
  ADD COLUMN "pincode" TEXT,
  ADD COLUMN "registeredEmail" TEXT,
  ADD COLUMN "registeredPhone" TEXT,
  ADD COLUMN "verificationStatus" "InstitutionVerificationStatus" NOT NULL DEFAULT 'PENDING_VERIFICATION',
  ADD COLUMN "registrationProvenance" "InstitutionRegistrationProvenance" NOT NULL DEFAULT 'APPLICANT_ONBOARDING',
  ADD COLUMN "verifiedAt" TIMESTAMP(3),
  ADD COLUMN "verifiedByUserId" TEXT,
  ADD COLUMN "suspendedAt" TIMESTAMP(3),
  ADD COLUMN "suspensionReason" TEXT,
  ADD COLUMN "version" INTEGER NOT NULL DEFAULT 1;

-- 2c. Durable FDR creator provenance (nullable only for historical legacy records)
ALTER TABLE "fdr_instruments"
  ADD COLUMN "createdByUserId" TEXT;

-- 2d. Durable release-request governance version marker, stage actor provenance & timestamps
ALTER TABLE "fdr_release_requests"
  ADD COLUMN "governanceVersion" INTEGER NOT NULL DEFAULT 2,
  ADD COLUMN "submittedByUserId" TEXT,
  ADD COLUMN "scrutinizedByUserId" TEXT,
  ADD COLUMN "scrutinizedAt" TIMESTAMP(3),
  ADD COLUMN "approvedByUserId" TEXT,
  ADD COLUMN "approvedAt" TIMESTAMP(3),
  ADD COLUMN "rejectedByUserId" TEXT,
  ADD COLUMN "rejectedAt" TIMESTAMP(3),
  ADD COLUMN "disbursedByUserId" TEXT,
  ADD COLUMN "disbursedAt" TIMESTAMP(3);

-- 2e. Durable assignment reviewer user FK & session designation snapshot
ALTER TABLE "fdr_assignments"
  ADD COLUMN "reviewerUserId" TEXT;

ALTER TABLE "auth_sessions"
  ADD COLUMN "designationSnapshot" TEXT;

-- =========================================================================
-- 3. NEW GOVERNANCE TABLES (MEMBERSHIPS & JURISDICTION SCOPES)
-- =========================================================================

-- Note: membershipRole carries NO SQL DEFAULT so every invite/backfill must assign a least-privilege role explicitly.
CREATE TABLE "user_institution_memberships" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "institutionId" TEXT NOT NULL,
  "membershipRole" "InstitutionMembershipRole" NOT NULL,
  "status" "MembershipStatus" NOT NULL DEFAULT 'PENDING',
  "isPrimary" BOOLEAN NOT NULL DEFAULT false,
  "effectiveFrom" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "effectiveTo" TIMESTAMP(3),
  "invitedByUserId" TEXT,
  "approvedByUserId" TEXT,
  "approvedAt" TIMESTAMP(3),
  "revokedByUserId" TEXT,
  "revokedAt" TIMESTAMP(3),
  "statusReason" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,

  CONSTRAINT "user_institution_memberships_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "regulatory_jurisdiction_scopes" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "scopeType" "RegulatoryScopeType" NOT NULL,
  "regionCode" TEXT,
  "state" TEXT,
  "district" TEXT,
  "institutionId" TEXT,
  "status" "MembershipStatus" NOT NULL DEFAULT 'ACTIVE',
  "grantedByUserId" TEXT,
  "grantReason" TEXT,
  "effectiveFrom" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "effectiveTo" TIMESTAMP(3),
  "revokedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,

  CONSTRAINT "regulatory_jurisdiction_scopes_pkey" PRIMARY KEY ("id")
);

-- =========================================================================
-- 4. DETERMINISTIC CONSERVATIVE BACKFILL (EXECUTED BEFORE CHECK CONSTRAINTS)
-- =========================================================================

-- 4a. Deterministic user designation backfill (zero fabricated roles; applicants stay NULL)
UPDATE "users"
SET "regulatoryDesignation" = CASE "role"
  WHEN 'admin'::"Role" THEN 'SYSTEM_ADMIN'::"RegulatoryDesignation"
  WHEN 'scrutiny_officer'::"Role" THEN 'SCRUTINY_OFFICER'::"RegulatoryDesignation"
  WHEN 'evc_inspector'::"Role" THEN 'EVC_FIELD_INSPECTOR'::"RegulatoryDesignation"
  ELSE NULL
END
WHERE "regulatoryDesignation" IS NULL;

-- 4b. Sync active session designationSnapshot so active DB sessions stay consistent
UPDATE "auth_sessions" s
SET "designationSnapshot" = u."regulatoryDesignation"::text
FROM "users" u
WHERE s."userId" = u."id"
  AND s."revokedAt" IS NULL
  AND s."designationSnapshot" IS NULL
  AND u."regulatoryDesignation" IS NOT NULL;

-- 4c. Conservative legacy institution backfill (never auto-promote unverified legacy rows to VERIFIED)
UPDATE "institutions"
SET
  "registrationProvenance" = 'LEGACY_MIGRATED'::"InstitutionRegistrationProvenance",
  "verificationStatus" = 'PENDING_VERIFICATION'::"InstitutionVerificationStatus",
  "verifiedAt" = NULL,
  "verifiedByUserId" = NULL
WHERE "registrationProvenance" <> 'LEGACY_MIGRATED'::"InstitutionRegistrationProvenance"
   OR "verificationStatus" <> 'PENDING_VERIFICATION'::"InstitutionVerificationStatus";

-- 4d. Deterministic institutional ownership membership backfill (oldest institution per owner -> isPrimary = true)
INSERT INTO "user_institution_memberships" (
  "id",
  "userId",
  "institutionId",
  "membershipRole",
  "status",
  "isPrimary",
  "effectiveFrom",
  "approvedAt",
  "statusReason",
  "createdAt",
  "updatedAt"
)
SELECT
  gen_random_uuid()::text,
  ranked."userId",
  ranked."institutionId",
  'INSTITUTIONAL_APPLICANT'::"InstitutionMembershipRole",
  'ACTIVE'::"MembershipStatus",
  (ranked."inst_rank" = 1),
  COALESCE(ranked."createdAt", CURRENT_TIMESTAMP),
  CURRENT_TIMESTAMP,
  'LEGACY_INSTITUTION_OWNER_BACKFILL',
  CURRENT_TIMESTAMP,
  CURRENT_TIMESTAMP
FROM (
  SELECT
    i."id" AS "institutionId",
    i."userId" AS "userId",
    i."createdAt" AS "createdAt",
    ROW_NUMBER() OVER (PARTITION BY i."userId" ORDER BY i."createdAt" ASC, i."id" ASC) AS "inst_rank"
  FROM "institutions" i
  INNER JOIN "users" u ON u."id" = i."userId"
) ranked
WHERE NOT EXISTS (
  SELECT 1
  FROM "user_institution_memberships" m
  WHERE m."userId" = ranked."userId"
    AND m."institutionId" = ranked."institutionId"
    AND m."status" IN ('PENDING', 'ACTIVE', 'SUSPENDED')
);

-- 4e. Exact primary-key reviewer resolution only (never fabricate from display names or legacy test IDs)
UPDATE "fdr_assignments" a
SET "reviewerUserId" = u."id"
FROM "users" u
WHERE a."reviewerUserId" IS NULL
  AND a."reviewerId" = u."id";

-- 4f. Jurisdiction backfill policy: ZERO rows inserted automatically into regulatory_jurisdiction_scopes.
-- Pre-existing scrutiny_officer and evc_inspector accounts fail closed (empty scope) until explicitly scoped by SYSTEM_ADMIN.

-- 4g. Historical release-request compatibility backfill (BEFORE trigger & CHECK constraints).
-- Marks all pre-existing pre-1.5B.2 release rows as governanceVersion = 1 without fabricating missing actor IDs.
-- Post-migration INSERTs are strictly restricted to governanceVersion = 2 by trigger + CHECK.
UPDATE "fdr_release_requests"
SET "governanceVersion" = 1
WHERE "governanceVersion" <> 1;

-- =========================================================================
-- 5. INDEXES & PARTIAL UNIQUE CONSTRAINTS
-- =========================================================================

-- Users
CREATE INDEX "users_role_regulatoryDesignation_idx" ON "users"("role", "regulatoryDesignation");
CREATE INDEX "users_accountStatus_idx" ON "users"("accountStatus");

-- Institutions + non-null statutory identifier uniqueness
CREATE INDEX "institutions_verificationStatus_idx" ON "institutions"("verificationStatus");
CREATE INDEX "institutions_state_district_idx" ON "institutions"("state", "district");
CREATE INDEX "institutions_regionCode_idx" ON "institutions"("regionCode");
CREATE INDEX "institutions_verifiedByUserId_idx" ON "institutions"("verifiedByUserId");
CREATE UNIQUE INDEX "institutions_aictePermanentId_unique_idx"
  ON "institutions"("aictePermanentId")
  WHERE "aictePermanentId" IS NOT NULL;
CREATE UNIQUE INDEX "institutions_aisheCode_unique_idx"
  ON "institutions"("aisheCode")
  WHERE "aisheCode" IS NOT NULL;

-- Historical memberships: preserve REVOKED stints while blocking multiple open stints or multiple primary ACTIVE rows.
-- Note: PostgreSQL partial index predicates require IMMUTABLE expressions; runtime auth must additionally check
-- "status" = 'ACTIVE' AND "effectiveFrom" <= NOW() AND ("effectiveTo" IS NULL OR "effectiveTo" > NOW()) for expired ACTIVE rows.
CREATE INDEX "user_institution_memberships_userId_status_idx" ON "user_institution_memberships"("userId", "status");
CREATE INDEX "user_institution_memberships_institutionId_status_idx" ON "user_institution_memberships"("institutionId", "status");
CREATE INDEX "user_institution_memberships_invitedByUserId_idx" ON "user_institution_memberships"("invitedByUserId");
CREATE INDEX "user_institution_memberships_approvedByUserId_idx" ON "user_institution_memberships"("approvedByUserId");
CREATE INDEX "user_institution_memberships_revokedByUserId_idx" ON "user_institution_memberships"("revokedByUserId");
CREATE UNIQUE INDEX "user_institution_memberships_open_stint_unique_idx"
  ON "user_institution_memberships"("userId", "institutionId")
  WHERE "status" IN ('PENDING', 'ACTIVE', 'SUSPENDED');
CREATE UNIQUE INDEX "user_institution_memberships_primary_active_unique_idx"
  ON "user_institution_memberships"("userId")
  WHERE "isPrimary" = true AND "status" = 'ACTIVE';

-- Regulatory jurisdiction scopes
CREATE INDEX "regulatory_jurisdiction_scopes_userId_status_idx" ON "regulatory_jurisdiction_scopes"("userId", "status");
CREATE INDEX "regulatory_jurisdiction_scopes_scopeType_regionCode_state_idx" ON "regulatory_jurisdiction_scopes"("scopeType", "regionCode", "state");
CREATE INDEX "regulatory_jurisdiction_scopes_institutionId_idx" ON "regulatory_jurisdiction_scopes"("institutionId");
CREATE INDEX "regulatory_jurisdiction_scopes_grantedByUserId_idx" ON "regulatory_jurisdiction_scopes"("grantedByUserId");
CREATE INDEX "regulatory_jurisdiction_scopes_effectiveTo_idx" ON "regulatory_jurisdiction_scopes"("effectiveTo");
CREATE UNIQUE INDEX "regulatory_jurisdiction_scopes_active_global_unique_idx"
  ON "regulatory_jurisdiction_scopes"("userId")
  WHERE "scopeType" = 'GLOBAL' AND "status" = 'ACTIVE';

-- FDR creator, renewal replacement, release actor & assignment provenance indexes
CREATE INDEX "fdr_instruments_createdByUserId_idx" ON "fdr_instruments"("createdByUserId");
CREATE INDEX "fdr_assignments_reviewerUserId_idx" ON "fdr_assignments"("reviewerUserId");

CREATE INDEX "fdr_renewal_requests_replacementFdrId_idx" ON "fdr_renewal_requests"("replacementFdrId");
CREATE UNIQUE INDEX "fdr_renewal_requests_replacementFdrId_unique_idx"
  ON "fdr_renewal_requests"("replacementFdrId")
  WHERE "replacementFdrId" IS NOT NULL;

CREATE INDEX "fdr_release_requests_governanceVersion_idx" ON "fdr_release_requests"("governanceVersion");
CREATE INDEX "fdr_release_requests_submittedByUserId_idx" ON "fdr_release_requests"("submittedByUserId");
CREATE INDEX "fdr_release_requests_scrutinizedByUserId_idx" ON "fdr_release_requests"("scrutinizedByUserId");
CREATE INDEX "fdr_release_requests_approvedByUserId_idx" ON "fdr_release_requests"("approvedByUserId");
CREATE INDEX "fdr_release_requests_rejectedByUserId_idx" ON "fdr_release_requests"("rejectedByUserId");
CREATE INDEX "fdr_release_requests_disbursedByUserId_idx" ON "fdr_release_requests"("disbursedByUserId");

-- =========================================================================
-- 6. FOREIGN KEYS (ON DELETE RESTRICT FOR ALL ACCOUNTABLE GOVERNANCE ACTORS & RENEWAL LINEAGE)
-- =========================================================================

ALTER TABLE "institutions"
  ADD CONSTRAINT "institutions_verifiedByUserId_fkey"
  FOREIGN KEY ("verifiedByUserId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "user_institution_memberships"
  ADD CONSTRAINT "user_institution_memberships_userId_fkey"
  FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "user_institution_memberships_institutionId_fkey"
  FOREIGN KEY ("institutionId") REFERENCES "institutions"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  ADD CONSTRAINT "user_institution_memberships_invitedByUserId_fkey"
  FOREIGN KEY ("invitedByUserId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "user_institution_memberships_approvedByUserId_fkey"
  FOREIGN KEY ("approvedByUserId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "user_institution_memberships_revokedByUserId_fkey"
  FOREIGN KEY ("revokedByUserId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "regulatory_jurisdiction_scopes"
  ADD CONSTRAINT "regulatory_jurisdiction_scopes_userId_fkey"
  FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "regulatory_jurisdiction_scopes_institutionId_fkey"
  FOREIGN KEY ("institutionId") REFERENCES "institutions"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  ADD CONSTRAINT "regulatory_jurisdiction_scopes_grantedByUserId_fkey"
  FOREIGN KEY ("grantedByUserId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "fdr_instruments"
  ADD CONSTRAINT "fdr_instruments_createdByUserId_fkey"
  FOREIGN KEY ("createdByUserId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "fdr_assignments"
  ADD CONSTRAINT "fdr_assignments_reviewerUserId_fkey"
  FOREIGN KEY ("reviewerUserId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "fdr_renewal_requests"
  ADD CONSTRAINT "fdr_renewal_requests_replacementFdrId_fkey"
  FOREIGN KEY ("replacementFdrId") REFERENCES "fdr_instruments"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "fdr_release_requests"
  ADD CONSTRAINT "fdr_release_requests_submittedByUserId_fkey"
  FOREIGN KEY ("submittedByUserId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "fdr_release_requests_scrutinizedByUserId_fkey"
  FOREIGN KEY ("scrutinizedByUserId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "fdr_release_requests_approvedByUserId_fkey"
  FOREIGN KEY ("approvedByUserId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "fdr_release_requests_rejectedByUserId_fkey"
  FOREIGN KEY ("rejectedByUserId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "fdr_release_requests_disbursedByUserId_fkey"
  FOREIGN KEY ("disbursedByUserId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- =========================================================================
-- 7. STRICTLY TWO-VALUED POSTGRESQL CHECK CONSTRAINTS (NO SQL 3VL UNKNOWN LOOPHOLES)
-- =========================================================================

-- 7a. User role <-> regulatoryDesignation invariant: explicit IS NOT NULL checks eliminate SQL 3VL UNKNOWN evaluation
ALTER TABLE "users"
  ADD CONSTRAINT "users_role_designation_consistency_chk" CHECK (
    "role" IS NOT NULL AND (
      (
        "role" = 'applicant'::"Role"
        AND "regulatoryDesignation" IS NULL
      )
      OR (
        "role" = 'admin'::"Role"
        AND "regulatoryDesignation" IS NOT NULL
        AND "regulatoryDesignation" = 'SYSTEM_ADMIN'::"RegulatoryDesignation"
      )
      OR (
        "role" = 'evc_inspector'::"Role"
        AND "regulatoryDesignation" IS NOT NULL
        AND "regulatoryDesignation" = 'EVC_FIELD_INSPECTOR'::"RegulatoryDesignation"
      )
      OR (
        "role" = 'scrutiny_officer'::"Role"
        AND "regulatoryDesignation" IS NOT NULL
        AND "regulatoryDesignation" IN (
          'SCRUTINY_OFFICER'::"RegulatoryDesignation",
          'REGIONAL_DIRECTOR'::"RegulatoryDesignation",
          'CENTRAL_AUDIT_INSPECTOR'::"RegulatoryDesignation",
          'FINANCE_BANK_LIAISON'::"RegulatoryDesignation",
          'ASSIGNED_REVIEWER'::"RegulatoryDesignation"
        )
      )
    )
  );

-- 7b. Institution non-empty identifiers and lifecycle provenance checks
ALTER TABLE "institutions"
  ADD CONSTRAINT "institutions_aictePermanentId_nonempty_chk" CHECK (
    "aictePermanentId" IS NULL OR btrim("aictePermanentId") <> ''
  ),
  ADD CONSTRAINT "institutions_aisheCode_nonempty_chk" CHECK (
    "aisheCode" IS NULL OR btrim("aisheCode") <> ''
  ),
  ADD CONSTRAINT "institutions_verified_provenance_chk" CHECK (
    "verificationStatus" <> 'VERIFIED'::"InstitutionVerificationStatus"
    OR ("verifiedAt" IS NOT NULL AND "verifiedByUserId" IS NOT NULL)
  ),
  ADD CONSTRAINT "institutions_suspended_reason_chk" CHECK (
    "verificationStatus" <> 'SUSPENDED'::"InstitutionVerificationStatus"
    OR ("suspendedAt" IS NOT NULL AND "suspensionReason" IS NOT NULL AND btrim("suspensionReason") <> '')
  );

-- 7c. Membership date window, primary-active invariant, and actor/timestamp pairing
ALTER TABLE "user_institution_memberships"
  ADD CONSTRAINT "user_institution_memberships_effective_window_chk" CHECK (
    "effectiveTo" IS NULL OR "effectiveTo" > "effectiveFrom"
  ),
  ADD CONSTRAINT "user_institution_memberships_primary_active_chk" CHECK (
    "isPrimary" = false OR "status" = 'ACTIVE'::"MembershipStatus"
  ),
  ADD CONSTRAINT "user_institution_memberships_actor_timestamps_chk" CHECK (
    ("approvedByUserId" IS NULL OR "approvedAt" IS NOT NULL)
    AND (("revokedByUserId" IS NULL) = ("revokedAt" IS NULL))
    AND ("status" <> 'REVOKED'::"MembershipStatus" OR "revokedAt" IS NOT NULL)
  );

-- 7d. Jurisdiction completeness, mutual exclusivity, non-empty trimming, effective window & non-self-grant check
ALTER TABLE "regulatory_jurisdiction_scopes"
  ADD CONSTRAINT "regulatory_jurisdiction_scopes_effective_window_chk" CHECK (
    "effectiveTo" IS NULL OR "effectiveTo" > "effectiveFrom"
  ),
  ADD CONSTRAINT "regulatory_jurisdiction_scopes_completeness_chk" CHECK (
    "scopeType" IS NOT NULL AND (
      (
        "scopeType" = 'GLOBAL'::"RegulatoryScopeType"
        AND "regionCode" IS NULL
        AND "state" IS NULL
        AND "district" IS NULL
        AND "institutionId" IS NULL
      )
      OR (
        "scopeType" = 'REGION'::"RegulatoryScopeType"
        AND "regionCode" IS NOT NULL
        AND btrim("regionCode") <> ''
        AND "state" IS NULL
        AND "district" IS NULL
        AND "institutionId" IS NULL
      )
      OR (
        "scopeType" = 'STATE'::"RegulatoryScopeType"
        AND "regionCode" IS NULL
        AND "state" IS NOT NULL
        AND btrim("state") <> ''
        AND "district" IS NULL
        AND "institutionId" IS NULL
      )
      OR (
        "scopeType" = 'DISTRICT'::"RegulatoryScopeType"
        AND "regionCode" IS NULL
        AND "state" IS NOT NULL
        AND btrim("state") <> ''
        AND "district" IS NOT NULL
        AND btrim("district") <> ''
        AND "institutionId" IS NULL
      )
      OR (
        "scopeType" = 'INSTITUTION'::"RegulatoryScopeType"
        AND "institutionId" IS NOT NULL
        AND "regionCode" IS NULL
        AND "state" IS NULL
        AND "district" IS NULL
      )
    )
  ),
  ADD CONSTRAINT "regulatory_jurisdiction_scopes_grantor_not_self_chk" CHECK (
    "grantedByUserId" IS NULL OR "grantedByUserId" <> "userId"
  );

-- 7e. Renewal self-replacement guard (N-hop cycle checks remain transactionally enforced via assertNoReplacementCycle)
ALTER TABLE "fdr_renewal_requests"
  ADD CONSTRAINT "fdr_renewal_requests_no_self_replacement_chk" CHECK (
    "replacementFdrId" IS NULL OR "replacementFdrId" <> "fdrId"
  );

-- 7f. Hardened release governance, SoD & strictly two-valued stage/actor/timestamp invariants
-- Note:
--   - Committee exception overrides are disabled because quorum governance is unapproved;
--     therefore all governanceVersion = 2 release requests prohibit scrutinizer = approver.
--   - Scrutinizer = Rejector is permitted when scrutiny officer rejects a dossier at UNDER_SCRUTINY.
--   - Submitter is prohibited from overlapping ANY decision/scrutiny/rejection/disbursement actor column.
--   - governanceVersion = 1 rows (pre-migration legacy backfill) retain historical values at rest without
--     inventing missing actors, while trigger section 8 blocks forging governanceVersion = 1 on INSERT,
--     downgrading 2 -> 1 on UPDATE, introducing scrutinizedByUserId = approvedByUserId on forward updates,
--     or executing new transitions (including APPROVED -> DISBURSED) relying on pre-existing equality.
ALTER TABLE "fdr_release_requests"
  ADD CONSTRAINT "fdr_release_requests_governance_version_chk" CHECK (
    "governanceVersion" IS NOT NULL AND "governanceVersion" IN (1, 2)
  ),
  ADD CONSTRAINT "fdr_release_requests_sod_submitter_distinct_chk" CHECK (
    ("submittedByUserId" IS NULL OR "scrutinizedByUserId" IS NULL OR "submittedByUserId" <> "scrutinizedByUserId")
    AND ("submittedByUserId" IS NULL OR "approvedByUserId" IS NULL OR "submittedByUserId" <> "approvedByUserId")
    AND ("submittedByUserId" IS NULL OR "rejectedByUserId" IS NULL OR "submittedByUserId" <> "rejectedByUserId")
    AND ("submittedByUserId" IS NULL OR "disbursedByUserId" IS NULL OR "submittedByUserId" <> "disbursedByUserId")
  ),
  ADD CONSTRAINT "fdr_release_requests_sod_scrutinizer_approver_chk" CHECK (
    "governanceVersion" IS NOT NULL AND (
      "governanceVersion" = 1
      OR "scrutinizedByUserId" IS NULL
      OR "approvedByUserId" IS NULL
      OR "scrutinizedByUserId" <> "approvedByUserId"
    )
  ),
  ADD CONSTRAINT "fdr_release_requests_sod_scrutinizer_disburser_chk" CHECK (
    ("scrutinizedByUserId" IS NULL OR "disbursedByUserId" IS NULL OR "scrutinizedByUserId" <> "disbursedByUserId")
  ),
  ADD CONSTRAINT "fdr_release_requests_sod_approver_disburser_chk" CHECK (
    ("approvedByUserId" IS NULL OR "disbursedByUserId" IS NULL OR "approvedByUserId" <> "disbursedByUserId")
  ),
  ADD CONSTRAINT "fdr_release_requests_actor_timestamp_pair_chk" CHECK (
    (("scrutinizedByUserId" IS NULL) = ("scrutinizedAt" IS NULL))
    AND (("approvedByUserId" IS NULL) = ("approvedAt" IS NULL))
    AND (("rejectedByUserId" IS NULL) = ("rejectedAt" IS NULL))
    AND (("disbursedByUserId" IS NULL) = ("disbursedAt" IS NULL))
  ),
  ADD CONSTRAINT "fdr_release_requests_stage_actor_consistency_chk" CHECK (
    "status" IS NOT NULL
    AND "governanceVersion" IS NOT NULL
    AND "submissionDate" IS NOT NULL
    AND (
      (
        "governanceVersion" = 2
        AND "submittedByUserId" IS NOT NULL
        AND (
          (
            "status" = 'SUBMITTED'::"ReleaseRequestStatus"
            AND "scrutinizedByUserId" IS NULL AND "scrutinizedAt" IS NULL
            AND "approvedByUserId" IS NULL AND "approvedAt" IS NULL
            AND "rejectedByUserId" IS NULL AND "rejectedAt" IS NULL
            AND "disbursedByUserId" IS NULL AND "disbursedAt" IS NULL
          )
          OR (
            "status" IN ('UNDER_SCRUTINY'::"ReleaseRequestStatus", 'COMMITTEE_REVIEW'::"ReleaseRequestStatus")
            AND "scrutinizedByUserId" IS NOT NULL AND "scrutinizedAt" IS NOT NULL
            AND "approvedByUserId" IS NULL AND "approvedAt" IS NULL
            AND "rejectedByUserId" IS NULL AND "rejectedAt" IS NULL
            AND "disbursedByUserId" IS NULL AND "disbursedAt" IS NULL
          )
          OR (
            "status" = 'APPROVED'::"ReleaseRequestStatus"
            AND "scrutinizedByUserId" IS NOT NULL AND "scrutinizedAt" IS NOT NULL
            AND "approvedByUserId" IS NOT NULL AND "approvedAt" IS NOT NULL
            AND "rejectedByUserId" IS NULL AND "rejectedAt" IS NULL
            AND "disbursedByUserId" IS NULL AND "disbursedAt" IS NULL
          )
          OR (
            "status" = 'REJECTED'::"ReleaseRequestStatus"
            AND "rejectedByUserId" IS NOT NULL AND "rejectedAt" IS NOT NULL
            AND "approvedByUserId" IS NULL AND "approvedAt" IS NULL
            AND "disbursedByUserId" IS NULL AND "disbursedAt" IS NULL
          )
          OR (
            "status" = 'DISBURSED'::"ReleaseRequestStatus"
            AND "scrutinizedByUserId" IS NOT NULL AND "scrutinizedAt" IS NOT NULL
            AND "approvedByUserId" IS NOT NULL AND "approvedAt" IS NOT NULL
            AND "disbursedByUserId" IS NOT NULL AND "disbursedAt" IS NOT NULL
            AND "rejectedByUserId" IS NULL AND "rejectedAt" IS NULL
          )
        )
      )
      OR (
        "governanceVersion" = 1
        AND (
          (
            "status" = 'SUBMITTED'::"ReleaseRequestStatus"
            AND "scrutinizedByUserId" IS NULL AND "scrutinizedAt" IS NULL
            AND "approvedByUserId" IS NULL AND "approvedAt" IS NULL
            AND "rejectedByUserId" IS NULL AND "rejectedAt" IS NULL
            AND "disbursedByUserId" IS NULL AND "disbursedAt" IS NULL
          )
          OR (
            "status" IN ('UNDER_SCRUTINY'::"ReleaseRequestStatus", 'COMMITTEE_REVIEW'::"ReleaseRequestStatus")
            AND "approvedByUserId" IS NULL AND "approvedAt" IS NULL
            AND "rejectedByUserId" IS NULL AND "rejectedAt" IS NULL
            AND "disbursedByUserId" IS NULL AND "disbursedAt" IS NULL
          )
          OR (
            "status" = 'APPROVED'::"ReleaseRequestStatus"
            AND "rejectedByUserId" IS NULL AND "rejectedAt" IS NULL
            AND "disbursedByUserId" IS NULL AND "disbursedAt" IS NULL
          )
          OR (
            "status" = 'REJECTED'::"ReleaseRequestStatus"
            AND "approvedByUserId" IS NULL AND "approvedAt" IS NULL
            AND "disbursedByUserId" IS NULL AND "disbursedAt" IS NULL
          )
          OR (
            "status" = 'DISBURSED'::"ReleaseRequestStatus"
            AND "rejectedByUserId" IS NULL AND "rejectedAt" IS NULL
          )
        )
      )
    )
    AND ("approvedAt" IS NULL OR ("scrutinizedAt" IS NULL AND "governanceVersion" = 1) OR ("scrutinizedAt" IS NOT NULL AND "approvedAt" >= "scrutinizedAt"))
    AND ("rejectedAt" IS NULL OR "scrutinizedAt" IS NULL OR "rejectedAt" >= "scrutinizedAt")
    AND ("disbursedAt" IS NULL OR ("approvedAt" IS NULL AND "governanceVersion" = 1) OR ("approvedAt" IS NOT NULL AND "disbursedAt" >= "approvedAt"))
  );

-- =========================================================================
-- 8. ANTI-BYPASS RELEASE GOVERNANCE TRIGGER (BLOCKS SPOOFING & MUTATION)
-- =========================================================================

CREATE OR REPLACE FUNCTION "fdr_release_requests_enforce_governance_write"()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  -- Block inserting rows claiming legacy unattributed governanceVersion = 1
  IF TG_OP = 'INSERT' THEN
    IF NEW."governanceVersion" IS DISTINCT FROM 2 THEN
      RAISE EXCEPTION 'Release governance violation: new release requests must use governanceVersion = 2'
        USING ERRCODE = '23514';
    END IF;
    IF NEW."scrutinizedByUserId" IS NOT NULL
       AND NEW."approvedByUserId" IS NOT NULL
       AND NEW."scrutinizedByUserId" = NEW."approvedByUserId" THEN
      RAISE EXCEPTION 'Release SoD violation: scrutinizedByUserId cannot equal approvedByUserId (committee exception override is disabled)'
        USING ERRCODE = '23514';
    END IF;
    RETURN NEW;
  END IF;

  -- TG_OP = 'UPDATE': Block downgrading governed rows back to legacy mode
  IF OLD."governanceVersion" = 2 AND NEW."governanceVersion" IS DISTINCT FROM 2 THEN
    RAISE EXCEPTION 'Release governance violation: cannot downgrade governanceVersion from 2 to legacy'
      USING ERRCODE = '23514';
  END IF;

  -- Provenance fields are strictly append-only / immutable once recorded
  IF OLD."submissionDate" IS NOT NULL AND NEW."submissionDate" IS DISTINCT FROM OLD."submissionDate" THEN
    RAISE EXCEPTION 'Release governance violation: submissionDate is immutable' USING ERRCODE = '23514';
  END IF;
  IF OLD."submittedByUserId" IS NOT NULL AND NEW."submittedByUserId" IS DISTINCT FROM OLD."submittedByUserId" THEN
    RAISE EXCEPTION 'Release governance violation: submittedByUserId is immutable once set' USING ERRCODE = '23514';
  END IF;
  IF OLD."scrutinizedByUserId" IS NOT NULL AND NEW."scrutinizedByUserId" IS DISTINCT FROM OLD."scrutinizedByUserId" THEN
    RAISE EXCEPTION 'Release governance violation: scrutinizedByUserId is immutable once set' USING ERRCODE = '23514';
  END IF;
  IF OLD."scrutinizedAt" IS NOT NULL AND NEW."scrutinizedAt" IS DISTINCT FROM OLD."scrutinizedAt" THEN
    RAISE EXCEPTION 'Release governance violation: scrutinizedAt is immutable once set' USING ERRCODE = '23514';
  END IF;
  IF OLD."approvedByUserId" IS NOT NULL AND NEW."approvedByUserId" IS DISTINCT FROM OLD."approvedByUserId" THEN
    RAISE EXCEPTION 'Release governance violation: approvedByUserId is immutable once set' USING ERRCODE = '23514';
  END IF;
  IF OLD."approvedAt" IS NOT NULL AND NEW."approvedAt" IS DISTINCT FROM OLD."approvedAt" THEN
    RAISE EXCEPTION 'Release governance violation: approvedAt is immutable once set' USING ERRCODE = '23514';
  END IF;
  IF OLD."rejectedByUserId" IS NOT NULL AND NEW."rejectedByUserId" IS DISTINCT FROM OLD."rejectedByUserId" THEN
    RAISE EXCEPTION 'Release governance violation: rejectedByUserId is immutable once set' USING ERRCODE = '23514';
  END IF;
  IF OLD."rejectedAt" IS NOT NULL AND NEW."rejectedAt" IS DISTINCT FROM OLD."rejectedAt" THEN
    RAISE EXCEPTION 'Release governance violation: rejectedAt is immutable once set' USING ERRCODE = '23514';
  END IF;
  IF OLD."disbursedByUserId" IS NOT NULL AND NEW."disbursedByUserId" IS DISTINCT FROM OLD."disbursedByUserId" THEN
    RAISE EXCEPTION 'Release governance violation: disbursedByUserId is immutable once set' USING ERRCODE = '23514';
  END IF;
  IF OLD."disbursedAt" IS NOT NULL AND NEW."disbursedAt" IS DISTINCT FROM OLD."disbursedAt" THEN
    RAISE EXCEPTION 'Release governance violation: disbursedAt is immutable once set' USING ERRCODE = '23514';
  END IF;

  -- Committee exception closure: forbid scrutinizedByUserId = approvedByUserId on all v2 rows,
  -- on any update introducing identity equality (including v1 rows), and on any workflow transition
  -- (such as legacy v1 APPROVED -> DISBURSED) relying on pre-existing scrutinizer/approver equality.
  IF NEW."scrutinizedByUserId" IS NOT NULL
     AND NEW."approvedByUserId" IS NOT NULL
     AND NEW."scrutinizedByUserId" = NEW."approvedByUserId" THEN
    IF NEW."governanceVersion" IS DISTINCT FROM 1
       OR NEW."status" IS DISTINCT FROM OLD."status"
       OR NEW."scrutinizedByUserId" IS DISTINCT FROM OLD."scrutinizedByUserId"
       OR NEW."approvedByUserId" IS DISTINCT FROM OLD."approvedByUserId" THEN
      RAISE EXCEPTION 'Release SoD violation: scrutinizedByUserId cannot equal approvedByUserId on governed releases or forward transitions (committee exception override is disabled)'
        USING ERRCODE = '23514';
    END IF;
  END IF;

  -- Enforce workflow transition graph & mandatory current-stage provenance on ALL status transitions (including v1 legacy rows moving forward)
  IF NEW."status" IS DISTINCT FROM OLD."status" THEN
    CASE OLD."status"::text
      WHEN 'SUBMITTED' THEN
        IF NEW."status"::text NOT IN ('UNDER_SCRUTINY', 'REJECTED') THEN
          RAISE EXCEPTION 'Release workflow violation: invalid transition SUBMITTED -> %', NEW."status"::text USING ERRCODE = '23514';
        END IF;
      WHEN 'UNDER_SCRUTINY' THEN
        IF NEW."status"::text NOT IN ('COMMITTEE_REVIEW', 'REJECTED') THEN
          RAISE EXCEPTION 'Release workflow violation: invalid transition UNDER_SCRUTINY -> %', NEW."status"::text USING ERRCODE = '23514';
        END IF;
      WHEN 'COMMITTEE_REVIEW' THEN
        IF NEW."status"::text NOT IN ('APPROVED', 'REJECTED') THEN
          RAISE EXCEPTION 'Release workflow violation: invalid transition COMMITTEE_REVIEW -> %', NEW."status"::text USING ERRCODE = '23514';
        END IF;
      WHEN 'APPROVED' THEN
        IF NEW."status"::text <> 'DISBURSED' THEN
          RAISE EXCEPTION 'Release workflow violation: invalid transition APPROVED -> %', NEW."status"::text USING ERRCODE = '23514';
        END IF;
      ELSE
        RAISE EXCEPTION 'Release workflow violation: terminal status % cannot transition to %', OLD."status"::text, NEW."status"::text USING ERRCODE = '23514';
    END CASE;

    IF NEW."status"::text IN ('UNDER_SCRUTINY', 'COMMITTEE_REVIEW') THEN
      IF NEW."scrutinizedByUserId" IS NULL OR NEW."scrutinizedAt" IS NULL THEN
        RAISE EXCEPTION 'Release governance violation: % requires scrutinizedByUserId and scrutinizedAt', NEW."status"::text USING ERRCODE = '23514';
      END IF;
    ELSIF NEW."status"::text = 'APPROVED' THEN
      IF NEW."approvedByUserId" IS NULL OR NEW."approvedAt" IS NULL THEN
        RAISE EXCEPTION 'Release governance violation: APPROVED requires approvedByUserId and approvedAt' USING ERRCODE = '23514';
      END IF;
    ELSIF NEW."status"::text = 'REJECTED' THEN
      IF NEW."rejectedByUserId" IS NULL OR NEW."rejectedAt" IS NULL THEN
        RAISE EXCEPTION 'Release governance violation: REJECTED requires rejectedByUserId and rejectedAt' USING ERRCODE = '23514';
      END IF;
    ELSIF NEW."status"::text = 'DISBURSED' THEN
      IF NEW."disbursedByUserId" IS NULL OR NEW."disbursedAt" IS NULL THEN
        RAISE EXCEPTION 'Release governance violation: DISBURSED requires disbursedByUserId and disbursedAt' USING ERRCODE = '23514';
      END IF;
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS "fdr_release_requests_governance_guard_trg" ON "fdr_release_requests";
CREATE TRIGGER "fdr_release_requests_governance_guard_trg"
  BEFORE INSERT OR UPDATE ON "fdr_release_requests"
  FOR EACH ROW
  EXECUTE FUNCTION "fdr_release_requests_enforce_governance_write"();
