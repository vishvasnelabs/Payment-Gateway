import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { PaymentLinks } from "../src/screens/PaymentLinks.js";

/**
 * The link screen's rules: rupees become paise, the demo-only "mark paid" is absent in live,
 * and the URL shown is the engine's, not one this screen constructed.
 */

const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { "content-type": "application/json" } });

const links = {
  source: "demo",
  links: [
    { id: "plink_1", url: "https://links.nelabs.test/plink_1", amount: 49900, description: "Invoice 1042",
      status: "active", createdAt: new Date().toISOString(), paidAt: null, paymentId: null },
    { id: "plink_2", url: "https://links.nelabs.test/plink_2", amount: 125000, description: "Upgrade",
      status: "paid", createdAt: new Date().toISOString(), paidAt: new Date().toISOString(), paymentId: "pay_1" },
  ],
};

let posted: unknown[] = [];

beforeEach(() => {
  posted = [];
  vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    if (init?.method === "POST" && url.includes("/simulate")) return json({ ok: true });
    if (init?.method === "POST") {
      posted.push(JSON.parse(String(init.body)));
      return json({ source: "demo", link: { id: "plink_new", url: "https://links.nelabs.test/plink_new", amount: 129900 } }, 201);
    }
    return json(links);
  }));
});
afterEach(() => vi.unstubAllGlobals());

const meta = (source: "demo" | "live") => ({ source, tenant: "t", providers: [], rows: 1, generatedAt: "", note: "" }) as never;

describe("payment links screen", () => {
  it("sends rupees as integer paise", async () => {
    render(<MemoryRouter><PaymentLinks meta={meta("demo")} /></MemoryRouter>);
    await screen.findByText("plink_1");
    await userEvent.type(screen.getByLabelText(/Amount/i), "1299.00");
    await userEvent.type(screen.getByLabelText(/Description/i), "Retainer");
    await userEvent.click(screen.getByRole("button", { name: /Create link/i }));
    expect(await screen.findByText(/Link created/i)).toBeInTheDocument();
    expect(posted[0]).toMatchObject({ amount: 129900, description: "Retainer" });
  });

  it("offers the demo-only action in demo, and not in live", async () => {
    const { unmount } = render(<MemoryRouter><PaymentLinks meta={meta("demo")} /></MemoryRouter>);
    await screen.findByText("plink_1");
    expect(screen.getByRole("button", { name: /Mark paid \(demo\)/i })).toBeInTheDocument();
    unmount();

    render(<MemoryRouter><PaymentLinks meta={meta("live")} /></MemoryRouter>);
    await screen.findByText("plink_1");
    expect(screen.queryByRole("button", { name: /Mark paid/i })).toBeNull();
  });

  it("links a paid link to the payment it produced", async () => {
    render(<MemoryRouter><PaymentLinks meta={meta("demo")} /></MemoryRouter>);
    await screen.findByText("plink_2");
    const row = screen.getByText("plink_2").closest("tr")!;
    expect(row.querySelector('a[href="/payments/pay_1"]')).toBeTruthy();
  });
});
