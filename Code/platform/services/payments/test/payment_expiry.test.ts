import { describe, it, expect, beforeAll, afterAll, beforeEach } from "vitest";
import request from "supertest";
import { testDatabaseUrl } from "../src/config.js";
import { poolFor, closePool, migrate, truncateAll, systemQuery } from "../src/db.js";
import { createApp } from "../src/app.js";
import { seedKey } from "../src/auth.js";
import { PgPaymentStore } from "../src/store.js";
import { FixedReader } from "../src/engine.js";
import { expiryFrom, isExpired, DEFAULT_EXPIRY_SECONDS, type Payment } from "../src/payments.js";

/**
 * Expiry is the invitation's deadline, not the record's.
 *
 * The three rules worth holding: a request gets a bounded deadline (or is refused), "expired" never
 * overrides "we do not know", and money that arrives after the deadline still settles — audited as a
 * late recovery, because that is exactly the case support gets asked about.
 */

const url = testDatabaseUrl();
const describeDb = url ? describe : describe.skip;
const OWNER = "key_expiry_owner";
seedKey(OWNER, "tnt_a", "owner", "expiry owner");

const base = { amount: 10000, currency: "INR" as const, method: "upi_collect" as const, reference: "REF-E1" };

describe("expiry rules", () => {
  it("defaults to fifteen minutes when the caller says nothing", () => {
    const at = new Date("2026-12-14T10:00:00.000Z");
    const { expiresAt, problem } = expiryFrom({ ...base } as never, at);
    expect(problem).toBeUndefined();
    expect(expiresAt).toBe(new Date(at.getTime() + DEFAULT_EXPIRY_SECONDS * 1000).toISOString());
  });

  it("bounds what a caller may ask for", () => {
    const at = new Date("2026-12-14T10:00:00.000Z");
    expect(expiryFrom({ ...base, expires_in: 30 } as never, at).problem).toMatch(/between/);
    expect(expiryFrom({ ...base, expires_in: 90_000 } as never, at).problem).toMatch(/between/);
    expect(expiryFrom({ ...base, expires_in: 12.5 } as never, at).problem).toMatch(/whole number/);
    expect(expiryFrom({ ...base, expires_in: 3600 } as never, at).expiresAt)
      .toBe(new Date(at.getTime() + 3_600_000).toISOString());
  });

  it("never calls an unknown outcome expired, and never a settled one", () => {
    const now = new Date("2026-12-14T12:00:00.000Z");
    const baseP = { expiresAt: "2026-12-14T10:00:00.000Z" } as Payment;

    expect(isExpired({ ...baseP, status: "PENDING_VERIFICATION" }, now)).toBe(false);
    expect(isExpired({ ...baseP, status: "SUCCEEDED" }, now)).toBe(false);
    expect(isExpired({ ...baseP, status: "FAILED" }, now)).toBe(false);
    expect(isExpired({ ...baseP, status: "CREATED" }, now)).toBe(true);
    expect(isExpired({ ...baseP, status: "CREATED", expiresAt: undefined }, now)).toBe(false);
  });
});

describeDb("expiry on a stored payment", () => {
  beforeAll(async () => { poolFor(url!); await migrate(); });
  beforeEach(async () => {
    await truncateAll();
    await systemQuery("INSERT INTO merchant (id, name) VALUES ('tnt_a','A')");
  });
  afterAll(async () => { await closePool(); });

  it("stores the deadline and reports it on the payment", async () => {
    const app = createApp({ store: new PgPaymentStore() });
    const res = await request(app).post("/v1/payments").set("X-Api-Key", OWNER)
      .set("Idempotency-Key", "expiry-1-abcdefghijkl").send({ ...base, expires_in: 600 });
    expect(res.status).toBe(201);
    expect(res.body.expiresAt).toBeTruthy();

    const detail = await request(app).get(`/v1/payments/${res.body.id}`).set("X-Api-Key", OWNER);
    expect(detail.body.expired).toBe(false);
    expect(detail.body.expiresAt).toBe(res.body.expiresAt);
  });

  it("refuses an expiry outside the allowed range", async () => {
    const app = createApp({ store: new PgPaymentStore() });
    const res = await request(app).post("/v1/payments").set("X-Api-Key", OWNER)
      .set("Idempotency-Key", "expiry-2-abcdefghijkl").send({ ...base, expires_in: 10 });
    expect(res.status).toBe(422);
    expect(res.body.code).toBe("invalid_expiry");
  });

  it("settles money that arrives late, and records it as a recovery", async () => {
    const store = new PgPaymentStore();
    const app = createApp({ store });
    const created = await request(app).post("/v1/payments").set("X-Api-Key", OWNER)
      .set("Idempotency-Key", "expiry-3-abcdefghijkl").send({ ...base, expires_in: 60 });
    const id = created.body.id as string;

    // A payment the provider is holding, whose link then lapsed: the state machine only allows
    // CREATED → PROCESSING → SUCCEEDED, so the fixture must be where a real one would be.
    await systemQuery(
      "UPDATE payment SET status = 'PROCESSING', state_version = 1, expires_at = now() - interval '5 minutes' WHERE id = $1",
      [id]);
    expect((await request(app).get(`/v1/payments/${id}`).set("X-Api-Key", OWNER)).body.expired).toBe(true);

    const reader = new FixedReader(new Map([[id, { status: "SUCCEEDED" as never, stateVersion: 2 }]]));
    const verifying = createApp({ store, reader: () => reader });
    const res = await request(verifying).post(`/v1/payments/${id}/verify`).set("X-Api-Key", OWNER).send({});
    expect([200, 201]).toContain(res.status);
    expect(res.body.status).toBe("SUCCEEDED");
    expect(res.body.late_recovery).toBe(true);

    const audit = await request(verifying).get("/v1/audit").set("X-Api-Key", OWNER);
    const entries = (audit.body as { data: Array<{ action: string; after?: { lateBySeconds?: number } }> }).data;
    const recovery = entries.find((e) => e.action === "payment.late_recovery");
    expect(recovery).toBeTruthy();
    expect(recovery?.after?.lateBySeconds).toBeGreaterThan(0);
  });
});
