/**
 * M7 live proof — a real pending payment resolves without a human.
 *
 * The payment is real (created on the running engine, status
 * requires_payment_method). It is placed in the queue the way it would arrive —
 * after an unanswered read — and from there nobody presses anything: the
 * scheduler reads the engine on its own backoff and resolves it.
 */
import { EngineClient } from "./src/engine_client.js";
import { isTerminal } from "./src/machine.js";
import { PendingQueue } from "./src/queue.js";
import { VerificationScheduler } from "./src/scheduler.js";
import { buildDailyReport, renderReport } from "./src/report.js";

const KEY = process.env.ENGINE_KEY!;
const BASE = process.env.ENGINE_URL ?? "http://localhost:8080";
const PAYMENT = process.argv[2]!;

const engine = new EngineClient({ baseUrl: BASE, apiKey: KEY });

async function confirmOnEngine(paymentId: string): Promise<string> {
  const res = await fetch(`${BASE}/payments/${paymentId}/confirm`, {
    method: "POST",
    headers: { "api-key": KEY, "content-type": "application/json" },
    body: JSON.stringify({
      payment_method: "card",
      payment_method_type: "credit",
      payment_method_data: {
        card: {
          card_number: "4111111111111111", card_exp_month: "10", card_exp_year: "2030",
          card_holder_name: "M7 Proof", card_cvc: "123",
        },
      },
      connector: ["paypal_test"],
    }),
  });
  const body = await res.json() as { status?: string; error?: { message?: string } };
  return body.status ?? `error: ${body.error?.message ?? res.status}`;
}

async function main() {
  console.log("M7 live proof — pending payment resolves automatically\n");

  const queue = new PendingQueue();
  const T0 = Date.now();
  queue.add({ paymentId: PAYMENT, tenantId: "tnt_a", since: new Date(T0 - 120_000).toISOString(), nextAttemptAt: new Date(T0).toISOString() });

  let clock = T0;
  const scheduler = new VerificationScheduler({
    queue,
    now: () => clock,
    verify: async (_tenant, paymentId) => {
      const read = await engine.read(paymentId);
      console.log(`  read -> engine=${read.stateVersion ? "answered" : "?"} mapped=${read.status}`);
      return isTerminal(read.status) ? "resolved" : "still_pending";
    },
  });

  // Pass 1 — the provider has not resolved it yet.
  const first = await scheduler.tick("proof-worker");
  console.log(`  pass 1: claimed=${first.claimed} resolved=${first.resolved} rescheduled=${first.rescheduled}`);
  console.log(`  queue size after pass 1: ${queue.size()} (must be 1 — pending is not resolved)\n`);

  // The customer pays. Nobody touches our scheduler.
  const status = await confirmOnEngine(PAYMENT);
  console.log(`  customer paid on the engine -> ${status}\n`);

  // Pass 2 — past the first backoff rung, the scheduler looks again.
  clock = T0 + 31_000;
  const second = await scheduler.tick("proof-worker");
  console.log(`  pass 2: claimed=${second.claimed} resolved=${second.resolved}`);
  console.log(`  queue size after pass 2: ${queue.size()}\n`);

  const report = buildDailyReport(queue, clock);
  console.log(renderReport(report));

  const ok = first.resolved === 0 && queue.size() === 0 && second.resolved === 1 && report.verdict === "empty";
  console.log("\n  VERDICT:", ok
    ? "a real pending payment resolved automatically; queue empty"
    : "NOT RESOLVED — see the numbers above");
  process.exit(ok ? 0 : 1);
}

main().catch((e) => { console.error("  error:", e.message); process.exit(1); });
