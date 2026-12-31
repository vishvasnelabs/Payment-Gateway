import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { PaymentDetail } from "../src/screens/PaymentDetail.js";

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

/**
 * This fixture is the platform's real answer, captured from
 * GET /api/payments/pay_rM7eNHqroJz6. The screen used to expect
 * {chosen, eligible, excluded} and crashed with "Cannot read properties of
 * undefined (reading 'length')" on every live payment - a fixture in the old
 * shape is why the tests never caught it.
 */
const liveDetail = {
  source: "live",
  generatedAt: "2026-12-09T08:00:00.000Z",
  payment: {
    id: "pay_rM7eNHqroJz6", status: "FAILED", amount: 1500, currency: "INR",
    method: "upi_collect", provider: "razorpay", reference: "SMOKE-P6",
    createdAt: "2026-12-08T08:45:24.425Z", refunded: 0,
  },
  decision: {
    payment_id: "pay_rM7eNHqroJz6",
    then: "razorpay",
    now: null,
    drift: true,
    because: "no longer permitted: razorpay",
    eligibleNow: [],
    excludedNow: [{ provider: "razorpay", reason: "no_active_permission" }],
  },
  decisionUnavailable: false,
  refunds: [],
  refundsUnavailable: false,
  timeline: [{ at: "2026-12-08T08:45:24.425Z", label: "Payment created", detail: "Recorded on the platform" }],
};

beforeEach(() => {
  vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL) => {
    const url = String(input);
    if (url.includes("/api/payments/")) return json(liveDetail);
    throw new Error(`no stub for ${url}`);
  }));
});
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

const renderAt = (path = "/payments/pay_rM7eNHqroJz6") =>
  render(
    <MemoryRouter initialEntries={[path]}>
      <Routes><Route path="/payments/:id" element={<PaymentDetail meta={null} />} /></Routes>
    </MemoryRouter>,
  );

describe("Payment detail · live payload", () => {
  it("renders the platform's decision shape instead of crashing", async () => {
    renderAt();
    expect(await screen.findByText(/chosen at the time/i)).toBeTruthy();
    // The old shape would have thrown before reaching this text.
    expect(screen.queryByText(/could not be displayed/i)).toBeNull();
  });

  it("says nothing is permitted now rather than showing a blank choice", async () => {
    renderAt();
    await screen.findByText(/chosen at the time/i);
    expect(screen.getByText(/no provider is permitted now/i)).toBeTruthy();
    expect(screen.getByText(/would route differently now/i)).toBeTruthy();
    // The reason travels with the decision, so the merchant knows why.
    expect(screen.getByText(/no longer permitted: razorpay/i)).toBeTruthy();
  });

  it("treats a missing array as empty rather than throwing", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => json({ ...liveDetail, timeline: undefined, refunds: undefined })));
    renderAt();
    expect(await screen.findByText(/chosen at the time/i)).toBeTruthy();
    expect(screen.queryByText(/could not be displayed/i)).toBeNull();
  });
});
