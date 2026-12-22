import type {
  Role,
  UserAccountStatus,
  RegulatoryDesignation,
  InstitutionMembershipRole,
  MembershipStatus,
  RegulatoryScopeType,
  ReleaseRequestStatus,
} from "../../generated/prisma/enums.ts";

export type {
  Role,
  UserAccountStatus,
  RegulatoryDesignation,
  InstitutionMembershipRole,
  MembershipStatus,
  RegulatoryScopeType,
};

export const VALID_DB_ROLES: ReadonlySet<Role> = new Set<Role>([
  "applicant",
  "scrutiny_officer",
  "evc_inspector",
  "admin",
]);

export const SCRUTINY_DESIGNATIONS: ReadonlySet<RegulatoryDesignation> = new Set<RegulatoryDesignation>([
  "SCRUTINY_OFFICER",
  "REGIONAL_DIRECTOR",
  "CENTRAL_AUDIT_INSPECTOR",
  "FINANCE_BANK_LIAISON",
  "ASSIGNED_REVIEWER",
]);

export const INSTITUTION_MEMBER_WRITE_ROLES: ReadonlySet<InstitutionMembershipRole> =
  new Set<InstitutionMembershipRole>([
    "INSTITUTIONAL_APPLICANT",
    "INSTITUTION_ADMIN",
    "INSTITUTION_NODAL_OFFICER",
    "INSTITUTION_FINANCE_OFFICER",
  ]);

export const BANK_LIEN_FINDING_CODES: ReadonlySet<string> = new Set([
  "LIEN_MISSING",
  "BANK_MISMATCH",
  "BANK_VERIFICATION_FAILED",
  "BANK_DISCREPANCY",
  "SFMS_MISMATCH",
  "AMOUNT_MISMATCH",
]);

export interface MembershipClaim {
  institutionId: string;
  membershipRole: InstitutionMembershipRole;
  status: MembershipStatus;
  isPrimary?: boolean;
  effectiveFrom: string | Date;
  effectiveTo?: string | Date | null;
}

export interface JurisdictionScopeClaim {
  id?: string;
  scopeType: RegulatoryScopeType;
  regionCode?: string | null;
  state?: string | null;
  district?: string | null;
  institutionId?: string | null;
  status: MembershipStatus;
  effectiveFrom: string | Date;
  effectiveTo?: string | Date | null;
  revokedAt?: string | Date | null;
}

export interface GovernancePrincipal {
  userId: string;
  userName?: string;
  userRole: string;
  accountStatus?: UserAccountStatus | string;
  regulatoryDesignation?: RegulatoryDesignation | null;
  institutionId?: string;
  institutionIds?: string[];
  activeMemberships?: MembershipClaim[];
  hasAnyPersistedMemberships?: boolean;
  jurisdictionScopes?: JurisdictionScopeClaim[];
  assignedFdrIds?: string[];
  isRegulatoryOfficer: boolean;
  sessionVersion?: number;
  authSource?: "database" | "test_headers" | "inline_fixture";
}

export interface InstitutionTarget {
  id: string;
  regionCode?: string | null;
  state?: string | null;
  district?: string | null;
  userId?: string | null;
  verificationStatus?: string | null;
}

export interface FdrTarget {
  id: string;
  institutionId: string;
  createdByUserId?: string | null;
  verificationState?: string | null;
  administrativeState?: string | null;
  renewalState?: string | null;
  institution?: Partial<InstitutionTarget> | null;
}

export interface ReleaseTarget {
  id: string;
  fdrId: string;
  institutionId: string;
  status: ReleaseRequestStatus | string;
  governanceVersion?: number | null;
  submittedByUserId?: string | null;
  scrutinizedByUserId?: string | null;
  approvedByUserId?: string | null;
  rejectedByUserId?: string | null;
  disbursedByUserId?: string | null;
}

export type InstitutionCapability =
  | "READ"
  | "CREATE_FDR"
  | "UPLOAD_DOCUMENT"
  | "EXPORT_REPORT"
  | "ADMINISTER_INSTITUTION"
  | "MANAGE_MEMBERSHIPS";

export type FdrCapability =
  | "READ"
  | "ASSIGN_REVIEWER"
  | "SUBMIT_RENEWAL"
  | "CONFIRM_LIEN";

export type ForensicAction =
  | "READ"
  | "UPLOAD"
  | "FORENSIC_WRITE"
  | "RUN_PIPELINE"
  | "RESOLVE_FINDING"
  | "DELETE_DOCUMENT";

export type VerificationAction =
  | "SCRUTINY_REVIEW"
  | "BANK_VERIFY"
  | "HUMAN_VERIFY"
  | "MARK_DEFICIENT"
  | "REJECT";

export type ReleaseAction =
  | "READ"
  | "SUBMIT"
  | "UNDER_SCRUTINY"
  | "COMMITTEE_REVIEW"
  | "APPROVED"
  | "REJECTED"
  | "DISBURSED";

export type AdminCapability =
  | "MANAGE_ACCOUNTS"
  | "MANAGE_MEMBERSHIPS"
  | "MANAGE_JURISDICTIONS"
  | "MANAGE_SECURITY_SETTINGS"
  | "VIEW_SECURITY_AUDIT"
  | "ADMINISTER_INSTITUTION_GOVERNANCE";

export const ADMIN_CAPABILITIES: ReadonlySet<AdminCapability> = new Set<AdminCapability>([
  "MANAGE_ACCOUNTS",
  "MANAGE_MEMBERSHIPS",
  "MANAGE_JURISDICTIONS",
  "MANAGE_SECURITY_SETTINGS",
  "VIEW_SECURITY_AUDIT",
  "ADMINISTER_INSTITUTION_GOVERNANCE",
]);

export type GovernanceDenialCode =
  | "OK"
  | "UNAUTHENTICATED"
  | "ACCOUNT_NOT_ACTIVE"
  | "ROLE_DESIGNATION_INVALID"
  | "JURISDICTION_DENIED"
  | "CROSS_TENANT_DENIED"
  | "ASSIGNMENT_SCOPE_DENIED"
  | "CAPABILITY_DENIED"
  | "SOD_VIOLATION"
  | "COMMITTEE_EXCEPTION_INVALID"
  | "INSTITUTION_STATUS_BLOCKED";

