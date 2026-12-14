import { Pool } from "pg";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../generated/prisma/client.ts";

const DEFAULT_PG_POOL_MAX = 10;
const DEFAULT_PG_POOL_IDLE_TIMEOUT_MS = 10_000;
const DEFAULT_PG_POOL_CONNECT_TIMEOUT_MS = 10_000;
const VALID_PG_IDENTIFIER = /^[A-Za-z_][A-Za-z0-9_]{0,62}$/;

const globalForPrisma = globalThis as unknown as {
  prisma: PrismaClient | undefined;
  pgPool: Pool | undefined;
  lastDbFailureTimestamp?: number;
};

function parsePositiveSafeIntEnv(envName: string, fallback: number): number {
  const raw = process.env[envName];
  if (raw === undefined || raw.trim() === "") {
    return fallback;
  }
  const trimmed = raw.trim();
  if (!/^\d+$/.test(trimmed)) {
    throw new Error(`Invalid ${envName} value '${raw}': expected a positive integer.`);
  }
  const parsed = Number(trimmed);
  if (!Number.isSafeInteger(parsed) || parsed <= 0) {
    throw new Error(`Invalid ${envName} value '${raw}': must be a positive safe integer.`);
  }
  return parsed;
}

function extractValidatedSchemaFromUrl(connectionString: string | undefined): string | undefined {
  if (!connectionString || !connectionString.trim()) {
    return undefined;
  }
  let parsed: URL;
  try {
    parsed = new URL(connectionString.trim());
  } catch {
    return undefined;
  }
  const rawSchema = parsed.searchParams.get("schema");
  if (!rawSchema || rawSchema.trim() === "") {
    return undefined;
  }
  const trimmedSchema = rawSchema.trim();
  if (!VALID_PG_IDENTIFIER.test(trimmedSchema)) {
    throw new Error(
      `Invalid PostgreSQL schema parameter '${trimmedSchema}' in DATABASE_URL.`
    );
  }
  return trimmedSchema;
}

function createPgPool(): Pool {
  const connectionString = process.env.DATABASE_URL?.trim() || undefined;
  return new Pool({
    ...(connectionString ? { connectionString } : {}),
    max: parsePositiveSafeIntEnv("PG_POOL_MAX", DEFAULT_PG_POOL_MAX),
    idleTimeoutMillis: parsePositiveSafeIntEnv(
      "PG_POOL_IDLE_TIMEOUT_MS",
      DEFAULT_PG_POOL_IDLE_TIMEOUT_MS
    ),
    connectionTimeoutMillis: parsePositiveSafeIntEnv(
      "PG_POOL_CONNECT_TIMEOUT_MS",
      DEFAULT_PG_POOL_CONNECT_TIMEOUT_MS
    ),
  });
}

function createCentralPrismaClient(): PrismaClient {
  const pool = globalForPrisma.pgPool ?? createPgPool();
  const schema = extractValidatedSchemaFromUrl(process.env.DATABASE_URL);
  const adapter = new PrismaPg(pool, {
    ...(schema ? { schema } : {}),
    onPoolError: (err) => {
      console.error("[DB Pool] Idle PostgreSQL client error:", err.message);
    },
  });

  if (process.env.NODE_ENV !== "production") {
    globalForPrisma.pgPool = pool;
  }

  // Graceful process shutdown in managed server runtimes should drain both
  // via `await prisma.$disconnect()` and `await pool.end()` externally; never attach
  // per-module signal handlers inside Next.js modules or end the pool per request.
  return new PrismaClient({
    adapter,
    log: process.env.NODE_ENV === "development" ? ["error", "warn"] : ["error"],
  });
}

export const prisma = globalForPrisma.prisma ?? createCentralPrismaClient();

if (process.env.NODE_ENV !== "production") {
  globalForPrisma.prisma = prisma;
}

export function markDatabaseUnreachable() {
  globalForPrisma.lastDbFailureTimestamp = Date.now();
}

export function markDatabaseReachable() {
  globalForPrisma.lastDbFailureTimestamp = 0;
}

export function isDatabaseExpectedOnline(): boolean {
  const lastFailure = globalForPrisma.lastDbFailureTimestamp || 0;
  if (lastFailure === 0) return true;
  return Date.now() - lastFailure > 30_000;
}

export function getDatabaseFailureTimestamp(): number {
  return globalForPrisma.lastDbFailureTimestamp || 0;
}

export { DatabaseUnavailableError, DocumentNotFoundError, PersistenceError } from "./fdr/errors.ts";
export default prisma;
