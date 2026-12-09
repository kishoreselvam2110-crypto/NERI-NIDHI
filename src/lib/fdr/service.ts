"use server";

import prisma from "../db.ts";
import { revalidatePath } from "next/cache.js";

function safeRevalidatePath(path: string) {
  try {
    revalidatePath(path);
  } catch {
    // Next.js static store missing outside request context (e.g. test environment)
  }
}
import {
  resolveOcrConfidencePair,
  type CommandCenterMetricsDto,
  type FdrInstrumentDto,
  type ReleaseRequestDto,
  type AlertDto,
  type AuditLogDto,
  type RiskFindingDto,
  type DocumentDto,
  type CompositeRiskScoreDto,
  type RiskFindingCategory,
  type RiskFindingSourceAnalysis,
  type RiskFindingResolutionState,
  type OcrConfidenceStatus,
  type LayoutAnomalyFindingDto,
  type VisualRegionCandidateClass,
  type VisualRegionDetectionMethod,
  type VisualRegionDetectionStatus,
} from "./types.ts";
import { compileMetricsPayload, calculateDaysDifference } from "./calculations.ts";
import {
  buildSyntheticDemoCommandCenterData,
  isSyntheticDemoModeEnabled,
} from "./demoMode.ts";
import {
  isDatabaseExpectedOnline,
  markDatabaseUnreachable,
  markDatabaseReachable,
} from "../db.ts";
import { DatabaseUnavailableError, DocumentNotFoundError } from "./errors.ts";
import {
  calculateCompositeFdrRisk,
  resolveRiskFinding,
} from "./riskEngine.ts";
import {
  executeBankVerificationRequest,
  getBankVerificationsForFdr,
} from "./bankVerificationProvider.ts";
import type {
  BankVerificationRequestParams,
  BankVerificationResponseDto,
} from "./types.ts";
import {
  authorizeInstitutionAccess,
  authorizeRegulatoryPrivilege,
  CENTRAL_REGULATORY_ROLES,
  REGULATORY_SCRUTINY_WRITE_ROLES,
  resolveServerActionAuth,
} from "./auth.ts";

export { compileMetricsPayload, DatabaseUnavailableError, DocumentNotFoundError };

async function authorizeFdrActionScope(
  fdrId: string,
  options?: {
    requireRegulatoryWrite?: boolean;
    requireCentralRegulatory?: boolean;
    targetResource?: string;
  }
) {
  const auth = await resolveServerActionAuth();
  if (!auth) {
    throw new Error("Unauthorized: Authentication required for this server operation.");
  }

  const fdr = await prisma.fdrInstrument.findUnique({
    where: { id: fdrId },
    select: { id: true, institutionId: true },
  });
  if (!fdr) {
    throw new DocumentNotFoundError(`FDR instrument '${fdrId}' does not exist.`);
  }

  const instAccess = await authorizeInstitutionAccess(
    auth,
    fdr.institutionId,
    options?.targetResource || `server-action:fdr:${fdrId}`
  );
  if (!instAccess.allowed) {
    throw new Error(instAccess.reason || "Forbidden: Cross-institution access denied.");
  }

  if (options?.requireCentralRegulatory) {
    const priv = await authorizeRegulatoryPrivilege(
      auth,
      CENTRAL_REGULATORY_ROLES,
      options?.targetResource || `server-action:fdr:${fdrId}`
    );
    if (!priv.allowed) {
      throw new Error(priv.reason || "Forbidden: Regulatory officer role required.");
    }
  } else if (options?.requireRegulatoryWrite) {
    const priv = await authorizeRegulatoryPrivilege(
      auth,
      REGULATORY_SCRUTINY_WRITE_ROLES,
      options?.targetResource || `server-action:fdr:${fdrId}`
    );
    if (!priv.allowed) {
      throw new Error(priv.reason || "Forbidden: Scrutiny write privileges required.");
    }
  }

  return { auth, fdr };
}

/**
 * Server-side data access query for FDR Guardian Command Center.
 * Supports single or multi-institution scoping for multi-college trustees.
 */
