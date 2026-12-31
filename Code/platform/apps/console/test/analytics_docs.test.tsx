import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { ProviderHealth } from "../src/screens/ProviderHealth.js";
import { ApiDocs } from "../src/screens/ApiDocs.js";

/**
 * Provider health and API documentation.
 *
 * Health must never dress a thin sample as a healthy provider, and must never invent latency.
 * Documentation must render from the contract, so a page cannot describe an endpoint that the
 * service does not serve.
 */

const json = (b: unknown) => new Response(JSON.stringify(b), { status: 200, headers: { "content-type": "application/json" } });

const health = {
  source: "demo", days: 7, telemetry: "none",
  note: "Derived from this merchant's payments. No latency or uptime telemetry is collected.",
  providers: [
    { provider: "razorpay", count: 800, decided: 703, succeeded: 633, failed: 70, successRate: 0.9004, signal: "strong", category: "payment_processors", inPaymentPath: true, lastFailureAt: "2026-12-11T06:31:28.421Z" },
    { provider: "cashfree", count: 3, decided: 2, succeeded: 2, failed: 0, successRate: 1, signal: "thin_sample", category: "payment_processors", inPaymentPath: true, lastFailureAt: null },
    { provider: "3dsecureio", count: 0, decided: 0, succeeded: 0, failed: 0, successRate: null, signal: "not_measured", category: "three_ds", inPaymentPath: false, lastFailureAt: null },
  ],
};

const docs = {
  info: { title: "Nelabs Payments Platform API", version: "1.0.0" },
  servers: [{ url: "https://api.nelabs.example", description: "production" }],
  operations: [
    { method: "POST", path: "/v1/payments", summary: "Create a payment", tags: ["payments"], auth: true, operationId: "POST_v1_payments" },
    { method: "GET", path: "/v1/payments/{id}", summary: "Read a payment", tags: ["payments"], auth: true, operationId: "GET_v1_payments_id" },
    { method: "POST", path: "/v1/session", summary: "Verify a console user", tags: ["session"], auth: false, operationId: "POST_v1_session" },
  ],
  tags: [{ tag: "payments", count: 2 }, { tag: "session", count: 1 }],
  note: "Generated from contracts/openapi.yaml.",
};

beforeEach(() => {
  vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL) => {
    const url = String(input);
    if (url.includes("/api/providers/health")) return json(health);
    if (url.includes("/api/docs")) return json(docs);
    throw new Error(`no stub for ${url}`);
  }));
});
afterEach(() => vi.unstubAllGlobals());

describe("provider health", () => {
  it("labels a thin sample instead of ranking it", async () => {
    render(<MemoryRouter><ProviderHealth /></MemoryRouter>);
    expect(await screen.findByText("razorpay")).toBeInTheDocument();
    const cashfree = screen.getByText("cashfree").closest("tr")!;
    expect(cashfree.textContent).toContain("Few payments");
    // A perfect rate on two payments must not read as healthy.
    expect(cashfree.textContent).not.toContain("Strong");
    expect(screen.getByText(/have enough payments to rank/i)).toBeInTheDocument();
  });

  it("lists a connected connector outside the payment path as not measured", async () => {
    render(<MemoryRouter><ProviderHealth /></MemoryRouter>);
    const row = (await screen.findByText("3dsecureio")).closest("tr")!;
    expect(row.textContent).toContain("3DS authenticator");
    expect(row.textContent).toContain("Not measured");
    // An empty ledger must not be rendered as 0% approval: it is not a failure rate.
    expect(row.textContent).not.toContain("0%");
    expect(document.body.textContent).toMatch(/not in the payment path|outside the payment path/i);
  });

  it("says plainly that latency and uptime are not measured", async () => {
    render(<MemoryRouter><ProviderHealth /></MemoryRouter>);
    expect(await screen.findByText(/Latency and uptime are/i)).toBeInTheDocument();
    expect(screen.getByText(/no telemetry is collected for them/i)).toBeInTheDocument();
  });
});

describe("api documentation", () => {
  it("renders only the website checkout endpoints from the contract", async () => {
    render(<MemoryRouter><ApiDocs /></MemoryRouter>);
    expect(await screen.findByText("/v1/payments")).toBeInTheDocument();
    expect(screen.getByText("/v1/payments/{id}")).toBeInTheDocument();
    expect(screen.getByText("Create a payment")).toBeInTheDocument();
    expect(screen.getByText("Read a payment")).toBeInTheDocument();
    expect(screen.getByText(/2 website endpoints/i)).toBeInTheDocument();
  });

  it("hides internal platform endpoints not needed by a website checkout", async () => {
    render(<MemoryRouter><ApiDocs /></MemoryRouter>);
    await screen.findByText("/v1/payments");
    expect(screen.queryByText("/v1/session")).toBeNull();
    expect(screen.queryByText("Verify a console user")).toBeNull();
    expect(screen.getByRole("heading", { name: "Website endpoints" })).toBeInTheDocument();
  });

  it("marks both website endpoints as requiring an API key", async () => {
    render(<MemoryRouter><ApiDocs /></MemoryRouter>);
    const createRow = (await screen.findByText("/v1/payments")).closest("tr")!;
    expect(createRow.textContent).toContain("API key");
    const readRow = screen.getByText("/v1/payments/{id}").closest("tr")!;
    expect(readRow.textContent).toContain("API key");
  });
});
