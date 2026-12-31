import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { UpiAdapter } from "../src/screens/UpiAdapter.js";

/**
 * UPI adapter's screen rules: evidence is a column people can read, and the page manages
 * UPI IDs only. Collecting a payment lives on Take a payment (/checkout) — this screen keeps
 * no second collection form and never calls the payment-uri endpoint.
 */

const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { "content-type": "application/json" } });

const adapter = {
  source: "demo", generatedAt: new Date().toISOString(), capabilities: [], note: "Merchant-owned VPAs.",
  verifiers: [{ id: "manual", label: "Manual UTR review", automated: false, note: "" }],
};

const vpas = {
  source: "demo",
  vpas: [
    { id: "v1", vpa: "shop@okhdfcbank", label: "Store", holderName: "Shop LLP", evidenceKind: "provider_letter",
      evidenceRef: "LETTER-1", status: "active", createdAt: new Date().toISOString(), revokedAt: null },
    { id: "v2", vpa: "old@paytm", label: "Retired", holderName: "Shop LLP", evidenceKind: "bank_statement",
      evidenceRef: "STMT-9", status: "revoked", createdAt: new Date().toISOString(), revokedAt: new Date().toISOString() },
  ],
};

let collectCalls: Array<{ url: string; body: string }> = [];
let settingsAuto = false;
let settingsPatches: Array<Record<string, unknown>> = [];
let manualCalls: Array<{ url: string; body: string; key: string | null }> = [];
let verificationPayload = {
  source: "demo",
  payments: [{ id: "pay_ui_1", amount: 49900, status: "CREATED", method: "upi_collect", provider: "upi_vpa",
    reference: "UI-1", createdAt: new Date().toISOString(), vpa: "demo@okaxis" }],
  claims: [{ id: "claim_ui_1", payment_id: "pay_ui_1", utr: "401234567890", submitted_by: "customer_page",
    submitted_at: new Date().toISOString(), outcome: "recorded", payment_status: "CREATED" }],
  resolutions: [] as Array<Record<string, unknown>>,
};

beforeEach(() => {
  collectCalls = [];
  settingsAuto = false;
  settingsPatches = [];
  manualCalls = [];
  verificationPayload = {
    source: "demo",
    payments: [{ id: "pay_ui_1", amount: 49900, status: "CREATED", method: "upi_collect", provider: "upi_vpa",
      reference: "UI-1", createdAt: new Date().toISOString(), vpa: "demo@okaxis" }],
    claims: [{ id: "claim_ui_1", payment_id: "pay_ui_1", utr: "401234567890", submitted_by: "customer_page",
      submitted_at: new Date().toISOString(), outcome: "recorded", payment_status: "CREATED" }],
    resolutions: [],
  };
  vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    if (url.includes("/api/upi/settings")) {
      if (init?.method === "PATCH") {
        const b = JSON.parse(String(init.body ?? "{}")) as Record<string, unknown>;
        settingsPatches.push(b);
        settingsAuto = b.auto_switch === true;
      }
      return json({ source: "demo", auto_switch: settingsAuto });
    }
    if (url.includes("/api/upi/verification")) return json(verificationPayload);
    if (url.includes("/manual-resolution") && init?.method === "POST") {
      manualCalls.push({ url, body: String(init.body ?? ""), key: ((init.headers ?? {}) as Record<string, string>)["Idempotency-Key"] ?? null });
      return json({ source: "demo", payment_id: "pay_ui_1", status: "SUCCEEDED", status_unchanged: false,
        label: "Manually marked paid" });
    }
    if (url.includes("/payment-uri")) {
      collectCalls.push({ url, body: String(init?.body ?? "") });
      return json({ uri: "upi://pay?pa=shop%40okhdfcbank&am=499.00&cu=INR" });
    }
    if (url.includes("/api/upi/vpas")) return json(vpas);
    // The screen also reads verifier readiness and the claims queue; a stub that answers `{}` for
    // every other path crashes them, which reads as a broken screen rather than a thin fixture.
    if (url.includes("/api/upi/verifiers")) {
      return json({ source: "demo", data: [{ id: "manual", label: "Manual UTR review", automated: false,
        configured: true, needs: "a person", note: "A person confirms the reference." }],
        automated_configured: 0, note: "No automated verifier is configured." });
    }
    if (url.includes("/api/upi/utr-claims")) {
      return json({ source: "demo", data: [], totals: { claims: 0, payments: 0, open: 0 } });
    }
    if (url.includes("/api/upi-adapter")) return json(adapter);
    return json({});
  }));
});
afterEach(() => vi.unstubAllGlobals());

