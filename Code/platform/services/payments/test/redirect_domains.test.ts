import { describe, it, expect, beforeAll, afterAll, beforeEach } from "vitest";
import request from "supertest";
import { testDatabaseUrl } from "../src/config.js";
import { poolFor, closePool, migrate, truncateAll, systemQuery } from "../src/db.js";
import { createApp } from "../src/app.js";
import { seedKey } from "../src/auth.js";
import { PgPaymentStore } from "../src/store.js";
import { normaliseHost, checkReturnUrl } from "../src/redirect.js";

/**
 * Allowed return domains.
 *
 * The failure mode is not a broken page, it is a credible one on someone else's host. So the rules are
 * tested in both directions: a host that is not listed is refused before anything is created, and an
 * empty list refuses everything rather than falling back to "any".
 */

const url = testDatabaseUrl();
const describeDb = url ? describe : describe.skip;
const OWNER = "key_redirect_owner";
const VIEWER = "key_redirect_viewer";
seedKey(OWNER, "tnt_a", "owner", "redirect owner");
seedKey(VIEWER, "tnt_a", "viewer", "redirect viewer");

describe("host rules", () => {
  it("accepts a plain host and normalises case", () => {
    expect(normaliseHost("Shop.Example.com")).toBe("shop.example.com");
    expect(normaliseHost("shop.example.com:8443")).toBe("shop.example.com:8443");
  });

  it("rejects anything that is a pattern rather than a host", () => {
    for (const bad of ["https://shop.example.com", "*.example.com", ".example.com", "shop.example.com/x",
                       "shop example.com", "shop..example.com", ""]) {
      expect(normaliseHost(bad), bad).toBeNull();
    }
  });

  it("refuses every return_url when no host is configured", () => {
    const v = checkReturnUrl("https://shop.example.com/done", []);
    expect(v).toMatchObject({ ok: false, code: "redirect_domain_not_configured" });
  });

  it("refuses a host that is not on the list, and allows one that is", () => {
    expect(checkReturnUrl("https://evil.example.net/done", ["shop.example.com"]))
      .toMatchObject({ ok: false, code: "redirect_domain_not_allowed" });
    expect(checkReturnUrl("https://shop.example.com/done", ["shop.example.com"]))
      .toMatchObject({ ok: true, host: "shop.example.com" });
  });

  it("refuses a relative or non-http value", () => {
    expect(checkReturnUrl("/done", [])).toMatchObject({ ok: false, code: "invalid_return_url" });
    expect(checkReturnUrl("javascript:alert(1)", [])).toMatchObject({ ok: false, code: "invalid_return_url" });
  });
});

describe("a fresh deployment with no database", () => {
  it("refuses a return_url rather than passing it upstream", async () => {
    const app = createApp({});
    const res = await request(app).post("/v1/payments").set("X-Api-Key", OWNER)
      .set("Idempotency-Key", "redirect-1-abcdefghijkl")
      .send({ amount: 1000, currency: "INR", method: "upi_collect", reference: "REF-R", return_url: "https://shop.example.com/done" });
    expect(res.status).toBe(422);
    expect(res.body.code).toBe("redirect_domain_not_configured");
  });
});

describeDb("a merchant's allowlist", () => {
  beforeAll(async () => { poolFor(url!); await migrate(); });
  beforeEach(async () => {
    await truncateAll();
    await systemQuery("INSERT INTO merchant (id, name) VALUES ('tnt_a','A')");
  });
  afterAll(async () => { await closePool(); });

  const app = () => createApp({ store: new PgPaymentStore() });

  it("stores hosts, replaces the list, and refuses a bad entry", async () => {
    const a = app();
    const put = await request(a).put("/v1/merchant/redirect-domains").set("X-Api-Key", OWNER)
      .send({ domains: ["Shop.Example.com", "pay.example.com"] });
    expect(put.status).toBe(200);
    expect(put.body.data).toEqual(["pay.example.com", "shop.example.com"]);

    const get = await request(a).get("/v1/merchant/redirect-domains").set("X-Api-Key", OWNER);
    expect(get.body.data).toHaveLength(2);

    const bad = await request(a).put("/v1/merchant/redirect-domains").set("X-Api-Key", OWNER)
      .send({ domains: ["*.example.com"] });
    expect(bad.status).toBe(422);
    expect(bad.body.code).toBe("invalid_domain");
    // …and the bad write did not clear the good list.
    expect((await request(a).get("/v1/merchant/redirect-domains").set("X-Api-Key", OWNER)).body.data).toHaveLength(2);
  });

  it("refuses a viewer", async () => {
    const res = await request(app()).put("/v1/merchant/redirect-domains").set("X-Api-Key", VIEWER)
      .send({ domains: ["shop.example.com"] });
    expect(res.status).toBe(403);
  });

  it("lets a listed host through and refuses an unlisted one", async () => {
    await request(app()).put("/v1/merchant/redirect-domains").set("X-Api-Key", OWNER)
      .send({ domains: ["shop.example.com"] });

    const allowed = await request(app()).post("/v1/payments").set("X-Api-Key", OWNER)
      .set("Idempotency-Key", "redirect-2-abcdefghijkl")
      .send({ amount: 1000, currency: "INR", method: "upi_collect", reference: "REF-R2",
              return_url: "https://shop.example.com/done" });
    expect(allowed.status).toBe(201);

    const refused = await request(app()).post("/v1/payments").set("X-Api-Key", OWNER)
      .set("Idempotency-Key", "redirect-3-abcdefghijkl")
      .send({ amount: 1000, currency: "INR", method: "upi_collect", reference: "REF-R3",
              return_url: "https://evil.example.net/done" });
    expect(refused.status).toBe(422);
    expect(refused.body.code).toBe("redirect_domain_not_allowed");
  });

  it("audits the change, because who opened a redirect target is a fact worth keeping", async () => {
    const a = app();
    await request(a).put("/v1/merchant/redirect-domains").set("X-Api-Key", OWNER)
      .send({ domains: ["shop.example.com"] });
    const audit = await request(a).get("/v1/audit").set("X-Api-Key", OWNER);
    // The in-process audit outlives a single test, so take the newest entry rather than the first.
    const entry = (audit.body as { data: Array<{ action: string; after?: { domains?: string[] } }> }).data
      .filter((e) => e.action === "merchant.redirect_domains_set").at(-1);
    expect(entry?.after?.domains).toEqual(["shop.example.com"]);
  });
});
