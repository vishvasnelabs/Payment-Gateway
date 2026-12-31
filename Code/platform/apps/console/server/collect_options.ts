/**
 * Collection option resolution for Take a payment.
 *
 * This module is deliberately pure: the BFF gathers availability, declared fees and observed
 * performance from real reads, then calls this to produce a ranked, explainable choice.
 *
 * Rules that must not drift:
 *  - Only an available/selectable option with a configured fee can be auto-selected on cost.
 *  - A provider with too little history is never described as the best performer; if no option
 *    has enough history, the lowest estimated fee wins and the reason says so.
 *  - Fees are estimates from the merchant's declared fee schedule, never provider invoices.
 *  - The selector never overrides an availability refusal; it only ranks eligible options.
 */

export type CollectionMode = "qr" | "link";
export type CollectionOptionKind = "upi_vpa" | "provider";
export type CollectionChannel = "native_upi_qr" | "hosted_checkout_qr" | "hosted_link";

export interface CollectionFee {
  rateBps: number;
  fixedPaise: number;
  /** False when the merchant has not declared a rate for this provider. */
  configured: boolean;
  source: "declared" | "direct" | "demo";
  estimatedFeeMinor: number | null;
  estimatedNetMinor: number | null;
}

export interface CollectionPerformance {
  /** Decided payments observed in the comparison window. */
  sample: number;
  successRate: number | null;
  sufficient: boolean;
  source: "ledger" | "demo" | "none";
  note: string;
}

export interface CollectionOption {
  id: string;
  kind: CollectionOptionKind;
  provider: string;
  providerName: string;
  channel: CollectionChannel;
  label: string;
  description: string;
  methods: string[];
  vpaId?: string;
  vpa?: string;
  available: boolean;
  selectable: boolean;
  reason: string | null;
  fee: CollectionFee;
  performance: CollectionPerformance;
  recommended?: boolean;
  score?: number | null;
}

export interface CollectionRecommendation {
  optionId: string;
  kind: CollectionOptionKind;
  provider: string;
  providerName: string;
  channel: CollectionChannel;
  label: string;
  vpaId?: string;
  vpa?: string;
  reason: string;
  estimatedFeeMinor: number | null;
  estimatedNetMinor: number | null;
  successRate: number | null;
  sample: number;
  policy: "balanced";
}

export interface RankedCollection {
  options: CollectionOption[];
  recommendation: CollectionRecommendation | null;
  policy: "balanced";
  note: string | null;
}

export const COLLECTION_POLICY = "balanced" as const;
export const MIN_SUCCESS_SAMPLE = 30;

