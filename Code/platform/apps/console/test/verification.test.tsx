import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { Verification } from "../src/screens/Verification.js";

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

let handler: (url: string) => Response | Promise<Response>;

beforeEach(() => {
  vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL) => handler(String(input))));
});
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

const meta = {
  source: "live" as const, tenant: "tnt_a", providers: ["razorpay"], rows: 2,
  generatedAt: new Date().toISOString(), note: "Read from the platform.",
};
const report = (over: Record<string, unknown> = {}) => ({
  date: "2026-12-09", generatedAt: "2026-12-09T08:00:00.000Z",
  total: 0, byBucket: { "0-15m": 0, "15m-1h": 0, "1-6h": 0, "6-24h": 0, ">24h": 0 },
  unexplained: [], escalated: [], oldestAgeSeconds: 0,
  verdict: "empty", headline: "Queue empty — nothing awaiting verification.",
  ...over,
});

const renderAt = (el: React.ReactElement) => render(<MemoryRouter>{el}</MemoryRouter>);

describe("Verification queue", () => {
  it("never reports an empty queue when the read failed", async () => {
    // The dangerous lie this screen must not tell: a failed read rendered as
    // "nothing awaiting verification".
    handler = () => json({ error: "verification_unavailable", message: "missing, revoked or unknown API key" }, 502);
    renderAt(<Verification meta={meta} />);
    expect(await screen.findByText(/could not read the verification queue/i)).toBeTruthy();
    expect(screen.queryByText(/queue was read at/i)).toBeNull();
  });

  it("says the queue is empty only when it was actually read and was empty", async () => {
    handler = () => json({ source: "live", generatedAt: new Date().toISOString(), report: report() });
    renderAt(<Verification meta={meta} />);
    // The empty state names when the queue was read, so a stale screen is obvious.
    expect(await screen.findByText(/queue was read at/i)).toBeTruthy();
  });

  it("shows the age buckets and the items needing a human", async () => {
    handler = () => json({
      source: "live", generatedAt: new Date().toISOString(),
      report: report({
        total: 3,
        byBucket: { "0-15m": 1, "15m-1h": 1, "1-6h": 0, "6-24h": 0, ">24h": 1 },
        oldestAgeSeconds: 90_000, verdict: "attention",
        headline: "3 payments awaiting verification, 1 older than a day.",
        unexplained: [{ id: "pay_x", reference: "UPI-1", ageSeconds: 90_000, reason: "no provider callback" }],
      }),
    });
    renderAt(<Verification meta={meta} />);
    expect(await screen.findByText(/needs a decision/i)).toBeTruthy();
    expect(screen.getByText("UPI-1")).toBeTruthy();
    expect(screen.getByText(/older than a day/i)).toBeTruthy();
  });
});
