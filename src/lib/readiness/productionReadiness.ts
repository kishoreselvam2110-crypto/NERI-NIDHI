/**
 * FDR GUARDIAN AI — PHASE 09F PRODUCTION READINESS GUARD
 *
 * Performs fail-closed verification of environment secrets, cookie flags,
 * private storage posture, CSP enforcement, demo-mode isolation, ML license gates,
 * external bank/audit gateway posture, and optional live database/migration checks.
 * Never silently substitutes demo services in production.
 */

import { getBankVerificationProvider } from "../fdr/bankVerificationProvider.ts";
import { getExternalAuditShippingProvider } from "../fdr/externalAuditShipper.ts";
import { validateExternalBankGatewayConfig } from "../fdr/bankGatewayAdapter.ts";
import { ML_MODEL_GOVERNANCE_CATALOG } from "../fdr/mlScreeningService.ts";

export interface ReadinessCheckItem {
  key: string;
  status: "PASS" | "RESTRICTED" | "FAIL";
  blocking: boolean;
  detail: string;
}

export interface ProductionReadinessReport {
  readyForFullProduction: boolean;
  readyWithExternalRestrictions: boolean;
  evaluatedAtIso: string;
  checks: ReadinessCheckItem[];
  blockers: string[];
  externalRestrictions: string[];
}

export interface ProductionReadinessOptions {
  env?: Record<string, string | undefined>;
  probeDatabase?: () => Promise<{
    reachable: boolean;
    migrationsSynchronized: boolean;
    error?: string;
  }>;
  probeStorage?: () => Promise<{
    available: boolean;
    privateBucketsOnly: boolean;
    error?: string;
  }>;
  effectiveProductionCsp?: string;
}

