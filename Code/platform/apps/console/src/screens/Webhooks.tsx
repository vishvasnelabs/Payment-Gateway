import { useState } from "react";
import { Link } from "react-router-dom";
import { useApi, getJson, type Meta } from "../api.js";
import { LoadingState, ErrorState, timestamp, relative, countOf, PageHead } from "../components.js";
import { DeveloperTabs } from "../components/DeveloperTabs.js";

interface Endpoint { id: string; url: string; active: boolean; createdAt?: string }
interface Delivery {
  id: string; endpointId: string; eventType: string; paymentId?: string;
  status: string; state?: string; attempts: number; lastAttemptAt?: string; responseCode?: number | null;
  lastError?: string | null; replayedFrom?: string;
  /** Per-merchant order, sent as x-nelabs-sequence. Absent on deliveries written before it existed. */
  eventSequence?: number;
}

/** Browser-side HMAC verification helper. The secret stays in this browser and is never sent. */
async function verifyWebhookSignature(secret: string, header: string, body: string): Promise<{ ok: boolean; reason: string }> {
  const parts = Object.fromEntries(header.split(",").map((p) => p.trim().split("=") as [string, string]));
  const ts = Number(parts.t);
  if (!Number.isFinite(ts) || ts <= 0) return { ok: false, reason: "Signature header must include t=<unix seconds>." };
  const age = Math.abs(Math.floor(Date.now() / 1000) - ts);
  if (age > 300) return { ok: false, reason: `Timestamp is ${age}s old; accepted tolerance is 300s.` };
  const given = (parts.v1 ?? "").toLowerCase();
  if (!/^[0-9a-f]{64}$/.test(given)) return { ok: false, reason: "Signature header must include a 64-character hex v1." };
  if (!secret) return { ok: false, reason: "Enter the endpoint signing secret." };
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const mac = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(`${ts}.${body}`));
  const expected = [...new Uint8Array(mac)].map((b) => b.toString(16).padStart(2, "0")).join("");
  let diff = 0;
  for (let i = 0; i < 64; i++) diff |= given.charCodeAt(i) ^ expected.charCodeAt(i);
  return diff === 0
    ? { ok: true, reason: "Signature matches: HMAC-SHA256 of `${timestamp}.${raw body}` using your signing secret." }
    : { ok: false, reason: "Signature does not match. Check the exact raw request body, the endpoint secret and the t= timestamp." };
}

const DELIVERY_TONE: Record<string, { bg: string; fg: string }> = {
  delivered: { bg: "var(--colour-success-tint)", fg: "var(--colour-success)" },
  pending: { bg: "var(--colour-info-tint)", fg: "var(--colour-info)" },
  failed: { bg: "var(--colour-surface)", fg: "var(--colour-danger)" },
};

