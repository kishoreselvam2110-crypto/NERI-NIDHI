# PHASE 02 — DURABLE PRIVATE FDR DOCUMENT STORAGE REPORT

**Project:** FDR Guardian AI — SIH 2026 (`SIH26265`)  
**Workspace:** `C:\Users\Kishore\OneDrive\Desktop\SIH 2026`  
**Phase Status:** Engineering implementation, authorization hardening, dry-run inventory, and 32/32 storage & security tests verified; live Supabase bucket creation & upload execution await server-side `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` credentials in `.env`.

---

## 1. Storage Provider Architecture

Implemented a clean provider-based abstraction under `src/lib/storage/` while preserving backward compatibility with all existing callers (`saveDocument`, `retrieveDocument`, `deleteDocument`, `storageFileExists`, `computeSha256`, recovery journal, and `reconcilePendingStorageCleanups`):

| Module | Purpose |
| :--- | :--- |
| `src/lib/storage/types.ts` | Defines `StorageProvider` contract (`saveDocument`, `retrieveDocument`, `deleteDocument`, `exists`, `getMetadata`, `verifyChecksum`, `createSignedAccessUrl`), bucket isolation enums/mappings, `InvalidStorageKeyError` (`400`), `StorageUnavailableError` (`503`), and `StorageChecksumMismatchError` (`500`). |
| `src/lib/storage/localStorageProvider.ts` | Retains local `.dat` vault storage under `FDR_STORAGE_DIR` (or `storage/private/fdr-documents/`) with `0o600` exclusive atomic writes (`flag: "wx"`), canonical boundary path validation, metadata inspection, and constant-time SHA-256 verification. |
| `src/lib/storage/supabaseStorageProvider.ts` | Server-only Supabase Storage REST API provider using `SUPABASE_URL` + `SUPABASE_SERVICE_ROLE_KEY` (never exposed to browser or client bundles). Enforces `public: false` across all private buckets via `ensurePrivateBuckets()` and throws typed `StorageUnavailableError` (`503`) on network/API outages without silently downgrading. |
| `src/lib/storage/signedAccess.ts` | Generates and validates short-lived HMAC-SHA256 access tokens (`30s–900s`, default `300s`) bound to `{ storageKey, fdrId, documentId, actorUserId, kind }`, keeping `requiresServerSession: true` so URL possession alone never grants access. |
| `src/lib/storage/fdrStorage.ts` | Unified facade delegating to `SupabaseStorageProvider` when `FDR_STORAGE_PROVIDER=supabase` (or `"auto"` with both Supabase env vars set) and `LocalStorageProvider` otherwise, plus journal-backed orphan rollback recovery. |
| `src/lib/storage/storageMigration.ts` | Resumable, checksum-verified migration pipeline from local storage to private Supabase Storage buckets with `.fdr-storage-migration-manifest.jsonl` checkpointing. |

---

## 2. Private Bucket Topology & Opaque Key Policy

All documents and forensic artifacts are strictly isolated into three non-public buckets using opaque UUID keys (`objects/<storageKey>.dat`) — never institution names or FDR numbers:

| Category | Private Bucket ID | Mapped Artifact / `FdrDocumentType` |
| :--- | :--- | :--- |
| `ORIGINAL_FDR` | `fdr-original-documents` | `FDR_CERTIFICATE_SCAN` |
| `BANK_EVIDENCE` | `fdr-bank-evidence` | `BANK_CONFIRMATION_LETTER`, `LIEN_ENDORSEMENT`, `TRIPARTITE_AGREEMENT`, `RENEWAL_ADVICE`, `NOC_RELEASE_ORDER` |
| `FORENSIC_DIAGNOSTIC` | `fdr-forensic-diagnostics` | ELA differential heatmap PNGs (`DocumentElaResult.diagnosticStorageKey`) |

`SupabaseStorageProvider.ensurePrivateBuckets()` inspects existing buckets and forcibly flips `public: false` if any target bucket is misconfigured as public, enforcing `file_size_limit` (`15 MiB` for FDR/evidence documents, `20 MiB` for forensic diagnostics).

---

## 3. Authorization & Route Hardening

Added `src/lib/fdr/documentAuthorization.ts` (`authorizeFdrDocumentAccess`) and wired it across all document and forensic routes:

- **Hardened Routes:**
  - `src/app/api/fdr/[fdrId]/documents/route.ts` (`POST`, `GET`, transaction rollback cleanup for both document and ELA keys, `503` on storage outage)
  - `src/app/api/fdr/[fdrId]/documents/[documentId]/download/route.ts` (`404` FDR association guard, SHA-256 verification, `nosniff`/`DENY`/`no-store` headers, optional `?accessToken=` verification, `503` on storage outage)
  - `src/app/api/fdr/[fdrId]/documents/[documentId]/access-url/route.ts` (issues short-lived server-coupled access URL + private storage metadata)
  - `src/app/api/fdr/[fdrId]/documents/[documentId]/ela/image/route.ts`
  - `src/app/api/fdr/[fdrId]/documents/[documentId]/ela/route.ts`
  - `src/app/api/fdr/[fdrId]/documents/[documentId]/metadata/route.ts`
  - `src/app/api/fdr/[fdrId]/documents/[documentId]/ocr/route.ts`
  - `src/app/api/fdr/[fdrId]/documents/[documentId]/barcodes/route.ts`
  - `src/app/api/fdr/[fdrId]/documents/[documentId]/visual-regions/route.ts`
  - `src/lib/fdr/elaAndLayoutAnalyzer.ts` (tags ELA outputs with `category: "FORENSIC_DIAGNOSTIC"`)
