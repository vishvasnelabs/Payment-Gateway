import { describe, it, expect } from "vitest";
import {
  evaluateUpiRouting,
  type UpiProviderRoute,
  type UpiRouteCandidate,
  type UpiRoutingPolicy,
  type UpiVpaRoute,
} from "../src/upi_routing.js";

/**
 * Shadow-mode Intelligent UPI Routing core.
 *
 * These tests lock the approved defaults: expected net × verified success, 30 decided sample,
 * direct fee zero, declared provider fees only, health gates, merchant-priority cold-start,
 * manual selection, and pure/no-side-effect behavior. No live route imports this module yet.
 */

const vpa = (over: Partial<UpiVpaRoute> = {}): UpiVpaRoute => ({
  kind: "upi_vpa",
  routeKey: "upi_vpa:v1",
  vpaId: "v1",
  permissionActive: true,
  active: true,
  accepting: true,
  evidenceRef: "statement-match-1",
  outcome: { succeeded: 96, failed: 4 },
  ...over,
});

const provider = (over: Partial<UpiProviderRoute> = {}): UpiProviderRoute => ({
  kind: "provider",
  routeKey: "provider:razorpay",
  provider: "razorpay",
  connected: true,
  permissionActive: true,
  capabilitySupported: true,
  health: "healthy",
  fee: { rateBps: 200, fixedPaise: 0 },
  outcome: { succeeded: 95, failed: 5 },
  ...over,
});

const auto = (over: Partial<UpiRoutingPolicy> = {}): UpiRoutingPolicy => ({
  mode: "auto_balanced",
  minimumSample: 30,
  ...over,
});

describe("UPI routing — Auto Balanced profitability and success", () => {
  it("prefers direct UPI when its verified success rate beats the provider even at zero fee", () => {
    const direct = vpa({ outcome: { succeeded: 96, failed: 4 } }); // 96% × 100000 = 96000
    const gateway = provider({ outcome: { succeeded: 90, failed: 10 } }); // fee 2000 → 98000 × 90% = 88200
    const decision = evaluateUpiRouting({ amountMinor: 100_000, routes: [gateway, direct], policy: auto() });

    expect(decision.shadow).toBe(true);
    expect(decision.chosen?.routeKey).toBe("upi_vpa:v1");
    expect(decision.chosen?.estimatedFeeMinor).toBe(0);
    expect(decision.chosen?.expectedNetMinor).toBe(100_000);
    expect(decision.chosen?.expectedValue).toBe(96_000);
    expect(decision.selectionReason).toBe("auto_balanced");
    expect(decision.coldStart).toBe(false);
    expect(decision.explanation).toMatch(/expected net/i);
    expect(decision.evaluations.find((e) => e.routeKey === "provider:razorpay")?.selected).toBe(false);
  });

  it("prefers a provider when higher verified success outweighs its declared fee", () => {
    const direct = vpa({ outcome: { succeeded: 80, failed: 20 } }); // 80000
    const gateway = provider({ outcome: { succeeded: 99, failed: 1 } }); // fee 2000 → 98000 × 99% = 97020
    const decision = evaluateUpiRouting({ amountMinor: 100_000, routes: [direct, gateway], policy: auto() });

    expect(decision.chosen?.routeKey).toBe("provider:razorpay");
    expect(decision.chosen?.estimatedFeeMinor).toBe(2000);
    expect(decision.chosen?.expectedNetMinor).toBe(98_000);
    expect(decision.chosen?.expectedValue).toBe(97_020);
    expect(decision.coldStart).toBe(false);
  });

  it("uses declared provider fee with percentage + fixed paise and keeps direct fee zero", () => {
    const direct = vpa({ outcome: { succeeded: 30, failed: 0 } });
    const gateway = provider({
      fee: { rateBps: 150, fixedPaise: 200 },
      outcome: { succeeded: 50, failed: 0 },
    });
    const decision = evaluateUpiRouting({ amountMinor: 50_000, routes: [direct, gateway], policy: auto() });
    const directEval = decision.evaluations.find((e) => e.routeKey === "upi_vpa:v1")!;
    const gatewayEval = decision.evaluations.find((e) => e.routeKey === "provider:razorpay")!;

    expect(directEval.estimatedFeeMinor).toBe(0);
    expect(directEval.expectedNetMinor).toBe(50_000);
    expect(gatewayEval.estimatedFeeMinor).toBe(950); // 50000 × 150/10000 + 200
    expect(gatewayEval.expectedNetMinor).toBe(49_050);
    // Both routes are 100% successful, so the zero-fee direct route wins on net value.
    expect(decision.chosen?.routeKey).toBe("upi_vpa:v1");
  });

  it("is deterministic on a complete tie (expected value, success, fee, sample)", () => {
    const a = provider({ routeKey: "provider:a", provider: "a" });
    const b = provider({ routeKey: "provider:b", provider: "b" });
    const decision = evaluateUpiRouting({ amountMinor: 100_000, routes: [b, a], policy: auto() });
    expect(decision.chosen?.routeKey).toBe("provider:a");
    expect(decision.evaluations.filter((e) => e.selected)).toHaveLength(1);
  });
});

