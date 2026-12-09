import fs from "node:fs";
import path from "node:path";

export type TestExecutionTier =
  | "UNIT"
  | "MOCKED_SERVICE"
  | "LOCAL_POSTGRES"
  | "SUPABASE_INTEGRATION"
  | "BROWSER_E2E";

export class DatabaseIsolationError extends Error {
  readonly code: string;
  constructor(message: string, code = "DATABASE_ISOLATION_VIOLATION") {
    super(message);
    this.name = "DatabaseIsolationError";
    this.code = code;
  }
}

export interface ParsedDatabaseTarget {
  protocol: string;
  hostname: string;
  port: string;
  database: string;
  schema: string;
  isSupabaseHost: boolean;
  isLocalHost: boolean;
}

export function parseDatabaseTarget(databaseUrl: string): ParsedDatabaseTarget {
  let parsed: URL;
  try {
    parsed = new URL(databaseUrl);
  } catch {
    throw new DatabaseIsolationError(
      "Malformed database URL passed to test isolation validator.",
      "INVALID_DATABASE_URL"
    );
  }

  if (parsed.protocol !== "postgresql:" && parsed.protocol !== "postgres:") {
    throw new DatabaseIsolationError(
      `Unsupported database protocol '${parsed.protocol}'. Expected postgresql:.`,
      "UNSUPPORTED_DB_PROTOCOL"
    );
  }

  const hostname = parsed.hostname.toLowerCase();
  const isSupabaseHost =
    hostname.endsWith(".supabase.co") ||
    hostname.endsWith(".supabase.com") ||
    hostname.includes("supabase");
  const isLocalHost =
    hostname === "127.0.0.1" || hostname === "localhost" || hostname === "::1";

  return {
    protocol: parsed.protocol,
    hostname,
    port: parsed.port || "5432",
    database: parsed.pathname.replace(/^\//, "") || "postgres",
    schema: parsed.searchParams.get("schema") || "public",
    isSupabaseHost,
    isLocalHost,
  };
}

/**
 * Extracts ONLY the parsed host/schema metadata of `.env`'s DATABASE_URL (never returns credentials).
 */
export function inspectDefaultEnvDatabaseTarget(
  envFilePath: string = path.resolve(process.cwd(), ".env")
): ParsedDatabaseTarget | null {
  if (!fs.existsSync(envFilePath)) {
    return null;
  }
  const lines = fs.readFileSync(envFilePath, "utf8").split(/\r?\n/);
  for (const line of lines) {
    const match = line.match(/^\s*DATABASE_URL\s*=\s*(.+)$/);
    if (match) {
      const raw = match[1].trim().replace(/^["']|["']$/g, "");
      if (!raw) return null;
      return parseDatabaseTarget(raw);
    }
  }
  return null;
}

export interface ValidateTestDatabaseOptions {
  tier: TestExecutionTier;
  allowDestructiveSetup?: boolean;
  sharedEnvPath?: string;
}

/**
 * Validates database identity boundaries before any integration suite connects:
 * - LOCAL_POSTGRES must target localhost/127.0.0.1 (never shared Supabase).
 * - Destructive setup (truncate/reset/DDL) is strictly prohibited against shared Supabase host.
 * - SUPABASE_INTEGRATION requires explicit RUN_SUPABASE_INTEGRATION_TESTS=true opt-in.
 */
export function validateTestDatabaseTarget(
  candidateUrl: string | undefined,
  options: ValidateTestDatabaseOptions
): ParsedDatabaseTarget {
  if (!candidateUrl || !candidateUrl.trim()) {
    throw new DatabaseIsolationError(
      `Database URL is missing for tier '${options.tier}'. Configure explicit test environment variables instead of relying on development .env.`,
      "MISSING_TEST_DATABASE_URL"
    );
  }

  const target = parseDatabaseTarget(candidateUrl.trim());
  const sharedTarget = inspectDefaultEnvDatabaseTarget(options.sharedEnvPath);

  if (options.tier === "UNIT" || options.tier === "MOCKED_SERVICE") {
    if (target.isSupabaseHost || (sharedTarget && target.hostname === sharedTarget.hostname)) {
      throw new DatabaseIsolationError(
        `Tier '${options.tier}' must NEVER connect to shared or remote Supabase host '${target.hostname}'.`,
        "UNIT_TIER_SHARED_DB_BLOCKED"
      );
    }
    return target;
  }

  if (options.tier === "LOCAL_POSTGRES") {
    if (!target.isLocalHost || target.isSupabaseHost) {
      throw new DatabaseIsolationError(
        `LOCAL_POSTGRES tier rejected remote/shared host '${target.hostname}'. Set LOCAL_TEST_DATABASE_URL to a disposable localhost/127.0.0.1 PostgreSQL database.`,
        "LOCAL_DB_REMOTE_FORBIDDEN"
      );
    }
    if (sharedTarget && target.hostname === sharedTarget.hostname && target.database === sharedTarget.database) {
      throw new DatabaseIsolationError(
        `LOCAL_POSTGRES target matches development .env database '${target.database}'. Use a separate disposable test database.`,
        "LOCAL_DB_COLLIDES_WITH_DEV"
      );
    }
    return target;
  }

  if (options.tier === "SUPABASE_INTEGRATION") {
    if (options.allowDestructiveSetup) {
      if (sharedTarget && target.hostname === sharedTarget.hostname && target.schema === sharedTarget.schema) {
        throw new DatabaseIsolationError(
          `Destructive setup is strictly prohibited on shared Supabase project '${target.hostname}' schema '${target.schema}'. Use LOCAL_POSTGRES or a separate test Supabase project.`,
          "DESTRUCTIVE_SHARED_SUPABASE_FORBIDDEN"
        );
      }
    }
    if (process.env.RUN_SUPABASE_INTEGRATION_TESTS !== "true") {
      throw new DatabaseIsolationError(
        "Dedicated Supabase integration tier requires explicit opt-in: RUN_SUPABASE_INTEGRATION_TESTS=true.",
        "SUPABASE_INTEGRATION_NOT_OPTED_IN"
      );
    }
    return target;
  }

  return target;
}

/**
 * Ensures Prisma failures inside DB integration suites are never caught and treated as passes.
 */
export function rethrowNonSkippablePrismaFailure(err: unknown, contextLabel: string): never {
  const message = err instanceof Error ? err.message : String(err);
  throw new Error(`[DB Failure in ${contextLabel}] Prisma operation failed (not swallowed): ${message}`, {
    cause: err,
  });
}
