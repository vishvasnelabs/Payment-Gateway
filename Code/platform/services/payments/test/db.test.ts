import { describe, it, expect, beforeAll, afterAll, beforeEach } from "vitest";
import { testDatabaseUrl } from "../src/config.js";
import { poolFor, closePool, migrate, truncateAll, query, TenantContextError } from "../src/db.js";
import { paymentRepo, idempotencyRepo, merchantRepo } from "../src/repo.js";

const url = testDatabaseUrl();
const describeDb = url ? describe : describe.skip;

describeDb("Postgres schema and tenant repositories", () => {
  beforeAll(async () => {
    poolFor(url!);
    await migrate();
  });

  afterAll(async () => {
    await closePool();
  });

  beforeEach(async () => {
    await truncateAll();
    await merchantRepo.upsert("tnt_a", "Tenant A");
    await merchantRepo.upsert("tnt_b", "Tenant B");
  });

  it("applies migrations once and records them", async () => {
    const { systemQuery } = await import("../src/db.js");
    const rows = await systemQuery<{ filename: string }>("SELECT filename FROM schema_migrations ORDER BY filename");
    expect(rows.length).toBeGreaterThan(0);
    expect(await migrate()).toHaveLength(0); // second run applies nothing
  });

  it("every merchant table carries merchant_id NOT NULL", async () => {
    const { systemQuery } = await import("../src/db.js");
    const rows = await systemQuery<{ table_name: string; column_name: string; is_nullable: string }>(
      `SELECT table_name, column_name, is_nullable FROM information_schema.columns
       WHERE table_schema='public' AND column_name='merchant_id' ORDER BY table_name`);
    const tables = rows.map((r) => r.table_name).sort();
    expect(tables).toEqual([
      "api_key", "audit_event", "bank_statement_import", "bank_statement_match", "bank_statement_row", "business_profile", "checkout_configuration", "checkout_theme", "checkout_theme_asset", "checkout_theme_version", "console_session", "console_user", "idempotency_key", "merchant_profile", "merchant_redirect_domain", "mfa_challenge", "payment", "payment_activation", "payment_event", "payment_fee_evidence", "payment_manual_resolution",
      "provider_account", "provider_connection", "provider_fee", "provider_permission", "provider_verification", "recon_proposal", "recon_row", "recon_run", "refund", "refund_evidence", "upi_collection_settings", "upi_payment_link", "upi_routing_policy", "upi_routing_shadow_decision", "upi_utr_review", "upi_utr_submission", "upi_vpa", "verification_pending", "webhook_delivery", "webhook_endpoint",
    ]);
    for (const r of rows) {
      // provider_permission is the deliberate exception, checked by the next test: its merchant is
      // nullable only on retired rows written before scoping existed, and the schema refuses an
      // active row without one. Asserting NOT NULL here would mean inventing owners for history.
      if (r.table_name === "provider_permission") continue;
      expect(r.is_nullable, r.table_name).toBe("NO");
    }
  });

  it("a provider permission names its merchant unless it is retired history", async () => {
    const { systemQuery } = await import("../src/db.js");
    const rows = await systemQuery<{ count: number }>(
      `SELECT count(*)::int AS count FROM provider_permission WHERE status = 'active' AND merchant_id IS NULL`);
    expect(rows[0]?.count).toBe(0);

    const cons = await systemQuery<{ conname: string }>(
      `SELECT conname FROM pg_constraint
        WHERE conrelid = 'provider_permission'::regclass AND conname = 'provider_permission_active_needs_merchant'`);
    expect(cons).toHaveLength(1);
  });

  it("refuses a query without tenant context, before touching the network", async () => {
    await expect(query("", "SELECT 1")).rejects.toBeInstanceOf(TenantContextError);
    await expect(query(undefined as unknown as string, "SELECT 1")).rejects.toBeInstanceOf(TenantContextError);
  });

  it("stores and reads a payment within its tenant", async () => {
    const p = {
      tenantId: "tnt_a", id: "pay_1", status: "CREATED" as const, amount: 5000,
      currency: "INR" as const, method: "upi_intent" as const, stateVersion: 0,
      createdAt: new Date().toISOString(),
    };
    await paymentRepo.insert(p);
    const found = await paymentRepo.findById("tnt_a", "pay_1");
    expect(found?.amount).toBe(5000);
    expect(await paymentRepo.findById("tnt_b", "pay_1")).toBeNull();
    expect(await paymentRepo.list("tnt_b")).toHaveLength(0);
  });

  it("records a state change as an append-only event", async () => {
    const p = {
      tenantId: "tnt_a", id: "pay_2", status: "PROCESSING" as const, amount: 100,
      currency: "INR" as const, method: "card" as const, stateVersion: 1,
      createdAt: new Date().toISOString(),
    };
    await paymentRepo.insert({ ...p, status: "CREATED", stateVersion: 0 });
    await paymentRepo.updateState("tnt_a", p);
    await paymentRepo.appendEvent("tnt_a", "pay_2", "CREATED", "PROCESSING", 1, "engine");
    const events = await paymentRepo.events("tnt_a", "pay_2");
    expect(events).toHaveLength(1);
    expect(events[0]!.to_status).toBe("PROCESSING");
    expect(await paymentRepo.events("tnt_b", "pay_2")).toHaveLength(0);
  });

  it("enforces one payment per idempotency key under a race", async () => {
    await paymentRepo.insert({
      tenantId: "tnt_a", id: "pay_3", status: "CREATED", amount: 100, currency: "INR",
      method: "card", stateVersion: 0, createdAt: new Date().toISOString(),
    });
    const results = await Promise.all(
      Array.from({ length: 10 }, () => idempotencyRepo.putIfAbsent("tnt_a", "idem-race", "fp", "pay_3")),
    );
    expect(results.filter(Boolean)).toHaveLength(1);
    const rec = await idempotencyRepo.get("tnt_a", "idem-race");
    expect(rec?.paymentId).toBe("pay_3");
    expect(await idempotencyRepo.get("tnt_b", "idem-race")).toBeNull();
  });

  it("rejects a status the schema does not know", async () => {
    await expect(query("tnt_a",
      `INSERT INTO payment (id, merchant_id, status, amount, currency, method)
       VALUES ('pay_9',$1,'REFUNDED',100,'INR','card')`)).rejects.toThrow(/check constraint|violates/i);
  });

  it("rejects a non-INR payment at the database, not just in the service", async () => {
    await expect(query("tnt_a",
      `INSERT INTO payment (id, merchant_id, status, amount, currency, method)
       VALUES ('pay_10',$1,'CREATED',100,'USD','card')`)).rejects.toThrow(/check constraint|violates/i);
  });

  it("rejects an amount outside the contract range", async () => {
    await expect(query("tnt_a",
      `INSERT INTO payment (id, merchant_id, status, amount, currency, method)
       VALUES ('pay_11',$1,'CREATED',0,'INR','card')`)).rejects.toThrow(/check constraint|violates/i);
  });

  it("refuses to delete a merchant that still has payments, rather than cascading", async () => {
    await paymentRepo.insert({
      tenantId: "tnt_a", id: "pay_a", status: "CREATED", amount: 100, currency: "INR",
      method: "card", stateVersion: 0, createdAt: new Date().toISOString(),
    });
    await paymentRepo.insert({
      tenantId: "tnt_b", id: "pay_b", status: "CREATED", amount: 100, currency: "INR",
      method: "card", stateVersion: 0, createdAt: new Date().toISOString(),
    });
    const { systemQuery } = await import("../src/db.js");
    // No cascade: a merchant with money attached cannot be deleted by accident.
    await expect(systemQuery("DELETE FROM merchant WHERE id = 'tnt_a'"))
      .rejects.toThrow(/foreign key|violates/i);
    expect(await paymentRepo.list("tnt_a")).toHaveLength(1);
    expect(await paymentRepo.list("tnt_b")).toHaveLength(1);
  });
});
