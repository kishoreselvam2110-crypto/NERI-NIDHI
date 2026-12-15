import type { Prisma } from "../../generated/prisma/client.ts";
import prisma from "../db.ts";

const SHA256_K = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
]);

function rotr(value: number, bits: number): number {
  return (value >>> bits) | (value << (32 - bits));
}

function sha256Hex(message: string): string {
  const bytes = new TextEncoder().encode(message);
  const bitLenHi = Math.floor((bytes.length * 8) / 0x100000000);
  const bitLenLo = (bytes.length * 8) >>> 0;

  const paddedLen = Math.ceil((bytes.length + 9) / 64) * 64;
  const padded = new Uint8Array(paddedLen);
  padded.set(bytes, 0);
  padded[bytes.length] = 0x80;

  const view = new DataView(padded.buffer);
  view.setUint32(paddedLen - 8, bitLenHi, false);
  view.setUint32(paddedLen - 4, bitLenLo, false);

  let h0 = 0x6a09e667;
  let h1 = 0xbb67ae85;
  let h2 = 0x3c6ef372;
  let h3 = 0xa54ff53a;
  let h4 = 0x510e527f;
  let h5 = 0x9b05688c;
  let h6 = 0x1f83d9ab;
  let h7 = 0x5be0cd19;

  const w = new Uint32Array(64);
  for (let offset = 0; offset < paddedLen; offset += 64) {
    for (let i = 0; i < 16; i++) {
      w[i] = view.getUint32(offset + i * 4, false);
    }
    for (let i = 16; i < 64; i++) {
      const s0 = rotr(w[i - 15], 7) ^ rotr(w[i - 15], 18) ^ (w[i - 15] >>> 3);
      const s1 = rotr(w[i - 2], 17) ^ rotr(w[i - 2], 19) ^ (w[i - 2] >>> 10);
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0;
    }

    let a = h0;
    let b = h1;
    let c = h2;
    let d = h3;
    let e = h4;
    let f = h5;
    let g = h6;
    let h = h7;

    for (let i = 0; i < 64; i++) {
      const S1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
      const ch = (e & f) ^ (~e & g);
      const temp1 = (h + S1 + ch + SHA256_K[i] + w[i]) >>> 0;
      const S0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const temp2 = (S0 + maj) >>> 0;

      h = g;
      g = f;
      f = e;
      e = (d + temp1) >>> 0;
      d = c;
      c = b;
      b = a;
      a = (temp1 + temp2) >>> 0;
    }

    h0 = (h0 + a) >>> 0;
    h1 = (h1 + b) >>> 0;
    h2 = (h2 + c) >>> 0;
    h3 = (h3 + d) >>> 0;
    h4 = (h4 + e) >>> 0;
    h5 = (h5 + f) >>> 0;
    h6 = (h6 + g) >>> 0;
    h7 = (h7 + h) >>> 0;
  }

  return [h0, h1, h2, h3, h4, h5, h6, h7]
    .map((word) => word.toString(16).padStart(8, "0"))
    .join("");
}

export interface FdrAuditEventInput {
  fdrId?: string | null;
  institutionId?: string | null;
  actorId: string;
  actorName: string;
  actorRole: string;
  action: string;
  entityType: string;
  entityId: string;
  correlationId?: string | null;
  reason?: string | null;
  beforeState?: Record<string, unknown> | null;
  afterState?: Record<string, unknown> | null;
  details?: Record<string, unknown> | null;
}

export interface AuditChainVerificationResult {
  intact: boolean;
  totalChecked: number;
  brokenAtId: string | null;
  brokenReason: string | null;
  limitationNotice: string;
}

export const AUDIT_CHAIN_LIMITATION_NOTICE =
  "Application-level SHA-256 hash chaining detects unchained or modified rows written via standard application paths, but is NOT cryptographically immutable against privileged PostgreSQL administrators or superusers with direct SQL UPDATE/DELETE access.";

export function computeAuditEntryHash(params: {
  previousHash: string;
  fdrId?: string | null;
  institutionId?: string | null;
  actorId: string;
  action: string;
  entityType: string;
  entityId: string;
  correlationId?: string | null;
  reason?: string | null;
  beforeStateJson?: string | null;
  afterStateJson?: string | null;
  detailsJson?: string | null;
  createdAtIso: string;
}): string {
  const canonical = JSON.stringify({
    previousHash: params.previousHash,
    fdrId: params.fdrId || null,
    institutionId: params.institutionId || null,
    actorId: params.actorId,
    action: params.action,
    entityType: params.entityType,
    entityId: params.entityId,
    correlationId: params.correlationId || null,
    reason: params.reason || null,
    beforeStateJson: params.beforeStateJson || null,
    afterStateJson: params.afterStateJson || null,
    detailsJson: params.detailsJson || null,
    createdAtIso: params.createdAtIso,
  });
  return sha256Hex(canonical);
}

