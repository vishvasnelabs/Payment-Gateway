import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render as rtlRender, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Routes, Route } from "react-router-dom";
import { PaymentDetail } from "../src/screens/PaymentDetail.js";

/**
 * The verification-history card.
 *
 * Two claims: the timeline is assembled from what is recorded (claims with verdicts, attempts), and a
 * manual review is recorded with a name without touching the payment — the card says so, and the
 * status pill does not move.
 */

const render = () =>
  rtlRender(
    <MemoryRouter initialEntries={["/payments/pay_h1"]}>
      <Routes><Route path="/payments/:id" element={<PaymentDetail meta={null} />} /></Routes>
    </MemoryRouter>,
  );

const detail = {
  source: "demo", generatedAt: new Date().toISOString(),
  payment: { id: "pay_h1", status: "PENDING_VERIFICATION", amount: 10000, currency: "INR",
    method: "upi_collect", provider: "razorpay", reference: "REF-H1", createdAt: new Date().toISOString(),
    refunded: 0, expired: false },
  decision: { then: "razorpay", now: "razorpay", drift: false },
  refunds: [], timeline: [], verification: [],
};

const history = {
  source: "demo", payment_id: "pay_h1", status: "PENDING_VERIFICATION", expired: false, expiresAt: null,
  attempts: { attempts: 3, escalated: false, since: new Date().toISOString(), nextAttemptAt: new Date().toISOString() },
  claims: [{ id: "c1", utr: "123456789012", submittedBy: "api", submittedAt: new Date().toISOString(),
    outcome: "recorded", review: { verdict: "ambiguous", verifier: "manual", detail: "no verifier", reviewedAt: new Date().toISOString() } }],
  events: [],
};

let posts: Array<Record<string, unknown>> = [];

beforeEach(() => {
  posts = [];
  vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const json = (b: unknown) => new Response(JSON.stringify(b), { status: 200, headers: { "content-type": "application/json" } });
    if (url.includes("/verification-history")) return json(history);
    if (url.includes("/review") && init?.method === "POST") {
      posts.push(JSON.parse(String(init.body)) as Record<string, unknown>);
      return json({ payment_id: "pay_h1", outcome: "confirmed", status: "PENDING_VERIFICATION", status_unchanged: true });
    }
    return json(detail);
  }));
});
afterEach(() => vi.unstubAllGlobals());

describe("verification history card", () => {
  it("shows the attempts and the claims with their verdict", async () => {
    render();
    expect(await screen.findByText(/3 automatic attempts/i)).toBeInTheDocument();
    expect(screen.getByText("123456789012")).toBeInTheDocument();
    expect(screen.getByText("ambiguous")).toBeInTheDocument();
  });

  it("records a review and says the payment did not move", async () => {
    render();
    await screen.findByText(/3 automatic attempts/i);
    await userEvent.selectOptions(screen.getByLabelText(/review outcome/i), "confirmed");
    await userEvent.type(screen.getByLabelText(/review note/i), "credit visible in statement");
    await userEvent.click(screen.getByRole("button", { name: /record review/i }));

    await waitFor(() => expect(posts).toHaveLength(1));
    expect(posts[0]).toEqual({ outcome: "confirmed", note: "credit visible in statement" });
    expect(await screen.findByText(/only a provider read settles it/i)).toBeInTheDocument();
  });
});
