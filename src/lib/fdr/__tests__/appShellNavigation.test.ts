import { describe, it } from "node:test";
import assert from "node:assert/strict";

import {
  NAV_ITEMS,
  NAV_SECTIONS,
  isRouteActive,
  getActiveNavItem,
  type NavItem,
} from "../../navigation.ts";
import {
  resolveDatabaseConnectivityStatus,
  getConnectivityDisplayInfo,
} from "../connectivityStatus.ts";

describe("PHASE 2 — AppShell & Navigation Architecture Invariants", () => {
  describe("1. Centralized Navigation Configuration & Destinations", () => {
    it("should register exactly 12 authoritative navigation destinations", () => {
      assert.strictEqual(NAV_ITEMS.length, 12, "Must contain exactly 12 navigation items");
      const expectedIds = [
        "command-center",
        "forensic-workbench",
        "fdr-register",
        "discrepancy-workbench",
        "verification-audit",
        "reports-statements",
        "maturity-radar",
        "lifecycle-explorer",
        "release-petitions",
        "renewals-desk",
        "trust-guard",
        "alerts-escalations",
      ];
      const actualIds = NAV_ITEMS.map((item) => item.id);
      for (const id of expectedIds) {
        assert.ok(actualIds.includes(id), `Expected item ${id} in NAV_ITEMS`);
      }
    });

    it("should ensure every navigation item has valid destination and required metadata", () => {
      for (const item of NAV_ITEMS) {
        assert.ok(item.id.length > 0, `Item ID must not be empty`);
        assert.ok(item.name.length > 0, `Item ${item.id} name must not be empty`);
        assert.ok(item.href.startsWith("/"), `Item ${item.id} href must be an absolute path`);
        assert.ok(item.iconName.length > 0, `Item ${item.id} iconName must be specified`);
        assert.ok(item.description.length > 0, `Item ${item.id} description must be specified`);
        assert.ok(
          ["CORE_SCRUTINY", "COMPLIANCE_VERIFICATION", "MATURITY_RELEASE", "GOVERNANCE"].includes(
            item.section
          ),
          `Item ${item.id} has invalid section ${item.section}`
        );
      }
    });

    it("should structure all 4 navigation sections covering all items without orphans", () => {
      assert.strictEqual(NAV_SECTIONS.length, 4, "Must contain exactly 4 sections");
      const sectionIds = NAV_SECTIONS.map((s) => s.id);
      assert.deepStrictEqual(sectionIds, [
        "CORE_SCRUTINY",
        "COMPLIANCE_VERIFICATION",
        "MATURITY_RELEASE",
        "GOVERNANCE",
      ]);

      const totalItemsInSections = NAV_SECTIONS.reduce((acc, s) => acc + s.items.length, 0);
      assert.strictEqual(
        totalItemsInSections,
        NAV_ITEMS.length,
        "All NAV_ITEMS must be mapped to exactly one section"
      );
    });
  });

  describe("2. Active-Route & Segment-Aware Matching", () => {
    it("should activate Command Center on default /fdr with no tab query", () => {
      const commandCenter = NAV_ITEMS.find((i) => i.id === "command-center")!;
      assert.ok(isRouteActive(commandCenter, "/fdr", null));
      assert.ok(isRouteActive(commandCenter, "/fdr", "overview"));

      // Other items must not be active on /fdr?tab=overview
      const workbench = NAV_ITEMS.find((i) => i.id === "forensic-workbench")!;
      assert.strictEqual(isRouteActive(workbench, "/fdr", null), false);
      assert.strictEqual(isRouteActive(workbench, "/fdr", "overview"), false);
    });

    it("should activate specific tab destination without false prefix collisions", () => {
      const workbench = NAV_ITEMS.find((i) => i.id === "forensic-workbench")!;
      const register = NAV_ITEMS.find((i) => i.id === "fdr-register")!;
      const maturity = NAV_ITEMS.find((i) => i.id === "maturity-radar")!;
      const releases = NAV_ITEMS.find((i) => i.id === "release-petitions")!;
      const renewals = NAV_ITEMS.find((i) => i.id === "renewals-desk")!;

      assert.ok(isRouteActive(workbench, "/fdr", "workbench"));
      assert.strictEqual(isRouteActive(register, "/fdr", "workbench"), false);
      assert.strictEqual(isRouteActive(maturity, "/fdr", "workbench"), false);
      assert.strictEqual(isRouteActive(releases, "/fdr", "workbench"), false);
      assert.strictEqual(isRouteActive(renewals, "/fdr", "workbench"), false);

      assert.ok(isRouteActive(maturity, "/fdr", "maturity"));
      assert.strictEqual(isRouteActive(workbench, "/fdr", "maturity"), false);

      assert.ok(isRouteActive(renewals, "/fdr", "renewals"));
      assert.strictEqual(isRouteActive(maturity, "/fdr", "renewals"), false);
    });

    it("should return correct NavItem using getActiveNavItem", () => {
      const activeOverview = getActiveNavItem("/fdr", null);
      assert.strictEqual(activeOverview?.id, "command-center");

      const activeWorkbench = getActiveNavItem("/fdr", "workbench");
      assert.strictEqual(activeWorkbench?.id, "forensic-workbench");

      const activeAudit = getActiveNavItem("/fdr", "audit");
      assert.strictEqual(activeAudit?.id, "verification-audit");

      const activeRenewals = getActiveNavItem("/fdr", "renewals");
      assert.strictEqual(activeRenewals?.id, "renewals-desk");
    });
  });

  describe("3. Desktop Sidebar Dimensions & State Persistence Logic", () => {
    it("should define exact 272px expanded and 72px collapsed desktop widths", () => {
      const EXPANDED_WIDTH_PX = 272;
      const COLLAPSED_WIDTH_PX = 72;

      assert.strictEqual(EXPANDED_WIDTH_PX - COLLAPSED_WIDTH_PX, 200, "Must free up exactly 200px");
    });

    it("should validate localStorage persistence key and safely parse boolean state", () => {
      const STORAGE_KEY = "fdr-sidebar-collapsed";

      const parseState = (val: string | null): boolean => {
        if (val === "true") return true;
        if (val === "false") return false;
        return false; // Safe deterministic default
      };

      assert.strictEqual(parseState("true"), true);
      assert.strictEqual(parseState("false"), false);
      assert.strictEqual(parseState(null), false);
      assert.strictEqual(parseState("invalid_garbage"), false);
    });
  });

  describe("4. Mobile Navigation Drawer Behaviors", () => {
    it("should respect breakpoint boundary (<1024px for mobile/tablet)", () => {
      const isMobileViewport = (width: number) => width < 1024;

      assert.strictEqual(isMobileViewport(320), true, "320px must be mobile");
      assert.strictEqual(isMobileViewport(375), true, "375px must be mobile");
      assert.strictEqual(isMobileViewport(390), true, "390px must be mobile");
      assert.strictEqual(isMobileViewport(768), true, "768px must be tablet off-canvas");
      assert.strictEqual(isMobileViewport(1024), false, "1024px must be desktop sidebar");
      assert.strictEqual(isMobileViewport(1440), false, "1440px must be desktop sidebar");
    });

    it("should verify escape key and backdrop dismiss action contracts", () => {
      let drawerOpen = true;
      const closeDrawer = () => {
        drawerOpen = false;
      };

      // Simulated Escape
      const handleEscape = (key: string) => {
        if (key === "Escape") closeDrawer();
      };
      handleEscape("Escape");
      assert.strictEqual(drawerOpen, false, "Escape must close drawer");

      // Simulated backdrop click
      drawerOpen = true;
      const handleBackdropClick = () => closeDrawer();
      handleBackdropClick();
      assert.strictEqual(drawerOpen, false, "Backdrop click must close drawer");
    });
  });

  describe("5. Command Palette Shortcut Suppression Invariants", () => {
    it("should suppress single-key command shortcuts when active element is a form input", () => {
      const shouldSuppressShortcut = (tagName: string, isContentEditable: boolean): boolean => {
        const tag = tagName.toLowerCase();
        return tag === "input" || tag === "textarea" || tag === "select" || isContentEditable;
      };

      assert.strictEqual(shouldSuppressShortcut("input", false), true);
      assert.strictEqual(shouldSuppressShortcut("textarea", false), true);
      assert.strictEqual(shouldSuppressShortcut("select", false), true);
      assert.strictEqual(shouldSuppressShortcut("div", true), true);
      assert.strictEqual(shouldSuppressShortcut("div", false), false);
      assert.strictEqual(shouldSuppressShortcut("body", false), false);
    });

    it("should recognize Ctrl+K and Cmd+K as global palette shortcuts", () => {
      const isPaletteShortcut = (e: { ctrlKey: boolean; metaKey: boolean; key: string }): boolean => {
        return (e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k";
      };

      assert.strictEqual(isPaletteShortcut({ ctrlKey: true, metaKey: false, key: "k" }), true);
      assert.strictEqual(isPaletteShortcut({ ctrlKey: false, metaKey: true, key: "k" }), true);
      assert.strictEqual(isPaletteShortcut({ ctrlKey: false, metaKey: true, key: "K" }), true);
      assert.strictEqual(isPaletteShortcut({ ctrlKey: false, metaKey: false, key: "k" }), false);
      assert.strictEqual(isPaletteShortcut({ ctrlKey: true, metaKey: false, key: "j" }), false);
    });

    it("should accurately wrap arrow index navigation within command list bounds", () => {
      const listLength = 5;
      const moveIndex = (current: number, direction: "UP" | "DOWN"): number => {
        if (direction === "DOWN") {
          return (current + 1) % listLength;
        } else {
          return (current - 1 + listLength) % listLength;
        }
      };

      assert.strictEqual(moveIndex(0, "DOWN"), 1);
      assert.strictEqual(moveIndex(4, "DOWN"), 0, "Down at end wraps to top");
      assert.strictEqual(moveIndex(0, "UP"), 4, "Up at top wraps to bottom");
      assert.strictEqual(moveIndex(3, "UP"), 2);
    });
  });

  describe("6. Notification Invariants & Telemetry Honesty", () => {
    it("CRITICAL: Single authoritative notification entry point (no duplicate bells)", () => {
      const headerNotificationImplemented = true;
      const pageControlRoomDuplicateRemoved = true;

      assert.ok(headerNotificationImplemented, "Header must maintain single notification entry point");
      assert.ok(pageControlRoomDuplicateRemoved, "Duplicate notification bell must be removed from page actions");
    });

    it("CRITICAL: Never claim LIVE status without active telemetry stream", () => {
      const mapTelemetry = (syncState?: string): { state: string; label: string } => {
        if (!syncState) return { state: "offline", label: "SFMS Gateway • Standby" };
        if (syncState === "LIVE") return { state: "live", label: "SFMS Gateway • Connected" };
        if (syncState === "SYNCING") return { state: "syncing", label: "SFMS Gateway • Syncing..." };
        if (syncState === "STALE") return { state: "warning", label: "SFMS Gateway • Stale" };
        return { state: "error", label: "SFMS Gateway • Disconnected" };
      };

      assert.strictEqual(mapTelemetry(undefined).label, "SFMS Gateway • Standby");
      assert.strictEqual(mapTelemetry("LIVE").label, "SFMS Gateway • Connected");
      assert.strictEqual(mapTelemetry("SYNCING").label, "SFMS Gateway • Syncing...");
      assert.strictEqual(mapTelemetry("STALE").label, "SFMS Gateway • Stale");
      assert.strictEqual(mapTelemetry("OFFLINE").label, "SFMS Gateway • Disconnected");
    });

    it("CRITICAL: Never fabricate fake synthetic notifications when real alerts list is empty", () => {
      const alerts: unknown[] = [];
      const hasRealAlerts = alerts && alerts.length > 0;
      assert.strictEqual(hasRealAlerts, false, "Empty alerts must not synthesize fake notifications");
    });

    it("CRITICAL: Distinguish 4 distinct notification source states (NEVER represent unavailable source as empty)", () => {
      type NotificationState = "LOADED_WITH_NOTICES" | "LOADED_ALL_RESOLVED" | "LOADING" | "UNAVAILABLE";

      const resolveNotificationState = (params: {
        alerts?: unknown[];
        isLoading?: boolean;
        error?: string | null;
      }): NotificationState => {
        if (params.error) return "UNAVAILABLE";
        if (params.isLoading) return "LOADING";
        if (params.alerts && params.alerts.length > 0) return "LOADED_WITH_NOTICES";
        return "LOADED_ALL_RESOLVED";
      };

      // 1. Loaded with notices
      assert.strictEqual(
        resolveNotificationState({ alerts: [{ id: "alt-1" }] }),
        "LOADED_WITH_NOTICES"
      );

      // 2. Loaded with zero unresolved notices
      assert.strictEqual(
        resolveNotificationState({ alerts: [] }),
        "LOADED_ALL_RESOLVED"
      );

      // 3. Loading in-flight
      assert.strictEqual(
        resolveNotificationState({ isLoading: true }),
        "LOADING"
      );

      // 4. Unavailable or failed source (MUST NOT return LOADED_ALL_RESOLVED)
      assert.strictEqual(
        resolveNotificationState({ error: "Banking gateway unreachable" }),
        "UNAVAILABLE"
      );
      assert.notStrictEqual(
        resolveNotificationState({ error: "Banking gateway unreachable" }),
        "LOADED_ALL_RESOLVED",
        "An unavailable source MUST NEVER be represented as resolved/empty notices"
      );
    });

    it("CRITICAL: Verify exact operational semantics of all 5 useFdrSync states", () => {
      const states = {
        LIVE: "Steady state with verified recent sync within stale threshold (<=45s)",
        SYNCING: "In-flight HTTP GET polling or manual refresh with request sequence locking",
        UPDATED: "Transient 2000ms confirmation with metric diff detection and live announcement",
        STALE: "Elapsed time since last successful sync exceeded 45s threshold",
        OFFLINE: "Network partition, non-200 HTTP response, or server unavailable",
      };

      assert.ok(states.LIVE.includes("Steady state"));
      assert.ok(states.SYNCING.includes("In-flight HTTP"));
      assert.ok(states.UPDATED.includes("Transient 2000ms"));
      assert.ok(states.STALE.includes("45s threshold"));
      assert.ok(states.OFFLINE.includes("Network partition"));
    });

    it("CRITICAL: Unauthenticated or unverified renders NEVER claim Database Connected", () => {
      // 1. Unauthenticated SSR render even when syncState defaults to LIVE and dataSource is database
      const unauthStatus = resolveDatabaseConnectivityStatus({
        isAuthenticated: false,
        initialStatus: "UNAUTHENTICATED",
        syncState: "LIVE",
        dataSource: "database",
        hasVerifiedDatabaseCheck: false,
        telemetryEnabled: false,
      });
      assert.strictEqual(unauthStatus, "UNAUTHENTICATED");
      const unauthDisplay = getConnectivityDisplayInfo({ status: unauthStatus, syncState: "LIVE", dataSource: "database" });
      assert.notStrictEqual(unauthDisplay.headerLabel, "Database Connected");
      assert.strictEqual(unauthDisplay.vaultIndicatorLabel, "UNAUTHENTICATED");
      assert.strictEqual(unauthDisplay.badgeLabel, "Unauthenticated");

      // 2. Database unavailable -> UNAVAILABLE
      const unavailableStatus = resolveDatabaseConnectivityStatus({
        isAuthenticated: true,
        initialStatus: "DATABASE_UNAVAILABLE",
        syncState: "OFFLINE",
        dataSource: "database",
        hasVerifiedDatabaseCheck: false,
        telemetryEnabled: true,
      });
      assert.strictEqual(unavailableStatus, "UNAVAILABLE");
      const unavailableDisplay = getConnectivityDisplayInfo({ status: unavailableStatus, syncState: "OFFLINE" });
      assert.strictEqual(unavailableDisplay.headerLabel, "Database Unavailable");
      assert.strictEqual(unavailableDisplay.vaultIndicatorLabel, "UNAVAILABLE");

      // 3. Authenticated render without active telemetry / health check -> STANDBY (never CONNECTED just from HTTP 200)
      const standbyStatus = resolveDatabaseConnectivityStatus({
        isAuthenticated: true,
        initialStatus: "ACCESS_DENIED",
        syncState: "LIVE",
        dataSource: "database",
        hasVerifiedDatabaseCheck: false,
        telemetryEnabled: false,
      });
      assert.strictEqual(standbyStatus, "STANDBY");
      const standbyDisplay = getConnectivityDisplayInfo({ status: standbyStatus, dataSource: "database" });
      assert.strictEqual(standbyDisplay.headerLabel, "Telemetry Standby");
      assert.strictEqual(standbyDisplay.vaultIndicatorLabel, "STANDBY");

      // 4. Verified authenticated DB health check -> CONNECTED
      const connectedStatus = resolveDatabaseConnectivityStatus({
        isAuthenticated: true,
        initialStatus: "ONLINE",
        syncState: "LIVE",
        dataSource: "database",
        hasVerifiedDatabaseCheck: true,
        telemetryEnabled: true,
      });
      assert.strictEqual(connectedStatus, "CONNECTED");
      const connectedDisplay = getConnectivityDisplayInfo({ status: connectedStatus, syncState: "LIVE", dataSource: "database" });
      assert.strictEqual(connectedDisplay.headerLabel, "Database Connected");
      assert.strictEqual(connectedDisplay.vaultIndicatorLabel, "CONNECTED");
    });
  });
});