export interface AuthorizationDecision {
  allowed: boolean;
  statusCode: 200 | 403;
  code: GovernanceDenialCode;
  reason?: string;
  committeeExceptionApplied?: boolean;
  matchedScopeId?: string | null;
  accessVia?:
    | "MEMBERSHIP"
    | "LEGACY_OWNERSHIP"
    | "JURISDICTION_SCOPE"
    | "ASSIGNED_FDR"
    | "SYSTEM_ADMIN";
}

export function hasDisallowedCommitteeOverride(options: {
  committeeException?: unknown;
  committeeReference?: unknown;
  committeeQuorumIds?: unknown;
  committeeExceptionJustification?: unknown;
}): boolean {
  if (
    options.committeeException !== undefined &&
    options.committeeException !== null &&
    options.committeeException !== false
  ) {
    return true;
  }
  if (
    typeof options.committeeReference === "string"
      ? options.committeeReference.trim().length > 0
      : options.committeeReference !== undefined && options.committeeReference !== null
  ) {
    return true;
  }
  if (Array.isArray(options.committeeQuorumIds)) {
    if (options.committeeQuorumIds.length > 0) return true;
  } else if (
    options.committeeQuorumIds !== undefined &&
    options.committeeQuorumIds !== null
  ) {
    return true;
  }
  if (
    typeof options.committeeExceptionJustification === "string"
      ? options.committeeExceptionJustification.trim().length > 0
      : options.committeeExceptionJustification !== undefined &&
        options.committeeExceptionJustification !== null
  ) {
    return true;
  }
  return false;
}

export interface ReleaseAuthorizationOptions {
  committeeException?: boolean;
  committeeExceptionJustification?: string | null;
  committeeReference?: string | null;
  committeeQuorumIds?: string[] | null;
  remarks?: string | null;
  now?: Date;
}

export interface ForensicAuthorizationOptions {
  findingRiskCode?: string | null;
  now?: Date;
}

function allow(
  accessVia?: AuthorizationDecision["accessVia"],
  extra?: Partial<AuthorizationDecision>
): AuthorizationDecision {
  return {
    allowed: true,
    statusCode: 200,
    code: "OK",
    accessVia,
    ...extra,
  };
}

function deny(code: GovernanceDenialCode, reason: string): AuthorizationDecision {
  return {
    allowed: false,
    statusCode: 403,
    code,
    reason,
  };
}

/**
 * Exact 2VL PostgreSQL CHECK parity for `users_role_designation_consistency_chk`:
 * - applicant        <-> regulatoryDesignation === null
 * - admin            <-> SYSTEM_ADMIN
 * - evc_inspector    <-> EVC_FIELD_INSPECTOR
 * - scrutiny_officer <-> SCRUTINY_OFFICER | REGIONAL_DIRECTOR | CENTRAL_AUDIT_INSPECTOR |
 *                        FINANCE_BANK_LIAISON | ASSIGNED_REVIEWER
 */
export function validateRoleDesignationConsistency(
  role: string | null | undefined,
  designation: RegulatoryDesignation | string | null | undefined
): { valid: boolean; reason?: string } {
  const normalizedDesignation = designation ?? null;
  switch (role) {
    case "applicant":
      return normalizedDesignation === null
        ? { valid: true }
        : {
            valid: false,
            reason: "Applicant role must not carry a regulatory designation.",
          };
    case "admin":
      return normalizedDesignation === "SYSTEM_ADMIN"
        ? { valid: true }
        : {
            valid: false,
            reason: "Administrator role requires SYSTEM_ADMIN designation.",
          };
    case "evc_inspector":
      return normalizedDesignation === "EVC_FIELD_INSPECTOR"
        ? { valid: true }
        : {
            valid: false,
            reason: "EVC inspector role requires EVC_FIELD_INSPECTOR designation.",
          };
    case "scrutiny_officer":
      return normalizedDesignation !== null &&
        SCRUTINY_DESIGNATIONS.has(normalizedDesignation as RegulatoryDesignation)
        ? { valid: true }
        : {
            valid: false,
            reason:
              "Scrutiny officer role requires a valid scrutiny-track regulatory designation.",
          };
    default:
      return {
        valid: false,
        reason: `Unrecognized security role '${String(role ?? "")}'.`,
      };
  }
}

interface ResolvedIdentity {
  valid: boolean;
  role: Role | null;
  designation: RegulatoryDesignation | null;
  reason?: string;
  code?: GovernanceDenialCode;
}

const DISPLAY_ROLE_ALIAS_MAP: Record<
  string,
  { role: Role; designation: RegulatoryDesignation | null }
> = {
  "Regulatory Scrutiny Officer": {
    role: "scrutiny_officer",
    designation: "SCRUTINY_OFFICER",
  },
  "Scrutiny Officer": {
    role: "scrutiny_officer",
    designation: "SCRUTINY_OFFICER",
  },
  "AICTE Regional Director": {
    role: "scrutiny_officer",
    designation: "REGIONAL_DIRECTOR",
  },
  "Central Audit Inspector": {
    role: "scrutiny_officer",
    designation: "CENTRAL_AUDIT_INSPECTOR",
  },
  "Finance & Bank Liaison Desk": {
    role: "scrutiny_officer",
    designation: "FINANCE_BANK_LIAISON",
  },
  "Senior Bank Reviewer": {
    role: "scrutiny_officer",
    designation: "FINANCE_BANK_LIAISON",
  },
  REVIEWER: {
    role: "scrutiny_officer",
    designation: "ASSIGNED_REVIEWER",
  },
  reviewer: {
    role: "scrutiny_officer",
    designation: "ASSIGNED_REVIEWER",
  },
  assigned_reviewer: {
    role: "scrutiny_officer",
    designation: "ASSIGNED_REVIEWER",
  },
  "Institution Nodal Officer": { role: "applicant", designation: null },
  "Institution Principal": { role: "applicant", designation: null },
  "Institution Admin": { role: "applicant", designation: null },
  "Institution Finance Officer": { role: "applicant", designation: null },
  institution_admin: { role: "applicant", designation: null },
  institution_officer: { role: "applicant", designation: null },
};

/**
 * Normalizes a GovernancePrincipal and enforces fail-closed account status +
 * role/designation consistency invariants. Display aliases are accepted ONLY for
 * in-memory non-DB/non-header unit fixtures when an explicit canonical DB Role is absent.
 */
