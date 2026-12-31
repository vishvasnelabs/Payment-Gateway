import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { UpiAdapter } from "../src/screens/UpiAdapter.js";

/**
 * The Verification card is the single place UTR claims live on UPI collections.
 * The old Advanced UTR queue (and its bulk-pass button) was removed as a duplicate; a claim
 * is shown with its payment link, age and explicit Owner manual actions — never a second copy.
 */

const submittedAt = new Date(Date.now() - 900 * 60_000).toISOString();
const payment = {
  id: "pay_q1", amount: 10000, status: "CREATED", method: "upi_collect", provider: "upi_vpa",
  reference: "INV-Q1", createdAt: submittedAt, vpa: "shop@okhdfcbank",
};
const claim = {
  id: "c1", payment_id: "pay_q1", utr: "111111111111", submitted_by: "customer_page",
  submitted_at: submittedAt, outcome: "recorded", payment_status: "CREATED",
};

beforeEach(() => {
  vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL) => {
    const url = String(input);
    const json = (b: unknown) => new Response(JSON.stringify(b), { status: 200, headers: { "content-type": "application/json" } });
    if (url.includes("/api/upi/verification")) return json({ source: "demo", payments: [payment], claims: [claim], resolutions: [] });
    if (url.includes("/api/upi/vpas")) return json({ vpas: [] });
    if (url.includes("/api/upi/verifiers")) return json({ data: [], automated_configured: 0, note: "none" });
    if (url.includes("/api/upi/settings")) return json({ source: "demo", auto_switch: false });
    if (url.includes("/api/upi/connections")) return json({ data: [] });
    if (url.includes("/api/upi-adapter")) return json({ source: "demo", generatedAt: new Date().toISOString(), capabilities: [], verifiers: [], note: "demo" });
    return json({ data: [] });
  }));
});
afterEach(() => vi.unstubAllGlobals());

const mount = () => render(<MemoryRouter><UpiAdapter meta={null} /></MemoryRouter>);

describe("claims queue in Verification", () => {
  it("shows the claim once with its payment link and age", async () => {
    mount();
    const heading = await screen.findByRole("heading", { name: /^Verification$/i });
    const panel = heading.closest("section") as HTMLElement;
    expect(within(panel).getByText("111111111111")).toBeInTheDocument();
    const links = within(panel).getAllByRole("link", { name: "pay_q1" });
    expect(links.length).toBeGreaterThanOrEqual(1);
    expect(links[0]).toHaveAttribute("href", "/payments/pay_q1");
    expect(within(panel).getAllByText(/15h ago|14h ago|900m ago/i).length).toBeGreaterThan(0);
  });

  it("has no duplicate Advanced queue or bulk button; manual actions remain explicit", async () => {
    mount();
    const heading = await screen.findByRole("heading", { name: /^Verification$/i });
    const panel = heading.closest("section") as HTMLElement;
    expect(screen.queryByText(/Advanced — UTR verification queue/i)).toBeNull();
    expect(screen.queryByRole("heading", { name: /verification queue — UTR claims/i })).toBeNull();
    expect(screen.queryByRole("button", { name: /Recheck all unanswered/i })).toBeNull();
    expect(within(panel).getByRole("button", { name: /approve utr/i })).toBeInTheDocument();
    expect(within(panel).getByRole("button", { name: /reject utr/i })).toBeInTheDocument();
    expect(within(panel).queryByRole("button", { name: /verify now/i })).toBeNull();
  });
});
