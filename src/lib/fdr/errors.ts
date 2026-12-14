/**
 * SIH26265 FDR Guardian AI - Centralized Domain & Persistence Error Classifications
 */

export class DatabaseUnavailableError extends Error {
  readonly code = "DATABASE_UNAVAILABLE";
  readonly statusCode = 503;

  constructor(message: string = "PostgreSQL database repository is unavailable or offline.", options?: { cause?: unknown }) {
    super(message, options);
    this.name = "DatabaseUnavailableError";
  }
}

export class DocumentNotFoundError extends Error {
  readonly code = "DOCUMENT_NOT_FOUND";
  readonly statusCode = 404;

  constructor(message: string = "Requested document or FDR instrument was not found.", options?: { cause?: unknown }) {
    super(message, options);
    this.name = "DocumentNotFoundError";
  }
}

export class PersistenceError extends Error {
  readonly code = "PERSISTENCE_FAILED";
  readonly statusCode = 500;

  constructor(message: string = "Durable persistence operation failed.", options?: { cause?: unknown }) {
    super(message, options);
    this.name = "PersistenceError";
  }
}

export class AssignmentConflictError extends Error {
  readonly code = "ASSIGNMENT_CONFLICT";
  readonly statusCode = 409;

  constructor(
    message: string = "A conflicting active reviewer assignment already exists for this instrument or was updated concurrently.",
    options?: { cause?: unknown }
  ) {
    super(message, options);
    this.name = "AssignmentConflictError";
  }
}

export class ConcurrencyConflictError extends Error {
  readonly code = "CONCURRENCY_CONFLICT";
  readonly statusCode = 409;

  constructor(
    message: string = "A conflicting concurrent modification was detected.",
    options?: { cause?: unknown }
  ) {
    super(message, options);
    this.name = "ConcurrencyConflictError";
  }
}

const ACTIVE_ASSIGNMENT_UNIQUE_INDEX = "fdr_assignments_fdrId_active_unique_idx";

function normalizeIdentifier(identifier: unknown): string {
  if (typeof identifier !== "string") return "";
  return identifier.trim().replace(/^["'`]+|["'`]+$/g, "");
}

/**
 * Checks whether an error represents a Prisma P2002 unique constraint violation
 * specifically on the active-assignment partial unique index (fdr_assignments_fdrId_active_unique_idx).
 *
 * Supports both legacy Prisma 6 engine metadata (`meta.target`) and Prisma 7
 * PostgreSQL driver adapter metadata (`meta.driverAdapterError.cause.constraint`).
 *
 * CRITICAL SAFETY REQUIREMENT:
 * Does NOT classify P1001 (database connection error), P2003 (foreign key error),
 * P2034 (transaction serialization error), FdrAssignment PK (`id`) collisions,
 * or other P2002 errors (e.g. on users, institutions, or storage keys)
 * as assignment concurrency conflicts. Fails closed when metadata is absent or ambiguous.
 */
export function isActiveAssignmentConflict(err: unknown): boolean {
  if (typeof err !== "object" || err === null) return false;

  const anyErr = err as {
    code?: string;
    meta?: {
      target?: unknown;
      modelName?: string;
      driverAdapterError?: {
        cause?: {
          kind?: string;
          table?: unknown;
          constraint?: {
            fields?: unknown;
            index?: unknown;
          };
        };
      };
    };
    message?: string;
  };

  // Must strictly be Prisma P2002 unique constraint violation
  if (anyErr.code !== "P2002") return false;

  const target = anyErr.meta?.target;
  const modelName = anyErr.meta?.modelName;
  const message = typeof anyErr.message === "string" ? anyErr.message : "";
  const adapterCause = anyErr.meta?.driverAdapterError?.cause;
  const adapterTable =
    typeof adapterCause?.table === "string" ? normalizeIdentifier(adapterCause.table) : undefined;
  const adapterConstraint = adapterCause?.constraint;
  const adapterIndex =
    typeof adapterConstraint?.index === "string"
      ? normalizeIdentifier(adapterConstraint.index)
      : undefined;
  const adapterFields = Array.isArray(adapterConstraint?.fields)
    ? adapterConstraint.fields.map((f) => normalizeIdentifier(f))
    : undefined;

  // Reject explicit mismatches on unrelated models or tables immediately
  if (modelName && modelName !== "FdrAssignment") {
    return false;
  }
  if (adapterTable && adapterTable !== "fdr_assignments") {
    return false;
  }

  // Exact adapter constraint index discrimination (available in @prisma/adapter-pg 7.10.1 when PG sends constraint name)
  if (adapterIndex !== undefined) {
    return adapterIndex === ACTIVE_ASSIGNMENT_UNIQUE_INDEX;
  }

  // Adapter constraint fields fallback (if error.constraint omitted by adapter, fail closed unless FdrAssignment context & fdrId)
  const hasAssignmentContext =
    modelName === "FdrAssignment" ||
    adapterTable === "fdr_assignments" ||
    message.includes("FdrAssignment") ||
    message.includes("fdr_assignments");

  if (!hasAssignmentContext) {
    return false;
  }

  if (adapterFields !== undefined) {
    return adapterFields.includes("fdrId");
  }

  // Legacy Prisma 6 engine target format
  if (Array.isArray(target)) {
    return target.map((t) => normalizeIdentifier(t)).includes("fdrId");
  }
  if (typeof target === "string") {
    const normalizedTarget = normalizeIdentifier(target);
    return (
      normalizedTarget === "fdrId" ||
      normalizedTarget === ACTIVE_ASSIGNMENT_UNIQUE_INDEX ||
      normalizedTarget.includes(ACTIVE_ASSIGNMENT_UNIQUE_INDEX)
    );
  }

  // Strictly scoped constraint-name fallback only when no structured target/adapter constraint was present
  return (
    message.includes(ACTIVE_ASSIGNMENT_UNIQUE_INDEX) ||
    message.includes("FdrAssignment_fdrId_active_unique")
  );
}
