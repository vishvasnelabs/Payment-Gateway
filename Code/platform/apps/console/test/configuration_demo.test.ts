import { describe, it, expect, beforeEach } from "vitest";
import {
  activateDemoSetup, applyDemoConfiguration, buildCheckoutOptionCatalog, createDemoSetup,
  demoConfigurationView, duplicateDemoSetup, resetDemoConfiguration,
} from "../server/configuration_demo.js";

const fees = [
  { provider: "razorpay", rateBps: 200, fixedPaise: 0 },
  { provider: "iatapay", rateBps: 150, fixedPaise: 200 },
];

const SEED_CONNECTED = ["method:upi", "provider_hosted:iatapay", "provider_hosted:razorpay", "method:card", "method:netbanking"];
const ALL_CONNECTIONS = [
  { provider: "razorpay", methods: ["upi_collect", "card", "netbanking"], status: "active", category: "payment_processors", disabled: false },
  { provider: "iatapay", methods: ["upi_collect"], status: "active", category: "payment_processors", disabled: false },
  { provider: "paypal", methods: ["paypal"], status: "active", category: "payment_processors", disabled: false },
  { provider: "alipay", methods: ["alipay"], status: "active", category: "payment_processors", disabled: false },
  { provider: "wechat_pay", methods: ["wechat_pay"], status: "active", category: "payment_processors", disabled: false },
  { provider: "link", methods: ["link"], status: "active", category: "payment_processors", disabled: false },
];

function rows(provider: string, method: string, succeeded: number, failed: number, extra: Record<string, string>[] = []) {
  return [
    ...Array.from({ length: succeeded }, () => ({ provider, method, status: "SUCCEEDED" })),
    ...Array.from({ length: failed }, () => ({ provider, method, status: "FAILED" })),
    ...extra.map((e) => ({ provider, method, ...e })),
  ];
}

beforeEach(() => resetDemoConfiguration());