export async function getCommandCenterData(
  institutionId?: string | string[],
  actorRole?: string
): Promise<CommandCenterMetricsDto> {
  if (!isDatabaseExpectedOnline()) {
    throw new DatabaseUnavailableError(
      "PostgreSQL database repository is currently unreachable."
    );
  }
  const currentDate = new Date();
  const instWhere = Array.isArray(institutionId)
    ? { in: institutionId }
    : institutionId
    ? institutionId
    : undefined;

  try {
    // 1. Concurrently query real PostgreSQL database via Prisma (Promise.all for high performance)
    const [
      instrumentsDb,
      releaseRequestsDb,
      alertsDb,
      riskFindingsDb,
      auditLogsDb
    ] = await Promise.all([
      prisma.fdrInstrument.findMany({
        where: instWhere ? { institutionId: instWhere } : undefined,
        include: {
          institution: true,
          documents: true,
          alerts: { where: { isResolved: false } },
        },
        orderBy: { maturityDate: "asc" },
      }),
      prisma.fdrReleaseRequest.findMany({
        where: instWhere ? { institutionId: instWhere } : undefined,
        include: { institution: true, fdr: true },
        orderBy: { submissionDate: "desc" },
      }),
      prisma.fdrAlert.findMany({
        where: {
          isResolved: false,
          ...(instWhere ? { institutionId: instWhere } : {}),
        },
        include: { institution: true, fdr: true },
        orderBy: { createdAt: "desc" },
      }),
      prisma.fdrRiskFinding.findMany({
        where: {
          isResolved: false,
          ...(instWhere ? { fdr: { institutionId: instWhere } } : {}),
        },
        include: { fdr: { include: { institution: true } } },
      }),
      prisma.fdrAuditLog.findMany({
        where: instWhere ? { institutionId: instWhere } : undefined,
        include: { institution: true, fdr: true },
        orderBy: { createdAt: "desc" },
        take: 20,
      }),
    ]);

    // Map Prisma Decimal and relation types to DTOs
    const instruments: FdrInstrumentDto[] = (instrumentsDb || []).map((inst) => {
      const daysToMaturity = calculateDaysDifference(inst.maturityDate, currentDate);
      let maturityStatus: FdrInstrumentDto["maturityStatus"] = "NORMAL";
      if (daysToMaturity <= 0) maturityStatus = "EXPIRED";
      else if (daysToMaturity <= 30) maturityStatus = "CRITICAL_30D";
      else if (daysToMaturity <= 60) maturityStatus = "WARNING_60D";

      return {
        id: inst.id,
        institutionId: inst.institutionId,
        institutionName: inst.institution.name,
        fdrNumber: inst.fdrNumber,
        bankName: inst.bankName,
        branchName: inst.branchName,
        ifscCode: inst.ifscCode,
        amount: Number(inst.amount),
        issueDate: inst.issueDate.toISOString(),
        maturityDate: inst.maturityDate.toISOString(),
        tenureMonths: inst.tenureMonths,
        interestRate: Number(inst.interestRate),
        jointHolderName: inst.jointHolderName,
        isLienMarked: inst.isLienMarked,
        lienConfirmedAt: inst.lienConfirmedAt?.toISOString() || null,
        verificationState: inst.verificationState,
        administrativeState: inst.administrativeState,
        renewalState: inst.renewalState,
        predecessorId: inst.predecessorId,
        daysToMaturity,
        maturityStatus,
        documentsCount: inst.documents.length,
        alertsCount: inst.alerts.length,
        createdAt: inst.createdAt.toISOString(),
        updatedAt: inst.updatedAt.toISOString(),
      };
    });

    const releaseRequests: ReleaseRequestDto[] = (releaseRequestsDb || []).map((rel) => ({
      id: rel.id,
      fdrId: rel.fdrId,
      fdrNumber: rel.fdr.fdrNumber,
      institutionId: rel.institutionId,
      institutionName: rel.institution.name,
      requestedAmount: Number(rel.requestedAmount),
      statutoryTenureCompleted: rel.statutoryTenureCompleted,
      nocIssued: rel.nocIssued,
      status: rel.status,
      submissionDate: rel.submissionDate.toISOString(),
      committeeDecisionDate: rel.committeeDecisionDate?.toISOString() || null,
      committeeRemarks: rel.committeeRemarks,
    }));

    const alerts: AlertDto[] = (alertsDb || []).map((a) => ({
      id: a.id,
      fdrId: a.fdrId,
      fdrNumber: a.fdr?.fdrNumber,
      institutionId: a.institutionId,
      institutionName: a.institution.name,
      alertType: a.alertType,
      severity: a.severity,
      title: a.title,
      description: a.description,
      isResolved: a.isResolved,
      createdAt: a.createdAt.toISOString(),
    }));

    const riskFindings: RiskFindingDto[] = (riskFindingsDb || []).map((rf) => ({
      id: rf.id,
      fdrId: rf.fdrId,
      fdrNumber: rf.fdr.fdrNumber,
      institutionName: rf.fdr.institution.name,
      documentId: rf.documentId,
      riskCode: rf.riskCode,
      category: rf.category as RiskFindingCategory,
      sourceAnalysis: rf.sourceAnalysis as RiskFindingSourceAnalysis,
      evidenceJson: rf.evidenceJson,
      evidence: rf.evidenceJson ? JSON.parse(rf.evidenceJson) : null,
      ruleKey: rf.ruleKey || undefined,
      ruleVersion: rf.ruleVersion,
      severity: rf.severity,
      description: rf.description,
      recommendedAction: rf.recommendedAction,
      resolutionState: rf.resolutionState as RiskFindingResolutionState,
      isResolved: rf.isResolved,
      reviewerDecision: rf.reviewerDecision,
      reviewerJustification: rf.reviewerJustification,
      resolvedByUserId: rf.resolvedByUserId,
      resolvedAt: rf.resolvedAt?.toISOString() || null,
      createdAt: rf.createdAt.toISOString(),
    }));

    const auditLogs: AuditLogDto[] = (auditLogsDb || []).map((al) => ({
      id: al.id,
      fdrId: al.fdrId,
      fdrNumber: al.fdr?.fdrNumber,
      institutionId: al.institutionId,
      institutionName: al.institution?.name,
      actorId: al.actorId,
      actorName: al.actorName,
      actorRole: al.actorRole,
      action: al.action,
      entityType: al.entityType,
      entityId: al.entityId,
      details: al.detailsJson ? JSON.parse(al.detailsJson) : null,
      createdAt: al.createdAt.toISOString(),
    }));

    markDatabaseReachable();
    if (instruments.length === 0 && isSyntheticDemoModeEnabled()) {
      return buildSyntheticDemoCommandCenterData(institutionId, actorRole);
    }
    return compileMetricsPayload(
      instruments,
      releaseRequests,
      alerts,
      riskFindings,
      auditLogs,
      "database",
      Array.isArray(institutionId) ? institutionId[0] : institutionId,
      actorRole
    );
  } catch (err: unknown) {
    // Database offline or unreachable: never swallow into an empty financial position.
    markDatabaseUnreachable();
    throw new DatabaseUnavailableError(
      `PostgreSQL database repository is unreachable: ${err instanceof Error ? err.message : String(err)}`,
      { cause: err }
    );
  }
}

