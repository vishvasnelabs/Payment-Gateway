import { describe, it, expect } from "vitest";
import {
  buildRecommendations, enrichDirectoryPayload, enrichProviderDetail,
  type ProviderIntelInput,
} from "../server/provider_intelligence.js";
import type {
  DirectoryInfo, DirectoryPayload, LedgerRowLike, ProfileLike, ProviderDetailPayload,
} from "../server/provider_directory.js";

const nowIso = "2026-12-19T06:00:00.000Z";
const days = 30;

const info = (id: string, name: string): DirectoryInfo => ({
  id, name, logo: null, logoTone: "blue", region: "India", note: "Demo note",
  limitations: ["Demo limitation"], requirements: [{ id: "key_id", label: "Key ID", hint: "Dashboard" }], dashboard: null,
});

const profile = (name: string, methods: string[], fee: { rateBps: number; fixedPaise: number }): ProfileLike => ({
  name, countries: ["India"], currencies: ["INR"],
  methods: methods.map((id) => ({ id, label: id, sample: 100, sufficient: true, successRate: 0.9, note: "" })),
  fee: { ...fee, label: "declared", sampleAmountMinor: 149900, estimatedFeeMinor: 100, estimatedNetMinor: 149800, sampleAmountLabel: "₹1,499.00" },
  performance: { sample: 100, successRate: 0.9, sufficient: true, note: "demo", windowDays: 90 },
  settlement: "T+1 (demo profile — illustrative)", refunds: "Full refunds supported (demo profile).",
  chargebacks: "Disputes are handled as chargebacks; provider policy is not verified in this build.",
  integration: ["Hosted checkout", "Direct API", "Webhooks"], apiSupport: "Provider API via engine connector",
  webhookSupport: "Engine webhooks", requirements: [],
});

function rowsFor(provider: string, method: string, succeeded: number, failed: number, amount = 100000): LedgerRowLike[] {
  return [
    ...Array.from({ length: succeeded }, (_, i) => ({ provider, method, status: "SUCCEEDED", amount, createdAt: `2026-12-${String(1 + (i % 17)).padStart(2, "0")}T10:00:00.000Z` })),
    ...Array.from({ length: failed }, (_, i) => ({ provider, method, status: "FAILED", amount, createdAt: `2026-12-${String(1 + (i % 17)).padStart(2, "0")}T11:00:00.000Z` })),
  ];
}

function makeInputs(): ProviderIntelInput[] {
  const rows: LedgerRowLike[] = [
    ...rowsFor("razorpay", "upi_collect", 90, 10),
    ...rowsFor("razorpay", "card", 40, 10),
    ...rowsFor("razorpay", "netbanking", 8, 2),
    ...rowsFor("iatapay", "upi_collect", 90, 10),
    // IATA ledger contains a card row for a method its metadata does not support.
    ...rowsFor("iatapay", "card", 30, 0),
  ];
  const setup = [{ setupId: "setup_1", setupName: "E-commerce setup", kindLabel: "E-commerce", isActive: true, roles: ["Method routing — UPI"] }];
  const base = {
    source: "demo" as const, connection: { methods: ["upi_collect", "card", "netbanking"], status: "active" },
    profile: profile("Razorpay", ["upi_collect", "card", "netbanking"], { rateBps: 200, fixedPaise: 0 }),
    rows, fee: { rateBps: 200, fixedPaise: 0, source: "Demo declared fee schedule" }, setupRoles: setup, setupsAvailable: true,
  };
  const iata = {
    ...base, info: info("iatapay", "IATA Pay"), providerKey: "iatapay", name: "IATA Pay",
    connection: { methods: ["upi_collect"], status: "active" },
    profile: profile("IATA Pay", ["upi_collect"], { rateBps: 150, fixedPaise: 200 }),
    fee: { rateBps: 150, fixedPaise: 200, source: "Demo declared fee schedule" },
    flows: [
      { flow: "collect", state: "usable" }, { flow: "intent", state: "blocked" }, { flow: "qr", state: "unavailable" },
    ],
  };
  const razorpay = {
    ...base, info: info("razorpay", "Razorpay"), providerKey: "razorpay", name: "Razorpay",
    flows: [
      { flow: "collect", state: "usable" }, { flow: "intent", state: "unavailable" }, { flow: "qr", state: "unavailable" },
    ],
  };
  return [razorpay, iata];
}

