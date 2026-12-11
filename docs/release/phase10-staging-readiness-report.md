# Phase 10C — Staging Deployment & Network Assessment Report

**Project:** FDR Guardian AI (SIH26265 — SIH 2026)  
**Branch:** `feature/fdr-ocr-ml`  
**Date:** 2026-12-09  

---

## 1. Current Deployment Architecture & Platform Assumptions

- **Framework & Configuration (`next.config.ts`):** Next.js `15.5.28` standard Node.js runtime (`next build` / `next start`). No static export (`output: "export"`), no `vercel.json`, `Dockerfile`, `fly.toml`, or `render.yaml` currently checked into the repository.
- **Recommended Hosting Model:** **Stateful Node.js container / VM** (rather than stateless serverless functions) because:
  1. Document ingestion routes (`src/app/api/fdr/[fdrId]/documents/route.ts`) enforce a **15 MB upload ceiling** (`MAX_FILE_SIZE_BYTES = 15 * 1024 * 1024`), which exceeds typical serverless 4.5 MB payload limits.
  2. Long-running **10-stage detached forensic jobs** (`enqueueDetachedForensicJobExecution` in `src/lib/fdr/forensicPipelineOrchestrator.ts`) execute asynchronously with `120,000 ms` lease windows, concurrency semaphore (`2`), `1 GiB` soft RSS guard, and `tesseract.js` WASM OCR (`eng.traineddata`).
  3. Experimental advisory ML triage (`src/lib/fdr/mlScreeningService.ts`) spawns a **persistent `--daemon` Python subprocess** (`ml-prototype/inference_worker.py`) under `ML_MAX_CONCURRENT_WORKERS`.

---

## 2. Runtime & Resource Requirements Verified

| Component | Verified Requirement |
|---|---|
| **Node.js Runtime** | Node.js `v24.13.0` verified locally (`v22` verified in CI workflow) |
| **Python Runtime & Packages** | Python `3.11.9` with `scikit-learn==1.5.0`, `joblib==1.4.2`, `numpy==1.26.4` for `inference_worker.py` |
| **OCR Assets** | `eng.traineddata` present in project root alongside `tesseract.js` `^7.0.0` |
| **Document Upload Bounds** | `15 MB` max file size, `36 MP` max pixels, `4096 px` max axis dimension, `20` PDF page ceiling |
| **Process Memory Budget** | `>= 2 GiB` container/VM RAM recommended (`1 GiB` worker RSS soft cap + Python ML worker + Chromium headless/WASM buffers if OCR runs concurrently) |
| **Persistent Filesystem** | **Not required in production** when `FDR_STORAGE_PROVIDER=supabase`: private uploads/diagnostics store in Supabase private buckets; session revocations and login rate limits store in PostgreSQL (`RevokedSession`, `AuthSession`, `AuthRateLimit`). Local `.next` build artifacts are read-only at runtime. |
| **Health Check & Restart Recovery** | No dedicated `/api/health` route currently exists; HTTP probe `/login` returns `200` on healthy startup. On restart, `recoverStaleForensicJobs()` reclaims expired `120s` DB leases cleanly, `shutdownMlWorkerPool()` cleans child workers, and `evaluateProductionReadiness()` validates critical posture. |

---

## 3. PostgreSQL & Supabase Storage Network Verification

Live DNS queries executed against the configured Supabase project hostports:

- **Direct PostgreSQL (`db.djpyafebswcydvexdqzc.supabase.co`):**
  - `Resolve-DnsName -Type A_AAAA` returned **only IPv6 `AAAA`**: `2406:da18:1691:a202:0:e3a7:7a85:4219` (TTL 30). **Zero IPv4 `A` records exist.**
- **Supabase HTTPS / Storage API (`djpyafebswcydvexdqzc.supabase.co`):**
  - `Resolve-DnsName -Type A_AAAA` returned **IPv4 `A` records**: `104.18.38.10`, `172.64.149.246`.

### Mandatory Deployment Gate
- If the chosen staging host **supports outbound IPv6**, direct port `5432` PostgreSQL connectivity works (verified by 71/71 live Supabase tests on this workstation).
- If the staging host is **IPv4-only** (common on standard Vercel/managed PaaS/corporate VPCs), direct connection to `db.djpyafebswcydvexdqzc.supabase.co:5432` **WILL FAIL**. An officially verified **IPv4-compatible Supabase Supavisor Session/Transaction Pooler URL** retrieved from the Supabase Dashboard must be supplied and tested prior to staging sign-off. No pooler hostname or credential is invented here.

---

## 4. Staging Environment Manifest (Names & Descriptions Only — Zero Secrets)

| Variable Name | Required | Purpose & Constraints |
|---|---|---|
| `NODE_ENV` | Yes | Must be `"production"` to enforce HTTPS/Secure session cookies, HSTS, and strict nonce CSP |
| `DATABASE_URL` | Yes | PostgreSQL runtime connection URL (IPv6 direct or verified Supabase Supavisor IPv4 pooler) |
| `AUTH_SECRET` or `FDR_AUTH_SECRET` | Yes | High-entropy random HMAC signing key (`>= 32` characters, never default dev secret) |
| `FDR_STORAGE_SIGNING_SECRET` | Recommended | Dedicated HMAC key (`>= 32` chars) for actor-bound document access URLs (falls back to `FDR_AUTH_SECRET`) |
| `AUTH_SECRET_ROTATION` | Optional | Comma-separated retired verification secrets during rolling key rotation |
| `FDR_STORAGE_PROVIDER` | Yes | Must be `"supabase"` in staging/production (enforces private buckets + MIME allowlist) |
| `SUPABASE_URL` | Yes | HTTPS Supabase project URL (server-side only; never `NEXT_PUBLIC_`) |
| `SUPABASE_SERVICE_ROLE_KEY` | Yes | Server-side Supabase service-role key for private Storage access (never exposed to client bundles) |
| `ENABLE_SYNTHETIC_DEMO_MODE` | Yes | Must be `"false"` in staging/production |
| `ML_SCREENING_ENABLED` | Optional | `"true"` to enable advisory triage prioritizer; `"false"` disables worker cleanly |
| `ML_ALLOW_NON_COMMERCIAL_RESEARCH` | Yes | Must be `"false"` in production/staging so `CC-BY-NC-4.0` Kriyam models remain `BLOCKED_BY_LICENSE` |
| `ML_MAX_CONCURRENT_WORKERS` | Optional | Bounded integer (`1`–`4`, default `1`) controlling Python worker concurrency |
| `ML_WORKER_REUSE` | Optional | Defaults to persistent `--daemon` reuse (`"false"` reverts to one-shot subprocesses) |
| `FDR_BANK_GATEWAY_MODE` | Yes | Leave `"NOT_CONFIGURED"` until live mTLS counterparty integration is provisioned |
| `FDR_AUDIT_SHIPPING_PROVIDER` | Yes | Leave `"NOT_CONFIGURED"` until an independently verified WORM archive sink is provisioned |
| `PORT` | Optional | Node HTTP listening port (defaults to `3000`) |
