import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { Notifications } from "../src/screens/Notifications.js";
import { RoutingDecisions } from "../src/screens/RoutingDecisions.js";

/**
 * Both pages are reads of things we already store: the audit trail, and the ledger's routing
 * decisions. The tests pin the honesty rules — an audit entry becomes a sentence, an
 * unrouted payment is named as such, and the page never offers an edit it cannot perform.
 */

const json = (b: unknown) => new Response(JSON.stringify(b), { status: 200, headers: { "content-type": "application/json" } });

const notifications = {
  source: "live", chain_ok: true,
  notifications: [{
    id: "utr.submitted:2026-12-10T07:21:09.936Z:pay_Ta-Moz3mmNDE",
    title: "UTR recorded as evidence", tone: "info", target: "pay_Ta-Moz3mmNDE",
    actor: "api", at: new Date(Date.now() - 60_000).toISOString(),
    detail: "utr: 123456789012 · outcome: recorded",
  }],
};

const decisions = {
  source: "demo", days: 30, strategy: "single provider, demo",
  decisions: [
    { paymentId: "pay_a", at: new Date(Date.now() - 120_000).toISOString(), amount: 150000, status: "SUCCEEDED", chosen: "razorpay", eligible: ["razorpay"], excluded: [{ provider: "paytm", reason: "no_permission" }] },
    { paymentId: "pay_b", at: new Date(Date.now() - 240_000).toISOString(), amount: 25000, status: "CREATED", chosen: "unrouted", eligible: [], excluded: [] },
  ],
};

beforeEach(() => {
  vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL) => {
    const url = String(input);
    if (url.includes("/api/notifications")) return json(notifications);
    if (url.includes("/api/routing-decisions")) return json(decisions);
    return json({ data: [] });
  }));
});
afterEach(() => vi.unstubAllGlobals());

const meta = { source: "live", tenant: "tnt_a", providers: [], rows: 2, generatedAt: "", note: "" } as never;

describe("notifications", () => {
  it("turns an audit row into a sentence, with the detail intact", async () => {
    render(<MemoryRouter><Notifications meta={meta} /></MemoryRouter>);
    expect(await screen.findByText("UTR recorded as evidence")).toBeInTheDocument();
    expect(screen.getByText(/utr: 123456789012/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "pay_Ta-Moz3mmNDE" })).toHaveAttribute("href", "/payments/pay_Ta-Moz3mmNDE");
  });

  it("says there is no delivery channel instead of implying one", async () => {
    render(<MemoryRouter><Notifications meta={meta} /></MemoryRouter>);
    expect(await screen.findByText(/does not claim to have notified anyone/i)).toBeInTheDocument();
  });
});

describe("routing decisions", () => {
  it("reports the engine's choice, its exclusions, and refuses to imply it can edit", async () => {
    render(<MemoryRouter><RoutingDecisions meta={{ ...(meta as object), source: "demo" } as never} /></MemoryRouter>);
    expect((await screen.findAllByText("razorpay")).length).toBeGreaterThan(0);
    expect(screen.getByText(/no permission/)).toBeInTheDocument();
    expect(screen.getByText(/does not write to it yet/i)).toBeInTheDocument();
  });

  it("names an unrouted payment as such rather than picking a provider", async () => {
    render(<MemoryRouter><RoutingDecisions meta={{ ...(meta as object), source: "demo" } as never} /></MemoryRouter>);
    const tags = await screen.findAllByText("unrouted");
    expect(tags.length).toBeGreaterThan(0);
  });
});
