import { Metadata } from "next";
import { Suspense } from "react";
import { FdrControlRoom } from "./FdrControlRoom";
import { LoadingState } from "@/components/ui/LoadingState";
import { ToastProvider } from "@/components/ui/Toast";
import { getCommandCenterData, compileMetricsPayload, DatabaseUnavailableError } from "@/lib/fdr/service";
import { isSyntheticDemoModeEnabled } from "@/lib/fdr/demoMode";
import { resolveAuthorizedCommandCenterScope, resolveServerActionAuth } from "@/lib/fdr/auth";

export const metadata: Metadata = {
  title: "Control Room | FDR Guardian AI",
  description: "Regulatory Operations Console for Security Deposit & FDR Intelligence (SIH26265)",
};

export const dynamic = "force-dynamic";

export type CommandCenterInitialStatus =
  | "ONLINE"
  | "DATABASE_UNAVAILABLE"
  | "UNAUTHENTICATED"
  | "ACCESS_DENIED";

export default async function FdrPage({
  searchParams,
}: {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  const resolvedParams = await searchParams;
  const requestedInstitutionId =
    typeof resolvedParams.institutionId === "string"
      ? resolvedParams.institutionId
      : undefined;

  let auth = null;
  let initialStatus: CommandCenterInitialStatus = "ONLINE";
  let initialError: string | null = null;
  try {
    auth = await resolveServerActionAuth();
  } catch (err) {
    if (err instanceof DatabaseUnavailableError) {
      initialStatus = "DATABASE_UNAVAILABLE";
      initialError =
        err.message ||
        "PostgreSQL database repository is unreachable. Fail-closed session validation suspended dashboard access.";
    } else {
      throw err;
    }
  }

  const syntheticDemoMode = isSyntheticDemoModeEnabled();

  let initialData;
  let currentUser: {
    userId: string;
    userName: string;
    userRole: string;
    regulatoryDesignation?: string | null;
    accountStatus?: string;
    isRegulatoryOfficer: boolean;
  } | null = null;

  if (initialStatus === "DATABASE_UNAVAILABLE") {
    initialData = compileMetricsPayload(
      [],
      [],
      [],
      [],
      [],
      "database",
      requestedInstitutionId,
      "System Unavailable"
    );
  } else if (!auth) {
    // Unauthenticated SSR visitors must never receive real institutional deposits or audit records
    initialStatus = "UNAUTHENTICATED";
    initialError =
      "Authentication required. Sign in with an authorized institutional or scrutiny officer account to access live ledger telemetry.";
    initialData = compileMetricsPayload(
      [],
      [],
      [],
      [],
      [],
      "database",
      undefined,
      "Unauthenticated Visitor"
    );
  } else {
    currentUser = {
      userId: auth.userId,
      userName: auth.userName,
      userRole: auth.userRole,
      regulatoryDesignation: auth.regulatoryDesignation ?? null,
      accountStatus: auth.accountStatus ?? "ACTIVE",
      isRegulatoryOfficer: auth.isRegulatoryOfficer,
    };

    const scopeResult = await resolveAuthorizedCommandCenterScope(
      auth,
      requestedInstitutionId,
      "/fdr"
    );

    if (!scopeResult.allowed) {
      initialStatus =
        scopeResult.status === 503 ? "DATABASE_UNAVAILABLE" : "ACCESS_DENIED";
      initialError = scopeResult.message;
      initialData = compileMetricsPayload(
        [],
        [],
        [],
        [],
        [],
        "database",
        requestedInstitutionId,
        auth.userRole
      );
    } else {
      try {
        initialData = await getCommandCenterData(
          scopeResult.institutionFilter,
          auth.userRole,
          {
            mode: scopeResult.mode,
            institutionFilter: scopeResult.institutionFilter,
            assignedFdrIds: scopeResult.assignedFdrIds,
            institutionWhereClause: scopeResult.institutionWhereClause,
          }
        );
      } catch (err) {
        if (err instanceof DatabaseUnavailableError || (err as { code?: string })?.code === "DATABASE_UNAVAILABLE") {
          initialStatus = "DATABASE_UNAVAILABLE";
          initialError =
            err instanceof Error
              ? err.message
              : "PostgreSQL database repository is unreachable. Portfolio metrics are suspended.";
          initialData = compileMetricsPayload(
            [],
            [],
            [],
            [],
            [],
            "database",
            requestedInstitutionId,
            auth.userRole
          );
        } else {
          throw err;
        }
      }
    }
  }

  return (
    <Suspense fallback={<LoadingState message="Connecting to FDR Guardian Control Room..." />}>
      <ToastProvider>
        <FdrControlRoom
          initialData={initialData}
          initialStatus={initialStatus}
          initialError={initialError}
          currentUser={currentUser}
          syntheticDemoMode={syntheticDemoMode}
        />
      </ToastProvider>
    </Suspense>
  );
}
