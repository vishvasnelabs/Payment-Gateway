/**
 * P7 7.4 — the daily unresolved report.
 *
 * The point of this report is not to inform. It is to make the queue account for
 * itself once a day: every pending payment is either still being resolved
 * automatically, or it has a name against it. A number that grows quietly is the
 * failure mode this exists to prevent.
 */
import { PendingQueue, type Bucket, type QueuedView } from "./queue.js";

export interface DailyReport {
  /** The day the report covers, in UTC (the engine and the database agree on UTC). */
  date: string;
  generatedAt: string;
  total: number;
  byBucket: Record<Bucket, number>;
  /** Automated work still owes an answer. These are the problem rows. */
  unexplained: string[];
  /** Handed to a human, with how long they have been waiting. */
  escalated: Array<{ paymentId: string; tenantId: string; ageSeconds: number; attempts: number }>;
  /** Oldest pending payment, so a growing mean cannot hide behind small numbers. */
  oldestAgeSeconds: number;
  verdict: "empty" | "explained" | "unexplained";
  headline: string;
}

const DAY_MS = 86_400_000;

/** Same report, from a view the caller already has (the durable store reads rows). */
export function buildDailyReportFrom(view: QueuedView[], nowMs: number): DailyReport {
  const byBucket: Record<Bucket, number> = { "0-15m": 0, "15m-1h": 0, "1-6h": 0, "6-24h": 0, ">24h": 0 };
  for (const v of view) byBucket[v.bucket] += 1;
  const date = new Date(Math.floor(nowMs / DAY_MS) * DAY_MS).toISOString().slice(0, 10);

  const unexplained = view.filter((v) => !v.escalated).map((v) => v.paymentId);
  const escalated = view
    .filter((v): v is QueuedView & { escalated: true } => v.escalated)
    .map((v) => ({ paymentId: v.paymentId, tenantId: v.tenantId, ageSeconds: v.ageSeconds, attempts: v.attempts }));

  const oldest = view.reduce((max, v) => Math.max(max, v.ageSeconds), 0);

  const verdict: DailyReport["verdict"] =
    view.length === 0 ? "empty" : unexplained.length === 0 ? "explained" : "unexplained";

  return {
    date,
    generatedAt: new Date(nowMs).toISOString(),
    total: view.length,
    byBucket,
    unexplained,
    escalated: escalated.sort((a, b) => b.ageSeconds - a.ageSeconds),
    oldestAgeSeconds: oldest,
    verdict,
    headline: headlineFor(verdict, view.length, unexplained.length, escalated.length, oldest),
  };
}

/** Compatibility: the in-memory queue builds its own view first. */
export function buildDailyReport(queue: PendingQueue, nowMs: number): DailyReport {
  return buildDailyReportFrom(queue.view(nowMs), nowMs);
}

function headlineFor(
  verdict: DailyReport["verdict"],
  total: number,
  unexplained: number,
  escalated: number,
  oldestSeconds: number,
): string {
  const age = humanAge(oldestSeconds);
  if (verdict === "empty") return "Queue empty — nothing awaiting verification.";
  if (verdict === "explained") return `${total} pending, all escalated for review (oldest ${age}). Queue explained.`;
  return `${total} pending, ${unexplained} unexplained by automation, ${escalated} escalated, oldest ${age}.`;
}

export function humanAge(seconds: number): string {
  if (seconds < 60) return `${seconds}s`;
  if (seconds < 3600) return `${Math.floor(seconds / 60)}m`;
  if (seconds < 86_400) return `${Math.floor(seconds / 3600)}h`;
  return `${Math.floor(seconds / 86_400)}d`;
}

/** Plain text, because it is read on a phone at 09:00 before anything else. */
export function renderReport(r: DailyReport): string {
  const buckets = Object.entries(r.byBucket)
    .filter(([, n]) => n > 0)
    .map(([b, n]) => `${b}: ${n}`)
    .join(" · ") || "none";
  const lines = [
    `Pending payments — ${r.date}`,
    r.headline,
    `By age: ${buckets}`,
    r.escalated.length > 0
      ? `For review: ${r.escalated.map((e) => `${e.paymentId} (${humanAge(e.ageSeconds)}, ${e.attempts} tries)`).join(", ")}`
      : "For review: none",
  ];
  if (r.unexplained.length > 0) lines.push(`Unexplained: ${r.unexplained.join(", ")}`);
  return lines.join("\n");
}
