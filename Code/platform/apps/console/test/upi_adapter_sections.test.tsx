import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render as rtlRender, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { UpiAdapter } from "../src/screens/UpiAdapter.js";

/**
 * The two sections added from the reference implementation's review surface.
 *
 * What is under test is honesty, not layout: the verifier list says what is configured (not what the
 * code could call), and the claims list shows the queue without offering to resolve it — a claim is
 * evidence, and only a provider read settles a payment.
 */

const render = (ui: React.ReactElement) =>
  rtlRender(<MemoryRouter initialEntries={["/connectors/upi"]}>{ui}</MemoryRouter>);

const adapter = {
  source: "demo" as const, generatedAt: new Date().toISOString(),
  capabilities: [
    { connector: "razorpay", collect: true, intent: false, qr: false, note: "UPI collect only." },
  ],
  verifiers: [], note: "Merchant-owned.",
};

const verifiers = {
  source: "demo" as const,
  data: [
    { id: "manual", label: "Manual UTR review", automated: false, configured: true,
      needs: "the bank statement and a person", note: "A person confirms the reference." },
    { id: "paytm_business", label: "Paytm for Business", automated: true, configured: false,
      needs: "the merchant's Paytm for Business API credentials", note: "Reads order status." },
  ],
  automated_configured: 0,
  note: "No automated verifier is configured, so claims stay open until someone checks them.",
};

const verification = {
  source: "demo" as const,
  payments: [
    { id: "pay_a1", amount: 10000, status: "CREATED", method: "upi_collect", provider: "upi_vpa",
      reference: "INV-TEST", createdAt: "2026-12-12T06:00:00.000Z", vpa: "shop@okhdfcbank" },
  ],
  claims: [
    { id: "c1", payment_id: "pay_a1", utr: "111111111112", submitted_by: "customer_page",
      submitted_at: "2026-12-12T06:00:00.000Z", outcome: "recorded", payment_status: "CREATED" },
  ],
  resolutions: [],
};

beforeEach(() => {
  vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL) => {
    const url = String(input);
    const json = (b: unknown) => new Response(JSON.stringify(b), { status: 200, headers: { "content-type": "application/json" } });
    if (url.startsWith("/api/upi-adapter")) return json(adapter);
    if (url.startsWith("/api/upi/vpas")) return json({ vpas: [] });
    if (url.startsWith("/api/upi/verifiers")) return json(verifiers);
    if (url.startsWith("/api/upi/settings")) return json({ source: "demo", auto_switch: false });
    if (url.startsWith("/api/upi/verification")) return json(verification);
    return json({});
  }));
});
afterEach(() => vi.unstubAllGlobals());

describe("UPI adapter — verifier readiness", () => {
  it("says which verifiers are configured, and that claims stay open without one", async () => {
    render(<UpiAdapter meta={null} />);
    const heading = await screen.findByRole("heading", { name: /connections, and what can verify them/i });
    const panel = heading.closest(".panel") as HTMLElement;

    expect(within(panel).getByText("Manual UTR review")).toBeInTheDocument();
    expect(within(panel).getByText("Configured")).toBeInTheDocument();
    expect(within(panel).getByText("Not configured")).toBeInTheDocument();
    expect(within(panel).getByText(/claims stay open until someone checks them/i)).toBeInTheDocument();
    // It reports state, not a shopping list of integrations.
    expect(within(panel).getByText(/Paytm for Business API credentials/)).toBeInTheDocument();
  });
});

describe("UPI adapter — Verification", () => {
  it("shows payments and UTR claims once in the Verification card", async () => {
    render(<UpiAdapter meta={null} />);
    const heading = await screen.findByRole("heading", { name: /^Verification$/i });
    const panel = heading.closest("section") as HTMLElement;
    expect(within(panel).getByRole("heading", { name: /payments awaiting verification/i })).toBeInTheDocument();
    expect(within(panel).getByRole("heading", { name: /utr claims/i })).toBeInTheDocument();
    expect(within(panel).getByText("INV-TEST")).toBeInTheDocument();
    expect(within(panel).getByText("111111111112")).toBeInTheDocument();
  });

  it("does not render a duplicate Advanced UTR verification queue", async () => {
    render(<UpiAdapter meta={null} />);
    await screen.findByRole("heading", { name: /^Verification$/i });
    expect(screen.queryByText(/Advanced — UTR verification queue/i)).toBeNull();
    expect(screen.queryByRole("heading", { name: /verification queue — UTR claims/i })).toBeNull();
  });

  it("offers Verify now only when an automated verifier is configured", async () => {
    render(<UpiAdapter meta={null} />);
    const heading = await screen.findByRole("heading", { name: /^Verification$/i });
    const panel = heading.closest("section") as HTMLElement;
    // The fixture configures no automated verifier, so there is nothing to ask.
    expect(within(panel).queryByRole("button", { name: /verify now/i })).toBeNull();
    // Manual resolution stays explicit and permissioned (Owner default in tests).
    expect(within(panel).getAllByRole("button", { name: /approve utr/i }).length).toBeGreaterThan(0);
  });
});

describe("UPI adapter — the order of the page", () => {
  it("puts the Advanced automated UPI connections card first, then UPI IDs and verification", async () => {
    render(<UpiAdapter meta={null} />);
    expect(await screen.findByRole("heading", { name: /get paid by upi/i })).toBeInTheDocument();
    const headings = screen.getAllByRole("heading", { level: 2 }).map((h) => h.textContent ?? "");
    const at = (re: RegExp) => headings.findIndex((t) => re.test(t));
    // The Automated UPI connections & verifiers card is first, above the UPI ID manager.
    expect(at(/providers that can take upi/i)).toBe(0);
    expect(at(/connections, and what can verify them/i)).toBeGreaterThan(0);
    expect(at(/your upi ids/i)).toBeGreaterThan(at(/connections, and what can verify them/i));
    expect(at(/verification/i)).toBeGreaterThan(at(/your upi ids/i));
    // Collecting moved to the merged Take a payment page; no second mini-form here.
    expect(at(/collect a payment/i)).toBe(-1);
    expect(screen.getByRole("link", { name: /take a payment/i })).toHaveAttribute("href", "/checkout");
    expect(at(/verification queue/i)).toBe(-1);
  });

  it("keeps the automated connections card collapsed under Advanced and has no duplicate queue", async () => {
    render(<UpiAdapter meta={null} />);
    const connections = (await screen.findByText(/Advanced — automated UPI connections and verifiers/i)).closest("details")!;
    expect(connections.open).toBe(false);
    expect(screen.queryByText(/Advanced — UTR verification queue/i)).toBeNull();
  });

  it("offers a Connect action on a provider that is not connected", async () => {
    render(<UpiAdapter meta={null} />);
    const table = (await screen.findByRole("heading", { name: /providers that can take upi/i })).closest(".panel")!;
    const links = within(table as HTMLElement).getAllByRole("link", { name: /^(connect|re-verify)$/i });
    expect(links.length).toBeGreaterThan(0);
    expect(links[0]).toHaveAttribute("href", "/connectors/upi-adapter/connect");
  });
});
