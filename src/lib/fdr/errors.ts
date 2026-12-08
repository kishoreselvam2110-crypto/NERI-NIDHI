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

/**
 * Checks whether an error represents a Prisma P2002 unique constraint violation
 * specifically on the active-assignment partial unique index (fdr_assignments_fdrId_active_unique_idx).
 *
 * CRITICAL SAFETY REQUIREMENT:
 * Does NOT classify P1001 (database connection error), P2003 (foreign key error),
 * P2034 (transaction serialization error), or other P2002 errors (e.g. on users, institutions, or storage keys)
 * as assignment concurrency conflicts.
 */
export function isActiveAssignmentConflict(err: unknown): boolean {
  if (typeof err !== "object" || err === null) return false;

  const anyErr = err as {
    code?: string;
    meta?: { target?: unknown; modelName?: string };
    message?: string;
  };

  // Must strictly be Prisma P2002 unique constraint violation
  if (anyErr.code !== "P2002") return false;

  const target = anyErr.meta?.target;
  const modelName = anyErr.meta?.modelName;
  const message = anyErr.message || "";

  const isModelMatch =
    modelName === "FdrAssignment" ||
    message.includes("FdrAssignment") ||
    message.includes("fdr_assignments");

  const isTargetMatch =
    (Array.isArray(target) && target.includes("fdrId")) ||
    (typeof target === "string" &&
      (target.includes("fdrId") ||
        target.includes("fdr_assignments_fdrId_active_unique_idx") ||
        target.includes("active_unique")));

  const isConstraintMatch =
    message.includes("fdr_assignments_fdrId_active_unique_idx") ||
    message.includes("FdrAssignment_fdrId_active_unique");

  return (isModelMatch && isTargetMatch) || isConstraintMatch;
}
