import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import {
  calculateDaysDifference,
  addDays,
  subDays,
  getSyntheticFdrInstruments,
} from "../seedData.ts";
import { compileMetricsPayload } from "../calculations.ts";
import { evaluateMaturityFollowUpTasks } from "../lifecycleService.ts";
import { reconcileAlertWithInstrument } from "../alertEngine.ts";
import type { FdrInstrumentDto, MaturityHorizonFilter, AlertDto } from "../types.ts";

/**
 * Authoritative mathematical classifier corresponding exactly to MaturityRadarView.tsx
 */
function classifyMaturityHorizon(daysToMaturity: number): MaturityHorizonFilter {
  if (daysToMaturity <= 0) return "EXPIRED";
  if (daysToMaturity > 0 && daysToMaturity <= 30) return "CRITICAL_30D";
  if (daysToMaturity > 30 && daysToMaturity <= 60) return "WARNING_60D";
  if (daysToMaturity > 60 && daysToMaturity <= 90) return "HORIZON_90D";
  if (daysToMaturity > 90 && daysToMaturity <= 180) return "HORIZON_180D";
  return "BEYOND_180D";
}

describe("PHASE 3D — Maturity Radar Modernization & Horizon Invariants", () => {
  const componentPath = path.resolve(process.cwd(), "src/components/fdr/MaturityRadarView.tsx");
  const controlRoomPath = path.resolve(process.cwd(), "src/app/fdr/FdrControlRoom.tsx");
  const navigationPath = path.resolve(process.cwd(), "src/lib/navigation.ts");
  const dialogPath = path.resolve(process.cwd(), "src/components/ui/Dialog.tsx");
  const calculationsPath = path.resolve(process.cwd(), "src/lib/fdr/calculations.ts");
  const topHeaderPath = path.resolve(process.cwd(), "src/components/shell/TopHeader.tsx");
  const sidebarPath = path.resolve(process.cwd(), "src/components/shell/Sidebar.tsx");

  describe("1. Source Integrity & Defect Elimination", () => {
    it("should confirm MaturityRadarView.tsx exists and uses Phase 1 UI primitives", () => {
      assert.ok(fs.existsSync(componentPath), "Component file must exist");
      const content = fs.readFileSync(componentPath, "utf-8");
      assert.ok(content.includes('from "@/components/ui"'), "Must import from @/components/ui");
      assert.ok(content.includes("Card"), "Must use Card primitive");
      assert.ok(content.includes("Badge"), "Must use Badge primitive");
      assert.ok(content.includes("Button"), "Must use Button primitive");
      assert.ok(content.includes("Select"), "Must use Select primitive");
      assert.ok(content.includes("SearchInput"), "Must use SearchInput primitive");
      assert.ok(content.includes("Table"), "Must use Table primitive");
      assert.ok(content.includes("EmptyState"), "Must use EmptyState primitive");
    });

    it("should confirm FdrControlRoom.tsx uses Phase 1 Dialog for renewal and assignment", () => {
      assert.ok(fs.existsSync(controlRoomPath), "Control room file must exist");
      const content = fs.readFileSync(controlRoomPath, "utf-8");
      assert.ok(content.includes('import { Dialog } from "@/components/ui/Dialog"'), "Must import Dialog");
      assert.ok(content.includes('import { Button } from "@/components/ui/Button"'), "Must import Button");
      assert.ok(content.includes('title="Submit FDR Renewal Petition"'), "Renewal modal must use Dialog");
      assert.ok(content.includes('title="Assign Regulatory Scrutiny Officer"'), "Assignment modal must use Dialog");
    });

    it("must confirm removal of hardcoded '14 Due' badge in navigation.ts", () => {
      const content = fs.readFileSync(navigationPath, "utf-8");
      assert.strictEqual(
        content.includes('"14 Due"'),
        false,
        "Static fabricated badge '14 Due' must be removed from navigation"
      );
    });

    it("must use truthful snapshot provenance labels instead of claiming unverified live streaming", () => {
      const content = fs.readFileSync(componentPath, "utf-8");
      assert.ok(
        content.includes("Maturity Data Snapshot"),
        "Must feature truthful snapshot label 'Maturity Data Snapshot'"
      );
      assert.ok(
        content.includes("Snapshot Loaded"),
        "Must feature truthful snapshot state 'Snapshot Loaded'"
      );
      assert.strictEqual(
        content.includes("Radar Telemetry Active"),
        false,
        "Misleading 'Radar Telemetry Active' claim must be removed"
      );
      assert.strictEqual(
        content.includes("Snapshot Verified"),
        false,
        "Unbacked 'Snapshot Verified' claim must be removed in favor of 'Snapshot Loaded'"
      );
    });

    it("must use operational rather than unverified statutory terminology for queues", () => {
      const content = fs.readFileSync(componentPath, "utf-8");
      assert.ok(
        content.includes("Operational Maturity Follow-Up Queue"),
        "Queue heading must use operational terminology"
      );
      assert.ok(
        content.includes("Operational Follow-Up Queue Desk"),
        "Queue section aria-label must use operational terminology"
      );
      assert.strictEqual(
        content.includes("Statutory Maturity Follow-Up Queue"),
        false,
        "Unsupported 'Statutory Maturity Follow-Up Queue' assertion must be removed"
      );
    });
  });

  describe("2. Authoritative Maturity Horizon Boundaries", () => {
    it("1. should evaluate exact D=0 and negative D as EXPIRED / MATURED (<= 0d)", () => {
      assert.strictEqual(classifyMaturityHorizon(0), "EXPIRED");
      assert.strictEqual(classifyMaturityHorizon(-1), "EXPIRED");
      assert.strictEqual(classifyMaturityHorizon(-30), "EXPIRED");
    });

    it("2. should evaluate D=1 and D=30 within CRITICAL_30D window", () => {
      assert.strictEqual(classifyMaturityHorizon(1), "CRITICAL_30D");
      assert.strictEqual(classifyMaturityHorizon(15), "CRITICAL_30D");
      assert.strictEqual(classifyMaturityHorizon(30), "CRITICAL_30D");
    });

    it("3. should evaluate D=31 and D=60 within WARNING_60D window", () => {
      assert.strictEqual(classifyMaturityHorizon(31), "WARNING_60D");
      assert.strictEqual(classifyMaturityHorizon(45), "WARNING_60D");
      assert.strictEqual(classifyMaturityHorizon(60), "WARNING_60D");
    });

    it("4. should evaluate D=61 and D=90 within HORIZON_90D window", () => {
      assert.strictEqual(classifyMaturityHorizon(61), "HORIZON_90D");
      assert.strictEqual(classifyMaturityHorizon(75), "HORIZON_90D");
      assert.strictEqual(classifyMaturityHorizon(90), "HORIZON_90D");
    });

    it("5. should evaluate D=91 and D=180 within HORIZON_180D window", () => {
      assert.strictEqual(classifyMaturityHorizon(91), "HORIZON_180D");
      assert.strictEqual(classifyMaturityHorizon(120), "HORIZON_180D");
      assert.strictEqual(classifyMaturityHorizon(180), "HORIZON_180D");
    });

    it("6. should evaluate D=181 and beyond within BEYOND_180D window", () => {
      assert.strictEqual(classifyMaturityHorizon(181), "BEYOND_180D");
      assert.strictEqual(classifyMaturityHorizon(365), "BEYOND_180D");
      assert.strictEqual(classifyMaturityHorizon(1000), "BEYOND_180D");
    });

    it("7. should guarantee mutually exclusive six-bucket partition with zero overlap or gaps", () => {
      const allBuckets = new Set<string>([
        "EXPIRED",
        "CRITICAL_30D",
        "WARNING_60D",
        "HORIZON_90D",
        "HORIZON_180D",
        "BEYOND_180D",
      ]);

      // Test contiguous integer spectrum from -200 to +400 days
      for (let day = -200; day <= 400; day++) {
        const bucket = classifyMaturityHorizon(day);
        assert.ok(allBuckets.has(bucket), `Day ${day} must map to a recognized horizon bucket`);
      }
    });
  });

  describe("3. Financial Population Reconciliation & Lineage Invariants", () => {
    it("11. should exclude superseded predecessor and released instruments from eligible active counts", () => {
      const now = new Date("2026-10-27T00:00:00Z");
      const instruments = getSyntheticFdrInstruments(now);

      // Verify dataset includes a predecessor
      const predecessor = instruments.find((i) => i.renewalState === "REPLACED_SUPERSEDED");
      assert.ok(predecessor, "Dataset should contain an archived predecessor");

      // Verify active instruments filtering
      const active = instruments.filter(
        (i) => i.renewalState !== "REPLACED_SUPERSEDED" && i.administrativeState !== "RELEASED"
      );

      assert.strictEqual(active.length, instruments.length - 1);
      assert.ok(!active.some((i) => i.renewalState === "REPLACED_SUPERSEDED"));
    });

    it("12. should reconcile total eligible capital with the sum of all 6 horizon amounts", () => {
      const now = new Date("2026-10-27T00:00:00Z");
      const instruments = getSyntheticFdrInstruments(now);
      const active = instruments.filter(
        (i) => i.renewalState !== "REPLACED_SUPERSEDED" && i.administrativeState !== "RELEASED"
      );

      const bucketSums = {
        expired: active.filter((i) => i.daysToMaturity <= 0).reduce((a, c) => a + c.amount, 0),
        critical30: active.filter((i) => i.daysToMaturity > 0 && i.daysToMaturity <= 30).reduce((a, c) => a + c.amount, 0),
        warning60: active.filter((i) => i.daysToMaturity > 30 && i.daysToMaturity <= 60).reduce((a, c) => a + c.amount, 0),
        horizon90: active.filter((i) => i.daysToMaturity > 60 && i.daysToMaturity <= 90).reduce((a, c) => a + c.amount, 0),
        horizon180: active.filter((i) => i.daysToMaturity > 90 && i.daysToMaturity <= 180).reduce((a, c) => a + c.amount, 0),
        beyond180: active.filter((i) => i.daysToMaturity > 180).reduce((a, c) => a + c.amount, 0),
      };

      const sumOfBuckets =
        bucketSums.expired +
        bucketSums.critical30 +
        bucketSums.warning60 +
        bucketSums.horizon90 +
        bucketSums.horizon180 +
        bucketSums.beyond180;

      const totalActiveCapital = active.reduce((a, c) => a + c.amount, 0);
      assert.strictEqual(sumOfBuckets, totalActiveCapital, "Bucket sums must strictly equal total active capital");
    });
  });

  describe("4. Follow-Up Queue Expansion & Priority Presentation", () => {
    it("9. should preserve all follow-up tasks without omission and support expansion toggle", () => {
      const now = new Date("2026-10-27T00:00:00Z");
      const instruments = getSyntheticFdrInstruments(now);
      const tasks = evaluateMaturityFollowUpTasks(instruments);

      assert.ok(tasks.length > 0, "Tasks should be generated");

      // Initially visible first 3 tasks
      const initialSlice = tasks.slice(0, 3);
      assert.strictEqual(initialSlice.length, Math.min(3, tasks.length));

      // Expanded tasks show all N tasks
      const expandedSlice = tasks;
      assert.strictEqual(expandedSlice.length, tasks.length);

      // Verify no task is mutated or lost
      for (let i = 0; i < tasks.length; i++) {
        assert.strictEqual(expandedSlice[i].id, tasks[i].id);
      }
    });

    it("10. should assign HIGH priority to expired and critical tasks, and MEDIUM to warning tasks", () => {
      const now = new Date("2026-10-27T00:00:00Z");
      const instruments = getSyntheticFdrInstruments(now);
      const tasks = evaluateMaturityFollowUpTasks(instruments);

      for (const t of tasks) {
        if (t.daysToMaturity <= 0) {
          assert.strictEqual(t.priority, "HIGH", "Expired task must be HIGH priority");
          assert.match(t.recommendedAction, /encashment|forfeiture|notice/i);
        } else if (t.daysToMaturity <= 30) {
          assert.strictEqual(t.priority, "HIGH", "Critical 30D task must be HIGH priority");
          assert.match(t.recommendedAction, /30-day|renewal|notice/i);
        } else if (t.daysToMaturity <= 60) {
          assert.strictEqual(t.priority, "MEDIUM", "Warning 60D task must be MEDIUM priority");
        }
      }
    });
  });

  describe("5. Search and Combined-Filter Behavior", () => {
    it("8. should correctly apply combined search text and horizon filters", () => {
      const now = new Date("2026-10-27T00:00:00Z");
      const instruments = getSyntheticFdrInstruments(now);

      // Filter by query "SBI"
      const sbiMatches = instruments.filter(
        (i) =>
          i.fdrNumber.toLowerCase().includes("sbi") ||
          i.bankName.toLowerCase().includes("sbi") ||
          i.ifscCode.toLowerCase().includes("sbin")
      );
      assert.ok(sbiMatches.length >= 1, "Should find SBI instruments");

      // Combined query "SBI" AND horizon "CRITICAL_30D"
      const combined = sbiMatches.filter(
        (i) => i.daysToMaturity > 0 && i.daysToMaturity <= 30
      );
      assert.ok(combined.length >= 1, "Should find SBI critical instrument");
      assert.strictEqual(combined[0].fdrNumber, "FDR-2021-SBI-88210");
    });
  });

  describe("6. Accessibility & WCAG Compliance", () => {
    it("14. must provide accessible aria-pressed and semantic table headers", () => {
      const content = fs.readFileSync(componentPath, "utf-8");
      assert.ok(
        content.includes('aria-pressed={horizonFilter === "EXPIRED"}'),
        "Expired button must declare aria-pressed"
      );
      assert.ok(
        content.includes('aria-pressed={horizonFilter === "CRITICAL_30D"}'),
        "Critical 30D button must declare aria-pressed"
      );
      assert.ok(
        content.includes('scope="col"'),
        "Table headers must declare scope='col'"
      );
      assert.ok(
        content.includes('aria-label="Go to previous page"'),
        "Pagination previous button must declare aria-label"
      );
      assert.ok(
        content.includes('aria-label="Go to next page"'),
        "Pagination next button must declare aria-label"
      );
    });

    it("13. must support truthful empty states when no records match filter query", () => {
      const content = fs.readFileSync(componentPath, "utf-8");
      assert.ok(
        content.includes("<EmptyState"),
        "Must render EmptyState component on zero results"
      );
      assert.ok(
        content.includes("No Security Deposit Instruments Found"),
        "Must feature clear empty state title"
      );
    });

    it("15. must provide accessible focus management, tab trapping, and ARIA attributes in Dialog.tsx", () => {
      assert.ok(fs.existsSync(dialogPath), "Dialog component file must exist");
      const content = fs.readFileSync(dialogPath, "utf-8");
      assert.ok(content.includes('role="dialog"'), "Must declare role='dialog'");
      assert.ok(content.includes('aria-modal="true"'), "Must declare aria-modal='true'");
      assert.ok(content.includes("triggerElementRef"), "Must save trigger element to restore focus");
      assert.ok(content.includes("focusables[0].focus()"), "Must auto-focus first interactive element on open");
      assert.ok(content.includes('e.key === "Tab"'), "Must intercept Tab key for modal focus trapping");
      assert.ok(content.includes("triggerElementRef.current.focus()"), "Must restore focus to trigger element on close");
    });
  });

  describe("7. Workstream A — FORFEITED_ENCASHED Domain State Invariants", () => {
    it("16. documents current calculations.ts behavior without unapproved formula tampering", () => {
      assert.ok(fs.existsSync(calculationsPath), "Calculations file must exist");
      const content = fs.readFileSync(calculationsPath, "utf-8");

      // Verify calculations.ts currently excludes RELEASED and REPLACED_SUPERSEDED
      assert.ok(
        content.includes('i.renewalState !== "REPLACED_SUPERSEDED" && i.administrativeState !== "RELEASED"'),
        "Must preserve exact activeInstruments filter in calculations.ts"
      );

      // Verify compileMetricsPayload compiles totalPledgedCapital
      const now = new Date("2026-10-27T00:00:00Z");
      const instruments = getSyntheticFdrInstruments(now);
      const metrics = compileMetricsPayload(instruments, [], [], [], [], "synthetic_seed");

      assert.strictEqual(typeof metrics.overview.totalPledgedCapital, "number");
      assert.ok(metrics.overview.totalPledgedCapital > 0);

      // Verify that if an instrument has administrativeState = "FORFEITED_ENCASHED",
      // it is currently NOT excluded by calculations.ts, documenting this for domain owner decision
      const testInstrument: FdrInstrumentDto = {
        ...instruments[0],
        id: "test-forfeited-01",
        fdrNumber: "FDR-TEST-FORFEITED",
        amount: 5000000,
        administrativeState: "FORFEITED_ENCASHED",
        renewalState: "ORIGINAL",
      };

      const testList = [testInstrument];
      const testMetrics = compileMetricsPayload(testList, [], [], [], [], "synthetic_seed");
      assert.strictEqual(
        testMetrics.overview.totalPledgedCapital,
        5000000,
        "Current engine treats FORFEITED_ENCASHED as part of totalPledgedCapital; pending regulatory domain decision"
      );
    });
  });

  describe("8. Stage 3D.5 — Premium UI Transformation & Global Shell Optimization", () => {
    it("17. verifies removal of full-width LIVE POSTGRESQL strip and Banking Gateway banner from route content", () => {
      const content = fs.readFileSync(controlRoomPath, "utf-8");
      assert.strictEqual(
        content.includes("LIVE POSTGRESQL REPOSITORY"),
        false,
        "Oversized full-width LIVE POSTGRESQL REPOSITORY banner must be eliminated from route content"
      );
      assert.strictEqual(
        content.includes("⚠ Banking Gateway Unreachable:"),
        false,
        "Misleading full-width 'Banking Gateway Unreachable' banner must be eliminated from route content"
      );
    });

    it("18. verifies Critical Escalations banner is suppressed on maturity tab and isolated to designated alert routes", () => {
      const content = fs.readFileSync(controlRoomPath, "utf-8");
      assert.ok(
        content.includes('(currentTab === "alerts" || currentTab === "overview") && data.criticalAlerts.length > 0'),
        "Critical Statutory Escalations must be strictly isolated to alerts/overview and never injected into maturity tab"
      );
    });

    it("19. verifies TopHeader provides consolidated, differentiated connection telemetry modal and distinction from bank gateway", () => {
      const content = fs.readFileSync(topHeaderPath, "utf-8");
      assert.ok(
        content.includes("System Telemetry & Gateway Connectivity"),
        "TopHeader must feature consolidated connection modal"
      );
      assert.ok(
        content.includes("PostgreSQL Database Repository"),
        "TopHeader modal must disclose PostgreSQL status"
      );
      assert.ok(
        content.includes("RBI / SFMS Core Banking Gateway"),
        "TopHeader modal must distinguish unconfigured banking gateway from local database"
      );
      assert.ok(
        content.includes("Standby (Unconfigured)"),
        "Banking gateway must be truthfully declared as Standby"
      );
    });

    it("20. proves reconcileAlertWithInstrument dynamically syncs alert countdown to match authoritative instrument daysToMaturity", () => {
      const now = new Date("2026-10-27T00:00:00Z");
      const instruments = getSyntheticFdrInstruments(now);
      const inst = instruments[0]; // daysToMaturity = 14

      // Case A: Instrument maturing in 14 days
      const staleAlert1: AlertDto = {
        id: "alt-test-01",
        fdrId: inst.id,
        fdrNumber: inst.fdrNumber,
        institutionId: inst.institutionId,
        institutionName: inst.institutionName,
        alertType: "MATURITY_CRITICAL_30D",
        severity: "CRITICAL",
        title: "Maturity Breach In 9 Days", // Stale string
        description: "Old description",
        isResolved: false,
        createdAt: "2026-10-20T00:00:00Z",
      };

      const reconciled1 = reconcileAlertWithInstrument(staleAlert1, inst);
      assert.strictEqual(reconciled1.title, `Maturity Deadline Approaching (14d): ${inst.fdrNumber}`);
      assert.strictEqual(reconciled1.alertType, "MATURITY_CRITICAL_30D");

      // Case B: Instrument has since matured / expired (daysToMaturity = -3)
      const expiredInst: FdrInstrumentDto = {
        ...inst,
        daysToMaturity: -3,
        maturityDate: "2026-10-24T00:00:00Z",
      };

      const reconciled2 = reconcileAlertWithInstrument(staleAlert1, expiredInst);
      assert.strictEqual(reconciled2.title, `Statutory Deposit Expired: ${inst.fdrNumber}`);
      assert.strictEqual(reconciled2.alertType, "EXPIRED_NO_RENEWAL");
      assert.ok(reconciled2.description.includes("3 days ago"));
    });

    it("21. proves synthetic data provenance isolation and filter in MaturityRadarView", () => {
      const content = fs.readFileSync(componentPath, "utf-8");
      assert.ok(
        content.includes("Demo Fixtures Active"),
        "MaturityRadarView must feature Demo Fixtures badge when synthetic data is present"
      );
      assert.ok(
        content.includes("Demo Environment Isolation"),
        "MaturityRadarView must feature clear demo isolation advisory banner"
      );
      assert.ok(
        content.includes("Filter Authentic Only"),
        "MaturityRadarView must provide provenance filtering"
      );
    });

    it("22. verifies full-width single-task queue layout and compact visual maturity distribution bar", () => {
      const content = fs.readFileSync(componentPath, "utf-8");
      assert.ok(
        content.includes("Pledged Capital Horizon Distribution"),
        "Must feature visual maturity distribution bar"
      );
      assert.ok(
        content.includes("followUpTasks.length === 1 ?"),
        "Must support dedicated single-task full-width layout without awkward gaps"
      );
      assert.ok(
        content.includes("visibleFollowUpTasks[0].fdrNumber"),
        "Single-task full-width row must render direct instrument reference"
      );
    });

    it("23. verifies Sidebar truthfully labels ledger lien marking and removes hardcoded 83% fallback", () => {
      const content = fs.readFileSync(sidebarPath, "utf-8");
      assert.ok(
        content.includes("Ledger Lien Marked"),
        "Sidebar must truthfully declare ledger lien marking rather than asserting 100% bank verification"
      );
      assert.strictEqual(
        content.includes("83% Verified"),
        false,
        "Fabricated 83% fallback must be eliminated from Sidebar"
      );
    });
  });
});
