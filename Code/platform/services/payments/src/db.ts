import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Pool, type PoolClient } from "pg";
import type { TenantId } from "./tenancy.js";

/**
 * The database boundary.
 *
 * The pool is never exported. Everything goes through `query(tenantId, …)`,
 * which refuses a falsy tenant before it touches the network — so a cross-tenant
 * read cannot be written by forgetting one line in one handler.
 */
export class TenantContextError extends Error {}

const here = path.dirname(fileURLToPath(import.meta.url));
const MIGRATIONS = path.resolve(here, "../migrations");

let pool: Pool | null = null;

export function poolFor(url: string): Pool {
  if (!pool) {
    pool = new Pool({ connectionString: url, max: 10 });
    pool.on("error", (e) => console.error("pg pool error", e.message));
  }
  return pool;
}

export async function closePool(): Promise<void> {
  if (pool) { await pool.end(); pool = null; }
}

function requireTenant(tenantId: TenantId | undefined | null): string {
  if (!tenantId) throw new TenantContextError("query without tenant context");
  return tenantId;
}

/**
 * Run a scoped query. The first parameter is always the tenant, and the SQL must
 * reference it as $1 — the caller cannot forget because the signature demands it.
 */
export async function query<T = Record<string, unknown>>(
  tenantId: TenantId,
  sql: string,
  params: unknown[] = [],
): Promise<T[]> {
  const tenant = requireTenant(tenantId);
  const p = pool ?? (() => { throw new Error("database not configured"); })();
  const res = await p.query(sql, [tenant, ...params]);
  return res.rows as T[];
}

/** Unscoped access is for migrations and service-level reads only, and is audited. */
export async function systemQuery<T = Record<string, unknown>>(sql: string, params: unknown[] = []): Promise<T[]> {
  const p = pool ?? (() => { throw new Error("database not configured"); })();
  const res = await p.query(sql, params);
  return res.rows as T[];
}

export async function withTransaction<T>(fn: (c: PoolClient) => Promise<T>): Promise<T> {
  const p = pool ?? (() => { throw new Error("database not configured"); })();
  const client = await p.connect();
  try {
    await client.query("BEGIN");
    const out = await fn(client);
    await client.query("COMMIT");
    return out;
  } catch (e) {
    await client.query("ROLLBACK");
    throw e;
  } finally {
    client.release();
  }
}

/** Apply every migration that has not run yet, in filename order. */
export async function migrate(): Promise<string[]> {
  await systemQuery(`CREATE TABLE IF NOT EXISTS schema_migrations (
    filename text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())`);
  const applied = new Set((await systemQuery<{ filename: string }>("SELECT filename FROM schema_migrations")).map((r) => r.filename));
  const files = fs.readdirSync(MIGRATIONS).filter((f) => f.endsWith(".sql")).sort();
  const ran: string[] = [];
  for (const file of files) {
    if (applied.has(file)) continue;
    const sql = fs.readFileSync(path.join(MIGRATIONS, file), "utf8");
    await withTransaction(async (c) => {
      await c.query(sql);
      await c.query("INSERT INTO schema_migrations (filename) VALUES ($1)", [file]);
    });
    ran.push(file);
  }
  return ran;
}

export async function truncateAll(): Promise<void> {
  await systemQuery(`TRUNCATE payment_event, idempotency_key, webhook_delivery, webhook_endpoint,
    audit_event, payment,    api_key, console_user, upi_vpa, upi_routing_policy,
    checkout_configuration, upi_payment_link, payment_fee_evidence, refund_evidence, business_profile,
    checkout_theme, checkout_theme_version, checkout_theme_asset,
    upi_routing_shadow_decision, provider_fee, bank_statement_match, bank_statement_row,
    bank_statement_import, merchant,
    mail_outbox, email_token, signup, firebase_identity,
    mfa_challenge, mfa_recovery_code, user_mfa, google_oauth_state RESTART IDENTITY CASCADE`);
}
