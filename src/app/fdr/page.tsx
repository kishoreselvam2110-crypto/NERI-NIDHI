import { Metadata } from "next";
import { Suspense } from "react";
import { FdrControlRoom } from "./FdrControlRoom";
import { LoadingState } from "@/components/ui/LoadingState";
import { ToastProvider } from "@/components/ui/Toast";
import { getCommandCenterData, compileMetricsPayload, DatabaseUnavailableError } from "@/lib/fdr/service";
import { isSyntheticDemoModeEnabled } from "@/lib/fdr/demoMode";
import { resolveServerActionAuth, verifyFdrAccess } from "@/lib/fdr/auth";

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

  const auth = await resolveServerActionAuth();
  const syntheticDemoMode = isSyntheticDemoModeEnabled();

  let initialData;
  let initialStatus: CommandCenterInitialStatus = "ONLINE";
  let initialError: string | null = null;
  let currentUser: {
    userId: string;
    userName: string;
    userRole: string;
    isRegulatoryOfficer: boolean;
  } | null = null;

  if (!auth) {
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
      isRegulatoryOfficer: auth.isRegulatoryOfficer,
    };

    let scopedInstitution: string | string[] | undefined = requestedInstitutionId;
    let accessDenied = false;

    if (!auth.isRegulatoryOfficer) {
      const owned =
        auth.institutionIds && auth.institutionIds.length > 0
          ? auth.institutionIds
          : auth.institutionId
          ? [auth.institutionId]
          : [];
      if (owned.length === 0) {
        accessDenied = true;
        initialStatus = "ACCESS_DENIED";
        initialError = "Access denied: account has no assigned institutional scope.";
      } else if (requestedInstitutionId) {
        if (verifyFdrAccess(auth, requestedInstitutionId).allowed) {
          scopedInstitution = requestedInstitutionId;
        } else {
          accessDenied = true;
          initialStatus = "ACCESS_DENIED";
          initialError = `Access denied: account is not authorized to view institution '${requestedInstitutionId}'.`;
        }
      } else {
        scopedInstitution = owned.length === 1 ? owned[0] : owned;
      }
    }

    if (accessDenied) {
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
        initialData = await getCommandCenterData(scopedInstitution, auth.userRole);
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
            typeof scopedInstitution === "string" ? scopedInstitution : undefined,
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
