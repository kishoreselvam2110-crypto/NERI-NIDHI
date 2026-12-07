import { describe, it, before, after, beforeEach, afterEach } from "node:test";
import assert from "node:assert";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import {
  computeSha256,
  createAuthorizedStorageAccessUrl,
  deleteDocument,
  generateStorageKey,
  getPrivateBucketName,
  getStorageMetadata,
  InvalidStorageKeyError,
  resolveBucketForDocumentType,
  resolveCategoryForDocumentType,
  retrieveDocument,
  saveDocument,
  setStorageProviderForTest,
  StorageChecksumMismatchError,
  StorageUnavailableError,
  verifyDocumentChecksum,
  verifySignedStorageAccessToken,
} from "../../storage/fdrStorage.ts";
import { LocalStorageProvider } from "../../storage/localStorageProvider.ts";
import { SupabaseStorageProvider } from "../../storage/supabaseStorageProvider.ts";
import {
  migrateLocalDocumentsToSupabase,
  readMigrationManifest,
} from "../../storage/storageMigration.ts";
import { authorizeFdrDocumentAccess } from "../documentAuthorization.ts";
import { resolveAuthContext } from "../auth.ts";
import { validateDocumentFile } from "../validation.ts";

interface MockBucketState {
  id: string;
  public: boolean;
  file_size_limit?: number;
}

interface MockObjectState {
  buffer: Buffer;
  contentType: string;
  createdAt: string;
}

/**
 * In-memory HTTP transport harness simulating Supabase Storage REST API v1
 * (/storage/v1/bucket, /storage/v1/object/...) with full header auth enforcement.
 */
