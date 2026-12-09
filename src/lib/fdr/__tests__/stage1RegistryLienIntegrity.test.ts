import { describe, it } from "node:test";
import assert from "node:assert";
import fs from "fs";
import path from "path";

describe("FDR Guardian AI - Phase 2.5 Stage 1: BLK-24-02 Registry / Lien UI Integrity Suite", () => {
  const metadataRowPath = path.resolve(
    process.cwd(),
    "src/components/fdr/workbench/MetadataFieldRow.tsx"
  );
  const workbenchPath = path.resolve(
    process.cwd(),
    "src/app/fdr/FdrForensicWorkbench.tsx"
  );

  const metadataRowSource = fs.readFileSync(metadataRowPath, "utf-8");
  const workbenchSource = fs.readFileSync(workbenchPath, "utf-8");

  // =========================================================================
  // SECTION 1: TYPE DEFINITION & METADATA FIELD ROW INTEGRITY
  // =========================================================================

  it("1.1: FieldVerificationState includes REGISTRY_VERIFIED in its union type", () => {
    assert.strictEqual(
      metadataRowSource.includes('"REGISTRY_VERIFIED"'),
      true,
      "MetadataFieldRow.tsx must export 'REGISTRY_VERIFIED' in FieldVerificationState"
    );
  });

  it("1.2: MetadataFieldRow renders distinct REGISTRY_VERIFIED badge pill", () => {
    assert.strictEqual(
      metadataRowSource.includes('verificationState === "REGISTRY_VERIFIED"'),
      true,
      "MetadataFieldRow must contain a conditional block for verificationState === 'REGISTRY_VERIFIED'"
    );
    assert.strictEqual(
      metadataRowSource.includes("REGISTRY VERIFIED"),
      true,
      "MetadataFieldRow must display the text label 'REGISTRY VERIFIED'"
    );
    assert.strictEqual(
      metadataRowSource.includes("Authoritative institutional regulatory registry verified (AICTE) — Not bank channel confirmed"),
      true,
      "MetadataFieldRow must clearly disclaim that REGISTRY_VERIFIED is not bank channel confirmed"
    );
  });

  it("1.3: REGISTRY_VERIFIED is visually distinguished from BANK_CONFIRMED", () => {
    // BANK_CONFIRMED uses emerald Badge variant; REGISTRY_VERIFIED uses indigo Badge variant
    const registryBlockStart = metadataRowSource.indexOf('verificationState === "REGISTRY_VERIFIED"');
    const bankBlockStart = metadataRowSource.indexOf('verificationState === "BANK_CONFIRMED"');
    assert.ok(registryBlockStart !== -1 && bankBlockStart !== -1, "Both verification states must be rendered");
    const registrySnippet = metadataRowSource.slice(registryBlockStart, registryBlockStart + 250);
    const bankSnippet = metadataRowSource.slice(bankBlockStart, bankBlockStart + 250);
    assert.strictEqual(
      registrySnippet.includes('variant="indigo"'),
      true,
      "REGISTRY_VERIFIED badge must use distinct indigo Badge variant to prevent confusion with bank confirmation"
    );
    assert.strictEqual(
      bankSnippet.includes('variant="emerald"'),
      true,
      "BANK_CONFIRMED badge must use emerald Badge variant"
    );
  });

  // =========================================================================
  // SECTION 2: WORKBENCH INSTITUTION ID METADATA ROW DECOUPLING
  // =========================================================================

  it("2.1: Institution ID metadata row never uses hardcoded BANK_CONFIRMED", () => {
    // Find the Institution ID block
    const institutionIdBlockMatch = workbenchSource.match(
      /{\/\*\s*2\.\s*Institution ID\s*\*\/}[\s\S]*?<MetadataFieldRow[\s\S]*?\/>/
    );
    assert.ok(
      institutionIdBlockMatch,
      "Could not find '2. Institution ID' MetadataFieldRow in FdrForensicWorkbench.tsx"
    );

    const institutionIdBlock = institutionIdBlockMatch[0];
    assert.strictEqual(
      institutionIdBlock.includes('verificationState="BANK_CONFIRMED"'),
      false,
      "Institution ID block MUST NOT contain hardcoded verificationState='BANK_CONFIRMED'"
    );
  });

  it("2.2: Institution ID metadata row does not hardcode confidence=100 or fake OCR confidence", () => {
    const institutionIdBlockMatch = workbenchSource.match(
      /{\/\*\s*2\.\s*Institution ID\s*\*\/}[\s\S]*?<MetadataFieldRow[\s\S]*?\/>/
    );
    assert.ok(institutionIdBlockMatch);
    const institutionIdBlock = institutionIdBlockMatch[0];

    assert.strictEqual(
      institutionIdBlock.includes("confidence={100}"),
      false,
      "Institution ID row MUST NOT hardcode confidence={100} without genuine OCR extraction"
    );
    assert.strictEqual(
      institutionIdBlock.includes("confidence={null}"),
      true,
      "Institution ID row must explicitly pass null confidence to prevent rendering a misleading '% OCR' badge"
    );
  });

  it("2.3: Institution ID does not copy submitted value into extracted value to fake a match", () => {
    const institutionIdBlockMatch = workbenchSource.match(
      /{\/\*\s*2\.\s*Institution ID\s*\*\/}[\s\S]*?<MetadataFieldRow[\s\S]*?\/>/
    );
    assert.ok(institutionIdBlockMatch);
    const institutionIdBlock = institutionIdBlockMatch[0];

    assert.strictEqual(
      institutionIdBlock.includes("extractedValue={selectedInstrument?.institutionId}"),
      false,
      "Institution ID row MUST NOT set extractedValue equal to submittedValue when not extracted from document scan"
    );
    assert.strictEqual(
      institutionIdBlock.includes("extractedValue={null}"),
      true,
      "Institution ID row must set extractedValue={null} to truthfully indicate it is not extracted from certificate scan"
    );
  });

  it("2.4: Institution ID dynamically queries genuine registry verification helper", () => {
    const institutionIdBlockMatch = workbenchSource.match(
      /{\/\*\s*2\.\s*Institution ID\s*\*\/}[\s\S]*?<MetadataFieldRow[\s\S]*?\/>/
    );
    assert.ok(institutionIdBlockMatch);
    const institutionIdBlock = institutionIdBlockMatch[0];

    assert.strictEqual(
      institutionIdBlock.includes("getRegistryVerificationState("),
      true,
      "Institution ID row must call getRegistryVerificationState() with instrument context"
    );
  });

  // =========================================================================
  // SECTION 3: REGISTRY VERIFICATION LOGIC & SEMANTIC SEPARATION
  // =========================================================================

  it("3.1: getRegistryVerificationState safely returns UNAVAILABLE when institutionId is missing", () => {
    assert.strictEqual(
      workbenchSource.includes('if (!institutionId || institutionId.trim() === "") {\n      return "UNAVAILABLE";'),
      true,
      "getRegistryVerificationState must return UNAVAILABLE if institutionId is missing"
    );
  });

  it("3.2: getRegistryVerificationState detects conflicting OCR extracted name as DATA_MISMATCH", () => {
    assert.strictEqual(
      workbenchSource.includes('return "DATA_MISMATCH";'),
      true,
      "getRegistryVerificationState must detect contradiction between document extraction and registered name"
    );
  });

  it("3.3: Joint Holder lien evidence strictly decouples BANK_CONFIRMED, BANK_ENDORSEMENT_REVIEWED, and MANUAL_LIEN_MARKED", () => {
    const jointHolderBlockMatch = workbenchSource.match(
      /{\/\*\s*11\.\s*Joint Holder\s*\*\/}[\s\S]*?<MetadataFieldRow[\s\S]*?\/>/
    );
    assert.ok(jointHolderBlockMatch, "Could not find '11. Joint Holder' block");
    const jointHolderBlock = jointHolderBlockMatch[0];

    // Must require PRODUCTION_LIVE for BANK_CONFIRMED
    const normalizedBlock = jointHolderBlock.replace(/\s+/g, " ");
    assert.strictEqual(
      normalizedBlock.includes('latestBankVerification?.verificationMode === "PRODUCTION_LIVE"'),
      true,
      "Joint Holder row must require PRODUCTION_LIVE mode for BANK_CONFIRMED"
    );
    // Must distinguish BANK_ENDORSEMENT_REVIEWED
    assert.strictEqual(
      jointHolderBlock.includes('"BANK_ENDORSEMENT_REVIEWED"'),
      true,
      "Joint Holder row must map verified endorsement document to BANK_ENDORSEMENT_REVIEWED"
    );
    // Must distinguish MANUAL_LIEN_MARKED
    assert.strictEqual(
      jointHolderBlock.includes('"MANUAL_LIEN_MARKED"'),
      true,
      "Joint Holder row must map manual lien to MANUAL_LIEN_MARKED"
    );
  });
});