describe("UPI routing — eligibility, fee and health gates", () => {
  it("excludes every ineligible VPA and provider route with explicit reasons", () => {
    const routes: UpiRouteCandidate[] = [
      vpa({ routeKey: "upi_vpa:inactive", vpaId: "inactive", active: false }),
      vpa({ routeKey: "upi_vpa:noev", vpaId: "noev", evidenceRef: "  " }),
      vpa({ routeKey: "upi_vpa:paused", vpaId: "paused", accepting: false }),
      vpa({ routeKey: "upi_vpa:limit", vpaId: "limit", dailyLimitMinor: 10_000, usedTodayMinor: 9_500 }),
      vpa({ routeKey: "upi_vpa:noperm", vpaId: "noperm", permissionActive: false }),
      vpa({ routeKey: "upi_vpa:disabled", vpaId: "disabled", enabled: false }),
      provider({ routeKey: "provider:off", provider: "off", connected: false }),
      provider({ routeKey: "provider:noperm", provider: "noperm", permissionActive: false }),
      provider({ routeKey: "provider:nocap", provider: "nocap", capabilitySupported: false }),
      provider({ routeKey: "provider:nofee", provider: "nofee", fee: null }),
      provider({ routeKey: "provider:down", provider: "down", health: "unavailable" }),
      provider({ routeKey: "provider:degraded", provider: "degraded", health: "degraded" }),
      provider({ routeKey: "provider:disabled", provider: "disabled", enabled: false }),
    ];
    const decision = evaluateUpiRouting({ amountMinor: 1000, routes, policy: auto() });
    expect(decision.chosen).toBeNull();
    expect(decision.selectionReason).toBe("no_eligible_route");
    const reasons = Object.fromEntries(decision.evaluations.map((e) => [e.routeKey, e.excludedReasons]));
    expect(reasons["upi_vpa:inactive"]).toContain("vpa_inactive");
    expect(reasons["upi_vpa:noev"]).toContain("vpa_evidence_missing");
    expect(reasons["upi_vpa:paused"]).toContain("vpa_not_accepting");
    expect(reasons["upi_vpa:limit"]).toContain("vpa_daily_limit_exceeded");
    expect(reasons["upi_vpa:noperm"]).toContain("permission_inactive");
    expect(reasons["upi_vpa:disabled"]).toContain("route_disabled");
    expect(reasons["provider:off"]).toContain("provider_not_connected");
    expect(reasons["provider:noperm"]).toContain("permission_inactive");
    expect(reasons["provider:nocap"]).toContain("upi_collect_unsupported");
    expect(reasons["provider:nofee"]).toContain("fee_not_configured");
    expect(reasons["provider:down"]).toContain("health_unavailable");
    expect(reasons["provider:degraded"]).toContain("health_degraded");
    expect(reasons["provider:disabled"]).toContain("route_disabled");
  });

  it("allows degraded health only with allowDegraded and treats it as unproven", () => {
    const healthy = provider({ routeKey: "provider:healthy", provider: "healthy", outcome: { succeeded: 60, failed: 40 } });
    const degraded = provider({ routeKey: "provider:degraded", provider: "degraded", health: "degraded", outcome: { succeeded: 100, failed: 0 } });
    const defaultDecision = evaluateUpiRouting({ amountMinor: 100_000, routes: [healthy, degraded], policy: auto() });
    expect(defaultDecision.evaluations.find((e) => e.routeKey === "provider:degraded")?.eligible).toBe(false);
    expect(defaultDecision.chosen?.routeKey).toBe("provider:healthy");

    const allowed = evaluateUpiRouting({ amountMinor: 100_000, routes: [healthy, degraded], policy: auto({ allowDegraded: true }) });
    expect(allowed.evaluations.find((e) => e.routeKey === "provider:degraded")?.eligible).toBe(true);
    // Even with 100% history, degraded is not "proven healthy" — the healthy proven route wins.
    expect(allowed.chosen?.routeKey).toBe("provider:healthy");
  });

  it("does not treat unknown health as proven healthy over a healthy route", () => {
    const healthy = provider({ routeKey: "provider:healthy", provider: "healthy", outcome: { succeeded: 60, failed: 40 } });
    const unknown = provider({ routeKey: "provider:unknown", provider: "unknown", health: "unknown", outcome: { succeeded: 100, failed: 0 } });
    const decision = evaluateUpiRouting({ amountMinor: 100_000, routes: [unknown, healthy], policy: auto() });
    expect(decision.chosen?.routeKey).toBe("provider:healthy");
  });

  it("excludes a provider with no declared fee instead of assuming zero", () => {
    const gateway = provider({ fee: { rateBps: null, fixedPaise: null, configured: false } });
    const decision = evaluateUpiRouting({ amountMinor: 100_000, routes: [gateway], policy: auto() });
    expect(decision.chosen).toBeNull();
    expect(decision.evaluations[0]?.excludedReasons).toContain("fee_not_configured");
  });
});

