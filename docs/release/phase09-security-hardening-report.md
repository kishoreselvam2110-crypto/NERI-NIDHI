# Phase 09D — Production Application Security Hardening Report

**Project:** FDR Guardian AI (SIH26265 — SIH 2026)  
**Branch:** `feature/fdr-ocr-ml`  
**Date:** 2026-12-09  

---

## 1. Content Security Policy (D.1)

### Remediation Implemented

- **`src/middleware.ts`:**
  - Replaced static `'unsafe-eval' 'unsafe-inline'` `script-src` in production with per-request cryptographic 128-bit nonces generated via `crypto.getRandomValues` (Edge-runtime safe base64 encoding).
  - Propagates `x-nonce` and the effective `Content-Security-Policy` onto incoming `NextResponse.next({ request: { headers: requestHeaders } })` request headers so Next.js 15 SSR automatically nonces framework hydration scripts, and sets `Content-Security-Policy` + `x-nonce` on response headers.
  - Strictly separates environment policies:
    - **Production (`NODE_ENV === "production"`):** `default-src 'self'; script-src 'self' 'nonce-<per-request-nonce>'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; connect-src 'self'; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'`
    - **Development (`NODE_ENV !== "production"`):** retains `'unsafe-eval' 'unsafe-inline'` on `script-src` only for local dev HMR/Fast Refresh.
  - Preserved defensive headers: `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: strict-origin-when-cross-origin`, `Permissions-Policy: camera=(), microphone=(), geolocation=()`, production `Strict-Transport-Security`, and origin-checked `OPTIONS` CORS behavior.
- **`src/app/layout.tsx`:**
  - Switched root layout to `export const dynamic = "force-dynamic"` and reads `x-nonce` via `await headers()`, attaching `nonce={nonce}` to the inline pre-hydration theme script.

### Effective Policy Verification

- `src/lib/fdr/__tests__/middlewareSecurityHeaders.test.ts` (`M.2b`) explicitly verifies `NODE_ENV="production"` issues distinct per-request nonces, embeds `'nonce-<val>'` in `script-src`, and rejects `'unsafe-eval'` and `'unsafe-inline'`.
- `npm run build` (`EXIT 0`) + `npm run test:e2e:browser` (`EXIT 0`, Chromium against `next start`) verified `/login` and all 12 `/fdr` workspaces hydrate cleanly under the production nonce CSP with zero console errors or CSP violations.

---

## 2. Secrets & Environment Audit (D.2)

- Audited all non-test source files for `AUTH_SECRET`, `FDR_AUTH_SECRET`, `SUPABASE_SERVICE_ROLE_KEY`, `DATABASE_URL`, and `NEXT_PUBLIC_` references.
- **Confirmed:** Zero `NEXT_PUBLIC_*` exposures of server credentials, storage keys, or database URLs. `SUPABASE_SERVICE_ROLE_KEY`, `DATABASE_URL`, `AUTH_SECRET`, `FDR_AUTH_SECRET`, and `FDR_STORAGE_SIGNING_SECRET` remain strictly server-only.
- Updated `src/lib/env.ts`, `src/lib/auth/session.ts`, and `src/lib/storage/signedAccess.ts` to consistently honor `FDR_AUTH_SECRET` alongside `AUTH_SECRET` / `NEXTAUTH_SECRET`, failing loudly in production if missing or under 32 characters.
- Updated `.env.example` with sanitized placeholders only (`AUTH_SECRET`, `FDR_AUTH_SECRET`, `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `ML_MAX_CONCURRENT_WORKERS`, `FDR_AUDIT_SHIPPING_PROVIDER=NOT_CONFIGURED`, `FDR_BANK_GATEWAY_MODE=NOT_CONFIGURED`).

---

## 3. Controlled ML Execution Boundary (D.3)

### Bottleneck Observed

Single cold spawn of `python ml-prototype/inference_worker.py` importing `joblib` and `scikit-learn` measured **`6,059 ms`** on this workstation. Under uncoordinated concurrent requests, stacked cold spawns exceeded the 15,000 ms safety timeout (`TIMEOUT`).

### Hardening Implemented

- **`ml-prototype/inference_worker.py`:** Added `--daemon` NDJSON stdin/stdout worker loop with content SHA-256 verification per call before cache lookup (`_MODEL_BUNDLE_CACHE`) so artifact file changes or checksum mismatches still fail closed. One-shot CLI invocation remains unchanged.
- **`src/lib/fdr/mlScreeningService.ts`:**
  - Added bounded FIFO concurrency semaphore (`ML_MAX_CONCURRENT_WORKERS`, default `1` warm worker, capped at `4`) plus controlled persistent worker lifecycle (`MAX_REQUESTS_PER_PERSISTENT_WORKER = 50`, `256 KB` stdout cap, `SIGTERM`/`SIGKILL` eviction on any timeout, crash, or malformed output, and `.unref()` idle TTL cleanup + `shutdownMlWorkerPool()`).
  - Non-commercial Kriyam models remain blocked by default (`BLOCKED_BY_LICENSE`), and all ML signals remain strictly advisory.

### Measured Test Results

`node --test src/lib/fdr/__tests__/middlewareSecurityHeaders.test.ts src/lib/fdr/__tests__/mlScreeningIntegration.test.ts` (`EXIT 0`, `10 passed`, `0 failed`):
- Edge security headers & production nonce CSP (`5/5` pass)
- Schema validation, fail-closed license/SHA-256/binary/timeout guards, reproducible `fdr_review_prioritizer` inference (`5,197 ms` initial cold load; `521.9 ms` for license + Track A/B verification; **`97.25 ms` total across 6 concurrent queued invocations**).
