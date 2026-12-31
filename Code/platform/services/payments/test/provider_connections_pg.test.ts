import { describe, it, expect, beforeAll, afterAll, beforeEach } from "vitest";
import { testDatabaseUrl } from "../src/config.js";
import { poolFor, closePool, migrate, truncateAll, systemQuery } from "../src/db.js";
import { PgProviderConnectionStore, isUsable } from "../src/provider_connections.js";

/**
 * The Postgres store, exercised where the constraint lives.
 *
 * The unique index and the partial-update supersede are database behaviour, so a memory store test cannot
 * stand in for them: this is the only place that proves connecting twice does not stack two live rows.
 */
const url = testDatabaseUrl();
const describeDb = url ? describe : describe.skip;

describeDb("PgProviderConnectionStore", () => {
  const store = new PgProviderConnectionStore();
  beforeAll(async () => { poolFor(url!); await migrate(); });
  beforeEach(async () => {
    await truncateAll();
    await systemQuery("INSERT INTO merchant (id, name) VALUES ('tnt_a','A')");
  });
  afterAll(async () => { await closePool(); });

  const base = {
    merchantId: "tnt_a", provider: "razorpay", env: "live" as const, keyFingerprint: "fp_1",
    evidenceRef: "rzp_live_9k#fp_1", methods: ["upi_collect"], flows: ["authorize"],
    verifiedAt: new Date().toISOString(), expiresOn: "2027-12-14",
  };

  it("round-trips a connection and keeps the secret out of the schema", async () => {
    const saved = await store.save({ ...base, accountRef: "rzp_live_9k" });
    expect(saved.id).toMatch(/^pc_/);
    const rows = await store.list("tnt_a");
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ accountRef: "rzp_live_9k", keyFingerprint: "fp_1", state: "connected" });
    const cols = await systemQuery<{ column_name: string }>(
      `SELECT column_name FROM information_schema.columns WHERE table_name = 'provider_connection'`);
    expect(cols.map((c) => c.column_name)).not.toContain("key_secret");
  });

  it("connecting twice in the same environment supersedes instead of stacking", async () => {
    const first = await store.save({ ...base, accountRef: "rzp_live_old" });
    const second = await store.save({ ...base, accountRef: "rzp_live_new", keyFingerprint: "fp_2" });
    const live = (await store.list("tnt_a")).filter((c) => c.state === "connected");
    expect(live).toHaveLength(1);
    expect(live[0]!.id).toBe(second.id);
    expect(live[0]!.accountRef).toBe("rzp_live_new");
    const old = await store.get("tnt_a", first.id);
    expect(old?.state).toBe("revoked");       // history, not deletion
  });

  it("revoking retires the permissions that connection granted", async () => {
    await systemQuery(`INSERT INTO provider_permission (id, merchant_id, provider, method, flow, action, status, evidence_kind, evidence_ref, effective_from, expires_on)
      VALUES ('pp_conn_1','tnt_a','razorpay','upi_collect','one_time','create','active','merchant_authorisation','pp_conn_1#evidence',now(),'2027-12-14')`);
    const saved = await store.save({ ...base, accountRef: "rzp_live_9k" });
    const retired = await store.retirePermissions("tnt_a", "razorpay", new Date().toISOString());
    expect(retired).toBe(1);
    const rows = await systemQuery<{ status: string }>("SELECT status FROM provider_permission WHERE id = 'pp_conn_1'");
    expect(rows[0]!.status).toBe("revoked");
    expect(isUsable(saved)).toBe(true);
  });

  it("reattest moves the expiry and clears an expired state", async () => {
    const saved = await store.save({ ...base, accountRef: "rzp_live_9k", expiresOn: "2026-01-01" });
    expect(isUsable(saved)).toBe(false);
    const next = await store.reattest("tnt_a", saved.id, {
      keyFingerprint: "fp_9", evidenceRef: "rzp_live_9k#fp_9",
      verifiedAt: new Date().toISOString(), expiresOn: "2028-01-01",
    });
    expect(next).toMatchObject({ state: "connected", keyFingerprint: "fp_9", expiresOn: "2028-01-01" });
    expect(isUsable(next!)).toBe(true);
  });
});
