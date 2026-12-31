/**
 * P8 8.1 — formatting.
 *
 * Money is stored in paise and shown in rupees, grouped the Indian way
 * (₹1,23,456.78), never with a floating-point rounding surprise. One formatter,
 * so two screens cannot disagree about the same number.
 */

const inr = new Intl.NumberFormat("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const inrWhole = new Intl.NumberFormat("en-IN", { maximumFractionDigits: 0 });
const count = new Intl.NumberFormat("en-IN");

/** Paise → "₹1,23,456.78". Integer maths only: 1 paisa is not 0.009999 rupees. */
export function money(paise: number): string {
  if (!Number.isFinite(paise)) throw new TypeError(`money() got ${paise}`);
  const negative = paise < 0;
  const abs = Math.abs(Math.trunc(paise));
  const rupees = Math.floor(abs / 100);
  const fraction = abs % 100;
  const body = `${inrWhole.format(rupees)}.${String(fraction).padStart(2, "0")}`;
  return `${negative ? "−" : ""}₹${body}`;
}

/** Paise → "₹29.15 Cr" / "₹1.2 L". For dashboard tiles where the exact paisa is noise. */
export function moneyCompact(paise: number): string {
  const rupees = paise / 100;
  const abs = Math.abs(rupees);
  if (abs >= 1_00_00_000) return `₹${(rupees / 1_00_00_000).toFixed(2)} Cr`;
  if (abs >= 1_00_000) return `₹${(rupees / 1_00_000).toFixed(2)} L`;
  if (abs >= 1_000) return `₹${inrWhole.format(Math.round(rupees))}`;
  return money(paise);
}

export function countOf(n: number): string {
  return count.format(n);
}

/** 0.8754 → "87.5%". One decimal: a second one is noise at dashboard size. */
export function percent(ratio: number): string {
  if (!Number.isFinite(ratio)) return "—";
  return `${(ratio * 100).toFixed(1)}%`;
}

const IST = "Asia/Kolkata";

/** Absolute time in IST, because the merchant's day starts there, not in UTC. */
export function timestamp(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  return new Intl.DateTimeFormat("en-IN", {
    timeZone: IST, day: "2-digit", month: "short", year: "numeric",
    hour: "2-digit", minute: "2-digit", hour12: false,
  }).format(d);
}

/** "3m ago" — for the queue and the live list. */
export function relative(iso: string, now: Date = new Date()): string {
  const t = Date.parse(iso);
  if (Number.isNaN(t)) return "—";
  const secs = Math.max(0, Math.floor((now.getTime() - t) / 1000));
  // "0s ago" is not English; anything under five seconds is simply now.
  if (secs < 5) return "just now";
  if (secs < 60) return `${secs}s ago`;
  if (secs < 3600) return `${Math.floor(secs / 60)}m ago`;
  if (secs < 86_400) return `${Math.floor(secs / 3600)}h ago`;
  return `${Math.floor(secs / 86_400)}d ago`;
}

/** Short id for tables: never truncate the part that identifies it. */
export function shortId(id: string): string {
  return id.length <= 18 ? id : `${id.slice(0, 14)}…`;
}
