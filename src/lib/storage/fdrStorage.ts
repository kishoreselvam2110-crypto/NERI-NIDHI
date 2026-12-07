import fs from "fs";
import path from "path";
import crypto from "crypto";
import prisma, { isDatabaseExpectedOnline } from "../db.ts";
import {
  getLocalStorageDirectory,
  LocalStorageProvider,
} from "./localStorageProvider.ts";
import { SupabaseStorageProvider } from "./supabaseStorageProvider.ts";
import {
  assertValidStorageKey,
  type ChecksumVerificationResult,
  computeSha256,
  getPrivateBucketName,
  InvalidStorageKeyError,
  resolveBucketForDocumentType,
  resolveCategoryForDocumentType,
  type RetrieveDocumentResult,
  type SaveDocumentResult,
  type SignedAccessUrlOptions,
  type SignedAccessUrlResult,
  STORAGE_KEY_REGEX,
  type StorageBucketCategory,
  StorageChecksumMismatchError,
  type StorageObjectMetadata,
  type StorageOperationOptions,
  type StorageProvider,
  type StorageProviderKind,
  StorageUnavailableError,
} from "./types.ts";

export {
  computeSha256,
  getPrivateBucketName,
  InvalidStorageKeyError,
  resolveBucketForDocumentType,
  resolveCategoryForDocumentType,
  StorageChecksumMismatchError,
  StorageUnavailableError,
};
export type {
  ChecksumVerificationResult,
  RetrieveDocumentResult,
  SaveDocumentResult,
  SignedAccessUrlOptions,
  SignedAccessUrlResult,
  StorageBucketCategory,
  StorageObjectMetadata,
  StorageOperationOptions,
  StorageProvider,
  StorageProviderKind,
};
export { verifySignedStorageAccessToken } from "./signedAccess.ts";

/**
 * SIH26265 FDR Guardian AI - Private Document Storage Service
 *
 * Provider-backed secure storage enforcing isolation for sensitive financial deposit
 * receipts, bank correspondence/supporting evidence, and forensic ELA diagnostics.
 *
 * CRITICAL SECURITY INVARIANTS:
 * 1. Files are NEVER stored in public/ or public buckets.
 * 2. Filenames / object keys are opaque random UUID storage keys (never institution names or FDR numbers).
 * 3. Retrieval requires authorized server operations, strict institution scoping, and SHA-256 verification.
 * 4. Storage outages fail loudly (StorageUnavailableError / HTTP 503) instead of faking success.
 */

let customProviderOverride: StorageProvider | null = null;
const defaultLocalProvider = new LocalStorageProvider();
const defaultSupabaseProvider = new SupabaseStorageProvider();

export function getStorageDirectory(): string {
  return getLocalStorageDirectory();
}

export function getActiveStorageProviderKind(): StorageProviderKind {
  if (customProviderOverride) {
    return customProviderOverride.kind;
  }

  const configured = (process.env.FDR_STORAGE_PROVIDER || "auto").trim().toLowerCase();
  if (configured === "local") {
    return "local";
  }
  if (configured === "supabase") {
    return "supabase";
  }

  const hasSupabaseUrl = Boolean((process.env.SUPABASE_URL || "").trim());
  const hasServiceRole = Boolean((process.env.SUPABASE_SERVICE_ROLE_KEY || "").trim());
  return hasSupabaseUrl && hasServiceRole ? "supabase" : "local";
}

export function getActiveStorageProvider(): StorageProvider {
  if (customProviderOverride) {
    return customProviderOverride;
  }
  return getActiveStorageProviderKind() === "supabase"
    ? defaultSupabaseProvider
    : defaultLocalProvider;
}

export function setStorageProviderForTest(provider: StorageProvider | null): void {
  customProviderOverride = provider;
}

export function generateStorageKey(): string {
  const uniqueId = crypto.randomUUID().replace(/-/g, "");
  return `fdr_doc_${Date.now()}_${uniqueId}`;
}

export function isValidStorageKey(storageKey: string): boolean {
  try {
    assertValidStorageKey(storageKey);
    return true;
  } catch {
    return false;
  }
}

/**
 * Atomically saves a validated document buffer to private storage.
 */
export async function saveDocument(
  storageKey: string,
  buffer: Buffer,
  options?: StorageOperationOptions
): Promise<SaveDocumentResult> {
  return getActiveStorageProvider().saveDocument(storageKey, buffer, options);
}

/**
 * Retrieves a document from private storage for streaming to an authorized client.
 */