export function resolveVerifiedIdentity(
  actor: GovernancePrincipal | null | undefined
): ResolvedIdentity {
  if (!actor || !actor.userId) {
    return {
      valid: false,
      role: null,
      designation: null,
      code: "UNAUTHENTICATED",
      reason: "Authenticated security principal is required.",
    };
  }

  if (actor.authSource === "database") {
    if (actor.accountStatus !== "ACTIVE") {
      return {
        valid: false,
        role: null,
        designation: null,
        code: "ACCOUNT_NOT_ACTIVE",
        reason: `User account status '${String(actor.accountStatus ?? "UNKNOWN")}' is not ACTIVE.`,
      };
    }
  } else if (actor.accountStatus !== undefined && actor.accountStatus !== "ACTIVE") {
    return {
      valid: false,
      role: null,
      designation: null,
      code: "ACCOUNT_NOT_ACTIVE",
      reason: `User account status '${actor.accountStatus}' is not ACTIVE.`,
    };
  }

  let effectiveRole = actor.userRole;
  let effectiveDesignation: RegulatoryDesignation | null =
    actor.regulatoryDesignation ?? null;

  // Allow unambiguous display aliases strictly for inline unit-test fixtures that do not claim DB auth.
  if (
    actor.authSource !== "database" &&
    actor.authSource !== "test_headers" &&
    !VALID_DB_ROLES.has(effectiveRole as Role) &&
    DISPLAY_ROLE_ALIAS_MAP[effectiveRole]
  ) {
    const mapped = DISPLAY_ROLE_ALIAS_MAP[effectiveRole];
    effectiveRole = mapped.role;
    if (effectiveDesignation === null) {
      effectiveDesignation = mapped.designation;
    }
  }

  // Auto-align canonical admin/evc_inspector ONLY for non-DB, non-header in-memory test fixtures
  // when regulatoryDesignation was not explicitly provided as a non-matching value.
  if (
    actor.authSource !== "database" &&
    actor.authSource !== "test_headers" &&
    actor.regulatoryDesignation === undefined
  ) {
    if (effectiveRole === "admin") {
      effectiveDesignation = "SYSTEM_ADMIN";
    } else if (effectiveRole === "evc_inspector") {
      effectiveDesignation = "EVC_FIELD_INSPECTOR";
    }
  }

  const pairCheck = validateRoleDesignationConsistency(effectiveRole, effectiveDesignation);
  if (!pairCheck.valid) {
    return {
      valid: false,
      role: null,
      designation: null,
      code: "ROLE_DESIGNATION_INVALID",
      reason: pairCheck.reason || "Invalid role and regulatory designation pairing.",
    };
  }

  return {
    valid: true,
    role: effectiveRole as Role,
    designation: effectiveDesignation,
  };
}

function toTimestamp(val: string | Date | null | undefined): number | null {
  if (val === null || val === undefined) return null;
  const ts = val instanceof Date ? val.getTime() : new Date(val).getTime();
  return Number.isNaN(ts) ? null : ts;
}

export function isWithinEffectiveWindow(
  effectiveFrom: string | Date,
  effectiveTo: string | Date | null | undefined,
  now: Date = new Date()
): boolean {
  const nowMs = now.getTime();
  const fromMs = toTimestamp(effectiveFrom);
  if (fromMs === null || fromMs > nowMs) return false;
  if (effectiveTo === null || effectiveTo === undefined) return true;
  const toMs = toTimestamp(effectiveTo);
  if (toMs === null) return false;
  return toMs > nowMs;
}

/**
 * Resolves the actor's active institution memberships at `now` and enforces the
 * zero-row legacy `Institution.userId` precedence rule: if ANY persisted membership
 * row exists for the user (`hasAnyPersistedMemberships === true` or activeMemberships array
 * includes historical non-active rows or persistedCount > 0), legacy ownership fallback
 * grants ZERO access.
 */
export function resolveActiveMembershipsForPrincipal(
  actor: GovernancePrincipal,
  now: Date = new Date()
): {
  activeMemberships: MembershipClaim[];
  activeInstitutionIds: Set<string>;
  legacyFallbackIds: Set<string>;
} {
  const explicitMemberships = actor.activeMemberships || [];
  const activeMemberships = explicitMemberships.filter(
    (m) =>
      m.status === "ACTIVE" &&
      isWithinEffectiveWindow(m.effectiveFrom, m.effectiveTo, now)
  );
  const activeInstitutionIds = new Set(activeMemberships.map((m) => m.institutionId));

  const legacyFallbackIds = new Set<string>();
  const hasPersistedMembershipHistory =
    actor.hasAnyPersistedMemberships === true || explicitMemberships.length > 0;

  if (!hasPersistedMembershipHistory) {
    if (actor.institutionId) legacyFallbackIds.add(actor.institutionId);
    for (const id of actor.institutionIds || []) {
      if (id) legacyFallbackIds.add(id);
    }
  }

  return {
    activeMemberships,
    activeInstitutionIds,
    legacyFallbackIds,
  };
}

export function hasInstitutionAffiliation(
  actor: GovernancePrincipal,
  institutionId: string,
  now: Date = new Date()
): boolean {
  const { activeInstitutionIds, legacyFallbackIds } =
    resolveActiveMembershipsForPrincipal(actor, now);
  return (
    activeInstitutionIds.has(institutionId) || legacyFallbackIds.has(institutionId)
  );
}

function normGeo(value: string | null | undefined): string | null {
  if (!value) return null;
  const trimmed = value.trim().toLowerCase();
  return trimmed.length > 0 ? trimmed : null;
}

export function isJurisdictionScopeActive(
  scope: JurisdictionScopeClaim,
  now: Date = new Date()
): boolean {
  if (scope.status !== "ACTIVE") return false;
  if (scope.revokedAt) return false;
  return isWithinEffectiveWindow(scope.effectiveFrom, scope.effectiveTo, now);
}

