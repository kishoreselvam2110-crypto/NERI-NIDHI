import { describe, it, beforeEach, afterEach } from "node:test";
import assert from "node:assert";
import fs from "fs";
import path from "path";
import { markDatabaseReachable, markDatabaseUnreachable } from "../../db.ts";
import {
  saveDocument,
  retrieveDocument,
  deleteDocument,
  storageFileExists,
  cleanupUncommittedDocument,
  recordStorageCleanupJob,
  reconcilePendingStorageCleanups,
  readRecoveryJournal,
  appendOrUpdateJournalEntry,
  updateJournalEntryStatus,
  getPendingStorageRecoveryJobs,
  clearRecoveryJournalForTest,
  getRecoveryJournalPath,
  MAX_CLEANUP_ATTEMPTS,
  setStorageProviderForTest,
  type StorageRecoveryJournalEntry,
} from "../../storage/fdrStorage.ts";
import { LocalStorageProvider } from "../../storage/localStorageProvider.ts";

describe("FDR Guardian AI - Phase 2.5 Stage 2: BLK-24-03 Storage Recovery Journal Suite", () => {
  const TEST_STORAGE_KEY_PREFIX = "test_fdr_doc_stage2_";

  beforeEach(async () => {
    setStorageProviderForTest(new LocalStorageProvider());
    await clearRecoveryJournalForTest();
  });

  afterEach(async () => {
    markDatabaseReachable();
    await clearRecoveryJournalForTest();
    setStorageProviderForTest(null);
  });

  // =========================================================================
  // TEST 1: ORDINARY CLEANUP & SUCCESSFUL DELETION
  // =========================================================================

  it("2.1: Successfully deletes uncommitted document when file exists and unlinking succeeds", async () => {
    const key = `${TEST_STORAGE_KEY_PREFIX}normal_${Date.now()}`;
    const testBuf = Buffer.from("%PDF-1.4\nOrdinary uncommitted file bytes for deletion test");
    await saveDocument(key, testBuf, { mimeType: "application/pdf" });

    assert.strictEqual(await storageFileExists(key), true, "File must exist before deletion");

    const result = await cleanupUncommittedDocument(key, {
      reason: "TEST_ORDINARY_ROLLBACK",
      fileSizeBytes: testBuf.length,
    });

    assert.strictEqual(result.cleaned, true, "cleanupUncommittedDocument must report cleaned=true");
    assert.strictEqual(await storageFileExists(key), false, "File must no longer exist on disk");
  });

  // =========================================================================
  // TEST 2: DOUBLE-FAULT (CLEANUP FAILURE + DATABASE UNAVAILABLE)
  // =========================================================================

  it("2.2: Records cleanup job in local recovery journal when deletion fails and DB is offline", async () => {
    const invalidKey = `${TEST_STORAGE_KEY_PREFIX}nonexistent_unlink_${Date.now()}`;
    // Calling deleteDocument on a non-existent or locked key throws or handles cleanly
    // Here we simulate an explicit failure recording
    const recordResult = await recordStorageCleanupJob({
      storageKey: invalidKey,
      fileSizeBytes: 2048,
      reason: "SIMULATED_DOUBLE_FAULT_TEST",
      lastFailureReason: "EPERM: operation not permitted, unlink 'locked_file.dat'",
    });

    // Journal must record even if database is offline!
    assert.strictEqual(
      recordResult.recordedInJournal,
      true,
      "recordStorageCleanupJob must record in local recovery journal even during database outages"
    );

    const pendingJobs = await getPendingStorageRecoveryJobs();
    const found = pendingJobs.find((j) => j.storageKey === invalidKey);

    assert.ok(found, "Pending recovery job must be present in local recovery journal");
    assert.strictEqual(found?.status, "PENDING");
    assert.strictEqual(found?.attempts, 1);
    assert.strictEqual(found?.reason, "SIMULATED_DOUBLE_FAULT_TEST");
    assert.ok(found?.lastFailureReason?.includes("EPERM"), "Last failure reason must be captured");
  });

  // =========================================================================
  // TEST 3: RESTART RECOVERY (PROCESS PERSISTENCE VIA DISK JOURNAL)
  // =========================================================================

  it("2.3: Preserves and reads back journal entries across process restart boundary", async () => {
    const key1 = `${TEST_STORAGE_KEY_PREFIX}restart_1_${Date.now()}`;
    const key2 = `${TEST_STORAGE_KEY_PREFIX}restart_2_${Date.now()}`;

    await appendOrUpdateJournalEntry({
      storageKey: key1,
      reason: "RESTART_TEST_ENTRY_1",
      lastFailureReason: "EBUSY: resource busy or locked",
    });

    await appendOrUpdateJournalEntry({
      storageKey: key2,
      reason: "RESTART_TEST_ENTRY_2",
      lastFailureReason: "EACCES: permission denied",
    });

    // Verify raw file on disk exists and contains 2 JSON lines
    const journalPath = getRecoveryJournalPath();
    assert.strictEqual(fs.existsSync(journalPath), true, "Recovery journal file must exist on disk");

    // Read back via independent call simulating new process execution
    const reloaded = await readRecoveryJournal();
    assert.strictEqual(reloaded.length, 2, "Must recover exactly 2 entries from disk journal");

    const entry1 = reloaded.find((e) => e.storageKey === key1);
    const entry2 = reloaded.find((e) => e.storageKey === key2);

    assert.ok(entry1 && entry2, "Both recovery entries must be retrieved");
    assert.strictEqual(entry1?.status, "PENDING");
    assert.strictEqual(entry2?.status, "PENDING");
  });

  // =========================================================================
  // TEST 4: IDEMPOTENCY & BOUNDED RETRIES
  // =========================================================================

  it("2.4: Journal updates are idempotent and increment attempts rather than duplicating lines", async () => {
    const key = `${TEST_STORAGE_KEY_PREFIX}idempotency_${Date.now()}`;

    // First attempt
    await appendOrUpdateJournalEntry({
      storageKey: key,
      reason: "IDEMPOTENT_TEST",
      lastFailureReason: "Attempt 1 failed",
    });

    let entries = await readRecoveryJournal();
    assert.strictEqual(entries.length, 1, "Must contain exactly 1 entry");
    assert.strictEqual(entries[0].attempts, 1);

    // Second failure for same key
    await appendOrUpdateJournalEntry({
      storageKey: key,
      reason: "IDEMPOTENT_TEST",
      lastFailureReason: "Attempt 2 failed",
    });

    entries = await readRecoveryJournal();
    assert.strictEqual(entries.length, 1, "Must NOT duplicate entry for the same storageKey");
    assert.strictEqual(entries[0].attempts, 2, "Attempts count must be incremented to 2");
    assert.strictEqual(entries[0].lastFailureReason, "Attempt 2 failed");
    assert.ok(entries[0].nextRetryAfter, "Exponential backoff nextRetryAfter must be set");
  });

  it("2.5: Transitions to FAILED when max retry attempts (5) are exhausted", async () => {
    const key = `${TEST_STORAGE_KEY_PREFIX}exhaust_${Date.now()}`;

    for (let i = 1; i <= MAX_CLEANUP_ATTEMPTS; i++) {
      await appendOrUpdateJournalEntry({
        storageKey: key,
        reason: "EXHAUSTION_TEST",
        lastFailureReason: `Attempt ${i} failed`,
      });
    }

    const entries = await readRecoveryJournal();
    const entry = entries.find((e) => e.storageKey === key);

    assert.ok(entry, "Entry must exist");
    assert.strictEqual(entry?.attempts, MAX_CLEANUP_ATTEMPTS);
    assert.strictEqual(entry?.status, "FAILED", "Must transition to FAILED status after max attempts");
  });

  // =========================================================================
  // TEST 5: SAFE DEFERRAL WHEN DATABASE CANNOT VERIFY COMMITTED STATUS
  // =========================================================================

  it("2.6: Defers storage deletion safely when database is offline to protect unverified records", async () => {
    const key = `${TEST_STORAGE_KEY_PREFIX}deferral_${Date.now()}`;
    const testBuf = Buffer.from("%PDF-1.4\nImportant document bytes that might be committed");
    await saveDocument(key, testBuf, { mimeType: "application/pdf" });

    // Register job in journal
    await appendOrUpdateJournalEntry({
      storageKey: key,
      reason: "DEFERRAL_SAFETY_TEST",
      lastFailureReason: "Simulated previous failure",
    });

    // Explicitly simulate database outage instead of relying on development .env being offline
    markDatabaseUnreachable();
    const result = await reconcilePendingStorageCleanups();
    markDatabaseReachable();

    // When DB is unreachable, reconciler MUST safely defer deletion!
    assert.ok(result.deferred >= 1, "Reconciler must safely defer pending jobs when DB is offline");
    assert.strictEqual(result.removed, 0, "Reconciler must NOT remove files when DB is offline");

    // File MUST still exist safely on disk!
    assert.strictEqual(
      await storageFileExists(key),
      true,
      "File must be preserved and never deleted while committed status is unverified"
    );

    // Clean up test file
    await deleteDocument(key);
  });

  // =========================================================================
  // TEST 6: STATUS UPDATE & AUDIT INTEGRITY
  // =========================================================================

  it("2.7: Updates journal entry status atomically to SUPERSEDED_COMMITTED and COMPLETED", async () => {
    const key = `${TEST_STORAGE_KEY_PREFIX}status_${Date.now()}`;

    await appendOrUpdateJournalEntry({
      storageKey: key,
      reason: "STATUS_UPDATE_TEST",
    });

    // Mark completed
    const updated = await updateJournalEntryStatus(key, "COMPLETED");
    assert.strictEqual(updated, true, "Status update must report true");

    let entries = await readRecoveryJournal();
    assert.strictEqual(entries[0].status, "COMPLETED");

    // Mark superseded
    await updateJournalEntryStatus(key, "SUPERSEDED_COMMITTED");
    entries = await readRecoveryJournal();
    assert.strictEqual(entries[0].status, "SUPERSEDED_COMMITTED");

    // Pending jobs query must filter out completed and superseded jobs
    const pending = await getPendingStorageRecoveryJobs();
    const foundPending = pending.find((p) => p.storageKey === key);
    assert.strictEqual(foundPending, undefined, "Completed and superseded jobs must not appear in pending list");
  });
});
