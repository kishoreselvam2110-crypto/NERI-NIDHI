import { NextResponse } from "next/server";
import prisma from "@/lib/db";
import { resolveAuthContextAsync } from "@/lib/fdr/auth";
import {
  authorizeFdrDocumentAccess,
  authorizationFailureResponse,
} from "@/lib/fdr/documentAuthorization";
import {
  createAuthorizedStorageAccessUrl,
  getStorageMetadata,
  InvalidStorageKeyError,
  resolveCategoryForDocumentType,
  StorageUnavailableError,
} from "@/lib/storage/fdrStorage";

/**
 * GET /api/fdr/[fdrId]/documents/[documentId]/access-url
 * Issues a short-lived authorized access URL and returns private storage metadata.
 * Possession of the generated URL never bypasses active server authorization checks.
 */
export async function GET(
  req: Request,
  context: { params: Promise<{ fdrId: string; documentId: string }> }
) {
  const { fdrId, documentId } = await context.params;

  const auth = await resolveAuthContextAsync(req);
  if (!auth) {
    return NextResponse.json(
      { error: "Unauthorized", message: "Authentication is required." },
      { status: 401 }
    );
  }

  const url = new URL(req.url, "http://localhost");
  const artifactKind = url.searchParams.get("kind") === "ela" ? "ela" : "document";
  const requestedTtl = Number(url.searchParams.get("expiresIn") || "300");

  let dbDoc;
  try {
    dbDoc = await prisma.fdrDocument.findUnique({
      where: { id: documentId },
      include: { fdr: true, elaResult: true },
    });
  } catch {
    return NextResponse.json(
      { error: "DATABASE_UNAVAILABLE", message: "Database is unavailable." },
      { status: 503 }
    );
  }

  if (!dbDoc) {
    return NextResponse.json(
      { error: "Not Found", message: `Document '${documentId}' does not exist.` },
      { status: 404 }
    );
  }

  const targetStorageKey =
    artifactKind === "ela" ? dbDoc.elaResult?.diagnosticStorageKey : dbDoc.storageKey;

  const authz = await authorizeFdrDocumentAccess({
    auth,
    fdrId,
    documentId,
    documentFdrId: dbDoc.fdrId,
    institutionId: dbDoc.fdr.institutionId,
    operation: artifactKind === "ela" ? "forensic" : "download",
    storageKey: targetStorageKey,
    kind: artifactKind,
  });

  if (!authz.allowed) {
    return authorizationFailureResponse(authz);
  }

  if (!targetStorageKey) {
    return NextResponse.json(
      { error: "Storage Unlinked", message: "Requested document artifact has no vault object." },
      { status: 404 }
    );
  }

  const category =
    artifactKind === "ela"
      ? "FORENSIC_DIAGNOSTIC"
      : resolveCategoryForDocumentType(dbDoc.documentType);

  try {
    const metadata = await getStorageMetadata(targetStorageKey, {
      category,
      mimeType: artifactKind === "ela" ? "image/png" : dbDoc.mimeType,
      sha256Checksum: artifactKind === "ela" ? null : dbDoc.sha256Checksum,
    });

    if (!metadata) {
      return NextResponse.json(
        { error: "File Missing", message: "Requested object is missing from private storage." },
        { status: 404 }
      );
    }

    const signed = await createAuthorizedStorageAccessUrl(targetStorageKey, {
      category,
      expiresInSeconds: Number.isFinite(requestedTtl) ? requestedTtl : 300,
      fdrId,
      documentId,
      actorUserId: auth.userId,
      kind: artifactKind,
    });

    return NextResponse.json({
      success: true,
      accessUrl: signed.url,
      expiresAt: signed.expiresAt,
      expiresInSeconds: signed.expiresInSeconds,
      requiresServerSession: signed.requiresServerSession,
      metadata: {
        provider: metadata.provider,
        bucket: metadata.bucket,
        objectKey: metadata.objectKey,
        sizeBytes: metadata.sizeBytes,
        isPrivate: metadata.isPrivate,
      },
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
        { error: "STORAGE_UNAVAILABLE", message: "Private storage provider is unavailable." },
        { status: 503 }
      );
    }
    throw err;
  }
}
