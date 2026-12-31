import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { Checkout } from "../src/screens/Checkout.js";

/**
 * Take a payment's provider/option flow:
 *   mode → amount → ranked eligible options → manual or Auto selection → QR / hosted link.
 * The tests pin that Auto asks the server, manual selection sends the chosen provider, provider
 * QR is labelled as a hosted checkout QR (not direct UPI QR), fees are estimates, and an
 * unsupported provider (Cashfree here) is visibly disabled rather than offered.
 */

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

const vpa = {
  id: "vpa_1", vpa: "nelabs.collect@okhdfcbank", label: "Store collections",
  holderName: "Nelabs Retail LLP", evidenceRef: "LETTER-1", accepting: true,
};
const linkResponse = {
  source: "demo",
  link: { id: "plink_demo_auto", url: "http://localhost:8787/pay/signed-demo", amount: 49900,
    description: "Option test", status: "active", createdAt: new Date().toISOString(),
    paidAt: null, paymentId: null, provider: "razorpay", providerName: "Razorpay", estimatedFeeMinor: 998 },
  provider: "razorpay", provider_name: "Razorpay", channel: "hosted_checkout_qr",
  estimated_fee_minor: 998, qrSvg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><path d="M0 0h10v10H0z"/></svg>',
  selection: { mode: "auto", policy: "balanced", reason: "Best balanced value from demo ledger.",
    option_id: "provider:razorpay", provider: "razorpay", provider_name: "Razorpay", channel: "hosted_checkout_qr" },
};
const qrResponse = {
  source: "demo", simulated: true,
  payment: { id: "pay_demo_qr1", status: "CREATED", expiresAt: new Date(Date.now() + 900_000).toISOString() },
  uri: "upi://pay?pa=nelabs.collect%40okhdfcbank&am=499.00&cu=INR",
  qrSvg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><path d="M0 0h10v10H0z"/></svg>',
  shareUrl: "http://localhost:8787/pay/signed-qr", vpa: vpa.vpa, holder_name: vpa.holderName,
};

let qrCalls: Array<{ url: string; body: Record<string, unknown> }> = [];
let linkCalls: Array<Record<string, unknown>> = [];

function optionsFor(url: string) {
  const q = new URL(url, "http://localhost").searchParams;
  const mode = q.get("mode") === "link" ? "link" : "qr";
  const amount = q.get("amount_minor") ? Number(q.get("amount_minor")) : null;
  const opts: Array<Record<string, unknown>> = [];
  if (mode === "qr") {
    opts.push({
      id: "upi_vpa:vpa_1", kind: "upi_vpa", provider: "upi_vpa", providerName: "Own UPI ID",
      channel: "native_upi_qr", label: vpa.vpa, description: "Store collections · Direct to bank; no provider MDR",
      methods: ["UPI"], vpaId: "vpa_1", vpa: vpa.vpa, available: true, selectable: true, reason: null,
      fee: { rateBps: 0, fixedPaise: 0, configured: true, source: "direct",
        estimatedFeeMinor: amount ? 0 : null, estimatedNetMinor: amount },
      performance: { sample: 1, successRate: 1, sufficient: false, source: "ledger",
        note: "Only 1 decided payment — not enough history for performance ranking (needs 30)" },
      recommended: false, score: null,
    });
  }
  opts.push({
    id: "provider:razorpay", kind: "provider", provider: "razorpay", providerName: "Razorpay",
    channel: mode === "qr" ? "hosted_checkout_qr" : "hosted_link", label: "Razorpay",
    description: mode === "qr" ? "Hosted checkout QR — opens Razorpay checkout" : "Hosted payment link via Razorpay",
    methods: ["UPI collect", "Cards"], available: true, selectable: true, reason: null,
    fee: { rateBps: 200, fixedPaise: 0, configured: true, source: "demo",
      estimatedFeeMinor: amount ? Math.round(amount * 0.02) : null, estimatedNetMinor: amount ? amount - Math.round(amount * 0.02) : null },
    performance: { sample: 120, successRate: 0.96, sufficient: true, source: "demo", note: "96% success over 120 decided payments" },
    recommended: true, score: amount ? Math.round((amount - Math.round(amount * 0.02)) * 0.96 * 100) / 100 : null,
  });
  opts.push({
    id: "provider:cashfree", kind: "provider", provider: "cashfree", providerName: "Cashfree",
    channel: mode === "qr" ? "hosted_checkout_qr" : "hosted_link", label: "Cashfree",
    description: mode === "qr" ? "Hosted checkout QR — opens Cashfree checkout" : "Hosted payment link via Cashfree",
    methods: [], available: false, selectable: false,
    reason: "Cashfree is not supported in this build — no connector is installed.",
    fee: { rateBps: 195, fixedPaise: 0, configured: true, source: "demo",
      estimatedFeeMinor: amount ? Math.round(amount * 0.0195) : null, estimatedNetMinor: amount ? amount - Math.round(amount * 0.0195) : null },
    performance: { sample: 0, successRate: null, sufficient: false, source: "demo", note: "No history" },
    recommended: false, score: null,
  });
  return {
    source: "demo", mode, amountMinor: amount,
    qr: { available: true, reason: null, vpas: [vpa] },
    hostedLink: { available: true, reason: null, providers: ["razorpay"] },
    options: opts,
    recommendation: amount ? {
      optionId: "provider:razorpay", kind: "provider", provider: "razorpay", providerName: "Razorpay",
      channel: mode === "qr" ? "hosted_checkout_qr" : "hosted_link", label: "Razorpay",
      reason: "Best balanced value: estimated net with 96.0% observed success over 120 decided payments.",
      estimatedFeeMinor: Math.round(amount * 0.02), estimatedNetMinor: amount - Math.round(amount * 0.02),
      successRate: 0.96, sample: 120, policy: "balanced",
    } : null,
    policy: "balanced", note: amount ? null : "Enter an amount to see the best collection option.",
  };
}