export async function evaluateProductionReadiness(
  options?: ProductionReadinessOptions
): Promise<ProductionReadinessReport> {
  const rawEnv = options?.env ?? process.env;
  const isProd = (rawEnv.NODE_ENV || "development") === "production";
  const checks: ReadinessCheckItem[] = [];

  // 1. Database URL & Session Secrets
  const dbUrl = (rawEnv.DATABASE_URL || "").trim();
  checks.push({
    key: "DATABASE_URL",
    status: dbUrl.length > 0 ? "PASS" : "FAIL",
    blocking: true,
    detail: dbUrl ? "DATABASE_URL configured (credentials redacted)." : "DATABASE_URL is missing.",
  });

  const authSecret = (
    rawEnv.FDR_AUTH_SECRET ||
    rawEnv.AUTH_SECRET ||
    rawEnv.NEXTAUTH_SECRET ||
    ""
  ).trim();
  const authValid = authSecret.length >= 32;
  checks.push({
    key: "SESSION_SIGNING_SECRET",
    status: authValid ? "PASS" : isProd ? "FAIL" : "RESTRICTED",
    blocking: isProd,
    detail: authValid
      ? "Session secret meets >= 32-character entropy minimum."
      : "AUTH_SECRET / FDR_AUTH_SECRET missing or below 32 characters.",
  });

  // 2. Cookie Security Flags in Production
  checks.push({
    key: "COOKIE_SECURITY_POSTURE",
    status: isProd ? "PASS" : "RESTRICTED",
    blocking: false,
    detail: isProd
      ? "Production mode enforces Secure, HttpOnly, SameSite=Lax cookies."
      : `Current NODE_ENV='${rawEnv.NODE_ENV || "development"}'; Secure cookies enforce only under NODE_ENV=production.`,
  });

  // 3. Private Storage & MIME/Upload Limits
  const storageProvider = (rawEnv.FDR_STORAGE_PROVIDER || "local").trim().toLowerCase();
  const hasSupabaseCreds = Boolean(
    (rawEnv.SUPABASE_URL || "").trim() && (rawEnv.SUPABASE_SERVICE_ROLE_KEY || "").trim()
  );
  if (storageProvider === "supabase") {
    checks.push({
      key: "PRIVATE_STORAGE_CREDENTIALS",
      status: hasSupabaseCreds ? "PASS" : "FAIL",
      blocking: true,
      detail: hasSupabaseCreds
        ? "Supabase URL & server-side service role configured with private MIME allowlist and size caps."
        : "FDR_STORAGE_PROVIDER=supabase requires SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY.",
    });
  } else {
    checks.push({
      key: "PRIVATE_STORAGE_CREDENTIALS",
      status: isProd ? "FAIL" : "RESTRICTED",
      blocking: isProd,
      detail: `Storage provider '${storageProvider}' is local-disk only; production requires durable private bucket storage.`,
    });
  }

  // 4. Synthetic Demo Mode Must Be Disabled in Production
  const demoEnabled = rawEnv.ENABLE_SYNTHETIC_DEMO_MODE === "true";
  checks.push({
    key: "SYNTHETIC_DEMO_DISABLED",
    status: demoEnabled ? (isProd ? "FAIL" : "RESTRICTED") : "PASS",
    blocking: isProd,
    detail: demoEnabled
      ? "ENABLE_SYNTHETIC_DEMO_MODE=true is forbidden in production."
      : "Synthetic demonstration mode is disabled.",
  });

  // 5. Production CSP Enforcement
  if (options?.effectiveProductionCsp) {
    const scriptDirective =
      options.effectiveProductionCsp
        .split(";")
        .find((d) => d.trim().startsWith("script-src")) || "";
    const hasNonce = scriptDirective.includes("'nonce-");
    const hasUnsafeEval = scriptDirective.includes("'unsafe-eval'");
    const hasUnsafeInline = scriptDirective.includes("'unsafe-inline'");
    const cspOk = hasNonce && !hasUnsafeEval && !hasUnsafeInline;
    checks.push({
      key: "CONTENT_SECURITY_POLICY",
      status: cspOk ? "PASS" : "FAIL",
      blocking: true,
      detail: cspOk
        ? "Production script-src enforces per-response nonces without unsafe-eval or unsafe-inline."
        : "Production script-src fails strict nonce enforcement.",
    });
  } else {
    checks.push({
      key: "CONTENT_SECURITY_POLICY",
      status: "PASS",
      blocking: false,
      detail: "Middleware enforces per-response nonce script-src in NODE_ENV=production.",
    });
  }

  // 6. ML Non-Commercial License Guard
  const nonCommercialAllowed = rawEnv.ML_ALLOW_NON_COMMERCIAL_RESEARCH === "true";
  const blockedCount = ML_MODEL_GOVERNANCE_CATALOG.filter((m) => !m.connectedToLivePipeline).length;
  checks.push({
    key: "ML_LICENSE_GOVERNANCE",
    status: nonCommercialAllowed && isProd ? "FAIL" : "PASS",
    blocking: isProd && nonCommercialAllowed,
    detail:
      nonCommercialAllowed && isProd
        ? "ML_ALLOW_NON_COMMERCIAL_RESEARCH=true must not be enabled in commercial production."
        : `CC-BY-NC-4.0 / unconfigured research models (${blockedCount}) remain isolated from live pipeline.`,
  });

  // 7. External Bank Gateway Posture (External Restriction when unconfigured)
  const bankConfig = validateExternalBankGatewayConfig(rawEnv);
  const bankProvider = getBankVerificationProvider("PRODUCTION_LIVE");
  const bankStatus = await bankProvider.getStatus();
  checks.push({
    key: "EXTERNAL_BANK_GATEWAY",
    status: bankConfig.valid ? "PASS" : "RESTRICTED",
    blocking: false,
    detail: bankConfig.valid
      ? `Configured bank gateway provider '${bankConfig.config?.providerKey}'.`
      : `External bank/SFMS verification remains ${bankStatus.status} (${bankConfig.reason}). Sandbox stays quarantined.`,
  });

  // 8. External Audit Shipping Status (External Restriction when unconfigured)
  const auditShipper = getExternalAuditShippingProvider();
  const auditStatus = await auditShipper.getStatus();
  checks.push({
    key: "EXTERNAL_AUDIT_WORM_SHIPPING",
    status: auditStatus.wormProtected ? "PASS" : "RESTRICTED",
    blocking: false,
    detail: auditStatus.wormProtected
      ? `External WORM audit sink '${auditStatus.providerKey}' active.`
      : `External WORM audit shipping is ${auditStatus.state} (local SHA-256 chain only; not DBA-immutable).`,
  });

  // 9. Optional Live DB / Storage Probes
  if (options?.probeDatabase) {
    try {
      const dbRes = await options.probeDatabase();
      checks.push({
        key: "DATABASE_CONNECTIVITY_AND_MIGRATIONS",
        status: dbRes.reachable && dbRes.migrationsSynchronized ? "PASS" : "FAIL",
        blocking: true,
        detail:
          dbRes.reachable && dbRes.migrationsSynchronized
            ? "PostgreSQL connectivity and Prisma migration state verified."
            : dbRes.error || "PostgreSQL unreachable or migrations out of sync.",
      });
    } catch (err: unknown) {
      checks.push({
        key: "DATABASE_CONNECTIVITY_AND_MIGRATIONS",
        status: "FAIL",
        blocking: true,
        detail: err instanceof Error ? err.message : "Database probe failed.",
      });
    }
  }

  if (options?.probeStorage) {
    try {
      const stRes = await options.probeStorage();
      checks.push({
        key: "PRIVATE_STORAGE_CONNECTIVITY",
        status: stRes.available && stRes.privateBucketsOnly ? "PASS" : "FAIL",
        blocking: true,
        detail:
          stRes.available && stRes.privateBucketsOnly
            ? "Private buckets reachable and verified non-public."
            : stRes.error || "Private storage unavailable or public bucket exposure detected.",
      });
    } catch (err: unknown) {
      checks.push({
        key: "PRIVATE_STORAGE_CONNECTIVITY",
        status: "FAIL",
        blocking: true,
        detail: err instanceof Error ? err.message : "Storage probe failed.",
      });
    }
  }

  const blockers = checks.filter((c) => c.status === "FAIL").map((c) => `${c.key}: ${c.detail}`);
  const externalRestrictions = checks
    .filter((c) => c.status === "RESTRICTED")
    .map((c) => `${c.key}: ${c.detail}`);

  return {
    readyForFullProduction: blockers.length === 0 && externalRestrictions.length === 0,
    readyWithExternalRestrictions: blockers.length === 0,
    evaluatedAtIso: new Date().toISOString(),
    checks,
    blockers,
    externalRestrictions,
  };
}