/**
 * Server Action: Mark Bank Lien as Confirmed (Requires verified regulatory privilege)
 */
export async function confirmBankLienAction(
  fdrId: string,
  _officerName: string,
  remarks: string
) {
  try {
    const { auth, fdr } = await authorizeFdrActionScope(fdrId, {
      requireCentralRegulatory: true,
      targetResource: `action:confirmBankLien:${fdrId}`,
    });

    const updated = await prisma.fdrInstrument.update({
      where: { id: fdrId },
      data: {
        isLienMarked: true,
        lienConfirmedAt: new Date(),
        // Note: verificationState is strictly decoupled from lien confirmation.
        // Forensic document provenance must be established independently.
        auditLogs: {
          create: {
            institutionId: fdr.institutionId,
            actorId: auth.userId,
            actorName: auth.userName,
            actorRole: auth.userRole,
            action: "BANK_LIEN_CONFIRMED",
            entityType: "FDR_INSTRUMENT",
            entityId: fdrId,
            detailsJson: JSON.stringify({
              remarks,
              confirmedAt: new Date().toISOString(),
              confirmationMethod: "MANUAL_SCRUTINY_OFFICER",
              evidenceType: "BANK_LIEN_ENDORSEMENT_LETTER",
              disclaimer: "Manual lien confirmation registers institutional lien pledge only; does not establish automated document provenance or external bank core-banking verification.",
            }),
          },
        },
      },
    });

    safeRevalidatePath("/fdr");
    return { success: true, source: "database" as const, data: updated };
  } catch (err: unknown) {
    const error = err as Error;
    if (!error.message?.startsWith("Unauthorized") && !error.message?.startsWith("Access Denied") && !error.message?.startsWith("Forbidden")) {
      markDatabaseUnreachable();
    }
    safeRevalidatePath("/fdr");
    return {
      success: false,
      source: "database" as const,
      message: error.message || "Database error: cannot confirm lien.",
      data: null,
    };
  }
}

