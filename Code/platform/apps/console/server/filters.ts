/**
 * Ledger filters.
 *
 * Extracted from the route handler so the rule that decides "undecided" can be tested
 * directly. It exists because a KPI once counted one set and linked to another: the card
 * said "Needs checking 1" and the list it opened was empty.
 */

/** The states a payment can leave on its own. Everything else is still undecided. */
export interface Row {
  id: string; status: string; amount: number; currency: string;
  method: string; provider: string; reference: string; createdAt: string;
  refunded: number;
  /** Which business profile this payment belongs to. Demo splits the ledger between profiles. */
  profile?: string;
}

export const DECIDED_STATUSES = ["SUCCEEDED", "FAILED", "REVERSED"] as const;

/**
 * The reporting window, defined once and shared by every screen that shows a period.
 *
 * It is a list of calendar days ending today. The KPI totals, the chart buckets and the payment
 * list a KPI links to are all computed from it, so clicking a number shows that number. The old
 * version started at "now minus N×24h" (a time) while bucketing by date, which is how a KPI came
 * to count 6,666 payments and open a list of 6,751.
 */
export function windowDays(days: number, offsetDays = 0): string[] {
  const out: string[] = [];
  const now = Date.now() - offsetDays * 86_400_000;
  for (let i = days - 1; i >= 0; i--) out.push(new Date(now - i * 86_400_000).toISOString().slice(0, 10));
  return out;
}

/** First instant of the window: the list filter and the totals start at the same millisecond. */
export function windowStart(days: number, offsetDays = 0): string {
  return windowDays(days, offsetDays)[0]! + "T00:00:00.000Z";
}

export function isDecided(status: string): boolean {
  return (DECIDED_STATUSES as readonly string[]).includes(status);
}

/**
 * `status=UNDECIDED` is a real filter, not a display label: it selects exactly the rows
 * that are not in a decided state. The Home card counts with the same rule.
 */
export function matchesFilters(r: Row, url: URL): boolean {
  const q = (url.searchParams.get("q") ?? "").trim().toLowerCase();
  const status = url.searchParams.get("status");
  const provider = url.searchParams.get("provider");
  const method = url.searchParams.get("method");
  // `days` is the window the home page and the analytics screens use. It takes the same shape as
  // an explicit `from`, so a link carrying ?days=30 cannot select a different set than the tile
  // that produced it.
  const daysParam = Number(url.searchParams.get("days"));
  const days = Number.isFinite(daysParam) && daysParam >= 1 && daysParam <= 365 ? Math.floor(daysParam) : null;
  const from = url.searchParams.get("from") ?? (days ? windowStart(days) : null);
  const to = url.searchParams.get("to");

  if (q && !(r.id.toLowerCase().includes(q) || (r.reference ?? "").toLowerCase().includes(q))) return false;
  if (status && status !== "all") {
    if (status === "UNDECIDED") { if (isDecided(r.status)) return false; }
    // DECIDED is the success-rate denominator: the exact set the rate is computed over.
    else if (status === "DECIDED") { if (!isDecided(r.status)) return false; }
    else if (r.status !== status) return false;
  }
  if (provider && provider !== "all" && r.provider !== provider) return false;
  if (method && method !== "all" && r.method !== method) return false;
  if (from && Date.parse(r.createdAt) < Date.parse(from)) return false;
  if (to && Date.parse(r.createdAt) > Date.parse(to) + 86_399_000) return false;
  return true;
}

export function applyFilters(rows: Row[], url: URL): Row[] {
  return rows.filter((r) => matchesFilters(r, url));
}
