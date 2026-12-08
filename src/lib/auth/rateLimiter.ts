import prisma, { isDatabaseExpectedOnline } from "../db.ts";

/**
 * Multi-instance capable rate limiter for sensitive authentication endpoints.
 * Persists attempt counters and lockout windows in PostgreSQL (`auth_rate_limits`)
 * with in-memory fallback for isolated unit tests and offline resilience.
 */

interface RateLimitRecord {
  attempts: number;
  firstAttemptAt: number;
  blockedUntil: number | null;
}

const rateLimitStore = new Map<string, RateLimitRecord>();

const CLEANUP_INTERVAL_MS = 5 * 60 * 1000;
let cleanupTimer: NodeJS.Timeout | null = null;

function ensureCleanupTimer() {
  if (!cleanupTimer && typeof setInterval !== "undefined") {
    cleanupTimer = setInterval(() => {
      const now = Date.now();
      for (const [key, record] of rateLimitStore.entries()) {
        if (
          record.blockedUntil &&
          record.blockedUntil < now &&
          now - record.firstAttemptAt > 60 * 60 * 1000
        ) {
          rateLimitStore.delete(key);
        } else if (!record.blockedUntil && now - record.firstAttemptAt > 30 * 60 * 1000) {
          rateLimitStore.delete(key);
        }
      }
    }, CLEANUP_INTERVAL_MS);
    if (cleanupTimer.unref) {
      cleanupTimer.unref();
    }
  }
}

export interface RateLimitOptions {
  maxAttempts?: number; // default: 5
  windowMs?: number; // default: 15 minutes
  blockDurationMs?: number; // default: 15 minutes
}

export interface RateLimitCheckResult {
  allowed: boolean;
  remainingAttempts: number;
  retryAfterSeconds?: number;
}

/**
 * Synchronous in-memory rate-limit check (kept for synchronous unit tests & fallback).
 */
export function checkRateLimit(
  identifier: string,
  options: RateLimitOptions = {}
): RateLimitCheckResult {
  ensureCleanupTimer();

  const maxAttempts = options.maxAttempts ?? 5;
  const windowMs = options.windowMs ?? 15 * 60 * 1000;
  const now = Date.now();

  const record = rateLimitStore.get(identifier);
  if (!record) {
    return { allowed: true, remainingAttempts: maxAttempts };
  }

  if (record.blockedUntil && record.blockedUntil > now) {
    const retryAfterSeconds = Math.ceil((record.blockedUntil - now) / 1000);
    return { allowed: false, remainingAttempts: 0, retryAfterSeconds };
  }

  if (now - record.firstAttemptAt > windowMs) {
    rateLimitStore.delete(identifier);
    return { allowed: true, remainingAttempts: maxAttempts };
  }

  const remaining = Math.max(0, maxAttempts - record.attempts);
  return { allowed: remaining > 0, remainingAttempts: remaining };
}

/**
 * Synchronous in-memory failure counter (kept for synchronous unit tests & fallback).
 */
export function recordFailedAttempt(
  identifier: string,
  options: RateLimitOptions = {}
): { blocked: boolean; retryAfterSeconds?: number } {
  const maxAttempts = options.maxAttempts ?? 5;
  const blockDurationMs = options.blockDurationMs ?? 15 * 60 * 1000;
  const windowMs = options.windowMs ?? 15 * 60 * 1000;
  const now = Date.now();

  let record = rateLimitStore.get(identifier);
  if (!record || (now - record.firstAttemptAt > windowMs && (!record.blockedUntil || record.blockedUntil <= now))) {
    record = { attempts: 1, firstAttemptAt: now, blockedUntil: null };
    rateLimitStore.set(identifier, record);
    return { blocked: false };
  }

  record.attempts += 1;

  if (record.attempts >= maxAttempts) {
    record.blockedUntil = now + blockDurationMs;
    const retryAfterSeconds = Math.ceil(blockDurationMs / 1000);
    return { blocked: true, retryAfterSeconds };
  }

  return { blocked: false };
}

export function resetRateLimit(identifier: string): void {
  rateLimitStore.delete(identifier);
}

export function clearRateLimitStore(): void {
  rateLimitStore.clear();
}

/**
 * Durable multi-instance rate-limit check backed by PostgreSQL `auth_rate_limits`.
 */