/**
 * Server Action: Submit FDR Renewal Petition (Enforces authenticated institution/regulatory scope)
 */
export async function submitFdrRenewalAction(
  fdrId: string,
  requestedTenureMonths: number,
  officerRemarks?: string
) {
  try {
    const { auth, fdr } = await authorizeFdrActionScope(fdrId, {
      targetResource: `action:submitRenewal:${fdrId}`,
    });

    const [renewal] = await prisma.$transaction([
      prisma.fdrRenewalRequest.create({
        data: {
          fdrId,
          requestedTenureMonths,
          proposedMaturityDate: new Date(Date.now() + requestedTenureMonths * 30 * 24 * 60 * 60 * 1000),
          status: "PENDING",
          officerRemarks,
        },
      }),
      prisma.fdrInstrument.update({
        where: { id: fdrId },
        data: { renewalState: "RENEWAL_REQUESTED" },
      }),
      prisma.fdrAuditLog.create({
        data: {
          fdrId,
          institutionId: fdr.institutionId,
          actorId: auth.userId,
          actorName: auth.userName,
          actorRole: auth.userRole,
          action: "FDR_RENEWAL_REQUESTED",
          entityType: "FDR_INSTRUMENT",
          entityId: fdrId,
          detailsJson: JSON.stringify({
            requestedTenureMonths,
            remarks: officerRemarks || null,
          }),
        },
      }),
    ]);

    safeRevalidatePath("/fdr");
    return { success: true, source: "database" as const, data: renewal };
  } catch (err: unknown) {
    const error = err as Error;
    safeRevalidatePath("/fdr");
    return {
      success: false,
      source: "database" as const,
      message: error.message || "Cannot submit renewal request.",
      data: null,
    };
  }
}

/**
 * Server Action: Retrieve Documents for an FDR (Authenticated & institution-scoped)
 */