export async function retrieveDocument(
  storageKey: string,
  options?: StorageOperationOptions
): Promise<RetrieveDocumentResult | null> {
  return getActiveStorageProvider().retrieveDocument(storageKey, options);
}

/**
 * Securely deletes a document (used for rollback during failed database transactions or deletion).
 */
export async function deleteDocument(
  storageKey: string,
  options?: StorageOperationOptions
): Promise<boolean> {
  return getActiveStorageProvider().deleteDocument(storageKey, options);
}

/**
 * Checks if a document physically exists in private storage.
 */
export async function storageFileExists(
  storageKey: string,
  options?: StorageOperationOptions
): Promise<boolean> {
  return getActiveStorageProvider().exists(storageKey, options);
}

/**
 * Retrieves private storage object metadata without modifying content.
 */
export async function getStorageMetadata(
  storageKey: string,
  options?: StorageOperationOptions
): Promise<StorageObjectMetadata | null> {
  return getActiveStorageProvider().getMetadata(storageKey, options);
}

/**
 * Verifies stored object SHA-256 integrity against expected cryptographic digest.
 */
export async function verifyDocumentChecksum(
  storageKey: string,
  expectedSha256: string,
  options?: StorageOperationOptions
): Promise<ChecksumVerificationResult> {
  return getActiveStorageProvider().verifyChecksum(storageKey, expectedSha256, options);
}

/**
 * Issues a short-lived server-authorized access URL coupled to an authenticated session.
 */
export async function createAuthorizedStorageAccessUrl(
  storageKey: string,
  options: SignedAccessUrlOptions
): Promise<SignedAccessUrlResult> {
  return getActiveStorageProvider().createSignedAccessUrl(storageKey, options);
}

/**
 * Maximum retry attempts before marking an uncommitted storage cleanup job as exhausted
 */
export const MAX_CLEANUP_ATTEMPTS = 5;
const BASE_RETRY_DELAY_MS = 30000; // 30 seconds
const MAX_RETRY_DELAY_MS = 3600000; // 1 hour

/**
 * Calculates exponential backoff timestamp for storage recovery retries
 */
function computeNextRetryTimestamp(attempt: number): string {
  const delay = Math.min(
    BASE_RETRY_DELAY_MS * Math.pow(2, Math.max(0, attempt - 1)),
    MAX_RETRY_DELAY_MS
  );
  return new Date(Date.now() + delay).toISOString();
}

/**
 * Path to private append-only storage recovery journal
 * DURABILITY LIMITATION:
 * The local recovery journal survives process/server restarts on persistent disk volumes.
 * In ephemeral container environments without mounted volumes, external blob lifecycle policies
 * or shared storage should be used.
 */
export function getRecoveryJournalPath(): string {
  const customPath = process.env.FDR_STORAGE_JOURNAL_PATH;
  if (customPath) return path.resolve(customPath);
  const baseDir = path.dirname(getStorageDirectory());
  return path.join(baseDir, ".fdr-storage-recovery-journal.jsonl");
}

export interface StorageRecoveryJournalEntry {
  id: string;
  storageKey: string;
  sha256Checksum?: string | null;
  fileSizeBytes?: number | null;
  reason: string;
  status: "PENDING" | "PROCESSING" | "COMPLETED" | "FAILED" | "SUPERSEDED_COMMITTED";
  attempts: number;
  maxAttempts: number;
  lastFailureReason?: string | null;
  createdAt: string;
  updatedAt: string;
  nextRetryAfter?: string | null;
}

/**
 * Reads all entries from the private recovery journal.
 * Corrupt lines are safely bypassed with warnings without crashing.
 */
export async function readRecoveryJournal(): Promise<StorageRecoveryJournalEntry[]> {
  const journalPath = getRecoveryJournalPath();
  try {
    const data = await fs.promises.readFile(journalPath, "utf-8");
    const lines = data.split("\n").filter((l) => l.trim().length > 0);
    const entries: StorageRecoveryJournalEntry[] = [];
    for (const line of lines) {
      try {
        const parsed = JSON.parse(line) as StorageRecoveryJournalEntry;
        if (parsed.storageKey && STORAGE_KEY_REGEX.test(parsed.storageKey)) {
          entries.push(parsed);
        }
      } catch (parseErr) {
        console.warn("[StorageRecoveryJournal] Corrupt journal line skipped:", parseErr);
      }
    }
    return entries;
  } catch (err: unknown) {
    const error = err as NodeJS.ErrnoException;
    if (error.code === "ENOENT") {
      return [];
    }
    console.error("[StorageRecoveryJournal] Failed to read recovery journal:", err);
    return [];
  }
}

/**
 * Atomically writes entries back to the private recovery journal file
 */
