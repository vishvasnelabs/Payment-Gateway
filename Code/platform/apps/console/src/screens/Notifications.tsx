import { Link } from "react-router-dom";
import { useApi, type Meta } from "../api.js";
import { LoadingState, ErrorState, EmptyState, relative } from "../components.js";

/**
 * Notifications, read straight from the audit trail.
 *
 * There is no notification store and no delivery channel yet, so this is deliberately a
 * feed rather than an inbox: every entry is an audit row that exists, and nothing can
 * appear here that the platform did not record. Marking things read would require state,
 * which is a later step.
 */

interface Item {
  id: string; title: string; tone: string; target: string;
  actor: string; at: string; detail: string;
}

interface Payload {
  source: "live" | "demo";
  chain_ok: boolean;
  notifications: Item[];
}

const TONE_CLASS: Record<string, string> = { ok: "ok", warn: "warn", bad: "bad", info: "info" };

export function Notifications({ meta }: { meta: Meta | null }) {
  const res = useApi<Payload>("/api/notifications", { isEmpty: (d) => d.notifications.length === 0 });

  if (res.state === "loading") return <div className="card"><LoadingState rows={5} label="Loading activity…" /></div>;
  if (res.state === "error") return <div className="card"><ErrorState title="We could not read the audit trail" message={res.error ?? "unknown error"} onRetry={res.reload} /></div>;

  const items = res.data?.notifications ?? [];
  if (items.length === 0) {
    return <div className="card"><EmptyState title="Nothing has happened yet" body="Once payments, refunds or verification run, their audit entries appear here." /></div>;
  }

  return (
    <div>
      <div className="page-head" style={{ marginBottom: 16 }}>
        <div>
          <h1>Notifications</h1>
          <p className="sub">
            Read from the audit trail — {items.length} most recent events
            {res.data?.chain_ok === false ? " · the chain does not verify" : ""}.
          </p>
        </div>
      </div>

      {res.data?.chain_ok === false && (
        <div className="banner banner-error" role="alert" style={{ marginBottom: 14 }}>
          <div><strong>The audit chain does not verify.</strong> Treat these entries as unreliable until it is investigated.</div>
        </div>
      )}

      <ul className="feed notifications-feed">
        {items.map((n) => (
          <li key={n.id} className="feed-row">
            <span className={`dot ${TONE_CLASS[n.tone] ?? "info"}`} aria-hidden="true" />
            <div className="feed-body">
              <div className="feed-title">
                {n.title}
                {n.target && (n.target.startsWith("pay_")
                  ? <Link className="feed-target mono" to={`/payments/${encodeURIComponent(n.target)}`}>{n.target}</Link>
                  : <span className="feed-target mono">{n.target}</span>)}
              </div>
              {n.detail && <p className="feed-detail">{n.detail}</p>}
            </div>
            <span className="feed-when" title={n.at}>{relative(n.at)}</span>
          </li>
        ))}
      </ul>

      <p className="hint" style={{ marginTop: 12 }}>
        {meta?.source === "demo"
          ? "Demo feed, derived from the generated ledger. No email or SMS is sent."
          : "Feed only: this deployment has no email or SMS channel, so Nelabs does not claim to have notified anyone."}
      </p>
    </div>
  );
}
