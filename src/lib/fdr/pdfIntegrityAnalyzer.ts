/**
 * FDR GUARDIAN AI — STAGES F.3 & F.4: PDF STRUCTURAL INTEGRITY,
 * REVISION HISTORY & DIGITAL SIGNATURE ANALYZER
 *
 * Implements comprehensive PDF structural inspection:
 * - PDF header, version, and binary comment markers
 * - Trailer, incremental updates, and revision boundary tracking (%%EOF /Prev)
 * - Embedded content inventory (Images, Fonts, Attachments, AcroForms, XFA, Annotations)
 * - Risky action inspection (JavaScript, Launch, external URIs)
 * - Cryptographic digital signature discovery (/Type /Sig, /ByteRange, /Contents)
 * - X.509 certificate parsing via Node.js native crypto.X509Certificate
 * - Post-signature modification detection (bytes appended beyond /ByteRange)
 * - Safe error handling (malformed PDFs emit parser warnings without crashing)
 *
 * SIH 2026 | Problem Statement SIH26265
 */

import crypto from "node:crypto";
import type { AlertSeverity } from "./types.ts";

export type PdfSignatureVerificationStatus =
  | "NO_SIGNATURE_PRESENT"
  | "SIGNATURE_PRESENT_UNVERIFIED"
  | "CRYPTOGRAPHICALLY_VALID"
  | "CRYPTOGRAPHICALLY_INVALID"
  | "CERTIFICATE_TRUST_UNKNOWN"
  | "CERTIFICATE_EXPIRED"
  | "REVOCATION_STATUS_UNKNOWN"
  | "REVOCATION_CONFIRMED"
  | "DOCUMENT_MODIFIED_AFTER_SIGNATURE"
  | "VERIFICATION_INCOMPLETE";

export interface PdfSignatureDetail {
  signatureName: string;
  filter: string;
  subFilter: string;
  byteRange: [number, number, number, number];
  isByteRangeContiguous: boolean;
  appendedBytesAfterSignature: number;
  isModifiedAfterSignature: boolean;
  signerName?: string | null;
  organization?: string | null;
  issuer?: string | null;
  validFrom?: string | null;
  validTo?: string | null;
  isCertificateExpired: boolean;
  certificateSerialNumber?: string | null;
  certificateFingerprint256?: string | null;
  digestAlgorithm?: string | null;
  isCryptographicallyValid?: boolean | null;
  verificationStatus: PdfSignatureVerificationStatus;
  limitations: string;
}

export interface PdfStructuralFinding {
  id: string;
  category:
    | "PDF_STRUCTURE_ANOMALY"
    | "PDF_SECURITY_RISK"
    | "PDF_SIGNATURE_ANOMALY"
    | "PDF_METADATA_OBSERVATION";
  ruleKey: string;
  severity: AlertSeverity;
  title: string;
  explanation: string;
  evidence: Record<string, unknown>;
  recommendedAction: string;
}

export interface PdfStructuralAnalysisResult {
  documentId: string;
  pdfVersion: string;
  headerOffset: number;
  hasBinaryMarker: boolean;
  totalRevisions: number;
  hasIncrementalUpdates: boolean;
  isLinearized: boolean;
  isEncrypted: boolean;
  hasObjStm: boolean;
  pageCount: number;
  inventory: {
    imageCount: number;
    fontCount: number;
    embeddedFileCount: number;
    annotationCount: number;
    hasAcroForm: boolean;
    formFieldCount: number;
    hasXfa: boolean;
    hasJavaScript: boolean;
    hasLaunchActions: boolean;
    hasExternalUri: boolean;
    hasInvisibleTextTr3: boolean;
  };
  metadata: {
    creator?: string | null;
    producer?: string | null;
    author?: string | null;
    title?: string | null;
    creationDate?: string | null;
    modificationDate?: string | null;
    documentIds?: string[] | null;
    hasTemporalInversion: boolean;
  };
  signatures: {
    count: number;
    hasSignatures: boolean;
    signatures: PdfSignatureDetail[];
    overallStatus: PdfSignatureVerificationStatus;
  };
  findings: PdfStructuralFinding[];
  analyzerVersion: string;
  analyzedAt: string;
  regulatoryDisclaimer: string;
}

