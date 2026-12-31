import { useEffect, useState } from "react";
import { useApi, type Meta } from "../api.js";
import { LoadingState, ErrorState } from "../components.js";

/**
 * Routing rules — the merchant's priority order.
 *
 * The engine is the authority. This page shows the order it currently holds, lets the
 * merchant propose a new one, and reports exactly what came back: changed, unchanged, or
 * refused with the engine's own words. There is no local copy to fall out of step.
 */

interface Routing {
  source: "live" | "demo";
  configured: boolean;
  connectors: string[];
  noEngine?: boolean;
  reason?: string;
}

interface Provider { id: string; name: string; connected: boolean }

export function RoutingRules({ meta }: { meta: Meta | null }) {
  const routing = useApi<Routing>("/api/routing");
  const catalogue = useApi<{ providers: Provider[] }>("/api/connectors/catalogue?category=payment_processors");

  const [order, setOrder] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ kind: "ok" | "error"; text: string } | null>(null);

  // The saved order is the starting point; a reload after a write re-seeds it.
  useEffect(() => {
    if (routing.data) setOrder(routing.data.connectors);
  }, [routing.data]);

  if (routing.state === "loading") return <div className="card"><LoadingState rows={5} label="Reading routing configuration…" /></div>;
  if (routing.state === "error") return <div className="card"><ErrorState title="We could not read routing" message={routing.error ?? "unknown error"} onRetry={routing.reload} /></div>;

  const current = routing.data!.connectors;
  const available = (catalogue.data?.providers ?? []).filter((p) => p.connected && !order.includes(p.id));
  const dirty = JSON.stringify(order) !== JSON.stringify(current);

  const move = (i: number, delta: number) => {
    const j = i + delta;
    if (j < 0 || j >= order.length) return;
    const next = [...order];
    const a = next[i] ?? "";
    const b = next[j] ?? "";
    next[i] = b;
    next[j] = a;
    setOrder(next);
    setResult(null);
  };

  const save = async () => {
    setBusy(true);
    setResult(null);
    try {
      const res = await fetch("/api/routing/priority", {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ connectors: order }),
      });
      const body = await res.json() as { changed?: boolean; message?: string; error?: string; detail?: { message?: string } };
      if (!res.ok) {
        setResult({ kind: "error", text: body.detail?.message ?? body.message ?? body.error ?? "The change was refused." });
        return;
      }
      setResult({ kind: "ok", text: body.changed ? "Routing order saved." : (body.message ?? "Already in force — nothing changed.") });
      routing.reload();
    } catch (e) {
      setResult({ kind: "error", text: e instanceof Error ? e.message : "The change could not be sent." });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div>
      <div className="page-head" style={{ marginBottom: 16 }}>
        <div>
          <h1>Routing rules</h1>
          <p className="sub">The order in which payments are offered to your providers. The first permitted connector that accepts is used.</p>
        </div>
      </div>

      {routing.data?.noEngine && (
        <div className="banner banner-warn" role="note" style={{ marginBottom: 16 }}>
          <div><strong>No engine configured.</strong> {routing.data.reason} Nothing can be saved.</div>
        </div>
      )}

      <div className="routing-layout">
        <div className="panel routing-order-panel">
          <div className="panel-head">
            <div>
              <h2>Priority order</h2>
              <p>Payments are offered to providers from top to bottom. The first permitted connector that accepts is used.</p>
            </div>
            <span className="caption">{routing.data?.source === "demo" ? "demo order · in memory" : "from the engine"}</span>
          </div>
          {order.length === 0 ? (
            <p className="empty-note" style={{ margin: 0 }}>No connector is in the order yet. Add one from the right to begin.</p>
          ) : (
            <ol className="prio">
              {order.map((id, i) => (
                <li key={id}>
                  <span className="prio-n">{i + 1}</span>
                  <span className="prio-id">{id}</span>
                  <span className="prio-ctl">
                    <button type="button" className="icon-btn" aria-label={`Move ${id} up`} disabled={i === 0} onClick={() => move(i, -1)}>↑</button>
                    <button type="button" className="icon-btn" aria-label={`Move ${id} down`} disabled={i === order.length - 1} onClick={() => move(i, 1)}>↓</button>
                    <button type="button" className="icon-btn icon-btn-danger" aria-label={`Remove ${id}`} onClick={() => { setOrder(order.filter((x) => x !== id)); setResult(null); }}>×</button>
                  </span>
                </li>
              ))}
            </ol>
          )}
        </div>

        <div className="routing-side">
          {available.length > 0 && (
            <div className="panel">
              <div className="panel-head">
                <div>
                  <h2>Add a connector</h2>
                  <p>Connected and not yet in the priority order.</p>
                </div>
              </div>
              <div className="routing-add-list">
                {available.map((p) => (
                  <button key={p.id} type="button" className="btn btn-secondary btn-sm" onClick={() => { setOrder([...order, p.id]); setResult(null); }}>
                    + {p.name}
                  </button>
                ))}
              </div>
            </div>
          )}

          <div className="panel routing-actions-card">
            <div className="panel-head">
              <div>
                <h2>Apply changes</h2>
                <p>Save writes the order to {meta?.source === "demo" ? "this demo console" : "the routing engine"}.</p>
              </div>
            </div>
            <div className="routing-actions-row">
              <button type="button" className="btn btn-primary" disabled={!dirty || busy || routing.data?.noEngine} onClick={save}>
                {busy ? "Saving…" : "Save order"}
              </button>
              {dirty && <button type="button" className="btn btn-secondary" onClick={() => { setOrder(current); setResult(null); }}>Reset</button>}
            </div>
            {result && (
              <div className={`routing-result ${result.kind === "ok" ? "is-ok" : "is-error"}`} role="status">{result.text}</div>
            )}
          </div>
        </div>
      </div>

      <p className="hint" style={{ marginTop: 12 }}>
        {meta?.source === "demo"
          ? "Demo: the order is kept in this console's memory and is not sent to an engine."
          : "This writes the engine's default routing order. A connector cannot be added unless a permission is in force for it."}
      </p>
    </div>
  );
}
