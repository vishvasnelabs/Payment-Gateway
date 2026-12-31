import { describe, it, expect } from "vitest";
import { actionFor } from "../server/route_actions.js";

/**
 * Every mutation the console exposes must declare the role action it needs. Unknown mutations fail
 * closed, which is right — but a route that exists and is simply not in this table becomes a dead
 * button with a confusing "not declared for any role" banner.
 */
describe("console route actions", () => {
  it("declares every UPI adapter action used by its screens", () => {
    expect(actionFor("POST", "/api/upi/vpas")).toBe("provider:manage");
    expect(actionFor("PATCH", "/api/upi/vpas/vpa_1")).toBe("provider:manage");
    expect(actionFor("DELETE", "/api/upi/vpas/vpa_1")).toBe("provider:manage");
    expect(actionFor("POST", "/api/upi/vpas/vpa_1/payment-uri")).toBe("payment:create");
    expect(actionFor("POST", "/api/checkout")).toBe("payment:create");
    expect(actionFor("POST", "/api/payment-links")).toBe("payment:create");
    expect(actionFor("POST", "/api/payment-links/plink_1/simulate")).toBe("payment:create");
    expect(actionFor("POST", "/api/payments/pay_1/manual-resolution")).toBe("payment:override");
    expect(actionFor("PATCH", "/api/upi/settings")).toBe("permission:manage");
    expect(actionFor("PUT", "/api/upi-routing-policy")).toBe("routing:manage");
    expect(actionFor("POST", "/api/upi-routing-policy/preview")).toBe("routing:manage");
    expect(actionFor("POST", "/api/upi/bank-statements/import")).toBe("payment:verify");
    expect(actionFor("POST", "/api/upi/bank-statements/rows/bsr_1/human-confirm")).toBe("payment:verify");
    expect(actionFor("POST", "/api/upi/connections")).toBe("provider:manage");
    expect(actionFor("PATCH", "/api/upi/connections/pc_1")).toBe("provider:manage");
    expect(actionFor("DELETE", "/api/upi/connections/pc_1")).toBe("provider:manage");
    expect(actionFor("POST", "/api/upi/utr-claims/claim_1/recheck")).toBe("payment:verify");
    expect(actionFor("POST", "/api/upi/utr-claims/recheck-unanswered")).toBe("payment:verify");
    expect(actionFor("POST", "/api/demo/reset")).toBe("merchant:manage");
    expect(actionFor("POST", "/api/checkout-studio/demo/payments/simulate")).toBe("payment:create");
    expect(actionFor("POST", "/api/checkout-studio/demo/payments/demopay_1/resolve")).toBe("payment:verify");
    expect(actionFor("POST", "/api/configuration/setups")).toBe("provider:manage");
    expect(actionFor("POST", "/api/configuration/setups/setup_demo_custom/activate")).toBe("provider:manage");
    expect(actionFor("POST", "/api/configuration/setups/setup_demo_custom/duplicate")).toBe("provider:manage");
    expect(actionFor("POST", "/api/owner/testing/wiremock/start")).toBe("provider:manage");
    expect(actionFor("POST", "/api/owner/testing/wiremock/stop")).toBe("provider:manage");
    expect(actionFor("POST", "/api/webhooks/endpoints")).toBe("webhook:manage");
    expect(actionFor("POST", "/api/webhooks/test")).toBe("webhook:manage");
    expect(actionFor("POST", "/api/webhooks/deliveries/whd_1/replay")).toBe("webhook:manage");
  });

  it("still refuses undeclared mutations", () => {
    expect(actionFor("POST", "/api/not-a-route")).toBeNull();
    expect(actionFor("DELETE", "/api/upi/vpas")).toBeNull();
  });
});
