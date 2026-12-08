import { NextResponse } from "next/server";
import prisma from "@/lib/db";
import { resolveAuthContextAsync } from "@/lib/fdr/auth";
import {
  authorizeFdrDocumentAccess,
  authorizationFailureResponse,
} from "@/lib/fdr/documentAuthorization";
import {
  InvalidStorageKeyError,
  resolveCategoryForDocumentType,
  retrieveDocument,
  StorageChecksumMismatchError,
  StorageUnavailableError,
} from "@/lib/storage/fdrStorage";

/**
 * GET /api/fdr/[fdrId]/documents/[documentId]/download
 * Streams an authorized document directly from the private storage vault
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
      { error: "Unauthorized", message: "Valid authentication is required to download documents." },
      { status: 401 }
    );
  }

  // 2. Query document record
  let docRecord: {
    id: string;
    fdrId: string;
    documentType: string;
    fileName: string;
    mimeType: string;
    fileSizeBytes: number;
    storageKey: string | null;
    sha256Checksum: string | null;
    fdr?: { institutionId: string; fdrNumber: string };
  } | null = null;

  try {
    const dbDoc = await prisma.fdrDocument.findUnique({
      where: { id: documentId },
      include: { fdr: true },
    });

    if (dbDoc) {
      docRecord = {
        id: dbDoc.id,
        fdrId: dbDoc.fdrId,
        documentType: dbDoc.documentType,
        fileName: dbDoc.fileName,
        mimeType: dbDoc.mimeType,
        fileSizeBytes: dbDoc.fileSizeBytes,
        storageKey: dbDoc.storageKey,
        sha256Checksum: dbDoc.sha256Checksum,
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

  // 3. Enforce FDR association, user role, institutional tenancy, reviewer assignment & optional signed token
  const urlObj = new URL(req.url, "http://localhost");
  const accessToken = urlObj.searchParams.get("accessToken");
  const fdrInstitutionId = docRecord.fdr?.institutionId || "UNKNOWN";
  const authz = await authorizeFdrDocumentAccess({
    auth,
    fdrId,
    documentId,
    documentFdrId: docRecord.fdrId,
    institutionId: fdrInstitutionId,
    operation: "download",
    storageKey: docRecord.storageKey,
    kind: "document",
    accessToken,
  });
  if (!authz.allowed) {
    return authorizationFailureResponse(authz);
  }

  // 4. Retrieve file from private storage
  if (!docRecord.storageKey) {
    return NextResponse.json(
      { error: "Storage Unlinked", message: "This document record does not have an attached physical vault file." },
      { status: 404 }
    );
  }

  const category = resolveCategoryForDocumentType(docRecord.documentType);
  let storageFile;
  try {
    storageFile = await retrieveDocument(docRecord.storageKey, {
      category,
      mimeType: docRecord.mimeType,
      sha256Checksum: docRecord.sha256Checksum,
    });
  } catch (err: unknown) {
    if (err instanceof InvalidStorageKeyError) {
      return NextResponse.json(
        { error: "Invalid Storage Key", message: err.message },
        { status: 400 }
      );
    }
    if (err instanceof StorageChecksumMismatchError) {
      return NextResponse.json(
        {
          error: "Integrity Violation",
          message: "Security Alert: Stored file checksum does not match registered cryptographic signature.",
        },
        { status: 500 }
      );
    }
    if (err instanceof StorageUnavailableError) {
      return NextResponse.json(
        { error: "STORAGE_UNAVAILABLE", message: "Private document storage provider is unavailable." },
        { status: 503 }
      );
    }
    throw err;
  }

  if (!storageFile) {
    return NextResponse.json(
      { error: "File Missing", message: "Physical document is missing from the secure vault." },
      { status: 404 }
    );
  }

  // 5. Cryptographic checksum integrity verification
  if (docRecord.sha256Checksum && storageFile.checksum !== docRecord.sha256Checksum) {
    return NextResponse.json(
      {
        error: "Integrity Violation",
        message: "Security Alert: Stored file checksum does not match registered cryptographic signature.",
      },
      { status: 500 }
    );
  }

  // 6. Stream file with strict security headers
  const sanitizedDispositionName = docRecord.fileName.replace(/["\r\n]/g, "");

  const headers = new Headers();
  headers.set("Content-Type", docRecord.mimeType);
  headers.set("Content-Length", storageFile.size.toString());
  headers.set("Content-Disposition", `inline; filename="${sanitizedDispositionName}"`);
  headers.set("X-Content-Type-Options", "nosniff");
  headers.set("X-Frame-Options", "DENY");
  headers.set("Cache-Control", "private, no-cache, no-store, must-revalidate");
  headers.set("Pragma", "no-cache");
  headers.set("Expires", "0");

  return new NextResponse(new Uint8Array(storageFile.buffer), {
    status: 200,
    headers,
  });
}
