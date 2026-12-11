/**
 * FDR GUARDIAN AI — PHASE 09E EXTERNAL IMMUTABLE AUDIT SHIPPING BOUNDARY
 *
 * The application-level PostgreSQL SHA-256 hash chain (auditLog.ts) detects ordinary
 * application-path tampering, but CANNOT defend against privileged database administrators.
 *
 * This module defines the deterministic export, redaction, idempotency, checkpointing,
 * and fail-closed provider contract for shipping audit entries to an external append-only /
 * retention-locked sink. Until a real retention-locked provider is configured and independently
 * verified, status remains `NOT_CONFIGURED` and WORM protection MUST NEVER be claimed.
 */

import crypto from "node:crypto";
import { verifyAuditHashChain } from "./auditLog.ts";

export type ExternalAuditShippingState =
  | "NOT_CONFIGURED"
  | "SHIPPED_RETENTION_LOCKED"
  | "SHIPPED_UNVERIFIED_RETENTION"
  | "DELIVERY_FAILED";

export interface ExportableAuditRecord {
  id: string;
  fdrId: string | null;
  institutionId?: string | null;
  actorId: string | null;
  actorRole: string | null;
  action: string;
  entityType: string;
  entityId: string | null;
  correlationId: string | null;
  reason?: string | null;
  beforeStateJson?: string | null;
  afterStateJson?: string | null;
  detailsJson?: string | null;
  previousHash: string | null;
  entryHash: string | null;
  createdAt: Date | string;
  metadata?: Record<string, unknown> | null;
}

export interface SanitizedAuditExportEntry {
  eventId: string;
  fdrId: string | null;
  actorId: string | null;
  actorRole: string | null;
  action: string;
  entityType: string;
  entityId: string | null;
  correlationId: string | null;
  previousHash: string | null;
  entryHash: string | null;
  timestampIso: string;
  sanitizedMetadata: Record<string, unknown> | null;
}

export interface DeterministicAuditExportBatch {
  schemaVersion: "fdr-audit-export-v1";
  idempotencyKey: string;
  bundleSha256: string;
  recordCount: number;
  firstEventId: string;
  lastEventId: string;
  firstTimestampIso: string;
  lastTimestampIso: string;
  canonicalNdjson: string;
  entries: SanitizedAuditExportEntry[];
}

export interface AuditShippingCheckpoint {
  lastShippedEventId: string;
  lastShippedTimestampIso: string;
  lastBundleSha256: string;
  totalShippedCount: number;
  wormRetentionVerified: boolean;
}

export interface ExternalAuditShippingResult {
  state: ExternalAuditShippingState;
  providerKey: string;
  wormProtected: boolean;
  idempotencyKey: string | null;
  bundleSha256: string | null;
  exportedCount: number;
  attempts: number;
  checkpoint: AuditShippingCheckpoint | null;
  reason: string;
}

export interface ExternalAuditShippingStatusDto {
  providerKey: string;
  configured: boolean;
  state: ExternalAuditShippingState;
  wormProtected: boolean;
  reason: string;
}

export interface ExternalAuditShippingProvider {
  readonly providerKey: string;
  getStatus(): Promise<ExternalAuditShippingStatusDto>;
  shipBatch(batch: DeterministicAuditExportBatch): Promise<ExternalAuditShippingResult>;
}

const SENSITIVE_KEY_PATTERN =
  /password|secret|token|private.?key|api.?key|authorization|cookie|credential|aadhaar|panNumber|phone|email|session/i;
const CONNECTION_STRING_PATTERN = /(?:postgresql|postgres|mysql|sqlite|https?:\/\/[^:\s]+:[^@\s]+@):\/\/[^\s"'<>]+/gi;

function sanitizeValue(value: unknown, depth = 0): unknown {
  if (depth > 4) return "[TRUNCATED_DEPTH]";
  if (value === null || value === undefined) return value;
  if (typeof value === "string") {
    return value
      .replace(CONNECTION_STRING_PATTERN, "[REDACTED_URI]")
      .replace(/eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/g, "[REDACTED_JWT]");
  }
  if (typeof value === "number" || typeof value === "boolean") {
    return value;
  }
  if (Array.isArray(value)) {
    return value.slice(0, 50).map((item) => sanitizeValue(item, depth + 1));
  }
  if (typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const key of Object.keys(value as Record<string, unknown>).sort()) {
      if (SENSITIVE_KEY_PATTERN.test(key)) {
        out[key] = "[REDACTED]";
      } else {
        out[key] = sanitizeValue((value as Record<string, unknown>)[key], depth + 1);
      }
    }
    return out;
  }
  return String(value);
}

