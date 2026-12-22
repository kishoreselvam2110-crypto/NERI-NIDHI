/**
 * Priority 1.5B.2 + 1.5B.2.1: Governance Schema & Additive Migration Hardening Verification Suite
 *
 * Pure offline unit verification (zero database connection or execution):
 * - Schema & migration DDL parity (16 enums, 31 models, 15 ON DELETE RESTRICT actor/renewal FKs)
 * - Direct SQL CHECK extraction & recursive-descent PostgreSQL Three-Valued Logic (3VL) evaluation
 * - Role/designation CHECK truth-table analysis without SQL UNKNOWN loopholes
 * - Release-request governanceVersion (1 vs 2) backfill, actor/timestamp completeness, chronology,
 *   prohibited future actors, pairwise SoD, committee escalation exception, and SQL NULL/UNKNOWN resistance
 * - Anti-bypass BEFORE INSERT OR UPDATE trigger invariants & provenance immutability checks
 */

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const ROOT = process.cwd();
const SCHEMA_PATH = path.join(ROOT, "prisma", "schema.prisma");
const MIGRATION_DIR = path.join(
  ROOT,
  "prisma",
  "migrations",
  "20261220172500_phase06_governance_rbac_sod_schema"
);
const MIGRATION_SQL_PATH = path.join(MIGRATION_DIR, "migration.sql");

type ThreeValued = true | false | null; // PostgreSQL TRUE, FALSE, UNKNOWN
type SqlScalar = string | number | null;
type SqlRow = Record<string, SqlScalar>;

// =========================================================================
// EXTRACT & PARSE REAL SQL CHECK EXPRESSIONS UNDER POSTGRESQL 3VL SEMANTICS
// =========================================================================

function extractSqlCheckExpression(sql: string, constraintName: string): string {
  const marker = `CONSTRAINT "${constraintName}" CHECK (`;
  const startIdx = sql.indexOf(marker);
  assert.ok(startIdx !== -1, `Missing constraint DDL for ${constraintName}`);

  let cursor = startIdx + marker.length;
  let depth = 1;
  let inSingleQuote = false;
  let inDoubleQuote = false;

  while (cursor < sql.length && depth > 0) {
    const ch = sql[cursor];
    if (inSingleQuote) {
      if (ch === "'" && sql[cursor + 1] === "'") {
        cursor += 2;
        continue;
      }
      if (ch === "'") inSingleQuote = false;
    } else if (inDoubleQuote) {
      if (ch === '"') inDoubleQuote = false;
    } else {
      if (ch === "'") inSingleQuote = true;
      else if (ch === '"') inDoubleQuote = true;
      else if (ch === "(") depth++;
      else if (ch === ")") depth--;
    }
    cursor++;
  }

  assert.strictEqual(depth, 0, `Unbalanced parentheses extracting ${constraintName}`);
  return sql.slice(startIdx + marker.length, cursor - 1).trim();
}

type Token =
  | { kind: "LPAREN" | "RPAREN" | "COMMA" }
  | { kind: "OP"; value: "=" | "<>" | ">=" }
  | { kind: "KW"; value: "AND" | "OR" | "NOT" | "IS" | "NULL" | "IN" }
  | { kind: "IDENT"; value: string }
  | { kind: "STRING"; value: string }
  | { kind: "NUMBER"; value: number };

function tokenizeSqlExpr(expr: string): Token[] {
  const tokens: Token[] = [];
  let i = 0;

  while (i < expr.length) {
    const ch = expr[i];
    if (/\s/.test(ch)) {
      i++;
      continue;
    }
    // Skip PostgreSQL type casts like ::"ReleaseRequestStatus" or ::text
    if (ch === ":" && expr[i + 1] === ":") {
      i += 2;
      if (expr[i] === '"') {
        i++;
        while (i < expr.length && expr[i] !== '"') i++;
        i++;
      } else {
        while (i < expr.length && /[A-Za-z0-9_]/.test(expr[i])) i++;
      }
      continue;
    }
    if (ch === "(") {
      tokens.push({ kind: "LPAREN" });
      i++;
      continue;
    }
    if (ch === ")") {
      tokens.push({ kind: "RPAREN" });
      i++;
      continue;
    }
    if (ch === ",") {
      tokens.push({ kind: "COMMA" });
      i++;
      continue;
    }
    if (ch === "<" && expr[i + 1] === ">") {
      tokens.push({ kind: "OP", value: "<>" });
      i += 2;
      continue;
    }
    if (ch === ">" && expr[i + 1] === "=") {
      tokens.push({ kind: "OP", value: ">=" });
      i += 2;
      continue;
    }
    if (ch === "=") {
      tokens.push({ kind: "OP", value: "=" });
      i++;
      continue;
    }
    if (ch === "'") {
      i++;
      let val = "";
      while (i < expr.length) {
        if (expr[i] === "'" && expr[i + 1] === "'") {
          val += "'";
          i += 2;
        } else if (expr[i] === "'") {
          i++;
          break;
        } else {
          val += expr[i++];
        }
      }
      tokens.push({ kind: "STRING", value: val });
      continue;
    }
    if (ch === '"') {
      i++;
      let ident = "";
      while (i < expr.length && expr[i] !== '"') {
        ident += expr[i++];
      }
      i++;
      tokens.push({ kind: "IDENT", value: ident });
      continue;
    }
    if (/[0-9]/.test(ch)) {
      let numStr = "";
      while (i < expr.length && /[0-9.]/.test(expr[i])) {
        numStr += expr[i++];
      }
      tokens.push({ kind: "NUMBER", value: Number(numStr) });
      continue;
    }
    if (/[A-Za-z_]/.test(ch)) {
      let word = "";
      while (i < expr.length && /[A-Za-z0-9_]/.test(expr[i])) {
        word += expr[i++];
      }
      const upper = word.toUpperCase();
      if (
        upper === "AND" ||
        upper === "OR" ||
        upper === "NOT" ||
        upper === "IS" ||
        upper === "NULL" ||
        upper === "IN"
      ) {
        tokens.push({ kind: "KW", value: upper });
      } else {
        throw new Error(`Unsupported bare SQL keyword in CHECK evaluator: ${word}`);
      }
      continue;
    }
    throw new Error(`Unexpected SQL token character '${ch}' at offset ${i}`);
  }
  return tokens;
}

