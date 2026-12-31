import { describe, it, expect, afterEach } from "vitest";
import http from "node:http";
import request from "supertest";
import { EngineClient, EngineError } from "../src/engine_client.js";
import type { EngineClient as EngineClientType } from "../src/engine_client.js";
import { engineConnectorAccountDetails, engineConnectorTypeFor, ProvisioningError } from "../src/provisioning.js";
import { createApp } from "../src/app.js";

interface Captured {
  method: string;
  url: string;
  headers: http.IncomingHttpHeaders;
  body: string;
}

const servers: http.Server[] = [];

afterEach(async () => {
  await Promise.all(servers.splice(0).map((s) => new Promise<void>((resolve) => s.close(() => resolve()))));
});

function json(res: http.ServerResponse, status: number, body: unknown): void {
  res.writeHead(status, { "content-type": "application/json" });
  res.end(JSON.stringify(body));
}

async function serve(
  handler: (req: http.IncomingMessage, captured: Captured, res: http.ServerResponse) => void,
): Promise<{ url: string; calls: Captured[] }> {
  const calls: Captured[] = [];
  const server = http.createServer((req, res) => {
    let body = "";
    req.on("data", (chunk) => { body += String(chunk); });
    req.on("end", () => {
      const captured: Captured = { method: req.method ?? "", url: req.url ?? "", headers: req.headers, body };
      calls.push(captured);
      handler(req, captured, res);
    });
  });
  servers.push(server);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", () => resolve()));
  const port = (server.address() as { port: number }).port;
  return { url: `http://127.0.0.1:${port}`, calls };
}

describe("engine authentication boundaries", () => {
  it("creates a missing merchant with the admin header, never as a merchant api-key", async () => {
    const { url, calls } = await serve((req, captured, res) => {
      if (captured.method === "GET" && captured.url === "/accounts/mch_tnt_probe") {
        json(res, 401, { error: { code: "IR_01", message: "account not found" } });
        return;
      }
      if (captured.method === "POST" && captured.url === "/accounts") {
        json(res, 200, { merchant_id: "mch_tnt_probe" });
        return;
      }
      json(res, 404, {});
    });
    const client = new EngineClient({ baseUrl: url, apiKey: "merchant-secret", adminApiKey: "admin-secret" });
    await client.createMerchant("mch_tnt_probe", "Probe");
    expect(calls.map((c) => `${c.method} ${c.url}`)).toEqual(["GET /accounts/mch_tnt_probe", "POST /accounts"]);
    for (const call of calls) {
      expect(call.headers.authorization).toBe("admin-api-key=admin-secret");
      expect(call.headers["api-key"]).toBeUndefined();
    }
    expect(JSON.parse(calls[1]!.body)).toEqual({ merchant_id: "mch_tnt_probe", merchant_name: "Probe" });
  });

  it("reuses an existing merchant instead of attempting a duplicate create", async () => {
    const { url, calls } = await serve((_req, _captured, res) => {
      json(res, 200, { merchant_id: "mch_existing" });
    });
    const client = new EngineClient({ baseUrl: url, apiKey: "merchant-secret", adminApiKey: "admin-secret" });
    await client.createMerchant("mch_existing", "Existing");
    expect(calls).toHaveLength(1);
    expect(calls[0]!.method).toBe("GET");
  });

  it("refuses admin provisioning when no admin key is configured", async () => {
    const { url, calls } = await serve((_req, _captured, res) => json(res, 200, {}));
    const client = new EngineClient({ baseUrl: url, apiKey: "merchant-secret" });
    await expect(client.createMerchant("mch_probe", "Probe")).rejects.toBeInstanceOf(EngineError);
    expect(calls).toHaveLength(0);
  });

  it("creates a connector on the collection path with the merchant key and engine payload", async () => {
    const { url, calls } = await serve((req, captured, res) => {
      if (captured.method === "POST" && captured.url === "/account/mch_tnt_probe/connectors") {
        json(res, 200, { merchant_connector_id: "mca_probe" });
        return;
      }
      json(res, 404, {});
    });
    const client = new EngineClient({ baseUrl: url, apiKey: "merchant-secret", adminApiKey: "admin-secret" });
    const out = await client.createConnectorAccount({
      merchantId: "mch_tnt_probe",
      connector: "razorpay",
      connectorType: "payment_processor",
      connectorAccountDetails: { auth_type: "BodyKey", api_key: "rzp_test_probe", key1: "secret" },
    });
    expect(out).toEqual({ merchant_connector_id: "mca_probe" });
    expect(calls).toHaveLength(1);
    expect(calls[0]!.headers["api-key"]).toBe("merchant-secret");
    expect(calls[0]!.headers.authorization).toBeUndefined();
    expect(JSON.parse(calls[0]!.body)).toEqual({
      connector_type: "payment_processor",
      connector_name: "razorpay",
      connector_account_details: { auth_type: "BodyKey", api_key: "rzp_test_probe", key1: "secret" },
      disabled: false,
    });
  });
});

