import { Fragment, useState } from "react";
import { Link, useLocation, useParams } from "react-router-dom";
import { useApi, type Meta } from "../api.js";
import { LoadingState, ErrorState, EmptyState, relative } from "../components.js";

/**
 * Connectors, organised by purpose rather than by vendor.
 *
 * The hub answers "what kinds of thing can I connect?"; a category answers "which of these
 * do I have?" with a card per provider and its real state. Nothing here is a screenshot of
 * a capability: a category that is not wired says so, and a provider that is not connected
 * offers Connect rather than pretending.
 */

interface Category {
  id: string; label: string; blurb: string;
  state: "available" | "soon" | "blocked";
  providers: number; connected: number;
}

interface Health {
  provider: string; count: number; decided: number; successRate: number | null;
  signal: "strong" | "mixed" | "weak" | "thin_sample" | "no_data" | "not_measured"; lastFailureAt: string | null;
}

const SIGNAL: Record<string, { label: string; cls: string; title: string }> = {
  strong: { label: "Strong", cls: "ok", title: "90%+ of decided payments succeeded in this period" },
  mixed: { label: "Mixed", cls: "warn", title: "75–90% of decided payments succeeded" },
  weak: { label: "Weak", cls: "bad", title: "under 75% of decided payments succeeded" },
  thin_sample: { label: "Thin sample", cls: "quiet", title: "fewer than 20 decided payments: not enough to judge" },
  no_data: { label: "No data", cls: "quiet", title: "no decided payments in this period" },
  not_measured: { label: "Not measured", cls: "quiet", title: "outside the payment path: an approval rate would not mean anything" },
};

interface Provider {
  logo?: string;
  id: string; name: string; category: string; region: string;
  methods: string; note: string; connected: boolean;
  unavailable?: string;
}

const STATE_COPY: Record<string, { label: string; cls: string }> = {
  available: { label: "Available", cls: "ok" },
  soon: { label: "Not wired yet", cls: "quiet" },
  blocked: { label: "Not available", cls: "quiet" },
};

const ROUTE: Record<string, string> = {
  payment_processors: "/connectors/payment-processors",
  upi: "/connectors/upi-adapter",
  three_ds: "/connectors/three-ds",
  fraud: "/connectors/fraud",
  method_auth: "/connectors/method-auth",
  tax: "/connectors/tax",
};