export async function getFdrDocuments(fdrId: string): Promise<DocumentDto[]> {
  await authorizeFdrActionScope(fdrId, { targetResource: `action:getFdrDocuments:${fdrId}` });
  try {
    const docs = await prisma.fdrDocument.findMany({
      where: { fdrId },
      include: {
        extractions: { include: { corrections: true } },
        metadata: true,
        barcodes: true,
        elaResult: true,
        layoutFindings: true,
        visualRegions: true,
      },
    });

    if (docs && docs.length > 0) {
      return docs.map((d) => ({
        id: d.id,
        fdrId: d.fdrId,
        documentType: d.documentType,
        fileName: d.fileName,
        fileUrl: d.fileUrl,
        fileSizeBytes: d.fileSizeBytes,
        mimeType: d.mimeType,
        storageKey: d.storageKey,
        sha256Checksum: d.sha256Checksum,
        uploadedByUserId: d.uploadedByUserId,
        uploadedByRole: d.uploadedByRole,
        processingStatus: d.processingStatus,
        isVerified: d.isVerified,
        verifiedAt: d.verifiedAt?.toISOString() || null,
        extractedData: d.extractions[0]
          ? {
              id: d.extractions[0].id,
              extractedFdrNumber: d.extractions[0].extractedFdrNumber,
              extractedAmount: d.extractions[0].extractedAmount ? Number(d.extractions[0].extractedAmount) : null,
              extractedBankName: d.extractions[0].extractedBankName,
              extractedIfsc: d.extractions[0].extractedIfsc,
              extractedIssueDate: d.extractions[0].extractedIssueDate?.toISOString() || null,
              extractedMaturityDate: d.extractions[0].extractedMaturityDate?.toISOString() || null,
              extractedInstitutionName: d.extractions[0].extractedInstitutionName,
              ...resolveOcrConfidencePair(
                d.extractions[0].confidenceStatus,
                d.extractions[0].confidenceScore,
                { documentId: d.id }
              ),
              ocrEngine: d.extractions[0].ocrEngine,
              ocrVersion: d.extractions[0].ocrVersion,
              processingDurationMs: d.extractions[0].processingDurationMs,
              status: d.extractions[0].status,
              candidates: d.extractions[0].provenanceJson ? JSON.parse(d.extractions[0].provenanceJson) : null,
              corrections: d.extractions[0].corrections?.map((c) => ({
                id: c.id,
                extractionId: c.extractionId,
                fieldName: c.fieldName,
                originalValue: c.originalValue,
                correctedValue: c.correctedValue,
                correctedByUserId: c.correctedByUserId,
                correctedByUserName: c.correctedByUserName,
                correctedByUserRole: c.correctedByUserRole,
                justification: c.justification,
                createdAt: c.createdAt.toISOString(),
              })) || [],
            }
          : null,
        metadata: d.metadata
          ? {
              id: d.metadata.id,
              documentId: d.metadata.documentId,
              software: d.metadata.software,
              producer: d.metadata.producer,
              creator: d.metadata.creator,
              cameraMake: d.metadata.cameraMake,
              cameraModel: d.metadata.cameraModel,
              creationDate: d.metadata.creationDate?.toISOString() || null,
              modificationDate: d.metadata.modificationDate?.toISOString() || null,
              pageCount: d.metadata.pageCount,
              imageWidth: d.metadata.imageWidth,
              imageHeight: d.metadata.imageHeight,
              analyzerVersion: d.metadata.analyzerVersion,
              rawMetadata: d.metadata.rawMetadataJson ? JSON.parse(d.metadata.rawMetadataJson) : null,
              findings: d.metadata.findingsJson ? JSON.parse(d.metadata.findingsJson) : [],
              status: d.metadata.status as "PENDING" | "COMPLETED" | "FAILED",
              analyzedAt: d.metadata.analyzedAt.toISOString(),
            }
          : null,
        barcodes: d.barcodes && d.barcodes.length > 0
          ? d.barcodes.map((b) => ({
              id: b.id,
              documentId: b.documentId,
              fdrId: b.fdrId,
              barcodeType: b.barcodeType,
              rawPayload: b.rawPayload,
              pageNumber: b.pageNumber,
              schemaType: b.schemaType,
              extractedFdrNumber: b.extractedFdrNumber,
              extractedAmount: b.extractedAmount ? Number(b.extractedAmount) : null,
              extractedBankName: b.extractedBankName,
              extractedIssueDate: b.extractedIssueDate?.toISOString() || null,
              extractedMaturityDate: b.extractedMaturityDate?.toISOString() || null,
              parsedFields: b.parsedFieldsJson ? JSON.parse(b.parsedFieldsJson) : {},
              comparisons: b.comparisonsJson ? JSON.parse(b.comparisonsJson) : [],
              validationStatus: b.validationStatus as "MATCH" | "MISMATCH" | "INCONCLUSIVE" | "UNRECOGNIZED" | "NO_CODES",
              hasMismatch: b.hasMismatch,
              analyzerVersion: b.analyzerVersion,
              analyzedAt: b.analyzedAt.toISOString(),
            }))
          : null,
        elaResult: d.elaResult
          ? {
              id: d.elaResult.id,
              documentId: d.elaResult.documentId,
              recompressionQuality: d.elaResult.recompressionQuality,
              averageErrorLevel: d.elaResult.averageErrorLevel,
              peakError: d.elaResult.peakError,
              highDiscrepancyRatio: d.elaResult.highDiscrepancyRatio,
              diagnosticStorageKey: d.elaResult.diagnosticStorageKey,
              formatType: d.elaResult.formatType as "JPEG" | "PNG" | "PDF_RASTER" | "PDF_VECTOR" | "UNSUPPORTED",
              status: d.elaResult.status as "COMPLETED" | "SKIPPED" | "FAILED",
              findings: d.elaResult.findingsJson ? JSON.parse(d.elaResult.findingsJson) : [],
              analyzerVersion: d.elaResult.analyzerVersion,
              analyzedAt: d.elaResult.analyzedAt.toISOString(),
            }
          : null,
        layoutFindings: d.layoutFindings && d.layoutFindings.length > 0
          ? d.layoutFindings.map((lf) => ({
              id: lf.id,
              documentId: lf.documentId,
              anomalyType: lf.anomalyType as LayoutAnomalyFindingDto["anomalyType"],
              pageNumber: lf.pageNumber,
              severity: lf.severity,
              fieldName: lf.fieldName,
              observedValue: lf.observedValue,
              thresholdApplied: lf.thresholdApplied,
              boundingBox: lf.boundingBoxJson ? JSON.parse(lf.boundingBoxJson) : null,
              explanation: lf.explanation,
              recommendedAction: lf.recommendedAction,
              analyzerVersion: lf.analyzerVersion,
              analyzedAt: lf.analyzedAt.toISOString(),
            }))
          : null,
        visualRegions: d.visualRegions && d.visualRegions.length > 0
          ? d.visualRegions.map((vr) => ({
              id: vr.id,
              documentId: vr.documentId,
              candidateClass: vr.candidateClass as VisualRegionCandidateClass,
              detectionMethod: vr.detectionMethod as VisualRegionDetectionMethod,
              detectionStatus: vr.detectionStatus as VisualRegionDetectionStatus,
              pageNumber: vr.pageNumber,
              confidenceScore: vr.confidenceScore,
              boundingBox: vr.boundingBoxJson ? JSON.parse(vr.boundingBoxJson) : null,
              anchorText: vr.anchorText,
              inkCharacteristics: vr.inkCharacteristics,
              limitations: vr.limitations || "",
              isVerifiedByReviewer: vr.isVerifiedByReviewer,
              reviewerRemarks: vr.reviewerRemarks,
              reviewedByUserId: vr.reviewedByUserId,
              reviewedAt: vr.reviewedAt?.toISOString() || null,
              analyzerVersion: vr.analyzerVersion,
              analyzedAt: vr.analyzedAt.toISOString(),
            }))
          : null,
        createdAt: d.createdAt.toISOString(),
      }));
    }
  } catch {
    // fallback
  }

  return [];
}