export function Webhooks({ meta }: { meta: Meta | null }) {
  const res = useApi<{ endpoints: Endpoint[]; deliveries: Delivery[] }>("/api/webhooks", {
    isEmpty: (d) => d.endpoints.length === 0 && d.deliveries.length === 0,
  });
  const [note, setNote] = useState<string | null>(null);
  const [url, setUrl] = useState("");
  const [secret, setSecret] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const [testEndpointId, setTestEndpointId] = useState("");
  const [testBusy, setTestBusy] = useState(false);
  const [testResult, setTestResult] = useState<{ note?: string; results: Array<{ endpoint_id: string; url: string; status: string; response_code: number | null; last_error: string | null; delivery_id: string }> } | null>(null);
  const [testError, setTestError] = useState<string | null>(null);
  const [sigSecret, setSigSecret] = useState("");
  const [sigHeader, setSigHeader] = useState("");
  const [sigBody, setSigBody] = useState("");
  const [sigResult, setSigResult] = useState<{ ok: boolean; reason: string } | null>(null);
  const [sigBusy, setSigBusy] = useState(false);

  /** Register an endpoint. The signing secret is shown once, because it exists once. */
  async function register(e: React.FormEvent) {
    e.preventDefault();
    if (busy || !url.trim()) return;
    setBusy(true); setNote(null); setSecret(null); setCopied(false);
    try {
      const body = await getJson<{ endpoint?: { secret?: string }; secret?: string }>("/api/webhooks/endpoints", {
        method: "POST",
        body: JSON.stringify({ url: url.trim() }),
      });
      setSecret(body.endpoint?.secret ?? body.secret ?? null);
      setNote("Endpoint registered. Copy the signing secret now — it is not shown again.");
      setUrl("");
      res.reload();
    } catch (err) {
      setNote((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function replay(id: string) {
    setNote(null);
    try {
      await getJson(`/api/webhooks/deliveries/${encodeURIComponent(id)}/replay`, { method: "POST" });
      setNote("Replay queued. The delivery appears again as a new attempt.");
      res.reload();
    } catch (e) {
      setNote((e as Error).message);
    }
  }

  async function sendTest() {
    if (testBusy) return;
    setTestBusy(true); setTestError(null); setTestResult(null);
    try {
      const body = await getJson<{ note?: string; results: Array<{ endpoint_id: string; url: string; status: string; response_code: number | null; last_error: string | null; delivery_id: string }> }>(
        "/api/webhooks/test",
        { method: "POST", body: JSON.stringify({ endpoint_id: testEndpointId || undefined }) },
      );
      setTestResult(body);
      res.reload();
    } catch (e) {
      setTestError(e instanceof Error ? e.message : "The test event could not be sent.");
    } finally {
      setTestBusy(false);
    }
  }

  async function replayAllFailed() {
    if (busy) return;
    const failedRows = (res.data?.deliveries ?? []).filter((d) => d.status === "failed");
    if (failedRows.length === 0) return;
    setBusy(true); setNote(null);
    try {
      for (const d of failedRows) {
        await getJson(`/api/webhooks/deliveries/${encodeURIComponent(d.id)}/replay`, { method: "POST" });
      }
      setNote(`${failedRows.length} dead-letter deliver${failedRows.length === 1 ? "y was" : "ies were"} queued as new attempts.`);
      res.reload();
    } catch (e) {
      setNote((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function verifySig(e: React.FormEvent) {
    e.preventDefault();
    setSigBusy(true);
    try {
      setSigResult(await verifyWebhookSignature(sigSecret, sigHeader, sigBody));
    } catch {
      setSigResult({ ok: false, reason: "Verification failed in this browser (WebCrypto unavailable)." });
    } finally {
      setSigBusy(false);
    }
  }

  async function copySecret() {
    if (!secret) return;
    try {
      await navigator.clipboard.writeText(secret);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  }

  if (res.state === "loading") return <div className="card"><LoadingState rows={6} label="Loading webhooks…" /></div>;
  if (res.state === "error") return <ErrorState title="We could not load webhooks" message={res.error ?? "unknown error"} onRetry={res.reload} />;

  const endpoints = res.data?.endpoints ?? [];
  const deliveries = res.data?.deliveries ?? [];
  const failed = deliveries.filter((d) => d.status === "failed").length;

  return (
    <div>
      <PageHead />
      <DeveloperTabs />

      <div className="dev-info-strip" role="note">
        <span className="dev-info-dot" aria-hidden="true">i</span>
        <div>
          <strong>Send payment updates to your website.</strong> Register an HTTPS endpoint, save its signing secret on
          your server, then send a test event. Failed deliveries retry automatically and can be replayed.
        </div>
      </div>

      <details className="dev-panel dev-more" style={{ marginBottom: "var(--space-3)" }}>
        <summary><strong>How webhook setup works</strong></summary>
        <ol className="dev-process-grid" style={{ marginTop: 12 }}>
          <li><span>1</span><strong>Register your URL</strong><p>Add an HTTPS endpoint that accepts POST requests.</p></li>
          <li><span>2</span><strong>Save the secret</strong><p>Copy the signing secret once into your server environment.</p></li>
          <li><span>3</span><strong>Verify events</strong><p>Validate the signature, then update the order.</p></li>
          <li><span>4</span><strong>Replay failures</strong><p>Fix the endpoint, then resend failed deliveries here.</p></li>
        </ol>
      </details>

      {note && <div className="banner banner-info" role="status" style={{ marginBottom: "var(--space-3)" }}>{note}</div>}

      {secret && (
        <div className="banner banner-warn" role="alert" style={{ marginBottom: "var(--space-3)" }}>
          <div>
            <strong>Copy this signing secret now.</strong> It is stored hashed and cannot be shown again.
            <div className="dev-secret-value" style={{ marginTop: 6 }}>
              <span className="mono" style={{ wordBreak: "break-all" }}>{secret}</span>
              <button type="button" className="btn btn-secondary btn-sm" onClick={() => void copySecret()}>
                {copied ? "Copied" : "Copy secret"}
              </button>
            </div>
          </div>
        </div>
      )}

      <section className="dev-panel" aria-label="Register webhook endpoint">
        <div className="dev-panel-head">
          <div>
            <h2>Register an endpoint</h2>
            <p>Where Nelabs sends signed payment events. Use an HTTPS URL; failed deliveries retry, then dead-letter after eight attempts.</p>
          </div>
        </div>
        <form className="inline-form" onSubmit={register}>
          <div style={{ flex: "1 1 320px", minWidth: 0 }}>
            <label htmlFor="wh-url">Endpoint URL</label>
            <input id="wh-url" value={url} onChange={(e) => setUrl(e.target.value)}
              placeholder="https://merchant.example/webhooks/payments" style={{ width: "100%" }} />
          </div>
          <button className="btn btn-primary" type="submit" disabled={busy || !url.trim()}
            style={{ alignSelf: "flex-end" }}>
            {busy ? "Registering…" : "Register endpoint"}
          </button>
        </form>
      </section>

      <section className="dev-panel" aria-label="Webhook endpoints">
        <div className="dev-panel-head">
          <div>
            <h2>Endpoints</h2>
            <p>Where Nelabs sends signed payment events for this workspace.</p>
          </div>
          <span className="hint">{endpoints.length === 1 ? "1 endpoint" : `${endpoints.length} endpoints`}</span>
        </div>
        {endpoints.length === 0 ? (
          <div className="dev-empty">
            <p style={{ margin: 0 }}>No endpoints registered.</p>
          </div>
        ) : (
          <div className="table-wrap" style={{ border: "none" }}>
            <table className="dev-key-table">
              <thead><tr><th>URL</th><th>Status</th><th>Added</th></tr></thead>
              <tbody>
                {endpoints.map((e) => (
                  <tr key={e.id}>
                    <td className="mono" style={{ wordBreak: "break-all" }}>{e.url}</td>
                    <td><span className="pill" style={{
                      background: e.active ? "var(--colour-success-tint)" : "var(--colour-surface-raised)",
                      color: e.active ? "var(--colour-success)" : "var(--colour-muted)",
                    }}>{e.active ? "active" : "paused"}</span></td>
                    <td>{e.createdAt ? timestamp(e.createdAt) : "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="dev-panel" aria-label="Send webhook test event">
        <div className="dev-panel-head">
          <div>
            <h2>Send a test event</h2>
            <p>Check that your endpoint is reachable and verify the signature. A test event never creates or changes a payment.</p>
            <details className="dev-more" style={{ marginTop: 6 }}>
              <summary>Payload details</summary>
              <p className="hint" style={{ margin: "6px 0 0" }}>
                The signed payload is marked <span className="mono">test: true</span> and{" "}
                <span className="mono">livemode: false</span>, and reports the endpoint&apos;s immediate HTTP response.
              </p>
            </details>
          </div>
        </div>
        {meta?.source !== "live" ? (
          <p className="hint" style={{ margin: 0 }}>Test events are sent over HTTPS from the platform and are available in Live mode only.</p>
        ) : endpoints.length === 0 ? (
          <p className="hint" style={{ margin: 0 }}>Register an active HTTPS endpoint first, then send a test event.</p>
        ) : (
          <div className="inline-form" style={{ alignItems: "flex-end", flexWrap: "wrap" }}>
            <div style={{ flex: "1 1 300px", minWidth: 0 }}>
              <label htmlFor="wh-test-endpoint">Endpoint</label>
              <select id="wh-test-endpoint" value={testEndpointId || (endpoints.find((e) => e.active)?.id ?? "")}
                onChange={(e) => setTestEndpointId(e.target.value)} style={{ width: "100%" }}>
                <option value="">All active endpoints</option>
                {endpoints.map((e) => <option key={e.id} value={e.id}>{e.url}{e.active ? "" : " (paused)"}</option>)}
              </select>
            </div>
            <button type="button" className="btn btn-primary" onClick={() => void sendTest()} disabled={testBusy}
              style={{ alignSelf: "flex-end" }}>
              {testBusy ? "Sending test…" : "Send test event"}
            </button>
          </div>
        )}
        {testError && <p className="hint" role="alert" style={{ color: "var(--colour-danger)", marginBottom: 0 }}>{testError}</p>}
        {testResult && (
          <div role="status" style={{ marginTop: 10 }}>
            <p className="hint" style={{ marginTop: 0 }}>{testResult.note}</p>
            <div className="table-wrap" style={{ border: "none" }}>
              <table className="dev-key-table">
                <thead><tr><th>Endpoint</th><th>Status</th><th className="num">HTTP</th><th>Result</th><th>Delivery</th></tr></thead>
                <tbody>
                  {testResult.results.map((r) => (
                    <tr key={r.delivery_id}>
                      <td className="mono" style={{ wordBreak: "break-all" }}>{r.url}</td>
                      <td><span className="pill" style={{ background: DELIVERY_TONE[r.status]?.bg, color: DELIVERY_TONE[r.status]?.fg }}>{r.status}</span></td>
                      <td className="num">{r.response_code ?? "—"}</td>
                      <td>{r.last_error ?? (r.status === "delivered" ? "2xx received" : r.status)}</td>
                      <td className="mono">{r.delivery_id}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </section>

      <section className="dev-panel" aria-label="Verify webhook signature">
        <div className="dev-panel-head">
          <div>
            <h2>Verify a webhook signature</h2>
            <p>Paste the signature header and raw request body to check it in your browser. The secret stays local.</p>
          </div>
        </div>
        <form onSubmit={(e) => { void verifySig(e); }} style={{ display: "grid", gap: 10 }}>
          <div className="inline-form" style={{ flexWrap: "wrap" }}>
            <div style={{ flex: "1 1 240px" }}>
              <label htmlFor="wh-sig-secret">Signing secret</label>
              <input id="wh-sig-secret" type="password" autoComplete="off" value={sigSecret}
                onChange={(e) => setSigSecret(e.target.value)} placeholder="whsec_…" style={{ width: "100%" }} />
            </div>
            <div style={{ flex: "1 1 320px" }}>
              <label htmlFor="wh-sig-header">x-nelabs-signature header</label>
              <input id="wh-sig-header" value={sigHeader} onChange={(e) => setSigHeader(e.target.value)}
                placeholder="t=1766…,v1=…" style={{ width: "100%" }} />
            </div>
          </div>
          <div>
            <label htmlFor="wh-sig-body">Raw request body</label>
            <textarea id="wh-sig-body" value={sigBody} onChange={(e) => setSigBody(e.target.value)}
              rows={4} placeholder='{"id":"evt_…","type":"payment.succeeded",…}' style={{ width: "100%", fontFamily: "var(--font-mono)", fontSize: 12 }} />
          </div>
          <div className="row">
            <button type="submit" className="btn btn-secondary" disabled={sigBusy || !sigSecret || !sigHeader || !sigBody}>
              {sigBusy ? "Checking…" : "Verify signature"}
            </button>
            <span className="hint">Tolerance: 300 seconds between the t= timestamp and now.</span>
          </div>
        </form>
        {sigResult && (
          <p className="hint" role="status" style={{ color: sigResult.ok ? "var(--colour-success)" : "var(--colour-danger)", marginBottom: 0 }}>
            <strong>{sigResult.ok ? "Valid signature." : "Invalid signature."}</strong> {sigResult.reason}
          </p>
        )}
        <details style={{ marginTop: 10 }}>
          <summary className="hint">Node.js server verification example</summary>
          <pre className="dev-code-block" style={{ marginTop: 6 }}>{`const crypto = require("node:crypto");
const [tPart, vPart] = req.headers["x-nelabs-signature"].split(",");
const ts = Number(tPart.split("=")[1]);
if (Math.abs(Math.floor(Date.now() / 1000) - ts) > 300) return res.status(400).end();
const expected = crypto
  .createHmac("sha256", process.env.NELABS_WEBHOOK_SECRET)
  .update(\`\${ts}.\${rawBody}\`)
  .digest("hex");
const ok = crypto.timingSafeEqual(Buffer.from(expected), Buffer.from(vPart.split("=")[1]));
if (!ok) return res.status(400).end();`}</pre>
        </details>
      </section>

      <section className="dev-panel" aria-label="Recent webhook deliveries">
        <div className="dev-panel-head">
          <div>
            <h2>Recent deliveries</h2>
            <p>Delivery attempts to your endpoints. Failed deliveries can be replayed after you fix the endpoint.</p>
          </div>
          <span className="hint">
            {countOf(deliveries.length)} shown{failed > 0 ? ` · ${countOf(failed)} dead-lettered` : ""}
          </span>
          {failed > 0 && (
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => void replayAllFailed()} disabled={busy}>
              Retry all dead-lettered
            </button>
          )}
        </div>

        {deliveries.length === 0 ? (
          <div className="dev-empty">
            <p style={{ margin: 0 }}>No deliveries yet. Events appear after a payment changes state or you send a test event.</p>
          </div>
        ) : (
          <div className="table-wrap" style={{ border: "none" }}>
            <table className="dev-key-table">
              <thead>
                <tr><th className="num" title="Per-merchant sequence sent as x-nelabs-sequence">Order</th><th>Event</th><th>Payment</th><th>Status</th><th className="num">Attempts</th><th className="num">Response</th><th>Last attempt</th><th /></tr>
              </thead>
              <tbody>
                {deliveries.map((d) => (
                  <tr key={d.id}>
                    <td className="num mono">{d.eventSequence ? `#${d.eventSequence}` : "—"}</td>
                    <td className="mono">{d.eventType}</td>
                    <td className="mono">{d.paymentId ? <Link to={`/payments/${d.paymentId}`}>{d.paymentId}</Link> : "—"}</td>
                    <td>
                      <span className="pill" style={{ background: DELIVERY_TONE[d.status]?.bg, color: DELIVERY_TONE[d.status]?.fg }}>
                        {d.status === "failed" ? "dead-lettered" : d.status}
                      </span>
                      {d.lastError && <div className="hint" style={{ marginTop: 2 }}>{d.lastError}</div>}
                    </td>
                    <td className="num">{countOf(d.attempts)}</td>
                    <td className="num">{d.responseCode ?? "—"}</td>
                    <td>{d.lastAttemptAt ? relative(d.lastAttemptAt) : "—"}</td>
                    <td style={{ textAlign: "right" }}>
                      {d.status === "failed" && (
                        <button className="btn btn-secondary btn-sm" onClick={() => replay(d.id)}>Replay</button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {deliveries.length > 0 && failed > 0 && (
          <p className="hint" style={{ marginTop: 12 }}>
            Failed deliveries stay listed after eight attempts. Use Replay to retry after fixing your endpoint.
          </p>
        )}
      </section>
    </div>
  );
}