describe("UPI routing — verified sample and outcome accounting", () => {
  it("requires 30 verified decided payments and excludes pending from the denominator", () => {
    const gateway = provider({
      outcome: { succeeded: 30, failed: 0, pending: 100 },
    });
    const decision = evaluateUpiRouting({ amountMinor: 100_000, routes: [gateway], policy: auto() });
    const e = decision.evaluations[0]!;
    expect(e.verifiedDecided).toBe(30);
    expect(e.verifiedPending).toBe(100);
    expect(e.verifiedSuccessRate).toBe(1);
    expect(e.sampleSufficient).toBe(true);
    expect(decision.selectionReason).toBe("auto_balanced");
  });

  it("does not rank a route with fewer than 30 verified payments", () => {
    const direct = vpa({ routeKey: "upi_vpa:v1", outcome: { succeeded: 29, failed: 0 } });
    const gateway = provider({ routeKey: "provider:razorpay", outcome: { succeeded: 29, failed: 0 } });
    const decision = evaluateUpiRouting({
      amountMinor: 100_000,
      routes: [direct, gateway],
      policy: auto({ priority: ["provider:razorpay", "upi_vpa:v1"] }),
    });
    expect(decision.chosen?.routeKey).toBe("provider:razorpay");
    expect(decision.selectionReason).toBe("cold_start_priority");
    expect(decision.coldStart).toBe(true);
    expect(decision.evaluations.every((e) => e.sampleSufficient === false)).toBe(true);
  });

  it("uses merchant priority as cold-start fallback when no route is proven", () => {
    const direct = vpa({ outcome: { succeeded: 20, failed: 5 } });
    const gateway = provider({ outcome: { succeeded: 15, failed: 10 } });
    const decision = evaluateUpiRouting({
      amountMinor: 100_000,
      routes: [direct, gateway],
      policy: auto({ priority: ["provider:razorpay", "upi_vpa:v1"] }),
    });
    expect(decision.chosen?.routeKey).toBe("provider:razorpay");
    expect(decision.selectionReason).toBe("cold_start_priority");
    expect(decision.coldStart).toBe(true);
    expect(decision.explanation).toMatch(/30 verified decided payments/i);
  });

  it("falls back to the lowest declared fee when cold-start has no priority-listed eligible route", () => {
    const direct = vpa({ outcome: { succeeded: 10, failed: 0 } });
    const gateway = provider({ outcome: { succeeded: 10, failed: 0 }, fee: { rateBps: 200, fixedPaise: 0 } });
    const decision = evaluateUpiRouting({
      amountMinor: 100_000,
      routes: [gateway, direct],
      policy: auto({ priority: ["provider:not-present"] }),
    });
    expect(decision.chosen?.routeKey).toBe("upi_vpa:v1");
    expect(decision.selectionReason).toBe("cold_start_lowest_fee");
    expect(decision.coldStart).toBe(true);
    expect(decision.ignoredPriorityKeys).toEqual(["provider:not-present"]);
  });

  it("treats a partial/truncated outcome read as insufficient for ranking", () => {
    const gateway = provider({ outcome: { succeeded: 100, failed: 0, truncated: true } });
    const decision = evaluateUpiRouting({ amountMinor: 100_000, routes: [gateway], policy: auto() });
    expect(decision.evaluations[0]?.sampleSufficient).toBe(false);
    expect(decision.selectionReason).toBe("cold_start_lowest_fee");
    expect(decision.coldStart).toBe(true);
  });
});

