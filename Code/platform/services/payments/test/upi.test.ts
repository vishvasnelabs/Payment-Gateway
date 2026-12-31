import { describe, it, expect } from "vitest";
import {
  assertFlowSupported, assertAmountMatches, capabilityOf, fallbackWithoutApp,
  renderIntent, renderQr, handoff,
  UnsupportedUpiFlow, MissingProviderData, ExpiredProviderData, AmountMismatch,
} from "../src/upi.js";

const NOW = new Date("2026-12-08T10:00:00Z").getTime();

describe("capability — fail closed", () => {
  it("an unknown provider is absent, not assumed working", () => {
    expect(capabilityOf("some-new-connector")).toEqual({ collect: "absent", intent: "absent", qr: "absent" });
    expect(() => assertFlowSupported("some-new-connector", "qr")).toThrow(UnsupportedUpiFlow);
  });

  it("razorpay is collect-only — intent and QR are refused by the connector itself", () => {
    expect(() => assertFlowSupported("razorpay", "collect")).not.toThrow();
    expect(() => assertFlowSupported("razorpay", "intent")).toThrow(/cannot serve UPI intent \(absent\)/);
    expect(() => assertFlowSupported("razorpay", "qr")).toThrow(/cannot serve UPI qr \(absent\)/);
  });

  it("iatapay can collect; its intent is declared but not onboarded; no QR anywhere", () => {
    expect(() => assertFlowSupported("iatapay", "collect")).not.toThrow();
    expect(() => assertFlowSupported("iatapay", "intent")).toThrow(/IATA Pay onboarding required/);
    expect(() => assertFlowSupported("iatapay", "qr")).toThrow(/cannot serve UPI qr/);
  });

  it("paytm and phonepe declare intent but serve it through UCS, which is not deployed", () => {
    for (const p of ["paytm", "phonepe"]) {
      expect(() => assertFlowSupported(p, "intent")).toThrow(/Unified Connector Service/);
    }
  });
});

describe("intent — provider-issued only", () => {
  const providerUri = "upi://pay?pa=merchant@iatapay&pn=Nelabs&am=10.00&tr=TXN123&tn=Order";

  it("returns the provider's uri byte for byte", () => {
    const out = renderIntent({ sdk_uri: providerUri }, 1000, NOW);
    expect(out.sdkUri).toBe(providerUri);
    expect(out.kind).toBe("intent");
  });

  it("refuses to invent an intent when the provider gave none", () => {
    expect(() => renderIntent({}, 1000, NOW)).toThrow(MissingProviderData);
    expect(() => renderIntent({ sdk_uri: "" }, 1000, NOW)).toThrow(MissingProviderData);
  });

  it("refuses a uri that is not a uri — a placeholder is not a payment", () => {
    expect(() => renderIntent({ sdk_uri: "pending" }, 1000, NOW)).toThrow(MissingProviderData);
  });

  it("stops when the provider's amount disagrees with ours", () => {
    expect(() => renderIntent({ sdk_uri: providerUri }, 5000, NOW)).toThrow(AmountMismatch);
  });

  it("does not invent an amount when the provider embeds none", () => {
    const noAmount = "upi://pay?pa=merchant@iatapay&pn=Nelabs&tr=TXN1";
    expect(() => assertAmountMatches(noAmount, 1000)).not.toThrow();
    expect(renderIntent({ sdk_uri: noAmount }, 1000, NOW).sdkUri).toBe(noAmount);
  });

  it("refuses a handoff window that has already closed", () => {
    expect(() => renderIntent({ sdk_uri: providerUri, display_to_timestamp: NOW / 1000 - 60 }, 1000, NOW))
      .toThrow(ExpiredProviderData);
  });
});

describe("qr — provider-issued only", () => {
  it("returns the provider's qr url and image", () => {
    const out = renderQr({ qr_code_url: "https://qr.iatapay.com/abc", image_data_url: "https://qr.iatapay.com/abc.png" }, NOW);
    expect(out).toMatchObject({ kind: "qr", qrUrl: "https://qr.iatapay.com/abc", imageUrl: "https://qr.iatapay.com/abc.png" });
  });

  it("refuses to render a QR it would have to generate itself", () => {
    expect(() => renderQr({ image_data_url: "https://qr/x.png" }, NOW)).toThrow(MissingProviderData);
  });

  it("expires with the provider's window", () => {
    expect(() => renderQr({ qr_code_url: "https://qr/x", display_to_timestamp: NOW - 1 }, NOW))
      .toThrow(ExpiredProviderData);
  });
});

describe("fallback when no UPI app is installed", () => {
  it("falls back to collect on the same provider", () => {
    expect(fallbackWithoutApp("razorpay")).toMatchObject({ kind: "collect", provider: "razorpay" });
  });

  it("says there is no route rather than inventing one", () => {
    expect(fallbackWithoutApp("paypal")).toMatchObject({ kind: "none" });
    expect(fallbackWithoutApp("unknown-co")).toMatchObject({ kind: "none" });
  });
});

describe("the journey", () => {
  it("refuses a flow the provider cannot serve before rendering anything", () => {
    expect(() => handoff("razorpay", "qr", { qr_code_url: "https://qr/x" }, 1000, NOW)).toThrow(UnsupportedUpiFlow);
  });

  it("falls back rather than throw when the provider returned no next action", () => {
    // Collect is usable on iatapay, so a missing next action degrades to collect.
    const out = handoff("iatapay", "collect", null, 1000, NOW);
    expect(out.step).toBe("fallback");
    if (out.step === "fallback") expect(out.route).toMatchObject({ kind: "collect" });
  });
});