beforeEach(() => {
  qrCalls = [];
  linkCalls = [];
  vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    if (url.includes("/api/collect/options")) return json(optionsFor(url));
    if (url.includes("/api/upi/vpas/") && init?.method === "POST") {
      qrCalls.push({ url, body: JSON.parse(String(init.body)) as Record<string, unknown> });
      return json(qrResponse);
    }
    if (url.includes("/api/payment-links") && init?.method === "POST") {
      const body = JSON.parse(String(init.body)) as Record<string, unknown>;
      linkCalls.push(body);
      const presentation = body.presentation === "qr" ? "qr" : "link";
      return json({ ...linkResponse, channel: presentation === "qr" ? "hosted_checkout_qr" : "hosted_link" }, 201);
    }
    if (url.includes("/api/payment-links")) return json({ source: "demo", links: [] });
    throw new Error(`no stub for ${url}`);
  }));
});
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

const meta = { source: "demo" as const, tenant: "t", providers: ["razorpay"], rows: 1,
  generatedAt: "", note: "Demo data." };
const mount = () => render(<MemoryRouter><Checkout meta={meta} /></MemoryRouter>);

describe("Take a payment — automatic and manual collection option selection", () => {
  it("shows ranked options, disables unsupported Cashfree, and creates a hosted-checkout QR when Auto picks a provider", async () => {
    mount();
    await screen.findByRole("button", { name: /at counter — qr code/i });
    await userEvent.type(screen.getByLabelText(/amount in rupees/i), "499");
    await userEvent.type(screen.getByLabelText(/reference or description/i), "Option test");

    expect(await screen.findByText(/Best balanced value: estimated net/i)).toBeInTheDocument();
    expect(screen.getByRole("radio", { name: /Cashfree/i })).toBeDisabled();
    expect(screen.getByText(/Cashfree is not supported in this build/i)).toBeInTheDocument();
    expect(screen.getAllByText(/Est\. fee ₹9\.98 · Est\. net ₹489\.02/).length).toBeGreaterThan(0);

    await userEvent.click(screen.getByRole("button", { name: /create qr request/i }));

    expect(await screen.findByRole("heading", { name: /demo hosted checkout qr/i })).toBeInTheDocument();
    expect(linkCalls).toHaveLength(1);
    expect(linkCalls[0]).toMatchObject({ amount: 49900, presentation: "qr", selection_mode: "auto", provider: "razorpay" });
    expect(screen.getByAltText(/Hosted checkout QR — opens Razorpay checkout/i)).toBeInTheDocument();
    expect(screen.queryByAltText(/^UPI payment QR$/i)).toBeNull();
    expect(screen.getByText(/not a direct UPI QR/i)).toBeInTheDocument();
    expect(qrCalls).toHaveLength(0);
  });

  it("creates a direct UPI QR when the merchant manually chooses an Own UPI ID", async () => {
    mount();
    await screen.findByRole("button", { name: /at counter — qr code/i });
    await userEvent.type(screen.getByLabelText(/amount in rupees/i), "499");
    await userEvent.click(await screen.findByRole("radio", { name: /Own UPI ID/i }));
    await userEvent.click(screen.getByRole("button", { name: /create qr request/i }));

    expect(await screen.findByAltText(/^UPI payment QR$/i)).toBeInTheDocument();
    expect(qrCalls).toHaveLength(1);
    expect(qrCalls[0]!.url).toContain("/api/upi/vpas/vpa_1/payment-uri");
    expect(qrCalls[0]!.body).toMatchObject({ amount: 49900, selection_mode: "manual" });
    expect(linkCalls).toHaveLength(0);
  });

  it("sends the manually chosen provider for a hosted payment link", async () => {
    mount();
    await userEvent.click(await screen.findByRole("button", { name: /send hosted payment link/i }));
    await waitFor(() => {
      const radios = screen.getAllByRole("radio", { name: /Razorpay/i });
      expect(radios.some((r) => (r as HTMLInputElement).value === "provider:razorpay")).toBe(true);
    });
    await userEvent.type(screen.getByLabelText(/amount in rupees/i), "499");
    await userEvent.type(screen.getByLabelText(/reference or description/i), "Option test");
    await userEvent.type(screen.getByLabelText(/customer mobile for whatsapp/i), "9876543210");
    const razorpayRadio = screen.getAllByRole("radio", { name: /Razorpay/i })
      .find((r) => (r as HTMLInputElement).value === "provider:razorpay")!;
    await userEvent.click(razorpayRadio);
    await userEvent.click(screen.getByRole("button", { name: /create payment link/i }));

    await screen.findByText(/demo payment link created/i);
    await waitFor(() => expect(linkCalls).toHaveLength(1));
    expect(linkCalls[0]).toMatchObject({ amount: 49900, presentation: "link", selection_mode: "manual", provider: "razorpay" });
    expect(screen.getAllByText("Razorpay").length).toBeGreaterThan(0);
    expect(screen.getAllByText(/Estimated fee/i).length).toBeGreaterThan(0);
  });

  it("keeps the legacy direct-UPI flow when the options API has no ranked options", async () => {
    vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.includes("/api/collect/options")) {
        return json({ source: "demo", qr: { available: true, reason: null, vpas: [vpa] },
          hostedLink: { available: true, reason: null, providers: ["razorpay"] } });
      }
      if (url.includes("/api/upi/vpas/") && init?.method === "POST") {
        qrCalls.push({ url, body: JSON.parse(String(init.body)) as Record<string, unknown> });
        return json(qrResponse);
      }
      if (url.includes("/api/payment-links")) return json({ source: "demo", links: [] });
      throw new Error(`no stub for ${url}`);
    }));
    mount();
    await screen.findByRole("button", { name: /at counter — qr code/i });
    expect(screen.getByLabelText(/collect to upi id/i)).toBeInTheDocument();
    await userEvent.type(screen.getByLabelText(/amount in rupees/i), "499");
    await userEvent.click(screen.getByRole("button", { name: /create qr request/i }));
    expect(await screen.findByAltText(/^UPI payment QR$/i)).toBeInTheDocument();
    expect(qrCalls).toHaveLength(1);
    expect(qrCalls[0]!.body).toMatchObject({ amount: 49900, expires_in: 900 });
  });
});
