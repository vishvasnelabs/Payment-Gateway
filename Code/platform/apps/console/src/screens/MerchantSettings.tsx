import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { getJson, type Meta } from "../api.js";
import { LoadingState, ErrorState, timestamp } from "../components.js";

/**
 * Merchant — the account's own record.
 *
 * One page for one object. It used to be two: "Merchant profile" and "Workspace settings" wrote the
 * same `name` through the same endpoint under two labels, so a merchant could not tell which page owned
 * what. The name is edited here and nowhere else.
 *
 * The rest of the page states the boundaries: what Nelabs stores, and what it deliberately does not.
 * Drawing an empty input for a legal entity would read as "your details are blank" rather than "this
 * product does not hold them", which is the more damaging of the two.
 */

interface Merchant { id: string; name: string; status: string; createdAt?: string }
interface Payload { source?: "live" | "demo"; merchant?: Merchant; note?: string }
interface DomainsPayload { source?: "live" | "demo"; data?: string[] }

/** Mirrors the platform's host-only rule so the form cannot submit something the API will refuse. */
const HOST_RULE = /^[a-z0-9]([a-z0-9.-]*[a-z0-9])?(:[0-9]{1,5})?$/;
const MAX_RETURN_DOMAINS = 20;

export function MerchantIdentity({ meta }: { meta: Meta | null }) {
  const [data, setData] = useState<Payload | null>(null);
  const [state, setState] = useState<"loading" | "ready" | "error">("loading");
  const [error, setError] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [domains, setDomains] = useState<string[]>([]);
  const [savedDomains, setSavedDomains] = useState<string[]>([]);
  const [domainsState, setDomainsState] = useState<"loading" | "ready" | "error">("loading");
  const [domainsError, setDomainsError] = useState<string | null>(null);
  const [domainInput, setDomainInput] = useState("");
  const [domainBusy, setDomainBusy] = useState(false);
  const [domainNote, setDomainNote] = useState<{ kind: "ok" | "error"; text: string } | null>(null);

  async function load() {
    setState("loading");
    try {
      const body = await getJson<Payload>("/api/settings/merchant");
      setData(body);
      setName(body.merchant?.name ?? "");
      setState("ready");
    } catch (e) {
      setError((e as Error).message);
      setState("error");
    }
  }

  async function loadDomains() {
    setDomainsState("loading");
    try {
      const body = await getJson<DomainsPayload>("/api/settings/redirect-domains");
      const list = Array.isArray(body.data) ? body.data : [];
      setDomains(list);
      setSavedDomains(list);
      setDomainsState("ready");
    } catch (e) {
      setDomainsError((e as Error).message);
      setDomainsState("error");
    }
  }

  useEffect(() => { void load(); void loadDomains(); }, []);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    const trimmed = name.trim();
    if (trimmed.length < 2) { setNote("A name needs at least two characters."); return; }
    setBusy(true); setNote(null);
    try {
      const body = await getJson<Payload>("/api/settings/merchant", { method: "PATCH", body: JSON.stringify({ name: trimmed }) });
      if (body.merchant) setData((d) => ({ ...d, merchant: body.merchant }));
      // The environment is a property of this console, not of the response.
      setNote(body.source === "demo" || meta?.source === "demo"
        ? "Name saved for this sandbox session; it resets when the console restarts."
        : "Name saved. The audit trail records the change.");
    } catch (err) {
      setNote((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  if (state === "loading") return <div className="panel"><LoadingState rows={3} label="Reading the merchant record…" /></div>;
  if (state === "error") {
    return <ErrorState title="We could not read the merchant record" message={error ?? "unknown error"} onRetry={() => void load()} />;
  }

  const m = data?.merchant;
  const dirty = m ? name.trim() !== m.name : false;
  const domainsDirty = domains.length !== savedDomains.length || domains.some((d, i) => d !== savedDomains[i]);

  function addDomain() {
    const host = domainInput.trim().toLowerCase();
    if (!host) return;
    if (!HOST_RULE.test(host) || host.includes("..") || host.startsWith(".")) {
      setDomainNote({ kind: "error", text: "Enter a plain hostname only — no scheme, path or wildcard. Example: shop.example.com" });
      return;
    }
    if (domains.includes(host)) {
      setDomainNote({ kind: "error", text: `${host} is already in the list.` });
      return;
    }
    if (domains.length >= MAX_RETURN_DOMAINS) {
      setDomainNote({ kind: "error", text: `At most ${MAX_RETURN_DOMAINS} return domains can be saved.` });
      return;
    }
    setDomains((current) => [...current, host]);
    setDomainInput("");
    setDomainNote(null);
  }

  async function saveDomains(e: React.FormEvent) {
    e.preventDefault();
    setDomainBusy(true);
    setDomainNote(null);
    try {
      const body = await getJson<DomainsPayload>("/api/settings/redirect-domains", {
        method: "PUT",
        body: JSON.stringify({ domains }),
      });
      const next = Array.isArray(body.data) ? body.data : domains;
      setDomains(next);
      setSavedDomains(next);
      setDomainNote({
        kind: "ok",
        text: body.source === "demo" || meta?.source === "demo"
          ? "Return domains saved for this sandbox; they persist locally across console restarts."
          : "Return domains saved. The audit trail records the change.",
      });
    } catch (err) {
      setDomainNote({ kind: "error", text: (err as Error).message });
    } finally {
      setDomainBusy(false);
    }
  }

  return (
    <div>
      <section className="panel" style={{ marginBottom: 16 }}>
        <div className="panel-head">
          <h2>Identity</h2>
          <span className={`tag ${m?.status === "active" ? "ok" : "quiet"}`}>{m?.status ?? "unknown"}</span>
        </div>
        <dl className="defs" style={{ padding: "4px 16px 12px" }}>
          <div><dt>Merchant ID</dt><dd className="mono">{m?.id ?? "—"}</dd></div>
          <div><dt>Created</dt><dd>{m?.createdAt ? timestamp(m.createdAt) : "—"}</dd></div>
          <div><dt>Mode</dt><dd>{meta?.source === "live" ? "Live — real money" : "Sandbox — simulated"}</dd></div>
          <div><dt>Payments accepted</dt><dd>{meta?.acceptingPayments === true ? "Yes" : "No — no provider permission is in force"}</dd></div>
        </dl>
        <p className="hint" style={{ margin: "0 16px 16px" }}>
          The id is the tenant: keys, payments and permissions are scoped to it, so it never changes. The
          mode is a deployment setting, not a switch — moving to live is a deliberate change made with your
          providers.
        </p>
      </section>

      <section className="panel" style={{ marginBottom: 16 }}>
        <div className="panel-head"><h2>Display name</h2></div>
        <form onSubmit={save} style={{ padding: "4px 16px 16px", display: "grid", gap: 12, maxWidth: 560 }}>
          <label className="field">
            <span>Shown in this console</span>
            <input className="input" value={name} maxLength={80} onChange={(e) => setName(e.target.value)} aria-label="Display name" />
            <span className="hint">Two characters minimum. This is the only name Nelabs holds.</span>
          </label>
          <div className="row" style={{ alignItems: "center" }}>
            <button className="btn btn-primary" type="submit" disabled={busy || !dirty}>
              {busy ? "Saving…" : "Save name"}
            </button>
            {dirty && !busy && (
              <button className="btn btn-secondary" type="button" onClick={() => setName(m?.name ?? "")}>Discard</button>
            )}
            {!dirty && !busy && !note && <span className="hint" style={{ margin: 0 }}>Saved.</span>}
          </div>
          {note && (
            <p className="hint" role={/saved/i.test(note) ? "status" : "alert"} style={{ margin: 0 }}>{note}</p>
          )}
        </form>
      </section>

      <section className="panel return-domains-panel" id="return-domains" style={{ marginBottom: 16, scrollMarginTop: 20 }}>
        <div className="panel-head">
          <div>
            <h2>Return domains</h2>
            <p>Hosts customers may be returned to after a hosted checkout.</p>
          </div>
          <span className="caption">
            {domainsState === "loading" ? "reading…" : domainsState === "error" ? "unavailable" : meta?.source === "live" ? "live allowlist" : "sandbox allowlist"}
          </span>
        </div>
        <div className="return-domains-body">
          {domainsState === "loading" && <LoadingState rows={2} label="Reading return domains…" />}
          {domainsState === "error" && (
            <ErrorState
              title="We could not read the return domains"
              message={domainsError ?? "unknown error"}
              onRetry={() => void loadDomains()}
            />
          )}
          {domainsState === "ready" && (
            <form onSubmit={saveDomains} className="domains-form">
              {domains.length === 0 ? (
                <p className="hint" style={{ margin: 0 }}>
                  No return domains configured. Hosted checkout redirects are refused when no domain is allowlisted.
                </p>
              ) : (
                <ul className="domain-chip-list" aria-label="Configured return domains">
                  {domains.map((host) => (
                    <li key={host} className="domain-chip">
                      <span>{host}</span>
                      <button
                        type="button"
                        className="domain-chip-remove"
                        aria-label={`Remove ${host}`}
                        onClick={() => { setDomains((current) => current.filter((h) => h !== host)); setDomainNote(null); }}
                      >×</button>
                    </li>
                  ))}
                </ul>
              )}
              <div className="domain-add-row">
                <label className="field domain-input-field">
                  <span>Add a host</span>
                  <input
                    className="input"
                    value={domainInput}
                    maxLength={255}
                    placeholder="shop.example.com"
                    aria-label="Return domain"
                    onChange={(e) => setDomainInput(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") { e.preventDefault(); addDomain(); }
                    }}
                  />
                </label>
                <button type="button" className="btn btn-secondary" onClick={addDomain} disabled={!domainInput.trim()}>
                  Add domain
                </button>
              </div>
              <p className="hint" style={{ margin: 0 }}>
                Plain hostnames only — no scheme, path or wildcard. Up to {MAX_RETURN_DOMAINS} hosts. Enter adds a host to this list; save to apply.
              </p>
              <div className="row" style={{ alignItems: "center" }}>
                <button className="btn btn-primary" type="submit" disabled={domainBusy || !domainsDirty}>
                  {domainBusy ? "Saving…" : "Save return domains"}
                </button>
                {domainsDirty && !domainBusy && (
                  <button
                    className="btn btn-secondary"
                    type="button"
                    onClick={() => { setDomains(savedDomains); setDomainInput(""); setDomainNote(null); }}
                  >Discard</button>
                )}
              </div>
              {domainNote && (
                <p className="hint" role={domainNote.kind === "ok" ? "status" : "alert"} style={{ margin: 0 }}>
                  {domainNote.text}
                </p>
              )}
              {meta?.source !== "live" && (
                <p className="hint" style={{ margin: 0 }}>
                  Sandbox return domains persist locally across console restarts.
                </p>
              )}
            </form>
          )}
        </div>
      </section>

    </div>
  );
}
