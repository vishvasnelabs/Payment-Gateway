import { describe, it, expect, beforeAll, afterAll, beforeEach } from "vitest";
import request from "supertest";
import { testDatabaseUrl } from "../src/config.js";
import { poolFor, closePool, migrate, truncateAll } from "../src/db.js";
import { merchantRepo } from "../src/repo.js";
import { createApp } from "../src/app.js";
import { seedKey } from "../src/auth.js";
import { MemoryUpiSettingsStore } from "../src/upi_settings.js";

/**
 * Auto-switch belongs to UPI collections and applies only before a new payment request exists.
 * Take a payment page is untouched: the server falls back when the selected UPI ID is unavailable.
 */

const url = testDatabaseUrl();
const describeDb = url ? describe : describe.skip;
const OWNER = "key_switch_owner";
seedKey(OWNER, "tnt_switch", "owner", "switch owner");

const meta = { vpa: "first@okhdfcbank", label: "Main", holder_name: "Switch Shop",
  evidence_kind: "provider_letter", evidence_ref: "LETTER-1" };
const second = { vpa: "second@okicici", label: "Backup", holder_name: "Switch Shop",
  evidence_kind: "bank_statement", evidence_ref: "STMT-2" };

describeDb("UPI auto-switch", () => {
  let app: ReturnType<typeof createApp>;
  beforeAll(async () => { poolFor(url!); await migrate(); });
  afterAll(async () => { await closePool(); });
  beforeEach(async () => {
    await truncateAll();
    await merchantRepo.upsert("tnt_switch", "Switch Tenant");
    app = createApp({ upiSettings: new MemoryUpiSettingsStore() });
  });

  it("falls back to the next accepting evidenced UPI ID only when enabled", async () => {
    const a = await request(app).post("/v1/upi/vpas").set("X-Api-Key", OWNER).send(meta);
    expect(a.status).toBe(201);
    const b = await request(app).post("/v1/upi/vpas").set("X-Api-Key", OWNER).send(second);
    expect(b.status).toBe(201);
    // Pause the first UPI ID.
    const paused = await request(app).patch(`/v1/upi/vpas/${a.body.id}`).set("X-Api-Key", OWNER).send({ accepting: false });
    expect(paused.status).toBe(200);

    // Auto-switch defaults off: selected paused UPI ID is refused.
    const noSwitch = await request(app).post(`/v1/upi/vpas/${a.body.id}/payment-requests`)
      .set("X-Api-Key", OWNER).set("Idempotency-Key", "switch-off-1").send({ amount: 5100, reference: "OFF" });
    expect(noSwitch.status).toBe(409);
    expect(noSwitch.body.code).toBe("vpa_paused");

    const patched = await request(app).patch("/v1/upi/settings").set("X-Api-Key", OWNER).send({ auto_switch: true });
    expect(patched.status).toBe(200);
    expect(patched.body.auto_switch).toBe(true);

    const switched = await request(app).post(`/v1/upi/vpas/${a.body.id}/payment-requests`)
      .set("X-Api-Key", OWNER).set("Idempotency-Key", "switch-on-1").send({ amount: 5200, reference: "ON" });
    expect(switched.status).toBe(201);
    expect(switched.body.vpa).toBe(second.vpa);
    expect(switched.body.vpa_id).toBe(b.body.id);
    expect(switched.body.selection.fallback).toBe(true);
    expect(switched.body.selection.requested_vpa_id).toBe(a.body.id);
    expect(switched.body.uri).toContain("pa=second%40okicici");
  });

  it("refuses explicit fallback when all accepting UPI IDs are unavailable", async () => {
    const a = await request(app).post("/v1/upi/vpas").set("X-Api-Key", OWNER).send(meta);
    const b = await request(app).post("/v1/upi/vpas").set("X-Api-Key", OWNER).send(second);
    await request(app).patch("/v1/upi/settings").set("X-Api-Key", OWNER).send({ auto_switch: true });
    await request(app).patch(`/v1/upi/vpas/${a.body.id}`).set("X-Api-Key", OWNER).send({ accepting: false });
    await request(app).patch(`/v1/upi/vpas/${b.body.id}`).set("X-Api-Key", OWNER).send({ accepting: false });
    const res = await request(app).post(`/v1/upi/vpas/${a.body.id}/payment-requests`)
      .set("X-Api-Key", OWNER).set("Idempotency-Key", "switch-none-1").send({ amount: 5200 });
    expect(res.status).toBe(409);
    expect(res.body.code).toBe("vpa_paused");
  });

  it("keeps a readable setting and audits the change", async () => {
    const off = await request(app).get("/v1/upi/settings").set("X-Api-Key", OWNER);
    expect(off.status).toBe(200);
    expect(off.body.auto_switch).toBe(false);
    const bad = await request(app).patch("/v1/upi/settings").set("X-Api-Key", OWNER).send({ auto_switch: "yes" });
    expect(bad.status).toBe(422);
    const on = await request(app).patch("/v1/upi/settings").set("X-Api-Key", OWNER).send({ auto_switch: true });
    expect(on.body.auto_switch).toBe(true);
    const audit = await request(app).get("/v1/audit").set("X-Api-Key", OWNER);
    expect(audit.body.data.some((e: { action: string }) => e.action === "upi.auto_switch_updated")).toBe(true);
  });
});