async function writeRecoveryJournalAtomic(entries: StorageRecoveryJournalEntry[]): Promise<void> {
  const journalPath = getRecoveryJournalPath();
  const dir = path.dirname(journalPath);
  await fs.promises.mkdir(dir, { recursive: true });

  const tempPath = `${journalPath}.tmp.${Date.now()}_${crypto.randomBytes(4).toString("hex")}`;
  const serialized =
    entries.map((e) => JSON.stringify(e)).join("\n") + (entries.length > 0 ? "\n" : "");

  await fs.promises.writeFile(tempPath, serialized, { mode: 0o600, flag: "w" });
  try {
    await fs.promises.rename(tempPath, journalPath);
  } catch {
    await fs.promises.copyFile(tempPath, journalPath);
    await fs.promises.unlink(tempPath).catch(() => {});
  }
}

/**
 * Appends or updates an entry in the private recovery journal (idempotent)
 */
export async function appendOrUpdateJournalEntry(params: {
  storageKey: string;
  sha256Checksum?: string | null;
  fileSizeBytes?: number | null;
  reason: string;
  lastFailureReason?: string | null;
}): Promise<StorageRecoveryJournalEntry> {
  if (!STORAGE_KEY_REGEX.test(params.storageKey)) {
    throw new Error("Invalid storage key format for recovery journal.");
  }

  const entries = await readRecoveryJournal();
  const existingIdx = entries.findIndex((e) => e.storageKey === params.storageKey);
  const now = new Date().toISOString();

  let entry: StorageRecoveryJournalEntry;

  if (existingIdx >= 0) {
    const existing = entries[existingIdx];
    const newAttempts = existing.attempts + 1;
    entry = {
      ...existing,
      reason: params.reason || existing.reason,
      attempts: newAttempts,
      lastFailureReason: params.lastFailureReason !== undefined ? params.lastFailureReason : existing.lastFailureReason,
      updatedAt: now,
      status: newAttempts >= existing.maxAttempts ? "FAILED" : "PENDING",
      nextRetryAfter: computeNextRetryTimestamp(newAttempts),
    };
    entries[existingIdx] = entry;
  } else {
    entry = {
      id: crypto.randomUUID(),
      storageKey: params.storageKey,
      sha256Checksum: params.sha256Checksum || null,
      fileSizeBytes: params.fileSizeBytes || null,
      reason: params.reason,
      status: "PENDING",
      attempts: 1,
      maxAttempts: MAX_CLEANUP_ATTEMPTS,
      lastFailureReason: params.lastFailureReason || null,
      createdAt: now,
      updatedAt: now,
      nextRetryAfter: computeNextRetryTimestamp(1),
    };
    entries.push(entry);
  }

  await writeRecoveryJournalAtomic(entries);
  return entry;
}

/**
 * Updates status of a journal entry atomically
 */
export async function updateJournalEntryStatus(
  storageKey: string,
  status: StorageRecoveryJournalEntry["status"],
  lastFailureReason?: string | null
): Promise<boolean> {
  const entries = await readRecoveryJournal();
  const idx = entries.findIndex((e) => e.storageKey === storageKey);
  if (idx < 0) return false;

  const entry = entries[idx];
  const now = new Date().toISOString();

  entries[idx] = {
    ...entry,
    status,
    lastFailureReason: lastFailureReason !== undefined ? lastFailureReason : entry.lastFailureReason,
    updatedAt: now,
    nextRetryAfter: status === "FAILED" ? computeNextRetryTimestamp(entry.attempts + 1) : null,
  };

  await writeRecoveryJournalAtomic(entries);
  return true;
}

/**
 * Queries active pending/failed storage recovery jobs from the private journal
 */
export async function getPendingStorageRecoveryJobs(): Promise<StorageRecoveryJournalEntry[]> {
  const entries = await readRecoveryJournal();
  return entries.filter((e) => e.status === "PENDING" || e.status === "FAILED");
}

/**
 * Clears private recovery journal (used for isolated test environments)
 */
export async function clearRecoveryJournalForTest(): Promise<void> {
  const journalPath = getRecoveryJournalPath();
  try {
    await fs.promises.unlink(journalPath);
  } catch (err: unknown) {
    const error = err as NodeJS.ErrnoException;
    if (error.code !== "ENOENT") throw err;
  }
}

/**
 * Durably records an uncommitted or aborted storage object for safe reconciliation.
 * Writes to local recovery journal first (guaranteeing durability during DB outages),
 * then syncs to PostgreSQL if available.
 */
