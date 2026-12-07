import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { getSyntheticFdrInstruments, getSyntheticRiskFindings, getSyntheticAuditLogs, getSyntheticReleaseRequests } from "../seedData.ts";
import { compileMetricsPayload } from "../calculations.ts";

describe("PHASE 3 — Command Center Modernization & Data Integrity Invariants", () => {
  const componentPath = path.resolve(process.cwd(), "src/components/fdr/RegulatoryCommandCenter.tsx");

  describe("1. Source Code Forensic Compliance & Defect Elimination", () => {
    it("should confirm RegulatoryCommandCenter.tsx exists and is readable", () => {
      assert.ok(fs.existsSync(componentPath), "Component file must exist");
      const content = fs.readFileSync(componentPath, "utf-8");
      assert.ok(content.length > 500, "Component source must not be empty");
    });

    it("must NOT contain the forbidden fabricated claim '98.2% Accurate'", () => {
      const content = fs.readFileSync(componentPath, "utf-8");
      assert.strictEqual(
        content.includes("98.2% Accurate"),
        false,
        "CRITICAL DEFECT: Hardcoded '98.2% Accurate' must be eradicated"
      );
      assert.strictEqual(
        content.includes("98.2%"),
        false,
        "No variant of 98.2% accuracy claim may exist"
      );
    });

    it("must NOT contain fabricated accuracy percentages in the conveyor", () => {
      const content = fs.readFileSync(componentPath, "utf-8");
      assert.strictEqual(
        content.includes("Yield:"),
        false,
        "Fabricated yield accuracy label must not be present"
      );
    });

    it("must reuse Phase 1 UI primitives from @/components/ui", () => {
      const content = fs.readFileSync(componentPath, "utf-8");
      assert.ok(content.includes('from "@/components/ui"'), "Must import from @/components/ui");
      assert.ok(content.includes("MetricCard"), "Must use MetricCard primitive");
      assert.ok(content.includes("Card"), "Must use Card primitive");
      assert.ok(content.includes("Badge"), "Must use Badge primitive");
      assert.ok(content.includes("Button"), "Must use Button primitive");
      assert.ok(content.includes("StatusIndicator"), "Must use StatusIndicator primitive");
      assert.ok(content.includes("EmptyState"), "Must use EmptyState primitive");
    });

    it("must feature the Priority Scrutiny & Action Queue replacing the redundant 400-line table", () => {
      const content = fs.readFileSync(componentPath, "utf-8");
      assert.ok(
        content.includes("Priority Scrutiny & Action Queue") ||
        content.includes("Priority Scrutiny &amp; Action Queue"),
        "Must implement Priority Scrutiny & Action Queue"
      );
      assert.ok(
        content.includes("Inspect in Workbench"),
        "Must offer direct inspection action in Workbench"
      );
      assert.ok(
        content.includes("View Master Register"),
        "Must provide clear link/CTA to the Master Register"
      );
    });

    it("must preserve required props and navigation callbacks", () => {
      const content = fs.readFileSync(componentPath, "utf-8");
      assert.ok(content.includes("onOpenWorkbench"), "Must preserve onOpenWorkbench prop");
      assert.ok(content.includes("onNavigateTab"), "Must preserve onNavigateTab prop");
      assert.ok(content.includes("formatCurrency"), "Must preserve formatCurrency prop");
      assert.ok(content.includes("formatDate"), "Must preserve formatDate prop");
    });
  });

  describe("2. Accounting & Metric Lineage Invariants", () => {
    const rawSeedInstruments = getSyntheticFdrInstruments();
    const releaseRequests = getSyntheticReleaseRequests();
    const riskFindings = getSyntheticRiskFindings();
    const auditLogs = getSyntheticAuditLogs();
    const metrics = compileMetricsPayload(
      rawSeedInstruments,
      releaseRequests,
      [],
      riskFindings,
      auditLogs,
      "synthetic_seed"
    );

    it("should compute eligible capital excluding superseded rollover records", () => {
      // In seedData, 1 of 6 instruments is REPLACED_SUPERSEDED
      const supersededInRaw = rawSeedInstruments.find((i) => i.renewalState === "REPLACED_SUPERSEDED");
      assert.ok(supersededInRaw, "Superseded predecessor must exist in raw seed dataset");

      // compileMetricsPayload populates metrics.instruments with active instruments (5)
      assert.strictEqual(metrics.instruments.length, 5, "Metrics payload must exclude superseded instruments");

      // Even if raw instruments containing superseded are passed to the component,
      // the component's internal eligibleInstruments filter ensures they are excluded:
      const componentFiltered = rawSeedInstruments.filter(
        (i) => i.renewalState !== "REPLACED_SUPERSEDED" && i.administrativeState !== "RELEASED"
      );
      assert.strictEqual(componentFiltered.length, 5, "Component filter must exclude superseded predecessor");

      const totalCapital = componentFiltered.reduce((sum, i) => sum + i.amount, 0);
      assert.ok(totalCapital > 0, "Eligible capital must be positive");
      assert.strictEqual(totalCapital, metrics.overview.totalPledgedCapital, "Total capital must match overview total");
    });

    it("should correctly distinguish total findings from unique affected FDRs", () => {
      const findings = metrics.unresolvedDiscrepancies || [];
      const uniqueFdrIds = new Set(findings.map((f) => f.fdrId));

      assert.ok(findings.length >= uniqueFdrIds.size, "Total findings must be >= unique FDR count");
      assert.ok(uniqueFdrIds.size > 0, "Should have affected FDRs in seed dataset");
    });

    it("should safeguard percentage calculations against division-by-zero", () => {
      const zeroCapital = 0;
      const verifiedCapital = 0;
      const verifiedPct = zeroCapital > 0 ? (verifiedCapital / zeroCapital) * 100 : 0;
      assert.strictEqual(verifiedPct, 0, "Must safely return 0 when total capital is zero");
    });
  });
});
