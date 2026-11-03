/**
 * In-memory micro-cache for high-frequency synchronization calls
 */
import type { FdrSyncResponseDto } from "./types.ts";

interface SyncCacheEntry {
  payload: FdrSyncResponseDto;
  expiresAt: number;
}

const syncCache = new Map<string, SyncCacheEntry>();

export function getCachedSyncResponse(key: string): FdrSyncResponseDto | null {
  const cached = syncCache.get(key);
  if (!cached) return null;
  if (Date.now() > cached.expiresAt) {
    syncCache.delete(key);
    return null;
  }
  return cached.payload;
}

export function setCachedSyncResponse(key: string, payload: FdrSyncResponseDto, ttlMs: number = 3000): void {
  syncCache.set(key, {
    payload,
    expiresAt: Date.now() + ttlMs,
  });
}

export function invalidateSyncCache(): void {
  syncCache.clear();
}
