import { Metadata } from "next";
import { Suspense } from "react";
import { FdrControlRoom } from "./FdrControlRoom";
import { LoadingState } from "@/components/ui/LoadingState";
import { ToastProvider } from "@/components/ui/Toast";
import { getCommandCenterData, compileMetricsPayload, DatabaseUnavailableError } from "@/lib/fdr/service";
import { resolveServerActionAuth, verifyFdrAccess } from "@/lib/fdr/auth";

export const metadata: Metadata = {
  title: "Control Room | FDR Guardian AI",
  description: "Regulatory Operations Console for Security Deposit & FDR Intelligence (SIH26265)",
};

export const dynamic = "force-dynamic";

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

  let initialData;
  if (!auth) {
    // Unauthenticated SSR visitors must never receive real institutional deposits or audit records
    initialData = compileMetricsPayload([], [], [], [], [], "database", undefined);
  } else {
    let scopedInstitution: string | string[] | undefined = requestedInstitutionId;
    if (!auth.isRegulatoryOfficer) {
      const owned =
        auth.institutionIds && auth.institutionIds.length > 0
          ? auth.institutionIds
          : auth.institutionId
          ? [auth.institutionId]
          : [];
      if (owned.length === 0) {
        scopedInstitution = "__NO_TENANT_ACCESS__";
      } else if (requestedInstitutionId) {
        scopedInstitution = verifyFdrAccess(auth, requestedInstitutionId).allowed
          ? requestedInstitutionId
          : "__NO_TENANT_ACCESS__";
      } else {
        scopedInstitution = owned.length === 1 ? owned[0] : owned;
      }
    }

    try {
      initialData = await getCommandCenterData(scopedInstitution);
    } catch (err) {
      if (err instanceof DatabaseUnavailableError || (err as { code?: string })?.code === "DATABASE_UNAVAILABLE") {
        initialData = compileMetricsPayload(
          [],
          [],
          [],
          [],
          [],
          "database",
          typeof scopedInstitution === "string" ? scopedInstitution : undefined
        );
      } else {
        throw err;
      }
    }
  }

  return (
    <Suspense fallback={<LoadingState message="Connecting to FDR Guardian Control Room..." />}>
      <ToastProvider>
        <FdrControlRoom initialData={initialData} />
      </ToastProvider>
    </Suspense>
  );
}