export function formatPaise(minor: number): string {
  return `₹${(minor / 100).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

export function estimateFee(amountMinor: number | null, rateBps: number, fixedPaise: number): {
  estimatedFeeMinor: number | null; estimatedNetMinor: number | null;
} {
  if (amountMinor === null || !Number.isFinite(amountMinor) || amountMinor <= 0) {
    return { estimatedFeeMinor: null, estimatedNetMinor: null };
  }
  const estimatedFeeMinor = Math.round((amountMinor * rateBps) / 10_000) + fixedPaise;
  return { estimatedFeeMinor, estimatedNetMinor: amountMinor - estimatedFeeMinor };
}

export function makeFee(input: {
  amountMinor: number | null;
  rateBps?: number | null;
  fixedPaise?: number | null;
  source: "declared" | "direct" | "demo";
  configured?: boolean;
}): CollectionFee {
  if (input.source === "direct") {
    const est = estimateFee(input.amountMinor, 0, 0);
    return { rateBps: 0, fixedPaise: 0, configured: true, source: "direct", ...est };
  }
  const configured = input.configured ?? (typeof input.rateBps === "number" && typeof input.fixedPaise === "number");
  if (!configured || typeof input.rateBps !== "number" || typeof input.fixedPaise !== "number") {
    return {
      rateBps: typeof input.rateBps === "number" ? input.rateBps : 0,
      fixedPaise: typeof input.fixedPaise === "number" ? input.fixedPaise : 0,
      configured: false, source: input.source, estimatedFeeMinor: null, estimatedNetMinor: null,
    };
  }
  return {
    rateBps: input.rateBps, fixedPaise: input.fixedPaise, configured: true, source: input.source,
    ...estimateFee(input.amountMinor, input.rateBps, input.fixedPaise),
  };
}

export function makePerformance(input: {
  sample: number; successes: number; source: "ledger" | "demo" | "none"; truncated?: boolean; note?: string;
}): CollectionPerformance {
  const sample = Math.max(0, Math.trunc(input.sample));
  const successes = Math.max(0, Math.min(sample, Math.trunc(input.successes)));
  const successRate = sample > 0 ? successes / sample : null;
  const sufficient = !input.truncated && sample >= MIN_SUCCESS_SAMPLE && successRate !== null;
  const note = input.note
    ?? (input.source === "none"
      ? "Success history not available"
      : sufficient
        ? `${Math.round((successRate ?? 0) * 1000) / 10}% success over ${sample.toLocaleString("en-IN")} decided payments`
        : input.truncated
          ? "Ledger read was partial; history not sufficient for auto-selection"
          : `Only ${sample} decided payment${sample === 1 ? "" : "s"} — not enough history for performance ranking (needs ${MIN_SUCCESS_SAMPLE})`);
  return { sample, successRate, sufficient, source: input.source, note };
}

/**
 * Rank eligible options and produce one explainable recommendation.
 *
 * The caller supplies only candidates valid for the chosen presentation (QR vs hosted link),
 * already carrying fee and performance reads. This function never turns an unavailable option
 * into an available one.
 */
export function rankCollectOptions(options: CollectionOption[], amountMinor: number | null): RankedCollection {
  const cloned = options.map((o) => ({ ...o, recommended: false, score: null as number | null }));
  const recommendation = (option: CollectionOption, reason: string): RankedCollection => {
    option.recommended = true;
    return {
      options: cloned, policy: COLLECTION_POLICY, note: null,
      recommendation: {
        optionId: option.id, kind: option.kind, provider: option.provider,
        providerName: option.providerName, channel: option.channel, label: option.label,
        ...(option.vpaId ? { vpaId: option.vpaId } : {}),
        ...(option.vpa ? { vpa: option.vpa } : {}),
        reason, estimatedFeeMinor: option.fee.estimatedFeeMinor,
        estimatedNetMinor: option.fee.estimatedNetMinor,
        successRate: option.performance.successRate, sample: option.performance.sample,
        policy: COLLECTION_POLICY,
      },
    };
  };

  if (amountMinor === null || !Number.isFinite(amountMinor) || amountMinor <= 0) {
    return { options: cloned, recommendation: null, policy: COLLECTION_POLICY,
      note: "Enter an amount to see the best collection option." };
  }

  // Recompute estimates at scoring time so a stale fee object can never win on an old amount.
  for (const option of cloned) {
    if (option.fee.source === "direct") {
      option.fee = makeFee({ amountMinor, source: "direct" });
    } else if (option.fee.configured) {
      option.fee = makeFee({
        amountMinor, rateBps: option.fee.rateBps, fixedPaise: option.fee.fixedPaise,
        source: option.fee.source, configured: true,
      });
    }
    const net = option.fee.estimatedNetMinor;
    const rate = option.performance.successRate;
    option.score = net !== null && option.performance.sufficient && rate !== null
      ? Math.round(net * rate * 100) / 100
      : null;
  }

  const eligible = cloned.filter((o) => o.available && o.selectable);
  const rankable = eligible.filter((o) => o.fee.configured && o.fee.estimatedNetMinor !== null);
  if (rankable.length === 0) {
    return { options: cloned, recommendation: null, policy: COLLECTION_POLICY,
      note: eligible.length === 0
        ? "No collection option is currently available for this payment."
        : "No eligible option has a fee rate configured, so automatic cost selection is not possible." };
  }

  const proven = rankable.filter((o) => o.performance.sufficient && o.performance.successRate !== null && o.score !== null);
  if (proven.length > 0) {
    const winner = [...proven].sort((a, b) =>
      (b.score ?? 0) - (a.score ?? 0)
      || (b.fee.estimatedNetMinor ?? 0) - (a.fee.estimatedNetMinor ?? 0)
      || a.provider.localeCompare(b.provider))[0]!;
    const pct = ((winner.performance.successRate ?? 0) * 100).toFixed(1);
    const reason = `Best balanced value: estimated net ${formatPaise(winner.fee.estimatedNetMinor ?? 0)} `
      + `after ${formatPaise(winner.fee.estimatedFeeMinor ?? 0)} estimated fee, with ${pct}% observed success `
      + `over ${winner.performance.sample.toLocaleString("en-IN")} decided payments.`;
    return recommendation(winner, reason);
  }

  // No option has enough history to be called the best performer. Pick the lowest estimated fee
  // and say exactly that, rather than pretending the winner is best on performance.
  const winner = [...rankable].sort((a, b) =>
    (b.fee.estimatedNetMinor ?? 0) - (a.fee.estimatedNetMinor ?? 0)
    || b.performance.sample - a.performance.sample
    || a.provider.localeCompare(b.provider))[0]!;
  const reason = `Lowest estimated fee (${formatPaise(winner.fee.estimatedFeeMinor ?? 0)}); `
    + `success history is not yet sufficient to rank on performance.`;
  return recommendation(winner, reason);
}
