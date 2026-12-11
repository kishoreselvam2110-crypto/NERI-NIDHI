import { describe, it } from "node:test";
import assert from "node:assert";
import { NextRequest } from "next/server.js";
import { middleware } from "../../../middleware.ts";

describe("FDR Guardian AI — Global Edge Security Middleware Suite", () => {
  it("M.1: Injects mandatory HTTP security headers (nosniff, DENY, strict-origin)", () => {
    const req = new NextRequest("http://localhost:3000/fdr");
    const res = middleware(req);

    assert.strictEqual(
      res.headers.get("x-content-type-options"),
      "nosniff",
      "X-Content-Type-Options must be nosniff"
    );
    assert.strictEqual(
      res.headers.get("x-frame-options"),
      "DENY",
      "X-Frame-Options must be DENY"
    );
    assert.strictEqual(
      res.headers.get("referrer-policy"),
      "strict-origin-when-cross-origin",
      "Referrer-Policy must be strict-origin-when-cross-origin"
    );
    assert.strictEqual(
      res.headers.get("permissions-policy"),
      "camera=(), microphone=(), geolocation=()",
      "Permissions-Policy must restrict sensitive APIs"
    );
  });

  it("M.2: Enforces strict Content-Security-Policy with frame-ancestors 'none'", () => {
    const req = new NextRequest("http://localhost:3000/api/fdr/test-123/documents");
    const res = middleware(req);

    const csp = res.headers.get("content-security-policy");
    assert.ok(csp, "Content-Security-Policy header must be present");
    assert.ok(csp.includes("default-src 'self'"), "CSP must include default-src 'self'");
    assert.ok(csp.includes("frame-ancestors 'none'"), "CSP must forbid iframe embedding");
    assert.ok(csp.includes("connect-src 'self'"), "CSP must restrict connect-src to 'self'");
    assert.ok(csp.includes("object-src 'none'"), "CSP must forbid object embeds");
  });

  it("M.2b: Production CSP enforces per-request cryptographic nonces and forbids 'unsafe-eval' / 'unsafe-inline' scripts", () => {
    const origEnv = process.env.NODE_ENV;
    try {
      (process.env as Record<string, string | undefined>).NODE_ENV = "production";
      const res1 = middleware(new NextRequest("https://fdr-guardian.gov.in/fdr"));
      const res2 = middleware(new NextRequest("https://fdr-guardian.gov.in/fdr"));

      const nonce1 = res1.headers.get("x-nonce");
      const nonce2 = res2.headers.get("x-nonce");
      const csp1 = res1.headers.get("content-security-policy") || "";

      assert.ok(nonce1 && nonce1.length >= 16, "Production response must carry cryptographic x-nonce");
      assert.notStrictEqual(nonce1, nonce2, "Every HTTP response must receive a unique CSP nonce");
      assert.ok(
        csp1.includes(`script-src 'self' 'nonce-${nonce1}'`),
        `Production script-src must enforce nonce: ${csp1}`
      );
      const scriptDirective = csp1.split(";").find((d) => d.trim().startsWith("script-src")) || "";
      assert.ok(!scriptDirective.includes("'unsafe-eval'"), "Production script-src must forbid 'unsafe-eval'");
      assert.ok(!scriptDirective.includes("'unsafe-inline'"), "Production script-src must forbid 'unsafe-inline'");
    } finally {
      (process.env as Record<string, string | undefined>).NODE_ENV = origEnv;
    }
  });

  it("M.3: Injects Strict-Transport-Security (HSTS) in production environment", () => {
    const origEnv = process.env.NODE_ENV;
    try {
      (process.env as Record<string, string | undefined>).NODE_ENV = "production";
      const req = new NextRequest("https://fdr-guardian.gov.in/fdr");
      const res = middleware(req);

      const hsts = res.headers.get("strict-transport-security");
      assert.ok(hsts, "HSTS must be active in production mode");
      assert.ok(hsts.includes("max-age=31536000"), "HSTS max-age must be at least 1 year");
      assert.ok(hsts.includes("includeSubDomains"), "HSTS must include subdomains");
      assert.ok(hsts.includes("preload"), "HSTS must include preload directive");
    } finally {
      (process.env as Record<string, string | undefined>).NODE_ENV = origEnv;
    }
  });

  it("M.4: Handles API CORS preflight OPTIONS requests securely", () => {
    const req = new NextRequest("http://localhost:3000/api/fdr/sync", {
      method: "OPTIONS",
      headers: {
        origin: "http://localhost:3000",
      },
    });

    const res = middleware(req);
    assert.strictEqual(res.status, 204, "OPTIONS request must return HTTP 204 No Content");
    assert.strictEqual(
      res.headers.get("access-control-allow-origin"),
      "http://localhost:3000"
    );
    assert.ok(res.headers.get("access-control-allow-methods")?.includes("GET"));
    assert.ok(res.headers.get("access-control-allow-methods")?.includes("POST"));
    assert.strictEqual(res.headers.get("access-control-allow-credentials"), "true");
  });
});
