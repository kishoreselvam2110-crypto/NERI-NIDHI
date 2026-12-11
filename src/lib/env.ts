/**
 * Environment configuration validation schema for FDR Guardian AI.
 * Enforces mandatory secrets, secure defaults, and fails loudly during initialization
 * if critical security variables are absent in production.
 */

export interface AppConfig {
  nodeEnv: "development" | "production" | "test";
  databaseUrl: string;
  authSecret: string;
  storageRoot: string;
  adminProvisioningKey?: string;
  port: number;
}

let cachedConfig: AppConfig | null = null;

export function validateEnvironment(options?: { bypassCache?: boolean }): AppConfig {
  if (cachedConfig && !options?.bypassCache) {
    return cachedConfig;
  }

  const nodeEnv = (process.env.NODE_ENV || "development") as "development" | "production" | "test";
  const isProd = nodeEnv === "production";

  // 1. DATABASE_URL
  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl && isProd) {
    throw new Error("FATAL CONFIGURATION ERROR: DATABASE_URL is required in production environment.");
  }

  // 2. AUTH_SECRET / FDR_AUTH_SECRET
  const authSecret =
    process.env.FDR_AUTH_SECRET || process.env.AUTH_SECRET || process.env.NEXTAUTH_SECRET || "";
  if (isProd) {
    if (!authSecret) {
      throw new Error(
        "FATAL SECURITY ERROR: AUTH_SECRET or FDR_AUTH_SECRET must be configured in production environment."
      );
    }
    if (authSecret.length < 32) {
      throw new Error(
        "FATAL SECURITY ERROR: AUTH_SECRET/FDR_AUTH_SECRET must be at least 32 characters long in production."
      );
    }
  }

  // 3. STORAGE_ROOT
  const storageRoot = process.env.STORAGE_ROOT || "storage/private/fdr-vault";

  // 4. ADMIN_PROVISIONING_KEY
  const adminProvisioningKey = process.env.ADMIN_PROVISIONING_KEY;

  const port = parseInt(process.env.PORT || "3000", 10);

  cachedConfig = {
    nodeEnv,
    databaseUrl: databaseUrl || "postgresql://localhost:5432/fdr_dev",
    authSecret: authSecret || "fdr_guardian_dev_secret_insecure_min_32_characters_long_key",
    storageRoot,
    adminProvisioningKey,
    port: isNaN(port) ? 3000 : port,
  };

  return cachedConfig;
}

export const env = validateEnvironment();
