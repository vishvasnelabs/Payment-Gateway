import { describe, it, expect, beforeAll, afterAll, beforeEach } from "vitest";
import request from "supertest";
import { testDatabaseUrl } from "../src/config.js";
import { poolFor, closePool, migrate, truncateAll, systemQuery } from "../src/db.js";
import { merchantRepo } from "../src/repo.js";
import { createApp } from "../src/app.js";
import { seedKey } from "../src/auth.js";
import { PgPaymentStore } from "../src/store.js";
import { MemoryRegistry, PermissionGate, type Permission } from "../src/permissions.js";
import { loadPermissionSnapshot, SnapshotRegistry } from "../src/registry_pg.js";

/**
 * Phase 2 UPI collections: a UPI payment request is a recorded payment attributed to the
 * merchant's own UPI ID, gated by the same upi_vpa permission row the gate reads for checkout.
 */

const url = testDatabaseUrl();
const describeDb = url ? describe : describe.skip;

const OWNER = "key_upi_req_owner";
seedKey(OWNER, "tnt_a", "owner", "upi request owner");

const good = {
  vpa: "nelabs.store@okhdfcbank",
  label: "Store collections",
  holder_name: "Nelabs Retail",
  evidence_kind: "provider_letter",
  evidence_ref: "LETTER-2026-014",
};

// The production wiring: permission rows are persisted and the gate reads the refreshed DB snapshot,
// exactly as services/payments/src/server.ts does.
async function dbApp() {
  const registry = new SnapshotRegistry(await loadPermissionSnapshot());
  const persistPermission = async (p: Permission) => {
    await systemQuery(
      `INSERT INTO provider_permission (id, merchant_id, provider, method, flow, action, status,
          effective_from, expires_on, evidence_ref, evidence_kind, tos_version, granted_by)
       VALUES ($1,$2,$3,$4,$5,$6,'active',$7,$8,$9,$10,$11,$12)
       ON CONFLICT (id) DO NOTHING`,
      [p.id, p.merchantId ?? null, p.provider, p.method, p.flow, p.action, p.effectiveFrom, p.expiresOn,
       p.evidenceRef ?? null, p.evidenceKind ?? null, p.tosVersion ?? null, p.grantedBy ?? null]);
    registry.replace(await loadPermissionSnapshot());
  };
  const retirePermissions = async (merchantId: string, provider: string) => {
    await systemQuery(
      `UPDATE provider_permission SET status = 'revoked', revoked_at = COALESCE(revoked_at, now())
        WHERE merchant_id = $1 AND provider = $2 AND status = 'active'`, [merchantId, provider]);
    registry.replace(await loadPermissionSnapshot());
  };
  return createApp({
    store: new PgPaymentStore(),
    gate: new PermissionGate(registry),
    persistPermission, retirePermissions,
    listPermissions: () => registry.list(),
  });
}

