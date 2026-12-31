import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { Checkout } from "../src/screens/Checkout.js";

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

const vpa = {
  id: "vpa_1", vpa: "nelabs.collect@okhdfcbank", label: "Store collections",
  holderName: "Nelabs Retail LLP", evidenceRef: "LETTER-1", accepting: true,
};
let options: unknown;
let links: unknown;
let qrResponse: unknown;
let linkResponse: unknown;
let qrCalls: Array<{ url: string; init?: RequestInit }>;
let linkCalls: Array<{ url: string; init?: RequestInit }>;

beforeEach(() => {
  qrCalls = [];
  linkCalls = [];
  options = {
    source: "live",
    qr: { available: true, reason: null, vpas: [vpa] },
    hostedLink: { available: true, reason: null, providers: ["razorpay"] },
  };
  links = { source: "live", links: [] };
  qrResponse = {
    source: "live",
    payment: { id: "pay_qr1", status: "CREATED", expiresAt: new Date(Date.now() + 900_000).toISOString() },
    uri: "upi://pay?pa=nelabs.collect%40okhdfcbank&pn=Nelabs%20Retail%20LLP&am=499.00&cu=INR&tn=INV-1042",
    qrSvg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><path d="M0 0h10v10H0z"/></svg>',
    shareUrl: "https://console.nelabs.test/pay/signed-token",
    vpa: vpa.vpa,
    holder_name: vpa.holderName,
    replayed: false,
  };
  linkResponse = {
    source: "live",
    link: { id: "plink_new", url: "https://links.nelabs.test/plink_new", amount: 129900,
      description: "Retainer", status: "active", createdAt: new Date().toISOString(), paidAt: null, paymentId: null },
  };
  vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    if (url.includes("/api/collect/options")) return json(options);
    if (url.includes("/api/upi/vpas/") && init?.method === "POST") {
      qrCalls.push({ url, init });
      return json(qrResponse);
    }
    if (url.includes("/api/payment-links") && init?.method === "POST") {
      linkCalls.push({ url, init });
      return json(linkResponse);
    }
    if (url.includes("/api/payment-links")) return json(links);
    throw new Error(`no stub for ${url}`);
  }));
});

afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

const meta = { source: "live" as const, tenant: "tnt_a", providers: ["razorpay"], rows: 2,
  generatedAt: new Date().toISOString(), note: "Live." };
const renderAt = (el: React.ReactElement) => render(<MemoryRouter>{el}</MemoryRouter>);

