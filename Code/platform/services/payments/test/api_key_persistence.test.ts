import { describe, it, expect, beforeAll, afterAll, afterEach } from "vitest";
import request from "supertest";
import { createApp } from "../src/app.js";
import { seedKey, resetAuth } from "../src/auth.js";
import { poolFor, closePool, migrate, systemQuery, query } from "../src/db.js";
import { testDatabaseUrl } from "../src/config.js";

const OWNER = "key_apikey_db_owner";
const TENANT = "tnt_a";

beforeAll(async () => {
  const url = testDatabaseUrl();
  if (!url) throw new Error("test database URL is not configured");
  poolFor(url);
  await migrate();
});
afterAll(async () => { await closePool(); });
afterEach(async () => {
  resetAuth();
  await systemQuery("DELETE FROM api_key WHERE label LIKE 'persist-test-%'");
});

describe("API key persistence", () => {
  it("lists, creates and revokes a database-backed key through the live endpoints", async () => {
    seedKey(OWNER, TENANT, "owner", "db test owner");
    const app = createApp();
    const created = await request(app).post("/v1/api-keys").set("X-Api-Key", OWNER)
      .send({ label: "persist-test-checkout", role: "operator" });
    expect(created.status).toBe(201);
    expect(created.body.key).toMatch(/^nlbs_/);
    expect(created.body.role).toBe("operator");

    // The list must come from Postgres, not only from process memory.
    const rows = await query<{ id: string; prefix: string | null; role: string; status: string }>(
      TENANT, "SELECT id, prefix, role, status FROM api_key WHERE merchant_id = $1 AND id = $2", [created.body.id]);
    expect(rows[0]).toMatchObject({ role: "operator", status: "active" });
    expect(rows[0]?.prefix).toBe(created.body.prefix);

    const listed = await request(app).get("/v1/api-keys").set("X-Api-Key", OWNER);
    expect(listed.status).toBe(200);
    const row = (listed.body.data as Array<Record<string, unknown>>).find((k) => k.id === created.body.id);
    expect(row).toMatchObject({ label: "persist-test-checkout", role: "operator", prefix: created.body.prefix });

    const del = await request(app).delete(`/v1/api-keys/${created.body.id}`).set("X-Api-Key", OWNER);
    expect([200, 204]).toContain(del.status);
    const after = await query<{ status: string; revoked_at: string | null }>(
      TENANT, "SELECT status, revoked_at FROM api_key WHERE merchant_id = $1 AND id = $2", [created.body.id]);
    expect(after[0]?.status).toBe("revoked");
    expect(after[0]?.revoked_at).toBeTruthy();

    // A revoked key cannot authenticate.
    const rejected = await request(app).get("/v1/whoami").set("X-Api-Key", created.body.key);
    expect([401, 403]).toContain(rejected.status);
  });
});
