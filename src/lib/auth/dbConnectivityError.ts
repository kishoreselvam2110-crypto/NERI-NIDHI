const DB_CONNECTION_ERROR_CODES = new Set([
  "P1000",
  "P1001",
  "P1002",
  "P1003",
  "P1008",
  "P1011",
  "P1017",
  "P2024",
  "ECONNREFUSED",
  "ETIMEDOUT",
  "ENOTFOUND",
  "EHOSTUNREACH",
  "ENETUNREACH",
  "ECONNRESET",
  "57P01",
  "57P02",
  "57P03",
]);

/**
 * Inspects nested causes and driver-adapter error containers to identify PostgreSQL
 * connectivity failures cleanly without relying on raw user-facing error text.
 */
export function isAuthDatabaseConnectivityError(err: unknown, depth = 0): boolean {
  if (!err || typeof err !== "object" || depth > 4) {
    return false;
  }

  const record = err as {
    code?: unknown;
    name?: unknown;
    message?: unknown;
    cause?: unknown;
    errors?: unknown;
    meta?: unknown;
  };

  if (typeof record.code === "string" && DB_CONNECTION_ERROR_CODES.has(record.code)) {
    return true;
  }

  if (
    typeof record.name === "string" &&
    (record.name === "DatabaseUnavailableError" || record.name === "DatabaseNotReachable")
  ) {
    return true;
  }

  if (typeof record.message === "string") {
    const msg = record.message.toLowerCase();
    if (
      msg.includes("econnrefused") ||
      msg.includes("etimedout") ||
      msg.includes("connection terminated") ||
      msg.includes("timeout exceeded when trying to connect") ||
      msg.includes("can't reach database server") ||
      msg.includes("the database system is starting up") ||
      msg.includes("database is unavailable") ||
      msg.includes("databasenotreachable")
    ) {
      return true;
    }
  }

  if (Array.isArray(record.errors)) {
    for (const inner of record.errors) {
      if (isAuthDatabaseConnectivityError(inner, depth + 1)) {
        return true;
      }
    }
  }

  if (record.meta && typeof record.meta === "object") {
    const adapterErr = (record.meta as { driverAdapterError?: unknown }).driverAdapterError;
    if (adapterErr && isAuthDatabaseConnectivityError(adapterErr, depth + 1)) {
      return true;
    }
  }

  if (record.cause) {
    return isAuthDatabaseConnectivityError(record.cause, depth + 1);
  }

  return false;
}