type EvalValue = SqlScalar | boolean;

function toThreeValued(v: EvalValue): ThreeValued {
  if (v === null) return null;
  if (typeof v === "boolean") return v;
  throw new Error(`Expected SQL boolean/3VL value, got scalar '${String(v)}'`);
}

function sqlAnd(a: ThreeValued, b: ThreeValued): ThreeValued {
  if (a === false || b === false) return false;
  if (a === null || b === null) return null;
  return true;
}

function sqlOr(a: ThreeValued, b: ThreeValued): ThreeValued {
  if (a === true || b === true) return true;
  if (a === null || b === null) return null;
  return false;
}

function sqlNot(a: ThreeValued): ThreeValued {
  if (a === null) return null;
  return !a;
}

/**
 * Compiles a PostgreSQL CHECK expression extracted from migration.sql into a
 * strict PostgreSQL 3VL evaluator returning true | false | null (UNKNOWN).
 */
function compileSqlCheck3VL(expr: string): (row: SqlRow) => ThreeValued {
  const tokens = tokenizeSqlExpr(expr);

  return (row: SqlRow): ThreeValued => {
    let pos = 0;

    function peek(): Token | undefined {
      return tokens[pos];
    }

    function isPeekKw(kw: Extract<Token, { kind: "KW" }>["value"]): boolean {
      const tok = tokens[pos];
      return tok?.kind === "KW" && tok.value === kw;
    }

    function consume(): Token {
      const tok = tokens[pos];
      if (!tok) throw new Error("Unexpected end of SQL expression");
      pos++;
      return tok;
    }

    function parseOr(): EvalValue {
      let left = parseAnd();
      while (isPeekKw("OR")) {
        consume();
        const right = parseAnd();
        left = sqlOr(toThreeValued(left), toThreeValued(right));
      }
      return left;
    }

    function parseAnd(): EvalValue {
      let left = parseNot();
      while (isPeekKw("AND")) {
        consume();
        const right = parseNot();
        left = sqlAnd(toThreeValued(left), toThreeValued(right));
      }
      return left;
    }

    function parseNot(): EvalValue {
      if (isPeekKw("NOT")) {
        consume();
        return sqlNot(toThreeValued(parseNot()));
      }
      return parseComparison();
    }

    function parseComparison(): EvalValue {
      const left = parsePrimary();
      const next = peek();

      if (next?.kind === "KW" && next.value === "IS") {
        consume();
        if (isPeekKw("NOT")) {
          consume();
          const nul = consume();
          assert.strictEqual(nul.kind === "KW" && nul.value === "NULL", true);
          return left !== null;
        }
        const nul = consume();
        assert.strictEqual(nul.kind === "KW" && nul.value === "NULL", true);
        return left === null;
      }

      if (next?.kind === "KW" && next.value === "IN") {
        consume();
        const lp = consume();
        assert.strictEqual(lp.kind, "LPAREN");
        const items: EvalValue[] = [];
        while (peek()?.kind !== "RPAREN") {
          items.push(parsePrimary());
          if (peek()?.kind === "COMMA") consume();
        }
        consume(); // RPAREN
        if (left === null) return null;
        let sawNull = false;
        for (const item of items) {
          if (item === null) sawNull = true;
          else if (item === left) return true;
        }
        return sawNull ? null : false;
      }

      if (next?.kind === "OP") {
        const op = consume();
        assert.strictEqual(op.kind, "OP");
        const right = parsePrimary();
        if (left === null || right === null) return null;
        if (op.value === "=") return left === right;
        if (op.value === "<>") return left !== right;
        if (op.value === ">=") return left >= right;
      }

      return left;
    }

    function parsePrimary(): EvalValue {
      const tok = consume();
      if (tok.kind === "LPAREN") {
        const inner = parseOr();
        const rp = consume();
        assert.strictEqual(rp.kind, "RPAREN");
        return inner;
      }
      if (tok.kind === "IDENT") {
        if (!(tok.value in row)) {
          throw new Error(`SQL test row missing column '${tok.value}'`);
        }
        return row[tok.value];
      }
      if (tok.kind === "STRING") return tok.value;
      if (tok.kind === "NUMBER") return tok.value;
      if (tok.kind === "KW" && tok.value === "NULL") return null;
      throw new Error(`Unexpected token in SQL primary expression: ${JSON.stringify(tok)}`);
    }

    const result = toThreeValued(parseOr());
    assert.strictEqual(pos, tokens.length, `Unparsed trailing tokens in CHECK expression`);
    return result;
  };
}

