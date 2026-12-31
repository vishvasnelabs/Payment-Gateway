import { describe, it, expect } from "vitest";
import { validateWebhookEndpointUrl } from "../server/webhook_url.js";

describe("console webhook endpoint URL safety", () => {
  it("accepts public HTTPS and blocks localhost/private targets", () => {
    expect(validateWebhookEndpointUrl("https://merchant.example/hooks").ok).toBe(true);
    expect(validateWebhookEndpointUrl("https://localhost:4310/").ok).toBe(false);
    expect(validateWebhookEndpointUrl("http://merchant.example/hooks").ok).toBe(false);
    expect(validateWebhookEndpointUrl("https://127.0.0.1/hooks").ok).toBe(false);
    expect(validateWebhookEndpointUrl("https://192.168.0.10/hooks").ok).toBe(false);
  });
});
