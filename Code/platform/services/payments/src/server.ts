import { loadConfig, ConfigError } from "./config.js";
import { createApp } from "./app.js";
import { seedKey } from "./auth.js";
import { logger, setLevel } from "./logger.js";
import { PgPaymentStore } from "./store.js";
import { poolFor, migrate, systemQuery } from "./db.js";
import { EngineClient } from "./engine_client.js";
import { loadPermissionSnapshot, SnapshotRegistry } from "./registry_pg.js";
import { PermissionGate, type Permission } from "./permissions.js";
import { PgUserStore } from "./user_store.js";
import { PgWebhookStore } from "./webhook_store.js";
import { startWebhookWorker, fetchSender } from "./webhook_worker.js";
import { startVerificationWorker } from "./verification_worker.js";
import { verifyOne, verdictOf } from "./verify_one.js";
import { PgPendingStore } from "./pending_pg.js";
import { ensureMerchant, installConnector, accountFor } from "./provisioning.js";
import type { ProviderProvisioner } from "./app.js";
import { postgresDedupe } from "./engine_webhooks.js";
import { PgAuditStore } from "./audit_pg.js";
import { pgPending } from "./pending_service.js";
import { PgUtrSubmissionStore, PgUtrReviewStore } from "./utr_store.js";
import type { Candidate } from "./routing.js";
import type { TenantId } from "./tenancy.js";

/**
 * Boot. Configuration is validated before anything listens, and so is the
 * database: a service that starts without its schema is a service that fails on
 * the first request instead of at startup.
 */
