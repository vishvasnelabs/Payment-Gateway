import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Routes, Route } from "react-router-dom";
import { Cost } from "../src/screens/Cost.js";
import { Team } from "../src/screens/Team.js";

/**
 * Cost and Team.
 *
 * Cost's rule is that a simulated figure must announce itself, and that a live deployment
 * refuses rather than borrowing demo rates. Team's rule is that the last owner cannot be
 * removed — the platform enforces it, and the page must not offer a button that will fail.
 */

const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { "content-type": "application/json" } });

const costPayload = {
  source: "demo", simulated: true,
  schedule: [{ provider: "razorpay", mdrBps: 200, fixedPaise: 0, methods: ["card"], note: "2.00%" }],
  note: "Simulated fee schedule.",
  totals: { payments: 10, volume: 1000000, cost: 20000, effectiveRate: 0.02, bestCost: 15000, savings: 5000, savingsShare: 0.25, movablePayments: 4 },
  byProvider: [{ provider: "razorpay", count: 10, volume: 1000000, cost: 20000, effectiveRate: 0.02, fee: { provider: "razorpay", mdrBps: 200, fixedPaise: 0, methods: ["card"], note: "" } }],
  cheapest: [{ provider: "phonepe", saving: 5000 }],
};

const teamPayload = {
  source: "demo",
  members: [
    { id: "u1", email: "owner@x.example", name: "Owner", role: "owner", status: "active", invitedBy: null, createdAt: new Date().toISOString(), lastActiveAt: null },
    { id: "u2", email: "ops@x.example", name: "Ops", role: "operator", status: "invited", invitedBy: "u1", createdAt: new Date().toISOString(), lastActiveAt: null },
  ],
};

let responses: Record<string, unknown>;

const costDeclared = {
  source: "demo", days: 30, provenance: "merchant_declared",
  note: "Estimated from the rates you declared, applied to the payments in this window.",
  providers: [
    { provider: "razorpay", count: 10, volume: 1000000, rateBps: 200, fixedPaise: 0, declaredBy: "demo", declaredAt: new Date().toISOString(), estimatedCost: 20000, effectiveRate: 0.02 },
  ],
  totals: { payments: 10, volume: 1000000, cost: 20000, unratedProviders: 0 },
};

const optPayload = {
  source: "demo", windowDays: 30, applied: false, note: "Estimated from the rates you declared.",
  best: { provider: "iatapay", rateBps: 180, fixedPaise: 0 },
  providers: [
    { provider: "razorpay", count: 100, volume: 1000000, decided: 100, successRate: 0.95, sample: "enough",
      permitted: true, rateBps: 200, fixedPaise: 0, estimatedCost: 20000, reason: null },
    { provider: "iatapay", count: 100, volume: 1000000, decided: 100, successRate: 0.9, sample: "enough",
      permitted: true, rateBps: 180, fixedPaise: 0, estimatedCost: 18000, reason: null },
    { provider: "cashfree", count: 5, volume: 50000, decided: 5, successRate: 1, sample: "thin",
      permitted: true, rateBps: null, fixedPaise: null, estimatedCost: null, reason: "no_declared_rate" },
  ],
  savings: { totalPaise: 2000, rows: [
    { provider: "razorpay", volume: 1000000, count: 100, currentPaise: 20000, bestPaise: 18000, savingPaise: 2000 },
    { provider: "iatapay", volume: 1000000, count: 100, currentPaise: 18000, bestPaise: 18000, savingPaise: 0 },
  ] },
  suggestion: {
    order: ["iatapay", "razorpay"],
    ranked: [
      { provider: "iatapay", costPerCollectedBps: 200, successRate: 0.9, decided: 100 },
      { provider: "razorpay", costPerCollectedBps: 211, successRate: 0.95, decided: 100 },
    ],
    excluded: [{ provider: "cashfree", reason: "no_declared_rate" }],
    insufficient: false, why: null,
  },
};
let routingPuts: Array<{ connectors: string[] }> = [];

beforeEach(() => {
  routingPuts = [];
  responses = { "/api/cost/optimisation": optPayload, "/api/cost": costDeclared,
    "/api/analytics/cost": costPayload, "/api/team": teamPayload };
  vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    if (url.includes("/api/routing/priority") && init?.method === "PUT") {
      const body = JSON.parse(String(init.body)) as { connectors: string[] };
      routingPuts.push(body);
      return json({ source: "demo", changed: true, connectors: body.connectors });
    }
    const key = Object.keys(responses).find((k) => url.includes(k));
    if (!key) throw new Error(`no stub for ${url}`);
    return json(responses[key]);
  }));
});
afterEach(() => vi.unstubAllGlobals());

