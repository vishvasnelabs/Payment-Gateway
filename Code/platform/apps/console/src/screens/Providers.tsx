import { useApi, type Meta } from "../api.js";
import { LoadingState, ErrorState, EmptyState, money, countOf, percent, timestamp, PageHead } from "../components.js";

interface Flow { flow: string; state: string }
interface Provider {
  provider: string;
  count?: number; volume?: number; succeeded?: number; failed?: number; successRate?: number | null;
  status?: string; evidenceKind?: string; evidenceRef?: string; expiresOn?: string;
  flows?: Flow[];
}

const FLOW_TONE: Record<string, { bg: string; fg: string }> = {
  usable: { bg: "var(--colour-success-tint)", fg: "var(--colour-success)" },
  blocked: { bg: "var(--colour-warning-tint)", fg: "var(--colour-warning)" },
  unavailable: { bg: "var(--colour-surface-raised)", fg: "var(--colour-muted)" },
};

export function Providers({ meta }: { meta: Meta | null }) {
  const res = useApi<{ source: string; providers: Provider[] }>("/api/providers", {
    isEmpty: (d) => d.providers.length === 0,
  });

  if (res.state === "loading") return <div className="card"><LoadingState rows={4} label="Loading providers…" /></div>;
  if (res.state === "error") return <ErrorState title="We could not load providers" message={res.error ?? "unknown error"} onRetry={res.reload} />;

  if (res.state === "empty") {
    return (
      <div className="card">
        <EmptyState
          title="No providers connected"
          body="A provider needs a connector account and an active permission record before it can carry a payment."
        />
      </div>
    );
  }

  const providers = res.data?.providers ?? [];

  return (
    <div>
      <PageHead />

      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Provider</th><th>Status</th><th>UPI flows</th>
              <th className="num">Payments</th><th className="num">Volume</th><th className="num">Success rate</th>
              <th>Evidence</th><th>Valid to</th>
            </tr>
          </thead>
          <tbody>
            {providers.map((p) => (
              <tr key={p.provider}>
                <td><strong>{p.provider}</strong></td>
                <td><span className="pill" style={{
                  background: p.status === "active" ? "var(--colour-success-tint)" : "var(--colour-surface-raised)",
                  color: p.status === "active" ? "var(--colour-success)" : "var(--colour-muted)",
                }}>{p.status ?? "unknown"}</span></td>
                <td>
                  <div className="row" style={{ gap: "var(--space-1)" }}>
                    {(p.flows ?? []).map((f) => (
                      <span key={f.flow} className="pill" style={{
                        background: FLOW_TONE[f.state]?.bg ?? "var(--colour-surface-raised)",
                        color: FLOW_TONE[f.state]?.fg ?? "var(--colour-muted)",
                        fontSize: "var(--type-size-xs)",
                      }} title={`${f.flow}: ${f.state}`}>
                        {f.flow} · {f.state}
                      </span>
                    ))}
                    {(p.flows ?? []).length === 0 && <span className="hint">—</span>}
                  </div>
                </td>
                <td className="num">{p.count === undefined ? "—" : countOf(p.count)}</td>
                <td className="num">{p.volume === undefined ? "—" : money(p.volume)}</td>
                <td className="num">{p.successRate === null || p.successRate === undefined ? "—" : percent(p.successRate)}</td>
                <td className="mono">{p.evidenceKind ?? "—"}{p.evidenceRef ? ` · ${p.evidenceRef}` : ""}</td>
                <td>{p.expiresOn ? timestamp(`${p.expiresOn}T00:00:00Z`) : "—"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <p className="hint" style={{ marginTop: "var(--space-3)" }}>
        Availability reflects what this account can actually use today — a flow shows as
        <strong> available</strong> only when the provider supports it and your account is authorised for it.
      </p>
    </div>
  );
}
