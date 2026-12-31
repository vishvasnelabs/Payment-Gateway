import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { PaymentDetail } from "../src/screens/PaymentDetail.js";

/**
 * Payment detail for a payment collected to the merchant's own UPI ID (provider upi_vpa).
 * There is no provider to verify with; the screen shows the collection account, the request link,
 * the evidence stage, and keeps the UTR/review actions honest about not settling the payment.
 */

const json = (body: unknown) =>
  new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" } });

const baseDetail = {
  source: "live" as const,
  generatedAt: "2026-12-16T10:00:00.000Z",
  payment: {
    id: "pay_upi_1", status: "CREATED", amount: 100, currency: "INR",
    method: "upi_collect", provider: "upi_vpa", reference: "Order 1042",
    createdAt: "2026-12-16T09:00:00.000Z", refunded: 0,
  },
  upiCollection: { vpa: "shop@okhdfcbank", holderName: "Shop LLP", label: "Store" },
  decision: { payment_id: "pay_upi_1", then: "upi_vpa", now: "upi_vpa", drift: false, eligibleNow: ["upi_vpa"], excludedNow: [] },
  decisionUnavailable: false,
  refunds: [],
  refundsUnavailable: false,
  timeline: [{ at: "2026-12-16T09:00:00.000Z", label: "Payment created", detail: "Recorded on the platform" }],
};

let history: unknown = { source: "live", generatedAt: "2026-12-16T10:00:00.000Z", claims: [], events: [], attempts: null };

beforeEach(() => {
  history = { source: "live", generatedAt: "2026-12-16T10:00:00.000Z", claims: [], events: [], attempts: null };
  vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL) => {
    const url = String(input);
    if (url.includes("/verification-history")) return json(history);
    if (url.includes("/api/payments/")) return json(baseDetail);
    return json({});
  }));
});
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

const renderAt = (path = "/payments/pay_upi_1") =>
  render(
    <MemoryRouter initialEntries={[path]}>
      <Routes><Route path="/payments/:id" element={<PaymentDetail meta={null} />} /></Routes>
    </MemoryRouter>,
  );

describe("Payment detail · own UPI collection", () => {
  it("shows the UPI collection account, a readable request link, and no provider verify button", async () => {
    renderAt();
    const heading = await screen.findByRole("heading", { name: "UPI collection" });
    const card = heading.closest(".card") as HTMLElement;
    expect(within(card).getByText("shop@okhdfcbank")).toBeInTheDocument();
    expect(within(card).getByText("Shop LLP")).toBeInTheDocument();
    expect(within(card).getByText("Awaiting payment")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Verify with provider/i })).toBeNull();
    const open = within(card).getByRole("link", { name: /Open in UPI app/i });
    expect(open.getAttribute("href")).toBe(
      "upi://pay?pa=shop%40okhdfcbank&pn=Shop+LLP&am=1.00&cu=INR&tn=Order+1042");
    expect(screen.getByRole("heading", { name: /Bank reference \(UTR\)/i })).toBeInTheDocument();
    expect(screen.getByText(/For a payment to your own UPI ID, confirming this in your bank statement/i)).toBeInTheDocument();
  });

  it("labels the evidence stage from the history without claiming the payment settled", async () => {
    history = {
      source: "live", generatedAt: "2026-12-16T10:05:00.000Z",
      payment_id: "pay_upi_1", status: "CREATED",
      claims: [{ id: "c1", utr: "123456789012", submittedBy: "key_x",
        submittedAt: "2026-12-16T10:01:00.000Z", outcome: "recorded", review: null }],
      events: [
        { at: "2026-12-16T10:01:00.000Z", action: "utr.submitted", actor: "key_x", after: { outcome: "recorded" } },
        { at: "2026-12-16T10:02:00.000Z", action: "payment.manual_review", actor: "vishvasnelabs@gmail.com",
          after: { outcome: "confirmed", note: "seen in HDFC statement" } },
      ],
      attempts: null,
    };
    renderAt();
    const heading = await screen.findByRole("heading", { name: "UPI collection" });
    const card = heading.closest(".card") as HTMLElement;
    expect(await within(card).findByText("Confirmed against statement")).toBeInTheDocument();
    expect(within(card).getByText(/confirmed · vishvasnelabs@gmail.com/)).toBeInTheDocument();
    expect(within(card).getByText(/seen in HDFC statement/)).toBeInTheDocument();
    expect(screen.getByText(/the payment status is not set by\s+a human review/i)).toBeInTheDocument();
  });
});
