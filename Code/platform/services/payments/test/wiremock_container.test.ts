import { describe, it, expect } from "vitest";
import { WireMockProviderClient } from "../test-support/wiremock/wiremock_provider.js";
import { UnknownOutcome } from "../src/engine.js";
import { EngineError } from "../src/engine_client.js";

/**
 * Optional integration tests against the real WireMock container.
 * Run with: WIREMOCK_BASE_URL=http://127.0.0.1:8099 npx vitest run test/wiremock_container.test.ts
 * or: test-support/wiremock/run_wiremock.sh test
 */
const baseUrl = process.env.WIREMOCK_BASE_URL;
const containerSuite = baseUrl ? describe : describe.skip;

function input(reference: string, idempotencyKey: string) {
  return {
    amount: 10_000, currency: "INR" as const, merchantId: "mch_wm", connector: "wiremock",
    reference, idempotencyKey,
  };
}

containerSuite("WireMock container provider contract (TEST ONLY)", () => {
  it("returns a successful provider payment for the default mapping", async () => {
    const client = new WireMockProviderClient({ baseUrl: baseUrl! });
    const res = await client.createPayment(input("ORDER-OK", "idem-wmc-ok"));
    expect(res).toMatchObject({ payment_id: "wm_pay_001", status: "succeeded", connector: "wiremock" });
  });

  it("returns pending status for the pending marker", async () => {
    const client = new WireMockProviderClient({ baseUrl: baseUrl! });
    const res = await client.createPayment(input("WM-PENDING", "idem-wmc-pending"));
    expect(res).toMatchObject({ payment_id: "wm_pay_pending_001", status: "pending" });
  });

  it("maps declined and bad-credential responses to EngineError (definite failure)", async () => {
    const client = new WireMockProviderClient({ baseUrl: baseUrl! });
    await expect(client.createPayment(input("WM-DECLINE", "idem-wmc-decline")))
      .rejects.toBeInstanceOf(EngineError);
    await expect(client.createPayment(input("WM-AUTH-FAIL", "idem-wmc-auth")))
      .rejects.toBeInstanceOf(EngineError);
  });

  it("maps 5xx, 503 and malformed JSON to UnknownOutcome", async () => {
    const client = new WireMockProviderClient({ baseUrl: baseUrl! });
    await expect(client.createPayment(input("WM-SERVER-ERROR", "idem-wmc-500")))
      .rejects.toBeInstanceOf(UnknownOutcome);
    await expect(client.createPayment(input("WM-UNAVAILABLE", "idem-wmc-503")))
      .rejects.toBeInstanceOf(UnknownOutcome);
    await expect(client.createPayment(input("WM-BAD-JSON", "idem-wmc-bad-json")))
      .rejects.toBeInstanceOf(UnknownOutcome);
  });

  it("maps a delayed provider response to UnknownOutcome at the client timeout", async () => {
    const client = new WireMockProviderClient({ baseUrl: baseUrl!, timeoutMs: 250 });
    await expect(client.createPayment(input("WM-TIMEOUT", "idem-wmc-timeout")))
      .rejects.toBeInstanceOf(UnknownOutcome);
  });
});
