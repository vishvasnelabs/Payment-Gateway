import { describe, it, expect } from "vitest";
import type { AddressInfo } from "node:net";
import { createApp } from "../src/app.js";
import {
  MemoryCheckoutConfigurationStore, validateCheckoutConfigurationState,
  activeLiveSetup, CheckoutConfigurationError,
} from "../src/checkout_configuration.js";

const state = {
  activeSetupKey: "setup_live_default",
  setups: [{
    id: "setup_live_default",
    name: "Default checkout",
    kind: "ecommerce",
    description: "Live checkout",
    version: 1,
    selectedOptionKeys: ["method:upi"],
    selectedOptions: [{
      optionKey: "method:upi",
      label: "UPI",
      kind: "method",
      binding: { adapter: "method_routing", method: "upi_collect", providerSelection: "existing_routing" },
      flowKey: "method_routing:upi_collect",
    }],
    createdAt: "2026-12-24T00:00:00.000Z",
    updatedAt: "2026-12-24T00:00:00.000Z",
    updatedBy: "owner@nelabs.example",
    history: [{ version: 1, appliedAt: "2026-12-24T00:00:00.000Z", appliedBy: "owner@nelabs.example", optionKeys: ["method:upi"], change: "Initial live checkout setup — UPI enabled." }],
  }],
};

async function listen(app: ReturnType<typeof createApp>) {
  const server = await new Promise<ReturnType<typeof app.listen>>((resolve) => {
    const s = app.listen(0, "127.0.0.1", () => resolve(s));
  });
  const port = (server.address() as AddressInfo).port;
  return { server, base: `http://127.0.0.1:${port}` };
}

describe("live checkout configuration", () => {
  it("validates the state document and derives active setup methods", () => {
    expect(validateCheckoutConfigurationState(state)).toBe(state);
    expect(activeLiveSetup(state)).toMatchObject({
      id: "setup_live_default", name: "Default checkout", enabledMethods: ["upi_collect"],
    });
    expect(() => validateCheckoutConfigurationState({ activeSetupKey: "x", setups: [] }))
      .toThrow(CheckoutConfigurationError);
    expect(() => validateCheckoutConfigurationState({ ...state, activeSetupKey: "missing" }))
      .toThrow(CheckoutConfigurationError);
  });

  it("persists configuration through the authenticated platform route", async () => {
    const store = new MemoryCheckoutConfigurationStore();
    const { server, base } = await listen(createApp({ checkoutConfiguration: store }));
    try {
      const empty = await fetch(`${base}/v1/checkout-configuration`, { headers: { "X-Api-Key": "key_tenant_a" } });
      expect(empty.status).toBe(200);
      expect(await empty.json()).toMatchObject({ data: null });

      const put = await fetch(`${base}/v1/checkout-configuration`, {
        method: "PUT",
        headers: { "X-Api-Key": "key_tenant_a", "content-type": "application/json" },
        body: JSON.stringify({ state }),
      });
      expect(put.status).toBe(200);
      const putBody = await put.json() as { data: { state: typeof state } };
      expect(putBody.data.state.activeSetupKey).toBe("setup_live_default");

      const read = await fetch(`${base}/v1/checkout-configuration`, { headers: { "X-Api-Key": "key_tenant_a" } });
      expect(read.status).toBe(200);
      expect((await read.json() as { data: { state: typeof state } }).data.state.setups[0]!.name).toBe("Default checkout");

      const denied = await fetch(`${base}/v1/checkout-configuration`, { headers: { "X-Api-Key": "key_operator_a" } });
      expect(denied.status).toBe(403);

      const invalid = await fetch(`${base}/v1/checkout-configuration`, {
        method: "PUT",
        headers: { "X-Api-Key": "key_tenant_a", "content-type": "application/json" },
        body: JSON.stringify({ state: { activeSetupKey: "x", setups: [] } }),
      });
      expect(invalid.status).toBe(422);
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });

  it("gates live payment methods to those enabled by the active saved setup", async () => {
    const store = new MemoryCheckoutConfigurationStore();
    await store.save("tnt_a", state, "owner@nelabs.example");
    const { server, base } = await listen(createApp({ checkoutConfiguration: store }));
    try {
      const refused = await fetch(`${base}/v1/payments`, {
        method: "POST",
        headers: { "X-Api-Key": "key_tenant_a", "Idempotency-Key": "cfg-gate-1", "content-type": "application/json" },
        body: JSON.stringify({ amount: 10000, currency: "INR", method: "card", reference: "ORDER-1" }),
      });
      expect(refused.status).toBe(422);
      expect(await refused.json()).toMatchObject({ code: "checkout_option_unavailable" });
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });
});