type AuditTxClient = Prisma.TransactionClient | typeof prisma;

/**
 * Records a richly structured, correlation-tracked audit entry chained via SHA-256
 * to the most recent chained audit log entry inside the active Prisma transaction.
 */
export async function recordFdrAuditLogTx(
  tx: AuditTxClient,
  input: FdrAuditEventInput
) {
  const now = new Date();
  const createdAtIso = now.toISOString();
  const correlationId = input.correlationId || globalThis.crypto.randomUUID();
  const beforeStateJson = input.beforeState ? JSON.stringify(input.beforeState) : null;
  const afterStateJson = input.afterState ? JSON.stringify(input.afterState) : null;
  const detailsJson = input.details ? JSON.stringify(input.details) : null;

  const latestChained = await tx.fdrAuditLog.findFirst({
    where: { entryHash: { not: null } },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    select: { entryHash: true },
  });

  const previousHash = latestChained?.entryHash || "GENESIS";
  const entryHash = computeAuditEntryHash({
    previousHash,
    fdrId: input.fdrId,
    institutionId: input.institutionId,
    actorId: input.actorId,
    action: input.action,
    entityType: input.entityType,
    entityId: input.entityId,
    correlationId,
    reason: input.reason,
    beforeStateJson,
    afterStateJson,
    detailsJson,
    createdAtIso,
  });

  return tx.fdrAuditLog.create({
    data: {
      fdrId: input.fdrId ?? null,
      institutionId: input.institutionId ?? null,
      actorId: input.actorId,
      actorName: input.actorName,
      actorRole: input.actorRole,
      action: input.action,
      entityType: input.entityType,
      entityId: input.entityId,
      correlationId,
      reason: input.reason ?? null,
      beforeStateJson,
      afterStateJson,
      previousHash,
      entryHash,
      detailsJson,
      createdAt: now,
    },
  });
}

/**
 * Verifies the integrity of a chronologically ordered sequence of chained FdrAuditLog records.
 */
export function verifyAuditHashChain(
  entries: Array<{
    id: string;
    fdrId: string | null;
    institutionId: string | null;
    actorId: string;
    action: string;
    entityType: string;
    entityId: string;
    correlationId: string | null;
    reason: string | null;
    beforeStateJson: string | null;
    afterStateJson: string | null;
    detailsJson: string | null;
    previousHash: string | null;
    entryHash: string | null;
    createdAt: Date;
  }>
): AuditChainVerificationResult {
  const chained = entries.filter((e) => e.entryHash !== null);
  let expectedPrev: string | null = null;

  for (const row of chained) {
    if (expectedPrev !== null && row.previousHash !== expectedPrev) {
      return {
        intact: false,
        totalChecked: chained.length,
        brokenAtId: row.id,
        brokenReason: `Previous-hash link mismatch at audit row ${row.id}: expected ${expectedPrev}, found ${row.previousHash}.`,
        limitationNotice: AUDIT_CHAIN_LIMITATION_NOTICE,
      };
    }

    const recomputed = computeAuditEntryHash({
      previousHash: row.previousHash || "GENESIS",
      fdrId: row.fdrId,
      institutionId: row.institutionId,
      actorId: row.actorId,
      action: row.action,
      entityType: row.entityType,
      entityId: row.entityId,
      correlationId: row.correlationId,
      reason: row.reason,
      beforeStateJson: row.beforeStateJson,
      afterStateJson: row.afterStateJson,
      detailsJson: row.detailsJson,
      createdAtIso: row.createdAt.toISOString(),
    });

    if (recomputed !== row.entryHash) {
      return {
        intact: false,
        totalChecked: chained.length,
        brokenAtId: row.id,
        brokenReason: `Payload digest mismatch at audit row ${row.id}.`,
        limitationNotice: AUDIT_CHAIN_LIMITATION_NOTICE,
      };
    }

    expectedPrev = row.entryHash;
  }

  return {
    intact: true,
    totalChecked: chained.length,
    brokenAtId: null,
    brokenReason: null,
    limitationNotice: AUDIT_CHAIN_LIMITATION_NOTICE,
  };
}
