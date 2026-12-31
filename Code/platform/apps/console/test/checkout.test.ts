import { describe, it, expect } from "vitest";
import { validateCheckout, findCardData, classify, toPlatformBody, MIN_AMOUNT_MINOR } from "../server/checkout.js";

const good = {
  amount: 50_000, currency: "inr", method: "upi_collect",
  reference: "INV-1042", idempotencyKey: "a".repeat(20),
};

describe("checkout safety", () => {
  it("refuses card data by name, whatever it is called", () => {
    // Any of these arriving means a screen is collecting card data, which must never
    // reach our stack: the merchant would leave SAQ-A.
    for (const key of ["pan", "card_number", "cardNumber", "cvv", "cvc", "CVV", "exp_month", "security_code"]) {
      const found = findCardData({ ...good, [key]: "4111111111111111" });
      expect(found, `expected ${key} to be refused`).toBe(key);
    }
  });

  it("refuses the request rather than dropping the field", () => {
    const checked = validateCheckout({ ...good, pan: "4111111111111111" });
    expect(checked.ok).toBe(false);
    expect(checked.errors[0]!.code).toBe("card_data_not_accepted");
  });

  it("requires an idempotency key long enough to be one", () => {
    const checked = validateCheckout({ ...good, idempotencyKey: "short" });
    expect(checked.ok).toBe(false);
    expect(checked.errors.some((e) => e.code === "idempotency_key_required")).toBe(true);
  });

  it("rejects a fractional amount instead of rounding someone's money", () => {
    const checked = validateCheckout({ ...good, amount: 100.5 });
    expect(checked.ok).toBe(false);
    expect(checked.errors.some((e) => e.code === "amount_not_minor_units")).toBe(true);
  });

  it("rejects amounts below the floor and above the ceiling", () => {
    expect(validateCheckout({ ...good, amount: MIN_AMOUNT_MINOR - 1 }).ok).toBe(false);
    expect(validateCheckout({ ...good, amount: 100_000_001 }).ok).toBe(false);
    expect(validateCheckout({ ...good, amount: MIN_AMOUNT_MINOR }).ok).toBe(true);
  });

  it("normalises currency and never invents a provider", () => {
    const checked = validateCheckout({ ...good, provider: "razorpay" });
    expect(checked.ok).toBe(true);
    const body = toPlatformBody(checked.value!);
    expect(body.currency).toBe("INR");
    // The caller's provider preference is dropped: routing is the permission gate's.
    expect(body).not.toHaveProperty("provider");
    expect(body).not.toHaveProperty("pan");
  });

  it("requires a reference so the payment can be found later", () => {
    expect(validateCheckout({ ...good, reference: "" }).ok).toBe(false);
  });
});

describe("platform answers", () => {
  it("treats a permission refusal as an answer, not an outage", () => {
    const out = classify(422, { code: "no_eligible_provider", message: "no provider is permitted for this method" });
    expect(out.kind).toBe("refused");
  });

  it("treats a 200 as a replay, so a retry is not reported as a new payment", () => {
    expect(classify(200, { id: "pay_1" }).kind).toBe("replayed");
    expect(classify(201, { id: "pay_1" }).kind).toBe("created");
  });

  it("treats 5xx as unknown, because the payment may exist", () => {
    expect(classify(503, {}).kind).toBe("unknown");
    expect(classify(500, {}).kind).toBe("unknown");
  });
});