const meta = { source: "demo", tenant: "t", providers: [], rows: 1, generatedAt: "", note: "" } as never;

describe("cost analytics", () => {
  it("calls every figure an estimate, and says why no exact figure exists", async () => {
    render(<MemoryRouter><Cost meta={meta} /></MemoryRouter>);
    expect(await screen.findByText(/Estimate, not an invoice/i)).toBeInTheDocument();
    expect(screen.getByText(/No provider reports what it charged/i)).toBeInTheDocument();
    expect(screen.getByText(/Why there is no exact figure/i)).toBeInTheDocument();
    // The reason, not a disclaimer: net_amount is money received, not money taken.
    expect(screen.getByText(/amount plus surcharge/i)).toBeInTheDocument();
  });

  it("prices an undeclared provider at nothing and counts it as unpriced", async () => {
    responses["/api/cost"] = {
      source: "demo", days: 30, provenance: "merchant_declared", note: "Estimated from declared rates.",
      providers: [
        { provider: "razorpay", count: 10, volume: 1000000, rateBps: 200, fixedPaise: 0, declaredBy: "demo", declaredAt: new Date().toISOString(), estimatedCost: 20000, effectiveRate: 0.02 },
        { provider: "cashfree", count: 4, volume: 400000, rateBps: null, fixedPaise: null, declaredBy: null, declaredAt: null, estimatedCost: null, effectiveRate: null },
      ],
      totals: { payments: 10, volume: 1000000, cost: 20000, unratedProviders: 1 },
    };
    render(<MemoryRouter><Cost meta={meta} /></MemoryRouter>);
    // "cashfree" also appears in the optimisation panel's exclusions; this assertion is about the rates table.
    const ratesPanel = (await screen.findByRole("heading", { name: /declared rates by provider/i })).closest(".panel")!;
    expect(within(ratesPanel as HTMLElement).getByText("cashfree")).toBeInTheDocument();
    const row = within(ratesPanel as HTMLElement).getByText("cashfree").closest("tr")!;
    expect(within(row).getByText("no rate")).toBeInTheDocument();
    // "—" and not ₹0.00: an unpriced provider is unknown, not free.
    expect(within(row).getAllByText("—").length).toBeGreaterThan(0);
    expect(within(row).queryByText(/₹0\.00/)).toBeNull();
    expect(screen.getByText(/their volume is not priced/i)).toBeInTheDocument();
  });

  it("sends a declaration as basis points and paise", async () => {
    const calls: Array<{ url: string; body: string }> = [];
    vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if ((init?.method ?? "GET") !== "GET") { calls.push({ url, body: String(init?.body) }); return json({}); }
      return json(responses["/api/cost"]);
    }));
    render(<MemoryRouter><Cost meta={meta} /></MemoryRouter>);
    await screen.findByText("razorpay");
    await userEvent.click(screen.getByRole("button", { name: /^Change$/ }));
    const rate = screen.getByLabelText(/Rate percent for razorpay/i);
    await userEvent.clear(rate);
    await userEvent.type(rate, "1.5");
    const fixed = screen.getByLabelText(/Fixed fee in rupees for razorpay/i);
    await userEvent.clear(fixed);
    await userEvent.type(fixed, "25");
    await userEvent.click(screen.getByRole("button", { name: /^Save$/ }));
    expect(calls[0]!.url).toContain("/api/fees/razorpay");
    expect(JSON.parse(calls[0]!.body)).toEqual({ rate_bps: 150, fixed_paise: 2500 });
  });
});

describe("team", () => {
  it("lists people with their role and state", async () => {
    render(<MemoryRouter><Team meta={meta} /></MemoryRouter>);
    expect(await screen.findByText("ops@x.example")).toBeInTheDocument();
    expect(screen.getByLabelText("Role for ops@x.example")).toHaveValue("operator");
    expect(screen.getAllByText("Invited").length).toBeGreaterThan(0);
  });

  it("does not offer to remove the only owner", async () => {
    render(<MemoryRouter><Team meta={meta} /></MemoryRouter>);
    await screen.findByText("owner@x.example");
    const row = screen.getByText("owner@x.example").closest("tr")!;
    const remove = within(row).getByRole("button", { name: /remove/i });
    expect(remove).toBeDisabled();
    expect(remove.getAttribute("title")).toMatch(/at least one owner/i);
  });

  it("shows the platform's refusal sentence when a role change is rejected", async () => {
    vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (init?.method === "PATCH") return json({ error: "forbidden_role", message: "only an owner may grant owner or admin" }, 403);
      return json(teamPayload);
    }));
    render(<MemoryRouter><Team meta={meta} /></MemoryRouter>);
    await screen.findByText("ops@x.example");
    await userEvent.selectOptions(screen.getByLabelText("Role for ops@x.example"), "admin");
    expect(await screen.findByText(/only an owner may grant owner or admin/i)).toBeInTheDocument();
  });
});