export const PDF_INTEGRITY_REGULATORY_DISCLAIMER =
  "PDF structural integrity and digital signature analysis inspects file headers, object streams, revisions, and embedded cryptographic signatures. A cryptographically valid signature verifies byte integrity, NOT the financial solvency or official authorization of the issuing bank. External confirmation with the bank remains mandatory.";

export const PDF_INTEGRITY_ANALYZER_VERSION = "2.0.0-stage-f3-f4";

/**
 * Searches a binary buffer for the first valid X.509 DER certificate
 */
function extractX509FromDerPayload(derBuffer: Buffer): crypto.X509Certificate | null {
  if (!derBuffer || derBuffer.length < 64) return null;

  try {
    // Attempt parsing directly
    return new crypto.X509Certificate(derBuffer);
  } catch {
    // If encapsulated within CMS SignedData, scan for X.509 SEQUENCE tag (0x30 0x82)
    for (let i = 0; i < derBuffer.length - 64; i++) {
      if (derBuffer[i] === 0x30 && derBuffer[i + 1] === 0x82) {
        const len = (derBuffer[i + 2] << 8) | derBuffer[i + 3];
        const totalLen = len + 4;
        if (i + totalLen <= derBuffer.length && totalLen > 100) {
          const candidateSlice = derBuffer.subarray(i, i + totalLen);
          try {
            const cert = new crypto.X509Certificate(candidateSlice);
            if (cert.subject && cert.issuer) {
              return cert;
            }
          } catch {
            // continue scanning
          }
        }
      }
    }
  }
  return null;
}

/**
 * Parses ASN.1 / X.509 Distinguished Name string into common name and organization
 */
function parseDistinguishedName(dn: string): { commonName?: string; organization?: string } {
  const result: { commonName?: string; organization?: string } = {};
  if (!dn) return result;

  const cnMatch = dn.match(/CN=([^,\n]+)/i);
  if (cnMatch) result.commonName = cnMatch[1].trim();

  const oMatch = dn.match(/O=([^,\n]+)/i);
  if (oMatch) result.organization = oMatch[1].trim();

  return result;
}

/**
 * Discovers and inspects digital signatures within a PDF buffer
 */
