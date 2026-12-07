import fs from "node:fs";
import path from "node:path";
import { SupabaseStorageProvider } from "../src/lib/storage/supabaseStorageProvider.ts";
import { migrateLocalDocumentsToSupabase } from "../src/lib/storage/storageMigration.ts";

function loadDotEnvIfPresent(): void {
  const envPath = path.join(process.cwd(), ".env");
  if (!fs.existsSync(envPath)) return;
  const content = fs.readFileSync(envPath, "utf-8");
  for (const line of content.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eqIdx = trimmed.indexOf("=");
    if (eqIdx <= 0) continue;
    const key = trimmed.slice(0, eqIdx).trim();
    let value = trimmed.slice(eqIdx + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    if (!process.env[key]) {
      process.env[key] = value;
    }
  }
}

async function main() {
  loadDotEnvIfPresent();
  const dryRun = process.argv.includes("--dry-run");

  if (!dryRun) {
    if (!process.env.SUPABASE_URL || !process.env.SUPABASE_SERVICE_ROLE_KEY) {
      console.error(
        "ERROR: SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY must be set in environment or .env before executing live migration."
      );
      process.exit(2);
    }

    const supa = new SupabaseStorageProvider();
    const bucketStatuses = await supa.ensurePrivateBuckets();
    console.log("Private Bucket Verification:");
    for (const b of bucketStatuses) {
      console.log(
        `  - ${b.bucket} (${b.category}): public=${b.isPublic}, created=${b.created}, remediated=${b.wasUpdatedToPrivate}`
      );
    }
  }

  const summary = await migrateLocalDocumentsToSupabase({ dryRun });
  console.log("\nMigration Summary:");
  console.log(
    JSON.stringify(
      {
        dryRun,
        totalInventoried: summary.totalInventoried,
        migratedCount: summary.migratedCount,
        alreadyVerifiedCount: summary.alreadyVerifiedCount,
        skippedUnlinkedCount: summary.skippedUnlinkedCount,
        failedCount: summary.failedCount,
        localFilesDeleted: summary.localFilesDeleted,
        manifestPath: summary.manifestPath,
      },
      null,
      2
    )
  );

  for (const entry of summary.entries) {
    console.log(
      `  [${entry.status}] ${entry.kind} doc=${entry.documentId} bucket=${entry.targetBucket} sha=${entry.expectedSha256 || "none"}`
    );
    if (entry.lastError) {
      console.error(`    error: ${entry.lastError}`);
    }
  }

  if (summary.failedCount > 0) {
    process.exit(1);
  }
}

main().catch((err) => {
  console.error("Storage migration aborted:", err instanceof Error ? err.message : String(err));
  process.exit(1);
});
