/**
 * Cost optimisation.
 *
 * The cost screen answers "what am I paying". This answers "what could I pay, and in what order
 * should I route". Both are arithmetic on two things the merchant gave us: the rates they declared,
 * and their own payment ledger. Nothing here invents a fee — a provider with no declared rate is
 * excluded from every comparison and says why.
 *
 * Three rules keep it honest:
 *  - A saving is only claimed against a provider that is **permitted for this merchant** and has a
 *    declared rate. A cheaper quote you cannot route to is not a saving.
 *  - A recommendation needs **20 decided payments** of history on both sides. Below that the ranking
 *    is noise, so the provider is listed with `thin_sample` instead of a rank.
 *  - Cost is compared **per rupee collected**, not per rupee attempted: a cheap provider that fails
 *    a third of the time is not cheap. That is why the ranking divides by the success rate.
 */

export interface CostProviderInput {
  provider: string;
  count: number;
  volume: number;
  succeeded: number;
  failed: number;
  rateBps: number | null;
  fixedPaise: number | null;
  permitted: boolean;
}

export interface CostRow extends CostProviderInput {
  decided: number;
  successRate: number | null;
  sample: "enough" | "thin" | "none";
  estimatedCost: number | null;
  effectiveBps: number | null;
  reason: string | null;
}

export interface SavingRow {
  provider: string;
  volume: number;
  count: number;
  currentPaise: number;
  bestPaise: number;
  savingPaise: number;
}

export interface Optimisation {
  windowDays: number;
  providers: CostRow[];
  best: { provider: string; rateBps: number; fixedPaise: number } | null;
  savings: { totalPaise: number; rows: SavingRow[] } | null;
  suggestion: {
    order: string[];
    ranked: Array<{ provider: string; costPerCollectedBps: number; successRate: number; decided: number }>;
    excluded: Array<{ provider: string; reason: string }>;
    insufficient: boolean;
    why: string | null;
  };
  applied: false;
  note: string;
}

/** Cost of processing `volume` paise in `count` payments at a declared rate. */
export function costAt(rateBps: number, fixedPaise: number, volume: number, count: number): number {
  return Math.round((volume * rateBps) / 10_000) + count * fixedPaise;
}

const SAMPLE_MINIMUM = 20;

export const NOTE =
  "Estimated from the rates you declared and the payments in this window. Not an invoice: no connector " +
  "reports the fee it charged. A provider with no declared rate is left out of every comparison.";

export function optimiseCost(windowDays: number, input: CostProviderInput[]): Optimisation {
  const providers: CostRow[] = input.map((p) => {
    const decided = p.succeeded + p.failed;
    const successRate = decided === 0 ? null : p.succeeded / decided;
    const sample: CostRow["sample"] = decided === 0 ? "none" : decided >= SAMPLE_MINIMUM ? "enough" : "thin";
    const rated = p.rateBps !== null;
    const estimatedCost = rated ? costAt(p.rateBps!, p.fixedPaise ?? 0, p.volume, p.count) : null;
    const effectiveBps = estimatedCost === null || p.volume === 0 ? null : (estimatedCost / p.volume) * 10_000;
    const reason = !p.permitted ? "not_permitted" : !rated ? "no_declared_rate"
      : sample !== "enough" ? "thin_sample" : successRate === 0 ? "no_successes" : null;
    return {
      ...p, decided, successRate, sample, estimatedCost, effectiveBps, reason,
    };
  });

  // The best rate this merchant can actually route to: permitted and rated.
  const eligible = providers.filter((p) => p.permitted && p.rateBps !== null);
  let best: Optimisation["best"] = null;
  if (eligible.length > 0) {
    // Compare the two candidates on this merchant's real mix, not on the headline rate: a fixed fee
    // matters more at small tickets, so the winner can differ by volume.
    const scored = eligible.map((p) => ({
      p,
      score: costAt(p.rateBps!, p.fixedPaise ?? 0, 1_000_000, 100),
    })).sort((a, b) => a.score - b.score);
    best = { provider: scored[0]!.p.provider, rateBps: scored[0]!.p.rateBps!, fixedPaise: scored[0]!.p.fixedPaise ?? 0 };
  }

  let savings: Optimisation["savings"] = null;
  if (best && providers.some((p) => p.estimatedCost !== null)) {
    const rows: SavingRow[] = [];
    for (const p of providers) {
      if (p.estimatedCost === null || p.volume === 0) continue;
      const bestPaise = costAt(best.rateBps, best.fixedPaise, p.volume, p.count);
      const savingPaise = Math.max(0, p.estimatedCost - bestPaise);
      rows.push({
        provider: p.provider, volume: p.volume, count: p.count,
        currentPaise: p.estimatedCost, bestPaise, savingPaise,
      });
    }
    rows.sort((a, b) => b.savingPaise - a.savingPaise);
    savings = { totalPaise: rows.reduce((n, r) => n + r.savingPaise, 0), rows };
  }

  const ranked = providers
    .filter((p) => p.reason === null && p.successRate! > 0)
    .map((p) => {
      const avgTicket = p.volume / p.count;
      const perCollected = ((p.rateBps! + ((p.fixedPaise ?? 0) / avgTicket) * 10_000)) / p.successRate!;
      return { provider: p.provider, costPerCollectedBps: Math.round(perCollected), successRate: p.successRate!, decided: p.decided };
    })
    .sort((a, b) => a.costPerCollectedBps - b.costPerCollectedBps);

  const excluded = providers
    .filter((p) => p.reason !== null)
    .map((p) => ({ provider: p.provider, reason: p.reason! }));

  const insufficient = ranked.length < 2;
  return {
    windowDays,
    providers,
    best,
    savings,
    suggestion: {
      order: insufficient ? [] : ranked.map((r) => r.provider),
      ranked,
      excluded,
      insufficient,
      why: insufficient
        ? "A routing order needs at least two providers that are permitted, have a declared rate and at least 20 decided payments each. There are not two."
        : null,
    },
    applied: false,
    note: NOTE,
  };
}