// =========================================================================
// TEST FIXTURE BUILDERS & TRIGGER MIRROR FOR ANTI-BYPASS CHECKS
// =========================================================================

const ACTUAL_RELEASE_STATUSES = [
  "SUBMITTED",
  "UNDER_SCRUTINY",
  "COMMITTEE_REVIEW",
  "APPROVED",
  "REJECTED",
  "DISBURSED",
] as const;

type ReleaseStatus = (typeof ACTUAL_RELEASE_STATUSES)[number];

interface ReleaseRowFixture {
  status: string | null;
  governanceVersion: number | null;
  submissionDate: string | null;
  submittedByUserId: string | null;
  scrutinizedByUserId: string | null;
  scrutinizedAt: string | null;
  approvedByUserId: string | null;
  approvedAt: string | null;
  rejectedByUserId: string | null;
  rejectedAt: string | null;
  disbursedByUserId: string | null;
  disbursedAt: string | null;
}

const T0 = "2026-12-20T09:00:00.000Z";
const T1 = "2026-12-20T10:00:00.000Z";
const T2 = "2026-12-20T11:00:00.000Z";
const T3 = "2026-12-20T12:00:00.000Z";

function makeValidGovernedRow(status: ReleaseStatus, rejectedViaScrutiny = true): ReleaseRowFixture {
  const base: ReleaseRowFixture = {
    status,
    governanceVersion: 2,
    submissionDate: T0,
    submittedByUserId: "user-submitter",
    scrutinizedByUserId: null,
    scrutinizedAt: null,
    approvedByUserId: null,
    approvedAt: null,
    rejectedByUserId: null,
    rejectedAt: null,
    disbursedByUserId: null,
    disbursedAt: null,
  };

  if (status === "UNDER_SCRUTINY" || status === "COMMITTEE_REVIEW") {
    base.scrutinizedByUserId = "user-scrutinizer";
    base.scrutinizedAt = T1;
  } else if (status === "APPROVED") {
    base.scrutinizedByUserId = "user-scrutinizer";
    base.scrutinizedAt = T1;
    base.approvedByUserId = "user-approver";
    base.approvedAt = T2;
  } else if (status === "REJECTED") {
    if (rejectedViaScrutiny) {
      base.scrutinizedByUserId = "user-scrutinizer";
      base.scrutinizedAt = T1;
    }
    base.rejectedByUserId = "user-rejector";
    base.rejectedAt = T2;
  } else if (status === "DISBURSED") {
    base.scrutinizedByUserId = "user-scrutinizer";
    base.scrutinizedAt = T1;
    base.approvedByUserId = "user-approver";
    base.approvedAt = T2;
    base.disbursedByUserId = "user-disburser";
    base.disbursedAt = T3;
  }
  return base;
}

function makeLegacyUnattributedRow(status: ReleaseStatus): ReleaseRowFixture {
  return {
    status,
    governanceVersion: 1,
    submissionDate: T0,
    submittedByUserId: null,
    scrutinizedByUserId: null,
    scrutinizedAt: null,
    approvedByUserId: null,
    approvedAt: null,
    rejectedByUserId: null,
    rejectedAt: null,
    disbursedByUserId: null,
    disbursedAt: null,
  };
}

/**
 * Evaluates every release-request CHECK constraint directly from migration.sql
 * and asserts NO CHECK expression ever yields SQL UNKNOWN (null).
 */
function evaluateAllReleaseChecksStrictly(
  evaluators: Array<{ name: string; fn: (row: SqlRow) => ThreeValued }>,
  row: ReleaseRowFixture
): { accepted: boolean; failedCheck: string | null } {
  const sqlRow: SqlRow = { ...row };
  for (const { name, fn } of evaluators) {
    const res = fn(sqlRow);
    assert.notStrictEqual(
      res,
      null,
      `SQL CHECK '${name}' evaluated to UNKNOWN (null) on row ${JSON.stringify(row)}`
    );
    if (res === false) {
      return { accepted: false, failedCheck: name };
    }
  }
  return { accepted: true, failedCheck: null };
}

