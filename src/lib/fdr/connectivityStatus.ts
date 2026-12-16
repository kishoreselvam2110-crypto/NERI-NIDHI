import type { DatabaseConnectivityStatus, FdrSyncState } from "./types.ts";

export interface ResolveConnectivityStatusParams {
  isAuthenticated: boolean;
  initialStatus?: "ONLINE" | "DATABASE_UNAVAILABLE" | "UNAUTHENTICATED" | "ACCESS_DENIED";
  syncState?: FdrSyncState;
  dataSource?: "database" | "synthetic_seed";
  hasVerifiedDatabaseCheck?: boolean;
  telemetryEnabled?: boolean;
}

/**
 * Resolves authoritative PostgreSQL connectivity state without inferring live database health
 * solely from page render, HTTP 200 status, or disabled polling.
 */
export function resolveDatabaseConnectivityStatus(
  params: ResolveConnectivityStatusParams
): DatabaseConnectivityStatus {
  const {
    isAuthenticated,
    initialStatus,
    syncState,
    dataSource = "database",
    hasVerifiedDatabaseCheck = false,
    telemetryEnabled = true,
  } = params;

  if (initialStatus === "UNAUTHENTICATED" || !isAuthenticated) {
    return "UNAUTHENTICATED";
  }

  if (initialStatus === "DATABASE_UNAVAILABLE" || syncState === "OFFLINE") {
    return "UNAVAILABLE";
  }

  if (
    initialStatus === "ACCESS_DENIED" ||
    dataSource === "synthetic_seed" ||
    telemetryEnabled === false
  ) {
    return "STANDBY";
  }

  if (hasVerifiedDatabaseCheck && dataSource === "database") {
    return "CONNECTED";
  }

  return "STANDBY";
}

export interface ConnectivityDisplayInfo {
  status: DatabaseConnectivityStatus;
  headerState: "live" | "syncing" | "offline" | "warning" | "error";
  headerLabel: string;
  badgeVariant: "emerald" | "rose" | "amber" | "slate";
  badgeLabel: string;
  dotClass: string;
  description: string;
  environmentLabel: string;
  vaultSubtitle: string;
  vaultIndicatorState: "live" | "offline" | "warning" | "error";
  vaultIndicatorLabel: string;
}

export function getConnectivityDisplayInfo(params: {
  status: DatabaseConnectivityStatus;
  syncState?: FdrSyncState;
  dataSource?: "database" | "synthetic_seed";
}): ConnectivityDisplayInfo {
  const { status, syncState, dataSource = "database" } = params;

  if (status === "UNAUTHENTICATED") {
    return {
      status,
      headerState: "offline",
      headerLabel: "Auth Required",
      badgeVariant: "slate",
      badgeLabel: "Unauthenticated",
      dotClass: "bg-slate-400",
      description:
        "Authentication required. PostgreSQL connection status is not established for unauthenticated sessions.",
      environmentLabel: "Session Unauthenticated",
      vaultSubtitle: "Authentication Required — Connection Unverified",
      vaultIndicatorState: "offline",
      vaultIndicatorLabel: "UNAUTHENTICATED",
    };
  }

  if (status === "UNAVAILABLE" || syncState === "OFFLINE") {
    return {
      status: "UNAVAILABLE",
      headerState: "error",
      headerLabel: "Database Unavailable",
      badgeVariant: "rose",
      badgeLabel: "Database Unavailable",
      dotClass: "bg-rose-500",
      description:
        "PostgreSQL connection unavailable. Portfolio telemetry is in degraded mode until database connectivity recovers.",
      environmentLabel: "Degraded (PostgreSQL Unavailable)",
      vaultSubtitle: "Database Unreachable — Degraded Mode",
      vaultIndicatorState: "error",
      vaultIndicatorLabel: "UNAVAILABLE",
    };
  }

  if (dataSource === "synthetic_seed") {
    return {
      status: "STANDBY",
      headerState: "warning",
      headerLabel: "Demo Snapshot",
      badgeVariant: "amber",
      badgeLabel: "Demo Mode Active",
      dotClass: "bg-amber-500",
      description:
        "Explicit demonstration mode active (ENABLE_SYNTHETIC_DEMO_MODE=true). Synthetic fixtures isolated from live ledger.",
      environmentLabel: "Explicit Demonstration Fixtures",
      vaultSubtitle: "Explicit Demonstration Fixtures",
      vaultIndicatorState: "warning",
      vaultIndicatorLabel: "DEMO MODE",
    };
  }

  if (status === "STANDBY") {
    return {
      status,
      headerState: "offline",
      headerLabel: "Telemetry Standby",
      badgeVariant: "slate",
      badgeLabel: "Standby",
      dotClass: "bg-slate-400",
      description:
        "No active database telemetry request. Connectivity status remains on standby until an authorized check completes.",
      environmentLabel: "Telemetry Standby",
      vaultSubtitle: "No Active Telemetry Request",
      vaultIndicatorState: "offline",
      vaultIndicatorLabel: "STANDBY",
    };
  }

  // Verified CONNECTED state: refine transient sync animation cues cleanly
  let headerState: ConnectivityDisplayInfo["headerState"] = "live";
  let headerLabel = "Database Connected";
  if (syncState === "SYNCING") {
    headerState = "syncing";
    headerLabel = "Syncing...";
  } else if (syncState === "STALE") {
    headerState = "warning";
    headerLabel = "Data Stale";
  }

  return {
    status: "CONNECTED",
    headerState,
    headerLabel,
    badgeVariant: "emerald",
    badgeLabel: "Connected",
    dotClass: "bg-emerald-500",
    description:
      "Authorized database health check verified live PostgreSQL persistence via Prisma.",
    environmentLabel: "PostgreSQL Live Schema",
    vaultSubtitle: "Encrypted Ledger Database",
    vaultIndicatorState: "live",
    vaultIndicatorLabel: "CONNECTED",
  };
}
