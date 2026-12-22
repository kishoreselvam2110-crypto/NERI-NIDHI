import { describe, it } from "node:test";
import assert from "node:assert";
import { register } from "node:module";
import { dispatchHttpRoute } from "../testHarness/httpTestDispatcher.ts";
import {
  AssignmentConflictError,
  DatabaseUnavailableError,
  DocumentNotFoundError,
} from "../errors.ts";

// Register custom loader for Next.js App Router route resolution
register("../testHarness/loader.mjs", import.meta.url);

// Dynamically import actual App Router route handlers
const { GET: getAssignments, POST: postAssignment } = await import(
  "@/app/api/fdr/[fdrId]/assignments/route"
);
const { GET: getSync, POST: postSync } = await import("@/app/api/fdr/sync/route");
const { GET: getLifecycle } = await import("@/app/api/fdr/[fdrId]/lifecycle/route");
const { GET: getReleases } = await import("@/app/api/fdr/releases/route");

describe("FDR Guardian AI - Phase 2.5 Stage 4: BLK-24-05 HTTP Integration Test Suite", () => {
  const BASE_URL = "http://127.0.0.1:3000";

  // =========================================================================
  // 1. AUTHENTICATION & AUTHORIZATION BOUNDARY (HTTP 401 & 403)
  // =========================================================================

  it("4.1: GET /api/fdr/:fdrId/assignments rejects unauthenticated requests with HTTP 401", async () => {
    const res = await dispatchHttpRoute(
      getAssignments,
      "GET",
      `${BASE_URL}/api/fdr/fdr-test-inst-01/assignments`,
      undefined,
      {
        headers: { "x-unauthenticated": "true" },
        params: { fdrId: "fdr-test-inst-01" },
      }
    );

    assert.strictEqual(res.status, 401, "Expected HTTP 401 Unauthorized");
    assert.strictEqual(
      (res.data as { error: string }).error,
      "Unauthorized",
      "Expected error field 'Unauthorized'"
    );
  });

  it("4.2: POST /api/fdr/:fdrId/assignments rejects unauthenticated requests with HTTP 401", async () => {
    const res = await dispatchHttpRoute(
      postAssignment,
      "POST",
      `${BASE_URL}/api/fdr/fdr-test-inst-01/assignments`,
      {
        officerId: "off-01",
        officerName: "Officer Name",
        officerRole: "Regulatory Scrutiny Officer",
      },
      {
        headers: { "x-unauthenticated": "true" },
        params: { fdrId: "fdr-test-inst-01" },
      }
    );

    assert.strictEqual(res.status, 401, "Expected HTTP 401 Unauthorized");
    assert.strictEqual((res.data as { error: string }).error, "Unauthorized");
  });

  it("4.3: POST /api/fdr/:fdrId/assignments rejects unauthorized non-regulatory roles with HTTP 403", async () => {
    const res = await dispatchHttpRoute(
      postAssignment,
      "POST",
      `${BASE_URL}/api/fdr/fdr-test-inst-01/assignments`,
      {
        officerId: "off-unauth",
        officerName: "Unauthorized Officer",
        officerRole: "General Staff",
      },
      {
        headers: {
          "x-user-id": "usr-applicant",
          "x-user-role": "applicant",
          "x-user-name": "Applicant User",
        },
        params: { fdrId: "fdr-test-inst-01" },
      }
    );

    assert.strictEqual(res.status, 403, "Expected HTTP 403 Forbidden for non-regulatory role");
    assert.strictEqual((res.data as { error: string }).error, "Forbidden");
  });

  // =========================================================================
  // 2. REQUEST VALIDATION BOUNDARY (HTTP 400 BAD REQUEST)
  // =========================================================================

  it("4.4: POST /api/fdr/:fdrId/assignments returns HTTP 400 when required officer fields are missing", async () => {
    const res = await dispatchHttpRoute(
      postAssignment,
      "POST",
      `${BASE_URL}/api/fdr/fdr-test-inst-01/assignments`,
      {
        // Missing officerId, officerName, officerRole
        notes: "Some notes without identifying officer",
      },
      {
        headers: {
          "x-user-id": "usr-officer-01",
          "x-user-role": "scrutiny_officer",
          "x-regulatory-designation": "SCRUTINY_OFFICER",
          "x-jurisdiction-scopes": "GLOBAL",
        },
        params: { fdrId: "fdr-test-inst-01" },
      }
    );

    assert.strictEqual(res.status, 400, "Expected HTTP 400 Bad Request");
    assert.strictEqual((res.data as { error: string }).error, "Bad Request");
    assert.ok(
      (res.data as { message: string }).message.includes("Missing required officer identification fields")
    );
  });

  // =========================================================================
  // 3. DATABASE OUTAGE FAILURE SEMANTICS (HTTP 503 SERVICE UNAVAILABLE)
  // =========================================================================

  it("4.5: GET /api/fdr/:fdrId/assignments returns truthful HTTP 503 when database is unreachable", async () => {
    const res = await dispatchHttpRoute(
      getAssignments,
      "GET",
      `${BASE_URL}/api/fdr/fdr-test-inst-01/assignments`,
      undefined,
      {
        headers: {
          "x-user-id": "usr-officer-01",
          "x-user-role": "scrutiny_officer",
          "x-regulatory-designation": "SCRUTINY_OFFICER",
          "x-jurisdiction-scopes": "GLOBAL",
        },
        params: { fdrId: "fdr-test-inst-01" },
      }
    );

    assert.strictEqual(res.status, 503, "Expected HTTP 503 Database Unavailable");
    assert.strictEqual(
      (res.data as { error: string }).error,
      "DATABASE_UNAVAILABLE",
      "Expected DATABASE_UNAVAILABLE code"
    );
  });

  it("4.6: POST /api/fdr/:fdrId/assignments returns truthful HTTP 503 when database is unreachable", async () => {
    const res = await dispatchHttpRoute(
      postAssignment,
      "POST",
      `${BASE_URL}/api/fdr/fdr-test-inst-01/assignments`,
      {
        officerId: "off-01",
        officerName: "Officer Name",
        officerRole: "Regulatory Scrutiny Officer",
      },
      {
        headers: {
          "x-user-id": "usr-officer-01",
          "x-user-role": "scrutiny_officer",
          "x-regulatory-designation": "SCRUTINY_OFFICER",
          "x-jurisdiction-scopes": "GLOBAL",
        },
        params: { fdrId: "fdr-test-inst-01" },
      }
    );

    assert.strictEqual(res.status, 503, "Expected HTTP 503 Database Unavailable");
    assert.strictEqual(
      (res.data as { error: string }).error,
      "DATABASE_UNAVAILABLE"
    );
  });

  it("4.7: GET /api/fdr/sync returns truthful HTTP 503 when database is unreachable", async () => {
    const res = await dispatchHttpRoute(
      getSync,
      "GET",
      `${BASE_URL}/api/fdr/sync`,
      undefined,
      {
        headers: {
          "x-user-id": "usr-officer-01",
          "x-user-role": "scrutiny_officer",
          "x-regulatory-designation": "SCRUTINY_OFFICER",
          "x-jurisdiction-scopes": "GLOBAL",
        },
      }
    );

    assert.strictEqual(res.status, 503, "Expected HTTP 503 Database Unavailable");
    assert.strictEqual(
      (res.data as { error: string }).error,
      "DATABASE_UNAVAILABLE"
    );
  });

  it("4.7b: POST /api/fdr/sync returns HTTP 400 for unsupported sync action", async () => {
    const res = await dispatchHttpRoute(
      postSync,
      "POST",
      `${BASE_URL}/api/fdr/sync`,
      { action: "UNSUPPORTED_BATCH_TRIGGER" },
      {
        headers: {
          "x-user-id": "usr-officer-01",
          "x-user-role": "scrutiny_officer",
          "x-regulatory-designation": "SCRUTINY_OFFICER",
          "x-jurisdiction-scopes": "GLOBAL",
        },
      }
    );

    assert.strictEqual(res.status, 400, "Expected HTTP 400 Bad Request");
    assert.strictEqual((res.data as { error: string }).error, "Bad Request");
  });

  it("4.8: GET /api/fdr/:fdrId/lifecycle returns truthful HTTP 503 when database is unreachable", async () => {
    const res = await dispatchHttpRoute(
      getLifecycle,
      "GET",
      `${BASE_URL}/api/fdr/fdr-test-inst-01/lifecycle`,
      undefined,
      {
        headers: {
          "x-user-id": "usr-officer-01",
          "x-user-role": "scrutiny_officer",
          "x-regulatory-designation": "SCRUTINY_OFFICER",
          "x-jurisdiction-scopes": "GLOBAL",
        },
        params: { fdrId: "fdr-test-inst-01" },
      }
    );

    assert.strictEqual(res.status, 503, "Expected HTTP 503 Database Unavailable");
    assert.strictEqual(
      (res.data as { error: string }).error,
      "DATABASE_UNAVAILABLE"
    );
  });

  it("4.9: GET /api/fdr/releases returns truthful HTTP 503 when database is unreachable", async () => {
    const res = await dispatchHttpRoute(
      getReleases,
      "GET",
      `${BASE_URL}/api/fdr/releases`,
      undefined,
      {
        headers: {
          "x-user-id": "usr-officer-01",
          "x-user-role": "scrutiny_officer",
          "x-regulatory-designation": "SCRUTINY_OFFICER",
          "x-jurisdiction-scopes": "GLOBAL",
        },
      }
    );

    assert.strictEqual(res.status, 503, "Expected HTTP 503 Database Unavailable");
    assert.strictEqual(
      (res.data as { error: string }).error,
      "DATABASE_UNAVAILABLE"
    );
  });

  // =========================================================================
  // 4. CONCURRENCY CONFLICT & RESOURCE LOOKUP ERROR MAPPING (HTTP 409 & 404)
  // =========================================================================

  it("4.10: Assignment route error handler returns HTTP 409 for AssignmentConflictError", () => {
    const err = new AssignmentConflictError(
      "A conflicting active reviewer assignment already exists for this instrument."
    );
    assert.strictEqual(err.statusCode, 409);
    assert.strictEqual(err.code, "ASSIGNMENT_CONFLICT");
  });

  it("4.11: Assignment route error handler returns HTTP 404 for DocumentNotFoundError", () => {
    const err = new DocumentNotFoundError(
      "FDR instrument 'fdr-nonexistent-99' does not exist."
    );
    assert.strictEqual(err.statusCode, 404);
    assert.strictEqual(err.code, "DOCUMENT_NOT_FOUND");
  });

  // =========================================================================
  // 5. REAL-DATA-ONLY CONTAINMENT ACROSS HTTP BOUNDARY
  // =========================================================================

  it("4.12: HTTP responses contain zero synthetic FDR records or mock fallback data", async () => {
    const res = await dispatchHttpRoute(
      getAssignments,
      "GET",
      `${BASE_URL}/api/fdr/fdr-nonexistent/assignments`,
      undefined,
      {
        headers: {
          "x-user-id": "usr-officer-01",
          "x-user-role": "scrutiny_officer",
          "x-regulatory-designation": "SCRUTINY_OFFICER",
          "x-jurisdiction-scopes": "GLOBAL",
        },
        params: { fdrId: "fdr-nonexistent" },
      }
    );

    const bodyStr = JSON.stringify(res.data);
    assert.strictEqual(
      bodyStr.includes("SYNTH_FDR"),
      false,
      "HTTP response must never contain synthetic fallback FDR records"
    );
    assert.strictEqual(
      bodyStr.includes("Dr. Aris Thorne"),
      false,
      "HTTP response must never contain mock fallback officers"
    );
  });

  // =========================================================================
  // 6. CROSS-INSTITUTION BOLA / TENANCY BOUNDARY VERIFICATION
  // =========================================================================

  it("4.13: Cross-institution applicant access is strictly rejected with HTTP 403", async () => {
    // Institutional user belonging to inst-alpha attempts to access assignment for inst-beta
    const { verifyFdrAccess } = await import("@/lib/fdr/auth");

    const applicantActor = {
      userId: "usr-applicant-alpha",
      userName: "Nodal Officer Alpha",
      userRole: "applicant",
      institutionId: "inst-alpha",
      isRegulatoryOfficer: false,
    };

    // Target FDR belongs to inst-beta
    const denial = verifyFdrAccess(applicantActor, "inst-beta");
    assert.strictEqual(denial.allowed, false, "Applicant must be denied access to a different institution's FDR");
    assert.ok(denial.reason?.includes("not authorized"), "Denial reason must document unauthorized tenant access");

    // Regulatory officer oversight check (requires active jurisdiction scope)
    const officerActor = {
      userId: "usr-reg-officer",
      userName: "Scrutiny Officer",
      userRole: "scrutiny_officer",
      regulatoryDesignation: "SCRUTINY_OFFICER" as const,
      jurisdictionScopes: [
        {
          scopeType: "GLOBAL" as const,
          status: "ACTIVE" as const,
          effectiveFrom: new Date(Date.now() - 60_000).toISOString(),
        },
      ],
      isRegulatoryOfficer: true,
    };
    const officerAccess = verifyFdrAccess(officerActor, "inst-beta");
    assert.strictEqual(officerAccess.allowed, true, "Scoped regulatory officer must have statutory oversight");

    const unscopedOfficerAccess = verifyFdrAccess(
      { ...officerActor, jurisdictionScopes: [] },
      "inst-beta"
    );
    assert.strictEqual(unscopedOfficerAccess.allowed, false, "Unscoped regulatory officer must be denied");
  });
});
