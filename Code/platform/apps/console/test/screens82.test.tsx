import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, within, act } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { Refunds } from "../src/screens/Refunds.js";
import { Providers } from "../src/screens/Providers.js";
import { Keys } from "../src/screens/Keys.js";
import { Webhooks } from "../src/screens/Webhooks.js";

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

let routes: Record<string, (url: string, init?: RequestInit) => Response | Promise<Response>>;

beforeEach(() => {
  routes = {};
  vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const key = Object.keys(routes).find((k) => url.includes(k));
    if (!key) throw new Error(`no stub for ${url}`);
    return routes[key]!(url, init);
  }));
});
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

const meta = { source: "demo" as const, tenant: "tnt_demo", providers: ["razorpay"], rows: 10, generatedAt: new Date().toISOString(), note: "Demo data generated locally. Not real payments." };
const renderAt = (el: React.ReactElement) => render(<MemoryRouter>{el}</MemoryRouter>);

/* ── Refunds ──────────────────────────────────────────────────────────────── */

describe("Refunds", () => {
  it("loading shows a skeleton, no zero totals", () => {
    routes["/api/refunds"] = () => new Promise<Response>(() => {});
    renderAt(<Refunds meta={meta} />);
    expect(screen.getByText(/Loading refunds/i)).toBeInTheDocument();
    expect(screen.queryByText(/₹0\.00/)).not.toBeInTheDocument();
  });

  it("error is an error, not 'no refunds'", async () => {
    routes["/api/refunds"] = () => json({ message: "boom" }, 502);
    renderAt(<Refunds meta={meta} />);
    expect(await screen.findByRole("alert")).toHaveTextContent(/could not load refunds/i);
    expect(screen.queryByText(/No refunds yet/i)).not.toBeInTheDocument();
  });

  it("an unsupported capability is explained, never dressed as an empty list", async () => {
    routes["/api/refunds"] = () => json({
      source: "live", unsupported: true,
      reason: "The platform has no refund list endpoint.",
    });
    renderAt(<Refunds meta={meta} />);
    expect(await screen.findByText(/Refunds are per payment/i)).toBeInTheDocument();
    expect(screen.getByText(/no refund list endpoint/i)).toBeInTheDocument();
    expect(screen.queryByText(/No refunds yet/i)).not.toBeInTheDocument();
  });

  it("full shows the summary and the rows", async () => {
    routes["/api/refunds"] = () => json({
      source: "demo", total: 1, page: 1, pages: 1,
      summary: { amount: 40000, count: 1, ambiguous: 0 },
      rows: [{ id: "ref_1", paymentId: "pay_1", reference: "ORD-1", amount: 40000, status: "SUCCEEDED", createdAt: "2026-12-08T09:00:00Z" }],
    });
    renderAt(<Refunds meta={meta} />);
    expect(await screen.findByText("ref_1")).toBeInTheDocument();
    // The amount appears in the summary tile and in the row; scope to the table.
    const table = screen.getByRole("table");
    expect(within(table).getByText("₹400.00")).toBeInTheDocument();
  });

  it("a refund refusal is reported, not turned into a success", async () => {
    routes["/api/refunds"] = (url, init) =>
      init?.method === "POST"
        ? json({ error: "demo_mode", message: "Refunds need a provider. In demo mode nothing can be refunded." }, 409)
        : json({ source: "demo", total: 0, page: 1, pages: 1, rows: [], summary: { amount: 0, count: 0, ambiguous: 0 } });

    renderAt(<Refunds meta={meta} />);
    await screen.findByText(/No refunds yet/i);

    await act(async () => {
      await userEvent.type(screen.getByPlaceholderText("pay_…"), "pay_1");
      await userEvent.type(screen.getByPlaceholderText("1000"), "500");
      await userEvent.click(screen.getByRole("button", { name: /^refund$/i }));
    });

    expect(await screen.findByText(/nothing can be refunded/i)).toBeInTheDocument();
  });
});

/* ── Providers ────────────────────────────────────────────────────────────── */

describe("Providers", () => {
  it("loading", () => {
    routes["/api/providers"] = () => new Promise<Response>(() => {});
    renderAt(<Providers meta={meta} />);
    expect(screen.getByText(/Loading providers/i)).toBeInTheDocument();
  });

  it("empty explains what a provider needs", async () => {
    routes["/api/providers"] = () => json({ source: "demo", providers: [] });
    renderAt(<Providers meta={meta} />);
    expect(await screen.findByText(/No providers connected/i)).toBeInTheDocument();
    expect(screen.getByText(/permission record/i)).toBeInTheDocument();
  });

  it("full shows flows with their real state, not a promise", async () => {
    routes["/api/providers"] = () => json({
      source: "demo",
      providers: [{
        provider: "razorpay", status: "active", count: 100, volume: 250000, succeeded: 90, failed: 10,
        successRate: 0.9, evidenceKind: "merchant_authorisation", evidenceRef: "MA-1", expiresOn: "2027-12-01",
        flows: [{ flow: "collect", state: "usable" }, { flow: "intent", state: "unavailable" }],
      }],
    });
    renderAt(<Providers meta={meta} />);

    expect(await screen.findByText("razorpay")).toBeInTheDocument();
    expect(screen.getByText(/collect · usable/)).toBeInTheDocument();
    expect(screen.getByText(/intent · unavailable/)).toBeInTheDocument();
    expect(screen.getByText(/90.0%/)).toBeInTheDocument();
  });

  it("error", async () => {
    routes["/api/providers"] = () => json({ message: "down" }, 502);
    renderAt(<Providers meta={meta} />);
    expect(await screen.findByRole("alert")).toHaveTextContent(/could not load providers/i);
  });
});