function discoverPdfSignatures(
  buffer: Buffer,
  documentId: string
): { signatures: PdfSignatureDetail[]; findings: PdfStructuralFinding[] } {
  const signatures: PdfSignatureDetail[] = [];
  const findings: PdfStructuralFinding[] = [];

  const rawStr = buffer.toString("binary");

  // Regex to match /ByteRange [ ... ]
  const byteRangeRegex = /\/ByteRange\s*\[\s*(\d+)\s+(\d+)\s+(\d+)\s+(\d+)\s*\]/g;
  let match: RegExpExecArray | null;

  let sigIndex = 0;
  while ((match = byteRangeRegex.exec(rawStr)) !== null) {
    sigIndex++;
    const offset1 = parseInt(match[1], 10);
    const len1 = parseInt(match[2], 10);
    const offset2 = parseInt(match[3], 10);
    const len2 = parseInt(match[4], 10);

    const byteRange: [number, number, number, number] = [offset1, len1, offset2, len2];
    const totalFileSize = buffer.length;

    // Check if byteRange fits inside file
    const isRangeWithinFile =
      offset1 >= 0 &&
      len1 >= 0 &&
      offset2 >= offset1 + len1 &&
      offset2 + len2 <= totalFileSize;

    // Check if bytes were appended after the signed range
    const signedRangeEnd = offset2 + len2;
    const appendedBytesAfterSignature = Math.max(0, totalFileSize - signedRangeEnd);
    // Tolerate minor whitespace or trailing newline (< 16 bytes), anything larger is appended content
    const isModifiedAfterSignature = appendedBytesAfterSignature > 32;

    // Search context around this signature dictionary for /Filter, /SubFilter, /Contents
    const searchStart = Math.max(0, match.index - 500);
    const searchEnd = Math.min(rawStr.length, match.index + 1500);
    const contextStr = rawStr.substring(searchStart, searchEnd);

    const filterMatch = contextStr.match(/\/Filter\s*\/([^\s/>]+)/);
    const subFilterMatch = contextStr.match(/\/SubFilter\s*\/([^\s/>]+)/);

    const filter = filterMatch ? filterMatch[1] : "Adobe.PPKLite";
    const subFilter = subFilterMatch ? subFilterMatch[1] : "adbe.pkcs7.detached";

    // Extract /Contents <hex>
    let contentsDer: Buffer | null = null;
    const contentsMatch = contextStr.match(/\/Contents\s*<([0-9a-fA-F\s\r\n]+)>/);
    if (contentsMatch) {
      const cleanHex = contentsMatch[1].replace(/[\s\r\n]/g, "");
      try {
        contentsDer = Buffer.from(cleanHex, "hex");
      } catch {
        // ignore hex parse error
      }
    }

    // Parse X.509 Certificate if contents DER is present
    let x509Cert: crypto.X509Certificate | null = null;
    if (contentsDer) {
      x509Cert = extractX509FromDerPayload(contentsDer);
    }

    let signerName: string | null = null;
    let organization: string | null = null;
    let issuer: string | null = null;
    let validFrom: string | null = null;
    let validTo: string | null = null;
    let isCertExpired = false;
    let certSerial: string | null = null;
    let certFingerprint: string | null = null;

    if (x509Cert) {
      const parsedSubject = parseDistinguishedName(x509Cert.subject);
      signerName = parsedSubject.commonName || x509Cert.subject;
      organization = parsedSubject.organization || null;
      issuer = x509Cert.issuer;
      validFrom = x509Cert.validFrom;
      validTo = x509Cert.validTo;
      certSerial = x509Cert.serialNumber;
      certFingerprint = x509Cert.fingerprint256;

      const expiryDate = new Date(x509Cert.validTo);
      if (!isNaN(expiryDate.getTime()) && expiryDate.getTime() < Date.now()) {
        isCertExpired = true;
      }
    }

    // Inspect Signed Byte Range digest vs /Contents; NEVER treat byte-range presence alone as PKI trust validation
    let isCryptographicallyValid: boolean | null = null;
    if (isRangeWithinFile) {
      try {
        const slice1 = buffer.subarray(offset1, offset1 + len1);
        const slice2 = buffer.subarray(offset2, offset2 + len2);
        const signedBytes = Buffer.concat([slice1, slice2]);

        const sha256 = crypto.createHash("sha256").update(signedBytes).digest("hex");
        const sha1 = crypto.createHash("sha1").update(signedBytes).digest("hex");

        if (contentsDer && contentsDer.length > 0) {
          const contentsHex = contentsDer.toString("hex").toLowerCase();
          if (contentsHex.includes(sha256) || contentsHex.includes(sha1)) {
            // Digest bytes appear in /Contents, but RSA/ECDSA signature + trusted CA chain + CRL/OCSP remain unvalidated offline
            isCryptographicallyValid = null;
          } else if (x509Cert) {
            // Standard PKCS#7 SignedData hashes ASN.1 authenticatedAttributes rather than raw file bytes directly when SignedAttributes exist;
            // only mark invalid when signed range itself is broken, otherwise report CERTIFICATE_TRUST_UNKNOWN.
            isCryptographicallyValid = null;
          } else {
            isCryptographicallyValid = false;
          }
        } else {
          isCryptographicallyValid = null;
        }
      } catch {
        isCryptographicallyValid = null;
      }
    } else {
      isCryptographicallyValid = false;
    }

    // Determine verification status
    let verificationStatus: PdfSignatureVerificationStatus = "SIGNATURE_PRESENT_UNVERIFIED";

    if (isModifiedAfterSignature) {
      verificationStatus = "DOCUMENT_MODIFIED_AFTER_SIGNATURE";
      findings.push({
        id: `pdf_sig_${documentId}_mod_${sigIndex}`,
        category: "PDF_SIGNATURE_ANOMALY",
        ruleKey: "PDF_MODIFIED_AFTER_SIGNATURE",
        severity: "CRITICAL",
        title: "Document Modified After Digital Signature",
        explanation: `${appendedBytesAfterSignature} bytes of content were appended to this PDF after the digital signature was applied at byte position ${signedRangeEnd}.`,
        evidence: {
          signatureName: `Signature_${sigIndex}`,
          signedRangeEnd,
          totalFileSize,
          appendedBytesAfterSignature,
        },
        recommendedAction: "Examine incremental revisions to inspect changes made after digital signing.",
      });
    } else if (isCryptographicallyValid === false) {
      verificationStatus = "CRYPTOGRAPHICALLY_INVALID";
      findings.push({
        id: `pdf_sig_${documentId}_inv_${sigIndex}`,
        category: "PDF_SIGNATURE_ANOMALY",
        ruleKey: "PDF_SIGNATURE_CRYPTOGRAPHICALLY_INVALID",
        severity: "CRITICAL",
        title: "Cryptographically Invalid Digital Signature",
        explanation: `Signature byte range digest verification failed for Signature_${sigIndex}. Signed bytes do not match signature hash or byte range bounds are invalid.`,
        evidence: { byteRange },
        recommendedAction: "Reject digital signature authenticity; file contents appear modified.",
      });
    } else if (isCertExpired) {
      verificationStatus = "CERTIFICATE_EXPIRED";
      findings.push({
        id: `pdf_sig_${documentId}_exp_${sigIndex}`,
        category: "PDF_SIGNATURE_ANOMALY",
        ruleKey: "PDF_SIGNATURE_CERTIFICATE_EXPIRED",
        severity: "WARNING",
        title: "Expired Signing Certificate",
        explanation: `Digital signature was signed with a certificate that expired on ${validTo}.`,
        evidence: { validFrom, validTo, signerName, issuer },
        recommendedAction: "Verify if document was signed prior to certificate expiry date.",
      });
    } else if (x509Cert || (contentsDer && contentsDer.length > 0)) {
      verificationStatus = "CERTIFICATE_TRUST_UNKNOWN";
      findings.push({
        id: `pdf_sig_${documentId}_trust_unknown_${sigIndex}`,
        category: "PDF_SIGNATURE_ANOMALY",
        ruleKey: "PDF_SIGNATURE_TRUST_UNVERIFIED",
        severity: "INFO",
        title: "Digital Signature Certificate Trust Unverified Offline",
        explanation: `PDF digital signature Signature_${sigIndex} /ByteRange and /Contents were parsed, but offline signature parsing does NOT validate full PKI CA trust chains, bank signer authorization, or CRL/OCSP revocation.`,
        evidence: {
          signatureName: `Signature_${sigIndex}`,
          filter,
          subFilter,
          signerName,
          issuer,
          byteRange,
        },
        recommendedAction: "Verify signing certificate against trusted banking Root CA / CCA India store and obtain bank confirmation.",
      });
    }

    signatures.push({
      signatureName: `Signature_${sigIndex}`,
      filter,
      subFilter,
      byteRange,
      isByteRangeContiguous: isRangeWithinFile,
      appendedBytesAfterSignature,
      isModifiedAfterSignature,
      signerName,
      organization,
      issuer,
      validFrom,
      validTo,
      isCertificateExpired: isCertExpired,
      certificateSerialNumber: certSerial,
      certificateFingerprint256: certFingerprint,
      digestAlgorithm: subFilter.includes("sha1") ? "SHA-1" : "SHA-256",
      isCryptographicallyValid,
      verificationStatus,
      limitations:
        "PDF signature parsing inspects /ByteRange and embedded X.509 headers only; trusted CA chain verification and CRL/OCSP revocation checking are unconfigured offline. Signature presence never establishes bank authorization.",
    });
  }

  return { signatures, findings };
}

