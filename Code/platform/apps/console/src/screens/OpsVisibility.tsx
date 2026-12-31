import { useCallback, useEffect, useState } from "react";
import { type Meta } from "../api.js";
import { LoadingState, PageHead } from "../components.js";

interface Metric { key: string; label: string; value: number | string; status: "ok" | "attention" | "neutral"; note: string; href: string }
interface Alert { severity: "info" | "attention"; message: string; href?: string }
interface Visibility {
  source: "live"; generatedAt: string;
  scope: { profile: string; payments: number; note: string };
  metrics: Metric[]; alerts: Alert[]; errors: string[];
}

export function OpsVisibility({ meta }: { meta: Meta | null }) {
  const live = meta?.source === "live";
  const [data, setData] = useState<Visibility | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setBusy(true); setError(null);
    try {
      const r = await fetch("/api/ops/visibility", { credentials: "same-origin" });
      const body = await r.json() as Visibility & { error?: string; message?: string };
      if (!r.ok) throw new Error(body.message ?? body.error ?? "Operational visibility could not be loaded.");
      setData(body);
    } catch (e) {
      setData(null); setError(e instanceof Error ? e.message : "Operational visibility could not be loaded.");
    } finally { setBusy(false); }
  }, []);

  useEffect(() => { if (live) void load(); else setData(null); }, [live, load]);

  return (
    <div className="stack" style={{ marginTop: 0 }}>
      <PageHead />
      {!live ? (
        <div className="card">
          <h2 style={{ marginTop: 0 }}>Operational visibility — Live only</h2>
          <p>This view reports real live queues and evidence only. Demo data is simulated and is not mixed in.</p>
        </div>
      ) : (
        <>
          <div className="card">
            <div className="row" style={{ alignItems: "center", gap: 10, flexWrap: "wrap" }}>
              <div>
                <h2 style={{ margin: 0 }}>What needs attention right now</h2>
                <p className="hint" style={{ margin: "4px 0 0" }}>
                  Counts from live sources, never estimates. {data ? `Generated ${new Date(data.generatedAt).toLocaleString("en-IN")}.` : ""}
                </p>
              </div>
              <span className="spacer" />
              <button type="button" className="btn btn-secondary btn-sm" onClick={() => void load()} disabled={busy}>
                {busy ? "Refreshing…" : "Refresh"}
              </button>
            </div>
            {error && <div className="banner banner-error" role="alert" style={{ marginTop: 12 }}><div>{error}</div></div>}
            {busy && !data && <div style={{ marginTop: 12 }}><LoadingState rows={3} label="Reading live queues…" /></div>}
          </div>
          {data && (
            <>
              <div className="card">
                <h2 style={{ marginTop: 0 }}>Operational alerts</h2>
                <div className="stack" style={{ gap: 8 }}>
                  {data.alerts.map((a, i) => (
                    <div key={i} className={`banner ${a.severity === "attention" ? "banner-error" : ""}`} role="status"
                      style={a.severity === "info" ? { background: "var(--surface-2)" } : undefined}>
                      <div>
                        {a.message}
                        {a.href && <> <a href={a.href}>Open</a></>}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
              <div className="card">
                <h2 style={{ marginTop: 0 }}>Live queues and evidence</h2>
                <div className="grid cols-3" style={{ gap: 12 }}>
                  {data.metrics.map((m) => (
                    <div key={m.key} className="card" style={{ margin: 0, padding: 16 }}>
                      <div className="row" style={{ justifyContent: "space-between", gap: 8 }}>
                        <span className="hint">{m.label}</span>
                        <span className="pill" style={{
                          background: m.status === "attention" ? "var(--colour-danger-bg, #FEE4E2)" : m.status === "ok" ? "var(--colour-success-bg, #DCFCE7)" : "var(--surface-2)",
                          color: m.status === "attention" ? "var(--colour-danger, #B42318)" : m.status === "ok" ? "var(--colour-success, #166534)" : "var(--muted)",
                        }}>{m.status === "attention" ? "attention" : m.status === "ok" ? "ok" : "info"}</span>
                      </div>
                      <div style={{ fontSize: m.key === "latest_audit" ? 15 : 28, fontWeight: 700, margin: "8px 0 4px", overflowWrap: "anywhere" }}>{m.value}</div>
                      <p className="hint" style={{ margin: "0 0 8px" }}>{m.note}</p>
                      <a href={m.href} className="hint">Open →</a>
                    </div>
                  ))}
                </div>
                <p className="hint" style={{ marginBottom: 0 }}>{data.scope.note}</p>
              </div>
            </>
          )}
        </>
      )}
    </div>
  );
}