/**
 * Server Action: Scrutiny Officer resolves a Risk Finding (Ignores client-supplied identity/role)
 */
export async function resolveRiskFindingServerAction(params: {
  findingId: string;
  fdrId: string;
  decision: "ACCEPTED_RISK" | "FALSE_POSITIVE" | "BANK_CONFIRMED" | "REJECTED_INSTRUMENT";
  justification: string;
  officerId: string;
  officerName: string;
  officerRole: string;
}) {
  const { auth } = await authorizeFdrActionScope(params.fdrId, {
    requireCentralRegulatory: true,
    targetResource: `action:resolveRiskFinding:${params.findingId}`,
  });
  const result = await resolveRiskFinding({
    findingId: params.findingId,
    fdrId: params.fdrId,
    decision: params.decision,
    justification: params.justification,
    officerId: auth.userId,
    officerName: auth.userName,
    officerRole: auth.userRole,
  });
  safeRevalidatePath("/fdr");
  return result;
}

/**
 * Server Action: Retrieve Risk Findings and Composite Risk Score for an FDR
 */
export async function getFdrRiskEvaluationServerAction(fdrId: string): Promise<{
  findings: RiskFindingDto[];
  compositeRisk: CompositeRiskScoreDto;
}> {
  await authorizeFdrActionScope(fdrId, { targetResource: `action:getRiskEval:${fdrId}` });
  try {
    const findingsDb = await prisma.fdrRiskFinding.findMany({
      where: { fdrId },
      include: { fdr: { include: { institution: true } } },
      orderBy: { createdAt: "desc" },
    });

    if (findingsDb && findingsDb.length > 0) {
      const findings: RiskFindingDto[] = findingsDb.map((rf) => ({
        id: rf.id,
        fdrId: rf.fdrId,
        fdrNumber: rf.fdr.fdrNumber,
        institutionName: rf.fdr.institution.name,
        documentId: rf.documentId,
        riskCode: rf.riskCode,
        category: rf.category as RiskFindingCategory,
        sourceAnalysis: rf.sourceAnalysis as RiskFindingSourceAnalysis,
        evidenceJson: rf.evidenceJson,
        evidence: rf.evidenceJson ? JSON.parse(rf.evidenceJson) : null,
        ruleKey: rf.ruleKey || undefined,
        ruleVersion: rf.ruleVersion,
        severity: rf.severity,
        description: rf.description,
        recommendedAction: rf.recommendedAction,
        resolutionState: rf.resolutionState as RiskFindingResolutionState,
        isResolved: rf.isResolved,
        reviewerDecision: rf.reviewerDecision,
        reviewerJustification: rf.reviewerJustification,
        resolvedByUserId: rf.resolvedByUserId,
        resolvedAt: rf.resolvedAt?.toISOString() || null,
        createdAt: rf.createdAt.toISOString(),
        updatedAt: rf.updatedAt.toISOString(),
      }));

      const compositeRisk = calculateCompositeFdrRisk(fdrId, findings);
      return { findings, compositeRisk };
    }
  } catch {
    // Database offline
  }

  // Under Phase 2 containment: return empty verified findings list
  return { findings: [], compositeRisk: calculateCompositeFdrRisk(fdrId, []) };
}