export async function recordStorageCleanupJob(params: {
  storageKey: string;
  sha256Checksum?: string;
  fileSizeBytes?: number;
  reason: string;
  lastFailureReason?: string;
}): Promise<{ recordedInDatabase: boolean; recordedInJournal: boolean }> {
  let recordedInJournal = false;
  let recordedInDatabase = false;

  // 1. ALWAYS persist to local append-only recovery journal first (Crash-consistent double-fault protection)
  try {
    await appendOrUpdateJournalEntry({
      storageKey: params.storageKey,
      sha256Checksum: params.sha256Checksum,
      fileSizeBytes: params.fileSizeBytes,
      reason: params.reason,
      lastFailureReason: params.lastFailureReason,
    });
    recordedInJournal = true;
  } catch (journalErr) {
    console.error(`[StorageCleanup] Failed to record in local recovery journal:`, journalErr);
  }

  // 2. Persist to PostgreSQL if database is expected online
  if (isDatabaseExpectedOnline()) {
    try {
      await prisma.fdrStorageCleanupJob.upsert({
        where: { storageKey: params.storageKey },
        create: {
          storageKey: params.storageKey,
          sha256Checksum: params.sha256Checksum || null,
          fileSizeBytes: params.fileSizeBytes || null,
          reason: params.reason,
          status: "PENDING",
          attempts: 1,
          lastFailureReason: params.lastFailureReason || null,
        },
        update: {
          attempts: { increment: 1 },
          lastFailureReason: params.lastFailureReason || null,
          status: "PENDING",
        },
      });
      recordedInDatabase = true;
    } catch (dbErr) {
      console.warn(`[StorageCleanup] Database write failed for cleanup job:`, dbErr);
    }
  } else {
    console.warn(
      `[StorageCleanup] Database offline: cleanup job durably preserved in local recovery journal for storageKey ${params.storageKey}`
    );
  }

  return { recordedInDatabase, recordedInJournal };
}

/**
 * Safely cleans up uncommitted document bytes.
 * If physical deletion fails, durably tracks the orphan object in PostgreSQL and local recovery journal.
 */
export async function cleanupUncommittedDocument(
  storageKey: string,
  meta?: {
    sha256Checksum?: string;
    fileSizeBytes?: number;
    reason?: string;
    category?: StorageBucketCategory;
  }
): Promise<{
  cleaned: boolean;
  error?: string;
  trackedInJournal?: boolean;
  trackedInDatabase?: boolean;
}> {
  try {
    const opOptions = meta?.category ? { category: meta.category } : undefined;
    await deleteDocument(storageKey, opOptions);
    // Requirement 6: Do not mark cleanup successful until deletion is confirmed
    const stillExists = await storageFileExists(storageKey, opOptions);
    if (!stillExists) {
      // If journal entry existed, mark it as completed
      await updateJournalEntryStatus(storageKey, "COMPLETED");
      return { cleaned: true };
    } else {
      throw new Error(`File '${storageKey}' still exists on storage after deleteDocument.`);
    }
  } catch (err: unknown) {
    const errorMsg = err instanceof Error ? err.message : String(err);
    console.error(`[StorageCleanup] Failed to unlink storageKey ${storageKey}:`, errorMsg);

    // Durably track in both recovery journal and database (double-fault protection)
    const trackRes = await recordStorageCleanupJob({
      storageKey,
      sha256Checksum: meta?.sha256Checksum,
      fileSizeBytes: meta?.fileSizeBytes,
      reason: meta?.reason || "ROLLBACK_UNCOMMITTED_UPLOAD",
      lastFailureReason: errorMsg,
    });

    return {
      cleaned: false,
      error: errorMsg,
      trackedInJournal: trackRes.recordedInJournal,
      trackedInDatabase: trackRes.recordedInDatabase,
    };
  }
}

/**
 * Reconciles pending storage cleanup jobs.
 * SAFETY INVARIANT: Never deletes a file if referenced by any committed FdrDocument!
 * DEFERRAL RULE: If database is offline, defers safely rather than guessing.
 */
