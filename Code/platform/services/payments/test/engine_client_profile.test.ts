import { describe, it, expect, afterEach } from "vitest";
import http from "node:http";
import type { AddressInfo } from "node:net";
import { EngineClient, EngineError } from "../src/engine_client.js";

describe("EngineClient subscription profile header", () => {
  let server: http.Server | undefined;
  afterEach(async () => {
    if (server) await new Promise<void>((resolve) => server!.close(() => resolve()));
    server = undefined;
  });

  it("sends X-Profile-Id from configured engine profile on subscription calls", async () => {
    const seen: Array<string | undefined> = [];
    server = http.createServer((req, res) => {
      seen.push(req.headers["x-profile-id"] as string | undefined);
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({ data: [] }));
    });
    await new Promise<void>((resolve) => server!.listen(0, "127.0.0.1", resolve));
    const port = (server.address() as AddressInfo).port;
    const client = new EngineClient({
      baseUrl: `http://127.0.0.1:${port}`, apiKey: "test-key", profileId: "pro_test",
    });
    await client.listSubscriptions();
    await client.createSubscription({ amount: 100, interval: "month" });
    expect(seen).toEqual(["pro_test", "pro_test"]);
  });

  it("refuses subscription calls when the profile id is not configured", async () => {
    const client = new EngineClient({ baseUrl: "http://127.0.0.1:1", apiKey: "test-key" });
    await expect(client.listSubscriptions()).rejects.toBeInstanceOf(EngineError);
    await expect(client.createSubscription({ amount: 100, interval: "month" }))
      .rejects.toMatchObject({ status: 500 });
  });
});