export function sanitizeAuditMetadataForExport(
  metadata: Record<string, unknown> | null | undefined
): Record<string, unknown> | null {
  if (!metadata || typeof metadata !== "object") {
    return null;
  }
  return sanitizeValue(metadata, 0) as Record<string, unknown>;
}

function stableJsonStringify(obj: unknown): string {
  if (obj === null || typeof obj !== "object") {
    return JSON.stringify(obj);
  }
  if (Array.isArray(obj)) {
    return "[" + obj.map((item) => stableJsonStringify(item)).join(",") + "]";
  }
  const record = obj as Record<string, unknown>;
  const keys = Object.keys(record).sort();
  return (
    "{" +
    keys.map((k) => `${JSON.stringify(k)}:${stableJsonStringify(record[k])}`).join(",") +
    "}"
  );
}

/**
 * Serializes audit events into canonical sorted NDJSON with a verifiable SHA-256 bundle digest
 * and deterministic idempotency key so retries/replays never create duplicate records.
 */
export function serializeAuditBatchDeterministic(
  records: ExportableAuditRecord[]
): DeterministicAuditExportBatch {
  if (records.length === 0) {
    throw new Error("Cannot serialize an empty audit shipping batch.");
  }

  const ordered = [...records].sort((a, b) => {
    const ta = new Date(a.createdAt).getTime();
    const tb = new Date(b.createdAt).getTime();
    if (ta !== tb) return ta - tb;
    return a.id.localeCompare(b.id);
  });

  const chainCheck = verifyAuditHashChain(
    ordered.map((r) => ({
      id: r.id,
      fdrId: r.fdrId,
      institutionId: r.institutionId ?? null,
      actorId: r.actorId || "SYSTEM",
      action: r.action,
      entityType: r.entityType,
      entityId: r.entityId || "",
      correlationId: r.correlationId,
      reason: r.reason ?? null,
      beforeStateJson: r.beforeStateJson ?? null,
      afterStateJson: r.afterStateJson ?? null,
      detailsJson: r.detailsJson ?? null,
      previousHash: r.previousHash,
      entryHash: r.entryHash,
      createdAt: new Date(r.createdAt),
    }))
  );
  if (!chainCheck.intact && ordered.every((r) => Boolean(r.entryHash))) {
    throw new Error(
      `Local audit hash chain integrity failure before external shipping: ${chainCheck.brokenReason || chainCheck.brokenAtId}`
    );
  }

  const entries: SanitizedAuditExportEntry[] = ordered.map((rec) => ({
    eventId: rec.id,
    fdrId: rec.fdrId,
    actorId: rec.actorId,
    actorRole: rec.actorRole,
    action: rec.action,
    entityType: rec.entityType,
    entityId: rec.entityId,
    correlationId: rec.correlationId,
    previousHash: rec.previousHash,
    entryHash: rec.entryHash,
    timestampIso: new Date(rec.createdAt).toISOString(),
    sanitizedMetadata: sanitizeAuditMetadataForExport(rec.metadata),
  }));

  const canonicalNdjson = entries.map((e) => stableJsonStringify(e)).join("\n") + "\n";
  const bundleSha256 = crypto.createHash("sha256").update(canonicalNdjson, "utf-8").digest("hex");
  const first = entries[0];
  const last = entries[entries.length - 1];
  const idempotencyKey = crypto
    .createHash("sha256")
    .update(`${first.eventId}:${last.eventId}:${entries.length}:${bundleSha256}`)
    .digest("hex");

  return {
    schemaVersion: "fdr-audit-export-v1",
    idempotencyKey,
    bundleSha256,
    recordCount: entries.length,
    firstEventId: first.eventId,
    lastEventId: last.eventId,
    firstTimestampIso: first.timestampIso,
    lastTimestampIso: last.timestampIso,
    canonicalNdjson,
    entries,
  };
}

/**
 * Default unconfigured provider: fails closed and never pretends WORM shipping succeeded.
 */
