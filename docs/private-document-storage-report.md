# PHASE 02 — DURABLE PRIVATE FDR DOCUMENT STORAGE REPORT

**Project:** FDR Guardian AI — SIH 2026 (`SIH26265`)  
**Workspace:** `C:\Users\Kishore\OneDrive\Desktop\SIH 2026`  
**Phase Status:** **COMPLETED & LIVE VERIFIED** — Provider abstraction, 3 strictly private Supabase buckets, server-side authorization hardening, live migration of all verified FDR documents and ELA diagnostics (`4/4` migrated & SHA-256 verified), idempotent re-run, live public-access rejection, and 32/32 storage & security tests passed.

---

## 1. Storage Provider Architecture

Implemented a provider-based abstraction under `src/lib/storage/` while preserving backward compatibility with all existing callers (`saveDocument`, `retrieveDocument`, `deleteDocument`, `storageFileExists`, `computeSha256`, recovery journal, and `reconcilePendingStorageCleanups`):

| Module | Purpose |
| :--- | :--- |
| `src/lib/storage/types.ts` | Defines `StorageProvider` contract (`saveDocument`, `retrieveDocument`, `deleteDocument`, `exists`, `getMetadata`, `verifyChecksum`, `createSignedAccessUrl`), bucket isolation categories (`ORIGINAL_FDR`, `BANK_EVIDENCE`, `FORENSIC_DIAGNOSTIC`), opaque object key builder (`objects/<storageKey>.dat`), `InvalidStorageKeyError` (`400`), `StorageUnavailableError` (`503`), and `StorageChecksumMismatchError` (`500`). |
| `src/lib/storage/localStorageProvider.ts` | Retains local `.dat` vault storage under `FDR_STORAGE_DIR` (or `storage/private/fdr-documents/`) with `0o600` exclusive atomic writes (`flag: "wx"`), canonical boundary path validation, metadata inspection, and constant-time SHA-256 verification. |
| `src/lib/storage/supabaseStorageProvider.ts` | Server-only Supabase Storage REST API provider using server env vars `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` (never exposed to browser or client bundles). Enforces `public: false` across all private buckets via `ensurePrivateBuckets()` and throws typed `StorageUnavailableError` (`503`) on network/API outages without silently downgrading. |
| `src/lib/storage/signedAccess.ts` | Generates and verifies short-lived HMAC-SHA256 access tokens (`30s–900s`, default `300s`) bound to `{ storageKey, fdrId, documentId, actorUserId, kind }`, keeping `requiresServerSession: true` so URL possession alone never grants access. |
| `src/lib/storage/fdrStorage.ts` | Unified facade delegating to `SupabaseStorageProvider` when `FDR_STORAGE_PROVIDER=supabase` (or `"auto"` with both Supabase env vars set) and `LocalStorageProvider` otherwise, plus journal-backed orphan rollback recovery. |
| `src/lib/storage/storageMigration.ts` | Resumable, checksum-verified migration pipeline from local storage to private Supabase Storage buckets with `.fdr-storage-migration-manifest.jsonl` checkpointing. |

---

## 2. Live Supabase Private Bucket Topology & Opaque Key Policy

All documents and forensic artifacts are strictly isolated into three non-public buckets using opaque UUID keys (`objects/<storageKey>.dat`) — never institution names or FDR numbers:

| Category | Private Bucket ID | Provisioned Status | Mapped Artifact / `FdrDocumentType` |
| :--- | :--- | :--- | :--- |
| `ORIGINAL_FDR` | `fdr-original-documents` | `public=false` (verified live) | `FDR_CERTIFICATE_SCAN` |
| `BANK_EVIDENCE` | `fdr-bank-evidence` | `public=false` (verified live) | `BANK_CONFIRMATION_LETTER`, `LIEN_ENDORSEMENT`, `TRIPARTITE_AGREEMENT`, `RENEWAL_ADVICE`, `NOC_RELEASE_ORDER` |
| `FORENSIC_DIAGNOSTIC` | `fdr-forensic-diagnostics` | `public=false` (verified live) | ELA differential heatmap PNGs (`DocumentElaResult.diagnosticStorageKey`) |

`SupabaseStorageProvider.ensurePrivateBuckets()` inspects buckets and forcibly updates `public: false` if any target bucket is ever flagged public, enforcing `file_size_limit` (`15 MiB` for FDR/evidence documents, `20 MiB` for forensic diagnostics).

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

## 4. Live Migration Inventory, Audit Proof & Local Recovery Policy