function createMockSupabaseStorageTransport(options?: {
  forceOutage?: boolean;
  preCreatePublicBucket?: string;
  tamperNextDownload?: boolean;
}) {
  const buckets = new Map<string, MockBucketState>();
  const objects = new Map<string, MockObjectState>(); // key: `${bucket}/${objectPath}`
  const requests: Array<{ method: string; path: string; authHeader: string | null }> = [];

  if (options?.preCreatePublicBucket) {
    buckets.set(options.preCreatePublicBucket, {
      id: options.preCreatePublicBucket,
      public: true,
    });
  }

  const expectedToken = "test_service_role_secret_token_for_unit_suite";

  const fetchImpl: typeof fetch = async (input, init = {}) => {
    if (options?.forceOutage) {
      throw new Error("ECONNREFUSED: Simulated Supabase Storage outage");
    }

    const url = new URL(typeof input === "string" ? input : input.toString());
    const headers = new Headers(init.headers || {});
    const authHeader = headers.get("Authorization");
    const method = (init.method || "GET").toUpperCase();

    requests.push({ method, path: url.pathname, authHeader });

    if (authHeader !== `Bearer ${expectedToken}`) {
      return new Response(JSON.stringify({ error: "Unauthorized" }), { status: 401 });
    }

    const apiPrefix = "/storage/v1";
    const rel = url.pathname.startsWith(apiPrefix)
      ? url.pathname.slice(apiPrefix.length)
      : url.pathname;

    // Bucket inspection / create / update
    if (rel === "/bucket" && method === "POST") {
      const body = JSON.parse(String(init.body || "{}")) as {
        id: string;
        public?: boolean;
        file_size_limit?: number;
      };
      if (buckets.has(body.id)) {
        return new Response(JSON.stringify({ error: "Bucket already exists" }), { status: 409 });
      }
      buckets.set(body.id, {
        id: body.id,
        public: Boolean(body.public),
        file_size_limit: body.file_size_limit,
      });
      return new Response(JSON.stringify({ name: body.id }), { status: 200 });
    }

    if (rel.startsWith("/bucket/")) {
      const bucketId = decodeURIComponent(rel.slice("/bucket/".length));
      const existing = buckets.get(bucketId);
      if (method === "GET") {
        if (!existing) {
          return new Response(JSON.stringify({ error: "Bucket not found" }), { status: 404 });
        }
        return new Response(JSON.stringify(existing), { status: 200 });
      }
      if (method === "PUT") {
        if (!existing) {
          return new Response(JSON.stringify({ error: "Bucket not found" }), { status: 404 });
        }
        const patch = JSON.parse(String(init.body || "{}")) as {
          public?: boolean;
          file_size_limit?: number;
        };
        if (typeof patch.public === "boolean") existing.public = patch.public;
        if (typeof patch.file_size_limit === "number") {
          existing.file_size_limit = patch.file_size_limit;
        }
        return new Response(JSON.stringify({ message: "Updated" }), { status: 200 });
      }
    }

    // Object metadata
    if (rel.startsWith("/object/info/authenticated/") && method === "GET") {
      const rest = rel.slice("/object/info/authenticated/".length);
      const slashIdx = rest.indexOf("/");
      const bucketId = decodeURIComponent(rest.slice(0, slashIdx));
      const objPath = rest
        .slice(slashIdx + 1)
        .split("/")
        .map(decodeURIComponent)
        .join("/");
      const stored = objects.get(`${bucketId}/${objPath}`);
      if (!stored) {
        return new Response(JSON.stringify({ error: "Object not found" }), { status: 404 });
      }
      return new Response(
        JSON.stringify({
          name: objPath,
          size: stored.buffer.length,
          content_type: stored.contentType,
          created_at: stored.createdAt,
          updated_at: stored.createdAt,
          etag: `"${computeSha256(stored.buffer).slice(0, 16)}"`,
        }),
        { status: 200 }
      );
    }

    // Authenticated download
    if (rel.startsWith("/object/authenticated/") && method === "GET") {
      const rest = rel.slice("/object/authenticated/".length);
      const slashIdx = rest.indexOf("/");
      const bucketId = decodeURIComponent(rest.slice(0, slashIdx));
      const objPath = rest
        .slice(slashIdx + 1)
        .split("/")
        .map(decodeURIComponent)
        .join("/");
      const stored = objects.get(`${bucketId}/${objPath}`);
      if (!stored) {
        return new Response(JSON.stringify({ error: "Object not found" }), { status: 404 });
      }
      const payload = options?.tamperNextDownload
        ? Buffer.concat([stored.buffer, Buffer.from("TAMPERED")])
        : stored.buffer;
      return new Response(new Uint8Array(payload), {
        status: 200,
        headers: { "content-type": stored.contentType },
      });
    }

    // Upload or Delete: /object/{bucket}/{objectPath}
    if (rel.startsWith("/object/")) {
      const rest = rel.slice("/object/".length);
      const slashIdx = rest.indexOf("/");
      const bucketId = decodeURIComponent(rest.slice(0, slashIdx));
      const objPath = rest
        .slice(slashIdx + 1)
        .split("/")
        .map(decodeURIComponent)
        .join("/");
      const mapKey = `${bucketId}/${objPath}`;

      if (!buckets.has(bucketId)) {
        return new Response(JSON.stringify({ error: "Bucket not found" }), { status: 404 });
      }

      if (method === "POST") {
        if (objects.has(mapKey) && headers.get("x-upsert") !== "true") {
          return new Response(JSON.stringify({ error: "Duplicate" }), { status: 409 });
        }
        const rawBody = init.body as Uint8Array;
        const buf = Buffer.from(rawBody);
        objects.set(mapKey, {
          buffer: buf,
          contentType: headers.get("Content-Type") || "application/octet-stream",
          createdAt: new Date().toISOString(),
        });
        return new Response(JSON.stringify({ Key: mapKey }), { status: 200 });
      }

      if (method === "DELETE") {
        if (!objects.has(mapKey)) {
          return new Response(JSON.stringify({ error: "Object not found" }), { status: 404 });
        }
        objects.delete(mapKey);
        return new Response(JSON.stringify({ message: "Deleted" }), { status: 200 });
      }
    }

    return new Response(JSON.stringify({ error: "Unhandled mock route" }), { status: 500 });
  };

  return {
    buckets,
    objects,
    requests,
    expectedToken,
    fetchImpl,
  };
}