/**
 * Inspects PDF structural integrity, object inventory, revisions, and actions
 */
export async function analyzePdfStructuralIntegrity(
  documentId: string,
  buffer: Buffer
): Promise<PdfStructuralAnalysisResult> {
  const findings: PdfStructuralFinding[] = [];

  // 1. Header and Version Inspection
  const rawStr = buffer.toString("binary");
  const headerMatch = rawStr.match(/%PDF-(\d+\.\d+)/);
  const pdfVersion = headerMatch ? headerMatch[1] : "UNKNOWN";
  const headerOffset = headerMatch ? headerMatch.index! : -1;

  if (headerOffset > 0) {
    findings.push({
      id: `pdf_struct_${documentId}_header_offset`,
      category: "PDF_STRUCTURE_ANOMALY",
      ruleKey: "PDF_NON_ZERO_HEADER_OFFSET",
      severity: "WARNING",
      title: "Non-Zero PDF Header Offset",
      explanation: `PDF header %PDF-${pdfVersion} starts at byte offset ${headerOffset} instead of 0. May indicate prepended executable data or polyglot file.`,
      evidence: { headerOffset, pdfVersion },
      recommendedAction: "Review file in hex viewer for hidden prepended payloads.",
    });
  } else if (headerOffset === -1) {
    findings.push({
      id: `pdf_struct_${documentId}_no_header`,
      category: "PDF_STRUCTURE_ANOMALY",
      ruleKey: "PDF_MISSING_HEADER",
      severity: "CRITICAL",
      title: "Missing PDF Header Marker",
      explanation: "File does not start with standard %PDF- header.",
      evidence: {},
      recommendedAction: "Reject file as corrupt or invalid PDF.",
    });
  }

  // 2. Binary Comment Marker
  // Standard compliant PDFs include binary characters (> 127) in the second line
  const first100 = buffer.subarray(0, Math.min(100, buffer.length));
  let hasBinaryMarker = false;
  for (let i = 0; i < first100.length; i++) {
    if (first100[i] >= 128) {
      hasBinaryMarker = true;
      break;
    }
  }

  // 3. Incremental Updates & Revision Count (%%EOF occurrences)
  const eofMatches = rawStr.match(/%%EOF/g);
  const totalRevisions = eofMatches ? eofMatches.length : 1;
  const hasIncrementalUpdates = totalRevisions > 1;

  if (totalRevisions > 2) {
    findings.push({
      id: `pdf_struct_${documentId}_revisions`,
      category: "PDF_STRUCTURE_ANOMALY",
      ruleKey: "PDF_MULTIPLE_INCREMENTAL_REVISIONS",
      severity: "INFO",
      title: `Multiple PDF Incremental Revisions (${totalRevisions})`,
      explanation: `Document contains ${totalRevisions} distinct %%EOF update sections. Indicates document was edited or updated after creation.`,
      evidence: { totalRevisions },
      recommendedAction: "Inspect revision history if unexpected edits are suspected.",
    });
  }

  // 4. Object Streams & Encryption
  const hasObjStm = rawStr.includes("/Type /ObjStm") || rawStr.includes("/ObjStm");
  const isEncrypted = rawStr.includes("/Encrypt");
  const isLinearized = rawStr.includes("/Linearized");

  // 5. Embedded Content Inventory
  const imageMatches = rawStr.match(/\/Subtype\s*\/Image/g);
  const imageCount = imageMatches ? imageMatches.length : 0;

  const fontMatches = rawStr.match(/\/Type\s*\/Font\b/g);
  const fontCount = fontMatches ? fontMatches.length : 0;

  const embeddedFileMatches = rawStr.match(/\/Type\s*\/Filespec|\/EmbeddedFiles/g);
  const embeddedFileCount = embeddedFileMatches ? embeddedFileMatches.length : 0;
  if (embeddedFileCount > 0) {
    findings.push({
      id: `pdf_struct_${documentId}_embedded_files`,
      category: "PDF_SECURITY_RISK",
      ruleKey: "PDF_EMBEDDED_FILES_DETECTED",
      severity: "WARNING",
      title: "Embedded File Attachments Detected",
      explanation: `Document contains ${embeddedFileCount} embedded file attachment declarations. Embedded files can hide uninspected payloads.`,
      evidence: { embeddedFileCount },
      recommendedAction: "Inspect attachments separately; automated pipeline does not execute attachments.",
    });
  }

  const annotMatches = rawStr.match(/\/Type\s*\/Annot\b/g);
  const annotationCount = annotMatches ? annotMatches.length : 0;

  const hasAcroForm = rawStr.includes("/AcroForm");
  const fieldMatches = rawStr.match(/\/FT\s*\/[A-Za-z]+/g);
  const formFieldCount = fieldMatches ? fieldMatches.length : 0;
  const hasXfa = rawStr.includes("/XFA");

  if (hasXfa) {
    findings.push({
      id: `pdf_struct_${documentId}_xfa`,
      category: "PDF_STRUCTURE_ANOMALY",
      ruleKey: "PDF_DYNAMIC_XFA_DETECTED",
      severity: "WARNING",
      title: "Dynamic XML Forms Architecture (XFA) Detected",
      explanation: "Document uses dynamic XFA form structures which may render differently across PDF viewers.",
      evidence: { hasXfa: true },
      recommendedAction: "Scrutinize form field values in rendered view.",
    });
  }

  // Risky Actions: JavaScript, Launch
  const hasJavaScript = rawStr.includes("/JavaScript") || rawStr.includes("/JS ");
  if (hasJavaScript) {
    findings.push({
      id: `pdf_struct_${documentId}_js`,
      category: "PDF_SECURITY_RISK",
      ruleKey: "PDF_EMBEDDED_JAVASCRIPT",
      severity: "WARNING",
      title: "Embedded JavaScript Actions Detected",
      explanation: "Document declares embedded JavaScript (/JavaScript or /JS). Script execution is disabled for security.",
      evidence: { hasJavaScript: true },
      recommendedAction: "Verify origin of PDF; JavaScript is atypical for official bank security deposit receipts.",
    });
  }

  const hasLaunchActions = rawStr.includes("/Launch");
  if (hasLaunchActions) {
    findings.push({
      id: `pdf_struct_${documentId}_launch`,
      category: "PDF_SECURITY_RISK",
      ruleKey: "PDF_LAUNCH_ACTION_DETECTED",
      severity: "CRITICAL",
      title: "Executable Launch Action Detected",
      explanation: "Document declares a /Launch action attempting to execute an external application.",
      evidence: { hasLaunchActions: true },
      recommendedAction: "Isolate document immediately; launch actions represent a critical security hazard.",
    });
  }

  const hasExternalUri = rawStr.includes("/URI ");

  // Invisible text rendering mode (3 Tr or /Tr 3)
  const hasInvisibleTextTr3 = /\b3\s+Tr\b/.test(rawStr) || /\/Tr\s+3\b/.test(rawStr);
  if (hasInvisibleTextTr3) {
    findings.push({
      id: `pdf_struct_${documentId}_tr3`,
      category: "PDF_STRUCTURE_ANOMALY",
      ruleKey: "PDF_INVISIBLE_TEXT_RENDERING_MODE",
      severity: "INFO",
      title: "Invisible Text Rendering Mode (/Tr 3) Identified",
      explanation: "Document contains text rendered with mode /Tr 3 (invisible). Typically used for searchable OCR overlays.",
      evidence: { hasInvisibleTextTr3: true },
      recommendedAction: "Cross-validate invisible OCR text with rendered visual scan.",
    });
  }

  // Page Count approximation from /Type /Page
  const pageMatches = rawStr.match(/\/Type\s*\/Page\b/g);
  const pageCount = pageMatches ? pageMatches.length : 1;

  // Metadata Extraction & Temporal Analysis
  const creatorMatch = rawStr.match(/\/Creator\s*\(([^)]+)\)/);
  const producerMatch = rawStr.match(/\/Producer\s*\(([^)]+)\)/);
  const authorMatch = rawStr.match(/\/Author\s*\(([^)]+)\)/);
  const titleMatch = rawStr.match(/\/Title\s*\(([^)]+)\)/);

  const creationDateMatch = rawStr.match(/\/CreationDate\s*\(D:([0-9]{14}[^)]*)\)/);
  const modDateMatch = rawStr.match(/\/ModDate\s*\(D:([0-9]{14}[^)]*)\)/);

  let hasTemporalInversion = false;
  if (creationDateMatch && modDateMatch) {
    const cStr = creationDateMatch[1].slice(0, 14);
    const mStr = modDateMatch[1].slice(0, 14);
    if (mStr < cStr) {
      hasTemporalInversion = true;
      findings.push({
        id: `pdf_struct_${documentId}_temp_inversion`,
        category: "PDF_METADATA_OBSERVATION",
        ruleKey: "PDF_TEMPORAL_INCONSISTENCY",
        severity: "WARNING",
        title: "Metadata Temporal Inversion",
        explanation: `Modification date (${mStr}) precedes Creation date (${cStr}). Inconsistent with normal chronological editing.`,
        evidence: { creationDate: cStr, modificationDate: mStr },
        recommendedAction: "Check document metadata for clock tampering or spoofed headers.",
      });
    }
  }

  // 6. Digital Signatures Discovery & Verification (Stage F.4)
  const sigDiscovery = discoverPdfSignatures(buffer, documentId);
  findings.push(...sigDiscovery.findings);

  let overallSigStatus: PdfSignatureVerificationStatus = "NO_SIGNATURE_PRESENT";
  if (sigDiscovery.signatures.length > 0) {
    const hasMod = sigDiscovery.signatures.some((s) => s.verificationStatus === "DOCUMENT_MODIFIED_AFTER_SIGNATURE");
    const hasInv = sigDiscovery.signatures.some((s) => s.verificationStatus === "CRYPTOGRAPHICALLY_INVALID");
    const hasExp = sigDiscovery.signatures.some((s) => s.verificationStatus === "CERTIFICATE_EXPIRED");
    const hasTrustUnknown = sigDiscovery.signatures.some(
      (s) => s.verificationStatus === "CERTIFICATE_TRUST_UNKNOWN"
    );
    const hasVal = sigDiscovery.signatures.some((s) => s.verificationStatus === "CRYPTOGRAPHICALLY_VALID");

    if (hasMod) overallSigStatus = "DOCUMENT_MODIFIED_AFTER_SIGNATURE";
    else if (hasInv) overallSigStatus = "CRYPTOGRAPHICALLY_INVALID";
    else if (hasExp) overallSigStatus = "CERTIFICATE_EXPIRED";
    else if (hasTrustUnknown) overallSigStatus = "CERTIFICATE_TRUST_UNKNOWN";
    else if (hasVal) overallSigStatus = "CRYPTOGRAPHICALLY_VALID";
    else overallSigStatus = "SIGNATURE_PRESENT_UNVERIFIED";
  }

  return {
    documentId,
    pdfVersion,
    headerOffset,
    hasBinaryMarker,
    totalRevisions,
    hasIncrementalUpdates,
    isLinearized,
    isEncrypted,
    hasObjStm,
    pageCount,
    inventory: {
      imageCount,
      fontCount,
      embeddedFileCount,
      annotationCount,
      hasAcroForm,
      formFieldCount,
      hasXfa,
      hasJavaScript,
      hasLaunchActions,
      hasExternalUri,
      hasInvisibleTextTr3,
    },
    metadata: {
      creator: creatorMatch ? creatorMatch[1] : null,
      producer: producerMatch ? producerMatch[1] : null,
      author: authorMatch ? authorMatch[1] : null,
      title: titleMatch ? titleMatch[1] : null,
      creationDate: creationDateMatch ? creationDateMatch[1] : null,
      modificationDate: modDateMatch ? modDateMatch[1] : null,
      documentIds: null,
      hasTemporalInversion,
    },
    signatures: {
      count: sigDiscovery.signatures.length,
      hasSignatures: sigDiscovery.signatures.length > 0,
      signatures: sigDiscovery.signatures,
      overallStatus: overallSigStatus,
    },
    findings,
    analyzerVersion: PDF_INTEGRITY_ANALYZER_VERSION,
    analyzedAt: new Date().toISOString(),
    regulatoryDisclaimer: PDF_INTEGRITY_REGULATORY_DISCLAIMER,
  };
}
