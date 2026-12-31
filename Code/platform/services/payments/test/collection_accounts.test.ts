import { describe, it, expect, beforeAll, afterAll, beforeEach } from "vitest";
import request from "supertest";
import { testDatabaseUrl } from "../src/config.js";
import { poolFor, closePool, migrate, truncateAll, systemQuery } from "../src/db.js";
import { createApp } from "../src/app.js";
import { seedKey } from "../src/auth.js";
import { accountsFor, pickCollectionAccount } from "../src/vpa_accounts.js";

/**
 * Collection accounts.
 *
 * A limit is only real if payments are attributed, so these tests write payments and check the derived
 * number rather than trusting a counter. Rotation is the other half: a full default must hand over to an
 * idle account instead of refusing the payer.
 */

const url = testDatabaseUrl();
const describeDb = url ? describe : describe.skip;
const OWNER = "key_acct_owner";
seedKey(OWNER, "tnt_a", "owner", "accounts owner");

async function vpa(id: string, vpaText: string, opts: { isDefault?: boolean; accepting?: boolean; limit?: number | null } = {}) {
  await systemQuery(
    `INSERT INTO upi_vpa (id, merchant_id, vpa, label, holder_name, evidence_kind, evidence_ref, status, accepting, is_default, daily_limit_minor)
     VALUES ($1,'tnt_a',$2,'',$2,'merchant_authorisation','ev_1','active',$3,$4,$5)`,
    [id, vpaText, opts.accepting ?? true, opts.isDefault ?? false, opts.limit ?? null]);
}

async function payment(id: string, amount: number, vpaId: string | null, status = "SUCCEEDED") {
  await systemQuery(
    `INSERT INTO payment (merchant_id, id, status, amount, currency, method, state_version, reference, created_at, vpa_id)
     VALUES ('tnt_a',$1,$2,$3,'INR','upi_collect',0,$1, now(), $4)`,
    [id, status, amount, vpaId]);
}

describeDb("collection accounts", () => {
  beforeAll(async () => { poolFor(url!); await migrate(); });
  beforeEach(async () => {
    await truncateAll();
    await systemQuery("INSERT INTO merchant (id, name) VALUES ('tnt_a','A')");
  });
  afterAll(async () => { await closePool(); });

  it("derives today's takings from the payments attributed to the account", async () => {
    await vpa("v1", "shop@okhdfcbank", { isDefault: true, limit: 500_000 });
    await payment("p1", 120_000, "v1");
    await payment("p2", 80_000, "v1");
    await payment("p3", 90_000, null);              // unattributed: not this account's takings
    const [acct] = await accountsFor("tnt_a");
    expect(acct).toMatchObject({ id: "v1", usedTodayMinor: 200_000, dailyLimitMinor: 500_000, isDefault: true });
  });

  it("rotates to an idle account when the default is full", async () => {
    await vpa("v1", "shop@okhdfcbank", { isDefault: true, limit: 100_000 });
    await vpa("v2", "shop@okicici", { limit: 100_000 });
    await payment("p1", 90_000, "v1");
    const pick = await pickCollectionAccount("tnt_a", 50_000);
    expect(pick.account?.id).toBe("v2");
    expect(pick.refused).toBeNull();
    expect(pick.considered).toBe(2);
  });

  it("refuses only when every accepting account would exceed its limit", async () => {
    await vpa("v1", "shop@okhdfcbank", { isDefault: true, limit: 100_000 });
    await vpa("v2", "shop@okicici", { limit: 100_000 });
    await payment("p1", 90_000, "v1");
    await payment("p2", 95_000, "v2");
    const pick = await pickCollectionAccount("tnt_a", 20_000);
    expect(pick.account).toBeNull();
    expect(pick.refused).toBe("account_daily_limit_reached");
  });

  it("an account with no limit never blocks, and skipping a paused one", async () => {
    await vpa("v1", "shop@okhdfcbank", { isDefault: true });
    await vpa("v2", "shop@okicici", { accepting: false });
    const pick = await pickCollectionAccount("tnt_a", 10_000_000);
    expect(pick.account?.id).toBe("v1");
  });

  it("a merchant with no accounts is not an error — the payment just carries no account", async () => {
    const pick = await pickCollectionAccount("tnt_a", 1000);
    expect(pick).toMatchObject({ account: null, refused: null, considered: 0 });
  });
});

describeDb("default and limit switches", () => {
  beforeAll(async () => { poolFor(url!); await migrate(); });
  beforeEach(async () => {
    await truncateAll();
    await systemQuery("INSERT INTO merchant (id, name) VALUES ('tnt_a','A')");
    await vpa("v1", "shop@okhdfcbank", { isDefault: true });
    await vpa("v2", "shop@okicici");
  });
  afterAll(async () => { await closePool(); });

  const app = () => createApp();

  it("moves the default, and there is only ever one", async () => {
    const res = await request(app()).patch("/v1/upi/vpas/v2").set("X-Api-Key", OWNER).send({ is_default: true });
    expect(res.status).toBe(200);
    const rows = await systemQuery<{ id: string; is_default: boolean }>(
      "SELECT id, is_default FROM upi_vpa WHERE merchant_id='tnt_a' ORDER BY id");
    expect(rows.filter((r) => r.is_default).map((r) => r.id)).toEqual(["v2"]);
  });

  it("pauses an account without revoking its evidence", async () => {
    const res = await request(app()).patch("/v1/upi/vpas/v1").set("X-Api-Key", OWNER).send({ accepting: false });
    expect(res.status).toBe(200);
    const row = (await systemQuery<{ accepting: boolean; status: string }>(
      "SELECT accepting, status FROM upi_vpa WHERE id='v1'"))[0]!;
    expect(row.accepting).toBe(false);
    expect(row.status).toBe("active");           // evidence is untouched
  });

  it("refuses a limit that is not a positive integer", async () => {
    const res = await request(app()).patch("/v1/upi/vpas/v1").set("X-Api-Key", OWNER).send({ daily_limit_minor: 0 });
    expect(res.status).toBe(422);
    expect(res.body.code).toBe("invalid_limit");
  });

  it("clears a limit with null", async () => {
    await request(app()).patch("/v1/upi/vpas/v1").set("X-Api-Key", OWNER).send({ daily_limit_minor: 50000 });
    const res = await request(app()).patch("/v1/upi/vpas/v1").set("X-Api-Key", OWNER).send({ daily_limit_minor: null });
    expect(res.status).toBe(200);
    expect(res.body.daily_limit_minor).toBeNull();
  });
});