describe("Phase 02 — Durable Private FDR Document Storage & Security Suite", () => {
  const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), "fdr_phase02_storage_"));
  const originalStorageDir = process.env.FDR_STORAGE_DIR;
  const originalProviderEnv = process.env.FDR_STORAGE_PROVIDER;
  const originalSupaUrl = process.env.SUPABASE_URL;
  const originalSupaKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

  before(() => {
    process.env.FDR_STORAGE_DIR = tempRoot;
  });

  after(() => {
    setStorageProviderForTest(null);
    if (originalStorageDir === undefined) delete process.env.FDR_STORAGE_DIR;
    else process.env.FDR_STORAGE_DIR = originalStorageDir;
    if (originalProviderEnv === undefined) delete process.env.FDR_STORAGE_PROVIDER;
    else process.env.FDR_STORAGE_PROVIDER = originalProviderEnv;
    if (originalSupaUrl === undefined) delete process.env.SUPABASE_URL;
    else process.env.SUPABASE_URL = originalSupaUrl;
    if (originalSupaKey === undefined) delete process.env.SUPABASE_SERVICE_ROLE_KEY;
    else process.env.SUPABASE_SERVICE_ROLE_KEY = originalSupaKey;

    fs.rmSync(tempRoot, { recursive: true, force: true });
  });

  beforeEach(() => {
    setStorageProviderForTest(null);
  });

  afterEach(() => {
    setStorageProviderForTest(null);
  });

  it("1. Maps document categories to strictly private buckets and opaque storage keys", async () => {
    assert.strictEqual(resolveCategoryForDocumentType("FDR_CERTIFICATE_SCAN"), "ORIGINAL_FDR");
    assert.strictEqual(
      resolveBucketForDocumentType("FDR_CERTIFICATE_SCAN"),
      getPrivateBucketName("ORIGINAL_FDR")
    );
    assert.strictEqual(
      resolveBucketForDocumentType("BANK_CONFIRMATION_LETTER"),
      getPrivateBucketName("BANK_EVIDENCE")
    );
    assert.strictEqual(
      resolveBucketForDocumentType("LIEN_ENDORSEMENT"),
      getPrivateBucketName("BANK_EVIDENCE")
    );
    assert.strictEqual(getPrivateBucketName("FORENSIC_DIAGNOSTIC"), "fdr-forensic-diagnostics");

    const key = generateStorageKey();
    assert.match(key, /^fdr_doc_\d+_[a-f0-9]{32}$/);
    assert.strictEqual(key.includes("inst"), false);
    assert.strictEqual(key.includes("FDR"), false);

    const transport = createMockSupabaseStorageTransport({
      preCreatePublicBucket: "fdr-bank-evidence",
    });
    const provider = new SupabaseStorageProvider({
      config: {
        supabaseUrl: "https://mock-project.supabase.co",
        serviceRoleKey: transport.expectedToken,
      },
      fetchImpl: transport.fetchImpl,
    });

    const ensured = await provider.ensurePrivateBuckets();
    assert.strictEqual(ensured.length, 3);
    for (const status of ensured) {
      assert.strictEqual(status.isPublic, false, `Bucket ${status.bucket} must be non-public`);
    }
    const evidenceBucket = ensured.find((b) => b.bucket === "fdr-bank-evidence");
    assert.strictEqual(evidenceBucket?.wasUpdatedToPrivate, true);
    assert.strictEqual(transport.buckets.get("fdr-original-documents")?.public, false);
    assert.strictEqual(transport.buckets.get("fdr-bank-evidence")?.public, false);
    assert.strictEqual(transport.buckets.get("fdr-forensic-diagnostics")?.public, false);
  });

  it("2. Secure document upload, metadata retrieval & private retrieval via Supabase provider", async () => {
    const transport = createMockSupabaseStorageTransport();
    const provider = new SupabaseStorageProvider({
      config: {
        supabaseUrl: "https://mock-project.supabase.co",
        serviceRoleKey: transport.expectedToken,
      },
      fetchImpl: transport.fetchImpl,
    });
    await provider.ensurePrivateBuckets();
    setStorageProviderForTest(provider);

    const pdfBytes = Buffer.from("%PDF-1.4\n% Private FDR Certificate Bytes\n%%EOF");
    const expectedSha = computeSha256(pdfBytes);
    const key = generateStorageKey();

    const saved = await saveDocument(key, pdfBytes, {
      category: "ORIGINAL_FDR",
      mimeType: "application/pdf",
    });

    assert.strictEqual(saved.provider, "supabase");
    assert.strictEqual(saved.bucket, "fdr-original-documents");
    assert.strictEqual(saved.objectKey, `objects/${key}.dat`);
    assert.strictEqual(saved.checksum, expectedSha);
    assert.strictEqual(saved.bytesWritten, pdfBytes.length);

    const meta = await getStorageMetadata(key, {
      category: "ORIGINAL_FDR",
      mimeType: "application/pdf",
      sha256Checksum: expectedSha,
    });
    assert.ok(meta);
    assert.strictEqual(meta?.isPrivate, true);
    assert.strictEqual(meta?.sizeBytes, pdfBytes.length);
    assert.strictEqual(meta?.bucket, "fdr-original-documents");

    const retrieved = await retrieveDocument(key, {
      category: "ORIGINAL_FDR",
      sha256Checksum: expectedSha,
    });
    assert.ok(retrieved);
    assert.strictEqual(Buffer.compare(retrieved!.buffer, pdfBytes), 0);
    assert.strictEqual(retrieved?.checksum, expectedSha);
  });

  it("3. Rejects unauthorized, cross-institution, role-restricted, and mismatched-FDR access", async () => {
    const unauthReq = new Request("http://localhost/api/fdr/fdr-1/documents/doc-1/download", {
      headers: { "x-unauthenticated": "true" },
    });
    assert.strictEqual(resolveAuthContext(unauthReq), null);

    // Institutional user from inst-alpha requesting inst-beta document
    const crossInstResult = await authorizeFdrDocumentAccess({
      auth: {
        userId: "user-alpha",
        userName: "Alpha Officer",
        userRole: "Institution Nodal Officer",
        institutionId: "inst-alpha",
        isRegulatoryOfficer: false,
      },
      fdrId: "fdr-beta-1",
      documentId: "doc-beta-1",
      documentFdrId: "fdr-beta-1",
      institutionId: "inst-beta",
      operation: "download",
    });
    assert.strictEqual(crossInstResult.allowed, false);
    if (!crossInstResult.allowed) {
      assert.strictEqual(crossInstResult.status, 403);
    }

    // Cross-FDR IDOR (valid institution, wrong fdrId)
    const wrongFdrResult = await authorizeFdrDocumentAccess({
      auth: {
        userId: "user-alpha",
        userName: "Alpha Officer",
        userRole: "Institution Nodal Officer",
        institutionId: "inst-alpha",
        isRegulatoryOfficer: false,
      },
      fdrId: "fdr-alpha-WRONG",
      documentId: "doc-alpha-1",
      documentFdrId: "fdr-alpha-REAL",
      institutionId: "inst-alpha",
      operation: "download",
    });
    assert.strictEqual(wrongFdrResult.allowed, false);
    if (!wrongFdrResult.allowed) {
      assert.strictEqual(wrongFdrResult.status, 404);
    }

    // Disallowed role (guest) & reviewer upload block
    const guestResult = await authorizeFdrDocumentAccess({
      auth: {
        userId: "user-guest",
        userName: "Guest",
        userRole: "guest",
        institutionId: "inst-alpha",
        isRegulatoryOfficer: false,
      },
      fdrId: "fdr-alpha-1",
      documentId: "doc-alpha-1",
      documentFdrId: "fdr-alpha-1",
      institutionId: "inst-alpha",
      operation: "download",
    });
    assert.strictEqual(guestResult.allowed, false);
    if (!guestResult.allowed) {
      assert.strictEqual(guestResult.status, 403);
    }

    const reviewerUploadResult = await authorizeFdrDocumentAccess({
      auth: {
        userId: "rev-1",
        userName: "Reviewer",
        userRole: "REVIEWER",
        isRegulatoryOfficer: false,
      },
      fdrId: "fdr-alpha-1",
      documentId: "pending-upload",
      documentFdrId: "fdr-alpha-1",
      institutionId: "inst-alpha",
      operation: "upload",
    });
    assert.strictEqual(reviewerUploadResult.allowed, false);
    if (!reviewerUploadResult.allowed) {
      assert.strictEqual(reviewerUploadResult.status, 403);
    }
  });

  it("4. Rejects invalid storage keys & path traversal payloads", async () => {
    const badKeys = [
      "../etc/passwd",
      "inst-01/FDR_12345.pdf",
      "short",
      "has spaces in key",
      "fdr_doc_..\\..\\secret",
    ];
    for (const bad of badKeys) {
      await assert.rejects(async () => {
        await retrieveDocument(bad);
      }, InvalidStorageKeyError);
      await assert.rejects(async () => {
        await saveDocument(bad, Buffer.from("x"));
      }, InvalidStorageKeyError);
    }
  });

  it("5. Enforces SHA-256 checksum integrity verification on tamper/corruption", async () => {
    const transport = createMockSupabaseStorageTransport({ tamperNextDownload: true });
    const provider = new SupabaseStorageProvider({
      config: {
        supabaseUrl: "https://mock-project.supabase.co",
        serviceRoleKey: transport.expectedToken,
      },
      fetchImpl: transport.fetchImpl,
    });
    await provider.ensurePrivateBuckets();
    setStorageProviderForTest(provider);

    const key = generateStorageKey();
    const original = Buffer.from("%PDF-1.4\nAuthentic Bank Deposit Content\n%%EOF");
    const originalSha = computeSha256(original);
    await saveDocument(key, original, { category: "BANK_EVIDENCE" });

    const verify = await verifyDocumentChecksum(key, originalSha, {
      category: "BANK_EVIDENCE",
    });
    assert.strictEqual(verify.exists, true);
    assert.strictEqual(verify.valid, false);
    assert.notStrictEqual(verify.actualChecksum, originalSha);

    await assert.rejects(async () => {
      await retrieveDocument(key, {
        category: "BANK_EVIDENCE",
        sha256Checksum: originalSha,
      });
    }, StorageChecksumMismatchError);
  });

  it("6. Rejects oversized documents (>15 MB limit) before storage write", () => {
    const oversized = Buffer.alloc(16 * 1024 * 1024, 0x25);
    const result = validateDocumentFile(oversized, "oversized_fdr.pdf", "application/pdf");
    assert.strictEqual(result.isValid, false);
    assert.strictEqual(result.errorCode, "FILE_TOO_LARGE");
  });

  it("7. Handles missing objects cleanly across retrieve, metadata, delete & checksum", async () => {
    const transport = createMockSupabaseStorageTransport();
    const provider = new SupabaseStorageProvider({
      config: {
        supabaseUrl: "https://mock-project.supabase.co",
        serviceRoleKey: transport.expectedToken,
      },
      fetchImpl: transport.fetchImpl,
    });
    await provider.ensurePrivateBuckets();
    setStorageProviderForTest(provider);

    const missingKey = generateStorageKey();
    assert.strictEqual(await retrieveDocument(missingKey, { category: "ORIGINAL_FDR" }), null);
    assert.strictEqual(await getStorageMetadata(missingKey, { category: "ORIGINAL_FDR" }), null);
    assert.strictEqual(await deleteDocument(missingKey, { category: "ORIGINAL_FDR" }), false);

    const verify = await verifyDocumentChecksum(missingKey, "0".repeat(64), {
      category: "ORIGINAL_FDR",
    });
    assert.strictEqual(verify.exists, false);
    assert.strictEqual(verify.valid, false);
  });

  it("8. Fails loudly with StorageUnavailableError (503) during Supabase outage without silent fallback", async () => {
    const transport = createMockSupabaseStorageTransport({ forceOutage: true });
    const outageProvider = new SupabaseStorageProvider({
      config: {
        supabaseUrl: "https://mock-project.supabase.co",
        serviceRoleKey: transport.expectedToken,
      },
      fetchImpl: transport.fetchImpl,
    });
    setStorageProviderForTest(outageProvider);

    await assert.rejects(
      async () => {
        await retrieveDocument(generateStorageKey(), { category: "ORIGINAL_FDR" });
      },
      (err: unknown) =>
        err instanceof StorageUnavailableError && err.statusCode === 503 && err.provider === "supabase"
    );

    // Also test missing Supabase credentials when FDR_STORAGE_PROVIDER=supabase
    setStorageProviderForTest(null);
    process.env.FDR_STORAGE_PROVIDER = "supabase";
    delete process.env.SUPABASE_URL;
    delete process.env.SUPABASE_SERVICE_ROLE_KEY;

    await assert.rejects(
      async () => {
        await saveDocument(generateStorageKey(), Buffer.from("test"), { category: "ORIGINAL_FDR" });
      },
      (err: unknown) => err instanceof StorageUnavailableError && err.statusCode === 503
    );

    delete process.env.FDR_STORAGE_PROVIDER;
  });

  it("9. Enforces signed URL expiration and rejects signed URL possession alone across actors", async () => {
    const key = generateStorageKey();
    const signed = await createAuthorizedStorageAccessUrl(key, {
      category: "ORIGINAL_FDR",
      expiresInSeconds: 60,
      fdrId: "fdr-signed-1",
      documentId: "doc-signed-1",
      actorUserId: "usr-owner-1",
      kind: "document",
    });

    assert.strictEqual(signed.requiresServerSession, true);
    assert.ok(signed.url.includes("accessToken="));
    assert.strictEqual(signed.url.includes("service_role"), false);

    // Valid for owning actor within TTL
    const validCheck = verifySignedStorageAccessToken(signed.token, {
      storageKey: key,
      fdrId: "fdr-signed-1",
      documentId: "doc-signed-1",
      actorUserId: "usr-owner-1",
      kind: "document",
    });
    assert.strictEqual(validCheck.valid, true);

    // Rejected after expiry
    const expiredCheck = verifySignedStorageAccessToken(
      signed.token,
      {
        storageKey: key,
        fdrId: "fdr-signed-1",
        documentId: "doc-signed-1",
        actorUserId: "usr-owner-1",
        kind: "document",
      },
      Date.now() + 120 * 1000
    );
    assert.strictEqual(expiredCheck.valid, false);
    assert.match(expiredCheck.reason || "", /expired/i);

    // Rejected if cross-institution actor replays token even before expiry
    const authzOtherInst = await authorizeFdrDocumentAccess({
      auth: {
        userId: "usr-attacker-2",
        userName: "Other Institution",
        userRole: "Institution Nodal Officer",
        institutionId: "inst-other",
        isRegulatoryOfficer: false,
      },
      fdrId: "fdr-signed-1",
      documentId: "doc-signed-1",
      documentFdrId: "fdr-signed-1",
      institutionId: "inst-owner",
      operation: "download",
      storageKey: key,
      kind: "document",
      accessToken: signed.token,
    });
    assert.strictEqual(authzOtherInst.allowed, false);
    if (!authzOtherInst.allowed) {
      assert.strictEqual(authzOtherInst.status, 403);
    }

    // Rejected even for another authorized user if token actor mismatch
    const authzWrongActor = await authorizeFdrDocumentAccess({
      auth: {
        userId: "usr-other-officer",
        userName: "Different Officer",
        userRole: "Regulatory Scrutiny Officer",
        isRegulatoryOfficer: true,
      },
      fdrId: "fdr-signed-1",
      documentId: "doc-signed-1",
      documentFdrId: "fdr-signed-1",
      institutionId: "inst-owner",
      operation: "download",
      storageKey: key,
      kind: "document",
      accessToken: signed.token,
    });
    assert.strictEqual(authzWrongActor.allowed, false);
  });

  it("10. Recovers cleanly after an interrupted local-to-Supabase migration without deleting local files", async () => {
    const localProvider = new LocalStorageProvider();
    const transport = createMockSupabaseStorageTransport();
    const supabaseProvider = new SupabaseStorageProvider({
      config: {
        supabaseUrl: "https://mock-project.supabase.co",
        serviceRoleKey: transport.expectedToken,
      },
      fetchImpl: transport.fetchImpl,
    });

    const manifestPath = path.join(tempRoot, "test-migration-manifest.jsonl");
    const docKey = generateStorageKey();
    const elaKey = generateStorageKey();
    const docBytes = Buffer.from("%PDF-1.4\nInterrupted Migration Document\n%%EOF");
    const elaBytes = Buffer.from("PNG_DIAGNOSTIC_BYTES_STUB");
    const docSha = computeSha256(docBytes);

    await localProvider.saveDocument(docKey, docBytes, { category: "ORIGINAL_FDR" });
    await localProvider.saveDocument(elaKey, elaBytes, { category: "FORENSIC_DIAGNOSTIC" });

    const candidates = [
      {
        key: `DOCUMENT:doc-mig-1:${docKey}`,
        kind: "DOCUMENT" as const,
        documentId: "doc-mig-1",
        fdrId: "fdr-mig-1",
        institutionId: "inst-mig-1",
        documentType: "FDR_CERTIFICATE_SCAN",
        category: "ORIGINAL_FDR" as const,
        storageKey: docKey,
        dbSha256: docSha,
        mimeType: "application/pdf",
      },
      {
        key: `ELA_DIAGNOSTIC:doc-mig-1:${elaKey}`,
        kind: "ELA_DIAGNOSTIC" as const,
        documentId: "doc-mig-1",
        fdrId: "fdr-mig-1",
        institutionId: "inst-mig-1",
        documentType: "FORENSIC_DIAGNOSTIC",
        category: "FORENSIC_DIAGNOSTIC" as const,
        storageKey: elaKey,
        dbSha256: null,
        mimeType: "image/png",
      },
    ];

    const committedRecords: string[] = [];

    // First run crashes immediately after uploading elaKey
    const interruptedRun = await migrateLocalDocumentsToSupabase({
      localProvider,
      supabaseProvider,
      manifestPath,
      candidatesOverride: candidates,
      commitRecordFn: async (item) => {
        committedRecords.push(item.key);
      },
      simulateFailureAfterStep: {
        storageKey: elaKey,
        step: "AFTER_UPLOAD",
      },
    });

    assert.strictEqual(interruptedRun.failedCount, 1);
    assert.strictEqual(interruptedRun.migratedCount, 1);
    assert.strictEqual(interruptedRun.localFilesDeleted, 0);
    assert.strictEqual(await localProvider.exists(docKey), true, "Local file must be retained");
    assert.strictEqual(await localProvider.exists(elaKey), true, "Local ELA must be retained");

    // Second run resumes idempotently: docKey already verified, elaKey skips duplicate upload and completes verification
    const resumedRun = await migrateLocalDocumentsToSupabase({
      localProvider,
      supabaseProvider,
      manifestPath,
      candidatesOverride: candidates,
      commitRecordFn: async (item) => {
        committedRecords.push(item.key);
      },
    });

    assert.strictEqual(resumedRun.failedCount, 0);
    assert.strictEqual(resumedRun.alreadyVerifiedCount, 2);
    assert.strictEqual(resumedRun.localFilesDeleted, 0);

    const manifestMap = await readMigrationManifest(manifestPath);
    assert.strictEqual(manifestMap.get(`DOCUMENT:doc-mig-1:${docKey}`)?.status, "COMPLETED");
    assert.strictEqual(manifestMap.get(`ELA_DIAGNOSTIC:doc-mig-1:${elaKey}`)?.status, "COMPLETED");
  });

  it("11. Guarantees zero exposure of SUPABASE_SERVICE_ROLE_KEY in client components or public/ directory", () => {
    const publicDir = path.join(process.cwd(), "public");
    if (fs.existsSync(publicDir)) {
      const walk = (dir: string): string[] =>
        fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
          const full = path.join(dir, entry.name);
          return entry.isDirectory() ? walk(full) : [full];
        });
      const publicFiles = walk(publicDir);
      const hasFdrDat = publicFiles.some((f) => f.endsWith(".dat") || f.includes("fdr_doc_"));
      assert.strictEqual(hasFdrDat, false, "Private FDR files must never exist under public/");
    }

    const componentsDir = path.join(process.cwd(), "src", "components");
    if (fs.existsSync(componentsDir)) {
      const walkTs = (dir: string): string[] =>
        fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
          const full = path.join(dir, entry.name);
          if (entry.isDirectory()) return walkTs(full);
          return full.endsWith(".ts") || full.endsWith(".tsx") ? [full] : [];
        });
      for (const file of walkTs(componentsDir)) {
        const content = fs.readFileSync(file, "utf-8");
        assert.strictEqual(
          content.includes("SUPABASE_SERVICE_ROLE_KEY"),
          false,
          `Client component ${file} must never reference SUPABASE_SERVICE_ROLE_KEY`
        );
        assert.strictEqual(
          content.includes("supabaseStorageProvider"),
          false,
          `Client component ${file} must never import server storage provider`
        );
      }
    }
  });
});