const baseDirectory: DirectoryPayload = {
  source: "demo", generatedAt: nowIso, demoEnvironment: true, note: "Demo directory", cards: [
    { key: "razorpay", name: "Razorpay", logo: null, logoTone: "blue", category: "payment_provider", categoryLabel: "Payment Provider", connectionStatus: "connected", connectionLabel: "Connected", environment: "test", environmentLabel: "Test environment", description: "desc", detailPath: "/connectors/configuration/providers/razorpay" },
    { key: "iatapay", name: "IATA Pay", logo: null, logoTone: "purple", category: "payment_provider", categoryLabel: "Payment Provider", connectionStatus: "connected", connectionLabel: "Connected", environment: "test", environmentLabel: "Test environment", description: "desc", detailPath: "/connectors/configuration/providers/iatapay" },
    { key: "upi_collections", name: "UPI Collections", logo: null, logoTone: "green", category: "collection_service", categoryLabel: "Collection Service", connectionStatus: "connected", connectionLabel: "Connected", environment: "test", environmentLabel: "Test environment", description: "desc", detailPath: "/connectors/configuration/providers/upi_collections", activeUpiAccounts: 2 },
  ],
};

const baseDetail: ProviderDetailPayload = {
  source: "demo", providerKey: "razorpay",
  header: { key: "razorpay", name: "Razorpay", logo: null, logoTone: "blue", category: "payment_provider", categoryLabel: "Payment Provider", description: "desc", connectionStatusLabel: "Connected", environment: "test", environmentLabel: "Test environment" },
  basic: { region: "India", note: "Demo note", sourceNote: "Demo source" },
  connection: [
    { label: "Connection status", value: "Connected" },
    { label: "Environment", value: "Test environment" },
    { label: "Connector account ID", value: "mca_DEMO" },
    { label: "Connector label", value: "razorpay_default" },
    { label: "Connected at", value: "4 Nov 2026" },
    { label: "Evidence reference", value: "LETTER-1" },
  ],
  coverage: { countries: "India", currencies: "INR", note: "Demo" },
  methods: [{ id: "upi_collect", label: "UPI", statusNote: "legacy" }],
  performance: { status: "measured", label: "Measured", successRate: "90.0%", sample: "10 decided", window: "Last 90 days", note: "legacy" },
  fees: { status: "configured", label: "2%", declaredBy: "Demo", declaredAt: "Seeded", sourceNote: "demo", margin: null },
  settlement: { label: "Settlement", value: "T+1 (demo profile — illustrative)" },
  refunds: { label: "Refunds", value: "Full refunds supported" },
  chargebacks: { label: "Chargebacks", value: "not verified" },
  integration: { capabilities: ["Hosted checkout"], apiSupport: "Provider API", webhookSupport: "Engine webhooks" },
  permissions: { status: "available", items: [], note: "Demo permissions" },
  requirements: { credentials: [{ id: "key_id", label: "Key ID", hint: "Dashboard" }], dashboard: null, configuration: [], note: "Demo" },
  limitations: ["Demo limitation"],
};

