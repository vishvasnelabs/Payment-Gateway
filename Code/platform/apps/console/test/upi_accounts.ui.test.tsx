import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { UpiAdapter } from "../src/screens/UpiAdapter.js";

/**
 * Collection accounts, on the screen.
 *
 * The account table must show what it derives (today's takings, the limit and whether it is full), and
 * the two switches must send the platform's own vocabulary — `accepting`, `is_default` — not UI words.
 */

let patches: Array<{ url: string; body: Record<string, unknown> }> = [];

const vpas = {
  source: "demo",
  vpas: [
    { id: "v1", vpa: "shop@okhdfcbank", label: "Store", holderName: "Nelabs", evidenceKind: "provider_letter",
      evidenceRef: "L1", status: "active", createdAt: "2026-11-20T09:15:00.000Z", revokedAt: null,
      accepting: true, isDefault: true, dailyLimitMinor: 5_000_000, usedTodayMinor: 5_000_000 },
    { id: "v2", vpa: "shop@okicici", label: "Online", holderName: "Nelabs", evidenceKind: "merchant_authorisation",
      evidenceRef: "M1", status: "active", createdAt: "2026-12-02T12:40:00.000Z", revokedAt: null,
      accepting: true, isDefault: false, dailyLimitMinor: null, usedTodayMinor: 0 },
  ],
};

beforeEach(() => {
  patches = [];
  vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const json = (b: unknown) => new Response(JSON.stringify(b), { status: 200, headers: { "content-type": "application/json" } });
    if (url.includes("/api/upi/vpas") && init?.method === "PATCH") {
      patches.push({ url, body: JSON.parse(String(init.body)) as Record<string, unknown> });
      return json({ data: {} });
    }
    if (url.includes("/api/upi/vpas")) return json(vpas);
    if (url.includes("/api/upi-adapter")) return json({ source: "demo", generatedAt: "", capabilities: [], verifiers: [], note: "" });
    if (url.includes("/api/upi/connections")) return json({ data: [] });
    if (url.includes("/api/upi/verifiers")) return json({ data: [], automated_configured: 0, note: "" });
    if (url.includes("/api/upi/utr-claims")) return json({ data: [], totals: { claims: 0, payments: 0, open: 0 } });
    return json({ data: [] });
  }));
});
afterEach(() => vi.unstubAllGlobals());

const mount = () => render(<MemoryRouter><UpiAdapter meta={null} /></MemoryRouter>);

describe("collection accounts", () => {
  it("shows today's takings against the limit, and marks a full account", async () => {
    mount();
    const row = (await screen.findByText("shop@okhdfcbank")).closest("tr")!;
    expect(within(row).getByText(/full/i)).toBeInTheDocument();
    expect(within(row).getByText("default")).toBeInTheDocument();
    const other = screen.getByText("shop@okicici").closest("tr")!;
    expect(within(other).getByText(/no limit/i)).toBeInTheDocument();
  });

  it("pauses with the platform's word, not a UI invention", async () => {
    mount();
    const row = (await screen.findByText("shop@okhdfcbank")).closest("tr")!;
    await userEvent.click(within(row).getByRole("button", { name: /^Pause$/i }));
    await waitFor(() => expect(patches).toHaveLength(1));
    expect(patches[0]!.body).toEqual({ accepting: false });
  });

  it("makes another account the default from its row", async () => {
    mount();
    const row = (await screen.findByText("shop@okicici")).closest("tr")!;
    await userEvent.click(within(row).getByRole("button", { name: /Default/i }));
    await waitFor(() => expect(patches).toHaveLength(1));
    expect(patches[0]!.body).toEqual({ is_default: true });
  });
});
