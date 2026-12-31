import { useState } from "react";
import { Link } from "react-router-dom";
import { useApi, getJson, type Meta } from "../api.js";
import {
  LoadingState, ErrorState, EmptyState, PartialBanner, Kpi, countOf, relative, PageHead } from "../components.js";

interface PendingReport {
  date: string;
  generatedAt: string;
  total: number;
  byBucket: Record<string, number>;
  unexplained: Array<{ id?: string; reference?: string; ageSeconds?: number; reason?: string }>;
  escalated: Array<{ id?: string; reference?: string; ageSeconds?: number }>;
  oldestAgeSeconds: number;
  verdict: string;
  headline: string;
}

interface QueueEntry {
  paymentId: string;
  since?: string;
  ageSeconds: number;
  attempts?: number;
  due?: boolean;
  escalated?: boolean;
  status?: string;
  amount?: number;
  reference?: string;
}

interface VerificationData {
  source: "live" | "demo";
  generatedAt: string;
  entries?: QueueEntry[];
  report: PendingReport;
}

const BUCKETS = ["0-15m", "15m-1h", "1-6h", "6-24h", ">24h"] as const;

/** The queue reports an age in seconds; the formatter speaks ISO timestamps. */
const ago = (seconds: number): string =>
  relative(new Date(Date.now() - Math.max(0, seconds) * 1000).toISOString());

export function Verification({ meta }: { meta: Meta | null }) {
  const res = useApi<VerificationData>("/api/verification", {
    isEmpty: (d) => (d.report?.total ?? 0) === 0,
  });
  const [note, setNote] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  /** Ask the provider again, from the queue — the action this page exists for. */
  async function verify(paymentId: string) {
    setBusy(paymentId); setNote(null);
    try {
      const body = await getJson<{ verification?: { provider_read?: boolean; result?: string }; payment?: { status?: string } }>(
        `/api/payments/${encodeURIComponent(paymentId)}/verify`, { method: "POST" },
      );
      const read = body.verification?.provider_read !== false;
      setNote(read
        ? `Provider answered: ${body.payment?.status ?? "updated"}.`
        : `No provider read was made; the payment is ${body.payment?.status ?? "unchanged"}.`);
      res.reload();
    } catch (err) {
      setNote((err as Error).message);
    } finally {
      setBusy(null);
    }
  }

  if (res.state === "loading") {
    return <div className="card"><LoadingState rows={5} label="Loading the verification queue…" /></div>;
  }

  // A queue we could not read is not an empty queue. Saying "nothing awaiting
  // verification" when the read failed would be the most dangerous possible lie here.
  if (res.state === "error") {
    return (
      <ErrorState
        title="We could not read the verification queue"
        message={res.error ?? "unknown error"}
        onRetry={res.reload}
      />
    );
  }

  if (!res.data) return null;
  const report = res.data.report;

  return (
    <div className="stack" style={{ marginTop: 0 }}>
      <PageHead />
      {note && <PartialBanner what={note} />}

      {res.state === "empty" ? (
        <EmptyState
          title="Nothing awaiting verification"
          body={`The queue was read at ${new Date(report.generatedAt).toLocaleString("en-IN")} and is empty. ${report.headline}`}
        />
      ) : (
        <>
          {report.verdict !== "empty" && report.verdict !== "ok" && (
            <PartialBanner what={`${report.headline} Oldest item: ${ago(report.oldestAgeSeconds)} old.`} />
          )}

          <div className="grid kpis">
            <Kpi label="Awaiting verification" value={countOf(report.total)} meta="payments in the queue" to="/verification" />
            <Kpi label="Oldest item" value={report.total === 0 ? "—" : ago(report.oldestAgeSeconds)} meta="time since it entered" to="/verification" />
            <Kpi label="Needs a human" value={countOf(report.unexplained.length)} meta="no automatic answer" to="/payments?status=PENDING_VERIFICATION" />
            <Kpi label="Escalated" value={countOf(report.escalated.length)} meta="past the agreed threshold" to="/payments?status=PENDING_VERIFICATION" />
          </div>

          <div className="card verification-age-card">
            <div className="card-head-inline">
              <div>
                <h2>Age of the queue</h2>
                <p className="hint">How long each payment has been waiting. Anything past a day is usually a provider answer that never arrived.</p>
              </div>
            </div>
            <div className="age-buckets">
              {BUCKETS.map((bucket) => (
                <div key={bucket} className="age-bucket">
                  <span className="age-bucket-label">{bucket}</span>
                  <strong className="age-bucket-value">{countOf(report.byBucket?.[bucket] ?? 0)}</strong>
                </div>
              ))}
            </div>
          </div>

          {(res.data?.entries?.length ?? 0) > 0 && (
            <div className="card verification-table-card">
              <h2>In the queue</h2>
              <table className="table">
                <thead>
                  <tr><th>Payment</th><th>Reference</th><th>Waiting</th><th>Status</th><th /></tr>
                </thead>
                <tbody>
                  {res.data!.entries!.slice(0, 20).map((e) => (
                    <tr key={e.paymentId}>
                      <td><Link to={`/payments/${encodeURIComponent(e.paymentId)}`}>{e.paymentId}</Link></td>
                      <td className="mono">{e.reference ?? "—"}</td>
                      <td>{ago(e.ageSeconds)}</td>
                      <td>{e.status ?? "PENDING_VERIFICATION"}</td>
                      <td style={{ textAlign: "right", whiteSpace: "nowrap" }}>
                        <button className="btn btn-secondary btn-sm" disabled={busy === e.paymentId}
                          onClick={() => verify(e.paymentId)}>
                          {busy === e.paymentId ? "Asking…" : "Verify"}
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {(res.data?.entries?.length ?? 0) === 0 && report.unexplained.length > 0 && (
            <div className="card verification-table-card">
              <h2>Needs a decision</h2>
              <table className="table">
                <thead>
                  <tr><th>Payment</th><th>Reference</th><th>Waiting</th><th>Why</th><th /></tr>
                </thead>
                <tbody>
                  {report.unexplained.slice(0, 20).map((row, i) => (
                    <tr key={row.id ?? i}>
                      <td><Link to={`/payments/${encodeURIComponent(row.id ?? "")}`}>{row.id ?? "—"}</Link></td>
                      <td className="mono">{row.reference ?? "—"}</td>
                      <td>{ago(row.ageSeconds ?? 0)}</td>
                      <td>{row.reason ?? "no automatic answer"}</td>
                      <td style={{ textAlign: "right" }}>
                        <Link className="btn btn-secondary btn-sm" to={`/payments/${encodeURIComponent(row.id ?? "")}`}>Open</Link>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}
    </div>
  );
}
