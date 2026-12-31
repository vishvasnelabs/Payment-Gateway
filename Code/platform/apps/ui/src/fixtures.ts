/**
 * P8 8.1 — the fixture set.
 *
 * 100,000 payments, deterministic from a seed, in the shape the frozen contract
 * defines. Two properties matter more than realism:
 *
 *   1. Same seed, same bytes. A dashboard test that fails on Tuesday and passes on
 *      Wednesday is worse than no test.
 *   2. Aggregates are computed FROM the rows, never alongside them. "Numbers drill
 *      to transactions" is only true if both come from one source.
 */

export type PaymentStatus =
  | "CREATED" | "REQUIRES_ACTION" | "PROCESSING"
  | "PENDING_VERIFICATION" | "SUCCEEDED" | "FAILED" | "REVERSED";

export type PaymentMethod = "upi_collect" | "upi_intent" | "card";

export interface FixturePayment {
  id: string;
  tenantId: string;
  status: PaymentStatus;
  /** Minor units (paise). The contract stores integers, and so do the fixtures. */
  amount: number;
  currency: "INR";
  method: PaymentMethod;
  provider: string;
  reference: string;
  createdAt: string;
  /** When the request stops being payable. Absent on fixtures that predate expiry. */
  expiresAt?: string;
}

export interface FixtureRefund {
  id: string;
  paymentId: string;
  tenantId: string;
  amount: number;
  status: "SUCCEEDED" | "FAILED" | "AMBIGUOUS";
  createdAt: string;
}

/** Deterministic PRNG. 32-bit, seeded, no dependency. */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

type Weighted<T> = ReadonlyArray<readonly [T, number]>;

function pick<T>(rnd: number, table: Weighted<T>): T {
  const total = table.reduce((n, [, w]) => n + w, 0);
  let x = rnd * total;
  for (const [value, w] of table) {
    x -= w;
    if (x <= 0) return value;
  }
  return table[table.length - 1]![0];
}

/**
 * Status mix. Deliberately pessimistic: a dashboard that only looks right when
 * everything succeeds is not tested. `upi_qr` is absent on purpose — no connector
 * in this engine build declares the flow (docs/UPI_CAPABILITY_MATRIX.md), so a
 * fixture containing it would invent a capability we do not have.
 */
const STATUS_MIX: Weighted<PaymentStatus> = [
  ["SUCCEEDED", 78], ["FAILED", 9], ["PENDING_VERIFICATION", 5],
  ["REQUIRES_ACTION", 3], ["PROCESSING", 2], ["REVERSED", 2], ["CREATED", 1],
];

const METHOD_MIX: Weighted<PaymentMethod> = [
  ["upi_collect", 52], ["upi_intent", 33], ["card", 15],
];

const PROVIDERS = ["razorpay", "iatapay"] as const;

export interface GenerateOptions {
  count: number;
  seed?: number;
  /** End of the window; rows are spread backwards over `days`. */
  now?: Date;
  days?: number;
  tenantId?: string;
}

/**
 * Amounts: mostly small, occasionally large, never zero, never above the
 * contract's 1,00,00,000 paise ceiling (₹1,00,000).
 */
function amountFor(rnd: () => number): number {
  const r = rnd();
  if (r < 0.72) return 100 + Math.floor(rnd() * 49_900);        // ₹1 – ₹500
  if (r < 0.96) return 50_000 + Math.floor(rnd() * 450_000);    // ₹500 – ₹5,000
  return 500_000 + Math.floor(rnd() * 9_500_000);               // ₹5,000 – ₹1,00,000
}

