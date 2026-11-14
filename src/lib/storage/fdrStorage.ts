import fs from "fs";
import path from "path";
import crypto from "crypto";
import prisma, { isDatabaseExpectedOnline } from "../db.ts";

/**
 * SIH26265 FDR Guardian AI - Private Document Storage Service
 *
 * Enforces secure, isolated storage for sensitive financial deposit receipts,
 * bank lien endorsement letters, and tripartite agreements.
 *
 * CRITICAL SECURITY INVARIANTS:
 * 1. Files are NEVER stored in public/ or served via static routes.
 * 2. Filenames on disk are opaque random UUID storage keys (preventing path traversal).
 * 3. Retrieval requires authorized server operations and strict institution-scoping.
 * 4. Content integrity is guarded by SHA-256 cryptographic checksums.
 *
 * ARCHITECTURAL LIMITATION NOTE:
 * Local private storage writes to the local server volume. In multi-instance or serverless
 * deployments, this abstraction can be configured to use S3/Azure Blob/GCS without changing
 * the service contract.
 */

// Storage directory resides strictly outside the public web root
const DEFAULT_STORAGE_PATH = path.join(process.cwd(), "storage", "private", "fdr-documents");

export function getStorageDirectory(): string {
  const customDir = process.env.FDR_STORAGE_DIR;
  const dir = customDir ? path.resolve(customDir) : DEFAULT_STORAGE_PATH;
  return dir;
}

/**
 * Ensures the target storage directory exists with restricted permissions
 */
async function ensureStorageDirectory(): Promise<string> {
  const dir = getStorageDirectory();
  try {
    await fs.promises.mkdir(dir, { recursive: true });
  } catch (err: unknown) {
    const error = err as NodeJS.ErrnoException;
    if (error.code !== "EEXIST") {
      throw new Error(`Failed to initialize private FDR storage directory: ${error.message}`);
    }
  }
  return dir;
}

/**
 * Strict regex validation for storage keys to prohibit any path manipulation
 */
const STORAGE_KEY_REGEX = /^[a-zA-Z0-9_-]{10,128}$/;

export function generateStorageKey(): string {
  const uniqueId = crypto.randomUUID().replace(/-/g, "");
  return `fdr_doc_${Date.now()}_${uniqueId}`;
}

export function computeSha256(buffer: Buffer): string {
  return crypto.createHash("sha256").update(buffer).digest("hex");
}

/**
 * Resolves physical file path safely while guaranteeing it remains within the storage boundary
 */
function resolveSafePath(storageKey: string): string {
  if (!STORAGE_KEY_REGEX.test(storageKey)) {
    throw new Error("Security Alert: Invalid storage key format. Possible path traversal attempt.");
  }

  const baseDir = getStorageDirectory();
  const filePath = path.resolve(baseDir, `${storageKey}.dat`);

  // Canonical boundary check
  const resolvedBase = path.resolve(baseDir);
  if (!filePath.startsWith(resolvedBase + path.sep)) {
    throw new Error("Security Alert: Storage path traversal detected.");
  }

  return filePath;
}

/**
 * Atomically saves a validated document buffer to private storage
 */
export async function saveDocument(
  storageKey: string,
  buffer: Buffer
): Promise<{ bytesWritten: number; checksum: string }> {
  await ensureStorageDirectory();
  const safePath = resolveSafePath(storageKey);
  const checksum = computeSha256(buffer);

  // Write file with atomic mode 0o600 (owner read/write only)
  await fs.promises.writeFile(safePath, buffer, { mode: 0o600, flag: "wx" });

  return {
    bytesWritten: buffer.length,
    checksum,
  };
}

/**
 * Retrieves a document from private storage for streaming to an authorized client
 */
export async function retrieveDocument(
  storageKey: string
): Promise<{ buffer: Buffer; size: number; checksum: string } | null> {
  try {
    const safePath = resolveSafePath(storageKey);
    const buffer = await fs.promises.readFile(safePath);
    const checksum = computeSha256(buffer);

    return {
      buffer,
      size: buffer.length,
      checksum,
    };
  } catch (err: unknown) {
    const error = err as NodeJS.ErrnoException;
    if (error.code === "ENOENT") {
      return null;
    }
    throw error;
  }
}

/**
 * Securely deletes a document (used for rollback during failed database transactions or deletion)
 */
export async function deleteDocument(storageKey: string): Promise<boolean> {
  try {
    const safePath = resolveSafePath(storageKey);
    await fs.promises.unlink(safePath);
    return true;
  } catch (err: unknown) {
    const error = err as NodeJS.ErrnoException;
    if (error.code === "ENOENT") {
      return false;
    }
    throw error;
  }
}

/**
 * Checks if a document physically exists in private storage
 */
export async function storageFileExists(storageKey: string): Promise<boolean> {
  try {
    const safePath = resolveSafePath(storageKey);
    await fs.promises.access(safePath, fs.constants.F_OK);
    return true;
  } catch {
    return false;
  }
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
  }
): Promise<{
  cleaned: boolean;
  error?: string;
  trackedInJournal?: boolean;
  trackedInDatabase?: boolean;
}> {
  try {
    const deleted = await deleteDocument(storageKey);
    // Requirement 6: Do not mark cleanup successful until deletion is confirmed
    const stillExists = await storageFileExists(storageKey);
    if (!stillExists) {
      // If journal entry existed, mark it as completed
      await updateJournalEntryStatus(storageKey, "COMPLETED");
      return { cleaned: true };
    } else {
      throw new Error(`File '${storageKey}' still exists on disk after deleteDocument.`);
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