export function Connectors({ meta }: { meta: Meta | null }) {
  const res = useApi<{ categories: Category[] }>("/api/connectors");
  const [q, setQ] = useState("");

  if (res.state === "loading") return <div className="card"><LoadingState rows={4} label="Loading connectors…" /></div>;
  if (res.state === "error") return <div className="card"><ErrorState title="We could not load connectors" message={res.error ?? "unknown error"} onRetry={res.reload} /></div>;

  const categories = (res.data?.categories ?? []).filter((c) => {
    if (!q.trim()) return true;
    const hay = `${c.label} ${c.blurb}`.toLowerCase();
    return hay.includes(q.trim().toLowerCase());
  });

  return (
    <div>
      <div className="page-head" style={{ marginBottom: 18 }}>
        <div>
          <h1>Connectors</h1>
          <p className="sub">Providers and services you can connect, grouped by purpose.</p>
        </div>
        <label className="search-field">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
            <circle cx="11" cy="11" r="7" /><path d="M20 20l-3.5-3.5" />
          </svg>
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search connectors" aria-label="Search connectors" type="search" />
        </label>
      </div>

      {categories.length === 0 ? (
        <p className="empty-note">Nothing matches “{q}”.</p>
      ) : (
        <div className="cat-grid">
          {categories.map((c) => (
            <Link key={c.id} to={ROUTE[c.id] ?? "/connectors"} className="cat-card">
              <div className="cat-head">
                <span className="cat-title">{c.label}</span>
                <span className={`tag ${STATE_COPY[c.state]?.cls ?? "quiet"}`}>{STATE_COPY[c.state]?.label ?? c.state}</span>
              </div>
              <p className="cat-blurb">{c.blurb}</p>
              <div className="cat-foot">
                <span>{c.providers} provider{c.providers === 1 ? "" : "s"}</span>
                {c.connected > 0 && <span className="tag ok">{c.connected} connected</span>}
              </div>
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}

interface Connection {
  provider: string; status: string; methods?: string[]; evidenceRef?: string;
  connectedAt?: string; successRate: number | null; count?: number;
  connectorAccountId?: string | null; connector_account_id?: string | null;
  connectorLabel?: string | null; connector_label?: string | null;
  disabled?: boolean; integrationStatus?: string; category?: string;
}

const CONN_METHOD_LABEL: Record<string, string> = {
  upi_collect: "UPI collect", upi_intent: "UPI intent", card: "Card",
  netbanking: "Netbanking", wallet: "Wallet", upi: "UPI",
};

function connectionProviderName(id: string, info?: Provider): string {
  return info?.name ?? id.replace(/[_-]/g, " ").replace(/\b\w/g, (ch) => ch.toUpperCase());
}

function connectionMethods(methods?: string[]): string {
  if (!methods || methods.length === 0) return "—";
  return methods.map((m) => CONN_METHOD_LABEL[m] ?? m.replace(/[_-]/g, " ").replace(/\b\w/g, (ch) => ch.toUpperCase())).join(", ");
}

function connectionId(c: Connection): string | null {
  const raw = c.connectorAccountId ?? c.connector_account_id ?? null;
  return typeof raw === "string" && raw.trim() ? raw.trim() : null;
}

function connectionLabel(c: Connection): string {
  const raw = c.connectorLabel ?? c.connector_label ?? "";
  return typeof raw === "string" && raw.trim() ? raw.trim() : "Default";
}

function connectionIntegration(c: Connection): string {
  if (c.integrationStatus && c.integrationStatus.trim()) return c.integrationStatus.trim().toUpperCase();
  const s = (c.status ?? "").toLowerCase();
  if (s === "active") return "ACTIVE";
  if (s === "pending") return "PENDING";
  if (s === "disabled") return "DISABLED";
  return "UNKNOWN";
}

function connectionIsDisabled(c: Connection): boolean {
  return typeof c.disabled === "boolean" ? c.disabled : (c.status ?? "").toLowerCase() === "disabled";
}

function integrationTone(label: string): string {
  if (label === "ACTIVE") return "active";
  if (label === "PENDING") return "pending";
  if (label === "DISABLED" || label === "INACTIVE") return "disabled";
  return "unknown";
}

const METHOD_OPTIONS = [
  { id: "upi_collect", label: "UPI collect" },
  { id: "upi_intent", label: "UPI intent" },
  { id: "card", label: "Cards" },
  { id: "netbanking", label: "Net banking" },
];

export function ConnectorCategory({ meta }: { meta: Meta | null }) {
  const { category } = useParams();
  // Static category routes carry no param, so the slug comes from the path: /connectors/three-ds
  // is the same page as any :category match, and defaulting to processors made every category
  // page show acquirers.
  const location = useLocation();
  const fromPath = location.pathname.split("/").filter(Boolean).pop() ?? "payment-processors";
  const id = (category ?? fromPath).replace(/-/g, "_");
  const [q, setQ] = useState("");
  const res = useApi<{ providers: Provider[]; source: string }>(`/api/connectors/catalogue?category=${encodeURIComponent(id)}`);
  const health = useApi<{ providers: Health[]; note: string }>("/api/providers/health?days=7");
  const connections = useApi<{ providers: Connection[] }>(`/api/providers?category=${encodeURIComponent(id)}`);
  const [manageFor, setManageFor] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ kind: "ok" | "error"; text: string } | null>(null);
  const [connQ, setConnQ] = useState("");
  const [copiedConn, setCopiedConn] = useState<string | null>(null);

  const connectionFor = (id: string) => (connections.data?.providers ?? []).find((p) => p.provider === id);
  const managed = manageFor ? connectionFor(manageFor) : undefined;

  async function copyConnectorId(provider: string, value: string, name: string) {
    try {
      if (!navigator.clipboard || typeof navigator.clipboard.writeText !== "function") {
        throw new Error("clipboard unavailable");
      }
      await navigator.clipboard.writeText(value);
      setCopiedConn(provider);
      setNote({ kind: "ok", text: `Merchant Connector ID copied for ${name}.` });
    } catch {
      setNote({ kind: "error", text: "Could not copy the Merchant Connector ID from this browser." });
    }
  }

  async function disconnect(providerId: string) {
    setBusy(true); setNote(null);
    try {
      const out = await fetch(`/api/providers/${encodeURIComponent(providerId)}`, { method: "DELETE" });
      const body = await out.json() as { message?: string; error?: string };
      if (!out.ok) { setNote({ kind: "error", text: body.message ?? body.error ?? "The disconnect was refused." }); return; }
      setNote({ kind: "ok", text: `${providerId} disconnected. Existing payments are untouched.` });
      setManageFor(null);
      connections.reload();
    } catch (e) {
      setNote({ kind: "error", text: e instanceof Error ? e.message : "The disconnect could not be sent." });
    } finally { setBusy(false); }
  }
  const healthFor = (providerId: string) => (health.data?.providers ?? []).find((h) => h.provider === providerId);

  if (res.state === "loading") return <div className="card"><LoadingState rows={5} label="Loading providers…" /></div>;
  if (res.state === "error") return <div className="card"><ErrorState title="We could not load the catalogue" message={res.error ?? "unknown error"} onRetry={res.reload} /></div>;

  const providers = (res.data?.providers ?? []).filter((p) =>
    !q.trim() || `${p.name} ${p.methods} ${p.region}`.toLowerCase().includes(q.trim().toLowerCase()));

  const CATEGORY_TITLE: Record<string, string> = {
    payment_processors: "Payment processors",
    upi: "UPI gateway",
    three_ds: "3DS authenticators",
    fraud: "Fraud and risk",
    method_auth: "Payment method authentication",
    tax: "Tax processor",
  };
  const title = CATEGORY_TITLE[id] ?? id.replace(/_/g, " ");

  const catalogue = res.data?.providers ?? [];
  const catalogueById = new Map(catalogue.map((p) => [p.id, p]));
  const isProcessors = id === "payment_processors";
  const connectedProcessors = (connections.data?.providers ?? []).filter((c) =>
    !c.category || c.category === "payment_processors");
  const connectedRows = connectedProcessors.map((conn) => {
    const info = catalogueById.get(conn.provider);
    return { conn, info, name: connectionProviderName(conn.provider, info) };
  }).filter(({ conn, name }) => {
    if (!connQ.trim()) return true;
    const hay = `${name} ${conn.provider} ${connectionId(conn) ?? ""} ${connectionLabel(conn)}`.toLowerCase();
    return hay.includes(connQ.trim().toLowerCase());
  });

  // A removed category must not linger as a page with no providers: that reads as "empty"
  // rather than "gone", and the two mean different things to a merchant.
  if (!(id in CATEGORY_TITLE)) {
    return (
      <div className="card">
        <EmptyState
          title="No such connector category"
          body={`This platform has no "${id.replace(/_/g, " ")}" category. Outbound money is out of scope: funds settle directly between the provider and the merchant.`}
        />
        <p className="hint" style={{ padding: "0 16px 16px" }}>
          <Link to="/connectors">Back to connectors</Link>
        </p>
      </div>
    );
  }

  return (
    <div>
      <div className="page-head" style={{ marginBottom: 18 }}>
        <div>
          <p className="crumb"><Link to="/connectors">Connectors</Link> / {title}</p>
          <h1>{title}</h1>
          <p className="sub">Connect a provider with the merchant's own credentials. Permissions are recorded before traffic.</p>
        </div>
        {!isProcessors && (
          <label className="search-field">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
              <circle cx="11" cy="11" r="7" /><path d="M20 20l-3.5-3.5" />
            </svg>
            <input value={q} onChange={(e) => setQ(e.target.value)}
              placeholder="Search providers" aria-label="Search providers" type="search" />
          </label>
        )}
      </div>

      {isProcessors && (
        <section className="conn-procs" aria-labelledby="connected-processors-title">
          <div className="conn-procs-head">
            <h2 id="connected-processors-title">Connected processors</h2>
            <p>Processors connected to this workspace, with their connector reference and integration state.</p>
          </div>

          {connections.state === "loading" && (
            <div className="conn-procs-panel">
              <LoadingState rows={2} label="Loading connected processors…" />
            </div>
          )}

          {connections.state === "error" && (
            <div className="conn-procs-panel">
              <ErrorState title="We could not load your connected processors"
                message={connections.error ?? "unknown error"} onRetry={() => connections.reload()} />
            </div>
          )}

          {connections.state !== "loading" && connections.state !== "error" && connectedProcessors.length === 0 && (
            <div className="conn-procs-empty">
              <span className="conn-procs-empty-icon" aria-hidden="true">
                <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8">
                  <rect x="3" y="4" width="18" height="7" rx="2" /><rect x="3" y="13" width="18" height="7" rx="2" />
                  <path d="M7 7.5h.01M7 16.5h.01" strokeWidth="2.4" strokeLinecap="round" />
                </svg>
              </span>
              <div>
                <strong>No processors connected yet</strong>
                <p>Connect a payment processor below to start accepting payments. A connection and its provider permission are separate: permission is recorded before traffic.</p>
              </div>
            </div>
          )}

          {connections.state !== "loading" && connections.state !== "error" && connectedProcessors.length > 0 && (
            <>
              <label className="search-field conn-procs-search">
                <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                  <circle cx="11" cy="11" r="7" /><path d="M20 20l-3.5-3.5" />
                </svg>
                <input value={connQ} onChange={(e) => setConnQ(e.target.value)}
                  placeholder="Search Processor or Merchant Connector Id or Connector Label"
                  aria-label="Search connected processors" type="search" />
              </label>

              {connectedRows.length === 0 ? (
                <p className="empty-note">No connected processor matches “{connQ}”.</p>
              ) : (
                <div className="conn-procs-table-wrap">
                  <table className="conn-procs-table">
                    <thead>
                      <tr>
                        <th>Processor</th>
                        <th>Merchant Connector Id</th>
                        <th>Connector Label</th>
                        <th>Integration status</th>
                        <th>Disabled</th>
                        <th>Payment methods</th>
                      </tr>
                    </thead>
                    <tbody>
                      {connectedRows.map(({ conn, info, name }) => {
                        const cid = connectionId(conn);
                        const integration = connectionIntegration(conn);
                        const tone = integrationTone(integration);
                        const disabled = connectionIsDisabled(conn);
                        return (
                          <tr key={conn.provider}>
                            <td data-label="Processor">
                              <div className="conn-proc">
                                {info?.logo
                                  ? <span className="conn-proc-logo" aria-hidden="true"><img src={info.logo} alt="" /></span>
                                  : <span className="conn-proc-logo conn-proc-logo-fallback" aria-hidden="true">{name.slice(0, 1)}</span>}
                                <span className="conn-proc-name">{name}</span>
                              </div>
                            </td>
                            <td data-label="Merchant Connector Id">
                              {cid ? (
                                <span className="conn-proc-id-wrap">
                                  <span className="conn-proc-id mono" title={cid}>{cid}</span>
                                  <button type="button" className="conn-copy"
                                    title={copiedConn === conn.provider ? "Copied" : "Copy Merchant Connector ID"}
                                    aria-label={`Copy Merchant Connector ID for ${name}`}
                                    onClick={() => void copyConnectorId(conn.provider, cid, name)}>
                                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                                      <rect x="9" y="9" width="11" height="11" rx="2" />
                                      <path d="M5 15V6a2 2 0 0 1 2-2h9" />
                                    </svg>
                                  </button>
                                </span>
                              ) : (
                                <span className="conn-proc-missing" title="The payment engine has not returned a connector id yet.">Pending</span>
                              )}
                            </td>
                            <td data-label="Connector Label">
                              <span title={conn.connectorLabel ? undefined : "Nelabs stores one connector account per provider; no custom label is set."}>
                                {connectionLabel(conn)}
                              </span>
                            </td>
                            <td data-label="Integration status">
                              <span className={`conn-proc-status conn-proc-status-${tone}`}>{integration}</span>
                            </td>
                            <td data-label="Disabled">
                              <span className={`conn-proc-pill ${disabled ? "is-disabled" : "is-enabled"}`}>
                                {disabled ? "DISABLED" : "ENABLED"}
                              </span>
                            </td>
                            <td data-label="Payment methods">
                              <span title={(conn.methods?.length ?? 0) === 0 ? "Payment methods are recorded on the provider connector." : undefined}>
                                {connectionMethods(conn.methods)}
                              </span>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </>
          )}
        </section>
      )}

      {isProcessors && (
        <div className="prov-section-head">
          <h2>Connect a new processor</h2>
          <p>Catalogue of processors this deployment can connect. Each one records permissions before traffic.</p>
          <label className="search-field prov-section-search">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
              <circle cx="11" cy="11" r="7" /><path d="M20 20l-3.5-3.5" />
            </svg>
            <input value={q} onChange={(e) => setQ(e.target.value)}
              placeholder="Search a processor" aria-label="Search processors" type="search" />
          </label>
        </div>
      )}

      {providers.length === 0 ? (
        <p className="empty-note">No provider matches “{q}”.</p>
      ) : (
        <div className="prov-grid">
          {providers.map((p) => {
            const conn = connectionFor(p.id);
            const open = manageFor === p.id;
            return (
              <Fragment key={p.id}>
                <div className={`prov-card ${open ? "prov-card-open" : ""}`}>
                  <div className="prov-top">
                    {p.logo
                      ? <span className="prov-mark prov-logo-wrap" aria-hidden="true"><img className="prov-logo" src={p.logo} alt="" /></span>
                      : <span className="prov-mark" aria-hidden="true">{p.name.slice(0, 1)}</span>}
                    <div className="prov-id">
                      <strong>{p.name}</strong>
                      <span>{p.region} · {p.methods}</span>
                    </div>
                    {p.unavailable
                      ? <span className="tag quiet" title={p.unavailable}>Unavailable</span>
                      : conn ? <span className="tag ok">Connected</span> : <span className="tag quiet">Not connected</span>}
                    {conn && healthFor(p.id) && (
                      <Link className={`tag ${SIGNAL[healthFor(p.id)!.signal]?.cls ?? "quiet"}`}
                        to={`/analytics/provider-health?provider=${encodeURIComponent(p.id)}`}
                        title={SIGNAL[healthFor(p.id)!.signal]?.title ?? "Open provider health"}>
                        {SIGNAL[healthFor(p.id)!.signal]?.label ?? healthFor(p.id)!.signal}
                        {healthFor(p.id)!.successRate !== null && (healthFor(p.id) as { inPaymentPath?: boolean }).inPaymentPath !== false
                          ? ` · ${Math.round(healthFor(p.id)!.successRate! * 100)}%` : ""}
                      </Link>
                    )}
                  </div>
                  <p className="prov-note">{p.note}</p>
                  <div className="prov-actions">
                    {p.unavailable ? (
                      <button type="button" className="btn btn-secondary btn-sm" disabled title={p.unavailable}>
                        Not supported
                      </button>
                    ) : conn ? (
                      <button type="button" className="btn btn-secondary btn-sm"
                        aria-expanded={open}
                        onClick={() => setManageFor(open ? null : p.id)}>
                        {open ? "Close" : "Manage"}
                      </button>
                    ) : (
                      <Link className="btn btn-primary btn-sm"
                        to={p.id === "upi_vpa" ? "/connectors/upi-adapter" : `/connectors/${id.replace(/_/g, "-")}/connect/${encodeURIComponent(p.id)}`}>
                        {p.id === "upi_vpa" ? "Open UPI collections" : "Connect"}
                      </Link>
                    )}
                    <span className="prov-key mono">{p.id}</span>
                  </div>
                </div>

                {/* The panel belongs to the card that was clicked: it used to render at the bottom
                    of the page, so pressing Manage looked like nothing happened. */}
                {open && conn && (
                  <div className="panel prov-manage" role="region" aria-label={`${p.name} connection`}>
                    <div className="panel-head">
                      <div>
                        <h2>{conn.provider}</h2>
                        <p>Connected {conn.connectedAt ? relative(conn.connectedAt) : "—"} · evidence {conn.evidenceRef ?? "—"}</p>
                      </div>
                      <span className={`tag ${conn.status === "active" ? "ok" : "quiet"}`}>{conn.status}</span>
                    </div>
                    <div className="prov-manage-body">
                      <dl className="prov-facts">
                        <div><dt>Methods</dt><dd>{(conn.methods ?? []).join(", ") || "—"}</dd></div>
                        <div><dt>Success rate</dt><dd>{conn.successRate === null ? "—" : `${Math.round(conn.successRate * 100)}%`}</dd></div>
                        <div><dt>Payments</dt><dd>{conn.count ?? "—"}</dd></div>
                      </dl>
                      <div className="prov-manage-actions">
                        <button type="button" className="btn btn-secondary btn-sm" disabled={busy} onClick={() => disconnect(conn.provider)}>
                          Disconnect
                        </button>
                        <Link className="btn btn-secondary btn-sm" to="/verification">Verification queue</Link>
                        <button type="button" className="btn btn-ghost btn-sm" onClick={() => setManageFor(null)}>Close</button>
                      </div>
                      <p className="hint" style={{ margin: 0 }}>
                        Disconnecting stops new routing to this connector. Payments already recorded keep their history,
                        and the audit trail keeps the decision.
                      </p>
                    </div>
                  </div>
                )}
              </Fragment>
            );
          })}
        </div>
      )}

      {note && (
        <div className={`banner ${note.kind === "ok" ? "banner-info" : "banner-error"}`} role="status" style={{ marginTop: 14 }}>
          <div>{note.text}</div>
        </div>
      )}

      {health.data && (
        <p className="hint" style={{ marginTop: 14 }}>
          Health is derived from your own payments over 7 days: {health.data.note}
        </p>
      )}
      {meta?.source === "demo" && (
        <p className="hint" style={{ marginTop: 14 }}>
          Demo catalogue: Connect opens the permission form, but nothing is sent to a provider.
        </p>
      )}
    </div>
  );
}
