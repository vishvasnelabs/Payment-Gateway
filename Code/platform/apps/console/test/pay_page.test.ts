import { describe, expect, it } from "vitest";
import { payPageUrl, renderPayPage, renderPayPageUnavailable, signPayPage, verifyPayPage, type PayPagePayload } from "../server/pay_page.js";

const payload: PayPagePayload = {
  v: 1,
  env: "live",
  paymentId: "pay_qr1",
  vpa: "nelabs.collect@okhdfcbank",
  payee: "Nelabs Retail LLP",
  amountMinor: 49900,
  currency: "INR",
  reference: "INV-1042",
  uri: "upi://pay?pa=nelabs.collect%40okhdfcbank&pn=Nelabs%20Retail%20LLP&am=499.00&cu=INR&tn=INV-1042",
  expiresAt: 1_900_000_000,
};

describe("signed public UPI pay page", () => {
  it("round-trips a signed payload and refuses a tampered token", () => {
    const token = signPayPage(payload, "test-secret");
    expect(payPageUrl("https://console.nelabs.test/", token)).toMatch(/^https:\/\/console\.nelabs\.test\/pay\/[A-Za-z0-9._-]+$/);
    const ok = verifyPayPage(token, "test-secret", 1_899_999_000_000);
    expect(ok.ok).toBe(true);
    if (ok.ok) expect(ok.payload).toEqual(payload);
    const tampered = `${token.slice(0, -2)}${token.endsWith("aa") ? "bb" : "aa"}`;
    expect(verifyPayPage(tampered, "test-secret", 1_899_999_000_000)).toEqual({ ok: false, reason: "invalid" });
    expect(verifyPayPage(token, "another-secret", 1_899_999_000_000)).toEqual({ ok: false, reason: "invalid" });
    expect(verifyPayPage("not-a-token", "test-secret")).toEqual({ ok: false, reason: "invalid" });
    expect(verifyPayPage(token, "test-secret", 1_900_000_001_000)).toEqual({ ok: false, reason: "expired" });
  });

  it("renders a live page with the QR, UPI link and escaped merchant-entered text", async () => {
    const html = await renderPayPage({ ...payload, reference: '<img src=x onerror="alert(1)">' });
    expect(html).toContain("Pay with UPI");
    expect(html).toContain("Nelabs Retail LLP");
    expect(html).toContain("₹499.00");
    expect(html).toContain("<svg"); // QRCode renders inline SVG, no external image service
    expect(html).toContain("Open in UPI app");
    expect(html).toContain("the merchant confirms the payment from their bank statement");
    expect(html).toContain("the merchant confirms the payment from their bank statement");
    expect(html).not.toContain("share the UTR");
    expect(html).toContain("&lt;img src=x onerror=&quot;alert(1)&quot;&gt;");
    expect(html).not.toContain('<img src=x');
    expect(html).not.toContain("<script");
  });

  it("renders a signed demo hosted-link preview without a UPI ID, QR or payment action", async () => {
    const payloadHosted: PayPagePayload = {
      ...payload, env: "demo", kind: "hosted", paymentId: "plink_demo_1", vpa: "",
      payee: "Nelabs Demo", reference: "Invoice 1042", uri: "",
    };
    const token = signPayPage(payloadHosted, "test-secret");
    const checked = verifyPayPage(token, "test-secret", 1_899_999_000_000);
    expect(checked.ok).toBe(true);
    const html = await renderPayPage(payloadHosted);
    expect(html).toContain("Demo payment link");
    expect(html).toContain("Invoice 1042");
    expect(html).toContain("₹499.00");
    expect(html).toContain("demo hosted-link preview");
    expect(html).not.toContain("UPI ID");
    expect(html).not.toContain("Open in UPI app");
    expect(html).not.toContain("<svg");
    expect(html).not.toContain("upi://");
  });

  it("renders a live hosted Checkout Studio page with QR, store name and signed return link", async () => {
    const liveHosted: PayPagePayload = {
      ...payload, kind: "hosted", merchantName: "Kapi & Co.",
      returnUrl: "https://shop.example.com/order/1042",
    };
    const token = signPayPage(liveHosted, "test-secret");
    expect(verifyPayPage(token, "test-secret", 1_899_999_000_000).ok).toBe(true);
    const html = await renderPayPage(liveHosted, {
      token: "signed-token", status: { status: "CREATED", claim_count: 0, awaiting_verification: true },
    });
    expect(html).toContain("Nelabs");
    expect(html).toContain("Checkout Studio");
    expect(html).toContain("Secure hosted checkout");
    expect(html).toContain("<h1>Checkout</h1>");
    expect(html).toContain("for Kapi &amp; Co.");
    expect(html).toContain("₹499.00");
    expect(html).toContain("<svg");
    expect(html).toContain("Open in UPI app");
    expect(html).toContain("Payment status");
    expect(html).toContain('href="https://shop.example.com/order/1042"');
    expect(html).toContain("Return to store");
    expect(html).toContain("Powered by Nelabs Checkout Studio");
    expect(html).not.toContain("<script");
    // A return URL must be http(s), never javascript:.
    expect(() => signPayPage({ ...liveHosted, returnUrl: "javascript:alert(1)" }, "test-secret"))
      .toThrow(/invalid pay page payload/);
  });

  it("renders the customer UTR claim form and read-only status on a live pay page", async () => {
    const html = await renderPayPage(payload, {
      token: "signed-token", status: { status: "CREATED", claim_count: 0, awaiting_verification: true }, message: null,
    });
    expect(html).toContain("Payment status");
    expect(html).toContain("Awaiting verification");
    expect(html).toContain('action="/pay/signed-token/utr"');
    expect(html).toContain('name="utr"');
    expect(html).toContain("Submit UTR");
    expect(html).toContain("Submitting a UTR only records your claim; it does not confirm the payment.");
    expect(html).not.toContain("<script");

    const confirmed = await renderPayPage(payload, { token: "signed-token", status: { status: "SUCCEEDED", claim_count: 1 } });
    expect(confirmed).toContain("Payment confirmed");
    expect(confirmed).not.toContain('action="/pay/signed-token/utr"');

    const received = await renderPayPage(payload, { token: "signed-token", status: { status: "CREATED", claim_count: 1 },
      message: "UTR received — awaiting verification." });
    expect(received).toContain("UTR received — awaiting verification.");
    expect(received).toContain("UTR received — awaiting verification"); // statusline from claim_count
  });

  it("renders a clearly labelled demo page with no UPI link or QR", async () => {
    const html = await renderPayPage({ ...payload, env: "demo" });
    expect(html).toContain("This is a demo page.");
    expect(html).toContain("No real payment");
    expect(html).not.toContain("Open in UPI app");
    expect(html).not.toContain("<svg");
  });

  it("has a generic unavailable page without echoing a token", () => {
    expect(renderPayPageUnavailable("expired")).toContain("This payment request has expired");
    expect(renderPayPageUnavailable("invalid")).toContain("Payment link not found");
  });
});