/* ── Keys ─────────────────────────────────────────────────────────────────── */

describe("API keys", () => {
  it("loading", () => {
    routes["/api/keys"] = () => new Promise<Response>(() => {});
    renderAt(<Keys meta={meta} />);
    expect(screen.getByText(/Loading API keys/i)).toBeInTheDocument();
  });

  it("empty invites the first key", async () => {
    routes["/api/keys"] = () => json({ keys: [] });
    renderAt(<Keys meta={meta} />);
    expect(await screen.findByText(/No API keys/i)).toBeInTheDocument();
  });

  it("full lists prefix and last use, never a secret", async () => {
    routes["/api/keys"] = () => json({
      keys: [{ id: "k1", label: "Server (demo)", role: "admin", prefix: "nk_test_9f3a", createdAt: "2026-12-01T00:00:00Z", lastUsedAt: "2026-12-08T09:00:00Z" }],
    });
    renderAt(<Keys meta={meta} />);
    expect(await screen.findByText("Server (demo)")).toBeInTheDocument();
    expect(screen.getByText("nk_test_9f3a…")).toBeInTheDocument();
  });

  it("a refused revoke is reported", async () => {
    routes["/api/keys"] = (url, init) => {
      if (init?.method === "DELETE") return json({ error: "demo_mode", message: "Revoking a key needs the platform. Nothing was changed." }, 409);
      return json({ keys: [{ id: "k1", label: "Server", role: "admin", prefix: "nk_test_1", createdAt: "2026-12-01T00:00:00Z", lastUsedAt: null }] });
    };
    renderAt(<Keys meta={meta} />);
    await screen.findByText("Server");
    await act(async () => { await userEvent.click(screen.getByRole("button", { name: /revoke/i })); });
    expect(await screen.findByText(/Nothing was changed/i)).toBeInTheDocument();
  });
});

/* ── Webhooks ─────────────────────────────────────────────────────────────── */

describe("Webhooks", () => {
  it("loading", () => {
    routes["/api/webhooks"] = () => new Promise<Response>(() => {});
    renderAt(<Webhooks meta={meta} />);
    expect(screen.getByText(/Loading webhooks/i)).toBeInTheDocument();
  });

  it("empty still offers registration, and explains the retry policy", async () => {
    routes["/api/webhooks"] = () => json({ endpoints: [], deliveries: [] });
    renderAt(<Webhooks meta={meta} />);
    // The page used to replace itself with an empty state, which left nowhere to register.
    expect(await screen.findByText(/No endpoints registered/i)).toBeInTheDocument();
    expect(screen.getByLabelText(/Endpoint URL/i)).toBeInTheDocument();
    expect(screen.getByText(/dead-letter/i)).toBeInTheDocument();
  });

  it("full shows endpoints and deliveries, with replay only on failures", async () => {
    routes["/api/webhooks"] = () => json({
      endpoints: [{ id: "e1", url: "https://m.example/wh", active: true, createdAt: "2026-12-01T00:00:00Z" }],
      deliveries: [
        { id: "d1", endpointId: "e1", eventType: "payment.succeeded", paymentId: "pay_1", status: "delivered", attempts: 1, lastAttemptAt: "2026-12-08T09:00:00Z", responseCode: 200 },
        { id: "d2", endpointId: "e1", eventType: "payment.failed", paymentId: "pay_2", status: "failed", attempts: 8, lastAttemptAt: "2026-12-08T08:00:00Z", responseCode: 500 },
      ],
    });
    renderAt(<Webhooks meta={meta} />);
    await screen.findByText("https://m.example/wh");
    expect(screen.getByText("payment.succeeded")).toBeInTheDocument();
    expect(screen.getAllByRole("button", { name: /replay/i })).toHaveLength(1);
  });

  it("error", async () => {
    routes["/api/webhooks"] = () => json({ message: "nope" }, 502);
    renderAt(<Webhooks meta={meta} />);
    const alert = await screen.findByRole("alert");
    expect(within(alert).getByText(/could not load webhooks/i)).toBeInTheDocument();
  });
});