describeDb("UPI payment requests (Phase 2)", () => {
  let app: ReturnType<typeof createApp>;

  beforeAll(async () => { poolFor(url!); await migrate(); app = await dbApp(); });
  afterAll(async () => { await closePool(); });
  beforeEach(async () => {
    await truncateAll();
    await merchantRepo.upsert("tnt_a", "Tenant A");
  });

  const register = (over: Record<string, unknown> = {}) =>
    request(app).post("/v1/upi/vpas").set("X-Api-Key", OWNER).send({ ...good, ...over });

  const createRequest = (vpaId: string, body: Record<string, unknown>, key = "idem-1", a = app) =>
    request(a).post(`/v1/upi/vpas/${vpaId}/payment-requests`)
      .set("X-Api-Key", OWNER).set("Idempotency-Key", key).send(body);

  it("creates a recorded CREATED payment attributed to the VPA and returns the URI", async () => {
    const registered = await register();
    expect(registered.status).toBe(201);
    const vpaId = registered.body.id as string;

    const permissions = await systemQuery<{ provider: string; status: string; evidence_ref: string; granted_by: string }>(
      `SELECT provider, status, evidence_ref, granted_by FROM provider_permission
        WHERE merchant_id = 'tnt_a' AND provider = 'upi_vpa'`);
    expect(permissions).toHaveLength(1);
    expect(permissions[0]).toMatchObject({
      provider: "upi_vpa", status: "active",
      evidence_ref: `${vpaId}#LETTER-2026-014`,
    });
    expect(permissions[0]?.granted_by).toMatch(/^key_/);

    const created = await createRequest(vpaId, { amount: 100, reference: "Order 1042" });
    expect(created.status).toBe(201);
    expect(created.body.id).toMatch(/^pay_/);
    expect(created.body.provider).toBe("upi_vpa");
    expect(created.body.status).toBe("CREATED");
    expect(created.body.reference).toBe("Order 1042");
    expect(created.body.payment?.id).toBe(created.body.id);
    expect(created.body.collection_account).toBe("nelabs.store@okhdfcbank");
    expect(created.body.uri).toContain("upi://pay?");
    expect(created.body.uri).toContain("pa=nelabs.store%40okhdfcbank");
    expect(created.body.uri).toContain("am=1.00");
    expect(created.body.uri).toContain("cu=INR");
    expect(created.body.uri).toContain("tn=Order+1042");

    const rows = await systemQuery<{ provider: string; vpa_id: string; status: string }>(
      `SELECT provider, vpa_id, status FROM payment WHERE merchant_id = 'tnt_a' AND id = $1`,
      [created.body.id]);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ provider: "upi_vpa", vpa_id: vpaId, status: "CREATED" });

    const detail = await request(app).get(`/v1/payments/${created.body.id}`).set("X-Api-Key", OWNER);
    expect(detail.status).toBe(200);
    expect(detail.body.provider).toBe("upi_vpa");
    expect(detail.body.upi_collection).toEqual({
      vpa: "nelabs.store@okhdfcbank", holderName: "Nelabs Retail", label: "Store collections",
    });

    const list = await request(app).get("/v1/payments").set("X-Api-Key", OWNER);
    expect(list.body.data.some((p: { id: string }) => p.id === created.body.id)).toBe(true);

    // The UTR is bank evidence; submitting it never moves the payment's recorded status.
    const utr = await request(app).post(`/v1/payments/${created.body.id}/utr`)
      .set("X-Api-Key", OWNER).send({ utr: "123456789012" });
    expect(utr.status).toBe(202);
    expect(utr.body.status_unchanged).toBe(true);
    expect(utr.body.status).toBe("CREATED");
  });

  it("answers a repeated Idempotency-Key with the same payment and creates no duplicate", async () => {
    const registered = await register();
    const vpaId = registered.body.id as string;
    const first = await createRequest(vpaId, { amount: 250 }, "idem-repeat");
    expect(first.status).toBe(201);

    const second = await createRequest(vpaId, { amount: 250 }, "idem-repeat");
    expect(second.status).toBe(200);
    expect(second.body.replayed).toBe(true);
    expect(second.body.id).toBe(first.body.id);

    const rows = await systemQuery<{ count: string }>(
      `SELECT count(*)::text AS count FROM payment WHERE merchant_id = 'tnt_a' AND provider = 'upi_vpa'`);
    expect(rows[0]?.count).toBe("1");
  });

  it("refuses paused and revoked VPAs and keeps the permission row in step", async () => {
    const registered = await register();
    const vpaId = registered.body.id as string;

    const paused = await request(app).patch(`/v1/upi/vpas/${vpaId}`)
      .set("X-Api-Key", OWNER).send({ accepting: false });
    expect(paused.status).toBe(200);
    expect(paused.body.accepting).toBe(false);
    const pausedRequest = await createRequest(vpaId, { amount: 100 }, "idem-paused");
    expect(pausedRequest.status).toBe(409);
    expect(pausedRequest.body.code).toBe("vpa_paused");
    const afterPause = await systemQuery<{ status: string }>(
      `SELECT status FROM provider_permission WHERE merchant_id = 'tnt_a' AND provider = 'upi_vpa'`);
    expect(afterPause[0]?.status).toBe("revoked");

    const resumed = await request(app).patch(`/v1/upi/vpas/${vpaId}`)
      .set("X-Api-Key", OWNER).send({ accepting: true });
    expect(resumed.status).toBe(200);
    const resumedList = await request(app).get("/v1/upi/vpas").set("X-Api-Key", OWNER);
    expect(resumedList.body.data.find((v: { id: string }) => v.id === vpaId).accepting).toBe(true);
    const activeAfterResume = await systemQuery<{ status: string }>(
      `SELECT status FROM provider_permission WHERE merchant_id = 'tnt_a' AND provider = 'upi_vpa' AND status = 'active'`);
    expect(activeAfterResume).toHaveLength(1);

    const revoked = await request(app).delete(`/v1/upi/vpas/${vpaId}`).set("X-Api-Key", OWNER);
    expect(revoked.status).toBe(200);
    const revokedRequest = await createRequest(vpaId, { amount: 100 }, "idem-revoked");
    expect(revokedRequest.status).toBe(409);
    expect(revokedRequest.body.code).toBe("vpa_revoked");
    const noActive = await systemQuery<{ count: string }>(
      `SELECT count(*)::text AS count FROM provider_permission
        WHERE merchant_id = 'tnt_a' AND provider = 'upi_vpa' AND status = 'active'`);
    expect(noActive[0]?.count).toBe("0");
  });

  it("refuses to create the payment when the gate does not permit upi_vpa collection", async () => {
    const registered = await register();
    const vpaId = registered.body.id as string;
    const closedApp = createApp({
      store: new PgPaymentStore(),
      gate: new PermissionGate(new MemoryRegistry(), () => new Date()),
    });
    const refused = await createRequest(vpaId, { amount: 100 }, "idem-closed", closedApp);
    expect(refused.status).toBe(422);
    expect(refused.body.code).toBe("upi_not_permitted");
    const rows = await systemQuery<{ count: string }>(
      `SELECT count(*)::text AS count FROM payment WHERE merchant_id = 'tnt_a'`);
    expect(rows[0]?.count).toBe("0");
  });

  it("enforces the VPA daily limit and requires an Idempotency-Key", async () => {
    const registered = await register();
    const vpaId = registered.body.id as string;
    const limited = await request(app).patch(`/v1/upi/vpas/${vpaId}`)
      .set("X-Api-Key", OWNER).send({ daily_limit_minor: 150 });
    expect(limited.status).toBe(200);

    const over = await createRequest(vpaId, { amount: 200 }, "idem-limit-over");
    expect(over.status).toBe(422);
    expect(over.body.code).toBe("account_daily_limit_reached");

    const ok = await createRequest(vpaId, { amount: 100 }, "idem-limit-ok");
    expect(ok.status).toBe(201);
    const secondOver = await createRequest(vpaId, { amount: 100 }, "idem-limit-over-2");
    expect(secondOver.status).toBe(422);

    const noKey = await request(app).post(`/v1/upi/vpas/${vpaId}/payment-requests`)
      .set("X-Api-Key", OWNER).send({ amount: 50 });
    expect(noKey.status).toBe(422);
    expect(noKey.body.code).toBe("idempotency_key_required");
  });
});
