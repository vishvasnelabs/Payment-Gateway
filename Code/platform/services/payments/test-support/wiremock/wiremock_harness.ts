import { createApp } from "../../src/app.js";
import type { EngineClient } from "../../src/engine_client.js";
import type { PermissionGate } from "../../src/permissions.js";
import type { Candidate } from "../../src/routing.js";
import type { PaymentStore } from "../../src/store.js";
import type { TenantId } from "../../src/tenancy.js";
import type { ShadowEnvironment, UpiShadowReader, UpiShadowSourceData } from "../../src/upi_routing_shadow.js";
import { selectLiveUpiProvider, type LiveProviderSelection } from "../../src/upi_routing_live.js";
import type { UpiRoutingPolicyStore } from "../../src/upi_routing_policy.js";
import { WireMockProviderClient } from "./wiremock_provider.js";

/**
 * TEST-ONLY harness wiring.
 *
 * Shares the real routing core, policy store, permission gate and payment route, but injects:
 *   - a test-only shadow reader that marks "wiremock" capability usable in the test environment;
 *   - a provider selector that evaluates test-environment connections through selectLiveUpiProvider;
 *   - WireMockProviderClient as the executor.
 *
 * No production source file imports this module.
 */

export class WireMockTestReader implements UpiShadowReader {
  constructor(private inner: UpiShadowReader) {}

  async read(tenantId: TenantId, environment: ShadowEnvironment, now: Date): Promise<UpiShadowSourceData> {
    const source = await this.inner.read(tenantId, environment, now);
    return {
      ...source,
      capabilities: { ...source.capabilities, wiremock: true },
    };
  }
}

export function createWireMockProviderSelector(input: {
  policyStore: UpiRoutingPolicyStore;
  reader: UpiShadowReader;
  environment?: ShadowEnvironment;
}): (tenantId: TenantId, amountMinor: number, now: Date) => Promise<LiveProviderSelection> {
  const environment = input.environment ?? "test";
  return (tenantId, amountMinor, now) => selectLiveUpiProvider({
    tenantId,
    amountMinor,
    policyStore: input.policyStore,
    reader: input.reader,
    now,
    environment,
  });
}

export interface WireMockHarnessOptions {
  wiremockBaseUrl: string;
  gate: PermissionGate;
  policyStore: UpiRoutingPolicyStore;
  reader: UpiShadowReader;
  store?: PaymentStore;
  candidates?: Candidate[];
  payPageSecret?: string;
}

export function createWireMockHarnessApp(opts: WireMockHarnessOptions) {
  const providerClient = new WireMockProviderClient({ baseUrl: opts.wiremockBaseUrl });
  const selector = createWireMockProviderSelector({
    policyStore: opts.policyStore,
    reader: opts.reader,
    environment: "test",
  });
  return createApp({
    engine: providerClient as unknown as EngineClient,
    gate: opts.gate,
    candidates: opts.candidates ?? [{ provider: "razorpay", priority: 1, capabilities: ["upi_collect", "card"] }],
    upiRoutingPolicy: opts.policyStore,
    upiLiveProviderSelector: selector,
    ...(opts.store ? { store: opts.store } : {}),
    ...(opts.payPageSecret ? { payPageSecret: opts.payPageSecret } : {}),
  });
}
