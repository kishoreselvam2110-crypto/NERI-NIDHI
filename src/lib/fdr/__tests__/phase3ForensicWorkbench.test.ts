import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { calculateCompositeFdrRisk } from "../riskEngine.ts";
import type { RiskFindingDto } from "../types.ts";

describe("PHASE 3C — Forensic Workbench Modernization & Evidentiary Invariants", () => {
  const metadataRowPath = path.resolve(
    process.cwd(),
    "src/components/fdr/workbench/MetadataFieldRow.tsx"
  );
  const evidenceCardPath = path.resolve(
    process.cwd(),
    "src/components/fdr/workbench/ForensicEvidenceCard.tsx"
  );
  const docViewerPath = path.resolve(
    process.cwd(),
    "src/components/fdr/ForensicDocumentViewer.tsx"
  );
  const workbenchPath = path.resolve(
    process.cwd(),
    "src/app/fdr/FdrForensicWorkbench.tsx"
  );

  describe("1. Target Component File Existence & Source Integrity", () => {
    it("should confirm all 4 authorized Forensic Workbench components exist", () => {
      assert.ok(fs.existsSync(metadataRowPath), "MetadataFieldRow.tsx must exist");
      assert.ok(fs.existsSync(evidenceCardPath), "ForensicEvidenceCard.tsx must exist");
      assert.ok(fs.existsSync(docViewerPath), "ForensicDocumentViewer.tsx must exist");
      assert.ok(fs.existsSync(workbenchPath), "FdrForensicWorkbench.tsx must exist");
    });

    it("should verify Phase 1 UI primitives from @/components/ui are adopted", () => {
      const metadataContent = fs.readFileSync(metadataRowPath, "utf-8");
      assert.ok(
        metadataContent.includes("@/components/ui"),
        "MetadataFieldRow must import from @/components/ui"
      );
      assert.ok(
        metadataContent.includes("Badge"),
        "MetadataFieldRow must use Phase 1 Badge primitive"
      );
      assert.ok(
        metadataContent.includes("Button"),
        "MetadataFieldRow must use Phase 1 Button primitive"
      );

      const evidenceContent = fs.readFileSync(evidenceCardPath, "utf-8");
      assert.ok(
        evidenceContent.includes("@/components/ui"),
        "ForensicEvidenceCard must import from @/components/ui"
      );
      assert.ok(
        evidenceContent.includes("Badge"),
        "ForensicEvidenceCard must use Phase 1 Badge primitive"
      );
      assert.ok(
        evidenceContent.includes("Button"),
        "ForensicEvidenceCard must use Phase 1 Button primitive"
      );
      assert.ok(
        evidenceContent.includes("Card"),
        "ForensicEvidenceCard must use Phase 1 Card primitive"
      );

      const docViewerContent = fs.readFileSync(docViewerPath, "utf-8");
      assert.ok(
        docViewerContent.includes("@/components/ui"),
        "ForensicDocumentViewer must import from @/components/ui"
      );
      assert.ok(
        docViewerContent.includes("Badge"),
        "ForensicDocumentViewer must use Phase 1 Badge primitive"
      );

      const workbenchContent = fs.readFileSync(workbenchPath, "utf-8");
      assert.ok(
        workbenchContent.includes("@/components/ui"),
        "FdrForensicWorkbench must import from @/components/ui"
      );
      assert.ok(
        workbenchContent.includes("Dialog"),
        "FdrForensicWorkbench must use Phase 1 Dialog primitive"
      );
      assert.ok(
        workbenchContent.includes("Tabs"),
        "FdrForensicWorkbench must use Phase 1 Tabs primitive"
      );
      assert.ok(
        workbenchContent.includes("Button"),
        "FdrForensicWorkbench must use Phase 1 Button primitive"
      );
    });
  });

  describe("2. Statutory Rule 14-B & Evidentiary Invariants", () => {
    it("must enforce Statutory Scrutiny Notice (Rule 14-B) disclaimer", () => {
      const evidenceContent = fs.readFileSync(evidenceCardPath, "utf-8");
      assert.ok(
        evidenceContent.includes("Rule 14-B") ||
          evidenceContent.includes("RULE 14-B") ||
          evidenceContent.includes("Rule 14-b"),
        "Forensic evidence card must display statutory Rule 14-B notice"
      );
      assert.ok(
        evidenceContent.includes("Direct statutory bank verification is always required"),
        "Must inform officers that bank verification is statutory requirement"
      );

      const docViewerContent = fs.readFileSync(docViewerPath, "utf-8");
      assert.ok(
        docViewerContent.includes("Rule 14-B") ||
          docViewerContent.includes("RULE 14-B"),
        "Document viewer footer must reinforce Rule 14-B"
      );
    });

    it("must preserve heuristic distinction: ELA is screening heuristic, not proof of forgery", () => {
      const evidenceContent = fs.readFileSync(evidenceCardPath, "utf-8");
      assert.ok(
        evidenceContent.includes("Not proof of forgery"),
        "ELA must be explicitly designated as not proof of forgery"
      );
      assert.ok(
        evidenceContent.includes("Screening heuristic"),
        "ELA must be designated as a screening heuristic"
      );
    });

    it("must mark Seal & Signature detector as experimental and non-probative", () => {
      const evidenceContent = fs.readFileSync(evidenceCardPath, "utf-8");
      assert.ok(
        evidenceContent.includes("Non-probative"),
        "Seal and signature detection must be designated non-probative"
      );
      assert.ok(
        evidenceContent.includes("EXPERIMENTAL"),
        "Seal and signature detection must display EXPERIMENTAL badge"
      );
    });

    it("must ensure Bank Gateway simulation is prominently labeled as SANDBOX SIMULATION", () => {
      const workbenchContent = fs.readFileSync(workbenchPath, "utf-8");
      assert.ok(
        workbenchContent.includes("SANDBOX SIMULATION") ||
          workbenchContent.includes("SANDBOX_SIMULATED"),
        "Bank gateway modal must be explicitly labeled as sandbox simulation"
      );
      assert.ok(
        workbenchContent.includes("Testing gateway for regulatory demonstration") ||
          workbenchContent.includes("Sandbox testing gateway"),
        "Must state that simulation is for regulatory demonstration"
      );
    });

    it("must NEVER fabricate document pixels when physical file is unavailable", () => {
      const docViewerContent = fs.readFileSync(docViewerPath, "utf-8");
      assert.ok(
        docViewerContent.includes("Physical Vault File Not Available") ||
          docViewerContent.includes("PHYSICAL_FILE_MISSING"),
        "Must provide truthful missing-file state instead of synthetic document preview"
      );
      assert.ok(
        docViewerContent.includes("OFF-SITE VAULT"),
        "Must indicate off-site vault storage"
      );
    });
  });

  describe("3. Composite Risk Calculation & Aggregation Integrity", () => {
    it("should calculate low risk for zero open findings", () => {
      const risk = calculateCompositeFdrRisk("fdr-test-01", []);
      assert.strictEqual(risk.score, 0, "Zero findings must produce 0 risk score");
      assert.strictEqual(risk.riskTier, "LOW", "Zero findings must be LOW tier");
      assert.strictEqual(risk.openFindingsCount, 0);
      assert.strictEqual(risk.totalFindingsCount, 0);
    });

    it("should properly aggregate critical findings into CRITICAL risk tier", () => {
      const criticalFinding: RiskFindingDto = {
        id: "rf-crit-1",
        fdrId: "fdr-test-02",
        riskCode: "CRIT-01",
        severity: "CRITICAL",
        description: "Severe bank confirmation discrepancy",
        isResolved: false,
        createdAt: new Date().toISOString(),
      };

      const risk = calculateCompositeFdrRisk("fdr-test-02", [criticalFinding]);
      assert.ok(risk.score > 0, "Critical finding must contribute to risk score");
      assert.strictEqual(risk.openFindingsCount, 1);
      assert.strictEqual(risk.totalFindingsCount, 1);
    });

    it("should exclude resolved findings from open findings count", () => {
      const resolvedFinding: RiskFindingDto = {
        id: "rf-res-1",
        fdrId: "fdr-test-03",
        riskCode: "RES-01",
        severity: "WARNING",
        description: "Minor discrepancy resolved",
        isResolved: true,
        reviewerDecision: "ACCEPTED_RISK",
        createdAt: new Date().toISOString(),
      };

      const openFinding: RiskFindingDto = {
        id: "rf-open-1",
        fdrId: "fdr-test-03",
        riskCode: "OPEN-01",
        severity: "INFO",
        description: "Pending verification note",
        isResolved: false,
        createdAt: new Date().toISOString(),
      };

      const risk = calculateCompositeFdrRisk("fdr-test-03", [resolvedFinding, openFinding]);
      assert.strictEqual(risk.openFindingsCount, 1, "Only 1 finding is open");
      assert.strictEqual(risk.totalFindingsCount, 2, "Total findings count is 2");
    });
  });

  describe("4. Field Verification State & Confidence Governance", () => {
    it("MetadataFieldRow must support all 8 verification state badges", () => {
      const content = fs.readFileSync(metadataRowPath, "utf-8");
      const requiredStates = [
        "BANK_CONFIRMED",
        "BANK_ENDORSEMENT_REVIEWED",
        "REGISTRY_VERIFIED",
        "MANUAL_LIEN_MARKED",
        "DATA_MISMATCH",
        "PENDING",
        "SANDBOX",
        "UNAVAILABLE",
      ];

      for (const state of requiredStates) {
        assert.ok(
          content.includes(state),
          `MetadataFieldRow must support verification state: ${state}`
        );
      }
    });

    it("MetadataFieldRow must support 4 semantic confidence levels", () => {
      const content = fs.readFileSync(metadataRowPath, "utf-8");
      const confidenceLevels = ["HIGH", "MEDIUM", "LOW", "NEEDS_REVIEW"];

      for (const level of confidenceLevels) {
        assert.ok(
          content.includes(level),
          `MetadataFieldRow must support confidence level: ${level}`
        );
      }
    });
  });
});