describe("provider health", () => {
  it("labels a thin sample instead of calling it healthy", async () => {
    const { ConnectorCategory } = await import("../src/screens/Connectors.js");
    responses["/api/connectors/catalogue"] = { source: "demo", providers: [
      { id: "razorpay", name: "Razorpay", category: "payment_processors", region: "India", methods: "cards", note: "", connected: true },
    ] };
    responses["/api/providers/health"] = { source: "demo", note: "No latency or uptime telemetry is collected.", providers: [
      { provider: "razorpay", count: 3, decided: 3, successRate: 1, signal: "thin_sample", inPaymentPath: true, category: "payment_processors", lastFailureAt: null },
    ] };
    // The chip is shown for a connected provider, so the connection list has to agree.
    responses["/api/providers"] = { source: "demo", providers: [
      { provider: "razorpay", status: "active", methods: ["card"], successRate: 1, category: "payment_processors" },
    ] };
    render(<MemoryRouter initialEntries={["/connectors/payment-processors"]}><Routes><Route path="/connectors/:category" element={<ConnectorCategory meta={meta} />} /></Routes></MemoryRouter>);
    expect(await screen.findByText(/Thin sample/i)).toBeInTheDocument();
    expect(screen.queryByText(/^Strong/)).not.toBeInTheDocument();
  });

  it("says where the health signal comes from, and what it does not include", async () => {
    const { ConnectorCategory } = await import("../src/screens/Connectors.js");
    responses["/api/connectors/catalogue"] = { source: "demo", providers: [] };
    responses["/api/providers/health"] = { source: "demo", note: "No latency or uptime telemetry is collected.", providers: [] };
    render(<MemoryRouter initialEntries={["/connectors/payment-processors"]}><Routes><Route path="/connectors/:category" element={<ConnectorCategory meta={meta} />} /></Routes></MemoryRouter>);
    expect(await screen.findByText(/No latency or uptime telemetry is collected/i)).toBeInTheDocument();
  });
});

describe("cost optimisation", () => {
  it("compares quotes against the cheapest permitted provider, and shows the difference per provider", async () => {
    render(<MemoryRouter><Cost meta={meta} /></MemoryRouter>);
    expect(await screen.findByRole("heading", { name: /where you could save/i })).toBeInTheDocument();
    const panel = screen.getByTestId("cost-savings");
    const row = (await within(panel).findByText("razorpay", { selector: "td" })).closest("tr")!;
    expect(row.textContent).toContain("₹200.00");
    expect(row.textContent).toContain("₹180.00");
    expect(row.textContent).toContain("₹20.00");
    expect(screen.getByText(/comparison of quotes, not a promise/i)).toBeInTheDocument();
  });

  it("ranks by cost per rupee collected and names why a provider was left out", async () => {
    render(<MemoryRouter><Cost meta={meta} /></MemoryRouter>);
    expect(await screen.findByRole("heading", { name: /cost-weighted routing order/i })).toBeInTheDocument();
    expect(screen.getByText(/no rate declared/i)).toBeInTheDocument();
    expect(screen.getByText(/divides the declared cost by the share/i)).toBeInTheDocument();
  });

  it("asks before applying, and only then sends the ranked list to routing", async () => {
    render(<MemoryRouter><Cost meta={meta} /></MemoryRouter>);
    const button = await screen.findByRole("button", { name: /set priority: iatapay → razorpay/i });
    expect(routingPuts).toHaveLength(0);
    await userEvent.click(button);
    // First click asks; nothing is written yet.
    expect(routingPuts).toHaveLength(0);
    expect(screen.getByRole("button", { name: /confirm — change routing priority/i })).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: /confirm — change routing priority/i }));
    await waitFor(() => expect(routingPuts).toEqual([{ connectors: ["iatapay", "razorpay"] }]));
    expect(await screen.findByText(/Routing priority set to iatapay → razorpay/i)).toBeInTheDocument();
  });

  it("says when there is nothing to compare rather than showing an empty table", async () => {
    responses["/api/cost/optimisation"] = { ...optPayload, best: null, savings: null,
      suggestion: { order: [], ranked: [], excluded: [], insufficient: true,
        why: "A routing order needs at least two providers that are permitted, have a declared rate and at least 20 decided payments each. There are not two." } };
    render(<MemoryRouter><Cost meta={meta} /></MemoryRouter>);
    expect(await screen.findByText(/no provider has both a declared rate and a permission/i)).toBeInTheDocument();
    expect(screen.getByText(/there are not two/i)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /set priority/i })).toBeNull();
  });
});