export function matchesJurisdictionScope(
  scope: JurisdictionScopeClaim,
  institution: InstitutionTarget,
  now: Date = new Date()
): boolean {
  if (!isJurisdictionScopeActive(scope, now)) return false;

  switch (scope.scopeType) {
    case "GLOBAL":
      return true;
    case "INSTITUTION":
      return Boolean(scope.institutionId && scope.institutionId === institution.id);
    case "REGION": {
      const scopeRegion = normGeo(scope.regionCode);
      const instRegion = normGeo(institution.regionCode);
      return Boolean(scopeRegion && instRegion && scopeRegion === instRegion);
    }
    case "STATE": {
      const scopeState = normGeo(scope.state);
      const instState = normGeo(institution.state);
      return Boolean(scopeState && instState && scopeState === instState);
    }
    case "DISTRICT": {
      const scopeState = normGeo(scope.state);
      const instState = normGeo(institution.state);
      const scopeDistrict = normGeo(scope.district);
      const instDistrict = normGeo(institution.district);
      if (!scopeDistrict || !instDistrict || scopeDistrict !== instDistrict) {
        return false;
      }
      if (scopeState) {
        return Boolean(instState && scopeState === instState);
      }
      return true;
    }
    default:
      return false;
  }
}

export function findMatchingJurisdictionScope(
  actor: GovernancePrincipal,
  institution: InstitutionTarget,
  now: Date = new Date()
): JurisdictionScopeClaim | null {
  const scopes = actor.jurisdictionScopes || [];
  for (const scope of scopes) {
    if (matchesJurisdictionScope(scope, institution, now)) {
      return scope;
    }
  }
  return null;
}

/**
 * Authorizes institution-scoped operations across institutional members and
 * jurisdiction-scoped regulatory roles. Rejects ASSIGNED_REVIEWER because assigned
 * reviewers must always be authorized against a specific FDR via authorizeFdrAccess().
 */
export function authorizeInstitutionAccess(
  actor: GovernancePrincipal | null | undefined,
  targetInstitution: InstitutionTarget | string,
  requiredCapability: InstitutionCapability = "READ",
  now: Date = new Date()
): AuthorizationDecision {
  const identity = resolveVerifiedIdentity(actor);
  if (!identity.valid || !actor || !identity.role) {
    return deny(
      identity.code ?? "ROLE_DESIGNATION_INVALID",
      identity.reason ?? "Invalid actor identity."
    );
  }

  const institution: InstitutionTarget =
    typeof targetInstitution === "string"
      ? { id: targetInstitution }
      : targetInstitution;

  if (!institution.id) {
    return deny("CROSS_TENANT_DENIED", "Target institution identifier is missing.");
  }

  if (identity.role === "applicant") {
    const { activeMemberships, legacyFallbackIds } =
      resolveActiveMembershipsForPrincipal(actor, now);
    const matchedMembership = activeMemberships.find(
      (m) => m.institutionId === institution.id
    );
    const matchedLegacy = legacyFallbackIds.has(institution.id);

    if (!matchedMembership && !matchedLegacy) {
      return deny(
        "CROSS_TENANT_DENIED",
        `Access Denied: Actor '${actor.userId}' is not authorized and holds no active membership or ownership on institution '${institution.id}'.`
      );
    }

    if (
      institution.verificationStatus === "DEREGISTERED" &&
      requiredCapability !== "READ"
    ) {
      return deny(
        "INSTITUTION_STATUS_BLOCKED",
        "Institution is DEREGISTERED and blocked from write mutations."
      );
    }

    if (
      institution.verificationStatus === "SUSPENDED" &&
      requiredCapability === "CREATE_FDR"
    ) {
      return deny(
        "INSTITUTION_STATUS_BLOCKED",
        "Institution is SUSPENDED and frozen from new FDR registrations."
      );
    }

    if (requiredCapability === "ADMINISTER_INSTITUTION") {
      return deny(
        "CAPABILITY_DENIED",
        "Institutional users cannot perform regulatory verification or suspension of their institution."
      );
    }

    if (requiredCapability === "MANAGE_MEMBERSHIPS") {
      if (matchedMembership?.membershipRole !== "INSTITUTION_ADMIN") {
        return deny(
          "CAPABILITY_DENIED",
          "Only an active INSTITUTION_ADMIN member may manage institution memberships."
        );
      }
      return allow("MEMBERSHIP");
    }

    if (
      requiredCapability === "CREATE_FDR" &&
      matchedMembership &&
      !INSTITUTION_MEMBER_WRITE_ROLES.has(matchedMembership.membershipRole)
    ) {
      return deny(
        "CAPABILITY_DENIED",
        `Membership role '${matchedMembership.membershipRole}' is read-only for primary FDR registration.`
      );
    }

    if (
      requiredCapability === "UPLOAD_DOCUMENT" &&
      matchedMembership &&
      matchedMembership.membershipRole === "INSTITUTION_PRINCIPAL"
    ) {
      return deny(
        "CAPABILITY_DENIED",
        "INSTITUTION_PRINCIPAL cannot upload or alter raw evidentiary documents directly."
      );
    }

    return allow(matchedMembership ? "MEMBERSHIP" : "LEGACY_OWNERSHIP");
  }

  // Regulatory & administrative tracks: never wildcard; require explicit designation + strict role isolation
  const designation = identity.designation;
  if (!designation) {
    return deny(
      "ROLE_DESIGNATION_INVALID",
      "Regulatory principal lacks an authoritative regulatoryDesignation."
    );
  }

  // SYSTEM_ADMIN uses explicit administrative capabilities ONLY and never receives financial/FDR/export access,
  // even with a GLOBAL RegulatoryJurisdictionScope row present in DB or test claims.
  if (designation === "SYSTEM_ADMIN") {
    if (requiredCapability === "MANAGE_MEMBERSHIPS") {
      return authorizeSystemAdminAction(actor, "MANAGE_MEMBERSHIPS");
    }
    if (requiredCapability === "ADMINISTER_INSTITUTION") {
      return authorizeSystemAdminAction(actor, "ADMINISTER_INSTITUTION_GOVERNANCE");
    }
    return deny(
      "SOD_VIOLATION",
      `Separation of Duties violation: SYSTEM_ADMIN is isolated from institutional financial portfolios and cannot perform '${requiredCapability}'.`
    );
  }

  if (designation === "ASSIGNED_REVIEWER") {
    return deny(
      "ASSIGNMENT_SCOPE_DENIED",
      "ASSIGNED_REVIEWER cannot receive institution-wide access; scope is restricted strictly to actively assigned FDR IDs."
    );
  }

  const matchedScope = findMatchingJurisdictionScope(actor, institution, now);
  if (!matchedScope) {
    return deny(
      "JURISDICTION_DENIED",
      `Jurisdiction Denied: Designation '${designation}' lacks active regulatory jurisdiction covering institution '${institution.id}'.`
    );
  }

  switch (requiredCapability) {
    case "READ":
    case "EXPORT_REPORT":
      return allow("JURISDICTION_SCOPE", { matchedScopeId: matchedScope.id ?? null });
    case "CREATE_FDR":
      // Primary FDR submission belongs to institutions; SCRUTINY_OFFICER backfill only (SYSTEM_ADMIN segregated).
      return designation === "SCRUTINY_OFFICER"
        ? allow("JURISDICTION_SCOPE", { matchedScopeId: matchedScope.id ?? null })
        : deny(
            "CAPABILITY_DENIED",
            `Designation '${designation}' is not permitted to create or backfill primary FDR instruments.`
          );
    case "UPLOAD_DOCUMENT":
      return designation === "SCRUTINY_OFFICER"
        ? allow("JURISDICTION_SCOPE", { matchedScopeId: matchedScope.id ?? null })
        : deny(
            "CAPABILITY_DENIED",
            `Designation '${designation}' has read-only document access and cannot upload certificate scans.`
          );
    case "ADMINISTER_INSTITUTION":
      return designation === "REGIONAL_DIRECTOR" ||
        designation === "CENTRAL_AUDIT_INSPECTOR"
        ? allow("JURISDICTION_SCOPE", { matchedScopeId: matchedScope.id ?? null })
        : deny(
            "CAPABILITY_DENIED",
            `Designation '${designation}' cannot verify or suspend institutional status.`
          );
    case "MANAGE_MEMBERSHIPS":
      return designation === "REGIONAL_DIRECTOR"
        ? allow("JURISDICTION_SCOPE", { matchedScopeId: matchedScope.id ?? null })
        : deny(
            "CAPABILITY_DENIED",
            `Designation '${designation}' is not authorized to administer institution memberships.`
          );
    default:
      return deny("CAPABILITY_DENIED", `Unsupported capability '${String(requiredCapability)}'.`);
  }
}

