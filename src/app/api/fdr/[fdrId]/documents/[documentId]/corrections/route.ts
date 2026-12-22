import { NextResponse } from "next/server";
import prisma from "@/lib/db";
import { requireApiAuth } from "@/lib/fdr/auth";
import { invalidateSyncCache } from "@/lib/fdr/syncCache";
import {
  authorizeFdrDocumentAccess,
  authorizationFailureResponse,
} from "@/lib/fdr/documentAuthorization";
import { recordFieldCorrection } from "@/lib/fdr/ocrEngine";

/**
 * POST /api/fdr/[fdrId]/documents/[documentId]/corrections
 * Allows authorized reviewers to submit manual corrections to OCR candidate fields
 * with a mandatory justification, preserving original values and creating an audit record.
 */
export async function POST(
  req: Request,
  context: { params: Promise<{ fdrId: string; documentId: string }> }
) {
  const { fdrId, documentId } = await context.params;

  // 1. Authenticate reviewer (fail-closed 401/503)
  const authResult = await requireApiAuth(
    req,
    "Valid authentication is required to submit field corrections."
  );
  if (!authResult.ok) return authResult.response;
  const auth = authResult.auth;

  // 2. Parse request body
  let body: {
    fieldName?: string;
    correctedValue?: string;
    justification?: string;
  };

  try {
    body = await req.json();
  } catch {
    return NextResponse.json(
      { error: "Bad Request", message: "Invalid JSON body in request." },
      { status: 400 }
    );
  }

  const { fieldName, correctedValue, justification } = body;

  const validFields = ["fdrNumber", "amount", "bankName", "issueDate", "maturityDate", "ifsc"];
  if (!fieldName || !validFields.includes(fieldName)) {
    return NextResponse.json(
      { error: "Bad Request", message: `Invalid fieldName. Supported: ${validFields.join(", ")}` },
      { status: 400 }
    );
  }

  if (correctedValue === undefined || correctedValue === null || String(correctedValue).trim() === "") {
    return NextResponse.json(
      { error: "Bad Request", message: "Missing required 'correctedValue'." },
      { status: 400 }
    );
  }

  if (!justification || justification.trim().length < 5) {
    return NextResponse.json(
      { error: "Bad Request", message: "A substantive 'justification' (minimum 5 characters) is required for audit compliance." },
      { status: 400 }
    );
  }

  // 3. Resolve institution & extraction ID
  let institutionId: string | null = null;
  let extractionId = `ocr_${documentId}`;

  let dbDoc;
  try {
    dbDoc = await prisma.fdrDocument.findUnique({
      where: { id: documentId },
      include: {
        fdr: true,
        extractions: true,
      },
    });
  } catch (dbErr) {
    return NextResponse.json(
      { error: "DATABASE_UNAVAILABLE", message: "Database is unavailable." },
      { status: 503 }
    );
  }

  if (!dbDoc) {
    return NextResponse.json(
      { error: "DOCUMENT_NOT_FOUND", message: `Document '${documentId}' not found.` },
      { status: 404 }
    );
  }

  institutionId = dbDoc.fdr.institutionId;
  if (dbDoc.extractions && dbDoc.extractions.length > 0) {
    extractionId = dbDoc.extractions[0].id;
  }

  const authz = await authorizeFdrDocumentAccess({
    auth,
    fdrId,
    documentId,
    documentFdrId: dbDoc.fdrId,
    institutionId,
    operation: "forensic_write",
  });
  if (!authz.allowed) {
    return authorizationFailureResponse(authz);
  }

  // 4. Record correction
  const correction = await recordFieldCorrection(
    extractionId,
    fdrId,
    institutionId,
    fieldName,
    String(correctedValue).trim(),
    {
      userId: auth.userId,
      userName: auth.userName,
      userRole: auth.userRole,
    },
    justification.trim()
  );

  invalidateSyncCache();

  return NextResponse.json({
    success: true,
    message: `Field '${fieldName}' corrected successfully with justification recorded.`,
    data: correction,
  });
}