describe("Provider intelligence recommendations and metrics", () => {
  it("ranks per method using only eligible providers and factors in success and declared fee", () => {
    const recs = buildRecommendations(makeInputs(), days, nowIso);
    const upi = recs.find((r) => r.method === "upi_collect")!;
    expect(upi.providers.map((p) => p.providerKey)).toEqual(["razorpay", "iatapay"]);
    expect(upi.recommendedOrder).toEqual(["iatapay", "razorpay"]);
    expect(upi.recommendedOrderNames).toEqual(["IATA Pay", "Razorpay"]);
    const rzp = upi.providers.find((p) => p.providerKey === "razorpay")!;
    const iata = upi.providers.find((p) => p.providerKey === "iatapay")!;
    expect(rzp.eligible).toBe(true);
    expect(iata.costPer100CollectedPaise).toBe(170);
    expect(rzp.costPer100CollectedPaise).toBe(200);
    expect(iata.netYieldPaisePer100).toBeGreaterThan(rzp.netYieldPaisePer100!);
    expect(upi.rationale).toMatch(/projected net collection/i);

    const card = recs.find((r) => r.method === "card")!;
    const iataCard = card.providers.find((p) => p.providerKey === "iatapay")!;
    expect(iataCard.eligible).toBe(false);
    expect(iataCard.state).toBe("not_supported");
    expect(card.recommendedOrder).toEqual(["razorpay"]);
    expect(card.hasSingleEligible).toBe(true);
    expect(card.rationale).toMatch(/only connected provider supporting Cards/);

    expect(recs.find((r) => r.method === "netbanking")!.insufficientEvidence).toBe(true);
  });

  it("does not rank providers without sufficient decided sample or a declared fee", () => {
    const inputs = makeInputs();
    inputs[1]!.fee = null;
    const upi = buildRecommendations(inputs, days, nowIso).find((r) => r.method === "upi_collect")!;
    const iata = upi.providers.find((p) => p.providerKey === "iatapay")!;
    expect(iata.rank).toBeNull();
    expect(iata.feeConfigured).toBe(false);
    expect(iata.note).toMatch(/No declared fee schedule/);
    expect(upi.recommendedOrder).toEqual(["razorpay"]);
  });

  it("prefers higher success when declared fees are equal", () => {
    const inputs = makeInputs();
    inputs[0]!.fee = { rateBps: 200, fixedPaise: 0 };
    inputs[1]!.fee = { rateBps: 200, fixedPaise: 0 };
    inputs[1]!.rows = [
      ...rowsFor("razorpay", "upi_collect", 90, 10),
      ...rowsFor("iatapay", "upi_collect", 65, 35),
    ];
    inputs[0]!.rows = rowsFor("razorpay", "upi_collect", 90, 10);
    const upi = buildRecommendations(inputs, days, nowIso).find((r) => r.method === "upi_collect")!;
    expect(upi.recommendedOrder).toEqual(["razorpay", "iatapay"]);
  });

  it("computes capability states from metadata without inventing support", () => {
    const inputs = makeInputs();
    const razorpay = inputs[0]!;
    const iata = inputs[1]!;
    const detail = enrichProviderDetail({ ...baseDetail }, razorpay, inputs, { windowDays: days, nowIso });
    const caps = Object.fromEntries(detail.intel.capabilities.items.map((c) => [c.id, c.state]));
    expect(caps.upi_collect).toBe("supported");
    expect(caps.upi_intent).toBe("not_supported");
    expect(caps.card).toBe("supported");
    expect(caps.netbanking).toBe("supported");
    expect(caps.hosted_checkout).toBe("supported");
    expect(caps.refunds).toBe("supported");
    expect(caps.chargebacks).toBe("not_verified");
    expect(caps.api).toBe("supported");
    expect(caps.webhooks).toBe("supported");

    const iataDetail = enrichProviderDetail({ ...baseDetail, providerKey: "iatapay", header: { ...baseDetail.header, key: "iatapay", name: "IATA Pay" } }, iata, inputs, { windowDays: days, nowIso });
    const iataCaps = Object.fromEntries(iataDetail.intel.capabilities.items.map((c) => [c.id, c.state]));
    expect(iataCaps.upi_collect).toBe("supported");
    expect(iataCaps.upi_intent).toBe("not_configured");
    expect(iataCaps.upi_qr).toBe("not_supported");
    expect(iataCaps.card).toBe("not_supported");
    expect(iataCaps.netbanking).toBe("not_supported");
  });

  it("computes performance only from successful payments for cost estimates and keeps missing setup attribution explicit", () => {
    const inputs = makeInputs();
    const detail = enrichProviderDetail(baseDetail, inputs[0]!, inputs, { windowDays: days, nowIso });
    // Razorpay: 138 succeeded / 22 failed = 160 attempts, 160 * ₹1,000 processed, fee 2% on successes = ₹2,760.
    expect(detail.intel.performance.transactionCount).toBe(160);
    expect(detail.intel.performance.succeeded).toBe(138);
    expect(detail.intel.performance.failed).toBe(22);
    expect(detail.intel.performance.successRatePct).toBe(86.3);
    expect(detail.intel.performance.estimatedCostMinor).toBe(138 * 2000);
    expect(detail.intel.performance.costPer100CollectedPaise).toBe(200);
    expect(detail.intel.bySetup[0]!.transactionCount).toBeNull();
    expect(detail.intel.bySetup[0]!.note).toMatch(/not recorded/i);
    expect(detail.intel.setupAttributionRecorded).toBe(false);
    expect(detail.intel.trend).toHaveLength(30);
    expect(detail.intel.fees.taxes.state).toBe("not_configured");
    expect(detail.intel.fees.refundFee.state).toBe("not_configured");
    expect(detail.intel.fees.chargebackFee.state).toBe("not_configured");
    expect(detail.intel.fees.calculator.configured).toBe(true);
    expect(detail.intel.fees.settlement.value).toMatch(/T\+1/);
    expect(detail.intel.recommendation.bestFor[0]!.method).toBe("card");
    expect(detail.intel.recommendation.notSupported).toEqual([]);
    expect(detail.intel.recommendation.evidenceNote).toMatch(/simulated DEMO/);

    // The unsupported card rows are visible in the ledger breakdown with an explicit warning, never silently treated as supported.
    const cardMethod = detail.intel.byMethod.find((m) => m.id === "card")!;
    expect(cardMethod.state).toBe("supported");
    const iataDetail = enrichProviderDetail({ ...baseDetail, providerKey: "iatapay", header: { ...baseDetail.header, key: "iatapay", name: "IATA Pay" } }, inputs[1]!, inputs, { windowDays: days, nowIso });
    const iataCard = iataDetail.intel.byMethod.find((m) => m.id === "card")!;
    expect(iataCard.state).toBe("not_supported");
    expect(iataCard.note).toMatch(/does not list Cards/);
  });

  it("enriches the directory with summary, usage, card metrics and collection separation", () => {
    const enriched = enrichDirectoryPayload(baseDirectory, makeInputs(), { windowDays: days, nowIso });
    expect(enriched.summary.connectedPaymentProviders).toBe(2);
    expect(enriched.summary.collectionServices).toBe(1);
    expect(enriched.summary.usedForTransactions).toBe(2);
    expect(enriched.summary.activeInCheckout).toBe(2);
    expect(enriched.summary.methodsCovered).toContain("UPI Collect");
    expect(enriched.summary.estimatedProcessingCostMinor).toBeGreaterThan(0);
    expect(enriched.definitions.sampleThreshold).toBe(30);
    const razorpay = enriched.cards.find((c) => c.key === "razorpay")!;
    expect(razorpay.usageStatus).toBe("used_for_transactions");
    expect(razorpay.transactionCount).toBe(160);
    expect(razorpay.methods.find((m) => m.id === "card")!.state).toBe("supported");
    expect(razorpay.priorityLabel).toContain("Cards #1");
    const upiCollections = enriched.cards.find((c) => c.key === "upi_collections")!;
    expect(upiCollections.priorityLabel).toMatch(/Not ranked as a payment provider/);
    expect(enriched.recommendations.map((r) => r.method)).toEqual(["upi_collect", "card", "netbanking"]);
  });

  it("does not invent performance when ledger rows are unavailable", () => {
    const inputs = makeInputs().map((i) => ({ ...i, rows: null, ledgerUnavailable: true }));
    const detail = enrichProviderDetail(baseDetail, inputs[0]!, inputs, { windowDays: days, nowIso });
    expect(detail.intel.performance.transactionCount).toBe(0);
    expect(detail.intel.performance.successRatePct).toBeNull();
    expect(detail.intel.performance.sampleStatus).toBe("none");
    expect(detail.intel.performance.estimatedCostMinor).toBeNull();
    expect(detail.intel.trend.some((p) => p.transactions > 0)).toBe(false);
  });

  it("marks fee details unavailable when no fee schedule can be loaded", () => {
    const inputs = makeInputs();
    inputs[0]!.fee = null;
    inputs[0]!.feeUnavailable = true;
    const detail = enrichProviderDetail(baseDetail, inputs[0]!, inputs, { windowDays: days, nowIso });
    expect(detail.intel.fees.status).toBe("unavailable");
    expect(detail.intel.fees.calculator.configured).toBe(false);
    expect(detail.intel.performance.estimatedCostMinor).toBeNull();
  });
});
