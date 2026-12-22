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

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function hasOnlyValidFdrIdField(fields: unknown): boolean {
  if (!Array.isArray(fields) || fields.length !== 1 || typeof fields[0] !== "string") {
    return false;
  }
  return normalizeIdentifier(fields[0]) === "fdrId";
}

function isLegacyTargetActiveAssignment(target: unknown): boolean {
  if (Array.isArray(target)) {
    if (target.length !== 1 || typeof target[0] !== "string") return false;
    const normalized = normalizeIdentifier(target[0]);
    return normalized === "fdrId" || normalized === ACTIVE_ASSIGNMENT_UNIQUE_INDEX;
  }
  if (typeof target === "string") {
    const normalized = normalizeIdentifier(target);
    return normalized === "fdrId" || normalized === ACTIVE_ASSIGNMENT_UNIQUE_INDEX;
  }
  return false;
}

/**
 * Checks whether an error represents a Prisma P2002 unique constraint violation
 * specifically on the active-assignment partial unique index (fdr_assignments_fdrId_active_unique_idx).
 *
 * Uses strictly structured Prisma / PostgreSQL driver-adapter metadata (`meta.modelName`,
 * `meta.target`, and `meta.driverAdapterError.cause.constraint` / `.table`). Never inspects
 * error message strings (`err.message`, `originalMessage`, etc.).
 *
 * CRITICAL SAFETY REQUIREMENT:
 * Does NOT classify P1001 (database connection error), P2003 (foreign key error),
 * P2034 (transaction serialization error), FdrAssignment PK (`id`) collisions,
 * other unique indexes on FdrAssignment, or P2002 errors on other models/tables
 * as assignment concurrency conflicts. Fails closed when structured metadata is
 * absent, malformed, contradictory, or ambiguous.
 */
export function isActiveAssignmentConflict(err: unknown): boolean {
  if (!isPlainRecord(err)) return false;

  // Must strictly be Prisma P2002 unique constraint violation with structured metadata
  if (err.code !== "P2002") return false;
  if (!isPlainRecord(err.meta)) return false;

  const meta = err.meta;

  // Validate modelName if present
  let modelName: string | undefined;
  if (meta.modelName !== undefined) {
    if (typeof meta.modelName !== "string" || meta.modelName !== "FdrAssignment") {
      return false;
    }
    modelName = meta.modelName;
  }

  // Validate Prisma 7 PostgreSQL driver-adapter structured metadata if present
  let adapterTable: string | undefined;
  let adapterIndex: string | undefined;
  let hasValidAdapterFields = false;

  if (meta.driverAdapterError !== undefined) {
    if (!isPlainRecord(meta.driverAdapterError)) {
      return false;
    }

    const cause = meta.driverAdapterError.cause;
    if (cause !== undefined) {
      if (!isPlainRecord(cause)) {
        return false;
      }

      if (cause.kind !== undefined && cause.kind !== "UniqueConstraintViolation") {
        return false;
      }

      if (cause.table !== undefined) {
        if (typeof cause.table !== "string") {
          return false;
        }
        adapterTable = normalizeIdentifier(cause.table);
        if (adapterTable !== "fdr_assignments") {
          return false;
        }
      }

      const constraint = cause.constraint;
      if (constraint !== undefined) {
        if (!isPlainRecord(constraint)) {
          return false;
        }

        if (constraint.foreignKey !== undefined) {
          return false;
        }

        const hasIndex = constraint.index !== undefined;
        const hasFields = constraint.fields !== undefined;
        if (!hasIndex && !hasFields) {
          return false;
        }

        if (hasIndex) {
          if (typeof constraint.index !== "string") {
            return false;
          }
          adapterIndex = normalizeIdentifier(constraint.index);
          if (adapterIndex !== ACTIVE_ASSIGNMENT_UNIQUE_INDEX) {
            return false;
          }
        }

        if (hasFields) {
          if (!hasOnlyValidFdrIdField(constraint.fields)) {
            return false;
          }
          hasValidAdapterFields = true;
        }
      }
    }
  }

  // Validate legacy Prisma meta.target if present
  let hasValidLegacyTarget = false;
  if (meta.target !== undefined) {
    if (!isLegacyTargetActiveAssignment(meta.target)) {
      return false;
    }
    hasValidLegacyTarget = true;
  }

  // Exact partial unique index name uniquely identifies the active-assignment constraint
  if (adapterIndex === ACTIVE_ASSIGNMENT_UNIQUE_INDEX) {
    return true;
  }

  // Adapter constraint.fields and legacy meta.target require explicit structured assignment context
  const hasAssignmentContext = modelName === "FdrAssignment" || adapterTable === "fdr_assignments";
  if (!hasAssignmentContext) {
    return false;
  }

  return hasValidAdapterFields || hasValidLegacyTarget;
}

/**
 * Recognizes PostgreSQL SQLSTATE 23514 / P0001 / Prisma P2004 trigger or CHECK
 * constraint rejections raised by release governance and SoD enforcement.
 */
export function isReleaseGovernanceDatabaseViolation(err: unknown): boolean {
  if (!err || typeof err !== "object") return false;
  const errObj = err as {
    code?: unknown;
    message?: unknown;
    cause?: { code?: unknown };
    meta?: { driverAdapterError?: { cause?: { originalCode?: unknown } } };
  };
  const code = typeof errObj.code === "string" ? errObj.code : undefined;
  const causeCode = typeof errObj.cause?.code === "string" ? errObj.cause.code : undefined;
  const adapterCode =
    typeof errObj.meta?.driverAdapterError?.cause?.originalCode === "string"
      ? errObj.meta.driverAdapterError.cause.originalCode
      : undefined;

  if (
    code === "23514" ||
    code === "P0001" ||
    code === "P2004" ||
    causeCode === "23514" ||
    causeCode === "P0001" ||
    adapterCode === "23514" ||
    adapterCode === "P0001"
  ) {
    return true;
  }

  const msg = typeof errObj.message === "string" ? errObj.message : "";
  return (
    msg.includes("Release SoD violation") ||
    msg.includes("Release governance violation") ||
    msg.includes("Release workflow violation")
  );
}
