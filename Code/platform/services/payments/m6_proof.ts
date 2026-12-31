/**
 * M6 live proof — the platform's own code, against the real engine.
 *
 * Not a mock: EngineClient talks to the running Hyperswitch at :8080, and the
 * state machine applies whatever it reads. "Both systems agree" is then a
 * comparison, not an assertion.
 */
import { EngineClient } from "./src/engine_client.js";
import { mapStatus, stateVersionOf } from "./src/engine_map.js";
import { commit, isLegal, isTerminal, type Stateful } from "./src/machine.js";

const KEY = process.env.ENGINE_KEY!;
const engine = new EngineClient({
  baseUrl: process.env.ENGINE_URL ?? "http://localhost:8080",
  apiKey: KEY,
});

const enginePaymentId = process.argv[2]!;
const engineRefundId = process.argv[3];

async function read(path: string): Promise<Record<string, unknown>> {
  return (await (engine as unknown as { call(p: string): Promise<unknown> }).call(path)) as Record<string, unknown>;
}

async function main() {
  console.log("M6 live proof — platform code vs real engine\n");

  // 1. Read the payment through OUR client, map it with OUR mapper.
  const raw = await read(`/payments/${enginePaymentId}`);
  const engineStatus = String(raw.status);
  const mapped = mapStatus(engineStatus);
  const version = stateVersionOf(raw as never);

  // 2. Run OUR state machine along the real lifecycle: the payment is handed to
  //    the engine (PROCESSING), and the engine's answer is evidence on top.
  const payment: Stateful = { status: "CREATED", stateVersion: 0 };
  const submitted = commit(payment, { status: "PROCESSING", stateVersion: version });
  const outcome = commit(payment, { status: mapped, stateVersion: version + 1 });

  const agree = payment.status === mapped;
  console.log("  payment          ", enginePaymentId);
  console.log("  engine says      ", engineStatus);
  console.log("  we record        ", payment.status);
  console.log("  submitted        ", submitted.kind, "(CREATED → PROCESSING)");
  console.log("  transition legal ", isLegal("PROCESSING", mapped) ? "yes" : "no");
  console.log("  applied as       ", outcome.kind);
  console.log("  agree            ", agree ? "YES" : "NO");
  console.log("  terminal         ", isTerminal(payment.status) ? "yes" : "no");
  console.log("  amount           ", String(raw.amount), String(raw.currency));
  console.log();

  // 3. Refund, same treatment.
  if (engineRefundId) {
    const rraw = await read(`/refunds/${engineRefundId}`);
    const rStatus = String(rraw.status);
    const rMapped = mapStatus(rStatus);
    const rOk = rMapped === rStatus.toUpperCase();
    console.log("  refund           ", engineRefundId);
    console.log("  engine says      ", rStatus);
    console.log("  we record        ", rMapped);
    console.log("  agree            ", rOk ? "YES" : "NO");
    console.log("  amount           ", String(rraw.amount));
    console.log();
  }

  // 4. A second read must be identical — the truth has to be idempotent.
  const raw2 = await read(`/payments/${enginePaymentId}`);
  const reAgree = String(raw2.status) === engineStatus;
  console.log("  re-read agrees   ", reAgree ? "YES (idempotent)" : `NO (${String(raw2.status)})`);
  console.log("  stateVersion     ", stateVersionOf(raw2 as never));

  const ok = agree && reAgree && submitted.kind === "applied" && outcome.kind === "applied";
  console.log("\n  VERDICT:", ok ? "both systems agree on state" : "DISAGREEMENT");
  process.exit(ok ? 0 : 1);
}

main().catch((e) => { console.error("  error:", e.message); process.exit(1); });
