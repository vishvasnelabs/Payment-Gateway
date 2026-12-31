import { describe, it, expect, beforeEach } from "vitest";
import { createRoutedPayment } from "../src/payment_flow.js";
import { MemoryRegistry, PermissionGate, type Permission } from "../src/permissions.js";
import { memoryStore } from "../src/store.js";
import { reset } from "../src/payments.js";
import { UnknownOutcome } from "../src/engine.js";
import { IdempotencyConflict } from "../src/payments.js";
import { EngineError } from "../src/engine_client.js";
import type { EngineClient } from "../src/engine_client.js";
import type { Candidate } from "../src/routing.js";

const at = new Date("2026-12-08T10:00:00Z");
const body = { amount: 4500, currency: "INR", method: "upi_collect", reference: "P6-1" };

const candidates: Candidate[] = [
  { provider: "razorpay", priority: 1, capabilities: ["upi_collect", "card"] },
  { provider: "payu", priority: 2, capabilities: ["card"] },
];

const permission = (over: Partial<Permission> = {}): Permission => ({
  id: "pp_" + Math.random().toString(36).slice(2, 7),
  provider: "razorpay", method: "upi_collect", flow: "one_time", action: "create",
  status: "active", effectiveFrom: "2026-12-01", expiresOn: "2027-12-01",
  evidenceRef: "MA-001", evidenceKind: "merchant_authorisation", ...over,
});

class FakeEngine {
  calls: Array<{ connector: string; idempotencyKey: string; amount: number }> = [];
  constructor(private behave: "ok" | "timeout" | "weird" = "ok") {}

  async createPayment(i: { connector: string; idempotencyKey: string; amount: number }) {
    this.calls.push(i);
    if (this.behave === "timeout") throw new UnknownOutcome("ETIMEDOUT");
    if (this.behave === "weird") {
      return { payment_id: "pay_engine_1", status: "awaiting_nodal_reconciliation", amount: i.amount,
               currency: "INR", merchant_id: "mch_1", modified_at: "2026-12-08T10:00:00Z" };
    }
    return { payment_id: "pay_engine_1", status: "requires_customer_action", amount: i.amount,
             currency: "INR", merchant_id: "mch_1", modified_at: "2026-12-08T10:00:00Z" };
  }
}

let reg: MemoryRegistry;
let gate: PermissionGate;

beforeEach(() => {
  reset();
  reg = new MemoryRegistry();
  gate = new PermissionGate(reg, () => at);
});

const base = () => ({
  store: memoryStore, gate, candidates, engine: new FakeEngine() as unknown as EngineClient,
  tenantId: "tnt_a", engineMerchantId: "mch_1", idempotencyKey: "idem-1", body, now: at,
});