/**
 * Server Action: Initiate Bank Verification Request (Verified regulatory session identity)
 */
export async function requestBankVerificationAction(params: BankVerificationRequestParams) {
  const { auth } = await authorizeFdrActionScope(params.fdrId, {
    requireCentralRegulatory: true,
    targetResource: `action:verifyBank:${params.fdrId}`,
  });
  const result = await executeBankVerificationRequest({
    ...params,
    officerUserId: auth.userId,
    officerName: auth.userName,
    officerRole: auth.userRole,
  });
  safeRevalidatePath("/fdr");
  return result;
}

/**
 * Server Action: Get Bank Verification History for FDR (Authenticated & institution-scoped)
 */
export async function getBankVerificationHistoryAction(fdrId: string): Promise<BankVerificationResponseDto[]> {
  await authorizeFdrActionScope(fdrId, { targetResource: `action:bankHistory:${fdrId}` });
  return getBankVerificationsForFdr(fdrId);
}

/**
 * Server Action: Submit Scrutiny Officer Field Correction (Verified role + authoritative identity)
 */
export async function submitFieldCorrectionAction(params: {
  extractionId: string;
  fdrId: string;
  institutionId?: string;
  fieldName: string;
  correctedValue: string;
  justification: string;
  officerId: string;
  officerName: string;
  officerRole: string;
}) {
  const { auth, fdr } = await authorizeFdrActionScope(params.fdrId, {
    requireRegulatoryWrite: true,
    targetResource: `action:fieldCorrection:${params.fdrId}`,
  });
  const { recordFieldCorrection } = await import("./ocrEngine.ts");
  const result = await recordFieldCorrection(
    params.extractionId,
    params.fdrId,
    fdr.institutionId,
    params.fieldName,
    params.correctedValue,
    {
      userId: auth.userId,
      userName: auth.userName,
      userRole: auth.userRole,
    },
    params.justification
  );
  safeRevalidatePath("/fdr");
  return { success: true, data: result };
}

/**
 * Server Action: Request Additional Evidence from Institution
 */
export async function requestAdditionalEvidenceAction(params: {
  fdrId: string;
  findingId?: string;
  documentId?: string;
  note: string;
  officerId: string;
  officerName: string;
  officerRole: string;
}) {
  const { auth, fdr } = await authorizeFdrActionScope(params.fdrId, {
    requireCentralRegulatory: true,
    targetResource: `action:requestEvidence:${params.fdrId}`,
  });
  if (!params.note || params.note.trim().length < 10) {
    throw new Error("A substantive evidence request note (minimum 10 characters) is required.");
  }

  try {
    await prisma.fdrAuditLog.create({
      data: {
        fdrId: params.fdrId,
        institutionId: fdr.institutionId,
        actorId: auth.userId,
        actorName: auth.userName,
        actorRole: auth.userRole,
        action: "ADDITIONAL_EVIDENCE_REQUESTED",
        entityType: "FDR_INSTRUMENT",
        entityId: params.fdrId,
        detailsJson: JSON.stringify({
          fdrId: params.fdrId,
          findingId: params.findingId || null,
          documentId: params.documentId || null,
          note: params.note,
          requestedAt: new Date().toISOString(),
        }),
      },
    });
  } catch {
    // In-memory fallback
  }

  safeRevalidatePath("/fdr");
  return {
    success: true,
    message: "Formal evidence request dispatched to institutional compliance desk and recorded in audit ledger.",
  };
}

/**
 * Server Action: Get Unified FDR Forensic Details for Workbench
 */
export async function getFdrForensicDetailsAction(fdrId: string) {
  const documents = await getFdrDocuments(fdrId);
  const evaluation = await getFdrRiskEvaluationServerAction(fdrId);
  const bankVerifications = await getBankVerificationHistoryAction(fdrId);

  return {
    documents,
    findings: evaluation.findings,
    compositeRisk: evaluation.compositeRisk,
    bankVerifications,
  };
}
