import { describe, it, expect, beforeAll, afterAll } from "vitest";
import request from "supertest";
import { testDatabaseUrl } from "../src/config.js";
import { poolFor, closePool, migrate, truncateAll, systemQuery } from "../src/db.js";
import { createApp } from "../src/app.js";

/**
 * The merchant's own profile.
 *
 * One editable field on one row, so the tests are about the boundaries rather than the happy path:
 * a viewer may not read it, another merchant's key cannot see or rename this one, an empty name is
 * refused, and the read reports the stored row rather than a friendly default.
 */

const url = testDatabaseUrl();
const describeDb = url ? describe : describe.skip;

describeDb("merchant profile", () => {
  beforeAll(async () => {
    poolFor(url!);
    await migrate();
    await truncateAll();
    await systemQuery("INSERT INTO merchant (id, name, status) VALUES ('tnt_a','Tenant A','active'), ('tnt_b','Tenant B','active')");
  });

  afterAll(async () => { await closePool(); });

  it("returns the stored profile for its own merchant", async () => {
    const app = createApp({});
    const res = await request(app).get("/v1/merchant").set("X-Api-Key", "key_tenant_a");
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ id: "tnt_a", name: "Tenant A", status: "active" });
    expect(typeof res.body.createdAt).toBe("string");
  });

  it("does not let another merchant's key read this profile", async () => {
    const app = createApp({});
    const res = await request(app).get("/v1/merchant").set("X-Api-Key", "key_tenant_b");
    expect(res.status).toBe(200);
    expect(res.body.id).toBe("tnt_b");
    expect(res.body.name).toBe("Tenant B");
  });

  it("refuses a viewer, because the profile is owner business", async () => {
    const app = createApp({});
    // A viewer key, seeded the same way the API does it.
    const { seedKey } = await import("../src/auth.js");
    seedKey("key_viewer_merchant", "tnt_a", "viewer", "read only");
    const res = await request(app).get("/v1/merchant").set("X-Api-Key", "key_viewer_merchant");
    expect(res.status).toBe(403);
  });

  it("renames and audits, and the read reflects it", async () => {
    const app = createApp({});
    const put = await request(app).patch("/v1/merchant").set("X-Api-Key", "key_tenant_a")
      .send({ name: "Patel Traders" });
    expect(put.status).toBe(200);
    expect(put.body.name).toBe("Patel Traders");

    const read = await request(app).get("/v1/merchant").set("X-Api-Key", "key_tenant_a");
    expect(read.body.name).toBe("Patel Traders");

    const audit = await request(app).get("/v1/audit").set("X-Api-Key", "key_tenant_a");
    const entry = (audit.body as { data: Array<{ action: string; after?: { name?: string } }> }).data.at(-1);
    expect(entry?.action).toBe("merchant.renamed");
    expect(entry?.after?.name).toBe("Patel Traders");
  });

  it("refuses a name shorter than two characters and leaves the row alone", async () => {
    const app = createApp({});
    const before = (await request(app).get("/v1/merchant").set("X-Api-Key", "key_tenant_a")).body.name;
    const res = await request(app).patch("/v1/merchant").set("X-Api-Key", "key_tenant_a").send({ name: " A " });
    expect(res.status).toBe(422);
    expect(res.body.code).toBe("invalid_name");
    const after = (await request(app).get("/v1/merchant").set("X-Api-Key", "key_tenant_a")).body.name;
    expect(after).toBe(before);
  });
});