export async function reconcilePendingStorageCleanups(): Promise<{
  processed: number;
  removed: number;
  failed: number;
  deferred: number;
  journalProcessed: number;
}> {
  let removed = 0;
  let failed = 0;
  let deferred = 0;
  let journalProcessed = 0;
  let dbJobsProcessed = 0;

  // CRITICAL SAFETY REQUIREMENT 3:
  // If database is offline, we CANNOT establish whether files are committed.
  // We MUST safely defer deletion rather than guessing!
  if (!isDatabaseExpectedOnline()) {
    const journalEntries = await readRecoveryJournal();
    const pendingCount = journalEntries.filter(
      (e) => e.status === "PENDING" || e.status === "FAILED"
    ).length;
    console.warn(
      `[StorageCleanup] Database offline: safely deferring ${pendingCount} pending storage cleanups to protect committed records.`
    );
    return {
      processed: 0,
      removed: 0,
      failed: 0,
      deferred: pendingCount,
      journalProcessed: 0,
    };
  }

  // 1. Reconcile database-tracked jobs
  try {
    const pendingJobs = await prisma.fdrStorageCleanupJob.findMany({
      where: { status: { in: ["PENDING", "FAILED"] } },
      take: 50,
    });
    dbJobsProcessed = pendingJobs.length;

    for (const job of pendingJobs) {
      // Safety Invariant: Check if committed document references this storageKey
      const committedDoc = await prisma.fdrDocument.findUnique({
        where: { storageKey: job.storageKey },
        select: { id: true },
      });

      if (committedDoc) {
        // Document was successfully committed! Do NOT delete!
        await prisma.fdrStorageCleanupJob.update({
          where: { id: job.id },
          data: { status: "SUPERSEDED_COMMITTED" },
        });
        await updateJournalEntryStatus(job.storageKey, "SUPERSEDED_COMMITTED");
        continue;
      }

      if (job.attempts >= MAX_CLEANUP_ATTEMPTS) {
        await prisma.fdrStorageCleanupJob.update({
          where: { id: job.id },
          data: {
            status: "FAILED",
            lastFailureReason: `Max attempts (${MAX_CLEANUP_ATTEMPTS}) exhausted. ${job.lastFailureReason || ""}`,
          },
        });
        failed++;
        continue;
      }

      try {
        await deleteDocument(job.storageKey);
        const stillExists = await storageFileExists(job.storageKey);
        if (!stillExists) {
          await prisma.fdrStorageCleanupJob.update({
            where: { id: job.id },
            data: { status: "COMPLETED", lastFailureReason: null },
          });
          await updateJournalEntryStatus(job.storageKey, "COMPLETED");
          removed++;
        } else {
          throw new Error("File still exists on disk after unlink attempt.");
        }
      } catch (delErr) {
        const errMsg = delErr instanceof Error ? delErr.message : String(delErr);
        await prisma.fdrStorageCleanupJob.update({
          where: { id: job.id },
          data: {
            status: "FAILED",
            attempts: { increment: 1 },
            lastFailureReason: errMsg,
          },
        });
        await updateJournalEntryStatus(job.storageKey, "FAILED", errMsg);
        failed++;
      }
    }
  } catch (err) {
    console.error("[StorageCleanup] Database reconciliation query failed:", err);
  }

  // 2. Reconcile journal entries (to pick up jobs recorded while DB was offline)
  try {
    const journalEntries = await readRecoveryJournal();
    const now = new Date();

    for (const entry of journalEntries) {
      if (entry.status !== "PENDING" && entry.status !== "FAILED") continue;

      // Check exponential backoff window
      if (entry.nextRetryAfter && new Date(entry.nextRetryAfter) > now) {
        deferred++;
        continue;
      }

      journalProcessed++;

      // Check committed status in PostgreSQL
      let committedDoc = null;
      try {
        committedDoc = await prisma.fdrDocument.findUnique({
          where: { storageKey: entry.storageKey },
          select: { id: true },
        });
      } catch {
        // If DB query fails, defer safely
        deferred++;
        continue;
      }

      if (committedDoc) {
        await updateJournalEntryStatus(entry.storageKey, "SUPERSEDED_COMMITTED");
        continue;
      }

      if (entry.attempts >= entry.maxAttempts) {
        await updateJournalEntryStatus(
          entry.storageKey,
          "FAILED",
          `Max retry attempts (${entry.maxAttempts}) exhausted.`
        );
        failed++;
        continue;
      }

      try {
        await deleteDocument(entry.storageKey);
        const stillExists = await storageFileExists(entry.storageKey);
        if (!stillExists) {
          await updateJournalEntryStatus(entry.storageKey, "COMPLETED");
          removed++;
        } else {
          throw new Error("File still exists on disk after unlink attempt.");
        }
      } catch (err) {
        const errMsg = err instanceof Error ? err.message : String(err);
        await updateJournalEntryStatus(entry.storageKey, "FAILED", errMsg);
        failed++;
      }
    }
  } catch (jErr) {
    console.error("[StorageCleanup] Journal reconciliation failed:", jErr);
  }

  return {
    processed: dbJobsProcessed + journalProcessed,
    removed,
    failed,
    deferred,
    journalProcessed,
  };
}
