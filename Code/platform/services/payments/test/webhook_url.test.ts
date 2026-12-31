import { describe, it, expect } from "vitest";
import { validateWebhookEndpointUrl, isPrivateIpv4, isPrivateIpv6 } from "../src/webhook_url.js";

describe("webhook endpoint URL safety", () => {
  it("accepts public HTTPS endpoints", () => {
    expect(validateWebhookEndpointUrl("https://merchant.example/hooks")).toMatchObject({ ok: true });
    expect(validateWebhookEndpointUrl("https://9934-203-192-1-10.trycloudflare.com/webhooks/nelabs")).toMatchObject({ ok: true });
  });

  it("rejects localhost, internal names, credentials and non-HTTPS schemes", () => {
    for (const url of [
      "http://merchant.example/hooks",
      "https://localhost:4310/",
      "https://app.localhost/hooks",
      "https://service.local/hooks",
      "https://metadata.google.internal/computeMetadata/v1/",
      "https://user:pass@merchant.example/hooks",
      "https://merchant.example/hooks#frag",
    ]) {
      expect(validateWebhookEndpointUrl(url).ok, url).toBe(false);
    }
  });

  it("rejects loopback, private, link-local and reserved IP literals", () => {
    for (const url of [
      "https://127.0.0.1/hooks",
      "https://10.0.0.5/hooks",
      "https://172.16.4.2/hooks",
      "https://192.168.1.10/hooks",
      "https://169.254.169.254/latest/meta-data",
      "https://100.64.0.1/hooks",
      "https://[::1]/hooks",
      "https://[fe80::1]/hooks",
      "https://[fd00::1]/hooks",
    ]) {
      expect(validateWebhookEndpointUrl(url).ok, url).toBe(false);
    }
    expect(isPrivateIpv4("8.8.8.8")).toBe(false);
    expect(isPrivateIpv6("2606:4700:4700::1111")).toBe(false);
  });
});