/**
 * Authorizes FDR-level operations including ASSIGNED_REVIEWER exact-FDR boundaries
 * with strict conflict-of-interest segregation.
 */
export function authorizeFdrAccess(
  actor: GovernancePrincipal | null | undefined,
  targetFdr: FdrTarget,
  requiredCapability: FdrCapability = "READ",
  now: Date = new Date()
): AuthorizationDecision {
  const identity = resolveVerifiedIdentity(actor);
  if (!identity.valid || !actor || !identity.role) {
    return deny(
      identity.code ?? "ROLE_DESIGNATION_INVALID",
      identity.reason ?? "Invalid actor identity."
    );
  }

  const instTarget: InstitutionTarget = {
    id: targetFdr.institutionId,
    regionCode: targetFdr.institution?.regionCode,
    state: targetFdr.institution?.state,
    district: targetFdr.institution?.district,
    verificationStatus: targetFdr.institution?.verificationStatus,
  };

  if (identity.designation === "SYSTEM_ADMIN") {
    return deny(
      "SOD_VIOLATION",
      `Separation of Duties violation: SYSTEM_ADMIN is isolated from FDR instruments and cannot execute '${requiredCapability}' on FDR '${targetFdr.id}'.`
    );
  }

  if (identity.designation === "ASSIGNED_REVIEWER") {
    if (hasInstitutionAffiliation(actor, targetFdr.institutionId, now)) {
      return deny(
        "SOD_VIOLATION",
        "Conflict of interest: an assigned reviewer cannot access an FDR belonging to their own institution."
      );
    }
    const isAssigned = (actor.assignedFdrIds || []).includes(targetFdr.id);
    if (!isAssigned) {
      return deny(
        "ASSIGNMENT_SCOPE_DENIED",
        `Assigned reviewer '${actor.userId}' does not hold an ACTIVE assignment to FDR '${targetFdr.id}'.`
      );
    }
    if (requiredCapability !== "READ") {
      return deny(
        "CAPABILITY_DENIED",
        `ASSIGNED_REVIEWER cannot execute '${requiredCapability}' on FDR '${targetFdr.id}'.`
      );
    }
    return allow("ASSIGNED_FDR");
  }

  if (identity.role === "applicant") {
    const instDecision = authorizeInstitutionAccess(
      actor,
      instTarget,
      requiredCapability === "SUBMIT_RENEWAL" ? "CREATE_FDR" : "READ",
      now
    );
    if (!instDecision.allowed) return instDecision;

    if (requiredCapability === "READ" || requiredCapability === "SUBMIT_RENEWAL") {
      return instDecision;
    }
    return deny(
      "CAPABILITY_DENIED",
      `Applicant principal cannot execute '${requiredCapability}' on FDR '${targetFdr.id}'.`
    );
  }

  const instDecision = authorizeInstitutionAccess(actor, instTarget, "READ", now);
  if (!instDecision.allowed) return instDecision;

  const designation = identity.designation!;
  switch (requiredCapability) {
    case "READ":
      return instDecision;
    case "ASSIGN_REVIEWER":
      return designation === "SCRUTINY_OFFICER" || designation === "REGIONAL_DIRECTOR"
        ? instDecision
        : deny(
            "CAPABILITY_DENIED",
            `Designation '${designation}' lacks permission to assign FDR scrutiny reviewers.`
          );
    case "SUBMIT_RENEWAL":
      return designation === "SCRUTINY_OFFICER" || designation === "REGIONAL_DIRECTOR"
        ? instDecision
        : deny(
            "CAPABILITY_DENIED",
            `Designation '${designation}' cannot submit or process FDR renewal replacement.`
          );
    case "CONFIRM_LIEN":
      return designation === "SCRUTINY_OFFICER" ||
        designation === "REGIONAL_DIRECTOR" ||
        designation === "FINANCE_BANK_LIAISON"
        ? instDecision
        : deny(
            "SOD_VIOLATION",
            `Designation '${designation}' is segregated from marking statutory bank liens.`
          );
    default:
      return deny("CAPABILITY_DENIED", `Unsupported FDR capability '${String(requiredCapability)}'.`);
  }
}

/**
 * Authorizes document downloads, uploads, OCR/seal forensic writes, pipeline runs,
 * and finding adjudication with strict SoD segregation for SYSTEM_ADMIN and EVC_FIELD_INSPECTOR.
 */
