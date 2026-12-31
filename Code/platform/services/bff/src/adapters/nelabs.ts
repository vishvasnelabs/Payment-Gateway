/**
 * Nelabs-specific surfaces: verification queue, verification action, routing
 * decision and permission state.
 *
 * These have no engine equivalent — that is why the product exists — so the shapes
 * here are ours. What the interface is given is deliberately explicit about
 * uncertainty, because every one of these screens is read by someone deciding
 * whether money moved.
 */

export interface PendingReport {
  date: string;
  generatedAt: string;
  total: number;
  byBucket: Record<string, number>;
  oldestAgeSeconds: number;
  verdict: "empty" | "explained" | "unexplained";
  headline: string;
  escalated: unknown[];
  unexplained: unknown[];
}

export interface EngineQueueRow {
  payment_id: string;
  bucket: string;
  age_seconds: number;
  note: string;
}

export interface EngineQueue {
  size: number;
  /** Rows the interface can list. Buckets are reported separately below. */
  data: EngineQueueRow[];
  /** The queue report, kept whole so nothing is summarised away. */
  nelabs_report: {
    date: string;
    generated_at: string;
    total: number;
    by_bucket: Record<string, number>;
    oldest_age_seconds: number;
    verdict: string;
    headline: string;
    escalated_count: number;
    unexplained_count: number;
  };
}

const BUCKET_ORDER = ["0-15m", "15m-1h", "1-6h", "6-24h", ">24h"];

/** A queue with no rows is not the same as a queue we could not read. */
export function toEngineQueue(report: PendingReport): EngineQueue {
  const rows: EngineQueueRow[] = [];
  for (const bucket of BUCKET_ORDER) {
    const count = report.byBucket?.[bucket] ?? 0;
    if (count > 0) {
      rows.push({
        payment_id: `(${count} in ${bucket})`,
        bucket,
        age_seconds: 0,
        note: "Counted from the queue report; individual rows are on the payments screen.",
      });
    }
  }

  return {
    size: rows.length,
    data: rows,
    nelabs_report: {
      date: report.date,
      generated_at: report.generatedAt,
      total: report.total,
      by_bucket: report.byBucket ?? {},
      oldest_age_seconds: report.oldestAgeSeconds,
      // 'empty' and 'unexplained' mean opposite things to whoever is on call.
      verdict: report.verdict,
      headline: report.headline,
      escalated_count: Array.isArray(report.escalated) ? report.escalated.length : 0,
      unexplained_count: Array.isArray(report.unexplained) ? report.unexplained.length : 0,
    },
  };
}

export interface EngineVerifyResult {
  payment_id: string;
  /** What the platform read from the provider. Never a decision we made. */
  observed_status: string;
  nelabs_status: string;
  /** True only when the platform actually read the provider in this call. */
  verified_by_reading: boolean;
  checked_at: string;
}

export function toEngineVerify(paymentId: string, result: Record<string, unknown>): EngineVerifyResult {
  const status = String(result.status ?? result.observedStatus ?? "unknown");
  return {
    payment_id: paymentId,
    observed_status: status,
    nelabs_status: String(result.nelabsStatus ?? status).toUpperCase(),
    // The platform only sets this when it reached the provider. Anything else is
    // a state we still do not know, and the screen must say so.
    verified_by_reading: result.verified === true,
    checked_at: String(result.at ?? new Date().toISOString()),
  };
}

export interface EnginePermission {
  provider: string;
  status: string;
  evidence_kind: string | null;
  tos_version: string | null;
  /** Why this provider may or may not be used, in the merchant's words. */
  summary: string;
}

export function toEnginePermission(p: Record<string, unknown>): EnginePermission {
  const provider = String(p.provider ?? p.providerId ?? "unknown");
  const status = String(p.status ?? "unknown").toLowerCase();
  const evidence = p.evidenceKind ?? p.evidence_kind ?? null;
  const tos = p.tosVersion ?? p.tos_version ?? null;

  const summary = status === "active"
    ? `${provider} may be used: authorisation on file${tos ? `, terms ${String(tos)}` : ""}`
    : status === "revoked"
      ? `${provider} may not be used: permission revoked`
      : `${provider} may not be used yet: no active permission with evidence`;

  return {
    provider,
    status,
    evidence_kind: evidence === null ? null : String(evidence),
    tos_version: tos === null ? null : String(tos),
    summary,
  };
}
