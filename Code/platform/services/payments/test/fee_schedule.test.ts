import { describe, it, expect } from "vitest";
import request from "supertest";
import { createApp } from "../src/app.js";
import { seedKey } from "../src/auth.js";

/**
 * Fee schedule: the only honest source of a cost figure.
 *
 * No connector response carries a processing fee, so the merchant declares the rate they were
 * quoted and any total derived from it is an estimate. These tests pin the bounds and the
 * provenance, because a cost screen that forgets it is an estimate is a lie about money.
 */

const OWNER = "key_fee_owner";
const VIEWER = "key_fee_viewer";
seedKey(OWNER, "tnt_a", "owner", "fee owner");
seedKey(VIEWER, "tnt_a", "viewer", "fee viewer");

const app = () => createApp({});

describe("fee schedule", () => {
  it("is empty until declared, and says where rates come from", async () => {
    const res = await request(app()).get("/v1/fee-schedule").set("X-Api-Key", OWNER);
    expect(res.status).toBe(200);
    expect(res.body.rates).toEqual([]);
    expect(res.body.provenance).toBe("merchant_declared");
    expect(res.body.note).toMatch(/estimate/);
  });

  it("stores a declared rate and returns it", async () => {
    const put = await request(app()).put("/v1/fee-schedule/razorpay").set("X-Api-Key", OWNER)
      .send({ rate_bps: 200, fixed_paise: 0 });
    expect(put.status).toBe(200);
    expect(put.body.rateBps).toBe(200);
    const get = await request(app()).get("/v1/fee-schedule").set("X-Api-Key", OWNER);
    const row = get.body.rates.find((r: { provider: string }) => r.provider === "razorpay");
    expect(row).toMatchObject({ rateBps: 200, fixedPaise: 0 });
    expect(row.declaredBy).toMatch(/^key_/);
    expect(row.declaredAt).toBeTruthy();
  });

  it("refuses a rate that cannot be a rate", async () => {
    for (const body of [{ rate_bps: 6000 }, { rate_bps: 1.5 }, { rate_bps: -1 }, { rate_bps: 100, fixed_paise: -5 }]) {
      const res = await request(app()).put("/v1/fee-schedule/razorpay").set("X-Api-Key", OWNER).send(body);
      expect(res.status, JSON.stringify(body)).toBe(422);
    }
  });

  it("refuses a viewer, because a declared rate is a commitment", async () => {
    const res = await request(app()).put("/v1/fee-schedule/razorpay").set("X-Api-Key", VIEWER)
      .send({ rate_bps: 100 });
    expect(res.status).toBe(403);
  });

  it("keeps a rate across a restart of the same store", async () => {
    await request(app()).put("/v1/fee-schedule/paytm").set("X-Api-Key", OWNER).send({ rate_bps: 150, fixed_paise: 100 });
    const again = await request(app()).get("/v1/fee-schedule").set("X-Api-Key", OWNER);
    expect(again.body.rates.find((r: { provider: string }) => r.provider === "paytm"))
      .toMatchObject({ rateBps: 150, fixedPaise: 100 });
  });
});