export function generatePayments(opts: GenerateOptions): FixturePayment[] {
  const { count, seed = 20261208, days = 90 } = opts;
  const tenantId = opts.tenantId ?? "tnt_demo";
  const end = (opts.now ?? new Date("2026-12-08T10:00:00Z")).getTime();
  const start = end - days * 86_400_000;
  const rnd = mulberry32(seed);

  const out: FixturePayment[] = new Array(count);
  for (let i = 0; i < count; i++) {
    const status = pick(rnd(), STATUS_MIX);
    const method = pick(rnd(), METHOD_MIX);
    const provider = PROVIDERS[Math.floor(rnd() * PROVIDERS.length)]!;
    // Timestamps are non-decreasing in id order: a list sorted by insertion is
    // also sorted by time, which is what the dashboard's paging assumes.
    const at = start + Math.floor(((i + rnd() * 0.9) / count) * (end - start));
    out[i] = {
      id: `pay_${seed.toString(36)}${i.toString(36).padStart(6, "0")}`,
      tenantId,
      status,
      amount: amountFor(rnd),
      currency: "INR",
      method,
      provider,
      reference: `ORD-2026-${String(100000 + i)}`,
      createdAt: new Date(at).toISOString(),
    };
  }
  return out;
}

/**
 * Refunds exist only where a refund could exist: a succeeded payment, never more
 * than the payment, never before it. A fixture that refunds a failed payment
 * teaches the UI a lie.
 */
export function generateRefunds(payments: FixturePayment[], opts: { seed?: number; rate?: number } = {}): FixtureRefund[] {
  const seed = opts.seed ?? 20261209;
  const rate = opts.rate ?? 0.04;
  const rnd = mulberry32(seed);
  const out: FixtureRefund[] = [];
  let n = 0;
  for (const p of payments) {
    if (p.status !== "SUCCEEDED" || rnd() > rate) continue;
    const full = rnd() < 0.6;
    const amount = full ? p.amount : Math.max(100, Math.floor(p.amount * (0.2 + rnd() * 0.6)));
    const roll = rnd();
    out.push({
      id: `ref_${seed.toString(36)}${(n++).toString(36).padStart(6, "0")}`,
      paymentId: p.id,
      tenantId: p.tenantId,
      amount: Math.min(amount, p.amount),
      status: roll < 0.94 ? "SUCCEEDED" : roll < 0.985 ? "FAILED" : "AMBIGUOUS",
      createdAt: new Date(Date.parse(p.createdAt) + Math.floor(rnd() * 6 * 3_600_000)).toISOString(),
    });
  }
  return out;
}

export interface Aggregates {
  total: number;
  count: number;
  byStatus: Record<PaymentStatus, { count: number; amount: number }>;
  byMethod: Record<PaymentMethod, { count: number; amount: number }>;
  /** Success rate over payments that could still have succeeded. */
  successRate: number;
  refundedAmount: number;
}

const STATUSES: PaymentStatus[] = [
  "CREATED", "REQUIRES_ACTION", "PROCESSING", "PENDING_VERIFICATION", "SUCCEEDED", "FAILED", "REVERSED",
];
const METHODS: PaymentMethod[] = ["upi_collect", "upi_intent", "card"];

/**
 * Aggregates computed from the rows themselves. Every figure the dashboard shows
 * must be reproducible by filtering this list — which is exactly what
 * `filterBy(payments, "status", "SUCCEEDED")` returning the same sum proves.
 */
export function aggregate(payments: FixturePayment[], refunds: FixtureRefund[] = []): Aggregates {
  const byStatus = Object.fromEntries(STATUSES.map((s) => [s, { count: 0, amount: 0 }])) as Aggregates["byStatus"];
  const byMethod = Object.fromEntries(METHODS.map((m) => [m, { count: 0, amount: 0 }])) as Aggregates["byMethod"];

  let total = 0;
  for (const p of payments) {
    total += p.amount;
    byStatus[p.status].count += 1;
    byStatus[p.status].amount += p.amount;
    byMethod[p.method].count += 1;
    byMethod[p.method].amount += p.amount;
  }

  const decided = byStatus.SUCCEEDED.count + byStatus.FAILED.count + byStatus.REVERSED.count;
  return {
    total,
    count: payments.length,
    byStatus,
    byMethod,
    successRate: decided === 0 ? 0 : byStatus.SUCCEEDED.count / decided,
    refundedAmount: refunds.reduce((n, r) => n + (r.status === "SUCCEEDED" ? r.amount : 0), 0),
  };
}

/** The drill-down the dashboard promises: a number, filtered to the rows behind it. */
export function filterBy<K extends keyof FixturePayment>(
  payments: FixturePayment[], key: K, value: FixturePayment[K],
): FixturePayment[] {
  return payments.filter((p) => p[key] === value);
}
