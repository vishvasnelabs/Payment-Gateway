import { describe, it, expect, beforeAll, afterAll, beforeEach } from "vitest";
import { testDatabaseUrl } from "../src/config.js";
import { poolFor, closePool, migrate, systemQuery } from "../src/db.js";
import { loadPermissionSnapshot, SnapshotRegistry } from "../src/registry_pg.js";
import { PermissionGate } from "../src/permissions.js";
import { ensureMerchant, installConnector, accountFor, engineMerchantIdFor, ProvisioningError } from "../src/provisioning.js";
import type { EngineClient } from "../src/engine_client.js";
import { UnknownOutcome } from "../src/engine.js";

const url = testDatabaseUrl();
const describeDb = url ? describe : describe.skip;
const at = new Date("2026-12-08T10:00:00Z");

class FakeEngine {
  merchants: string[] = [];
  connectors: Array<{ merchantId: string; connector: string }> = [];
  connectorCalls: Array<{
    merchantId: string; connector: string; connectorType?: string;
    connectorAccountDetails?: Record<string, unknown>;
  }> = [];
  failInstall = false;
  async createMerchant(id: string) { this.merchants.push(id); return {}; }
  async createConnectorAccount(i: {
    merchantId: string; connector: string; connectorType?: string;
    connectorAccountDetails?: Record<string, unknown>;
  }) {
    if (this.failInstall) throw new UnknownOutcome("engine down");
    this.connectors.push({ merchantId: i.merchantId, connector: i.connector });
    this.connectorCalls.push(i);
    return { merchant_connector_id: "mca_engine_probe" };
  }
}

describeDb("permissions come from the database, not from a process", () => {
  beforeAll(async () => { poolFor(url!); await migrate(); });
  afterAll(async () => { await closePool(); });

  beforeEach(async () => {
    await systemQuery("INSERT INTO merchant (id, name) VALUES ('tnt_a', 'Permission Tenant') ON CONFLICT (id) DO NOTHING");
    await systemQuery("DELETE FROM provider_permission");
    await systemQuery("UPDATE permission_epoch SET epoch = epoch + 1 WHERE id = 1");
  });

  it("loads an empty registry and permits nobody", async () => {
    const snap = await loadPermissionSnapshot();
    const gate = new PermissionGate(new SnapshotRegistry(snap), () => at);
    expect(snap.rows).toHaveLength(0);
    expect(gate.isPermitted("razorpay", "upi_collect", "one_time", "create", at, undefined, "tnt_a")).toBe(false);
  });

  it("reflects an inserted permission, evidence and all", async () => {
    await systemQuery(
      `INSERT INTO provider_permission (id, merchant_id, provider, method, flow, action, status, effective_from,
         expires_on, evidence_ref, evidence_kind)
       VALUES ('pp_db_1','tnt_a','razorpay','upi_collect','one_time','create','active','2026-12-01','2027-12-01','MA-1','merchant_authorisation')`);
    const snap = await loadPermissionSnapshot();
    expect(snap.rows[0]).toMatchObject({ provider: "razorpay", evidenceKind: "merchant_authorisation", evidenceRef: "MA-1" });
    const gate = new PermissionGate(new SnapshotRegistry(snap), () => at);
    expect(gate.isPermitted("razorpay", "upi_collect", "one_time", "create", at, undefined, "tnt_a")).toBe(true);
  });

  it("bumps the epoch on every write, so the gate knows to re-read", async () => {
    const before = (await loadPermissionSnapshot()).epoch;
    await systemQuery(
      `INSERT INTO provider_permission (id, merchant_id, provider, method, flow, action, status, effective_from,
         expires_on, evidence_ref, evidence_kind)
       VALUES ('pp_db_2','tnt_a','razorpay','card','one_time','create','active','2026-12-01','2027-12-01','MA-2','merchant_authorisation')`);
    expect((await loadPermissionSnapshot()).epoch).toBeGreaterThan(before);
  });

  it("refuses to store an active permission with no evidence", async () => {
    await expect(systemQuery(
      `INSERT INTO provider_permission (id, merchant_id, provider, method, flow, action, status, effective_from, expires_on)
       VALUES ('pp_db_3','tnt_a','razorpay','card','one_time','create','active','2026-12-01','2027-12-01')`))
      .rejects.toThrow(/evidence|check constraint/i);
  });

  it("a refreshed snapshot changes what the gate permits, mid-process", async () => {
    const registry = new SnapshotRegistry(await loadPermissionSnapshot());
    const gate = new PermissionGate(registry, () => at);
    expect(gate.isPermitted("razorpay", "upi_collect", "one_time", "create", at, undefined, "tnt_a")).toBe(false);

    await systemQuery(
      `INSERT INTO provider_permission (id, merchant_id, provider, method, flow, action, status, effective_from,
         expires_on, evidence_ref, evidence_kind)
       VALUES ('pp_db_4','tnt_a','razorpay','upi_collect','one_time','create','active','2026-12-01','2027-12-01','MA-4','merchant_authorisation')`);
    registry.replace(await loadPermissionSnapshot());

    expect(gate.isPermitted("razorpay", "upi_collect", "one_time", "create", at, undefined, "tnt_a")).toBe(true);
  });
});