export class UnconfiguredExternalAuditShipper implements ExternalAuditShippingProvider {
  readonly providerKey = "UNCONFIGURED_WORM_SHIPPER";

  async getStatus(): Promise<ExternalAuditShippingStatusDto> {
    return {
      providerKey: this.providerKey,
      configured: false,
      state: "NOT_CONFIGURED",
      wormProtected: false,
      reason:
        "No external append-only / WORM retention sink (e.g., S3 Object Lock / Cloud Audit Vault) is configured. Local PostgreSQL SHA-256 chain remains intact but is not administrator-immutable.",
    };
  }

  async shipBatch(batch: DeterministicAuditExportBatch): Promise<ExternalAuditShippingResult> {
    return {
      state: "NOT_CONFIGURED",
      providerKey: this.providerKey,
      wormProtected: false,
      idempotencyKey: batch.idempotencyKey,
      bundleSha256: batch.bundleSha256,
      exportedCount: 0,
      attempts: 0,
      checkpoint: null,
      reason:
        "NOT_CONFIGURED: External immutable audit destination is not provisioned. Local audit entries remain preserved.",
    };
  }
}

export function getExternalAuditShippingProvider(): ExternalAuditShippingProvider {
  // No external WORM sink credentials/bucket-lock provider is verified in this deployment.
  return new UnconfiguredExternalAuditShipper();
}

/**
 * Dispatches an audit batch through a configured provider with bounded retries and checkpoint
 * progression. Local audit entries remain untouched even if external delivery fails.
 */
export async function shipAuditBatchWithRetry(
  records: ExportableAuditRecord[],
  options?: {
    provider?: ExternalAuditShippingProvider;
    priorCheckpoint?: AuditShippingCheckpoint | null;
    maxRetries?: number;
    retryDelayMs?: number;
  }
): Promise<ExternalAuditShippingResult> {
  const batch = serializeAuditBatchDeterministic(records);
  const provider = options?.provider || getExternalAuditShippingProvider();
  const maxRetries = Math.max(0, Math.min(3, options?.maxRetries ?? 2));
  const retryDelayMs = Math.max(0, Math.min(2000, options?.retryDelayMs ?? 25));

  const status = await provider.getStatus();
  if (!status.configured || status.state === "NOT_CONFIGURED") {
    return provider.shipBatch(batch);
  }

  let attempts = 0;
  let lastErrorReason = "Unknown delivery error";

  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    attempts++;
    try {
      const res = await provider.shipBatch(batch);
      if (
        res.state === "SHIPPED_RETENTION_LOCKED" ||
        res.state === "SHIPPED_UNVERIFIED_RETENTION"
      ) {
        const previousTotal = options?.priorCheckpoint?.totalShippedCount ?? 0;
        return {
          ...res,
          attempts,
          wormProtected: res.state === "SHIPPED_RETENTION_LOCKED" && res.wormProtected === true,
          checkpoint: {
            lastShippedEventId: batch.lastEventId,
            lastShippedTimestampIso: batch.lastTimestampIso,
            lastBundleSha256: batch.bundleSha256,
            totalShippedCount: previousTotal + batch.recordCount,
            wormRetentionVerified:
              res.state === "SHIPPED_RETENTION_LOCKED" && res.wormProtected === true,
          },
        };
      }
      if (res.state === "NOT_CONFIGURED") {
        return { ...res, attempts, checkpoint: options?.priorCheckpoint ?? null };
      }
      lastErrorReason = res.reason;
    } catch (err: unknown) {
      lastErrorReason = err instanceof Error ? err.message : "Transient external audit failure";
    }

    if (attempt < maxRetries && retryDelayMs > 0) {
      await new Promise((r) => setTimeout(r, retryDelayMs * (attempt + 1)));
    }
  }

  return {
    state: "DELIVERY_FAILED",
    providerKey: provider.providerKey,
    wormProtected: false,
    idempotencyKey: batch.idempotencyKey,
    bundleSha256: batch.bundleSha256,
    exportedCount: 0,
    attempts,
    checkpoint: options?.priorCheckpoint ?? null,
    reason: `External audit delivery failed after ${attempts} attempt(s): ${lastErrorReason}. Local audit entries remain intact.`,
  };
}
