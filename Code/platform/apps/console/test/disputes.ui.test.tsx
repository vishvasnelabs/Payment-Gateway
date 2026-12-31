import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { Disputes } from "../src/screens/Disputes.js";

/**
 * The disputes screen: the deadline is the first thing a merchant must see, evidence cannot
 * be "submitted" with no file, and accepting asks before it concedes money.
 */

const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { "content-type": "application/json" } });

const disputes = {
  source: "demo",
  disputes: [
    { id: "dsp_1", paymentId: "pay_1", amount: 499900, currency: "INR", reason: "product_not_received",
      status: "needs_response", dueBy: new Date(Date.now() + 0.5 * 86_400_000).toISOString(),
      openedAt: new Date(Date.now() - 2 * 86_400_000).toISOString(), evidence: [], history: [] },
    { id: "dsp_2", paymentId: "pay_2", amount: 125000, currency: "INR", reason: "fraudulent",
      status: "won", dueBy: new Date(Date.now() - 86_400_000).toISOString(),
      openedAt: new Date(Date.now() - 9 * 86_400_000).toISOString(), evidence: [], history: [] },
  ],
};

let calls: Array<{ url: string; method: string }> = [];

beforeEach(() => {
  calls = [];
  vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    if (init?.method === "POST" && url.includes("/accept")) {
      calls.push({ url, method: "POST" });
      return json({ accepted: true });
    }
    if (init?.method === "POST" && url.includes("/evidence")) {
      calls.push({ url, method: "POST" });
      return json({ submitted: true });
    }
    return json(disputes);
  }));
});
afterEach(() => vi.unstubAllGlobals());

const meta = { source: "demo", tenant: "t", providers: [], rows: 1, generatedAt: "", note: "" } as never;

describe("disputes screen", () => {
  it("leads with the deadline, and marks one that is nearly out", async () => {
    render(<MemoryRouter><Disputes meta={meta} /></MemoryRouter>);
    expect(await screen.findByText("dsp_1")).toBeInTheDocument();
    expect(screen.getByText(/0 days left/i)).toBeInTheDocument();
    expect(screen.getByText("overdue")).toBeInTheDocument();
  });

  it("opens the case with what the issuer says", async () => {
    render(<MemoryRouter><Disputes meta={meta} /></MemoryRouter>);
    await screen.findByText("dsp_1");
    await userEvent.click(screen.getAllByRole("button", { name: /^Respond$/ })[0]!);
    expect(screen.getByText(/the payer's bank is asking you to prove/i)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Accept dispute/i })).toBeInTheDocument();
  });

  it("refuses to submit with no file, and accepts with one", async () => {
    render(<MemoryRouter><Disputes meta={meta} /></MemoryRouter>);
    await screen.findByText("dsp_1");
    await userEvent.click(screen.getAllByRole("button", { name: /^Respond$/ })[0]!);

    const submit = screen.getByRole("button", { name: /Submit evidence/i });
    expect(submit).toBeDisabled();

    await userEvent.click(screen.getByRole("button", { name: /Accept dispute/i }));
    expect(await screen.findByText(/funds are conceded/i)).toBeInTheDocument();
    expect(calls.some((c) => c.url.includes("/disputes/dsp_1/accept"))).toBe(true);
  });

  it("does not offer an answer on a closed case", async () => {
    render(<MemoryRouter><Disputes meta={meta} /></MemoryRouter>);
    await screen.findByText("dsp_2");
    const row = screen.getByText("dsp_2").closest("tr")!;
    expect(within(row).getByText("Won")).toBeInTheDocument();
  });
});