- **Enforced Checks:**
  1. Valid server session (`resolveAuthContext` -> `401` if unauthenticated).
  2. Document-to-FDR association (`documentFdrId === fdrId` -> `404` prevents cross-FDR IDOR).
  3. Capability & role allowlist (`403` for unrecognized/guest roles and read-only reviewer upload attempts).
  4. Institution-level ownership (`verifyFdrAccess` -> `403` across institutions).
  5. Active `FdrAssignment` verification for `REVIEWER` / `reviewer` / `assigned_reviewer` roles (`403` without active assignment).
  6. Signed `accessToken` expiry, resource, kind, and actor-identity binding (`403` if replayed by another user or expired).

---

## 4. Dry-Run Migration Inventory & Local Recovery Policy

Executed `node scripts/migrate-fdr-storage.ts --dry-run` against live Supabase PostgreSQL (`db.djpyafebswcydvexdqzc.supabase.co:5432`):

| Kind | Document ID | Target Private Bucket | Status | Verified SHA-256 |
| :--- | :--- | :--- | :--- | :--- |
| `DOCUMENT` | `029dc551-3714-4629-9c51-a04c92147e38` | `fdr-original-documents` | `SKIPPED_UNLINKED` | `null` (legacy seed row with no attached file) |
| `DOCUMENT` | `doc_1793291524881_wqh0ahx` | `fdr-original-documents` | `LOCAL_VERIFIED` | `afd3c9a9c881f012b66fe395674e77ce126b4476d1100b6a916da8da66c2129c` |
| `ELA_DIAGNOSTIC` | `doc_1793291524881_wqh0ahx` | `fdr-forensic-diagnostics` | `LOCAL_VERIFIED` | `fc5a2ab0a1a035554ac5ef8b16271aac2e9754704257334e88d24d9ebff979de` |
| `DOCUMENT` | `doc_1793291572999_0f6lz8p` | `fdr-original-documents` | `LOCAL_VERIFIED` | `f68b796c5d5a05eca965866386fe9ec6d8ec274cdd4eb437ebbd5d8477e00df0` |
| `ELA_DIAGNOSTIC` | `doc_1793291572999_0f6lz8p` | `fdr-forensic-diagnostics` | `LOCAL_VERIFIED` | `d4631ea110c760dfd6feeb8ce3aa3da65d5fda1b5ee3e43703b5f14c5cdd72f0` |

**Local Recovery Policy:**
- Migration sets `localFilesDeleted: 0` unconditionally.
- All verified local `.dat` files and unreferenced historical/test `.dat` files in `storage/private/fdr-documents/` remain intact on disk until post-cutover verification in Supabase Storage completes.
- Progress checkpoints in `.fdr-storage-migration-manifest.jsonl` make repeated runs idempotent after process crashes or network interruptions.

---

## 5. Verification Results

- **TypeScript (`npx tsc --noEmit`):** Passed (`exit code 0`).
- **Next.js Production Build (`npm run build`):** Passed (`exit code 0`, Next.js `15.5.28`, all routes compiled cleanly including `/api/fdr/[fdrId]/documents/[documentId]/access-url`).
- **Storage & Security Test Suites (`node --test src/lib/fdr/__tests__/documentStorage.test.ts src/lib/fdr/__tests__/stage2StorageRecovery.test.ts src/lib/fdr/__tests__/durablePrivateStorage.test.ts`):**
  - **32 / 32 tests passed (`0` failed, `0` skipped)** covering:
    - Private bucket isolation & non-public enforcement (`public: false`)
    - Upload, metadata lookup, and private retrieval via `SupabaseStorageProvider` (mock REST transport)
    - Unauthorized (`401`), cross-institution (`403`), guest/reviewer-upload role (`403`), and cross-FDR IDOR (`404`) rejection
    - Invalid storage key & traversal rejection (`InvalidStorageKeyError`)
    - SHA-256 tamper/corruption mismatch detection (`StorageChecksumMismatchError`)
    - >15 MB file size limit (`FILE_TOO_LARGE`)
    - Missing object handling (`null` / `false`)
    - Storage outage handling (`StorageUnavailableError`, HTTP `503`, no silent fallback)
    - Signed URL expiry & user/resource binding enforcement (possession of signed URL alone fails across actors)
    - Interrupted migration recovery (`AFTER_UPLOAD` crash -> lossless local retention -> idempotent resume to `COMPLETED`)
    - Zero exposure of `SUPABASE_SERVICE_ROLE_KEY` or `.dat` artifacts under `public/` and `src/components/`
- **Dry-Run Inventory (`node scripts/migrate-fdr-storage.ts --dry-run`):** Passed (`exit code 0`, `5` DB artifact entries inventoried, `4` local files verified by SHA-256, `1` unlinked metadata record skipped, `0` failures).

---

## 6. Pending Live Cutover Action (Operator Prerequisite)

`.env` currently defines only `DATABASE_URL`. To create the 3 remote Supabase Storage private buckets (`fdr-original-documents`, `fdr-bank-evidence`, `fdr-forensic-diagnostics`) and execute the live upload + remote checksum verification:

1. Add server-only credentials to `.env`:
   - `SUPABASE_URL=https://djpyafebswcydvexdqzc.supabase.co`
   - `SUPABASE_SERVICE_ROLE_KEY=<your-service-role-key>`
   - `FDR_STORAGE_PROVIDER=supabase`
2. Run:
   ```powershell
   node scripts/migrate-fdr-storage.ts
   ```
3. Confirm `failedCount: 0` and all buckets report `public=false`.
