/**
 * Synchronization cache disabled in Priority 1.5B.3 until principal-scoped cache
 * key hashing is separately validated, preventing cross-principal or stale
 * jurisdiction payload collisions across officers and institutions.
 */
import type { FdrSyncResponseDto } from "./types.ts";

export function getCachedSyncResponse(key: string): FdrSyncResponseDto | null {
  void key;
  return null;
}

export function setCachedSyncResponse(
  key: string,
  payload: FdrSyncResponseDto,
  ttlMs: number = 3000
): void {
  void key;
  void payload;
  void ttlMs;
}

export function invalidateSyncCache(): void {
  // No-op while shared response micro-cache is disabled
}
