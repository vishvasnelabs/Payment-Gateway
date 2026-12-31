import { describe, it, expect } from "vitest";
import {
  ManualVerifier, PaytmBusinessVerifier, PaytmPgVerifier, PhonePePgVerifier,
  verifierRegistry, defaultVerifier,
} from "../src/upi_verifiers.js";
import type { Payment } from "../src/payments.js";

/**
 * The verifier adapters.
 *
 * The provider branches have never run against a live account — there are no credentials — so what is
 * tested here is the part that can be: status mapping, and the refusals. A wrong mapping silently
 * marks a paying customer unpaid, and a verifier that answers "not found" when it has no credentials is
 * worse than one that says nothing.
 */

const payment = { id: "pay_1", status: "PENDING_VERIFICATION", reference: "REF-1", amount: 10000 } as unknown as Payment;
const claim = { id: "utr_1", paymentId: "pay_1", utr: "123456789012", submittedBy: "api",
  submittedAt: "2026-12-12T00:00:00.000Z", outcome: "recorded" as const, note: "" };

describe("manual verifier", () => {
  it("is always configured, and never claims a verdict", async () => {
    const v = new ManualVerifier();
    expect(v.configured()).toBe(true);
    const out = await v.verify({ payment, claim, reference: "REF-1" });
    expect(out.verdict).toBe("ambiguous");
    expect(out.detail).toMatch(/bank statement/i);
  });
});

describe("Paytm for Business", () => {
  it("reports not_configured instead of guessing", async () => {
    const v = new PaytmBusinessVerifier({} as NodeJS.ProcessEnv);
    expect(v.configured()).toBe(false);
    const out = await v.verify({ payment, claim, reference: "REF-1" });
    expect(out.verdict).toBe("not_configured");
  });

  it("maps a success and a failure explicitly", async () => {
    const env = { PAYTM_BUSINESS_CLIENT_ID: "id", PAYTM_BUSINESS_CLIENT_SECRET: "secret" } as NodeJS.ProcessEnv;
    const ok = new PaytmBusinessVerifier(env);
    const success = await ok.verify({ payment, claim, reference: "REF-1",
      fetchImpl: (async () => new Response(JSON.stringify({ body: { txnStatus: "TXN_SUCCESS", orderId: "ORD-1" } }), { status: 200 })) as unknown as typeof fetch });
    expect(success).toMatchObject({ verdict: "verified", providerRef: "ORD-1" });

    const failed = await ok.verify({ payment, claim, reference: "REF-1",
      fetchImpl: (async () => new Response(JSON.stringify({ body: { txnStatus: "TXN_FAILURE" } }), { status: 200 })) as unknown as typeof fetch });
    expect(failed.verdict).toBe("not_found");
  });

  it("an unmapped status is ambiguous, never failed", async () => {
    const env = { PAYTM_BUSINESS_CLIENT_ID: "id", PAYTM_BUSINESS_CLIENT_SECRET: "secret" } as NodeJS.ProcessEnv;
    const out = await new PaytmBusinessVerifier(env).verify({ payment, claim, reference: "REF-1",
      fetchImpl: (async () => new Response(JSON.stringify({ body: { txnStatus: "WAT" } }), { status: 200 })) as unknown as typeof fetch });
    expect(out.verdict).toBe("ambiguous");
    expect(out.detail).toMatch(/unmapped/i);
  });

  it("a network failure is unreachable, not not_found", async () => {
    const env = { PAYTM_BUSINESS_CLIENT_ID: "id", PAYTM_BUSINESS_CLIENT_SECRET: "secret" } as NodeJS.ProcessEnv;
    const out = await new PaytmBusinessVerifier(env).verify({ payment, claim, reference: "REF-1",
      fetchImpl: (async () => { throw new Error("ECONNREFUSED"); }) as unknown as typeof fetch });
    expect(out.verdict).toBe("unreachable");
    expect(out.detail).toMatch(/claim stays open/i);
  });

  it("an HTTP error is ambiguous, because the provider did not answer the question", async () => {
    const env = { PAYTM_BUSINESS_CLIENT_ID: "id", PAYTM_BUSINESS_CLIENT_SECRET: "secret" } as NodeJS.ProcessEnv;
    const out = await new PaytmBusinessVerifier(env).verify({ payment, claim, reference: "REF-1",
      fetchImpl: (async () => new Response("{}", { status: 502 })) as unknown as typeof fetch });
    expect(out.verdict).toBe("ambiguous");
  });
});

describe("Paytm PG and PhonePe PG", () => {
  it("both refuse without credentials", async () => {
    for (const v of [new PaytmPgVerifier({} as NodeJS.ProcessEnv), new PhonePePgVerifier({} as NodeJS.ProcessEnv)]) {
      expect(v.configured()).toBe(false);
      expect((await v.verify({ payment, claim, reference: "REF-1" })).verdict).toBe("not_configured");
    }
  });

  it("PhonePe signs its status read", async () => {
    const env = { PHONEPE_MERCHANT_ID: "MID", PHONEPE_SALT_KEY: "salt", PHONEPE_SALT_INDEX: "1" } as NodeJS.ProcessEnv;
    let headers: Record<string, string> = {};
    const out = await new PhonePePgVerifier(env).verify({ payment, claim, reference: "REF-1",
      fetchImpl: (async (_u: string | URL, init?: RequestInit) => {
        headers = init?.headers as Record<string, string>;
        return new Response(JSON.stringify({ success: true, code: "PAYMENT_SUCCESS", data: { transactionId: "TXN-1" } }), { status: 200 });
      }) as unknown as typeof fetch });
    expect(out.verdict).toBe("verified");
    // SHA256(path + salt) ### index — the provider's documented scheme.
    expect(headers["X-VERIFY"]).toMatch(/^[a-f0-9]{64}###1$/);
  });
});

describe("registry", () => {
  it("lists the human fallback first and never invents a configured automated verifier", () => {
    const reg = verifierRegistry({} as NodeJS.ProcessEnv);
    expect(reg.map((v) => v.id)).toEqual(["manual", "paytm_business", "paytm_pg", "phonepe_pg"]);
    expect(reg.filter((v) => v.automated).every((v) => !v.configured())).toBe(true);
    expect(defaultVerifier({} as NodeJS.ProcessEnv).id).toBe("manual");
  });

  it("prefers a configured automated verifier when one exists", () => {
    const env = { PAYTM_PG_MID: "mid", PAYTM_PG_KEY: "key" } as NodeJS.ProcessEnv;
    expect(defaultVerifier(env).id).toBe("paytm_pg");
  });
});