const meta = { source: "demo", tenant: "t", providers: [], rows: 1, generatedAt: "", note: "" } as never;

describe("UPI adapter screen", () => {
  it("shows what proves each UPI ID is the merchant's", async () => {
    render(<MemoryRouter><UpiAdapter meta={meta} /></MemoryRouter>);
    expect(await screen.findByText("shop@okhdfcbank")).toBeInTheDocument();
    expect(screen.getAllByText("Provider letter").length).toBeGreaterThan(0); // cell + the form's option list
    expect(screen.getByText("LETTER-1")).toBeInTheDocument();
    expect(screen.getAllByText("Bank statement").length).toBeGreaterThan(0);
    expect(screen.getByRole("heading", { name: /^Your UPI IDs$/i })).toBeInTheDocument();
  });

  it("keeps no duplicate collect form and links to Take a payment instead", async () => {
    render(<MemoryRouter><UpiAdapter meta={meta} /></MemoryRouter>);
    await screen.findByText("shop@okhdfcbank");
    expect(screen.queryByRole("heading", { name: /collect a payment/i })).toBeNull();
    expect(screen.queryByRole("button", { name: /create payment request/i })).toBeNull();
    expect(screen.queryByLabelText(/^Amount in rupees$/i)).toBeNull();
    expect(screen.queryByLabelText(/^Collect to$/i)).toBeNull();
    expect(screen.queryByRole("button", { name: /test ₹1/i })).toBeNull();
    expect(collectCalls).toHaveLength(0);
    const link = screen.getByRole("link", { name: /take a payment/i });
    expect(link).toHaveAttribute("href", "/checkout");
  });

  it("lets an Owner turn auto-switch on from UPI collections without changing Take a payment", async () => {
    render(<MemoryRouter><UpiAdapter meta={meta} /></MemoryRouter>);
    await screen.findByText("shop@okhdfcbank");
    const toggle = await screen.findByRole("switch", { name: /auto-switch upi id/i });
    expect(toggle).not.toBeChecked();
    await userEvent.click(toggle);
    expect(settingsPatches).toEqual([{ auto_switch: true }]);
    expect(await screen.findByText("On")).toBeInTheDocument();
  });

  it("shows the verification worklist and opens an explicit manual Mark paid dialog", async () => {
    render(<MemoryRouter><UpiAdapter meta={meta} /></MemoryRouter>);
    await screen.findByText("shop@okhdfcbank");
    expect(await screen.findByRole("heading", { name: /^Verification$/i })).toBeInTheDocument();
    expect(screen.getByText("401234567890")).toBeInTheDocument();
    expect(screen.getByText("Customer payment page")).toBeInTheDocument();
    await userEvent.click(screen.getAllByRole("button", { name: /^Mark paid$/i })[0]!);
    expect(screen.getByRole("dialog", { name: /mark paid manually/i })).toBeInTheDocument();
    await userEvent.type(screen.getByLabelText(/reason \(required\)/i), "Checked bank statement credit");
    await userEvent.type(screen.getByLabelText(/evidence reference \(required\)/i), "HDFC row 18");
    await userEvent.type(screen.getByLabelText(/confirmation phrase/i), "MARK PAID");
    await userEvent.click(screen.getByRole("button", { name: /confirm mark paid/i }));
    expect(await screen.findByText(/labelled Manually marked paid/i)).toBeInTheDocument();
    expect(manualCalls).toHaveLength(1);
    const body = JSON.parse(manualCalls[0]!.body);
    expect(body).toMatchObject({ action: "mark_paid", reason: "Checked bank statement credit",
      evidence_kind: "bank_statement", evidence_ref: "HDFC row 18", confirmation: "MARK PAID" });
    expect(manualCalls[0]!.key).toBeTruthy();
  });

  it("records the reference without claiming a document is on file", async () => {
    render(<MemoryRouter><UpiAdapter meta={meta} /></MemoryRouter>);
    await screen.findByText("shop@okhdfcbank");
    await userEvent.type(screen.getByLabelText(/^UPI ID$/i), "test@okhdfcbank");
    await userEvent.type(screen.getByLabelText(/^Name customers see$/i), "Test User");
    await userEvent.type(screen.getByLabelText(/^Reference$/i), "HDFC statement Dec 2026");
    await userEvent.click(screen.getByRole("button", { name: /Add UPI ID/i }));
    const status = await screen.findByRole("status");
    expect(status).toHaveTextContent(/Reference recorded — not independently verified/i);
    expect(screen.queryByText(/on file/i)).toBeNull();
  });
});