export function authorizeForensicAccess(
  actor: GovernancePrincipal | null | undefined,
  targetFdr: FdrTarget,
  action: ForensicAction,
  options: ForensicAuthorizationOptions = {}
): AuthorizationDecision {
  const now = options.now ?? new Date();
  const identity = resolveVerifiedIdentity(actor);
  if (!identity.valid || !actor || !identity.role) {
    return deny(
      identity.code ?? "ROLE_DESIGNATION_INVALID",
      identity.reason ?? "Invalid actor identity."
    );
  }

  if (identity.designation === "SYSTEM_ADMIN") {
    return deny(
      "SOD_VIOLATION",
      `Separation of Duties violation: SYSTEM_ADMIN is isolated from forensic documents/findings and cannot perform '${action}'.`
    );
  }

  const baseFdrDecision = authorizeFdrAccess(actor, targetFdr, "READ", now);
  if (!baseFdrDecision.allowed) {
    return baseFdrDecision;
  }

  if (action === "READ") {
    return baseFdrDecision;
  }

  if (identity.role === "applicant") {
    if (action === "UPLOAD") {
      return authorizeInstitutionAccess(
        actor,
        {
          id: targetFdr.institutionId,
          regionCode: targetFdr.institution?.regionCode,
          state: targetFdr.institution?.state,
          district: targetFdr.institution?.district,
          verificationStatus: targetFdr.institution?.verificationStatus,
        },
        "UPLOAD_DOCUMENT",
        now
      );
    }
    return deny(
      "CAPABILITY_DENIED",
      `Applicant role is restricted to READ/UPLOAD and cannot perform '${action}' in the forensic workbench.`
    );
  }

  const designation = identity.designation!;

  if (designation === "EVC_FIELD_INSPECTOR") {
    return deny(
      "CAPABILITY_DENIED",
      `EVC_FIELD_INSPECTOR has compliance inspection read-only access and cannot perform '${action}'.`
    );
  }

  switch (action) {
    case "UPLOAD":
      return designation === "SCRUTINY_OFFICER"
        ? baseFdrDecision
        : deny(
            "CAPABILITY_DENIED",
            `Designation '${designation}' is not permitted to upload documentary evidence directly.`
          );

    case "FORENSIC_WRITE":
    case "RUN_PIPELINE":
      if (
        designation === "SCRUTINY_OFFICER" ||
        designation === "CENTRAL_AUDIT_INSPECTOR" ||
        designation === "ASSIGNED_REVIEWER"
      ) {
        return baseFdrDecision;
      }
      return deny(
        "CAPABILITY_DENIED",
        `Designation '${designation}' cannot perform forensic overrides or execute pipeline writes.`
      );

    case "RESOLVE_FINDING": {
      if (
        targetFdr.createdByUserId &&
        targetFdr.createdByUserId === actor.userId
      ) {
        return deny(
          "SOD_VIOLATION",
          "Separation of Duties violation: Instrument creator cannot adjudicate risk findings on their own submitted FDR."
        );
      }
      if (
        designation === "SCRUTINY_OFFICER" ||
        designation === "REGIONAL_DIRECTOR" ||
        designation === "CENTRAL_AUDIT_INSPECTOR"
      ) {
        return baseFdrDecision;
      }
      if (designation === "FINANCE_BANK_LIAISON") {
        if (
          options.findingRiskCode &&
          BANK_LIEN_FINDING_CODES.has(options.findingRiskCode)
        ) {
          return baseFdrDecision;
        }
        return deny(
          "CAPABILITY_DENIED",
          "FINANCE_BANK_LIAISON may only resolve bank-verification or lien-related discrepancies."
        );
      }
      return deny(
        "CAPABILITY_DENIED",
        `Designation '${designation}' cannot adjudicate risk findings.`
      );
    }

    case "DELETE_DOCUMENT":
      return deny(
        "SOD_VIOLATION",
        "Physical deletion of evidentiary documents through interactive forensic endpoints is prohibited; use archival supersession or system cleanup."
      );

    default:
      return deny("CAPABILITY_DENIED", `Unsupported forensic action '${String(action)}'.`);
  }
}

/**
 * Authorizes statutory verification actions and bank gateway inquiries.
 * Enforces strict separation between SYSTEM_ADMIN/EVC_FIELD_INSPECTOR and
 * official FDR verification / SFMS bank verification.
 */
export function authorizeVerificationAction(
  actor: GovernancePrincipal | null | undefined,
  targetFdr: FdrTarget,
  action: VerificationAction,
  now: Date = new Date()
): AuthorizationDecision {
  const identity = resolveVerifiedIdentity(actor);
  if (!identity.valid || !actor || !identity.role) {
    return deny(
      identity.code ?? "ROLE_DESIGNATION_INVALID",
      identity.reason ?? "Invalid actor identity."
    );
  }

  if (identity.role === "applicant") {
    return deny(
      "CAPABILITY_DENIED",
      "Applicant accounts cannot perform scrutiny verification or initiate bank inquiries."
    );
  }

  if (identity.designation === "SYSTEM_ADMIN") {
    return deny(
      "SOD_VIOLATION",
      "Separation of Duties violation: SYSTEM_ADMIN cannot initiate bank verifications or certify FDRs as VERIFIED."
    );
  }

  const baseDecision = authorizeFdrAccess(actor, targetFdr, "READ", now);
  if (!baseDecision.allowed) return baseDecision;

  const designation = identity.designation!;

  if (designation === "EVC_FIELD_INSPECTOR" || designation === "ASSIGNED_REVIEWER") {
    return deny(
      "CAPABILITY_DENIED",
      `Designation '${designation}' cannot execute verification action '${action}'.`
    );
  }

  if (
    (action === "HUMAN_VERIFY" || action === "MARK_DEFICIENT" || action === "REJECT") &&
    targetFdr.createdByUserId &&
    targetFdr.createdByUserId === actor.userId
  ) {
    return deny(
      "SOD_VIOLATION",
      "Separation of Duties violation: The officer who created/registered an FDR record cannot verify or adjudicate the same instrument."
    );
  }

  switch (action) {
    case "BANK_VERIFY":
      return designation === "SCRUTINY_OFFICER" ||
        designation === "REGIONAL_DIRECTOR" ||
        designation === "FINANCE_BANK_LIAISON"
        ? baseDecision
        : deny(
            "CAPABILITY_DENIED",
            `Designation '${designation}' is not authorized to initiate external bank verification inquiries.`
          );

    case "HUMAN_VERIFY":
      return designation === "SCRUTINY_OFFICER" ||
        designation === "REGIONAL_DIRECTOR"
        ? baseDecision
        : deny(
            "CAPABILITY_DENIED",
            `Designation '${designation}' lacks authority to mark an FDR VERIFIED.`
          );

    case "SCRUTINY_REVIEW":
    case "MARK_DEFICIENT":
    case "REJECT":
      return designation === "SCRUTINY_OFFICER" ||
        designation === "REGIONAL_DIRECTOR" ||
        designation === "CENTRAL_AUDIT_INSPECTOR"
        ? baseDecision
        : deny(
            "CAPABILITY_DENIED",
            `Designation '${designation}' lacks authority for verification state '${action}'.`
          );

    default:
      return deny("CAPABILITY_DENIED", `Unsupported verification action '${String(action)}'.`);
  }
}

