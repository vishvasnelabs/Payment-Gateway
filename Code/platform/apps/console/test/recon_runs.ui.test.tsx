import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { Reconciliation } from "../src/screens/Reconciliation.js";

/**
 * The runs panel: recording a file stores it, and the page never implies a status change it
 * did not ask for. Approve is an explicit act with the payment's current status beside it.
 */

const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { "content-type": "application/json" } });

const report = {
  file: { rows: 2, total: 100000, currency: "INR" }, ledger: { payments: 10, total: 900000 },
  summary: { matched: 1, matchedWeak: 0, amountMismatch: 0, duplicatesInFile: 0, settledNotRecorded: 0,
    recordedNotSettled: 0, settledTotal: 100000, matchedTotal: 100000, unaccountedTotal: 0 },
  matched: [], amountMismatch: [], duplicatesInFile: [], settledNotRecorded: [], recordedNotSettled: [],
  verdict: "clean", headline: "Every settled rupee is accounted for.",
};

const runs = {
  runs: [{ id: "rec_1", sourceName: "Example PSP", fileName: "", rowsTotal: 2, matched: 1, unmatched: 1,
    mismatched: 0, proposed: 1, createdAt: new Date().toISOString() }],
  proposals: [{ id: "prop_1", runId: "rec_1", paymentId: "pay_1", providerRef: "PR-1",
    currentStatus: "PENDING_VERIFICATION", proposedStatus: "SUCCEEDED", amount: 100000,
    reason: "settlement row UTR1 matches this payment and the amount reconciles", state: "pending" }],
};

let posted: Array<{ url: string; body: string }> = [];

beforeEach(() => {
  posted = [];
  vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    if (init?.method === "POST" && url.includes("/reconciliation/runs")) {
      posted.push({ url, body: String(init.body) });
      return json({ run: runs.runs[0], rows: [], proposals: runs.proposals }, 201);
    }
    if (init?.method === "POST" && url.includes("/proposals/")) {
      posted.push({ url, body: "" });
      return json({ applied: true });
    }
    if (url.includes("/api/reconciliation/runs")) return json(runs);
    if (url.includes("/api/reconciliation")) return json(report);
    return json({});
  }));
});
afterEach(() => vi.unstubAllGlobals());

const meta = { source: "demo", tenant: "t", providers: [], rows: 1, generatedAt: "", note: "" } as never;

describe("settlement runs panel", () => {
  it("says a recorded file changed nothing", async () => {
    render(<MemoryRouter><Reconciliation meta={meta} /></MemoryRouter>);
    await screen.findByText(/Settlement runs/i);
    await userEvent.type(screen.getByRole("textbox"), "provider_ref,utr,amount\nPR-1,U1,1000.00");
    await userEvent.click(screen.getByRole("button", { name: /Record this file as a run/i }));
    expect(await screen.findByText(/Nothing was changed/i)).toBeInTheDocument();
    expect(posted[0]!.body).toContain("PR-1");
  });

  it("shows the proposed change beside the current status", async () => {
    render(<MemoryRouter><Reconciliation meta={meta} /></MemoryRouter>);
    expect(await screen.findByText("PENDING_VERIFICATION → SUCCEEDED")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /^Approve$/i })).toBeInTheDocument();
  });

  it("approves through the platform route, and reports it applied", async () => {
    render(<MemoryRouter><Reconciliation meta={meta} /></MemoryRouter>);
    await screen.findByRole("button", { name: /^Approve$/i });
    await userEvent.click(screen.getByRole("button", { name: /^Approve$/i }));
    expect(await screen.findByText(/reflects the settlement evidence/i)).toBeInTheDocument();
    expect(posted.some((p) => p.url.includes("/proposals/prop_1/approve"))).toBe(true);
  });
});
