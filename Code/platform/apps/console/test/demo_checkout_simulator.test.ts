import { describe, it, expect, beforeEach } from "vitest";
import {
  listDemoSimulatedPayments, resetDemoCheckoutSimulator, resolveDemoPendingPayment,
  simulateDemoPayment, DEMO_SAMPLE_AMOUNT_MINOR, type DemoSimulatableOption,
} from "../server/demo_checkout_simulator.js";
import { buildCheckoutOptionCatalog } from "../server/configuration_demo.js";

const OPTIONS: DemoSimulatableOption[] = [
  {
    optionKey: "method:upi", label: "UPI", kind: "method", flowKey: "method_routing:upi_collect",
    binding: { adapter: "method_routing", method: "upi_collect" },
  },
  {
    optionKey: "provider_hosted:razorpay", label: "Razorpay", kind: "provider_hosted",
    flowKey: "provider_hosted:razorpay:hosted_checkout",
    binding: { adapter: "provider_hosted", provider: "razorpay" },
  },
  {
    optionKey: "provider_hosted:paypal", label: "PayPal", kind: "provider_hosted",
    flowKey: "provider_hosted:paypal:hosted_checkout",
    binding: { adapter: "provider_hosted", provider: "paypal" },
  },
];

beforeEach(() => resetDemoCheckoutSimulator());

