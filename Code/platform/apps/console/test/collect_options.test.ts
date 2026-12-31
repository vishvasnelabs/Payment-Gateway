import { describe, it, expect } from "vitest";
import {
  makeFee, makePerformance, rankCollectOptions, MIN_SUCCESS_SAMPLE,
  type CollectionOption,
} from "../server/collect_options.js";

function provider(id: string, over: Partial<CollectionOption> = {}): CollectionOption {
  return {
    id: `provider:${id}`, kind: "provider", provider: id, providerName: id,
    channel: "hosted_checkout_qr", label: id, description: `${id} checkout`, methods: ["UPI"],
    available: true, selectable: true, reason: null,
    fee: makeFee({ amountMinor: 149900, rateBps: 200, fixedPaise: 0, source: "declared" }),
    performance: makePerformance({ sample: 100, successes: 90, source: "ledger" }),
    ...over,
  };
}
function own(id: string, over: Partial<CollectionOption> = {}): CollectionOption {
  return {
    id: `upi_vpa:${id}`, kind: "upi_vpa", provider: "upi_vpa", providerName: "Own UPI ID",
    channel: "native_upi_qr", label: "shop@okhdfcbank", description: "Direct to bank",
    methods: ["UPI"], vpaId: id, vpa: "shop@okhdfcbank", available: true, selectable: true, reason: null,
    fee: makeFee({ amountMinor: 149900, source: "direct" }),
    performance: makePerformance({ sample: 1, successes: 1, source: "ledger" }),
    ...over,
  };
}

describe("collection option ranking", () => {
  it("never recommends an unavailable or unselectable option", () => {
    const unavailable = provider("razorpay", { available: false, reason: "not connected" });
    const hidden = provider("paytm", { selectable: false, reason: "routing unavailable" });
    const ok = provider("iatapay", { fee: makeFee({ amountMinor: 149900, rateBps: 150, fixedPaise: 200, source: "declared" }) });
    const ranked = rankCollectOptions([unavailable, hidden, ok], 149900);
    expect(ranked.recommendation?.optionId).toBe("provider:iatapay");
    expect(ranked.options.find((o) => o.provider === "razorpay")?.recommended).toBe(false);
    expect(ranked.options.find((o) => o.provider === "paytm")?.recommended).toBe(false);
  });

  it("ranks proven options by estimated net adjusted for observed success", () => {
    const priceyButReliable = provider("razorpay", {
      fee: makeFee({ amountMinor: 149900, rateBps: 200, fixedPaise: 0, source: "declared" }),
      performance: makePerformance({ sample: 500, successes: 490, source: "ledger" }),
    });
    const cheapButWeaker = provider("iatapay", {
      fee: makeFee({ amountMinor: 149900, rateBps: 150, fixedPaise: 200, source: "declared" }),
      performance: makePerformance({ sample: 500, successes: 400, source: "ledger" }),
    });
    const ranked = rankCollectOptions([priceyButReliable, cheapButWeaker], 149900);
    // Razorpay: 146902 * 0.98 = 143963.96; IATA Pay: 147451 * 0.80 = 117960.8
    expect(ranked.recommendation?.optionId).toBe("provider:razorpay");
    expect(ranked.recommendation?.reason).toMatch(/observed success/i);
    expect(ranked.recommendation?.estimatedNetMinor).toBe(146902);
  });

  it("uses lowest estimated fee when no option has enough performance history, and says so", () => {
    const shortA = provider("razorpay", {
      fee: makeFee({ amountMinor: 149900, rateBps: 200, fixedPaise: 0, source: "declared" }),
      performance: makePerformance({ sample: 2, successes: 2, source: "ledger" }),
    });
    const shortB = provider("iatapay", {
      fee: makeFee({ amountMinor: 149900, rateBps: 150, fixedPaise: 200, source: "declared" }),
      performance: makePerformance({ sample: 5, successes: 4, source: "ledger" }),
    });
    const ranked = rankCollectOptions([shortA, shortB], 149900);
    expect(ranked.recommendation?.optionId).toBe("provider:iatapay");
    expect(ranked.recommendation?.reason).toMatch(/success history is not yet sufficient/i);
    expect(ranked.recommendation?.successRate).toBeCloseTo(0.8);
  });

  it("excludes an option with no declared fee from automatic cost selection", () => {
    const noFee = provider("paytm", {
      fee: makeFee({ amountMinor: 149900, source: "declared", configured: false }),
    });
    const known = provider("razorpay", {
      fee: makeFee({ amountMinor: 149900, rateBps: 200, fixedPaise: 0, source: "declared" }),
    });
    const ranked = rankCollectOptions([noFee, known], 149900);
    expect(ranked.recommendation?.optionId).toBe("provider:razorpay");
    expect(ranked.recommendation?.optionId).not.toBe("provider:paytm");
  });

  it("returns no recommendation when fee is unknown or amount missing", () => {
    expect(rankCollectOptions([provider("razorpay")], null).recommendation).toBeNull();
    const noFee = provider("razorpay", { fee: makeFee({ amountMinor: 149900, source: "declared", configured: false }) });
    const ranked = rankCollectOptions([noFee], 149900);
    expect(ranked.recommendation).toBeNull();
    expect(ranked.note).toMatch(/fee rate configured/i);
  });

  it("scales fee estimates by amount and can choose own UPI when it has proven history", () => {
    expect(makeFee({ amountMinor: 100000, rateBps: 200, fixedPaise: 0, source: "declared" }).estimatedFeeMinor).toBe(2000);
    expect(makeFee({ amountMinor: 50000, rateBps: 150, fixedPaise: 200, source: "declared" }).estimatedFeeMinor).toBe(950);
    expect(makePerformance({ sample: MIN_SUCCESS_SAMPLE - 1, successes: 20, source: "ledger" }).sufficient).toBe(false);
    expect(makePerformance({ sample: MIN_SUCCESS_SAMPLE, successes: 29, source: "ledger" }).sufficient).toBe(true);

    const reliableOwn = own("vpa_1", {
      performance: makePerformance({ sample: 200, successes: 198, source: "ledger" }),
    });
    const providerOpt = provider("razorpay", {
      fee: makeFee({ amountMinor: 149900, rateBps: 200, fixedPaise: 0, source: "declared" }),
      performance: makePerformance({ sample: 200, successes: 198, source: "ledger" }),
    });
    const ranked = rankCollectOptions([providerOpt, reliableOwn], 149900);
    // Both at 99%; own UPI keeps the whole amount with no provider fee.
    expect(ranked.recommendation?.optionId).toBe("upi_vpa:vpa_1");
    expect(ranked.recommendation?.estimatedFeeMinor).toBe(0);
  });
});