describeDb("provisioning — the merchant and the connector account", () => {
  beforeAll(async () => { poolFor(url!); await migrate(); });
  afterAll(async () => { await closePool(); });

  beforeEach(async () => {
    await systemQuery("DELETE FROM provider_account");
    await systemQuery("INSERT INTO merchant (id,name) VALUES ('tnt_p','Provisioned') ON CONFLICT DO NOTHING");
  });

  it("uses a deterministic engine merchant id, so a retry cannot duplicate it", async () => {
    const engine = new FakeEngine();
    const id1 = await ensureMerchant(engine as unknown as EngineClient, "tnt_p", "Provisioned");
    const id2 = await ensureMerchant(engine as unknown as EngineClient, "tnt_p", "Provisioned");
    expect(id1).toBe(id2);
    expect(id1).toBe(engineMerchantIdFor("tnt_p"));
  });

  it("installs a connector and marks the account active only after the engine accepts", async () => {
    const engine = new FakeEngine();
    const res = await installConnector(engine as unknown as EngineClient, "tnt_p", "razorpay", { key_id: "rzp_test_probe", key_secret: "s" });
    expect(res.status).toBe("active");
    expect(res.connectorAccountId).toBe("mca_engine_probe");
    expect(engine.connectors).toHaveLength(1);
    expect(engine.connectorCalls[0]).toMatchObject({
      connectorType: "payment_processor",
      connectorAccountDetails: { auth_type: "BodyKey", api_key: "rzp_test_probe", key1: "s" },
    });
    const stored = await accountFor("tnt_p", "razorpay");
    expect(stored?.status).toBe("active");
    expect(stored?.engineMerchantId).toBe("eng_tnt_p".replace("eng_", "mch_"));
  });

  it("leaves the account pending when the engine refuses, and says so", async () => {
    const engine = new FakeEngine();
    engine.failInstall = true;
    await expect(installConnector(engine as unknown as EngineClient, "tnt_p", "razorpay", { key_id: "rzp_test_probe", key_secret: "s" }))
      .rejects.toBeInstanceOf(ProvisioningError);
    const stored = await accountFor("tnt_p", "razorpay");
    expect(stored?.status).toBe("pending");
  });

  it("records a credential version rather than a credential", async () => {
    const engine = new FakeEngine();
    await installConnector(engine as unknown as EngineClient, "tnt_p", "razorpay", { key_id: "rzp_test_probe", key_secret: "s" }, 3);
    const stored = await accountFor("tnt_p", "razorpay");
    expect(stored?.credentialVersion).toBe(3);
    expect(JSON.stringify(stored)).not.toContain('"key"');
  });
});