describe("DEMO checkout simulator", () => {
  it("seeds a DEMO-labelled simulated transaction history with success, failure and pending states", () => {
    const payments = listDemoSimulatedPayments();
    expect(payments).toHaveLength(4);
    expect(payments.map((p) => p.status)).toContain("SUCCEEDED");
    expect(payments.map((p) => p.status)).toContain("FAILED");
    expect(payments.map((p) => p.status)).toContain("PENDING");
    for (const p of payments) {
      expect(p.simulated).toBe(true);
      expect(p.environment).toBe("demo");
      expect(p.demoLabel).toBe("DEMO");
      expect(p.amountMinor).toBe(DEMO_SAMPLE_AMOUNT_MINOR);
      expect(p.currency).toBe("INR");
      expect(p.statusLabel).toMatch(/\(DEMO\)$/);
      expect(p.adapterLabel).toMatch(/^DEMO simulated/);
      expect(p.flowKey).toBeTruthy();
      expect(p.events.length).toBeGreaterThanOrEqual(1);
      expect(p.events.every((e) => e.note.includes("DEMO") || e.note.includes("Simulated"))).toBe(true);
      if (p.status === "FAILED") expect(p.failureReason).toMatch(/DEMO/);
    }
    const pending = payments.find((p) => p.status === "PENDING")!;
    expect(pending.id).toBe("demopay_demo_2003");
    expect(pending.optionLabel).toBe("Razorpay");
    expect(pending.adapterType).toBe("provider_hosted");
  });

  it("simulates success, failure and pending outcomes for both method-routed and provider-hosted options", () => {
    const success = simulateDemoPayment({ option_key: "method:upi", outcome: "success" }, OPTIONS);
    expect(success.ok).toBe(true);
    if (!success.ok) return;
    expect(success.payment.simulated).toBe(true);
    expect(success.payment.environment).toBe("demo");
    expect(success.payment.demoLabel).toBe("DEMO");
    expect(success.payment.status).toBe("SUCCEEDED");
    expect(success.payment.statusLabel).toBe("Succeeded (DEMO)");
    expect(success.payment.failureReason).toBeNull();
    expect(success.payment.adapterType).toBe("method_routing");
    expect(success.payment.adapterLabel).toBe("DEMO simulated method routing adapter");
    expect(success.payment.flowKey).toBe("method_routing:upi_collect");
    expect(success.payment.events.at(-1)!.note).toMatch(/no real payment was captured/i);

    const failure = simulateDemoPayment({ option_key: "provider_hosted:razorpay", outcome: "failure" }, OPTIONS);
    expect(failure.ok).toBe(true);
    if (!failure.ok) return;
    expect(failure.payment.status).toBe("FAILED");
    expect(failure.payment.statusLabel).toBe("Failed (DEMO)");
    expect(failure.payment.failureReason).toMatch(/DEMO failure path/i);
    expect(failure.payment.adapterType).toBe("provider_hosted");
    expect(failure.payment.adapterLabel).toBe("DEMO simulated Razorpay hosted-checkout adapter");
    expect(failure.payment.flowKey).toBe("provider_hosted:razorpay:hosted_checkout");
    expect(failure.payment.events.at(-1)!.note).toMatch(/no real payment was attempted/i);

    const pending = simulateDemoPayment({ option_key: "provider_hosted:paypal", outcome: "pending" }, OPTIONS);
    expect(pending.ok).toBe(true);
    if (!pending.ok) return;
    expect(pending.payment.status).toBe("PENDING");
    expect(pending.payment.statusLabel).toBe("Pending (DEMO)");
    expect(pending.payment.adapterLabel).toBe("DEMO simulated PayPal hosted-checkout adapter");
    expect(pending.payment.events).toHaveLength(1);
    expect(pending.payment.events[0]!.note).toMatch(/resolve it in the demo simulator/i);
    expect(listDemoSimulatedPayments()[0]!.id).toBe(pending.payment.id);
  });

  it("auto outcome follows the deterministic realistic cycle across success, pending and failure", () => {
    const statuses = Array.from({ length: 5 }, (_, i) => {
      const out = simulateDemoPayment({ option_key: i % 2 === 0 ? "method:upi" : "provider_hosted:paypal", outcome: "auto" }, OPTIONS);
      if (!out.ok) throw new Error("auto simulation failed");
      return out.payment.status;
    });
    expect(statuses).toEqual(["SUCCEEDED", "SUCCEEDED", "PENDING", "SUCCEEDED", "FAILED"]);
  });

  it("honours idempotency keys so the same simulation request returns the same record", () => {
    const first = simulateDemoPayment({ option_key: "method:upi", outcome: "success", idempotency_key: "idem-demo-1" }, OPTIONS);
    const second = simulateDemoPayment({ option_key: "method:upi", outcome: "success", idempotency_key: "idem-demo-1" }, OPTIONS);
    expect(first.ok && second.ok).toBe(true);
    if (!first.ok || !second.ok) return;
    expect(second.payment.id).toBe(first.payment.id);
    expect(second.payment.idempotencyKey).toBe("idem-demo-1");
    expect(listDemoSimulatedPayments().filter((p) => p.idempotencyKey === "idem-demo-1")).toHaveLength(1);

    const third = simulateDemoPayment({ option_key: "method:upi", outcome: "success", idempotency_key: "idem-demo-2" }, OPTIONS);
    expect(third.ok).toBe(true);
    if (third.ok) expect(third.payment.id).not.toBe(first.payment.id);
  });

  it("validates option keys, active options and outcomes", () => {
    const missing = simulateDemoPayment({ outcome: "success" }, OPTIONS);
    expect(missing.ok).toBe(false);
    if (!missing.ok) expect(missing.errors[0]!.code).toBe("option_key_required");

    const inactive = simulateDemoPayment({ option_key: "provider_hosted:alipay", outcome: "success" }, OPTIONS);
    expect(inactive.ok).toBe(false);
    if (!inactive.ok) expect(inactive.errors[0]!.code).toBe("option_not_active");

    const badOutcome = simulateDemoPayment({ option_key: "method:upi", outcome: "paid" }, OPTIONS);
    expect(badOutcome.ok).toBe(false);
    if (!badOutcome.ok) expect(badOutcome.errors[0]!.code).toBe("invalid_outcome");

    const none = simulateDemoPayment({ option_key: "method:upi", outcome: "success" }, []);
    expect(none.ok).toBe(false);
    if (!none.ok) expect(none.errors[0]!.code).toBe("option_not_active");
  });

  it("resolves simulated pending payments to success or failure and rejects invalid transitions", () => {
    const resolved = resolveDemoPendingPayment("demopay_demo_2003", { outcome: "success" });
    expect(resolved.ok).toBe(true);
    if (!resolved.ok) return;
    expect(resolved.payment.status).toBe("SUCCEEDED");
    expect(resolved.payment.statusLabel).toBe("Succeeded (DEMO)");
    expect(resolved.payment.failureReason).toBeNull();
    expect(resolved.payment.events.at(-1)!.note).toMatch(/Resolved to succeeded in the demo simulator/i);

    const again = resolveDemoPendingPayment("demopay_demo_2003", { outcome: "failure" });
    expect(again.ok).toBe(false);
    if (!again.ok) expect(again.errors[0]!.code).toBe("not_pending");

    const fresh = simulateDemoPayment({ option_key: "method:upi", outcome: "pending" }, OPTIONS);
    expect(fresh.ok).toBe(true);
    if (!fresh.ok) return;
    const failed = resolveDemoPendingPayment(fresh.payment.id, { outcome: "failure" });
    expect(failed.ok).toBe(true);
    if (failed.ok) {
      expect(failed.payment.status).toBe("FAILED");
      expect(failed.payment.statusLabel).toBe("Failed (DEMO)");
      expect(failed.payment.failureReason).toMatch(/DEMO failure path/i);
      expect(failed.payment.events).toHaveLength(2);
    }

    const missing = resolveDemoPendingPayment("demopay_unknown", { outcome: "success" });
    expect(missing.ok).toBe(false);
    if (!missing.ok) expect(missing.errors[0]!.code).toBe("not_found");

    const pendingAgain = simulateDemoPayment({ option_key: "method:upi", outcome: "pending" }, OPTIONS);
    if (pendingAgain.ok) {
      const bad = resolveDemoPendingPayment(pendingAgain.payment.id, { outcome: "pending" });
      expect(bad.ok).toBe(false);
      if (!bad.ok) expect(bad.errors[0]!.code).toBe("invalid_outcome");
    }
  });

  it("can simulate every one of the nine DEMO checkout options through its own adapter path once connected", () => {
    const catalog = buildCheckoutOptionCatalog([], {
      connections: [
        { provider: "razorpay", methods: ["upi_collect", "card", "netbanking"], status: "active", category: "payment_processors", disabled: false },
        { provider: "iatapay", methods: ["upi_collect"], status: "active", category: "payment_processors", disabled: false },
        { provider: "paypal", methods: ["paypal"], status: "active", category: "payment_processors", disabled: false },
        { provider: "alipay", methods: ["alipay"], status: "active", category: "payment_processors", disabled: false },
        { provider: "wechat_pay", methods: ["wechat_pay"], status: "active", category: "payment_processors", disabled: false },
        { provider: "link", methods: ["link"], status: "active", category: "payment_processors", disabled: false },
      ],
    });
    expect(catalog.filter((o) => o.selectable)).toHaveLength(9);
    const active = catalog.map((o) => ({
      optionKey: o.optionKey, label: o.label, kind: o.kind, flowKey: o.flowKey, binding: o.binding,
    }));
    const seenFlows = new Set<string>();
    for (const option of catalog.filter((o) => o.selectable)) {
      const out = simulateDemoPayment({ option_key: option.optionKey, outcome: "success" }, active);
      expect(out.ok).toBe(true);
      if (!out.ok) continue;
      expect(out.payment.optionKey).toBe(option.optionKey);
      expect(out.payment.optionLabel).toBe(option.label);
      expect(out.payment.flowKey).toBe(option.flowKey);
      expect(out.payment.adapterLabel).toBe(`DEMO simulated ${option.kind === "method" ? "method routing" : `${option.label} hosted-checkout`} adapter`);
      expect(out.payment.adapterType).toBe(option.kind === "method" ? "method_routing" : "provider_hosted");
      expect(out.payment.status).toBe("SUCCEEDED");
      expect(out.payment.simulated).toBe(true);
      expect(out.payment.environment).toBe("demo");
      seenFlows.add(out.payment.flowKey);
    }
    expect(seenFlows.size).toBe(9);
    expect(listDemoSimulatedPayments().length).toBe(13);
  });
  it("resets demo simulator history and pending changes", () => {
    const created = simulateDemoPayment({ option_key: "method:upi", outcome: "success" }, OPTIONS);
    expect(created.ok).toBe(true);
    expect(listDemoSimulatedPayments().length).toBe(5);
    resetDemoPendingPaymentForTest();
    expect(listDemoSimulatedPayments().length).toBe(4);
    expect(listDemoSimulatedPayments().find((p) => p.id === "demopay_demo_2003")!.status).toBe("PENDING");
    expect(listDemoSimulatedPayments().some((p) => p.id === "demopay_demo_2004" && p.optionLabel === "PayPal")).toBe(true);
  });
});

function resetDemoPendingPaymentForTest() {
  // resetDemoCheckoutSimulator is imported at top; keep a tiny local alias for readability in this test.
  resetDemoCheckoutSimulator();
}