describe("UPI routing — priority and manual modes", () => {
  it("priority mode follows the merchant order and skips unavailable routes", () => {
    const direct = vpa({ outcome: { succeeded: 99, failed: 1 } });
    const gateway = provider({ outcome: { succeeded: 99, failed: 1 } });
    const priorityFirst = evaluateUpiRouting({
      amountMinor: 100_000,
      routes: [direct, gateway],
      policy: { mode: "priority", priority: ["provider:razorpay", "upi_vpa:v1"], minimumSample: 30 },
    });
    expect(priorityFirst.chosen?.routeKey).toBe("provider:razorpay");
    expect(priorityFirst.selectionReason).toBe("merchant_priority");
    expect(priorityFirst.coldStart).toBe(false);

    const unavailableFirst = provider({ routeKey: "provider:razorpay", connected: false });
    const fallback = evaluateUpiRouting({
      amountMinor: 100_000,
      routes: [direct, unavailableFirst],
      policy: { mode: "priority", priority: ["provider:razorpay", "upi_vpa:v1"], minimumSample: 30 },
    });
    expect(fallback.chosen?.routeKey).toBe("upi_vpa:v1");
    expect(fallback.selectionReason).toBe("merchant_priority");
  });

  it("priority mode falls back deterministically when listed priorities are unavailable", () => {
    const direct = vpa();
    const gateway = provider({ routeKey: "provider:other", provider: "other", connected: false });
    const decision = evaluateUpiRouting({
      amountMinor: 100_000,
      routes: [direct, gateway],
      policy: { mode: "priority", priority: ["provider:other"], minimumSample: 30 },
    });
    expect(decision.chosen?.routeKey).toBe("upi_vpa:v1");
    expect(decision.selectionReason).toBe("merchant_priority_fallback");
  });

  it("manual mode selects the forced route without performance ranking and rejects unavailable/manual gaps", () => {
    const direct = vpa({ outcome: { succeeded: 1, failed: 1 } });
    const gateway = provider({ outcome: { succeeded: 1, failed: 1 } });
    const manual = evaluateUpiRouting({
      amountMinor: 100_000,
      routes: [direct, gateway],
      policy: { mode: "manual", manualRouteKey: "provider:razorpay", minimumSample: 30 },
    });
    expect(manual.chosen?.routeKey).toBe("provider:razorpay");
    expect(manual.selectionReason).toBe("manual_selection");
    expect(manual.coldStart).toBe(false);

    const missing = evaluateUpiRouting({ amountMinor: 100_000, routes: [direct], policy: { mode: "manual", minimumSample: 30 } });
    expect(missing.chosen).toBeNull();
    expect(missing.selectionReason).toBe("manual_route_not_configured");

    const unknown = evaluateUpiRouting({ amountMinor: 100_000, routes: [direct], policy: { mode: "manual", manualRouteKey: "provider:x", minimumSample: 30 } });
    expect(unknown.chosen).toBeNull();
    expect(unknown.selectionReason).toBe("manual_route_unknown");

    const unavailable = evaluateUpiRouting({
      amountMinor: 100_000,
      routes: [direct, provider({ connected: false })],
      policy: { mode: "manual", manualRouteKey: "provider:razorpay", minimumSample: 30 },
    });
    expect(unavailable.chosen).toBeNull();
    expect(unavailable.selectionReason).toBe("manual_route_unavailable");
    expect(unavailable.explanation).toContain("provider_not_connected");
  });
});

describe("UPI routing — safety and invariants", () => {
  it("does not mutate input routes or policy", () => {
    const direct = vpa();
    const gateway = provider();
    const routes = [direct, gateway];
    const policy = auto({ priority: ["upi_vpa:v1"] });
    const beforeRoutes = JSON.stringify(routes);
    const beforePolicy = JSON.stringify(policy);
    evaluateUpiRouting({ amountMinor: 100_000, routes, policy });
    expect(JSON.stringify(routes)).toBe(beforeRoutes);
    expect(JSON.stringify(policy)).toBe(beforePolicy);
  });

  it("handles no routes and validates malformed inputs without inventing a route", () => {
    expect(evaluateUpiRouting({ amountMinor: 100_000, routes: [], policy: auto() }).selectionReason).toBe("no_eligible_route");
    expect(() => evaluateUpiRouting({ amountMinor: 0, routes: [], policy: auto() })).toThrow(/amountMinor/i);
    expect(() => evaluateUpiRouting({ amountMinor: 100, routes: [vpa(), vpa()], policy: auto() })).toThrow(/duplicate routeKey/i);
    expect(() => evaluateUpiRouting({ amountMinor: 100, routes: [], policy: { mode: "auto_balanced", minimumSample: 0 } })).toThrow(/minimumSample/i);
    expect(() => evaluateUpiRouting({
      amountMinor: 100,
      routes: [provider({ fee: { rateBps: -1, fixedPaise: 0 } })],
      policy: auto(),
    })).toThrow(/fee/i);
  });

  it("keeps the default minimum sample at 30 and default mode behavior shadow-only", () => {
    const decision = evaluateUpiRouting({ amountMinor: 100_000, routes: [vpa({ outcome: { succeeded: 29, failed: 0 } })], policy: { mode: "auto_balanced" } });
    expect(decision.policy.minimumSample).toBe(30);
    expect(decision.evaluations[0]?.sampleSufficient).toBe(false);
    expect(decision.shadow).toBe(true);
    expect(decision.selectionReason).toBe("cold_start_lowest_fee");
  });
});