async function main() {
  let config;
  // Set inside the database branch; the worker is wired after it, outside the branch, because the
  // in-memory path has no durable queue to drain.
  let workerEngine: EngineClient | undefined;
  let workerGate: PermissionGate | undefined;
  try {
    config = loadConfig();
  } catch (e) {
    if (e instanceof ConfigError) {
      process.stderr.write(`refusing to start — ${e.message}\n`);
      process.exit(1);
    }
    throw e;
  }

  setLevel(config.logLevel);
  const log = logger({ component: "server", env: config.env });

  let app;
  if (config.databaseUrl) {
    poolFor(config.databaseUrl);
    const applied = await migrate();
    log.info("migrations", { applied: applied.length });

    // Local tenants, matching the seeded API keys. Production tenants are
    // created through the console, never by the service at boot.
    if (config.env !== "production") {
      await systemQuery(`INSERT INTO merchant (id, name) VALUES
        ('tnt_a','Local Tenant A'), ('tnt_b','Local Tenant B')
        ON CONFLICT (id) DO NOTHING`);
      log.info("seeded local tenants");
    }
    const candidates: Candidate[] = [
      { provider: "razorpay", priority: 1, capabilities: ["upi_collect", "card"] },
    ];
    const engine = config.engineBaseUrl
      ? new EngineClient({
          baseUrl: config.engineBaseUrl,
          apiKey: process.env.ENGINE_API_KEY ?? "",
          adminApiKey: process.env.ENGINE_ADMIN_KEY ?? process.env.ENGINE_API_KEY ?? "",
          caPath: process.env.ENGINE_CA,
          certPath: process.env.ENGINE_CLIENT_CERT,
          keyPath: process.env.ENGINE_CLIENT_KEY,
          profileId: process.env.ENGINE_PROFILE_ID,
        })
      : undefined;
    if (engine) log.info("engine attached", {
      baseUrl: config.engineBaseUrl,
      adminKeyConfigured: Boolean(process.env.ENGINE_ADMIN_KEY || process.env.ENGINE_API_KEY),
      merchantKeyConfigured: Boolean(process.env.ENGINE_API_KEY),
    });
    else log.warn("engine not configured — payments cannot route to a provider");
    // Database-backed permissions: a snapshot refreshed on a timer, with the
    // epoch deciding when the gate must re-read.
    const registry = new SnapshotRegistry(await loadPermissionSnapshot());
    const gate = new PermissionGate(registry);
    workerEngine = engine;
    workerGate = gate;

    setInterval(async () => {
      try { registry.replace(await loadPermissionSnapshot()); }
      catch (e) { log.error("permission refresh failed", { err: e instanceof Error ? e.message : String(e) }); }
    }, 2_000).unref();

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
          WHERE merchant_id = $1 AND provider = $2 AND status = 'active'`,
        [merchantId, provider]);
      registry.replace(await loadPermissionSnapshot());
    };

    const provisioner: ProviderProvisioner | undefined = engine
      ? {
          async connect(tenantId, provider, credentials, connectorType) {
            await ensureMerchant(engine, tenantId, tenantId);
            const res = await installConnector(engine, tenantId, provider, credentials, 1, connectorType);
            return { provider, engineMerchantId: res.engineMerchantId,
                     connectorAccountId: res.connectorAccountId, credentialVersion: res.credentialVersion,
                     status: res.status };
          },
          async list(tenantId) {
            const rows = await systemQuery<{ provider: string; connector_type: string }>(
              "SELECT provider, connector_type FROM provider_account WHERE merchant_id = $1", [tenantId]);
            const out = [];
            for (const r of rows) {
              const a = await accountFor(tenantId, r.provider);
              if (a) out.push({ provider: a.provider, engineMerchantId: a.engineMerchantId,
                                connectorAccountId: a.connectorAccountId, credentialVersion: a.credentialVersion,
                                status: a.status, connectorType: r.connector_type });
            }
            return out;
          },
          async disconnect(tenantId, provider) {
            const rows = await systemQuery(
              "UPDATE provider_account SET status='disabled', updated_at=now() WHERE merchant_id=$1 AND provider=$2 RETURNING id",
              [tenantId, provider]);
            return rows.length > 0;
          },
        }
      : undefined;

    app = createApp({
      store: new PgPaymentStore(), engine, candidates, gate, persistPermission, retirePermissions,
      listPermissions: () => registry.list(),
      provisioner,
      userStore: new PgUserStore(),
      webhooks: new PgWebhookStore(),
      engineWebhookSecret: process.env.ENGINE_WEBHOOK_SECRET,
      dedupe: postgresDedupe,
      verifyRequiresPermission: true,
      // The trail lives in the database: a restart must not erase what was done.
      audit: new PgAuditStore(),
      // The queue is a table: a restart must not forget a payment whose outcome is unknown.
      pending: pgPending(),
      // UTR claims are evidence: a restart must not erase who said they paid, or how often.
      utrStore: new PgUtrSubmissionStore(),
      // Verdicts are evidence too: a restart must not forget that a provider answered and what it said.
      utrReviewStore: new PgUtrReviewStore(),
      upiSettings: new (await import("./upi_settings.js")).PgUpiSettingsStore(),
      upiRoutingPolicy: new (await import("./upi_routing_policy.js")).PgUpiRoutingPolicyStore(),
      checkoutConfiguration: new (await import("./checkout_configuration.js")).PgCheckoutConfigurationStore(),
      upiShadowDecisions: new (await import("./upi_routing_shadow.js")).PgUpiShadowDecisionStore(),
      manualResolutions: new (await import("./manual_resolution.js")).PgManualResolutionStore(),
    });
  } else {
    log.warn("no database configured — starting on the in-memory store", { env: config.env });
    app = createApp();
  }

  if (config.databaseUrl) {
    // The queue must equal what the ledger says is owed, not what the last process knew.
    const owed = await systemQuery<{ merchant_id: string; id: string; created_at: Date }>(
      `SELECT merchant_id, id, created_at FROM payment WHERE status = 'PENDING_VERIFICATION'`,
    );
    const moved = await pgPending().reconcile!(
      owed.map((r) => ({ tenantId: r.merchant_id, paymentId: r.id, since: new Date(r.created_at).toISOString() })),
    );
    log.info("verification queue reconciled", { owed: owed.length, ...moved });

    // A broken chain is not a warning to bury: it means the log was edited.
    const audit = new PgAuditStore();
    const broken = await audit.verifyChain();
    const rows = await audit.count();
    if (broken === -1) log.info("audit chain verified", { entries: rows });
    else log.error("AUDIT CHAIN BROKEN", { brokenAt: broken, entries: rows });
  }

  // The outbox worker: rows written in the payment transaction are sent from here.
  const stopWorker = startWebhookWorker({
    store: new PgWebhookStore(),
    sender: fetchSender,
    intervalMs: 5_000,
    log: (msg, fields) => log.info(msg, fields ?? {}),
  });

  // Automatic verification: a PENDING_VERIFICATION payment resolves itself, or escalates to a human
  // once the backoff rungs are spent. Without this loop the queue only moved when someone pressed
  // Verify — the queue was durable but nothing drained it.
  //
  // Only started when there is an engine to ask. A worker with nobody to ask would mark every
  // payment unknown and eventually escalate it, which is a worse lie than leaving the queue alone.
  const stopVerification = config.databaseUrl && workerEngine
    ? startVerificationWorker({
        store: new PgPendingStore(),
        owner: `verification-${process.pid}`,
        intervalMs: 30_000,
        log: (msg, fields) => log.info(msg, fields ?? {}),
        verify: async (tenantId, paymentId) => {
          const out = await verifyOne({
            store: new PgPaymentStore(),
            pending: pgPending(),
            audit: new PgAuditStore(),
            reader: () => workerEngine!,
            hasProvider: (provider: string) => workerGate!.hasProvider(provider, tenantId),
            requiresPermission: true,
            now: () => new Date(),
            actor: "scheduler",
          }, tenantId as TenantId, paymentId);

          return verdictOf(out);
        },
      })
    : (() => { log.warn("verification worker idle — no engine configured, so there is nobody to ask"); return () => {}; })();

  // Automatic UTR claim verification: claim rows are evidence, not payment state. A pass asks the
  // configured automated verifier about recent claims with no verdict yet, records an attributable
  // verdict (or not_configured/unreachable), and never marks a payment paid. It stays idle when no
  // real verifier is configured, so the queue is not filled with verdicts nobody asked for.
  let utrPassRunning = false;
  const utrTick = async () => {
    if (utrPassRunning || !config.databaseUrl) return;
    const ready = (app.locals as { utrVerifierReady?: () => boolean }).utrVerifierReady?.() === true;
    const ask = (app.locals as { askUtrVerifier?: (tenantId: string, claimId: string, wanted: string) =>
      Promise<{ status: number; body: Record<string, unknown> }> }).askUtrVerifier;
    if (!ready || !ask) return;
    utrPassRunning = true;
    try {
      const rows = await systemQuery<{ merchant_id: string; id: string }>(
        `SELECT c.merchant_id, c.id FROM upi_utr_submission c
          WHERE c.submitted_at >= now() - interval '30 days'
            AND c.submitted_at <= now() - interval '2 minutes'
            AND NOT EXISTS (SELECT 1 FROM upi_utr_review r
                             WHERE r.merchant_id = c.merchant_id AND r.claim_id = c.id)
          ORDER BY c.submitted_at ASC LIMIT 25`);
      const tally: Record<string, number> = { asked: 0, verified: 0, not_found: 0, ambiguous: 0, not_configured: 0, unreachable: 0 };
      for (const row of rows) {
        const out = await ask(row.merchant_id, row.id, "");
        if (out.status !== 200) continue;
        tally.asked = (tally.asked ?? 0) + 1;
        const verdict = String(out.body.verdict ?? "unknown");
        tally[verdict] = (tally[verdict] ?? 0) + 1;
      }
      if ((tally.asked ?? 0) > 0) log.info("automatic UTR verification pass", tally);
    } catch (e) {
      log.warn("automatic UTR verification pass failed", { err: e instanceof Error ? e.message : String(e) });
    } finally {
      utrPassRunning = false;
    }
  };
  const utrTimer = config.databaseUrl ? setInterval(() => { void utrTick(); }, 60_000) : null;
  utrTimer?.unref?.();
  const stopUtrVerifier = () => { if (utrTimer) clearInterval(utrTimer); };

  // An operator key, when one is configured, is seeded as a hash like every other key. It acts across
  // merchants and cannot create payments: running the platform is not being a merchant.
  if (process.env.PLATFORM_ADMIN_KEY) {
    seedKey(process.env.PLATFORM_ADMIN_KEY, "platform", "platform_admin", "operator key");
    log.info("operator key loaded", { scope: "platform" });
  }

  const server = app.listen(config.port, () => {
    log.info("listening", { port: config.port, store: config.databaseUrl ? "postgres" : "memory" });
  });

  const shutdown = (signal: string) => {
    log.info("shutting down", { signal });
    stopWorker();
    stopVerification();
    stopUtrVerifier();
    server.close(() => { log.info("closed"); process.exit(0); });
    setTimeout(() => { log.error("forced exit"); process.exit(1); }, 10_000).unref();
  };
  process.on("SIGTERM", () => shutdown("SIGTERM"));
  process.on("SIGINT", () => shutdown("SIGINT"));
}

main().catch((e) => {
  process.stderr.write(`failed to start: ${e instanceof Error ? e.message : String(e)}\n`);
  process.exit(1);
});
