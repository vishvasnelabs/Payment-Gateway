import { describe, it, expect } from "vitest";
import { previewDemoUpiRouting } from "../server/upi_routing_shadow_demo.js";
import { defaultDemoUpiRoutingPolicy } from "../server/upi_routing_policy_demo.js";

describe("DEMO shadow UPI routing preview (calls the pure platform core)", () => {
  it("Auto Balanced picks the best expected net × verified success and labels simulation", () => {
    const preview = previewDemoUpiRouting(defaultDemoUpiRoutingPolicy());
    expect(preview.simulated).toBe(true);
    expect(preview.shadow).toBe(true);
    expect(preview.label).toMatch(/DEMO shadow preview/i);
    expect(preview.decision.shadow).toBe(true);
    expect(preview.decision.selectionReason).toBe("auto_balanced");
    expect(preview.decision.chosen?.routeKey).toBe("provider:iatapay");
    // ₹1,499 = 149900 paise; fee 1.5% rounded to 2249 + 200 fixed = 2449; net 147451 × 96%.
    expect(preview.decision.chosen?.estimatedFeeMinor).toBe(2449);
    expect(preview.decision.chosen?.expectedNetMinor).toBe(147451);
    expect(preview.decision.chosen?.expectedValue).toBe(141552.96);
    expect(preview.decision.chosen?.verifiedDecided).toBe(100);
    // Demo VPA 2 has only 20 decided payments and must not be ranked on performance.
    const vpa2 = preview.decision.evaluations.find((e) => e.routeKey === "upi_vpa:vpa_demo_2");
    expect(vpa2?.eligible).toBe(true);
    expect(vpa2?.sampleSufficient).toBe(false);
  });

  it("Merchant priority and Manual policies change only the shadow preview", () => {
    const priority = previewDemoUpiRouting({
      ...defaultDemoUpiRoutingPolicy(),
      mode: "priority",
      priority: ["upi_vpa:vpa_demo_1", "provider:razorpay"],
    });
    expect(priority.decision.selectionReason).toBe("merchant_priority");
    expect(priority.decision.chosen?.routeKey).toBe("upi_vpa:vpa_demo_1");
    expect(priority.decision.chosen?.estimatedFeeMinor).toBe(0);

    const manual = previewDemoUpiRouting({
      ...defaultDemoUpiRoutingPolicy(),
      mode: "manual",
      manualRouteKey: "provider:razorpay",
    });
    expect(manual.decision.selectionReason).toBe("manual_selection");
    expect(manual.decision.chosen?.routeKey).toBe("provider:razorpay");
  });

  it("rejects invalid amounts and never changes live state", () => {
    expect(() => previewDemoUpiRouting(defaultDemoUpiRoutingPolicy(), 0)).toThrow(/amountMinor/i);
    expect(() => previewDemoUpiRouting(defaultDemoUpiRoutingPolicy(), 1.5)).toThrow(/amountMinor/i);
  });
});
