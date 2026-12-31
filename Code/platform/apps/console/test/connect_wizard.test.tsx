import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Routes, Route } from "react-router-dom";
import { ConnectProvider } from "../src/screens/ConnectProvider.js";

/**
 * The connect wizard.
 *
 * A merchant who has never opened their payment dashboard has to be able to do this: one question
 * at a time, the provider's own field names, a link to where the values live, and a plain error
 * when something is missing. No generic "key id / key secret" pair for providers that have neither.
 */

const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { "content-type": "application/json" } });

const paytm = {
  id: "paytm", name: "Paytm", category: "payment_processors", region: "India",
  methods: "UPI collect, cards", note: "", connected: false,
  fields: [
    { id: "merchant_id", label: "Merchant ID (MID)", hint: "A short code like NELABS12345678901234.", placeholder: "NELABS…" },
    { id: "merchant_key", label: "Merchant key", hint: "The 16-character key next to the MID.", placeholder: "Paste the key", secret: true },
  ],
  dashboard: { label: "Open Paytm → Developer settings", url: "https://dashboard.paytm.com/next/apikeys" },
};

let posts: Array<{ url: string; body: Record<string, unknown> }> = [];

beforeEach(() => {
  posts = [];
  vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    if ((init?.method ?? "GET") === "POST") {
      posts.push({ url, body: JSON.parse(String(init?.body)) as Record<string, unknown> });
      return json({ source: "demo", provider: { provider: "paytm" }, note: "Recorded in this console only." }, 201);
    }
    if (url.includes("/api/connectors/catalogue")) return json({ source: "demo", providers: [paytm] });
    throw new Error(`no stub for ${url}`);
  }));
});
afterEach(() => vi.unstubAllGlobals());

const renderWizard = () => render(
  <MemoryRouter initialEntries={["/connectors/payment-processors/connect/paytm"]}>
    <Routes><Route path="/connectors/:category/connect/:provider" element={<ConnectProvider />} /></Routes>
  </MemoryRouter>,
);

describe("connect wizard", () => {
  it("starts by saying what the merchant needs and where to find it", async () => {
    renderWizard();
    expect(await screen.findByRole("heading", { name: /connect paytm/i })).toBeInTheDocument();
    const needs = document.querySelector(".need-list")!.textContent!;
    expect(needs).toContain("Merchant ID (MID)");
    expect(needs).toContain("Merchant key");
    expect(screen.getByRole("link", { name: /open paytm/i })).toHaveAttribute("href", "https://dashboard.paytm.com/next/apikeys");
    // Nothing is sent while the merchant is still reading.
    expect(posts).toHaveLength(0);
  });

  it("asks for this provider's own fields, not a generic key pair", async () => {
    renderWizard();
    await screen.findByRole("heading", { name: /connect paytm/i });
    await userEvent.click(screen.getByRole("button", { name: /i have them/i }));
    expect(screen.getByLabelText("Merchant ID (MID)")).toBeInTheDocument();
    // The secret is masked until asked for.
    expect(screen.getByLabelText("Merchant key")).toHaveAttribute("type", "password");
    expect(screen.queryByLabelText(/key id/i)).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: /show merchant key/i }));
    expect(screen.getByLabelText("Merchant key")).toHaveAttribute("type", "text");
  });

  it("says which field is missing instead of failing silently", async () => {
    renderWizard();
    await screen.findByRole("heading", { name: /connect paytm/i });
    await userEvent.click(screen.getByRole("button", { name: /i have them/i }));
    await userEvent.click(screen.getByRole("button", { name: /^connect paytm$/i }));
    expect(screen.getAllByText(/this one is required/i)).toHaveLength(2);
    expect(screen.getByText(/fill merchant id \(mid\) and merchant key/i)).toBeInTheDocument();
    expect(posts).toHaveLength(0);
  });

  it("sends the named fields to the platform, and confirms what happened", async () => {
    renderWizard();
    await screen.findByRole("heading", { name: /connect paytm/i });
    await userEvent.click(screen.getByRole("button", { name: /i have them/i }));
    await userEvent.type(screen.getByLabelText("Merchant ID (MID)"), "NELABS12345678901234");
    await userEvent.type(screen.getByLabelText("Merchant key"), "abc123secretkey1");
    await userEvent.click(screen.getByRole("button", { name: /^connect paytm$/i }));
    expect(await screen.findByRole("heading", { name: /paytm is connected/i })).toBeInTheDocument();
    expect(posts).toHaveLength(1);
    expect(posts[0]!.body).toMatchObject({
      provider: "paytm", category: "payment_processors",
      credentials: { merchant_id: "NELABS12345678901234", merchant_key: "abc123secretkey1" },
    });
    // The success screen offers the next step rather than dead-ending.
    expect(screen.getByRole("link", { name: /take a test payment/i })).toHaveAttribute("href", "/checkout");
  });

  it("says plainly when a connector is unavailable instead of offering a form that cannot work", async () => {
    const payu = {
      ...paytm, id: "payu", name: "PayU",
      unavailable: "PayU India is not available yet: the pinned payment engine has no PayU India connector.",
    };
    vi.stubGlobal("fetch", vi.fn(async () => json({ source: "live", providers: [payu] })));
    render(
      <MemoryRouter initialEntries={["/connectors/payment-processors/connect/payu"]}>
        <Routes><Route path="/connectors/:category/connect/:provider" element={<ConnectProvider />} /></Routes>
      </MemoryRouter>,
    );
    expect(await screen.findByRole("heading", { name: /connect payu/i })).toBeInTheDocument();
    expect(screen.getByRole("alert").textContent).toMatch(/no PayU India connector/i);
    expect(screen.getByRole("link", { name: /back to payment processors/i })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /i have them/i })).toBeNull();
    expect(screen.queryByLabelText(/merchant key/i)).toBeNull();
    expect(posts).toHaveLength(0);
  });
});