describe("DEMO independent CheckoutOption model gated by connected providers", () => {
  it("seeds only options whose provider/method is connected, with binding snapshots and unique flow keys", () => {
    const ledger = [...rows("razorpay", "upi_collect", 90, 10), ...rows("razorpay", "card", 45, 5)];
    const view = demoConfigurationView(ledger, fees);
    expect(view.source).toBe("demo");
    expect(view.environment).toBe("demo");
    expect(view.simulated).toBe(true);
    expect(view.configuration!.version).toBe(3);
    expect(view.configuration!.selectedOptionKeys).toEqual(SEED_CONNECTED);
    expect(view.configuration!.selectedOptions.map((o) => o.label)).toEqual(["UPI", "IATA Pay", "Razorpay", "Card", "Netbanking"]);
    expect(view.configuration!.optionCount).toBe(5);
    expect(new Set(view.configuration!.selectedOptions.map((o) => o.flowKey)).size).toBe(5);

    // The catalogue still describes all eight options, but only connected/authorised ones are selectable.
    expect(new Set(view.options.map((o) => o.optionKey)).size).toBe(9);
    expect(new Set(view.options.map((o) => o.flowKey)).size).toBe(9);
    expect(view.options.filter((o) => o.selectable).map((o) => o.optionKey)).toEqual(SEED_CONNECTED);
    for (const key of ["provider_hosted:paypal", "provider_hosted:alipay", "provider_hosted:wechat_pay", "provider_hosted:link"]) {
      const opt = view.options.find((o) => o.optionKey === key)!;
      expect(opt.available).toBe(false);
      expect(opt.selectable).toBe(false);
      expect(opt.reason).toMatch(/Connect .* in Payment processors/i);
      expect(opt.demoProfile.connected).toBe(false);
      expect(opt.demoProfile.connectionStatus).toBe("Not connected");
      expect(opt.binding.adapter).toBe("provider_hosted");
      expect(opt.flowKey).toMatch(/^provider_hosted:.*:hosted_checkout$/);
      expect(opt.demoProfile.adapterLabel).toMatch(/^DEMO simulated/);
      expect(opt.demoProfile.liveStatus).toBeTruthy();
    }

    for (const option of view.options) {
      expect(option.demoProfile.simulated).toBe(true);
      expect(typeof option.demoProfile.connected).toBe("boolean");
      if (option.selectable) {
        expect(option.demoProfile.connected).toBe(true);
        expect(option.demoProfile.connectionStatus).toBe("Connected (simulated)");
      }
      expect(option.demoProfile.environment).toBe("Demo — simulated");
      expect(option.demoProfile.successRatePct).toBeGreaterThan(80);
      expect(option.demoProfile.successRatePct).toBeLessThanOrEqual(100);
      expect(option.demoProfile.transactionCount).toBeGreaterThan(0);
      expect(option.demoProfile.fees).toMatch(/simulated/i);
      expect(option.demoProfile.settlement).toMatch(/simulated/i);
      expect(option.demoProfile.adapterLabel).toMatch(/^DEMO simulated/);
      expect(option.demoProfile.note).toMatch(/Simulated demo profile — not real provider data/i);
      expect(option.demoOnly).toBe(true);
    }
    expect(view.options.find((o) => o.optionKey === "method:upi")!.logo).toBe("/logos/upi.png");
    expect(view.options.find((o) => o.optionKey === "provider_hosted:razorpay")!.logo).toBe("/logos/razorpay.png");
    expect(view.options.find((o) => o.optionKey === "provider_hosted:iatapay")!.logo).toBe("/logos/iata.png");
    expect(view.options.find((o) => o.optionKey === "provider_hosted:paypal")!.logo).toBe("/logos/paypal.svg");
    expect(view.options.find((o) => o.optionKey === "provider_hosted:alipay")!.iconKey).toBe("alipay");
    expect(view.options.find((o) => o.optionKey === "provider_hosted:wechat_pay")!.iconKey).toBe("wechat");
    expect(view.options.find((o) => o.optionKey === "provider_hosted:link")!.iconKey).toBe("link");
    expect(view.recommendedOptionKeys).toEqual(["method:upi", "method:card"]);
    expect(view.note).toMatch(/DEMO environment only/i);
    expect(view.note).toMatch(/providers connected to this merchant workspace/i);
    expect(view.note).toMatch(/No real provider request, engine call or live payment/i);
  });

  it("keeps provider-hosted options separate from method routing and shows hosted options only when connected", () => {
    const base = demoConfigurationView([], fees);
    const rzp = base.options.find((o) => o.optionKey === "provider_hosted:razorpay")!;
    const paypalDisconnected = base.options.find((o) => o.optionKey === "provider_hosted:paypal")!;
    expect(rzp.available).toBe(true);
    expect(rzp.selectable).toBe(true);
    expect(rzp.demoProfile.connected).toBe(true);
    const iata = base.options.find((o) => o.optionKey === "provider_hosted:iatapay")!;
    expect(iata.available).toBe(true);
    expect(iata.label).toBe("IATA Pay");
    expect(iata.demoProfile.connected).toBe(true);
    expect(iata.flowKey).toBe("provider_hosted:iatapay:hosted_checkout");
    expect(iata.demoProfile.liveStatus).toMatch(/supports UPI collect through existing method routing; a standalone IATA Pay-hosted checkout flow is DEMO simulation only/i);
    expect(paypalDisconnected.available).toBe(false);
    expect(paypalDisconnected.selectable).toBe(false);
    expect(paypalDisconnected.binding).toMatchObject({ adapter: "provider_hosted", provider: "paypal", providerFlow: "hosted_checkout", capabilityKey: "provider_hosted_checkout" });
    expect(paypalDisconnected.demoProfile.liveStatus).toMatch(/live onboarding and provider-hosted adapter/i);
    expect(base.options.find((o) => o.optionKey === "provider_hosted:alipay")!.demoProfile.liveStatus).toMatch(/No Alipay connector/i);
    expect(base.options.find((o) => o.optionKey === "provider_hosted:wechat_pay")!.demoProfile.liveStatus).toMatch(/No WeChat Pay connector/i);

    const withPaypal = demoConfigurationView([], fees, {
      connections: [
        { provider: "razorpay", methods: ["upi_collect", "card", "netbanking"], status: "active", category: "payment_processors", disabled: false },
        { provider: "paypal", methods: ["paypal"], status: "active", category: "payment_processors", disabled: false },
      ],
    });
    const paypal = withPaypal.options.find((o) => o.optionKey === "provider_hosted:paypal")!;
    expect(paypal.available).toBe(true);
    expect(paypal.selectable).toBe(true);
    expect(paypal.demoProfile.connected).toBe(true);
    expect(paypal.demoProfile.connectionStatus).toBe("Connected (simulated)");
    expect(paypal.demoProfile.adapterLabel).toBe("DEMO simulated PayPal hosted-checkout adapter");
    expect(paypal.flowKey).toBe("provider_hosted:paypal:hosted_checkout");
    expect(paypal.flowKey).not.toBe(withPaypal.options.find((o) => o.optionKey === "method:upi")!.flowKey);
    expect(withPaypal.options.find((o) => o.optionKey === "provider_hosted:alipay")!.selectable).toBe(false);
  });

  it("derives method availability from connected methods and hosted availability from provider connections", () => {
    const upiOnly = demoConfigurationView([], fees, {
      connections: [{ provider: "razorpay", methods: ["upi_collect"], status: "active", category: "payment_processors", disabled: false }],
    });
    expect(upiOnly.options.find((o) => o.optionKey === "method:upi")!.available).toBe(true);
    expect(upiOnly.options.find((o) => o.optionKey === "method:card")!.available).toBe(false);
    expect(upiOnly.options.find((o) => o.optionKey === "method:netbanking")!.reason).toMatch(/No connected, authorised provider/i);
    expect(upiOnly.options.find((o) => o.optionKey === "provider_hosted:razorpay")!.available).toBe(true);

    const paypalOnly = demoConfigurationView([], fees, {
      connections: [{ provider: "paypal", methods: ["paypal"], status: "active", category: "payment_processors", disabled: false }],
    });
    expect(paypalOnly.options.find((o) => o.optionKey === "provider_hosted:paypal")!.available).toBe(true);
    expect(paypalOnly.options.find((o) => o.optionKey === "provider_hosted:razorpay")!.available).toBe(false);
    for (const key of ["method:upi", "method:card", "method:netbanking"]) {
      expect(paypalOnly.options.find((o) => o.optionKey === key)!.available).toBe(false);
    }
    expect(paypalOnly.configuration!.selectedOptionKeys).toEqual([]);
    expect(paypalOnly.configuration!.optionCount).toBe(0);

    const none = demoConfigurationView([], fees, { connections: [] });
    expect(none.options.every((o) => !o.available && !o.selectable && !o.demoProfile.connected)).toBe(true);
    expect(none.configuration!.selectedOptionKeys).toEqual([]);
    expect(buildCheckoutOptionCatalog([], { connections: [] }).filter((o) => o.selectable)).toHaveLength(0);
  });

  it("applies option_keys independently as new versions and supports newly connected hosted options", () => {
    const ledger = [...rows("razorpay", "upi_collect", 90, 10), ...rows("razorpay", "card", 45, 5)];
    const before = demoConfigurationView(ledger, fees);
    expect(before.configuration!.selectedOptionKeys).toEqual(SEED_CONNECTED);

    const out = applyDemoConfiguration({ option_keys: ["method:card", "method:upi"] }, ledger, fees);
    expect(out.ok).toBe(true);
    if (!out.ok) return;
    expect(out.changed).toBe(true);
    expect(out.summary.removed).toEqual(["IATA Pay", "Razorpay", "Netbanking"]);
    expect(out.summary.added).toEqual([]);
    expect(out.summary.optionKeys).toEqual(["method:upi", "method:card"]);
    expect(out.summary.flowKeys).toEqual(["method_routing:upi_collect", "method_routing:card"]);
    expect(out.view.configuration!.version).toBe(4);
    expect(out.view.configuration!.history).toHaveLength(4);
    expect(out.view.configuration!.history[3]).toMatchObject({ version: 4, optionKeys: ["method:upi", "method:card"] });
    expect(out.view.configuration!.selectedOptions.map((o) => o.label)).toEqual(["UPI", "Card"]);

    // PayPal is hidden until its provider is connected; with connections, apply accepts it independently.
    const blocked = applyDemoConfiguration({ option_keys: ["method:upi", "provider_hosted:paypal"] }, ledger, fees);
    expect(blocked.ok).toBe(false);
    if (!blocked.ok) expect(blocked.errors[0]!.message).toMatch(/Connect PayPal in Payment processors/i);

    const withHosted = applyDemoConfiguration({
      option_keys: ["method:upi", "provider_hosted:razorpay", "provider_hosted:paypal"],
    }, ledger, fees, { connections: ALL_CONNECTIONS });
    expect(withHosted.ok).toBe(true);
    if (withHosted.ok) {
      expect(withHosted.changed).toBe(true);
      expect(withHosted.summary.added).toEqual(["PayPal", "Razorpay"]);
      expect(withHosted.view.configuration!.version).toBe(5);
      expect(withHosted.view.configuration!.selectedOptions.map((o) => o.optionKey)).toEqual([
        "method:upi", "provider_hosted:paypal", "provider_hosted:razorpay",
      ]);
      expect(withHosted.view.configuration!.selectedOptions.map((o) => o.binding.adapter)).toEqual([
        "method_routing", "provider_hosted", "provider_hosted",
      ]);
      expect(withHosted.view.configuration!.selectedOptions[1]!.demoProfile.adapterLabel).toBe("DEMO simulated PayPal hosted-checkout adapter");
      expect(new Set(withHosted.summary.flowKeys).size).toBe(3);
    }

    const unchanged = applyDemoConfiguration({
      option_keys: ["method:upi", "provider_hosted:razorpay", "provider_hosted:paypal"],
    }, ledger, fees, { connections: ALL_CONNECTIONS });
    expect(unchanged.ok).toBe(true);
    if (unchanged.ok) {
      expect(unchanged.changed).toBe(false);
      expect(unchanged.view.configuration!.version).toBe(5);
    }

    resetDemoConfiguration();
    expect(demoConfigurationView(ledger, fees).configuration!.version).toBe(3);
    expect(demoConfigurationView(ledger, fees).configuration!.selectedOptionKeys).toEqual(SEED_CONNECTED);
  });

  it("orders options by demo success rate and effective transaction fee, with explainable rank scores", () => {
    const view = demoConfigurationView([], fees);
    expect(view.options.filter((o) => o.selectable).map((o) => o.label)).toEqual([
      "UPI", "IATA Pay", "Razorpay", "Card", "Netbanking",
    ]);
    // Ranked catalogue: higher success rate minus effective fee on the ₹1,499 sample order first.
    expect(view.options.map((o) => o.label)).toEqual([
      "UPI", "Alipay", "WeChat Pay", "PayPal", "Link", "IATA Pay", "Razorpay", "Card", "Netbanking",
    ]);
    expect(view.options.map((o) => o.rank)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9]);
    const upi = view.options.find((o) => o.optionKey === "method:upi")!;
    expect(upi.rank).toBe(1);
    expect(upi.demoProfile.feeRateBps).toBe(150);
    expect(upi.demoProfile.feeFixedPaise).toBe(200);
    expect(upi.demoProfile.estimatedFeeMinor).toBe(2449);
    expect(upi.demoProfile.effectiveFeePct).toBe(1.634);
    expect(upi.rankScore).toBe(92.566);
    const iata = view.options.find((o) => o.optionKey === "provider_hosted:iatapay")!;
    const rzp = view.options.find((o) => o.optionKey === "provider_hosted:razorpay")!;
    expect(iata.rank).toBe(6);
    expect(iata.rankScore).toBe(88.266);
    expect(rzp.rank).toBe(7);
    expect(rzp.rankScore).toBe(88.2);
    expect(iata.rank).toBeLessThan(rzp.rank); // lower effective fee wins between close success rates
    const netbanking = view.options.find((o) => o.optionKey === "method:netbanking")!;
    expect(netbanking.demoProfile.estimatedFeeMinor).toBe(3498);
    expect(netbanking.demoProfile.effectiveFeePct).toBe(2.334);
    expect(netbanking.rankScore).toBe(85.266);
    // Selected snapshots carry the same rank and fee metrics.
    expect(view.configuration!.selectedOptions.map((o) => o.rank)).toEqual([1, 6, 7, 8, 9]);
    expect(view.configuration!.selectedOptions.map((o) => o.rankScore)).toEqual([92.566, 88.266, 88.2, 87.6, 85.266]);
  });

  it("rejects legacy payloads, empty/duplicate/unknown option keys and unconnected methods/providers", () => {
    const legacy = applyDemoConfiguration({ methods: ["upi_collect"], providers: ["razorpay"] }, [], fees);
    expect(legacy.ok).toBe(false);
    if (!legacy.ok) expect(legacy.errors[0]!.code).toBe("option_keys_required");

    const missing = applyDemoConfiguration({}, [], fees);
    expect(missing.ok).toBe(false);
    if (!missing.ok) expect(missing.errors[0]!.code).toBe("option_keys_required");

    const empty = applyDemoConfiguration({ option_keys: [] }, [], fees);
    expect(empty.ok).toBe(false);
    if (!empty.ok) expect(empty.errors[0]!.code).toBe("options_required");

    const duplicate = applyDemoConfiguration({ option_keys: ["method:upi", "method:upi"] }, [], fees);
    expect(duplicate.ok).toBe(false);
    if (!duplicate.ok) expect(duplicate.errors[0]!.code).toBe("duplicate_option_key");

    const unknown = applyDemoConfiguration({ option_keys: ["method:cashfree"] }, [], fees);
    expect(unknown.ok).toBe(false);
    if (!unknown.ok) expect(unknown.errors[0]!.code).toBe("unknown_option");

    const noConnections = applyDemoConfiguration({ option_keys: ["method:card"] }, [], fees, { connections: [] });
    expect(noConnections.ok).toBe(false);
    if (!noConnections.ok) {
      expect(noConnections.errors[0]!.code).toBe("option_unavailable");
      expect(noConnections.errors[0]!.message).toMatch(/Card cannot be selected/i);
    }
    const hostedNoConnections = applyDemoConfiguration({ option_keys: ["provider_hosted:paypal"] }, [], fees, { connections: [] });
    expect(hostedNoConnections.ok).toBe(false);
    if (!hostedNoConnections.ok) {
      expect(hostedNoConnections.errors[0]!.code).toBe("option_unavailable");
      expect(hostedNoConnections.errors[0]!.message).toMatch(/Connect PayPal in Payment processors/i);
    }
  });

  it("seeds E-commerce, Offline and Custom setups with active selection, version histories and estimated performance overviews", () => {
    const view = demoConfigurationView([], fees);
    expect(view.activeSetupKey).toBe("setup_demo_ecommerce");
    expect(view.selectedSetupKey).toBe("setup_demo_ecommerce");
    expect(view.configuration.id).toBe("setup_demo_ecommerce");
    expect(view.setups.map((s) => [s.name, s.kind, s.kindLabel, s.version, s.isActive])).toEqual([
      ["E-commerce setup", "ecommerce", "E-commerce", 3, true],
      ["Offline setup", "offline", "Offline", 2, false],
      ["Festival UPI-first", "custom", "Custom", 1, false],
    ]);
    const ecommerce = view.setups.find((s) => s.id === "setup_demo_ecommerce")!;
    const offline = view.setups.find((s) => s.id === "setup_demo_offline")!;
    const custom = view.setups.find((s) => s.id === "setup_demo_custom")!;
    expect(view.bestSetupId).toBe("setup_demo_custom");
    expect(view.bestSetupName).toBe("Festival UPI-first");
    expect(view.setupComparisonMethodology).toMatch(/lowest combined rank wins/i);
    expect(ecommerce.comparisonTags).toEqual(["Highest profit"]);
    expect(ecommerce.comparisonRank).toBe(2);
    expect(ecommerce.bestOverall).toBe(false);
    expect(offline.comparisonTags).toEqual([]);
    expect(offline.comparisonRank).toBe(3);
    expect(custom.comparisonTags).toEqual(["Highest success", "Lowest cost"]);
    expect(custom.comparisonRank).toBe(1);
    expect(custom.bestOverall).toBe(true);
    expect(ecommerce.selectedOptionKeys).toEqual(SEED_CONNECTED);
    expect(ecommerce.history).toHaveLength(3);
    // Each historical entry carries the methods/options and provider combinations for that version.
    const v3 = ecommerce.history[2]!;
    expect(v3.selectedOptions?.map((o) => o.label)).toEqual(["UPI", "IATA Pay", "Razorpay", "Card", "Netbanking"]);
    expect(v3.providerCombinations?.methodRoutes.map((r) => [r.optionLabel, r.providers])).toEqual([
      ["UPI", ["Razorpay", "IATA Pay"]], ["Card", ["Razorpay"]], ["Netbanking", ["Razorpay"]],
    ]);
    expect(v3.providerCombinations?.hostedFlows.map((f) => f.optionLabel)).toEqual(["IATA Pay", "Razorpay"]);
    const v1 = ecommerce.history[0]!;
    expect(v1.selectedOptions?.map((o) => o.label)).toEqual(["UPI"]);
    expect(v1.change).toBe("Initial checkout setup — UPI enabled.");
    expect(v1.appliedBy).toBe("owner@nelabs.example");
    expect(v1.appliedAt).toBe("2026-11-04T08:10:00.000Z");
    expect(offline.selectedOptionKeys).toEqual(["method:upi", "provider_hosted:razorpay", "method:card"]);
    expect(offline.history).toHaveLength(2);
    expect(offline.selectedOptions.map((o) => o.label)).toEqual(["UPI", "Razorpay", "Card"]);
    expect(custom.selectedOptionKeys).toEqual(["method:upi", "provider_hosted:iatapay"]);
    expect(custom.history).toHaveLength(1);
    expect(custom.description).toMatch(/Merchant-defined UPI-first combination/i);

    for (const setup of view.setups) {
      const perf = setup.performance;
      expect(perf.estimated).toBe(true);
      expect(perf.simulated).toBe(true);
      expect(perf.currency).toBe("INR");
      expect(perf.transactionCount).toBeGreaterThan(0);
      expect(perf.successRatePct).toBeGreaterThan(80);
      expect(perf.failureRatePct).toBeGreaterThan(0);
      expect(Math.abs(perf.successRatePct + perf.failureRatePct - 100)).toBeLessThanOrEqual(0.02);
      expect(perf.processingCostMinor).toBeGreaterThan(0);
      expect(perf.estimatedRevenueMinor).toBeGreaterThan(perf.processingCostMinor);
      expect(perf.estimatedProfitMinor).toBe(perf.estimatedRevenueMinor - perf.processingCostMinor);
      expect(perf.effectiveFeePct).toBeGreaterThan(0);
      expect(perf.note).toMatch(/Estimated from simulated DEMO option volumes/i);
      expect(perf.note).toMatch(/Not actual merchant financials/i);
    }
    const expectedEcommerceVolume = ecommerce.selectedOptions.reduce((n, o) => n + o.demoProfile.transactionCount, 0);
    expect(ecommerce.performance.transactionCount).toBe(expectedEcommerceVolume);
    expect(custom.performance.transactionCount).toBeLessThan(ecommerce.performance.transactionCount);
    expect(custom.performance.estimatedProfitMinor).toBeLessThan(ecommerce.performance.estimatedProfitMinor);
  });

  it("shows how providers work together per setup without duplicating customer options", () => {
    const view = demoConfigurationView([], fees);
    const ecommerce = view.setups.find((s) => s.id === "setup_demo_ecommerce")!;
    const collab = ecommerce.collaboration;
    expect(collab.summary).toMatch(/independent choice/i);
    expect(collab.methodRoutes.map((r) => [r.optionLabel, r.methodLabel, r.providers])).toEqual([
      ["UPI", "UPI", ["Razorpay", "IATA Pay"]],
      ["Card", "Card", ["Razorpay"]],
      ["Netbanking", "Netbanking", ["Razorpay"]],
    ]);
    expect(collab.hostedFlows.map((f) => [f.optionLabel, f.provider, f.flowKey])).toEqual([
      ["IATA Pay", "iatapay", "provider_hosted:iatapay:hosted_checkout"],
      ["Razorpay", "razorpay", "provider_hosted:razorpay:hosted_checkout"],
    ]);
    expect(collab.methodRoutes.every((r) => r.note.includes("no provider name is shown"))).toBe(true);
    const rzpRoles = collab.providerRoles.find((r) => r.providerKey === "razorpay")!;
    expect(rzpRoles.providerName).toBe("Razorpay");
    expect(rzpRoles.roles).toEqual(expect.arrayContaining([
      "Method routing — UPI", "Method routing — Card", "Method routing — Netbanking",
      "Provider-hosted checkout — Razorpay hosted flow",
    ]));
    const iataRoles = collab.providerRoles.find((r) => r.providerKey === "iatapay")!;
    expect(iataRoles.roles).toEqual(expect.arrayContaining([
      "Method routing — UPI", "Provider-hosted checkout — IATA Pay hosted flow",
    ]));

    const offline = view.setups.find((s) => s.id === "setup_demo_offline")!;
    expect(offline.collaboration.methodRoutes.map((r) => r.optionLabel)).toEqual(["UPI", "Card"]);
    expect(offline.collaboration.hostedFlows.map((f) => f.optionLabel)).toEqual(["Razorpay"]);

    const custom = view.setups.find((s) => s.id === "setup_demo_custom")!;
    expect(custom.collaboration.methodRoutes.map((r) => r.optionLabel)).toEqual(["UPI"]);
    expect(custom.collaboration.hostedFlows.map((f) => f.optionLabel)).toEqual(["IATA Pay"]);
  });

  it("computes provider-wise usage and contribution consistent with combination performance", () => {
    const view = demoConfigurationView([], fees);
    const ecommerce = view.setups.find((s) => s.id === "setup_demo_ecommerce")!;
    const usage = ecommerce.providerUsage;
    expect(usage.map((p) => p.providerKey)).toEqual(["razorpay", "iatapay"]);
    expect(usage.map((p) => [p.providerName, p.transactionCount, p.handlesMostTransactions])).toEqual([
      ["Razorpay", 33986, true],
      ["IATA Pay", 17905, false],
    ]);
    expect(usage.every((p) => p.providerKey === "razorpay" || p.providerKey === "iatapay")).toBe(true);
    const rzp = usage[0]!;
    const iata = usage[1]!;
    expect(rzp.roles).toEqual(expect.arrayContaining([
      "Method routing — UPI", "Method routing — Card", "Method routing — Netbanking",
      "Provider-hosted checkout — Razorpay hosted flow",
    ]));
    expect(iata.roles).toEqual(expect.arrayContaining([
      "Method routing — UPI", "Provider-hosted checkout — IATA Pay hosted flow",
    ]));
    // Provider attribution partitions the combination exactly.
    expect(usage.reduce((n, p) => n + p.transactionCount, 0)).toBe(ecommerce.performance.transactionCount);
    expect(usage.reduce((n, p) => n + p.processingCostMinor, 0)).toBe(ecommerce.performance.processingCostMinor);
    expect(usage.reduce((n, p) => n + p.estimatedRevenueMinor, 0)).toBe(ecommerce.performance.estimatedRevenueMinor);
    const weightedProviderSuccess = usage.reduce((n, p) => n + p.successRatePct * p.transactionCount, 0) / ecommerce.performance.transactionCount;
    expect(Math.abs(weightedProviderSuccess - ecommerce.performance.successRatePct)).toBeLessThanOrEqual(0.02);
    expect(usage.reduce((n, p) => n + p.volumeSharePct, 0)).toBeCloseTo(100, 1);
    expect(usage.reduce((n, p) => n + p.contribution.processingCostSharePct, 0)).toBeCloseTo(100, 1);
    expect(usage.reduce((n, p) => n + p.contribution.successfulSharePct, 0)).toBeCloseTo(100, 1);
    expect(rzp.volumeSharePct).toBe(Math.round((33986 / 51891) * 10000) / 100);
    expect(rzp.volumeSharePct).toBe(rzp.contribution.volumeSharePct);
    expect(rzp.successRatePct).toBeGreaterThan(80);
    expect(rzp.failureRatePct).toBeCloseTo(100 - rzp.successRatePct, 1);
    expect(iata.failureRatePct).toBeCloseTo(100 - iata.successRatePct, 1);
    // Attribution is transparent and avoids duplicate customer options.
    const rzpAttributions = rzp.attributions.map((a) => [a.optionLabel, a.transactionCount, a.shareOfOptionPct, a.mode]);
    expect(rzpAttributions).toEqual(expect.arrayContaining([
      ["UPI", 9210, 50, "method_routing"],
      ["Razorpay", 8676, 100, "provider_hosted"],
      ["Card", 12860, 100, "method_routing"],
      ["Netbanking", 3240, 100, "method_routing"],
    ]));
    expect(iata.attributions.map((a) => [a.optionLabel, a.transactionCount, a.shareOfOptionPct, a.mode])).toEqual([
      ["UPI", 9210, 50, "method_routing"],
      ["IATA Pay", 8695, 100, "provider_hosted"],
    ]);
    expect(rzp.attributions.find((a) => a.optionLabel === "UPI")?.basis).toMatch(/equal split \(50%\) across 2 connected providers/i);
    expect(rzp.attributions.find((a) => a.optionLabel === "Card")?.basis).toMatch(/only connected provider/i);
    expect(rzp.attributions.find((a) => a.optionLabel === "Razorpay")?.flowKey).toBe("provider_hosted:razorpay:hosted_checkout");
    // Top provider changes correctly per setup combination.
    const custom = view.setups.find((s) => s.id === "setup_demo_custom")!;
    expect(custom.providerUsage.map((p) => [p.providerKey, p.transactionCount, p.handlesMostTransactions])).toEqual([
      ["iatapay", 17905, true],
      ["razorpay", 9210, false],
    ]);
    const offline = view.setups.find((s) => s.id === "setup_demo_offline")!;
    expect(offline.providerUsage.map((p) => [p.providerKey, p.transactionCount, p.handlesMostTransactions])).toEqual([
      ["razorpay", 30746, true],
      ["iatapay", 9210, false],
    ]);
  });

  it("applies edits per setup, keeps active setup and histories separate, and rejects unknown setups", () => {
    const out = applyDemoConfiguration({ setup_id: "setup_demo_offline", option_keys: ["method:upi"] }, [], fees);
    expect(out.ok).toBe(true);
    if (!out.ok) return;
    expect(out.setup_id).toBe("setup_demo_offline");
    expect(out.changed).toBe(true);
    expect(out.summary.removed).toEqual(["Razorpay", "Card"]);
    expect(out.view.selectedSetupKey).toBe("setup_demo_offline");
    expect(out.view.activeSetupKey).toBe("setup_demo_ecommerce");
    expect(out.view.configuration.id).toBe("setup_demo_ecommerce");
    expect(out.view.configuration.version).toBe(3);
    expect(out.view.configuration.selectedOptionKeys).toEqual(SEED_CONNECTED);
    const offline = out.view.setups.find((s) => s.id === "setup_demo_offline")!;
    expect(offline.version).toBe(3);
    expect(offline.history).toHaveLength(3);
    expect(offline.selectedOptionKeys).toEqual(["method:upi"]);
    expect(offline.history[2]!.optionKeys).toEqual(["method:upi"]);
    expect(offline.history[2]!.selectedOptions?.map((o) => o.label)).toEqual(["UPI"]);
    expect(offline.history[2]!.providerCombinations?.methodRoutes.map((r) => [r.optionLabel, r.providers])).toEqual([
      ["UPI", ["Razorpay", "IATA Pay"]],
    ]);
    expect(offline.history[2]!.providerCombinations?.hostedFlows).toEqual([]);
    expect(out.view.setups.find((s) => s.id === "setup_demo_ecommerce")!.version).toBe(3);

    const unknown = applyDemoConfiguration({ setup_id: "setup_missing", option_keys: ["method:upi"] }, [], fees);
    expect(unknown.ok).toBe(false);
    if (!unknown.ok) expect(unknown.errors[0]!.code).toBe("unknown_setup");
    const badId = applyDemoConfiguration({ setup_id: 42, option_keys: ["method:upi"] }, [], fees);
    expect(badId.ok).toBe(false);
    if (!badId.ok) expect(badId.errors[0]!.code).toBe("invalid_setup_id");
  });

  it("creates, duplicates and activates custom setups with validation and version history", () => {
    const missing = createDemoSetup({ kind: "custom", option_keys: ["method:upi"] }, [], fees);
    expect(missing.ok).toBe(false);
    if (!missing.ok) expect(missing.errors[0]!.code).toBe("name_required");
    const invalidKind = createDemoSetup({ name: "Weekend counter", kind: "popup", option_keys: ["method:upi"] }, [], fees);
    expect(invalidKind.ok).toBe(false);
    if (!invalidKind.ok) expect(invalidKind.errors[0]!.code).toBe("invalid_kind");
    const unavailable = createDemoSetup({ name: "PayPal only", kind: "custom", option_keys: ["provider_hosted:paypal"] }, [], fees);
    expect(unavailable.ok).toBe(false);
    if (!unavailable.ok) expect(unavailable.errors[0]!.code).toBe("option_unavailable");
    const duplicateName = createDemoSetup({ name: "E-commerce setup", kind: "custom", option_keys: ["method:upi"] }, [], fees);
    expect(duplicateName.ok).toBe(false);
    if (!duplicateName.ok) expect(duplicateName.errors[0]!.code).toBe("duplicate_setup_name");

    const created = createDemoSetup({
      name: "Weekend counter", kind: "custom", description: "Weekend in-store QR combination.",
      option_keys: ["method:upi", "provider_hosted:razorpay"],
    }, [], fees);
    expect(created.ok).toBe(true);
    if (!created.ok) return;
    expect(created.setup_name).toBe("Weekend counter");
    expect(created.view.setups).toHaveLength(4);
    expect(created.view.activeSetupKey).toBe("setup_demo_ecommerce");
    expect(created.view.selectedSetupKey).toBe(created.setup_id);
    const setup = created.view.setups.find((s) => s.id === created.setup_id)!;
    expect(setup).toMatchObject({ name: "Weekend counter", kind: "custom", kindLabel: "Custom", version: 1, isActive: false });
    expect(setup.description).toBe("Weekend in-store QR combination.");
    expect(setup.history).toHaveLength(1);
    expect(setup.history[0]!.change).toMatch(/Created Custom — Weekend counter with UPI, Razorpay/i);
    expect(setup.selectedOptionKeys).toEqual(["method:upi", "provider_hosted:razorpay"]);
    expect(setup.performance.estimated).toBe(true);
    expect(setup.collaboration.hostedFlows.map((f) => f.optionLabel)).toEqual(["Razorpay"]);

    const duplicate = duplicateDemoSetup(created.setup_id, [], fees);
    expect(duplicate.ok).toBe(true);
    if (!duplicate.ok) return;
    expect(duplicate.view.setups).toHaveLength(5);
    const copy = duplicate.view.setups.find((s) => s.id === duplicate.setup_id)!;
    expect(copy.name).toBe("Weekend counter copy");
    expect(copy.kind).toBe("custom");
    expect(copy.version).toBe(1);
    expect(copy.history[0]!.change).toMatch(/Duplicated from Weekend counter \(version 1\)/);
    expect(copy.selectedOptionKeys).toEqual(setup.selectedOptionKeys);

    const badActivate = activateDemoSetup("setup_missing", [], fees);
    expect(badActivate.ok).toBe(false);
    if (!badActivate.ok) expect(badActivate.errors[0]!.code).toBe("unknown_setup");

    const activated = activateDemoSetup("setup_demo_offline", [], fees);
    expect(activated.ok).toBe(true);
    if (!activated.ok) return;
    expect(activated.view.activeSetupKey).toBe("setup_demo_offline");
    expect(activated.view.selectedSetupKey).toBe("setup_demo_offline");
    expect(activated.view.configuration.id).toBe("setup_demo_offline");
    expect(activated.view.configuration.name).toBe("Offline setup");
    expect(activated.view.configuration.isActive).toBe(true);
    expect(activated.view.setups.find((s) => s.id === "setup_demo_ecommerce")!.isActive).toBe(false);

    resetDemoConfiguration();
    const reset = demoConfigurationView([], fees);
    expect(reset.activeSetupKey).toBe("setup_demo_ecommerce");
    expect(reset.setups).toHaveLength(3);
  });
});
