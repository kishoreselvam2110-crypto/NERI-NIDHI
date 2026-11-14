/**
 * In-memory IP and account rate limiter for sensitive authentication endpoints.
 * Protects against brute-force password guessing and credential stuffing.
 */

interface RateLimitRecord {
  attempts: number;
  firstAttemptAt: number;
  blockedUntil: number | null;
}

const rateLimitStore = new Map<string, RateLimitRecord>();

// Evict expired records every 5 minutes
const CLEANUP_INTERVAL_MS = 5 * 60 * 1000;
let cleanupTimer: NodeJS.Timeout | null = null;

function ensureCleanupTimer() {
  if (!cleanupTimer && typeof setInterval !== "undefined") {
    cleanupTimer = setInterval(() => {
      const now = Date.now();
      for (const [key, record] of rateLimitStore.entries()) {
        if (record.blockedUntil && record.blockedUntil < now && now - record.firstAttemptAt > 60 * 60 * 1000) {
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
  windowMs?: number; // default: 15 minutes (900,000 ms)
  blockDurationMs?: number; // default: 15 minutes (900,000 ms)
}

/**
 * Checks whether an action for a given identifier (e.g. IP + email) is permitted.
 */
export function checkRateLimit(
  identifier: string,
  options: RateLimitOptions = {}
): { allowed: boolean; remainingAttempts: number; retryAfterSeconds?: number } {
  ensureCleanupTimer();

  const maxAttempts = options.maxAttempts ?? 5;
  const windowMs = options.windowMs ?? 15 * 60 * 1000;
  const blockDurationMs = options.blockDurationMs ?? 15 * 60 * 1000;
  const now = Date.now();

  const record = rateLimitStore.get(identifier);

  if (!record) {
    return { allowed: true, remainingAttempts: maxAttempts };
  }

  // If currently blocked
  if (record.blockedUntil && record.blockedUntil > now) {
    const retryAfterSeconds = Math.ceil((record.blockedUntil - now) / 1000);
    return { allowed: false, remainingAttempts: 0, retryAfterSeconds };
  }

  // If window expired, reset
  if (now - record.firstAttemptAt > windowMs) {
    rateLimitStore.delete(identifier);
    return { allowed: true, remainingAttempts: maxAttempts };
  }

  const remaining = Math.max(0, maxAttempts - record.attempts);
  return { allowed: remaining > 0, remainingAttempts: remaining };
}

/**
 * Records a failed attempt for an identifier. If max attempts are exceeded, blocks the identifier.
 */
export function recordFailedAttempt(
  identifier: string,
  options: RateLimitOptions = {}
): { blocked: boolean; retryAfterSeconds?: number } {
  const maxAttempts = options.maxAttempts ?? 5;
  const blockDurationMs = options.blockDurationMs ?? 15 * 60 * 1000;
  const now = Date.now();

  let record = rateLimitStore.get(identifier);

  if (!record) {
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

/**
 * Resets the rate limit counter upon successful authentication.
 */
export function resetRateLimit(identifier: string): void {
  rateLimitStore.delete(identifier);
}

/**
 * Clears the entire store (for test isolation).
 */
export function clearRateLimitStore(): void {
  rateLimitStore.clear();
}
