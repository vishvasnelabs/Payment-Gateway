import { useState } from "react";
import { useCan } from "../auth.js";
import { useApi, getJson, type Meta } from "../api.js";
import { LoadingState, ErrorState, EmptyState, timestamp, relative, PageHead } from "../components.js";
import { DeveloperTabs } from "../components/DeveloperTabs.js";

interface KeyRow {
  id: string; label: string; role: string; prefix: string;
  createdAt?: string; lastUsedAt?: string | null; revokedAt?: string;
}

/**
 * Developer keys are for connecting a website. The raw platform role stays operator so backend
 * permissions do not change; the UI shows one clear purpose: Website checkout.
 */
const WEBSITE_CHECKOUT = {
  role: "operator", name: "Website checkout", bestFor: "Your website backend",
  can: ["Create payments", "Read payments", "Verify payments", "Issue refunds"],
  caveat: "Cannot change routing, providers, keys or team.",
};

function purposeForRole(role: string) {
  if (role === WEBSITE_CHECKOUT.role) return WEBSITE_CHECKOUT;
  if (role === "viewer") return { name: "Reports & accounting", bestFor: "Read-only reports" };
  if (role === "admin") return { name: "Workspace operations", bestFor: "Internal admin tools" };
  return undefined;
}

export function Keys({ meta }: { meta: Meta | null }) {
  const canManage = useCan("key:manage");
  const res = useApi<{ keys: KeyRow[] }>("/api/keys", { isEmpty: (d) => d.keys.length === 0 });
  const [note, setNote] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [revealed, setRevealed] = useState<string | null>(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [label, setLabel] = useState("");
  const [copied, setCopied] = useState(false);

  function openCreate() {
    setLabel("");
    setRevealed(null);
    setCopied(false);
    setNote(null);
    setCreateOpen(true);
  }

  function closeCreate() {
    setCreateOpen(false);
    setRevealed(null);
    setCopied(false);
    setLabel("");
  }

  async function create(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!label.trim() || busy) return;
    setBusy(true); setNote(null); setRevealed(null); setCopied(false);
    try {
      const body = await getJson<{ key: { label: string; key: string } }>("/api/keys", {
        method: "POST",
        body: JSON.stringify({ label: label.trim(), role: WEBSITE_CHECKOUT.role }),
      });
      // Shown once, because that is the only time it exists.
      setRevealed(body.key.key);
      res.reload();
    } catch (err) {
      setNote((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function copyKey() {
    if (!revealed) return;
    try {
      await navigator.clipboard.writeText(revealed);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  }

  async function revoke(id: string) {
    setNote(null);
    try {
      await getJson(`/api/keys/${encodeURIComponent(id)}`, { method: "DELETE" });
      setNote("Key revoked.");
      res.reload();
    } catch (err) {
      setNote((err as Error).message);
    }
  }

  if (res.state === "loading") return <div className="card"><LoadingState rows={4} label="Loading API keys…" /></div>;
  if (res.state === "error") return <ErrorState title="We could not load API keys" message={res.error ?? "unknown error"} onRetry={res.reload} />;

  const keys = res.data?.keys ?? [];

  return (
    <div>
      <PageHead>
        <button type="button" className="btn btn-primary" onClick={openCreate} disabled={!canManage}
          title={!canManage ? "Your role cannot create keys (needs key:manage)." : undefined}>
          Create API key
        </button>
      </PageHead>
      <DeveloperTabs />

      <div className="dev-info-strip" role="note">
        <span className="dev-info-dot" aria-hidden="true">i</span>
        <div>
          <strong>One key for your website backend.</strong> Keep it in server environment variables — never in browser
          code. The full key is shown once and stored hashed.
        </div>
      </div>

      {note && <div className="banner banner-info" role="status" style={{ marginBottom: "var(--space-3)" }}>{note}</div>}

      <section className="dev-panel" aria-label="API keys">
        <div className="dev-panel-head">
          <div>
            <h2>Your API keys</h2>
            <p>Create one key per server integration so each can be revoked separately.</p>
          </div>
          <span className="hint">{keys.length === 1 ? "1 key" : `${keys.length} keys`}</span>
        </div>

        {keys.length === 0 ? (
          <div className="dev-empty">
            <EmptyState title="No API keys" body="Create a key for your website backend. It will be shown once and cannot be retrieved later." />
          </div>
        ) : (
          <div className="table-wrap dev-key-table-wrap" style={{ border: "none" }}>
            <table className="dev-key-table">
              <thead>
                <tr>
                  <th>Name</th>
                  <th>Purpose</th>
                  <th>Key prefix</th>
                  <th>Status</th>
                  <th>Created</th>
                  <th>Last used</th>
                  <th><span className="sr-only">Actions</span></th>
                </tr>
              </thead>
              <tbody>
                {keys.map((k) => {
                  const p = purposeForRole(k.role);
                  return (
                    <tr key={k.id}>
                      <td><span className="dev-key-name">{k.label}</span></td>
                      <td>
                        <span className="dev-key-purpose">
                          <span className="dev-purpose-dot" aria-hidden="true" />
                          <span>{p?.name ?? k.role}</span>
                        </span>
                        {p && <div className="dev-purpose-note">{p.bestFor}</div>}
                      </td>
                      <td className="mono">{k.prefix}…</td>
                      <td>
                        {k.revokedAt
                          ? <span className="tag quiet" title={timestamp(k.revokedAt)}>
                              Revoked {relative(k.revokedAt).replace("0s ago", "just now")}
                            </span>
                          : <span className="tag ok">Active</span>}
                      </td>
                      <td>{k.createdAt ? timestamp(k.createdAt) : "—"}</td>
                      <td>{k.lastUsedAt ? relative(k.lastUsedAt) : "never"}</td>
                      <td style={{ textAlign: "right" }}>
                        {k.revokedAt
                          ? <span className="hint">—</span>
                          : <button className="btn btn-secondary btn-sm" disabled={!canManage}
                              title={!canManage ? "Your role cannot revoke keys (needs key:manage)." : undefined}
                              onClick={() => revoke(k.id)}>Revoke</button>}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        {!canManage && (
          <p className="hint" style={{ marginTop: 12 }}>
            Your role can see keys but cannot create or revoke them.
          </p>
        )}
      </section>

      {createOpen && (
        <div className="dev-modal-backdrop" onClick={(e) => { if (e.target === e.currentTarget) closeCreate(); }}>
          <div className="dev-modal" role="dialog" aria-modal="true" aria-labelledby="create-key-title">
            <div className="dev-modal-head">
              <div>
                <h2 id="create-key-title">{revealed ? "Your new API key" : "Create API key"}</h2>
                <p>{revealed
                  ? "Copy this key now. It is stored hashed and cannot be shown again."
                  : "This server key is for your website checkout."}</p>
              </div>
              <button type="button" className="dev-modal-close" aria-label="Close" onClick={closeCreate}>×</button>
            </div>

            {revealed ? (
              <>
                <div className="dev-secret-box">
                  <strong>Copy this key now — it will not be shown again</strong>
                  <div className="dev-secret-value">
                    <code>{revealed}</code>
                    <button type="button" className="btn btn-secondary btn-sm" onClick={() => void copyKey()}>
                      {copied ? "Copied" : "Copy"}
                    </button>
                  </div>
                </div>
                <p className="dev-inline-note">Store it in your server environment, for example as <span className="mono">NELABS_API_KEY</span>. Never put it in browser JavaScript.</p>
                <div className="dev-modal-actions">
                  <button type="button" className="btn btn-primary" onClick={closeCreate}>Done</button>
                </div>
              </>
            ) : (
              <form onSubmit={create}>
                {note && <div className="banner banner-error" role="alert" style={{ marginBottom: 12 }}>{note}</div>}
                <div className="dev-form-row">
                  <label htmlFor="key-label">Key name</label>
                  <input id="key-label" value={label} onChange={(e) => setLabel(e.target.value)}
                    placeholder="Website checkout server" required autoFocus />
                </div>
                <div className="dev-form-row">
                  <label>Key purpose</label>
                  <div className="dev-purpose-card is-selected">
                    <span className="dev-purpose-head">
                      <strong>{WEBSITE_CHECKOUT.name}</strong>
                      <span className="dev-purpose-check is-on" aria-hidden="true">✓</span>
                    </span>
                    <span className="dev-purpose-badge" style={{ alignSelf: "flex-start" }}>Recommended</span>
                    <span className="dev-purpose-best">For: {WEBSITE_CHECKOUT.bestFor}</span>
                    <ul>{WEBSITE_CHECKOUT.can.map((c) => <li key={c}>{c}</li>)}</ul>
                    <p className="dev-purpose-caveat">{WEBSITE_CHECKOUT.caveat}</p>
                  </div>
                </div>
                <div className="dev-modal-actions">
                  <button type="button" className="btn btn-secondary" onClick={closeCreate} disabled={busy}>Cancel</button>
                  <button type="submit" className="btn btn-primary" disabled={busy || !label.trim() || !canManage}>
                    {busy ? "Creating…" : "Create key"}
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
