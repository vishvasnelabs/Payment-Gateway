import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { PaymentDetail } from "../src/screens/PaymentDetail.js";

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

const detail = (status: string) => ({
  source: "live", generatedAt: new Date().toISOString(),
  payment: { id: "pay_1", status, amount: 50_000, currency: "INR", method: "upi_collect",
    provider: "razorpay", reference: "INV-1", createdAt: "2026-12-08T10:00:00.000Z", refunded: 0 },
  decision: null, decisionUnavailable: true, refunds: [], refundsUnavailable: false,
  timeline: [], verification: [],
});

let current = detail("PENDING_VERIFICATION");
beforeEach(() => {
  current = detail("PENDING_VERIFICATION");   // test 2 mutates it; each test starts clean
  vi.stubGlobal("fetch", vi.fn(async () => json(current)));
});
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

const renderAt = () => render(
  <MemoryRouter initialEntries={["/payments/pay_1"]}>
    <Routes><Route path="/payments/:id" element={<PaymentDetail meta={null} />} /></Routes>
  </MemoryRouter>,
);

describe("UTR entry", () => {
  it("offers the field only while the payment is awaiting an answer", async () => {
    renderAt();
    expect(await screen.findByLabelText(/^UTR$/i)).toBeTruthy();
  });

  it("does not offer it once the money has moved or failed", async () => {
    for (const status of ["SUCCEEDED", "FAILED", "REVERSED"]) {
      current = detail(status);
      const { unmount } = renderAt();
      await screen.findByText(/payment information/i);
      expect(screen.queryByLabelText(/^UTR$/i), status).toBeNull();
      unmount();
    }
  });

  it("says a UTR is a reference, not a settlement", async () => {
    renderAt();
    await screen.findByLabelText(/^UTR$/i);
    // The copy must not let a merchant read "recorded" as "paid".
    expect(screen.getByText(/does not mark the payment paid/i)).toBeTruthy();
  });
});
