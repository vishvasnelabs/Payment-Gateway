import { describe, it, expect, beforeEach } from "vitest";
import { createRoutedPayment } from "../src/payment_flow.js";
import { MemoryRegistry, PermissionGate, type Permission } from "../src/permissions.js";
import { reset } from "../src/payments.js";
import { COPY, allCodes } from "../src/copy.js";
import { renderIntent, AmountMismatch } from "../src/upi.js";
import { memoryStore } from "../src/store.js";
import { NoEligibleProvider } from "../src/routing.js";
import type { Candidate } from "../src/routing.js";

/**
 * A copy claim is a promise about the money. "Nothing has been charged" may only
 * be printed where the code path guarantees it — arriving before any provider is
 * contacted. This suite refuses to let that sentence drift into a state where it
 * might be false, and proves the guarantee by running the path.
 */

const NO_CHARGE_CLAIM = /nothing (was|has been) charged/i;

/** Codes permitted to promise a no-charge outcome, each with the reason it holds. */
const NO_CHARGE_ALLOWED: Record<string, string> = {
  no_eligible_provider:
    "routing throws before engine.createPayment — proven below by an engine that fails the test if called",
  upi_amount_mismatch:
    "the provider intent is rejected before it is rendered, so the payer never receives a payment instrument",
  upi_provider_no_data:
    "the provider returned no intent or QR data, so nothing was rendered and nothing could be paid",
};

describe("no message promises 'nothing charged' without a path that guarantees it", () => {
  it("every no-charge claim is on the allowed list", () => {
    for (const code of allCodes()) {
      if (NO_CHARGE_CLAIM.test(COPY[code].customer)) {
        expect(NO_CHARGE_ALLOWED[code], `${code} claims nothing was charged without justification`).toBeTruthy();
      }
    }
  });

  it("the allow-list names a reason for each entry, so it cannot rot silently", () => {
    for (const [code, why] of Object.entries(NO_CHARGE_ALLOWED)) {
      expect(COPY[code as keyof typeof COPY], code).toBeTruthy();
      expect(why.length, code).toBeGreaterThan(30);
    }
  });

  it("internal_error does not claim a no-charge outcome — its charge state is unknown", () => {
    expect(NO_CHARGE_CLAIM.test(COPY.internal_error.customer)).toBe(false);
    expect(COPY.internal_error.customer).toMatch(/not confirmed/i);
  });
});

describe("the guarantee, proved rather than asserted", () => {
  const candidates: Candidate[] = [
    { provider: "razorpay", priority: 1, capabilities: ["upi_collect"] },
  ];
  const permission = (over: Partial<Permission> = {}): Permission => ({
    id: "pp_" + Math.random().toString(36).slice(2, 7),
    provider: "razorpay", method: "upi_collect", flow: "one_time", action: "create",
    status: "active", effectiveFrom: "2026-12-01", expiresOn: "2027-12-01",
    evidenceRef: "MA-001", evidenceKind: "merchant_authorisation", ...over,
  });

  let reg: MemoryRegistry;
  let gate: PermissionGate;

  beforeEach(() => {
    reset();
    reg = new MemoryRegistry();
    gate = new PermissionGate(reg, () => new Date("2026-12-08T10:00:00Z"));
  });

  it("no_eligible_provider never reaches the engine, so 'nothing has been charged' is true", async () => {
    // No permission at all: routing must refuse before any provider is contacted.
    let engineTouched = 0;
    const engine = {
      async createPayment() {
        engineTouched += 1;
        throw new Error("the engine must not be called when routing refuses");
      },
    };

    await expect(
      createRoutedPayment({
        candidates,
        gate,
        engine: engine as never,
        engineMerchantId: "mch_1",
        store: memoryStore,
        tenantId: "tnt_a",
        idempotencyKey: "chg-1",
        body: { amount: 1000, currency: "INR", method: "upi_collect" },
        now: new Date("2026-12-08T10:00:00Z"),
      }),
    ).rejects.toBeInstanceOf(NoEligibleProvider);

    expect(engineTouched).toBe(0);
  });

  it("upi_amount_mismatch throws before any intent is handed over", () => {
    const providerUri = "upi://pay?pa=merchant@iatapay&am=50.00&tr=X1";
    // Payment is 10.00; the provider intent says 50.00. Nothing is returned, so
    // the payer never receives a payment instrument and cannot pay it.
    expect(() => renderIntent({ sdk_uri: providerUri }, 1000, 0)).toThrow(AmountMismatch);
    // And the same input through the journey produces no handoff at all.
    let handedOver: unknown;
    try { handedOver = renderIntent({ sdk_uri: providerUri }, 1000, 0); } catch { handedOver = undefined; }
    expect(handedOver).toBeUndefined();
  });
});

describe("claims removed because they were not true", () => {
  it("engine_unavailable no longer claims the status is unchanged", () => {
    // An unknown outcome moves the payment to PENDING_VERIFICATION, so the status
    // does change; and this code also fires for configuration gaps where no
    // payment exists at all.
    expect(COPY.engine_unavailable.customer).not.toMatch(/status is unchanged|status unchanged/i);
  });

  it("engine_unavailable tells the payer not to pay twice instead", () => {
    expect(COPY.engine_unavailable.customer).toMatch(/do not pay again/i);
  });
});
