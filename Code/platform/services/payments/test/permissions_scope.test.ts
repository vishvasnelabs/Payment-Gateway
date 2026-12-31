import { describe, it, expect, beforeAll } from "vitest";
import { MemoryRegistry, PermissionGate, type Permission } from "../src/permissions.js";
import { testDatabaseUrl } from "../src/config.js";
import { poolFor, closePool, migrate, systemQuery } from "../src/db.js";

/**
 * A permission belongs to one merchant.
 *
 * The registry used to be deployment-wide: an active row authorised its provider for every tenant,
 * which is invisible with one merchant and is a cross-tenant payment path with two. These tests hold
 * both halves of the fix — the gate refuses a scoped permission for anyone but its owner, and the
 * schema refuses an *active* permission that names no merchant at all.
 */

function registry(...perms: Permission[]) {
  const r = new MemoryRegistry();
  for (const p of perms) r.add(p);
  return r;
}

function perm(over: Partial<Permission> = {}): Permission {
  return {
    id: "pp_" + Math.random().toString(36).slice(2, 8),
    merchantId: "tnt_a",
    provider: "razorpay",
    method: "card",
    flow: "one_time",
    action: "create",
    status: "active",
    effectiveFrom: "2026-01-01",
    expiresOn: "2027-01-01",
    evidenceRef: "ev_test",
    evidenceKind: "provider_letter",
    ...over,
  } as Permission;
}

describe("the gate is per merchant", () => {
  it("permits the merchant that owns the permission", () => {
    const gate = new PermissionGate(registry(perm()));
    expect(gate.isPermitted("razorpay", "card", "one_time", "create", undefined, undefined, "tnt_a")).toBe(true);
    expect(gate.hasProvider("razorpay", "tnt_a")).toBe(true);
  });

  it("refuses every other merchant, even with an otherwise valid permission", () => {
    const gate = new PermissionGate(registry(perm()));
    expect(gate.isPermitted("razorpay", "card", "one_time", "create", undefined, undefined, "tnt_b")).toBe(false);
    expect(gate.hasProvider("razorpay", "tnt_b")).toBe(false);
  });

  it("gives each merchant only its own providers", () => {
    const gate = new PermissionGate(registry(
      perm({ id: "a", merchantId: "tnt_a", provider: "razorpay" }),
      perm({ id: "b", merchantId: "tnt_b", provider: "paytm" }),
    ));
    expect(gate.hasProvider("razorpay", "tnt_a")).toBe(true);
    expect(gate.hasProvider("paytm", "tnt_a")).toBe(false);
    expect(gate.hasProvider("paytm", "tnt_b")).toBe(true);
    expect(gate.hasProvider("razorpay", "tnt_b")).toBe(false);
  });

  it("a revoked permission authorises nobody, in any merchant", () => {
    const gate = new PermissionGate(registry(perm({ status: "revoked" })));
    expect(gate.hasProvider("razorpay", "tnt_a")).toBe(false);
    expect(gate.hasProvider("razorpay", "tnt_b")).toBe(false);
  });
});

const url = testDatabaseUrl();
const describeDb = url ? describe : describe.skip;

describeDb("the schema refuses an unattributed active permission", () => {
  beforeAll(async () => {
    if (!url) return;
    poolFor(url);
    await migrate();
  });

  it("accepts an active row that names its merchant", async () => {
    await systemQuery(`INSERT INTO merchant (id, name) VALUES ('tnt_scope_ok', 'Scope OK')
                       ON CONFLICT (id) DO NOTHING`);
    const id = "pp_scope_ok_" + Date.now();
    await systemQuery(
      `INSERT INTO provider_permission (id, merchant_id, provider, method, flow, action, status,
          effective_from, expires_on, evidence_ref, evidence_kind)
       VALUES ($1,'tnt_scope_ok','razorpay','card','one_time','create','active',
          '2026-01-01','2027-01-01','ev_scope','provider_letter')`,
      [id],
    );
    const rows = await systemQuery<{ merchant_id: string }>(
      "SELECT merchant_id FROM provider_permission WHERE id = $1", [id]);
    expect(rows[0]?.merchant_id).toBe("tnt_scope_ok");
    await closePool();
  });

  it("refuses an active row with no merchant", async () => {
    await poolFor(url!).query("SELECT 1");
    await expect(systemQuery(
      `INSERT INTO provider_permission (id, provider, method, flow, action, status,
          effective_from, expires_on, evidence_ref, evidence_kind)
       VALUES ($1,'paytm','card','one_time','create','active','2026-01-01','2027-01-01','ev_scope','provider_letter')`,
      ["pp_scope_bad_" + Date.now()],
    )).rejects.toThrow();
  });

  it("allows a retired row to keep its history without an owner", async () => {
    // Retiring is how the migration handled rows written before scoping: the grant stays on record,
    // the authority does not.
    await expect(systemQuery(
      `INSERT INTO provider_permission (id, provider, method, flow, action, status,
          effective_from, expires_on, evidence_ref, evidence_kind, revoked_at)
       VALUES ($1,'stripe','card','one_time','create','revoked','2026-01-01','2027-01-01','ev_old','provider_letter', now())`,
      ["pp_scope_legacy_" + Date.now()],
    )).resolves.toBeDefined();
  });
});