/**
 * Authorizes release petition read, submission, scrutiny, committee approval,
 * rejection, and treasury disbursement with atomic pairwise SoD and formal
 * committee-exception governance when scrutinizer === approver.
 */
export function authorizeReleaseAction(
  actor: GovernancePrincipal | null | undefined,
  releaseTarget: ReleaseTarget | null,
  targetFdr: FdrTarget,
  action: ReleaseAction,
  options: ReleaseAuthorizationOptions = {}
): AuthorizationDecision {
  const now = options.now ?? new Date();
  const identity = resolveVerifiedIdentity(actor);
  if (!identity.valid || !actor || !identity.role) {
    return deny(
      identity.code ?? "ROLE_DESIGNATION_INVALID",
      identity.reason ?? "Invalid actor identity."
    );
  }

  if (identity.designation === "SYSTEM_ADMIN") {
    return deny(
      "SOD_VIOLATION",
      "Separation of Duties violation: SYSTEM_ADMIN cannot view, scrutinize, approve, reject, or disburse release petitions."
    );
  }

  const baseDecision = authorizeFdrAccess(actor, targetFdr, "READ", now);
  if (!baseDecision.allowed) return baseDecision;

  if (action === "READ") {
    return baseDecision;
  }

  if (action === "SUBMIT") {
    if (identity.role !== "applicant") {
      return deny(
        "CAPABILITY_DENIED",
        "Only authorized institutional members may submit statutory deposit release petitions."
      );
    }
    if (
      targetFdr.institution?.verificationStatus === "SUSPENDED" ||
      targetFdr.institution?.verificationStatus === "DEREGISTERED"
    ) {
      return deny(
        "INSTITUTION_STATUS_BLOCKED",
        `Institution verification status '${targetFdr.institution.verificationStatus}' blocks new release petitions.`
      );
    }
    return baseDecision;
  }

  if (identity.role === "applicant") {
    return deny(
      "CAPABILITY_DENIED",
      "Institutional accounts cannot review, approve, reject, or disburse release petitions."
    );
  }

  const designation = identity.designation!;

  if (designation === "EVC_FIELD_INSPECTOR" || designation === "ASSIGNED_REVIEWER") {
    return deny(
      "CAPABILITY_DENIED",
      `Designation '${designation}' lacks authority for release workflow action '${action}'.`
    );
  }

  // Submitter cannot participate in any downstream scrutiny, committee, rejection, or disbursement decision
  if (
    releaseTarget?.submittedByUserId &&
    releaseTarget.submittedByUserId === actor.userId
  ) {
    return deny(
      "SOD_VIOLATION",
      "Separation of Duties violation: Release petition submitter cannot scrutinize, approve, reject, or disburse their own petition."
    );
  }

  switch (action) {
    case "UNDER_SCRUTINY":
    case "COMMITTEE_REVIEW":
      return designation === "SCRUTINY_OFFICER" ||
        designation === "REGIONAL_DIRECTOR" ||
        designation === "CENTRAL_AUDIT_INSPECTOR"
        ? baseDecision
        : deny(
            "CAPABILITY_DENIED",
            `Designation '${designation}' cannot advance release petition to '${action}'.`
          );

    case "REJECTED": {
      if (
        releaseTarget?.status === "COMMITTEE_REVIEW" &&
        designation === "SCRUTINY_OFFICER"
      ) {
        return deny(
          "CAPABILITY_DENIED",
          "Petitions escalated to COMMITTEE_REVIEW require Regional Director or Central Audit Inspector authorization to reject."
        );
      }
      if (
        designation === "SCRUTINY_OFFICER" ||
        designation === "REGIONAL_DIRECTOR" ||
        designation === "CENTRAL_AUDIT_INSPECTOR"
      ) {
        return baseDecision;
      }
      return deny(
        "CAPABILITY_DENIED",
        `Designation '${designation}' cannot reject deposit release petitions.`
      );
    }

    case "APPROVED": {
      if (
        designation !== "REGIONAL_DIRECTOR" &&
        designation !== "CENTRAL_AUDIT_INSPECTOR"
      ) {
        return deny(
          "CAPABILITY_DENIED",
          `Permission Denied: Role '${actor.userRole}' lacks statutory authority to authorize deposit release approval.`
        );
      }

      if (hasDisallowedCommitteeOverride(options)) {
        return deny(
          "COMMITTEE_EXCEPTION_INVALID",
          "Committee governance exception override is disabled because no committee quorum threshold or participant verification policy is defined in the approved governance specification."
        );
      }

      if (
        releaseTarget?.scrutinizedByUserId &&
        releaseTarget.scrutinizedByUserId === actor.userId
      ) {
        return deny(
          "SOD_VIOLATION",
          "Separation of Duties violation: Release scrutinizer cannot approve the same release petition (committee governance exception override is disabled pending approved quorum specification)."
        );
      }

      return baseDecision;
    }

    case "DISBURSED": {
      if (designation !== "FINANCE_BANK_LIAISON") {
        return deny(
          "SOD_VIOLATION",
          `Separation of Duties violation: Only FINANCE_BANK_LIAISON may confirm treasury disbursement (received '${designation}').`
        );
      }
      if (
        releaseTarget?.scrutinizedByUserId &&
        releaseTarget.scrutinizedByUserId === actor.userId
      ) {
        return deny(
          "SOD_VIOLATION",
          "Separation of Duties violation: Scrutinizer cannot execute treasury disbursement."
        );
      }
      if (
        releaseTarget?.approvedByUserId &&
        releaseTarget.approvedByUserId === actor.userId
      ) {
        return deny(
          "SOD_VIOLATION",
          "Separation of Duties violation: Release approver cannot execute treasury disbursement (approvedByUserId !== disbursedByUserId)."
        );
      }
      if (
        releaseTarget?.scrutinizedByUserId &&
        releaseTarget?.approvedByUserId &&
        releaseTarget.scrutinizedByUserId === releaseTarget.approvedByUserId
      ) {
        return deny(
          "SOD_VIOLATION",
          "Separation of Duties violation: Release petition relies on equal scrutinizer and approver identity and cannot be disbursed while committee exception governance is disabled."
        );
      }
      return baseDecision;
    }

    default:
      return deny("CAPABILITY_DENIED", `Unsupported release action '${String(action)}'.`);
  }
}

