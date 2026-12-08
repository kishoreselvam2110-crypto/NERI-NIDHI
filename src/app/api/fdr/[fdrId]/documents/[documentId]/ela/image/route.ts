import { NextResponse } from "next/server";
import prisma from "@/lib/db";
import { resolveAuthContextAsync } from "@/lib/fdr/auth";
import {
  authorizeFdrDocumentAccess,
  authorizationFailureResponse,
} from "@/lib/fdr/documentAuthorization";
import {
  InvalidStorageKeyError,
  retrieveDocument,
  StorageUnavailableError,
} from "@/lib/storage/fdrStorage";

/**
 * GET /api/fdr/[fdrId]/documents/[documentId]/ela/image
 * Streams the generated ELA diagnostic heatmap image directly from private vault storage.
 * Enforces identical institutional boundary authorization checks as original FDR documents.
 */
export async function GET(
  req: Request,
  context: { params: Promise<{ fdrId: string; documentId: string }> }
) {
  const { fdrId, documentId } = await context.params;

  // 1. Authenticate user
  const auth = await resolveAuthContextAsync(req);
  if (!auth) {
    return NextResponse.json(
      { error: "Unauthorized", message: "Valid authentication is required to access diagnostic images." },
      { status: 401 }
    );
  }

  // 2. Query document and diagnostic storage key
  let docRecord: {
    id: string;
    fdrId: string;
    diagnosticStorageKey: string | null;
    fdr?: { institutionId: string; fdrNumber: string };
  } | null = null;

  try {
    const dbDoc = await prisma.fdrDocument.findUnique({
      where: { id: documentId },
      include: { fdr: true, elaResult: true },
    });

    if (dbDoc) {
      docRecord = {
        id: dbDoc.id,
        fdrId: dbDoc.fdrId,
        diagnosticStorageKey: dbDoc.elaResult?.diagnosticStorageKey || null,
        fdr: {
          institutionId: dbDoc.fdr.institutionId,
          fdrNumber: dbDoc.fdr.fdrNumber,
        },
      };
    }
  } catch (dbErr) {
    return NextResponse.json(
      { error: "DATABASE_UNAVAILABLE", message: "Database is unavailable." },
      { status: 503 }
    );
  }

  if (!docRecord) {
    return NextResponse.json(
      { error: "Not Found", message: `Document '${documentId}' does not exist.` },
      { status: 404 }
    );
  }

  // 3. Enforce FDR association, role, institutional tenancy, reviewer assignment & optional signed token
  const urlObj = new URL(req.url, "http://localhost");
  const accessToken = urlObj.searchParams.get("accessToken");
  const institutionId = docRecord.fdr?.institutionId || "UNKNOWN";
  const authz = await authorizeFdrDocumentAccess({
    auth,
    fdrId,
    documentId,
    documentFdrId: docRecord.fdrId,
    institutionId,
    operation: "forensic",
    storageKey: docRecord.diagnosticStorageKey,
    kind: "ela",
    accessToken,
  });
  if (!authz.allowed) {
    return authorizationFailureResponse(authz);
  }

  if (!docRecord.diagnosticStorageKey) {
    return NextResponse.json(
      {
        error: "Not Found",
        message: "Diagnostic ELA image has not been generated or is not available for this document.",
      },
      { status: 404 }
    );
  }

  // 4. Retrieve diagnostic image buffer from private storage
  let stored;
  try {
    stored = await retrieveDocument(docRecord.diagnosticStorageKey, {
      category: "FORENSIC_DIAGNOSTIC",
      mimeType: "image/png",
    });
  } catch (err: unknown) {
    if (err instanceof InvalidStorageKeyError) {
      return NextResponse.json(
        { error: "Invalid Storage Key", message: err.message },
        { status: 400 }
      );
    }
    if (err instanceof StorageUnavailableError) {
      return NextResponse.json(
        { error: "STORAGE_UNAVAILABLE", message: "Private diagnostic storage is unavailable." },
        { status: 503 }
      );
    }
    throw err;
  }
  if (!stored) {
    return NextResponse.json(
      { error: "Not Found", message: "Diagnostic image file not found in vault storage." },
      { status: 404 }
    );
  }

  // 5. Stream image buffer with secure headers
  const headers = new Headers();
  headers.set("Content-Type", "image/png");
  headers.set("Content-Length", stored.size.toString());
  headers.set("Cache-Control", "private, no-cache, no-store, must-revalidate");
  headers.set("X-Content-Type-Options", "nosniff");

  return new Response(new Uint8Array(stored.buffer), {
    status: 200,
    headers,
  });
}