export async function checkRateLimitDurable(
  identifier: string,
  options: RateLimitOptions = {}
): Promise<RateLimitCheckResult> {
  const memCheck = checkRateLimit(identifier, options);
  if (!memCheck.allowed) {
    return memCheck;
  }

  if (!isDatabaseExpectedOnline()) {
    return memCheck;
  }

  const maxAttempts = options.maxAttempts ?? 5;
  const windowMs = options.windowMs ?? 15 * 60 * 1000;
  const now = Date.now();

  try {
    const dbRecord = await prisma.authRateLimit.findUnique({
      where: { identifier },
    });

    if (!dbRecord) {
      return { allowed: true, remainingAttempts: maxAttempts };
    }

    if (dbRecord.blockedUntil && dbRecord.blockedUntil.getTime() > now) {
      const retryAfterSeconds = Math.ceil((dbRecord.blockedUntil.getTime() - now) / 1000);
      rateLimitStore.set(identifier, {
        attempts: dbRecord.attempts,
        firstAttemptAt: dbRecord.firstAttemptAt.getTime(),
        blockedUntil: dbRecord.blockedUntil.getTime(),
      });
      return { allowed: false, remainingAttempts: 0, retryAfterSeconds };
    }

    if (now - dbRecord.firstAttemptAt.getTime() > windowMs) {
      await prisma.authRateLimit.delete({ where: { identifier } }).catch(() => {});
      rateLimitStore.delete(identifier);
      return { allowed: true, remainingAttempts: maxAttempts };
    }

    const remaining = Math.max(0, maxAttempts - dbRecord.attempts);
    rateLimitStore.set(identifier, {
      attempts: dbRecord.attempts,
      firstAttemptAt: dbRecord.firstAttemptAt.getTime(),
      blockedUntil: dbRecord.blockedUntil ? dbRecord.blockedUntil.getTime() : null,
    });
    return { allowed: remaining > 0, remainingAttempts: remaining };
  } catch {
    return memCheck;
  }
}

/**
 * Durable multi-instance failure counter persisted atomically in PostgreSQL.
 */
export async function recordFailedAttemptDurable(
  identifier: string,
  options: RateLimitOptions = {}
): Promise<{ blocked: boolean; retryAfterSeconds?: number; attempts: number }> {
  const memRes = recordFailedAttempt(identifier, options);

  if (!isDatabaseExpectedOnline()) {
    const rec = rateLimitStore.get(identifier);
    return { ...memRes, attempts: rec?.attempts ?? 1 };
  }

  const maxAttempts = options.maxAttempts ?? 5;
  const windowMs = options.windowMs ?? 15 * 60 * 1000;
  const blockDurationMs = options.blockDurationMs ?? 15 * 60 * 1000;
  const now = new Date();
  const nowMs = now.getTime();

  try {
    const result = await prisma.$transaction(async (tx) => {
      const existing = await tx.authRateLimit.findUnique({
        where: { identifier },
      });

      const isExpiredWindow =
        !existing ||
        (nowMs - existing.firstAttemptAt.getTime() > windowMs &&
          (!existing.blockedUntil || existing.blockedUntil.getTime() <= nowMs));

      if (isExpiredWindow) {
        const blocked = 1 >= maxAttempts;
        const blockedUntil = blocked ? new Date(nowMs + blockDurationMs) : null;
        await tx.authRateLimit.upsert({
          where: { identifier },
          create: {
            identifier,
            attempts: 1,
            firstAttemptAt: now,
            blockedUntil,
          },
          update: {
            attempts: 1,
            firstAttemptAt: now,
            blockedUntil,
          },
        });
        return {
          attempts: 1,
          firstAttemptAt: nowMs,
          blockedUntil: blockedUntil ? blockedUntil.getTime() : null,
          blocked,
        };
      }

      const nextAttempts = existing.attempts + 1;
      const shouldBlock = nextAttempts >= maxAttempts;
      const nextBlockedUntil = shouldBlock
        ? new Date(nowMs + blockDurationMs)
        : existing.blockedUntil;

      await tx.authRateLimit.update({
        where: { identifier },
        data: {
          attempts: nextAttempts,
          blockedUntil: nextBlockedUntil,
        },
      });

      return {
        attempts: nextAttempts,
        firstAttemptAt: existing.firstAttemptAt.getTime(),
        blockedUntil: nextBlockedUntil ? nextBlockedUntil.getTime() : null,
        blocked: shouldBlock,
      };
    });

    rateLimitStore.set(identifier, {
      attempts: result.attempts,
      firstAttemptAt: result.firstAttemptAt,
      blockedUntil: result.blockedUntil,
    });

    if (result.blocked) {
      return {
        blocked: true,
        retryAfterSeconds: Math.ceil(blockDurationMs / 1000),
        attempts: result.attempts,
      };
    }

    return { blocked: false, attempts: result.attempts };
  } catch {
    const rec = rateLimitStore.get(identifier);
    return { ...memRes, attempts: rec?.attempts ?? 1 };
  }
}

export async function resetRateLimitDurable(identifier: string): Promise<void> {
  resetRateLimit(identifier);
  if (!isDatabaseExpectedOnline()) return;
  try {
    await prisma.authRateLimit.delete({ where: { identifier } }).catch(() => {});
  } catch {
    // Ignore missing entry
  }
}