describe("Take a payment — merged collection screen", () => {
  it("shows the two collection choices and the hosted-link history on one page", async () => {
    renderAt(<Checkout meta={meta} />);
    expect(await screen.findByRole("button", { name: /at counter — qr code/i })).toBeEnabled();
    expect(screen.getByRole("button", { name: /send hosted payment link/i })).toBeEnabled();
    expect(screen.getByRole("heading", { name: /hosted payment link history/i })).toBeInTheDocument();
    expect(screen.getByText(/no hosted links yet/i)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /create qr request/i })).toBeInTheDocument();
    expect(screen.queryByLabelText(/return URL/i)).toBeNull();
  });

  it("disables an unavailable mode and explains why rather than offering a dead form", async () => {
    options = {
      source: "live",
      qr: { available: false, reason: "No active accepting UPI ID with evidence.", vpas: [] },
      hostedLink: { available: false, reason: "No payment provider is connected yet.", providers: [] },
    };
    renderAt(<Checkout meta={meta} />);
    expect(await screen.findByRole("button", { name: /at counter — qr code/i })).toBeDisabled();
    expect(screen.getByRole("button", { name: /send hosted payment link/i })).toBeDisabled();
    expect(screen.getByText(/no active accepting UPI ID with evidence/i)).toBeInTheDocument();
    expect(screen.getByText(/no payment provider is connected yet/i)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /create qr request/i })).toBeNull();
  });

  it("creates a QR request for paise, shows the QR/share page, and offers WhatsApp without confirming payment", async () => {
    renderAt(<Checkout meta={meta} />);
    await screen.findByRole("button", { name: /at counter — qr code/i });
    await userEvent.type(screen.getByLabelText(/amount in rupees/i), "499");
    await userEvent.type(screen.getByLabelText(/reference or description/i), "INV-1042");
    await userEvent.type(screen.getByLabelText(/customer mobile for whatsapp/i), "98765 43210");
    await userEvent.click(screen.getByRole("button", { name: /create qr request/i }));

    expect(await screen.findByAltText(/UPI payment QR/i)).toBeInTheDocument();
    expect(qrCalls).toHaveLength(1);
    const body = JSON.parse(String(qrCalls[0]?.init?.body));
    expect(body).toMatchObject({ amount: 49900, reference: "INV-1042", expires_in: 900 });
    expect(typeof body.idempotency_key).toBe("string");
    expect(body.idempotency_key.length).toBeGreaterThan(10);
    expect(JSON.stringify(body)).not.toMatch(/pan|cvv|card/i);

    expect(screen.getByRole("link", { name: /open in upi app/i })).toHaveAttribute(
      "href", "upi://pay?pa=nelabs.collect%40okhdfcbank&pn=Nelabs%20Retail%20LLP&am=499.00&cu=INR&tn=INV-1042",
    );
    const wa = screen.getByRole("link", { name: /open whatsapp chat/i });
    expect(wa.getAttribute("href")).toContain("https://wa.me/919876543210?text=");
    expect(decodeURIComponent(wa.getAttribute("href")!)).toContain("https://console.nelabs.test/pay/signed-token");
    expect(screen.getByRole("button", { name: /copy payment page link/i })).toBeInTheDocument();
    expect(screen.getByText(/nelabs does not send it automatically/i)).toBeInTheDocument();
    expect(screen.getByText(/confirmation comes from your bank statement or provider/i)).toBeInTheDocument();
    expect(screen.queryByText(/share the utr/i)).toBeNull();
    expect(screen.getByText(/payment link history/i)).toBeInTheDocument();
    expect(screen.queryByText(/payment succeeded/i)).toBeNull();
    expect(screen.queryByText(/status.*paid/i)).toBeNull();
    expect(screen.getByRole("link", { name: /pay_qr1/i })).toHaveAttribute("href", "/payments/pay_qr1");
  });

  it("refuses an invalid customer mobile before creating anything", async () => {
    renderAt(<Checkout meta={meta} />);
    await screen.findByRole("button", { name: /at counter — qr code/i });
    await userEvent.type(screen.getByLabelText(/amount in rupees/i), "499");
    await userEvent.type(screen.getByLabelText(/customer mobile for whatsapp/i), "12345");
    await userEvent.click(screen.getByRole("button", { name: /create qr request/i }));
    expect(await screen.findByRole("alert")).toHaveTextContent(/10-digit mobile number/i);
    expect(qrCalls).toHaveLength(0);
  });

  it("creates a hosted payment link through the engine path and builds a WhatsApp share for it", async () => {
    renderAt(<Checkout meta={meta} />);
    await screen.findByRole("button", { name: /send hosted payment link/i });
    await userEvent.click(screen.getByRole("button", { name: /send hosted payment link/i }));
    await userEvent.type(screen.getByLabelText(/amount in rupees/i), "1299");
    await userEvent.type(screen.getByLabelText(/reference or description/i), "Retainer");
    await userEvent.selectOptions(screen.getByLabelText(/link expires/i), "7");
    await userEvent.type(screen.getByLabelText(/customer mobile for whatsapp/i), "+91 9876543210");
    await userEvent.click(screen.getByRole("button", { name: /create payment link/i }));

    expect(await screen.findByText(/payment link created/i)).toBeInTheDocument();
    expect(linkCalls).toHaveLength(1);
    const body = JSON.parse(String(linkCalls[0]?.init?.body));
    expect(body).toMatchObject({ amount: 129900, description: "Retainer", expiresInDays: 7 });
    expect(JSON.stringify(body)).not.toContain("9876543210");
    expect(JSON.stringify(body)).not.toMatch(/pan|cvv|card/i);

    expect(screen.getByRole("link", { name: /open payment link/i })).toHaveAttribute("href", "https://links.nelabs.test/plink_new");
    expect(screen.getByRole("link", { name: /open whatsapp chat/i }).getAttribute("href")).toContain("wa.me/919876543210");
    expect(screen.getByRole("button", { name: /copy payment link/i })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: /hosted payment link history/i })).toBeInTheDocument();
  });

  it("requires a customer mobile number before creating a hosted payment link", async () => {
    renderAt(<Checkout meta={meta} />);
    await screen.findByRole("button", { name: /send hosted payment link/i });
    await userEvent.click(screen.getByRole("button", { name: /send hosted payment link/i }));
    await userEvent.type(screen.getByLabelText(/amount in rupees/i), "1299");
    await userEvent.type(screen.getByLabelText(/reference or description/i), "Retainer");
    await userEvent.click(screen.getByRole("button", { name: /create payment link/i }));
    expect(await screen.findByRole("alert")).toHaveTextContent(/10-digit WhatsApp mobile number/i);
    expect(linkCalls).toHaveLength(0);
    expect(screen.getByLabelText(/customer mobile for whatsapp/i)).toHaveAttribute("aria-required", "true");
    expect(screen.getByText(/customer mobile for whatsapp \(required\)/i)).toBeInTheDocument();
  });

  it("labels demo links as simulated and does not offer an external WhatsApp share", async () => {
    options = {
      source: "demo",
      qr: { available: true, reason: null, vpas: [{ ...vpa }] },
      hostedLink: { available: true, reason: null, providers: ["razorpay"] },
    };
    linkResponse = {
      source: "demo",
      link: { id: "plink_demo_new", url: "http://localhost:8787/pay/signed-demo-link", amount: 49900,
        description: "Demo", status: "active", createdAt: new Date().toISOString(), paidAt: null, paymentId: null },
    };
    renderAt(<Checkout meta={{ ...meta, source: "demo", note: "Demo data." }} />);
    await userEvent.click(await screen.findByRole("button", { name: /send hosted payment link/i }));
    await userEvent.type(screen.getByLabelText(/amount in rupees/i), "499");
    await userEvent.type(screen.getByLabelText(/customer mobile for whatsapp/i), "9876543210");
    await userEvent.click(screen.getByRole("button", { name: /create payment link/i }));
    expect(await screen.findByText(/demo payment link created/i)).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: /open whatsapp chat/i })).toBeNull();
    expect(screen.queryByRole("link", { name: /open payment link/i })).toBeNull();
    expect(screen.getByText("http://localhost:8787/pay/signed-demo-link")).toBeInTheDocument();
  });
});
