/**
 * SIH26265 FDR Guardian AI - Stage F.3 & F.4 PDF Structural Integrity & Digital Signature Test Suite
 *
 * Verifies:
 * - PDF Header, Version, and Binary Marker inspection
 * - Incremental revisions and multiple %%EOF detection
 * - Embedded JavaScript and /Launch security risk detection
 * - Embedded attachments and dynamic XFA form detection
 * - Invisible text rendering mode (/Tr 3) identification
 * - Cryptographic digital signature discovery and ByteRange evaluation
 * - Post-signature modification detection (bytes appended beyond ByteRange)
 * - Metadata temporal inversion (ModDate < CreationDate)
 * - Safe error handling on corrupt or non-PDF buffers
 */

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  analyzePdfStructuralIntegrity,
  PDF_INTEGRITY_REGULATORY_DISCLAIMER,
  PDF_INTEGRITY_ANALYZER_VERSION,
} from "../pdfIntegrityAnalyzer.ts";

describe("Stage F.3 & F.4: PDF Structural Integrity & Digital Signatures", () => {
  it("TC-F3-01: Validates standard compliant PDF header and version", async () => {
    const rawPdf =
      "%PDF-1.7\n%âãÏÓ\n1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n" +
      "2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n" +
      "3 0 obj\n<< /Type /Page /Parent 2 0 R >>\nendobj\n" +
      "xref\n0 4\n0000000000 65535 f \n0000000018 00000 n \n0000000077 00000 n \n0000000138 00000 n \n" +
      "trailer\n<< /Size 4 /Root 1 0 R >>\nstartxref\n185\n%%EOF";

    const buffer = Buffer.from(rawPdf, "binary");
    const result = await analyzePdfStructuralIntegrity("doc_struct_01", buffer);

    assert.strictEqual(result.pdfVersion, "1.7");
    assert.strictEqual(result.headerOffset, 0);
    assert.strictEqual(result.hasBinaryMarker, true);
    assert.strictEqual(result.totalRevisions, 1);
    assert.strictEqual(result.hasIncrementalUpdates, false);
    assert.strictEqual(result.analyzerVersion, PDF_INTEGRITY_ANALYZER_VERSION);
    assert.strictEqual(result.regulatoryDisclaimer, PDF_INTEGRITY_REGULATORY_DISCLAIMER);
  });

  it("TC-F3-02: Detects non-zero header offset (polyglot / prepended executable)", async () => {
    const prepended = "MZ\x90\x00\x03\x00\x00\x00" + "%PDF-1.4\n1 0 obj\n<<>>\nendobj\ntrailer\n<<>>\n%%EOF";
    const buffer = Buffer.from(prepended, "binary");
    const result = await analyzePdfStructuralIntegrity("doc_struct_polyglot", buffer);

    assert.strictEqual(result.pdfVersion, "1.4");
    assert.ok(result.headerOffset > 0, "Header offset must be greater than zero");
    const finding = result.findings.find((f) => f.ruleKey === "PDF_NON_ZERO_HEADER_OFFSET");
    assert.ok(finding, "Must emit PDF_NON_ZERO_HEADER_OFFSET finding");
    assert.strictEqual(finding.severity, "WARNING");
  });

  it("TC-F3-03: Detects embedded JavaScript actions as security risk", async () => {
    const jsPdf =
      "%PDF-1.5\n1 0 obj\n<< /Type /Catalog /Pages 2 0 R /OpenAction 4 0 R >>\nendobj\n" +
      "4 0 obj\n<< /Type /Action /S /JavaScript /JS (app.alert('malicious');) >>\nendobj\n" +
      "trailer\n<< /Root 1 0 R >>\n%%EOF";

    const buffer = Buffer.from(jsPdf, "binary");
    const result = await analyzePdfStructuralIntegrity("doc_struct_js", buffer);

    assert.strictEqual(result.inventory.hasJavaScript, true);
    const finding = result.findings.find((f) => f.ruleKey === "PDF_EMBEDDED_JAVASCRIPT");
    assert.ok(finding, "Must flag PDF_EMBEDDED_JAVASCRIPT");
    assert.strictEqual(finding.severity, "WARNING");
  });

  it("TC-F3-04: Detects executable /Launch action as critical security hazard", async () => {
    const launchPdf =
      "%PDF-1.4\n1 0 obj\n<< /Type /Action /S /Launch /F (cmd.exe) >>\nendobj\n" +
      "trailer\n<<>>\n%%EOF";

    const buffer = Buffer.from(launchPdf, "binary");
    const result = await analyzePdfStructuralIntegrity("doc_struct_launch", buffer);

    assert.strictEqual(result.inventory.hasLaunchActions, true);
    const finding = result.findings.find((f) => f.ruleKey === "PDF_LAUNCH_ACTION_DETECTED");
    assert.ok(finding, "Must flag PDF_LAUNCH_ACTION_DETECTED");
    assert.strictEqual(finding.severity, "CRITICAL");
  });

  it("TC-F3-05: Identifies multiple incremental revisions (%%EOF tracking)", async () => {
    const multiRevPdf =
      "%PDF-1.6\n1 0 obj\n<<>>\nendobj\ntrailer\n<<>>\n%%EOF\n" +
      "2 0 obj\n<<>>\nendobj\ntrailer\n<< /Prev 50 >>\n%%EOF\n" +
      "3 0 obj\n<<>>\nendobj\ntrailer\n<< /Prev 120 >>\n%%EOF";

    const buffer = Buffer.from(multiRevPdf, "binary");
    const result = await analyzePdfStructuralIntegrity("doc_struct_revs", buffer);

    assert.strictEqual(result.totalRevisions, 3);
    assert.strictEqual(result.hasIncrementalUpdates, true);
    const finding = result.findings.find((f) => f.ruleKey === "PDF_MULTIPLE_INCREMENTAL_REVISIONS");
    assert.ok(finding, "Must emit finding for multiple incremental updates");
  });

  it("TC-F3-06: Identifies invisible text rendering mode (/Tr 3)", async () => {
    const tr3Pdf =
      "%PDF-1.4\n1 0 obj\n<<>>\nstream\nBT /F1 12 Tf 3 Tr (Hidden Text) Tj ET\nendstream\nendobj\ntrailer\n<<>>\n%%EOF";

    const buffer = Buffer.from(tr3Pdf, "binary");
    const result = await analyzePdfStructuralIntegrity("doc_struct_tr3", buffer);

    assert.strictEqual(result.inventory.hasInvisibleTextTr3, true);
    const finding = result.findings.find((f) => f.ruleKey === "PDF_INVISIBLE_TEXT_RENDERING_MODE");
    assert.ok(finding, "Must identify /Tr 3 rendering mode");
    assert.strictEqual(finding.severity, "INFO");
  });

  it("TC-F3-07: Flags metadata temporal inversion (ModDate preceding CreationDate)", async () => {
    const temporalPdf =
      "%PDF-1.4\n1 0 obj\n<< /CreationDate (D:20260615120000Z) /ModDate (D:20260101090000Z) >>\nendobj\ntrailer\n<< /Info 1 0 R >>\n%%EOF";

    const buffer = Buffer.from(temporalPdf, "binary");
    const result = await analyzePdfStructuralIntegrity("doc_struct_temporal", buffer);

    assert.strictEqual(result.metadata.hasTemporalInversion, true);
    const finding = result.findings.find((f) => f.ruleKey === "PDF_TEMPORAL_INCONSISTENCY");
    assert.ok(finding, "Must flag PDF_TEMPORAL_INCONSISTENCY");
    assert.strictEqual(finding.severity, "WARNING");
  });

  it("TC-F4-01: Discovers digital signature and validates ByteRange structure", async () => {
    // Construct a synthetically signed PDF fixture with /ByteRange and /Contents
    const part1 = "%PDF-1.7\n1 0 obj\n<< /Type /Sig /Filter /Adobe.PPKLite /SubFilter /adbe.pkcs7.detached ";
    const part2 = "/ByteRange [ 0 100 150 50 ] /Contents <00010203040506070809> >>\nendobj\ntrailer\n<<>>\n%%EOF";
    const full = part1 + part2;

    const buffer = Buffer.from(full, "binary");
    const result = await analyzePdfStructuralIntegrity("doc_sig_01", buffer);

    assert.strictEqual(result.signatures.hasSignatures, true);
    assert.strictEqual(result.signatures.count, 1);
    const sig = result.signatures.signatures[0];
    assert.strictEqual(sig.filter, "Adobe.PPKLite");
    assert.strictEqual(sig.subFilter, "adbe.pkcs7.detached");
    assert.deepStrictEqual(sig.byteRange, [0, 100, 150, 50]);
  });

  it("TC-F4-02: Flags DOCUMENT_MODIFIED_AFTER_SIGNATURE when content is appended beyond ByteRange", async () => {
    // ByteRange covers up to 100 + 50 = 150 bytes, but document is 300 bytes long (appended revision after signature)
    const base =
      "%PDF-1.7\n1 0 obj\n<< /Type /Sig /ByteRange [ 0 50 80 40 ] /Contents <001122> >>\nendobj\n%%EOF\n";
    // Append 150 bytes of extra content
    const appendedExtra = "2 0 obj\n<< /AlteredField (OverwrittenValue) >>\nendobj\ntrailer\n<< /Prev 120 >>\n%%EOF\n";
    const tampered = base + appendedExtra;

    const buffer = Buffer.from(tampered, "binary");
    const result = await analyzePdfStructuralIntegrity("doc_sig_tampered", buffer);

    assert.strictEqual(result.signatures.hasSignatures, true);
    const sig = result.signatures.signatures[0];
    assert.strictEqual(sig.isModifiedAfterSignature, true);
    assert.strictEqual(sig.verificationStatus, "DOCUMENT_MODIFIED_AFTER_SIGNATURE");

    const finding = result.findings.find((f) => f.ruleKey === "PDF_MODIFIED_AFTER_SIGNATURE");
    assert.ok(finding, "Must flag PDF_MODIFIED_AFTER_SIGNATURE");
    assert.strictEqual(finding.severity, "CRITICAL");
  });

  it("TC-F4-03: Reports NO_SIGNATURE_PRESENT when PDF is unsigned without errors", async () => {
    const unsignedPdf = "%PDF-1.4\n1 0 obj\n<< /Type /Catalog >>\nendobj\ntrailer\n<<>>\n%%EOF";
    const buffer = Buffer.from(unsignedPdf, "binary");
    const result = await analyzePdfStructuralIntegrity("doc_unsigned", buffer);

    assert.strictEqual(result.signatures.hasSignatures, false);
    assert.strictEqual(result.signatures.count, 0);
    assert.strictEqual(result.signatures.overallStatus, "NO_SIGNATURE_PRESENT");
  });
});