describe("create with a provider attached", () => {
  it("calls the chosen provider and persists the engine's own status", async () => {
    reg.add(permission());
    const engine = new FakeEngine();
    const out = await createRoutedPayment({ ...base(), engine: engine as unknown as EngineClient });

    expect(engine.calls).toHaveLength(1);
    expect(engine.calls[0]!.connector).toBe("razorpay");
    expect(engine.calls[0]!.idempotencyKey).toBe("idem-1");
    expect(out.payment.status).toBe("REQUIRES_ACTION");
    expect(out.payment.provider).toBe("razorpay");
    expect(out.payment.enginePaymentId).toBe("pay_engine_1");
    expect(out.engineCalled).toBe(true);
  });

  it("stores the routing decision with the payment, exclusions included", async () => {
    reg.add(permission());
    const out = await createRoutedPayment(base());
    expect(out.payment.routingDecision?.chosen).toBe("razorpay");
    expect(out.payment.routingDecision?.excluded).toContainEqual({ provider: "payu", reason: "capability_absent" });
  });

  it("refuses to call any provider when the gate permits none", async () => {
    const engine = new FakeEngine();
    await expect(createRoutedPayment({ ...base(), engine: engine as unknown as EngineClient }))
      .rejects.toThrow(/no eligible provider/i);
    expect(engine.calls).toHaveLength(0);
  });

  it("a timeout becomes PENDING_VERIFICATION, never FAILED, and keeps the provider", async () => {
    reg.add(permission());
    const engine = new FakeEngine("timeout");
    const out = await createRoutedPayment({ ...base(), engine: engine as unknown as EngineClient });
    expect(out.payment.status).toBe("PENDING_VERIFICATION");
    expect(out.payment.provider).toBe("razorpay");
    expect(out.payment.engineStatus).toBe("unanswered");
    expect(out.engineCalled).toBe(false);
  });

  it("a 4xx from the engine is a refusal and becomes FAILED", async () => {
    reg.add(permission());
    class Rejecting {
      async createPayment() { throw new EngineError(400, "merchant not found"); }
    }
    const out = await createRoutedPayment({ ...base(), engine: new Rejecting() as unknown as EngineClient });
    expect(out.payment.status).toBe("FAILED");
    expect(out.payment.engineStatus).toBe("rejected_400");
  });

  it("a 5xx from the engine is unknown and becomes PENDING_VERIFICATION", async () => {
    reg.add(permission());
    class Broken {
      async createPayment() { throw new UnknownOutcome("engine responded 503"); }
    }
    const out = await createRoutedPayment({ ...base(), engine: new Broken() as unknown as EngineClient });
    expect(out.payment.status).toBe("PENDING_VERIFICATION");
  });

  it("an unmappable engine status is unknown, not failed", async () => {
    reg.add(permission());
    const engine = new FakeEngine("weird");
    const out = await createRoutedPayment({ ...base(), engine: engine as unknown as EngineClient });
    expect(out.payment.status).toBe("PENDING_VERIFICATION");
    expect(out.payment.engineStatus).toBe("awaiting_nodal_reconciliation");
  });

  it("validates before it leaves the process", async () => {
    const engine = new FakeEngine();
    await expect(createRoutedPayment({ ...base(), engine: engine as unknown as EngineClient,
      body: { ...body, amount: 0 } })).rejects.toThrow(/amount must be an integer/);
    expect(engine.calls).toHaveLength(0);
  });

  it("routes a card payment past a provider that cannot take cards", async () => {
    reg.add(permission({ method: "card" }));
    reg.add(permission({ id: "p2", provider: "payu", method: "card" }));
    const engine = new FakeEngine();
    const out = await createRoutedPayment({ ...base(), engine: engine as unknown as EngineClient,
      body: { ...body, method: "card" } });
    expect(out.payment.provider).toBe("razorpay");
    expect(engine.calls[0]!.connector).toBe("razorpay");
  });
});

describe("idempotency is resolved before the provider is contacted", () => {
  it("a replay with the same body returns the original and never touches the provider again", async () => {
    reg.add(permission());
    const engine = new FakeEngine();
    const first = await createRoutedPayment({ ...base(), engine: engine as unknown as EngineClient });
    const second = await createRoutedPayment({ ...base(), engine: engine as unknown as EngineClient });

    expect(engine.calls).toHaveLength(1);                       // one charge, not two
    expect(second.payment.id).toBe(first.payment.id);
    expect(second.engineCalled).toBe(false);
  });

  it("a replay with a different body is refused BEFORE the provider is called", async () => {
    reg.add(permission());
    const engine = new FakeEngine();
    await createRoutedPayment({ ...base(), engine: engine as unknown as EngineClient });
    expect(engine.calls).toHaveLength(1);

    await expect(
      createRoutedPayment({
        ...base(),
        engine: engine as unknown as EngineClient,
        body: { ...body, amount: 9900 },          // same key, different money
      }),
    ).rejects.toBeInstanceOf(IdempotencyConflict);

    // The whole point: a conflict discovered after the charge would be a double
    // charge with a tidy error message.
    expect(engine.calls).toHaveLength(1);
  });

  it("a routing refusal does not burn the key", async () => {
    const engine = new FakeEngine();
    await expect(
      createRoutedPayment({ ...base(), engine: engine as unknown as EngineClient }),
    ).rejects.toBeTruthy();                        // no permission granted yet

    reg.add(permission());
    const out = await createRoutedPayment({ ...base(), engine: engine as unknown as EngineClient });
    expect(out.payment.status).toBe("REQUIRES_ACTION");
    expect(engine.calls).toHaveLength(1);
  });
});