describe("engine readiness probe", () => {
  it("reports reachable only while the health endpoint answers 2xx", async () => {
    let up = true;
    const { url } = await serve((_req, _captured, res) => {
      if (up) { res.writeHead(200); res.end("health is good"); }
      else json(res, 503, { status: "down" });
    });
    const client = new EngineClient({ baseUrl: url, apiKey: "merchant-secret" });
    expect(await client.probe()).toEqual({ reachable: true, status: 200 });
    up = false;
    expect(await client.probe()).toEqual({ reachable: false, status: 503 });
  });

  it("serialises backend readiness only when the configured engine answers", async () => {
    const ready = createApp({
      engine: { probe: async () => ({ reachable: true, status: 200 }) } as unknown as EngineClientType,
    });
    const ok = await request(ready).get("/ready");
    expect(ok.status).toBe(200);
    expect(ok.body).toMatchObject({ status: "ready", engine: { configured: true, reachable: true } });

    const down = createApp({
      engine: { probe: async () => ({ reachable: false, status: null }) } as unknown as EngineClientType,
    });
    const unavailable = await request(down).get("/ready");
    expect(unavailable.status).toBe(503);
    expect(unavailable.body).toMatchObject({ status: "not_ready", engine: { configured: true, reachable: false } });
    expect(unavailable.body.message).toMatch(/not reachable/i);

    const bare = createApp();
    const noEngine = await request(bare).get("/ready");
    expect(noEngine.status).toBe(200);
    expect(noEngine.body).toMatchObject({ status: "ready", engine: { configured: false } });
  });
});

describe("connector credential and type mapping", () => {
  it("maps Razorpay's dashboard fields to the engine BodyKey shape", () => {
    expect(engineConnectorAccountDetails("razorpay", { key_id: "rzp_test_probe", key_secret: "s" }))
      .toEqual({ auth_type: "BodyKey", api_key: "rzp_test_probe", key1: "s" });
  });

  it("maps PhonePe's dashboard fields to the engine SignatureKey shape", () => {
    expect(engineConnectorAccountDetails("phonepe", { merchant_id: "MID", salt_key: "salt", salt_index: "1" }))
      .toEqual({ auth_type: "SignatureKey", api_key: "MID", key1: "salt", api_secret: "1" });
  });

  it("refuses missing credentials and unknown providers before touching the engine", () => {
    expect(() => engineConnectorAccountDetails("razorpay", { key_id: "rzp_test_probe" }))
      .toThrow(ProvisioningError);
    expect(() => engineConnectorAccountDetails("paytm", { merchant_id: "MID", merchant_key: "key" }))
      .toThrow(/not configured/i);
  });

  it("translates product connector categories to the engine's ConnectorType names", () => {
    expect(engineConnectorTypeFor("payment_processor")).toBe("payment_processor");
    expect(engineConnectorTypeFor("three_ds")).toBe("authentication_processor");
    expect(engineConnectorTypeFor("fraud_risk")).toBe("payment_vas");
    expect(engineConnectorTypeFor("method_authentication")).toBe("payment_method_auth");
    expect(engineConnectorTypeFor("tax")).toBe("tax_processor");
    expect(() => engineConnectorTypeFor("unknown_category")).toThrow(ProvisioningError);
  });
});