describe("Priority 1.5B.2 + 1.5B.2.1: Governance Schema & Hardened Migration Verification", () => {
  const schema = fs.readFileSync(SCHEMA_PATH, "utf8");
  const sql = fs.readFileSync(MIGRATION_SQL_PATH, "utf8");

  const evalUserRoleCheck = compileSqlCheck3VL(
    extractSqlCheckExpression(sql, "users_role_designation_consistency_chk")
  );
  const releaseChecks = [
    "fdr_release_requests_governance_version_chk",
    "fdr_release_requests_sod_submitter_distinct_chk",
    "fdr_release_requests_sod_scrutinizer_approver_chk",
    "fdr_release_requests_sod_scrutinizer_disburser_chk",
    "fdr_release_requests_sod_approver_disburser_chk",
    "fdr_release_requests_actor_timestamp_pair_chk",
    "fdr_release_requests_stage_actor_consistency_chk",
  ].map((name) => ({
    name,
    fn: compileSqlCheck3VL(extractSqlCheckExpression(sql, name)),
  }));

  it("1. Reconciles exact 16 enums and 31 models in prisma/schema.prisma including hardened release fields", () => {
    const enumMatches = [...schema.matchAll(/^enum\s+(\w+)\s+\{/gm)].map((m) => m[1]);
    const modelMatches = [...schema.matchAll(/^model\s+(\w+)\s+\{/gm)].map((m) => m[1]);

    assert.strictEqual(enumMatches.length, 16, `Expected 16 enums, got ${enumMatches.length}`);
    assert.strictEqual(modelMatches.length, 31, `Expected 31 models, got ${modelMatches.length}`);

    const releaseEnumBlock = schema.match(/enum ReleaseRequestStatus \{[\s\S]*?\n\}/)?.[0] ?? "";
    const parsedStatuses = [...releaseEnumBlock.matchAll(/^\s+([A-Z_]+)\s*$/gm)].map((m) => m[1]);
    assert.deepStrictEqual(parsedStatuses, [...ACTUAL_RELEASE_STATUSES]);

    const releaseModelBlock = schema.match(/model FdrReleaseRequest \{[\s\S]*?\n\}/)?.[0] ?? "";
    assert.match(releaseModelBlock, /governanceVersion\s+Int\s+@default\(2\)/);
    assert.match(releaseModelBlock, /rejectedByUserId\s+String\?/);
    assert.match(releaseModelBlock, /rejectedAt\s+DateTime\?/);
    assert.match(
      releaseModelBlock,
      /rejectedBy\s+User\?\s+@relation\("ReleaseRejector", fields: \[rejectedByUserId\], references: \[id\], onDelete: Restrict\)/
    );
  });

  it("2. Migration timestamp supersedes all 16 historical migrations and leaves prior migrations untouched", () => {
    const dirs = fs
      .readdirSync(path.join(ROOT, "prisma", "migrations"), { withFileTypes: true })
      .filter((d) => d.isDirectory())
      .map((d) => d.name)
      .sort();

    assert.strictEqual(dirs.length, 17);
    assert.strictEqual(dirs[dirs.length - 1], "20261220172500_phase06_governance_rbac_sod_schema");
    assert.strictEqual(dirs[dirs.length - 2], "20261207180000_phase05_forensic_pipeline_jobs");
  });

  it("3. Evaluates actual extracted users_role_designation_consistency_chk SQL cleanly across all 48 cells without UNKNOWN", () => {
    const allDesignations: Array<string | null> = [
      null,
      "SYSTEM_ADMIN",
      "SCRUTINY_OFFICER",
      "REGIONAL_DIRECTOR",
      "CENTRAL_AUDIT_INSPECTOR",
      "FINANCE_BANK_LIAISON",
      "ASSIGNED_REVIEWER",
      "EVC_FIELD_INSPECTOR",
    ];
    const scrutinyAllowed = new Set([
      "SCRUTINY_OFFICER",
      "REGIONAL_DIRECTOR",
      "CENTRAL_AUDIT_INSPECTOR",
      "FINANCE_BANK_LIAISON",
      "ASSIGNED_REVIEWER",
    ]);

    for (const role of [null, "applicant", "admin", "evc_inspector", "scrutiny_officer", "unknown_role"]) {
      for (const desig of allDesignations) {
        const res = evalUserRoleCheck({ role, regulatoryDesignation: desig });
        assert.notStrictEqual(
          res,
          null,
          `CHECK must be strictly two-valued for (${String(role)}, ${String(desig)})`
        );

        const expectedAllowed =
          (role === "applicant" && desig === null) ||
          (role === "admin" && desig === "SYSTEM_ADMIN") ||
          (role === "evc_inspector" && desig === "EVC_FIELD_INSPECTOR") ||
          (role === "scrutiny_officer" && desig !== null && scrutinyAllowed.has(desig));

        assert.strictEqual(
          res,
          expectedAllowed,
          `Unexpected CHECK result for (${String(role)}, ${String(desig)})`
        );
      }
    }

    assert.ok(
      sql.indexOf('SET "regulatoryDesignation" = CASE "role"') <
        sql.indexOf('ADD CONSTRAINT "users_role_designation_consistency_chk"'),
      "User designation backfill must execute before adding users_role_designation_consistency_chk"
    );
  });

  it("4. Preserves all 15 accountable governance/lineage actors with ON DELETE RESTRICT (and AuthSession/RevokedSession policies)", () => {
    const restrictedFks = [
      'institutions_verifiedByUserId_fkey" FOREIGN KEY ("verifiedByUserId") REFERENCES "users"("id") ON DELETE RESTRICT',
      'user_institution_memberships_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE RESTRICT',
      'user_institution_memberships_invitedByUserId_fkey" FOREIGN KEY ("invitedByUserId") REFERENCES "users"("id") ON DELETE RESTRICT',
      'user_institution_memberships_approvedByUserId_fkey" FOREIGN KEY ("approvedByUserId") REFERENCES "users"("id") ON DELETE RESTRICT',
      'user_institution_memberships_revokedByUserId_fkey" FOREIGN KEY ("revokedByUserId") REFERENCES "users"("id") ON DELETE RESTRICT',
      'regulatory_jurisdiction_scopes_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE RESTRICT',
      'regulatory_jurisdiction_scopes_grantedByUserId_fkey" FOREIGN KEY ("grantedByUserId") REFERENCES "users"("id") ON DELETE RESTRICT',
      'fdr_instruments_createdByUserId_fkey" FOREIGN KEY ("createdByUserId") REFERENCES "users"("id") ON DELETE RESTRICT',
      'fdr_assignments_reviewerUserId_fkey" FOREIGN KEY ("reviewerUserId") REFERENCES "users"("id") ON DELETE RESTRICT',
      'fdr_renewal_requests_replacementFdrId_fkey" FOREIGN KEY ("replacementFdrId") REFERENCES "fdr_instruments"("id") ON DELETE RESTRICT',
      'fdr_release_requests_submittedByUserId_fkey" FOREIGN KEY ("submittedByUserId") REFERENCES "users"("id") ON DELETE RESTRICT',
      'fdr_release_requests_scrutinizedByUserId_fkey" FOREIGN KEY ("scrutinizedByUserId") REFERENCES "users"("id") ON DELETE RESTRICT',
      'fdr_release_requests_approvedByUserId_fkey" FOREIGN KEY ("approvedByUserId") REFERENCES "users"("id") ON DELETE RESTRICT',
      'fdr_release_requests_rejectedByUserId_fkey" FOREIGN KEY ("rejectedByUserId") REFERENCES "users"("id") ON DELETE RESTRICT',
      'fdr_release_requests_disbursedByUserId_fkey" FOREIGN KEY ("disbursedByUserId") REFERENCES "users"("id") ON DELETE RESTRICT',
    ];

    const normalizedSql = sql.replace(/\s+/g, " ");
    for (const fkFragment of restrictedFks) {
      assert.ok(
        normalizedSql.includes(fkFragment),
        `Expected ON DELETE RESTRICT FK missing in migration.sql: ${fkFragment}`
      );
    }

    const authSessionBlock = schema.match(/model AuthSession \{[\s\S]*?\n\}/)?.[0] ?? "";
    const revokedSessionBlock = schema.match(/model RevokedSession \{[\s\S]*?\n\}/)?.[0] ?? "";
    assert.match(
      authSessionBlock,
      /user\s+User\s+@relation\(fields:\s*\[userId\],\s*references:\s*\[id\],\s*onDelete:\s*Cascade\)/
    );
    assert.match(
      revokedSessionBlock,
      /user\s+User\?\s+@relation\(fields:\s*\[userId\],\s*references:\s*\[id\],\s*onDelete:\s*SetNull\)/
    );
  });

  it("5. Enforces no-default membershipRole, partial unique indexes, non-global jurisdiction backfill, and renewal self-guard", () => {
    assert.match(schema, /membershipRole\s+InstitutionMembershipRole\s*\r?\n\s+status\s+MembershipStatus/);
    assert.match(sql, /"membershipRole" "InstitutionMembershipRole" NOT NULL,/);
    assert.match(
      sql,
      /CREATE UNIQUE INDEX "user_institution_memberships_open_stint_unique_idx"\s+ON "user_institution_memberships"\("userId", "institutionId"\)\s+WHERE "status" IN \('PENDING', 'ACTIVE', 'SUSPENDED'\);/
    );
    assert.match(
      sql,
      /CREATE UNIQUE INDEX "user_institution_memberships_primary_active_unique_idx"\s+ON "user_institution_memberships"\("userId"\)\s+WHERE "isPrimary" = true AND "status" = 'ACTIVE';/
    );
    assert.doesNotMatch(sql, /INSERT INTO "regulatory_jurisdiction_scopes"/i);
    assert.match(
      sql,
      /UPDATE "institutions"[\s\S]*?'LEGACY_MIGRATED'::"InstitutionRegistrationProvenance"[\s\S]*?'PENDING_VERIFICATION'::"InstitutionVerificationStatus"/
    );
    assert.match(
      sql,
      /CREATE UNIQUE INDEX "fdr_renewal_requests_replacementFdrId_unique_idx"\s+ON "fdr_renewal_requests"\("replacementFdrId"\)\s+WHERE "replacementFdrId" IS NOT NULL;/
    );
    assert.match(
      sql,
      /CONSTRAINT "fdr_renewal_requests_no_self_replacement_chk" CHECK \(\s*"replacementFdrId" IS NULL OR "replacementFdrId" <> "fdrId"\s*\)/
    );
  });

  it("6. Accepts all 6 valid governed ReleaseRequestStatus states and both REJECTED paths", () => {
    for (const status of ACTUAL_RELEASE_STATUSES) {
      const res = evaluateAllReleaseChecksStrictly(releaseChecks, makeValidGovernedRow(status, true));
      assert.strictEqual(res.accepted, true, `Expected governed ${status} to pass, failed on ${res.failedCheck}`);
    }

    // Direct triage rejection from SUBMITTED (no scrutinizedByUserId / scrutinizedAt yet)
    const directReject = evaluateAllReleaseChecksStrictly(
      releaseChecks,
      makeValidGovernedRow("REJECTED", false)
    );
    assert.strictEqual(directReject.accepted, true);
  });

  it("7. Blocks missing current-stage actors, missing timestamps, missing prior-stage actors, and prohibited future actors", () => {
    // SUBMITTED missing submittedByUserId or having future actors
    assert.strictEqual(
      evaluateAllReleaseChecksStrictly(releaseChecks, {
        ...makeValidGovernedRow("SUBMITTED"),
        submittedByUserId: null,
      }).accepted,
      false
    );
    assert.strictEqual(
      evaluateAllReleaseChecksStrictly(releaseChecks, {
        ...makeValidGovernedRow("SUBMITTED"),
        submissionDate: null,
      }).accepted,
      false
    );

    // UNDER_SCRUTINY & COMMITTEE_REVIEW missing submitter or scrutiny provenance
    for (const stage of ["UNDER_SCRUTINY", "COMMITTEE_REVIEW"] as const) {
      assert.strictEqual(
        evaluateAllReleaseChecksStrictly(releaseChecks, {
          ...makeValidGovernedRow(stage),
          submittedByUserId: null,
        }).accepted,
        false
      );
      assert.strictEqual(
        evaluateAllReleaseChecksStrictly(releaseChecks, {
          ...makeValidGovernedRow(stage),
          scrutinizedByUserId: null,
          scrutinizedAt: null,
        }).accepted,
        false
      );
      assert.strictEqual(
        evaluateAllReleaseChecksStrictly(releaseChecks, {
          ...makeValidGovernedRow(stage),
          approvedByUserId: "user-approver",
          approvedAt: T2,
        }).accepted,
        false
      );
    }

    // APPROVED missing approver, timestamp, scrutinizer, or submitter, or having future disburser
    for (const mutation of [
      { approvedByUserId: null, approvedAt: null },
      { approvedAt: null },
      { approvedByUserId: null },
      { scrutinizedByUserId: null, scrutinizedAt: null },
      { submittedByUserId: null },
      { rejectedByUserId: "user-rejector", rejectedAt: T2 },
      { disbursedByUserId: "user-disburser", disbursedAt: T3 },
    ] satisfies Array<Partial<ReleaseRowFixture>>) {
      assert.strictEqual(
        evaluateAllReleaseChecksStrictly(releaseChecks, {
          ...makeValidGovernedRow("APPROVED"),
          ...mutation,
        }).accepted,
        false,
        `APPROVED must reject mutation ${JSON.stringify(mutation)}`
      );
    }

    // DISBURSED missing any of the 4 stage actors or timestamps, or having rejectedByUserId
    for (const mutation of [
      { disbursedByUserId: null, disbursedAt: null },
      { disbursedAt: null },
      { disbursedByUserId: null },
      { approvedByUserId: null, approvedAt: null },
      { scrutinizedByUserId: null, scrutinizedAt: null },
      { submittedByUserId: null },
      { rejectedByUserId: "user-rejector", rejectedAt: T3 },
    ] satisfies Array<Partial<ReleaseRowFixture>>) {
      assert.strictEqual(
        evaluateAllReleaseChecksStrictly(releaseChecks, {
          ...makeValidGovernedRow("DISBURSED"),
          ...mutation,
        }).accepted,
        false,
        `DISBURSED must reject mutation ${JSON.stringify(mutation)}`
      );
    }

    // REJECTED missing rejectedByUserId, rejectedAt, or submittedByUserId, or having approved/disbursed actors
    for (const mutation of [
      { rejectedByUserId: null, rejectedAt: null },
      { rejectedAt: null },
      { submittedByUserId: null },
      { approvedByUserId: "user-approver", approvedAt: T2 },
      { disbursedByUserId: "user-disburser", disbursedAt: T3 },
    ] satisfies Array<Partial<ReleaseRowFixture>>) {
      assert.strictEqual(
        evaluateAllReleaseChecksStrictly(releaseChecks, {
          ...makeValidGovernedRow("REJECTED"),
          ...mutation,
        }).accepted,
        false,
        `REJECTED must reject mutation ${JSON.stringify(mutation)}`
      );
    }
  });

  it("8. Rejects actor/timestamp pairing mismatches and backward timestamp chronology", () => {
    // Pair mismatches
    const pairs: Array<[keyof ReleaseRowFixture, keyof ReleaseRowFixture, ReleaseStatus]> = [
      ["scrutinizedByUserId", "scrutinizedAt", "UNDER_SCRUTINY"],
      ["approvedByUserId", "approvedAt", "APPROVED"],
      ["rejectedByUserId", "rejectedAt", "REJECTED"],
      ["disbursedByUserId", "disbursedAt", "DISBURSED"],
    ];
    for (const [actorField, tsField, stage] of pairs) {
      const valid = makeValidGovernedRow(stage);
      assert.strictEqual(
        evaluateAllReleaseChecksStrictly(releaseChecks, { ...valid, [tsField]: null }).accepted,
        false
      );
      assert.strictEqual(
        evaluateAllReleaseChecksStrictly(releaseChecks, { ...valid, [actorField]: null }).accepted,
        false
      );
    }

    // Chronological violations (approvedAt < scrutinizedAt, rejectedAt < scrutinizedAt, disbursedAt < approvedAt)
    assert.strictEqual(
      evaluateAllReleaseChecksStrictly(releaseChecks, {
        ...makeValidGovernedRow("APPROVED"),
        scrutinizedAt: T2,
        approvedAt: T1,
      }).accepted,
      false
    );
    assert.strictEqual(
      evaluateAllReleaseChecksStrictly(releaseChecks, {
        ...makeValidGovernedRow("REJECTED", true),
        scrutinizedAt: T2,
        rejectedAt: T1,
      }).accepted,
      false
    );
    assert.strictEqual(
      evaluateAllReleaseChecksStrictly(releaseChecks, {
        ...makeValidGovernedRow("DISBURSED"),
        approvedAt: T3,
        disbursedAt: T2,
      }).accepted,
      false
    );
  });

  it("9. Enforces all prohibited pairwise SoD rules including v2 scrutinizer=approver closure while permitting scrutinizer=rejector", () => {
    // Prohibited pairs on governed v2 releases (no test relies on constraint names)
    const sodViolations: Array<{ desc: string; mut: Partial<ReleaseRowFixture>; stage: ReleaseStatus }> = [
      {
        desc: "submitter = scrutinizer",
        stage: "UNDER_SCRUTINY",
        mut: { scrutinizedByUserId: "user-submitter" },
      },
      {
        desc: "submitter = approver",
        stage: "APPROVED",
        mut: { approvedByUserId: "user-submitter" },
      },
      {
        desc: "submitter = rejector",
        stage: "REJECTED",
        mut: { rejectedByUserId: "user-submitter" },
      },
      {
        desc: "submitter = disburser",
        stage: "DISBURSED",
        mut: { disbursedByUserId: "user-submitter" },
      },
      {
        desc: "scrutinizer = approver (APPROVED, committee override disabled)",
        stage: "APPROVED",
        mut: { approvedByUserId: "user-scrutinizer" },
      },
      {
        desc: "scrutinizer = approver (DISBURSED, committee override disabled)",
        stage: "DISBURSED",
        mut: { approvedByUserId: "user-scrutinizer", disbursedByUserId: "user-disburser" },
      },
      {
        desc: "scrutinizer = disburser",
        stage: "DISBURSED",
        mut: { disbursedByUserId: "user-scrutinizer" },
      },
      {
        desc: "approver = disburser",
        stage: "DISBURSED",
        mut: { disbursedByUserId: "user-approver" },
      },
      {
        desc: "scrutinizer = approver = disburser",
        stage: "DISBURSED",
        mut: { approvedByUserId: "user-scrutinizer", disbursedByUserId: "user-scrutinizer" },
      },
    ];

    for (const { desc, mut, stage } of sodViolations) {
      const res = evaluateAllReleaseChecksStrictly(releaseChecks, {
        ...makeValidGovernedRow(stage),
        ...mut,
      });
      assert.strictEqual(res.accepted, false, `SoD pair '${desc}' must be rejected`);
    }

    // Permitted: scrutinizer = rejector (triage/scrutiny rejection of defective petition)
    assert.strictEqual(
      evaluateAllReleaseChecksStrictly(releaseChecks, {
        ...makeValidGovernedRow("REJECTED", true),
        rejectedByUserId: "user-scrutinizer",
      }).accepted,
      true
    );
  });

  it("10. Preserves historical v1 rows (including pre-existing scrutinizer=approver at rest) while blocking v2 upgrades & SQL NULL/UNKNOWN", () => {
    // Legacy rows across all 6 statuses pass cleanly at rest without fabricated actors
    for (const status of ACTUAL_RELEASE_STATUSES) {
      assert.strictEqual(
        evaluateAllReleaseChecksStrictly(releaseChecks, makeLegacyUnattributedRow(status)).accepted,
        true,
        `Legacy unattributed row in status ${status} must remain valid at rest`
      );
    }

    // Pre-existing legacy v1 APPROVED/DISBURSED row that historically had scrutinizedByUserId = approvedByUserId
    // retains its provenance at rest without rewriting actors (trigger still blocks advancing it forward)
    assert.strictEqual(
      evaluateAllReleaseChecksStrictly(releaseChecks, {
        ...makeLegacyUnattributedRow("APPROVED"),
        scrutinizedByUserId: "legacy-same-actor",
        scrutinizedAt: T1,
        approvedByUserId: "legacy-same-actor",
        approvedAt: T2,
      }).accepted,
      true
    );
    assert.strictEqual(
      evaluateAllReleaseChecksStrictly(releaseChecks, {
        ...makeLegacyUnattributedRow("DISBURSED"),
        scrutinizedByUserId: "legacy-same-actor",
        scrutinizedAt: T1,
        approvedByUserId: "legacy-same-actor",
        approvedAt: T2,
        disbursedByUserId: "legacy-disburser",
        disbursedAt: T3,
      }).accepted,
      true
    );
    // Promoting that historical-equality row to governanceVersion = 2 MUST be rejected by CHECK
    assert.strictEqual(
      evaluateAllReleaseChecksStrictly(releaseChecks, {
        ...makeValidGovernedRow("DISBURSED"),
        scrutinizedByUserId: "legacy-same-actor",
        approvedByUserId: "legacy-same-actor",
      }).accepted,
      false
    );

    // Legacy row transitioning APPROVED -> DISBURSED post-migration with pre-migration approvedByUserId=NULL works
    assert.strictEqual(
      evaluateAllReleaseChecksStrictly(releaseChecks, {
        ...makeLegacyUnattributedRow("DISBURSED"),
        disbursedByUserId: "user-disburser",
        disbursedAt: T3,
      }).accepted,
      true
    );

    // Legacy row STILL enforces prohibited future actors and pairwise SoD when actors are populated
    assert.strictEqual(
      evaluateAllReleaseChecksStrictly(releaseChecks, {
        ...makeLegacyUnattributedRow("APPROVED"),
        disbursedByUserId: "user-disburser",
        disbursedAt: T3,
      }).accepted,
      false
    );
    assert.strictEqual(
      evaluateAllReleaseChecksStrictly(releaseChecks, {
        ...makeLegacyUnattributedRow("DISBURSED"),
        approvedByUserId: "user-a",
        approvedAt: T2,
        disbursedByUserId: "user-a",
        disbursedAt: T3,
      }).accepted,
      false
    );

    // Invalid governanceVersion & SQL NULL/UNKNOWN resistance
    for (const badVersion of [null, 0, 3]) {
      assert.strictEqual(
        evaluateAllReleaseChecksStrictly(releaseChecks, {
          ...makeValidGovernedRow("APPROVED"),
          governanceVersion: badVersion,
        }).accepted,
        false
      );
    }
    assert.strictEqual(
      evaluateAllReleaseChecksStrictly(releaseChecks, {
        ...makeValidGovernedRow("APPROVED"),
        status: null,
      }).accepted,
      false
    );
    assert.strictEqual(
      evaluateAllReleaseChecksStrictly(releaseChecks, {
        ...makeValidGovernedRow("APPROVED"),
        status: "UNRECOGNIZED_STATUS",
      }).accepted,
      false
    );
  });

  it("11. Verifies backfill order and anti-bypass BEFORE INSERT OR UPDATE trigger invariants including committee closure", () => {
    const backfillIdx = sql.indexOf('UPDATE "fdr_release_requests"');
    const checkIdx = sql.indexOf('ADD CONSTRAINT "fdr_release_requests_stage_actor_consistency_chk"');
    const triggerIdx = sql.indexOf('CREATE TRIGGER "fdr_release_requests_governance_guard_trg"');

    assert.ok(backfillIdx !== -1 && checkIdx !== -1 && triggerIdx !== -1);
    assert.ok(
      backfillIdx < checkIdx && checkIdx < triggerIdx,
      "Legacy backfill must run BEFORE CHECK constraints, and trigger must attach AFTER backfill"
    );

    const fnStart = sql.indexOf('CREATE OR REPLACE FUNCTION "fdr_release_requests_enforce_governance_write"()');
    const fnEnd = sql.indexOf("CREATE TRIGGER", fnStart);
    const triggerSql = sql.slice(fnStart, fnEnd);

    // Anti-bypass protections present inside SQL trigger DDL
    assert.match(triggerSql, /IF TG_OP = 'INSERT'[\s\S]*?NEW\."governanceVersion" IS DISTINCT FROM 2/);
    assert.match(
      triggerSql,
      /IF TG_OP = 'INSERT'[\s\S]*?NEW\."scrutinizedByUserId" = NEW\."approvedByUserId"/
    );
    assert.match(triggerSql, /OLD\."governanceVersion" = 2 AND NEW\."governanceVersion" IS DISTINCT FROM 2/);
    assert.match(
      triggerSql,
      /NEW\."governanceVersion" IS DISTINCT FROM 1[\s\S]*?NEW\."status" IS DISTINCT FROM OLD\."status"[\s\S]*?NEW\."scrutinizedByUserId" = NEW\."approvedByUserId"|NEW\."scrutinizedByUserId" = NEW\."approvedByUserId"[\s\S]*?NEW\."status" IS DISTINCT FROM OLD\."status"/
    );
    const triggerAttachSql = sql.slice(triggerIdx);
    assert.match(triggerAttachSql, /BEFORE INSERT OR UPDATE ON "fdr_release_requests"/);

    for (const col of [
      "submissionDate",
      "submittedByUserId",
      "scrutinizedByUserId",
      "scrutinizedAt",
      "approvedByUserId",
      "approvedAt",
      "rejectedByUserId",
      "rejectedAt",
      "disbursedByUserId",
      "disbursedAt",
    ]) {
      assert.ok(
        triggerSql.includes(`OLD."${col}" IS NOT NULL AND NEW."${col}" IS DISTINCT FROM OLD."${col}"`),
        `Trigger must make '${col}' append-only / immutable once set`
      );
    }

    // Valid transition graph and mandatory current-stage actor checks on ALL status transitions
    assert.match(triggerSql, /WHEN 'SUBMITTED' THEN[\s\S]*?NOT IN \('UNDER_SCRUTINY', 'REJECTED'\)/);
    assert.match(triggerSql, /WHEN 'UNDER_SCRUTINY' THEN[\s\S]*?NOT IN \('COMMITTEE_REVIEW', 'REJECTED'\)/);
    assert.match(triggerSql, /WHEN 'COMMITTEE_REVIEW' THEN[\s\S]*?NOT IN \('APPROVED', 'REJECTED'\)/);
    assert.match(triggerSql, /WHEN 'APPROVED' THEN[\s\S]*?<> 'DISBURSED'/);
    assert.match(triggerSql, /ELSE[\s\S]*?terminal status/);
    assert.match(triggerSql, /IF NEW\."status"::text IN \('UNDER_SCRUTINY', 'COMMITTEE_REVIEW'\) THEN[\s\S]*?NEW\."scrutinizedByUserId" IS NULL OR NEW\."scrutinizedAt" IS NULL/);
    assert.match(triggerSql, /IF NEW\."status"::text = 'APPROVED' THEN[\s\S]*?NEW\."approvedByUserId" IS NULL OR NEW\."approvedAt" IS NULL/);
    assert.match(triggerSql, /IF NEW\."status"::text = 'REJECTED' THEN[\s\S]*?NEW\."rejectedByUserId" IS NULL OR NEW\."rejectedAt" IS NULL/);
    assert.match(triggerSql, /IF NEW\."status"::text = 'DISBURSED' THEN[\s\S]*?NEW\."disbursedByUserId" IS NULL OR NEW\."disbursedAt" IS NULL/);
  });
});