/**
 * Dedicated authorization gate for SYSTEM_ADMIN administrative capabilities
 * (accounts, memberships, jurisdictions, security/audit governance, institution governance).
 * Succeeds cleanly with zero RegulatoryJurisdictionScope rows and NEVER grants FDR/financial access.
 */
export function authorizeSystemAdminAction(
  actor: GovernancePrincipal | null | undefined,
  capability: AdminCapability
): AuthorizationDecision {
  const identity = resolveVerifiedIdentity(actor);
  if (!identity.valid || !actor || !identity.role) {
    return deny(
      identity.code ?? "ROLE_DESIGNATION_INVALID",
      identity.reason ?? "Invalid actor identity."
    );
  }

  if (!ADMIN_CAPABILITIES.has(capability)) {
    return deny(
      "CAPABILITY_DENIED",
      `Unsupported administrative capability '${String(capability)}'.`
    );
  }

  if (identity.role !== "admin" || identity.designation !== "SYSTEM_ADMIN") {
    return deny(
      "CAPABILITY_DENIED",
      `Only an active SYSTEM_ADMIN may execute administrative capability '${capability}'.`
    );
  }

  return allow("SYSTEM_ADMIN");
}

export function authorizeMembershipAdministration(
  actor: GovernancePrincipal | null | undefined,
  targetInstitution: InstitutionTarget,
  targetSubRoleToGrant?: InstitutionMembershipRole | null,
  now: Date = new Date()
): AuthorizationDecision {
  const identity = resolveVerifiedIdentity(actor);
  if (!identity.valid || !actor || !identity.role) {
    return deny(
      identity.code ?? "ROLE_DESIGNATION_INVALID",
      identity.reason ?? "Invalid actor identity."
    );
  }

  if (!targetInstitution?.id) {
    return deny("CROSS_TENANT_DENIED", "Target institution identifier is missing.");
  }

  if (identity.designation === "SYSTEM_ADMIN") {
    return authorizeSystemAdminAction(actor, "MANAGE_MEMBERSHIPS");
  }

  const decision = authorizeInstitutionAccess(
    actor,
    targetInstitution,
    "MANAGE_MEMBERSHIPS",
    now
  );
  if (!decision.allowed) return decision;

  if (
    targetSubRoleToGrant &&
    actor?.userRole === "applicant" &&
    targetSubRoleToGrant === "INSTITUTION_ADMIN"
  ) {
    // Institutional admins may manage peer operational members but require oversight to elevate another INSTITUTION_ADMIN only via documented governance; permitted within institution admin boundaries, never global User.role.
    return decision;
  }

  return decision;
}

export function authorizeJurisdictionAdministration(
  actor: GovernancePrincipal | null | undefined,
  now: Date = new Date()
): AuthorizationDecision {
  void now;
  const identity = resolveVerifiedIdentity(actor);
  if (!identity.valid || !actor || !identity.role) {
    return deny(
      identity.code ?? "ROLE_DESIGNATION_INVALID",
      identity.reason ?? "Invalid actor identity."
    );
  }

  if (identity.designation !== "SYSTEM_ADMIN") {
    return deny(
      "CAPABILITY_DENIED",
      "Only an active SYSTEM_ADMIN may grant, suspend, or revoke regulatory jurisdiction scopes."
    );
  }

  return authorizeSystemAdminAction(actor, "MANAGE_JURISDICTIONS");
}

/**
 * Helper for database queries: builds a Prisma-compatible institution filter clause
 * strictly matching only the principal's active within-window jurisdictions.
 * Fail-closed: returns `{ id: { in: [] } }` if the principal holds zero valid scopes or is SYSTEM_ADMIN/ASSIGNED_REVIEWER.
 */
export function buildJurisdictionInstitutionWhereClause(
  actor: GovernancePrincipal,
  now: Date = new Date()
): Record<string, unknown> {
  const identity = resolveVerifiedIdentity(actor);
  if (
    !identity.valid ||
    identity.role === "admin" ||
    identity.designation === "SYSTEM_ADMIN" ||
    identity.designation === "ASSIGNED_REVIEWER"
  ) {
    return { id: { in: [] } };
  }

  const activeScopes = (actor.jurisdictionScopes || []).filter((s) =>
    isJurisdictionScopeActive(s, now)
  );
  if (activeScopes.length === 0) {
    return { id: { in: [] } };
  }

  if (activeScopes.some((s) => s.scopeType === "GLOBAL")) {
    return {};
  }

  const orClauses: Array<Record<string, unknown>> = [];
  for (const s of activeScopes) {
    if (s.scopeType === "INSTITUTION" && s.institutionId) {
      orClauses.push({ id: s.institutionId });
    } else if (s.scopeType === "REGION" && s.regionCode) {
      orClauses.push({
        regionCode: { equals: s.regionCode.trim(), mode: "insensitive" },
      });
    } else if (s.scopeType === "STATE" && s.state) {
      orClauses.push({
        state: { equals: s.state.trim(), mode: "insensitive" },
      });
    } else if (s.scopeType === "DISTRICT" && s.district) {
      orClauses.push(
        s.state
          ? {
              AND: [
                { district: { equals: s.district.trim(), mode: "insensitive" } },
                { state: { equals: s.state.trim(), mode: "insensitive" } },
              ],
            }
          : { district: { equals: s.district.trim(), mode: "insensitive" } }
      );
    }
  }

  if (orClauses.length === 0) {
    return { id: { in: [] } };
  }

  return orClauses.length === 1 ? orClauses[0] : { OR: orClauses };
}