Executed `node scripts/migrate-fdr-storage.ts` twice against live Supabase PostgreSQL (`db.djpyafebswcydvexdqzc.supabase.co:5432`) and Supabase Storage (`djpyafebswcydvexdqzc.supabase.co`):

- **Initial Live Migration Run (`exit code 0`):** `totalInventoried: 5`, `migratedCount: 4`, `skippedUnlinkedCount: 1`, `failedCount: 0`, `localFilesDeleted: 0`.
- **Idempotent Re-Run (`exit code 0`):** `totalInventoried: 5`, `migratedCount: 0`, `alreadyVerifiedCount: 4`, `skippedUnlinkedCount: 1`, `failedCount: 0`, `localFilesDeleted: 0`.

| Kind | Document ID | Target Private Bucket | Live Bytes | Migration Status | Verified SHA-256 |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `DOCUMENT` | `029dc551-3714-4629-9c51-a04c92147e38` | `fdr-original-documents` | `N/A` | `SKIPPED_UNLINKED` | `null` (legacy seed row with no attached file) |
| `DOCUMENT` | `doc_1793291524881_wqh0ahx` | `fdr-original-documents` | `102256` | `COMPLETED` | `afd3c9a9c881f012b66fe395674e77ce126b4476d1100b6a916da8da66c2129c` |
| `ELA_DIAGNOSTIC` | `doc_1793291524881_wqh0ahx` | `fdr-forensic-diagnostics` | `558894` | `COMPLETED` | `fc5a2ab0a1a035554ac5ef8b16271aac2e9754704257334e88d24d9ebff979de` |
| `DOCUMENT` | `doc_1793291572999_0f6lz8p` | `fdr-original-documents` | `34699` | `COMPLETED` | `f68b796c5d5a05eca965866386fe9ec6d8ec274cdd4eb437ebbd5d8477e00df0` |
| `ELA_DIAGNOSTIC` | `doc_1793291572999_0f6lz8p` | `fdr-forensic-diagnostics` | `220192` | `COMPLETED` | `d4631ea110c760dfd6feeb8ce3aa3da65d5fda1b5ee3e43703b5f14c5cdd72f0` |

**Local Recovery Policy:**
- Migration enforces `localFilesDeleted: 0`.
- All verified local `.dat` files and unreferenced historical `.dat` files in `storage/private/fdr-documents/` remain retained on disk for deterministic rollback recovery.
- Checkpoints persisted atomically in `storage/private/fdr-documents/.fdr-storage-migration-manifest.jsonl` plus transactional `FdrAuditLog` (`STORAGE_OBJECT_MIGRATED`) records ensure crash recovery and idempotency.
- `.env` and `storage/` remain excluded by `.gitignore`, and no secret values are exposed in repository files or client bundles.

---

## 5. Verification Summary

- **TypeScript (`npx tsc --noEmit`):** Passed (`exit code 0`).
- **Next.js Production Build (`npm run build`):** Passed (`exit code 0`, Next.js `15.5.28`, all routes compiled cleanly including `/api/fdr/[fdrId]/documents/[documentId]/access-url`).
- **Storage & Security Test Suites (`node --test src/lib/fdr/__tests__/documentStorage.test.ts src/lib/fdr/__tests__/stage2StorageRecovery.test.ts src/lib/fdr/__tests__/durablePrivateStorage.test.ts`):**
  - **32 / 32 tests passed (`0` failed, `0` skipped)** covering bucket privacy (`public: false`), secure upload/retrieval, auth & cross-institution/FDR/role rejection, invalid key & traversal blocking, SHA-256 tamper rejection, `>15 MB` limit, missing object `null`/`404`, outage `StorageUnavailableError` (`503`), signed URL expiration & actor binding, interrupted migration recovery, and zero client bundle secret leakage.
- **Live Supabase Storage Verification (`verify_live_supabase_storage.ts`, `exit code 0`):**
  - Verified public unauthenticated requests to `/storage/v1/object/public/...` for both migrated FDR documents returned `HTTP 400` (blocked).
  - Verified live `getStorageMetadata` (`isPrivate: true`), full download byte lengths (`102256`, `558894`, `34699`, `220192`), and SHA-256 digests match across all 4 live objects.
  - Executed ephemeral upload → SHA-256 verification → upstream signed URL fetch (`HTTP 200`, matching SHA-256) → deletion (`deleted=true`, subsequent retrieval `null`) in `fdr-bank-evidence`.
