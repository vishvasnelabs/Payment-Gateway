import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { Checkout } from "../src/screens/Checkout.js";

/**
 * The old direct-provider checkout form (method picker + Return URL) was merged into the
 * two collection choices. Keep the absence pinned so a future refactor does not reintroduce
 * a return-URL input without the domain-allowlist refusals it needed.
 */

beforeEach(() => {
  vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL) => {
    const url = String(input);
    const json = (b: unknown) => new Response(JSON.stringify(b), { status: 200, headers: { "content-type": "application/json" } });
    if (url.includes("/api/collect/options")) {
      return json({
        source: "demo",
        qr: { available: true, reason: null, vpas: [{ id: "vpa_1", vpa: "nelabs.collect@okhdfcbank", label: "Store", holderName: "Nelabs Retail LLP", evidenceRef: "LETTER-1", accepting: true }] },
        hostedLink: { available: true, reason: null, providers: ["razorpay"] },
      });
    }
    if (url.includes("/api/payment-links")) return json({ source: "demo", links: [] });
    throw new Error(`no stub for ${url}`);
  }));
});
afterEach(() => vi.unstubAllGlobals());

describe("merged Take a payment screen", () => {
  it("no longer renders a direct-provider method picker or a Return URL input", async () => {
    render(<MemoryRouter initialEntries={["/checkout"]}><Checkout meta={null} /></MemoryRouter>);
    expect(await screen.findByRole("button", { name: /at counter — qr code/i })).toBeInTheDocument();
    expect(screen.queryByLabelText(/return URL/i)).toBeNull();
    expect(screen.queryByLabelText(/^payment method$/i)).toBeNull();
  });

  it("keeps both collection choices on the same page as the link history", async () => {
    render(<MemoryRouter initialEntries={["/checkout"]}><Checkout meta={null} /></MemoryRouter>);
    expect(await screen.findByRole("button", { name: /send hosted payment link/i })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: /hosted payment link history/i })).toBeInTheDocument();
  });
});
